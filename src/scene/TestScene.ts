/**
 * Phase 0 test environment: ground, sky dome, lighting and a handful of
 * reference props.
 *
 * Everything here is generated procedurally at runtime — no textures, models or
 * HDRIs are downloaded, per the Phase 0 "no large assets" rule. The point of
 * this scene is to prove the render pipeline end-to-end on a real device:
 * WebGL2 context, shadow mapping, tonemapping, depth and camera framing.
 */

import * as THREE from 'three';
import { ATMOSPHERE } from '../config/constants';

/** Build a canvas-backed texture without touching the network. */
function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  draw(ctx, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  // Anisotropy keeps the ground grid legible at grazing angles.
  texture.anisotropy = 4;
  return texture;
}

/** Painted earth/concrete tile with a subtle grid so motion is visible. */
function makeGroundTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#4a4d44';
      ctx.fillRect(0, 0, s, s);

      // Speckle noise — breaks up flatness without an image file.
      for (let i = 0; i < 5200; i += 1) {
        const shade = 58 + Math.random() * 34;
        ctx.fillStyle = `rgba(${shade}, ${shade + 3}, ${shade - 6}, 0.5)`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }

      // Grid lines: 4 cells per tile.
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= 4; i += 1) {
        const p = (i * s) / 4;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.moveTo(0, p);
        ctx.lineTo(s, p);
        ctx.stroke();
      }

      // Darker border gives each slab a sense of thickness.
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 6;
      ctx.strokeRect(0, 0, s, s);
    },
    80,
  );
}

/** Vertical gradient mapped onto the inside of the sky dome. */
function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0.0, ATMOSPHERE.zenith);
  gradient.addColorStop(0.55, '#8fb2d4');
  gradient.addColorStop(0.78, ATMOSPHERE.horizon);
  gradient.addColorStop(1.0, ATMOSPHERE.ground);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Painted crate face — cheap albedo that still reads as a wooden box. */
function makeCrateTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#8a6a3f';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, s - 8, s - 8);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(8, 8);
      ctx.lineTo(s - 8, s - 8);
      ctx.moveTo(s - 8, 8);
      ctx.lineTo(8, s - 8);
      ctx.stroke();
      for (let i = 0; i < 900; i += 1) {
        ctx.fillStyle = `rgba(60,42,22,${Math.random() * 0.35})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 3, 3);
      }
    },
    1,
  );
}

export class TestScene {
  readonly root = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly beacon: THREE.Mesh;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.root);
    scene.fog = new THREE.Fog(ATMOSPHERE.horizon, ATMOSPHERE.fogNear, ATMOSPHERE.fogFar);

    this.buildSky();
    this.buildLighting();
    this.buildGround();
    this.buildProps();

    // A slow-rotating marker: gives the smoke test a moving pixel to verify
    // that the render loop is actually advancing frames.
    this.beacon = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 1.6, 4),
      new THREE.MeshStandardMaterial({
        color: 0xffb020,
        emissive: 0xffb020,
        emissiveIntensity: 0.8,
        roughness: 0.4,
        metalness: 0.1,
      }),
    );
    this.beacon.position.set(0, 3.4, -8);
    this.beacon.castShadow = true;
    this.root.add(this.beacon);
    this.disposables.push(this.beacon.geometry, this.beacon.material as THREE.Material);
  }

  /** Sky dome — drawn first, ignores fog, never casts shadows. */
  private buildSky(): void {
    const geometry = new THREE.SphereGeometry(300, 32, 16);
    const material = new THREE.MeshBasicMaterial({
      map: makeSkyTexture(),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(geometry, material);
    dome.name = 'sky-dome';
    dome.frustumCulled = false;
    this.root.add(dome);
    this.disposables.push(geometry, material, material.map as THREE.Texture);
  }

  /**
   * Three-light rig: hemisphere for ambient bounce, one shadow-casting sun.
   * A single directional light keeps the draw-call cost flat, which matters on
   * mobile — multiple shadow-casting lights multiply cost fast.
   */
  private buildLighting(): void {
    const hemisphere = new THREE.HemisphereLight(0xbcd4ee, 0x3a3d33, 1.1);
    hemisphere.name = 'hemi';
    this.root.add(hemisphere);

    const sun = new THREE.DirectionalLight(0xfff2df, 2.4);
    sun.name = 'sun';
    sun.position.set(38, 52, 26);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 160;
    sun.shadow.camera.left = -45;
    sun.shadow.camera.right = 45;
    sun.shadow.camera.top = 45;
    sun.shadow.camera.bottom = -45;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
    this.root.add(sun);
    this.root.add(sun.target);
  }

  private buildGround(): void {
    const geometry = new THREE.PlaneGeometry(400, 400, 1, 1);
    const material = new THREE.MeshStandardMaterial({
      map: makeGroundTexture(),
      roughness: 0.94,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(geometry, material);
    ground.name = 'ground';
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.root.add(ground);
    this.disposables.push(geometry, material, material.map as THREE.Texture);
  }

  /**
   * Reference geometry. Deliberately varied in height and material so the
   * camera's perspective, shadow direction and depth are all visually obvious —
   * a flat empty plane would hide half of the bugs we need Phase 0 to catch.
   */
  private buildProps(): void {
    const crateTexture = makeCrateTexture();
    const crateMaterial = new THREE.MeshStandardMaterial({
      map: crateTexture,
      roughness: 0.82,
      metalness: 0.02,
    });
    const concrete = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.9,
      metalness: 0.0,
    });
    const container = new THREE.MeshStandardMaterial({
      color: 0x31597a,
      roughness: 0.55,
      metalness: 0.35,
    });
    this.disposables.push(crateTexture, crateMaterial, concrete, container);

    // Crates — stacked to test shadow acne across height steps.
    const crateGeo = new THREE.BoxGeometry(1.2, 1.2, 1.2);
    this.disposables.push(crateGeo);
    const crates: Array<[number, number, number, number]> = [
      [-4, 0.6, -6, 0],
      [-4, 1.8, -6, 0.2],
      [-5.6, 0.6, -6.4, -0.3],
      [6, 0.6, -10, 0.5],
      [6, 1.8, -10, 0.1],
      [7.4, 0.6, -9.4, -0.2],
      [3.5, 0.6, -3.5, 0.8],
    ];
    for (const [x, y, z, rot] of crates) {
      const mesh = new THREE.Mesh(crateGeo, crateMaterial);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rot;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }

    // Concrete blocks — taller, tests the shadow camera's far bound.
    const blockGeo = new THREE.BoxGeometry(3, 4, 3);
    this.disposables.push(blockGeo);
    for (const [x, z] of [
      [-14, -18],
      [14, -20],
      [-16, -4],
      [17, -6],
    ] as Array<[number, number]>) {
      const block = new THREE.Mesh(blockGeo, concrete);
      block.position.set(x, 2, z);
      block.rotation.y = (x + z) * 0.07;
      block.castShadow = true;
      block.receiveShadow = true;
      this.root.add(block);
    }

    // Shipping containers — long horizontal masses for scale reference.
    const boxGeo = new THREE.BoxGeometry(6, 2.6, 2.6);
    this.disposables.push(boxGeo);
    for (const [x, z, rot] of [
      [0, -22, 0.15],
      [-20, -12, 1.4],
      [20, -14, -0.9],
    ] as Array<[number, number, number]>) {
      const box = new THREE.Mesh(boxGeo, container);
      box.position.set(x, 1.3, z);
      box.rotation.y = rot;
      box.castShadow = true;
      box.receiveShadow = true;
      this.root.add(box);
    }
  }

  /** Advance animated props. `time` is seconds since the scene was created. */
  update(time: number): void {
    this.beacon.rotation.y = time * 1.6;
    this.beacon.position.y = 3.4 + Math.sin(time * 2) * 0.18;
  }

  /** Quick structural summary used by the self-test. */
  stats(): { objects: number; lights: number } {
    let objects = 0;
    let lights = 0;
    this.root.traverse((node) => {
      objects += 1;
      if ((node as THREE.Light).isLight) lights += 1;
    });
    return { objects, lights };
  }

  /** Free GPU memory held by this scene. */
  dispose(): void {
    this.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      }
    });
    for (const item of this.disposables) item.dispose();
    this.scene.remove(this.root);
  }
}
