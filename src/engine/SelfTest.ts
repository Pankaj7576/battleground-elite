/**
 * Headless self-test sink.
 *
 * The build pipeline cannot install the game on a phone, so the only automated
 * proof that the render path works is a real WebGL context running real frames.
 * `tools/smoke.mjs` loads the game with `?selftest=1`; this module boots the
 * scene, renders for a few frames, then serialises a PASS/FAIL report into
 * `#selftest`, which the driver reads out of Chromium's `--dump-dom` output.
 *
 * Checks are intentionally conservative — they assert *structure and liveness*,
 * not visual quality, because the headless renderer is software (SwiftShader)
 * and its output is not representative of a real GPU.
 */

export interface SelfTestReport {
  ok: boolean;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
  /** Wall-clock milliseconds from boot to report. */
  elapsedMs: number;
}

export interface SelfTestContext {
  /** Renderer capabilities to verify. */
  capabilities: {
    webgl2: boolean;
    contextLost: boolean;
    maxTextureSize: number;
    renderer: string;
    vendor: string;
  };
  /** Scene structure summary. */
  scene: { objects: number; lights: number };
  /** True once at least one frame has been presented. */
  renderedFrames: number;
  /** True if the camera has a finite, sane transform. */
  cameraValid: boolean;
  /** Any error captured during boot. */
  bootError?: string;
  /** Runtime errors recorded since boot (window.onerror, console.error, …). */
  runtimeErrors?: string[];
  /** Frame index at which the WebGL context was first lost, if ever. */
  contextLostAtFrame?: number | null;
}

/** Number of frames to render before judging the scene "alive". */
const FRAMES_REQUIRED = 12;

export class SelfTest {
  private readonly sink: HTMLElement | null;
  private readonly startedAt = performance.now();
  private frames = 0;
  private report: SelfTestReport | null = null;

  constructor() {
    this.sink = document.getElementById('selftest');
  }

  /** Whether this run was started with `?selftest=1`. */
  static get enabled(): boolean {
    return new URLSearchParams(window.location.search).get('selftest') === '1';
  }

  /** Called once per rendered frame; fires the report once warm-up is done. */
  tick(): void {
    if (this.report) return;
    this.frames += 1;
    // Leave a breadcrumb in the DOM so a stalled run can be diagnosed from the
    // dumped markup instead of guessing how far it got.
    if (this.sink) {
      this.sink.dataset.state = 'running';
      this.sink.dataset.frames = String(this.frames);
    }
  }

  /** True once enough frames have been rendered. */
  get ready(): boolean {
    return !this.report && this.frames >= FRAMES_REQUIRED;
  }

  get frameCount(): number {
    return this.frames;
  }

  /** Run every check and write the report to the DOM sink. */
  evaluate(context: SelfTestContext): SelfTestReport {
    const checks: SelfTestReport['checks'] = [];
    const add = (name: string, pass: boolean, detail: string): void => {
      checks.push({ name, pass, detail });
    };

    add('webgl2-context', context.capabilities.webgl2, context.capabilities.renderer);
    const lostFrame = context.contextLostAtFrame;
    add(
      'context-alive',
      !context.capabilities.contextLost,
      context.capabilities.contextLost
        ? `CONTEXT LOST at frame ${lostFrame ?? '?'} — getParameter() returns null`
        : `context healthy for ${context.renderedFrames} frames`,
    );
    add(
      'texture-budget',
      context.capabilities.maxTextureSize >= 2048,
      `MAX_TEXTURE_SIZE=${context.capabilities.maxTextureSize}`,
    );
    add(
      'scene-populated',
      context.scene.objects >= 10,
      `objects=${context.scene.objects}`,
    );
    add('lighting-rig', context.scene.lights >= 2, `lights=${context.scene.lights}`);
    add(
      'frames-rendered',
      context.renderedFrames >= FRAMES_REQUIRED,
      `frames=${context.renderedFrames}`,
    );
    add('camera-transform-valid', context.cameraValid, 'finite position + rotation');
    add('boot-clean', !context.bootError, context.bootError ?? 'no error');

    const runtimeErrors = context.runtimeErrors ?? [];
    add(
      'no-runtime-errors',
      runtimeErrors.length === 0,
      runtimeErrors.length === 0 ? 'clean' : runtimeErrors.join(' | '),
    );

    const ok = checks.every((c) => c.pass);
    const report: SelfTestReport = {
      ok,
      checks,
      elapsedMs: Math.round(performance.now() - this.startedAt),
    };
    this.report = report;

    if (this.sink) {
      this.sink.textContent = JSON.stringify(report, null, 2);
      this.sink.dataset.state = ok ? 'pass' : 'fail';
    }
    return report;
  }

  /** Force a failure report (used when boot throws before rendering). */
  fail(message: string): SelfTestReport {
    return this.evaluate({
      capabilities: { webgl2: false, contextLost: true, maxTextureSize: 0, renderer: 'none', vendor: 'none' },
      scene: { objects: 0, lights: 0 },
      renderedFrames: this.frames,
      cameraValid: false,
      bootError: message,
    });
  }
}

export { FRAMES_REQUIRED };
