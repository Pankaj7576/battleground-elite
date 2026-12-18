/**
 * Engine — owns the render loop and wires the subsystems together.
 *
 * Lifecycle: `new Engine(canvas)` → `await engine.load(onProgress)` →
 * `engine.start()` → … → `engine.dispose()`.
 *
 * The loop is deliberately dumb: subsystems are pumped in a fixed order and
 * none of them reach back into the engine. That keeps Phase 1 (player/combat)
 * and Phase 3 (bots) additive rather than invasive.
 */

import { PLAYER, QUALITY, type QualityTier } from '../config/constants';
import { EventBus } from './EventBus';
import { Renderer } from './Renderer';
import { SelfTest } from './SelfTest';
import { Time } from './Time';
import { TestScene } from '../scene/TestScene';
import { CameraRig } from '../player/CameraRig';
import { LookInput } from '../input/TouchLook';
import { Screens } from '../ui/screens';
import { getErrors, recordError } from './diagnostics';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  tier?: QualityTier;
  /** Enable the headless self-test harness. */
  selfTest?: boolean;
  /** Show the frame-stats corner. */
  stats?: boolean;
}

export class Engine {
  readonly events = new EventBus((event, error) =>
    recordError(`EventBus listener for "${event}"`, error),
  );
  readonly time = new Time();
  readonly renderer: Renderer;
  readonly rig: CameraRig;
  readonly screens: Screens;

  private readonly canvas: HTMLCanvasElement;
  private readonly selfTestEnabled: boolean;
  private readonly selfTest: SelfTest;
  private readonly look: LookInput;

