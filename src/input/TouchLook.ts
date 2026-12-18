/**
 * Look input: drag-to-look on touch, arrow keys / WASD on desktop.
 *
 * Uses Pointer Events so a single code path serves touch, mouse and stylus.
 * Phase 0 only implements the *look* axis — movement, fire and the on-screen
 * joystick arrive in Phase 1. The keyboard fallback exists so the game can be
 * developed and smoke-tested on a desktop machine with no touchscreen.
 */

export interface LookInputOptions {
  /** Element that owns the drag surface (the canvas). */
  surface: HTMLElement;
  /** Called with pixel deltas; positive `dx` means the finger moved right. */
  onLook: (dx: number, dy: number) => void;
  /** Called when the drag starts, so the UI can hide hints etc. */
  onEngage?: () => void;
}

/** Keys that drive look input on desktop, mapped to a pixel delta per frame. */
const KEY_DELTS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
  KeyW: [0, -1],
  KeyS: [0, 1],
};

/** Pixels of keyboard travel applied per frame while a key is held. */
const KEY_SPEED = 6;

export class LookInput {
  private readonly surface: HTMLElement;
  private readonly onLook: (dx: number, dy: number) => void;
  private readonly onEngage?: () => void;

  /** Disabled while menus own the screen. */
  enabled = false;

  private activePointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private engaged = false;
  private readonly heldKeys = new Set<string>();

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled || this.activePointerId !== null) return;
    // Only the primary button counts for mouse users.
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    this.activePointerId = event.pointerId;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.surface.setPointerCapture?.(event.pointerId);
    event.preventDefault();

    if (!this.engaged) {
      this.engaged = true;
      this.onEngage?.();
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerId !== this.activePointerId) return;

    const dx = event.clientX - this.lastX;
    const dy = event.clientY - this.lastY;
    this.lastX = event.clientX;
    this.lastY = event.clientY;

    // A zero-delta move still means the finger is down; swallow it so the
    // browser does not start a scroll/select gesture mid-drag.
    event.preventDefault();
    if (dx !== 0 || dy !== 0) this.onLook(dx, dy);
  };

  private readonly releasePointer = (event: PointerEvent): void => {
    if (event.pointerId !== this.activePointerId) return;
    this.surface.releasePointerCapture?.(event.pointerId);
    this.activePointerId = null;
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled) return;
    if (event.code in KEY_DELTS) {
      this.heldKeys.add(event.code);
      event.preventDefault();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.heldKeys.delete(event.code);
  };

  /** Blur must release every held key or the camera drifts forever. */
  private readonly onBlur = (): void => {
    this.heldKeys.clear();
    this.activePointerId = null;
  };

  constructor(options: LookInputOptions) {
    this.surface = options.surface;
    this.onLook = options.onLook;
    this.onEngage = options.onEngage;

    this.surface.addEventListener('pointerdown', this.onPointerDown);
    this.surface.addEventListener('pointermove', this.onPointerMove);
    this.surface.addEventListener('pointerup', this.releasePointer);
    this.surface.addEventListener('pointercancel', this.releasePointer);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  /**
   * Pump held keyboard keys. Call once per rendered frame — keyboard look is
   * frame-rate driven, so it must not be handled in the event handler.
   */
  update(): void {
    if (!this.enabled || this.heldKeys.size === 0) return;
    for (const code of this.heldKeys) {
      const delta = KEY_DELTS[code];
      if (delta) this.onLook(delta[0] * KEY_SPEED, delta[1] * KEY_SPEED);
    }
  }

  /** Enable/disable look capture (menus toggle this). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.activePointerId = null;
      this.heldKeys.clear();
      this.engaged = false;
    }
  }

  dispose(): void {
    this.surface.removeEventListener('pointerdown', this.onPointerDown);
    this.surface.removeEventListener('pointermove', this.onPointerMove);
    this.surface.removeEventListener('pointerup', this.releasePointer);
    this.surface.removeEventListener('pointercancel', this.releasePointer);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.heldKeys.clear();
  }
}
