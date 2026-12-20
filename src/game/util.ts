/**
 * Small math / misc helpers shared by engine modules. Everything here is allocation-free unless it
 * says otherwise, so it is safe to call from per-step / per-frame hot paths.
 */
import * as THREE from 'three';

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export interface XYZ { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Frame-rate independent exponential approach of `current` toward `target`. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/** Wrap an angle (radians) into (-π, π]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/** Deterministic 32-bit string hash (FNV-1a). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small fast seeded PRNG (mulberry32). Returns a function producing floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Camera forward vector for yaw/pitch (radians). yaw 0 looks toward -Z, positive yaw turns left. */
export function forwardFromYawPitch(yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
  const cp = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

/** Yaw (radians) that looks from (x0,z0) toward (x1,z1). */
export function yawToward(x0: number, z0: number, x1: number, z1: number): number {
  return Math.atan2(-(x1 - x0), -(z1 - z0));
}

/** Writes the quaternion for a pure rotation of `yaw` radians about +Y into `out`. */
export function quatFromYaw<T extends Quat>(yaw: number, out: T): T {
  const h = yaw * 0.5;
  out.x = 0;
  out.y = Math.sin(h);
  out.z = 0;
  out.w = Math.cos(h);
  return out;
}

/**
 * Heading (rotation about +Y, radians) of an arbitrary orientation. Uses whichever of the body's
 * local X / -Z axes is closer to horizontal so the result is stable for tipped-over objects.
 */
export function yawFromQuat(q: Quat): number {
  const { x, y, z, w } = q;
  // local +X rotated
  const xx = 1 - 2 * (y * y + z * z);
  const xz = 2 * (x * z - w * y);
  // local -Z rotated
  const fx = -(2 * (x * z + w * y));
  const fz = -(1 - 2 * (x * x + y * y));
  if (xx * xx + xz * xz >= fx * fx + fz * fz) return Math.atan2(-xz, xx);
  return Math.atan2(-fx, -fz);
}

/** Copy any {x,y,z} into a THREE.Vector3. */
export function setV(out: THREE.Vector3, v: XYZ): THREE.Vector3 {
  return out.set(v.x, v.y, v.z);
}

/**
 * Dispose GPU resources owned by an object tree. Resources flagged `userData.shared` (cached art
 * materials / geometries / textures) are left alone. Disposing is always safe in three.js — a
 * disposed resource is simply re-uploaded if it is used again. With `releaseCanvases` (only for
 * trees whose textures are known to be unique to them, e.g. signs) canvas-backed textures also
 * get their canvas freed for good (see releaseTexture).
 */
export function disposeObject(root: THREE.Object3D, releaseCanvases = false): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    const list = Array.isArray(mat) ? mat : [mat];
    for (const m of list) disposeMaterial(m, releaseCanvases);
  });
}

export function disposeMaterial(m: THREE.Material, releaseCanvases = false): void {
  if (m.userData?.shared) return;
  for (const key of Object.keys(m)) {
    const v = (m as unknown as Record<string, unknown>)[key];
    if (v instanceof THREE.Texture && !v.userData?.shared) {
      if (releaseCanvases) releaseTexture(v);
      else v.dispose();
    }
  }
  m.dispose();
}

/**
 * Dispose a texture that will never be used again and shrink its canvas (if canvas-backed) to 0×0:
 * a canvas' pixel buffer otherwise lives until the DOM node is garbage-collected, and back-to-back
 * level loads (restart spam, automated runs) piled up tens of MB of sign / readout canvases per
 * level until the tab crashed. Never call it on a texture something else may still use (prop
 * template textures are shared even when not flagged).
 */
export function releaseTexture(t: THREE.Texture): void {
  if (t.userData?.shared) return;
  t.dispose();
  const img = t.image as unknown;
  if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
    img.width = 0;
    img.height = 0;
  }
}

/** Tracks resources created by the engine for one level so they can be released on unload. */
export class DisposeBin {
  private items: { dispose(): void }[] = [];
  add<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }
  dispose(): void {
    // Textures registered here are the level's own (readout / decal canvases): free them for good.
    // Materials are disposed WITHOUT their maps — cloned materials (illusion fragments) share the
    // prop templates' textures.
    for (const it of this.items) {
      if (it instanceof THREE.Texture) releaseTexture(it);
      else it.dispose();
    }
    this.items.length = 0;
  }
}