  private scene: TestScene | null = null;
  private rafId = 0;
  private running = false;
  private startedAt = 0;
  private bootError: string | undefined;
  private statsEnabled: boolean;
  /** Frame index at which the WebGL context was first observed lost. */
  private contextLostAtFrame: number | null = null;
  private frameCount = 0;
  /**
   * Capability snapshot taken once, immediately after context creation and
   * *before* any draw call. Reading these later is unreliable: a lost context
   * makes every `getParameter()` return null, and capabilities never change
   * during a session anyway.
   */
  private glInfo: {
    webgl2: boolean;
    maxTextureSize: number;
    renderer: string;
    vendor: string;
  } | null = null;
  /**
   * Records a `webglcontextlost` event.
   *
   * Deliberately NOT routed to the diagnostics log: context loss is a
   * rendering-state condition, and it is already reported by the
   * `context-alive` self-test check with the exact frame it happened on.
   * Logging it as a runtime error would double-report the same fact under two
   * different names.
   */
  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.contextLostAtFrame === null) {
      this.contextLostAtFrame = this.frameCount;
    }
  };

  constructor(options: EngineOptions) {
    this.canvas = options.canvas;
    this.selfTestEnabled = options.selfTest ?? false;
    this.statsEnabled = options.stats ?? false;

    this.renderer = new Renderer({ canvas: options.canvas, tier: options.tier ?? 'medium' });
    this.rig = new CameraRig(this.renderer.camera);
    this.screens = new Screens();
    this.selfTest = new SelfTest();

    this.look = new LookInput({
      surface: options.canvas,
      onLook: (dx, dy) => this.rig.rotate(dx, dy),
    });

    this.screens.setStatsVisible(this.statsEnabled);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    // A fatal error anywhere in the engine should reach the player, not just
    // the console — a black screen with no explanation is the worst failure.
    this.events.on('error', ({ message }) => this.fail(message));
  }

  /**
   * Build the world. Reports progress 0..1 so the loading bar tracks real work
   * instead of a fake timer.
   */
  async load(onProgress?: (progress: number, status: string) => void): Promise<void> {
    const steps: Array<[string, () => void]> = [
      ['Creating WebGL context', () => {
        // Touching the renderer here forces context creation early so a
        // missing/limited GPU fails during loading, not on first frame.
        this.renderer.webgl.getContext();
        this.captureGlInfo();
      }],
      ['Compiling shaders', () => {
        this.renderer.webgl.compile(this.renderer.scene, this.renderer.camera);
      }],
      ['Building training ground', () => {
        this.scene = new TestScene(this.renderer.scene);
      }],
      ['Positioning camera', () => {
        this.rig.reset();
        this.rig.apply();
      }],
      ['Finalising', () => {
        this.renderer.resize();
      }],
    ];

    try {
      for (let i = 0; i < steps.length; i += 1) {
        const [label, run] = steps[i];
        onProgress?.(i / steps.length, label);
        // Yield to the browser so the loading bar actually paints.
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        run();
      }
      onProgress?.(1, 'Ready');
    } catch (err) {
      this.bootError = err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  /** Enter gameplay: enable input, reveal the HUD, start the loop. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = performance.now();
    this.look.setEnabled(true);
    this.screens.setHudVisible(true);
    this.loop();
  }

  /** The main render loop. Driven by rAF, so it stops when the tab hides. */
  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);

    try {
      const steps = this.time.advance();
      this.look.update();

      // Fixed-step simulation (Phase 1+ will run physics/AI here).
      for (let i = 0; i < steps; i += 1) {
        this.events.emit('tick', { elapsed: this.time.elapsed, delta: this.time.fixedStep });
      }

      this.rig.update(this.time.delta);
      this.scene?.update(this.time.elapsed);
      this.renderer.render();

      this.frameCount += 1;
      if (this.contextLostAtFrame === null && this.renderer.webgl.getContext().isContextLost()) {
        this.contextLostAtFrame = this.frameCount;
      }

      this.afterFrame();
    } catch (err) {
      // A throw here would otherwise silently kill the loop and leave the
      // self-test reporting nothing. Record it, publish it, then stop.
      recordError('render-loop', err);
      if (this.selfTestEnabled) {
        this.selfTest.evaluate({
          capabilities: { webgl2: false, contextLost: true, maxTextureSize: 0, renderer: 'n/a', vendor: 'n/a' },
          scene: this.scene?.stats() ?? { objects: 0, lights: 0 },
          renderedFrames: this.selfTest.frameCount,
          cameraValid: false,
          bootError: err instanceof Error ? err.message : String(err),
          runtimeErrors: [...getErrors()],
        });
      }
      this.fail(err instanceof Error ? err.message : String(err));
    }
  };

  /** Post-render bookkeeping: stats overlay and self-test. */
  private afterFrame(): void {
    if (this.statsEnabled) {
      const size = this.renderer.drawingBufferSize;
      this.screens.setStats(
        `${this.time.fps.toFixed(0)} FPS · ${size.width}×${size.height} · ${this.renderer.qualityTier}`,
      );
    }

    if (!this.selfTestEnabled) return;

    this.selfTest.tick();
    if (!this.selfTest.ready) return;

    const gl = this.renderer.webgl.getContext();
    const lost = gl.isContextLost();
    const info = this.glInfo ?? {
      webgl2: false,
      maxTextureSize: 0,
      renderer: 'not captured',
      vendor: 'n/a',
    };
    const camera = this.renderer.camera;
    const cameraValid = [camera.position.x, camera.position.y, camera.position.z].every(
      Number.isFinite,
    ) && [camera.rotation.x, camera.rotation.y, camera.rotation.z].every(Number.isFinite);

    this.selfTest.evaluate({
      capabilities: {
        webgl2: info.webgl2,
        contextLost: lost,
        maxTextureSize: info.maxTextureSize,
        renderer: info.renderer,
        vendor: info.vendor,
      },
      scene: this.scene?.stats() ?? { objects: 0, lights: 0 },
      renderedFrames: this.selfTest.frameCount,
      cameraValid,
      bootError: this.bootError,
      runtimeErrors: [...getErrors()],
      contextLostAtFrame: this.contextLostAtFrame,
    });
  }

  /**
   * Snapshot WebGL capabilities while the context is still healthy.
   * See `glInfo` for why this cannot be deferred to the self-test.
   */
  private captureGlInfo(): void {
    const gl = this.renderer.webgl.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    this.glInfo = {
      webgl2: gl instanceof WebGL2RenderingContext,
      maxTextureSize: (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) ?? 0,
      renderer: debugInfo
        ? ((gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) as string) ?? 'unknown')
        : ((gl.getParameter(gl.RENDERER) as string) ?? 'unknown'),
      vendor: debugInfo
        ? ((gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) as string) ?? 'unknown')
        : ((gl.getParameter(gl.VENDOR) as string) ?? 'unknown'),
    };
  }

  /** Surface a fatal error to the player and stop the loop. */
  fail(message: string): void {
    this.stop();
    this.screens.showError(message);
    if (this.selfTestEnabled) this.selfTest.fail(message);
  }

  /** Pause the loop (app backgrounded / menu opened). */
  stop(): void {
    this.running = false;
    this.look.setEnabled(false);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /** Time since `start()`, in seconds. */
  get uptime(): number {
    return this.running ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  /** Release every resource. Safe to call more than once. */
  dispose(): void {
    this.stop();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.events.clear();
    this.look.dispose();
    this.scene?.dispose();
    this.scene = null;
    this.renderer.dispose();
  }
}

export { PLAYER, QUALITY };
