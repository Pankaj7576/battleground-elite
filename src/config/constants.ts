/**
 * BATTLEGROUND ELITE — global constants.
 *
 * Everything here is read-only at runtime. Tunables that a player can change
 * live in `config/settings.ts` instead.
 */

/** Semantic version of the build; surfaced on the title screen. */
export const APP_VERSION = '0.1.0';

/** Product identity used by the UI. */
export const APP_TITLE = 'BATTLEGROUND ELITE';

/**
 * Camera / player metrics, in metres. These are the FPS conventions the whole
 * game is built around, so they are centralised rather than sprinkled.
 */
export const PLAYER = {
  /** Eye height above the capsule base. */
  EYE_HEIGHT: 1.68,
  /** Field of view in degrees when hip-firing. */
  FOV: 78,
  /** Field of view in degrees when aiming down sights. */
  FOV_ADS: 55,
  /** Metres per second the camera may translate (Phase 0: idle drift only). */
  MOVE_SPEED: 4.5,
} as const;

/** Camera sensitivity, in radians per pixel of pointer travel. */
export const LOOK = {
  SENSITIVITY: 0.0022,
  /** Pitch clamp, in radians — stops the camera flipping over the top. */
  MAX_PITCH: 1.45,
} as const;

/**
 * Render quality tiers. Phase 0 ships a single automatic tier; the low/medium/
 * high split lands with the optimisation phase, but the shape is defined now so
 * `Renderer` never has to change shape later.
 */
export type QualityTier = 'low' | 'medium' | 'high';

export const QUALITY: Record<
  QualityTier,
  {
    /** Multiplier applied to the drawing buffer size. */
    renderScale: number;
    /** Maximum device pixel ratio the buffer may use. */
    maxPixelRatio: number;
    shadowMapSize: number;
    shadows: boolean;
  }
> = {
  low: { renderScale: 0.6, maxPixelRatio: 1, shadowMapSize: 512, shadows: false },
  medium: { renderScale: 0.75, maxPixelRatio: 1.5, shadowMapSize: 1024, shadows: true },
  high: { renderScale: 1, maxPixelRatio: 2, shadowMapSize: 2048, shadows: true },
};

/** Fog and clear colour shared by the sky dome and the scene. */
export const ATMOSPHERE = {
  horizon: '#b9c6d4',
  zenith: '#4a7fb5',
  ground: '#3a3d33',
  fogNear: 40,
  fogFar: 190,
} as const;

/** Collision layer bits. Defined now so physics wiring in Phase 1 is stable. */
export const COLLISION_LAYERS = {
  WORLD: 1 << 0,
  PLAYER: 1 << 1,
  BOT: 1 << 2,
  BULLET: 1 << 3,
} as const;
