/**
 * First-person camera rig.
 *
 * Holds yaw/pitch as the authoritative orientation state and writes it to the
 * `THREE.PerspectiveCamera` each frame. Keeping orientation in the rig (rather
 * than on the camera directly) means recoil, sway and ADS can be layered on top
 * as additive offsets in later phases without fighting the input code.
 */

import * as THREE from 'three';
import { LOOK, PLAYER } from '../config/constants';

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  /** Horizontal rotation, radians. */
  yaw = 0;
  /** Vertical rotation, radians. Positive looks up. */
  pitch = 0;

  /** Base eye position — the rig writes this to the camera every frame. */
  readonly position = new THREE.Vector3(0, PLAYER.EYE_HEIGHT, 6);

  private time = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    camera.position.copy(this.position);
    camera.rotation.order = 'YXZ'; // yaw first, then pitch — no gimbal flip
    this.apply();
  }

  /** Apply pointer/keyboard look deltas. `dx`/`dy` are in pixels. */
  rotate(dx: number, dy: number): void {
    this.yaw -= dx * LOOK.SENSITIVITY;
    this.pitch -= dy * LOOK.SENSITIVITY;

    // Clamp pitch so the player cannot invert the camera past vertical.
    if (this.pitch > LOOK.MAX_PITCH) this.pitch = LOOK.MAX_PITCH;
    if (this.pitch < -LOOK.MAX_PITCH) this.pitch = -LOOK.MAX_PITCH;

    // Keep yaw in a sane numeric range so float precision never degrades.
    if (this.yaw > Math.PI * 2) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI * 2) this.yaw += Math.PI * 2;
  }

  /** Write orientation + position to the camera. */
  apply(): void {
    this.camera.position.copy(this.position);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  /**
   * Idle breathing motion.
   *
   * Phase 0 has no locomotion yet, but a dead-still camera reads as "broken"
   * in a screenshot. This proves the render loop is live and gives the smoke
   * test moving pixels between frames.
   */
  update(delta: number): void {
    this.time += delta;
    this.apply();
    // `apply()` writes the authoritative transform first; the breathing motion
    // is an additive offset layered on top of it, never stored back to state.
    this.camera.position.y += Math.sin(this.time * 1.4) * 0.022;
    this.camera.rotation.z += Math.sin(this.time * 0.7) * 0.0035;
  }

  /** Current look direction, normalised. */
  getDirection(target = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldDirection(target);
  }

  /** Reset to the spawn pose. */
  reset(): void {
    this.yaw = 0;
    this.pitch = 0;
    this.time = 0;
    this.position.set(0, PLAYER.EYE_HEIGHT, 6);
    this.apply();
  }
}
