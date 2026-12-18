/**
 * WebGL rendering surface.
 *
 * Owns the `WebGLRenderer`, the resize/DPR policy and the quality tier. Nothing
 * else in the codebase touches the canvas directly, which means swapping the
 * renderer (or adding WebGPU later) touches exactly one file.
 */

import * as THREE from 'three';
import { QUALITY, type QualityTier } from '../config/constants';

export interface RendererOptions {
  canvas: HTMLCanvasElement;
  tier?: QualityTier;
}

export class Renderer {
  readonly webgl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly canvas: HTMLCanvasElement;
  private tier: QualityTier;
  private width = 1;
  private height = 1;
  private readonly onResize = (): void => this.resize();

  constructor(options: RendererOptions) {
    this.canvas = options.canvas;
    this.tier = options.tier ?? 'medium';

    this.webgl = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.tier !== 'low',
      powerPreference: 'high-performance',
      // Required so the browser can recycle the back buffer on Android.
      preserveDrawingBuffer: false,
      stencil: false,
      depth: true,
    });

    // sRGB output + filmic tonemapping is what makes the PBR materials added in
    // later phases read as "realistic" rather than flat and washed out.
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.05;

    const quality = QUALITY[this.tier];
    this.webgl.shadowMap.enabled = quality.shadows;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio) * quality.renderScale,
    );

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(78, 1, 0.1, 500);

    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onResize, { passive: true });
    this.resize();
  }

  /** Current quality tier identifier. */
  get qualityTier(): QualityTier {
    return this.tier;
  }

  /**
   * Switch quality tier at runtime. Applied on the next frame; the shadow map
   * size is the only thing that requires a re-allocation.
   */
  setQuality(tier: QualityTier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    const quality = QUALITY[tier];
    this.webgl.shadowMap.enabled = quality.shadows;
    this.webgl.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio) * quality.renderScale,
    );
    this.webgl.shadowMap.needsUpdate = true;
    this.resize();
  }

  /**
   * Recompute camera aspect + drawing buffer size from the live element size.
   *
   * Uses the canvas's own `clientWidth/clientHeight` rather than
   * `window.innerWidth` because inside a Capacitor WebView the two can diverge
   * (URL bar collapse, split-screen, notches).
   */
  resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth || 1);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight || 1);

    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;

    this.webgl.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Render one frame. */
  render(): void {
    this.webgl.render(this.scene, this.camera);
  }

  /** Release the WebGL context and DOM listeners. */
  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    this.webgl.dispose();
  }

  /** Drawing-buffer size in device pixels (for profiling). */
  get drawingBufferSize(): { width: number; height: number } {
    const size = new THREE.Vector2();
    this.webgl.getDrawingBufferSize(size);
    return { width: size.x, height: size.y };
  }
}
