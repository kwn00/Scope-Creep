/** Shared model helpers: palette, contact blob, casters, leaf blades, orientation. */
import * as THREE from 'three';
import { type Col, type Kit, type V3, cyl, plane, rbox, sphere, linear } from '../kit';

export interface ModelOpts {
  /** Variant (deterministic choice of colours / shapes). */
  v: number;
  /** Optional accent colour (sRGB css). */
  color?: string;
  /** Resolved label text (current language). */
  label?: string;
}

export type Model = (k: Kit, o: ModelOpts) => void;

export const C = {
  white: '#f1efea',
  offWhite: '#e7e2d8',
  putty: '#cfc8b8',
  warmGrey: '#a8a39a',
  grey: '#8d939b',
  slate: '#5d6670',
  charcoal: '#3a3f46',
  black: '#1d2024',
  teal: '#3fa7a0',
  tealDeep: '#2a7c78',
  coral: '#ff7a5c',
  coralDeep: '#e65a3f',
  mustard: '#e3a93a',
  navy: '#26364d',
  sage: '#8fae8b',
  steel: '#c9ced4',
  alu: '#d7dbe0',
  oak: '#ffffff', // world wood as-is (light oak)
  walnut: [0.36, 0.25, 0.18] as V3,
  birch: [1.12, 1.08, 1.0] as V3,
  ash: [0.82, 0.8, 0.76] as V3,
  pine: [1.08, 1.0, 0.86] as V3,
  terracotta: '#c56e4c',
  leaf: '#4e8a3c',
} as const;

/** Pick by variant (wraps). */
export function pick<T>(list: readonly T[], v: number): T {
  return list[((v % list.length) + list.length) % list.length];
}

/** Accent: explicit colour or the variant pick. */
export function accent(o: ModelOpts, list: readonly Col[]): Col {
  return o.color ?? pick(list, o.v);
}

/** Soft contact-shadow decal on the box floor under a footprint (centre x,z). */
export function blob(k: Kit, w: number, d: number, x = 0, z = 0, y?: number): void {
  const g = plane(w, d);
  g.rotateX(-Math.PI / 2);
  k.add('blob', g, { at: [x, (y ?? k.y0) + 0.003, z], uv: 'keep', cast: false, receive: false });
}

/** Apply yaw (Y) · pitch (X) · roll (Z) rotation then translate (order YXZ). */
export function orient(g: THREE.BufferGeometry, yaw: number, pitch: number, roll: number, pos: V3): THREE.BufferGeometry {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  m.setPosition(pos[0], pos[1], pos[2]);
  g.applyMatrix4(m);
  return g;
}

/** Office-chair style twin-wheel caster with its bottom at y (wheel radius r). */
export function caster(k: Kit, x: number, y: number, z: number, r: number, yaw: number, col: Col = C.black): void {
  const seg = k.lod(8, 10, 14, 18);
  const wheel = cyl(r, r, r * 0.9, seg);
  wheel.rotateZ(Math.PI / 2);
  orient(wheel, yaw, 0, 0, [x, y + r, z]);
  k.add('plastic', wheel, { color: col, cast: k.smallCast });
  const fork = rbox(r * 1.1, r * 1.1, r * 1.4, r * 0.3, 1);
  orient(fork, yaw, 0, 0, [x, y + r * 1.6, z - r * 0.2]);
  k.add('plastic', fork, { color: C.charcoal, cast: k.smallCast });
  const stem = cyl(r * 0.22, r * 0.22, r * 0.8, 6);
  k.add('chrome', stem, { at: [x, y + r * 2.4, z], color: C.steel, cast: false });
}

/** Simple stem/foot sphere. */
export function knob(k: Kit, r: number, at: V3, slot: 'chrome' | 'plastic' | 'paint' | 'gloss' = 'chrome', color: Col = C.steel): void {
  k.add(slot, sphere(r, 10, 8), { at, color, cast: k.smallCast });
}

/**
 * Leaf blade along +Y (base at origin), width along X, faces +Z. `fold` (rad) creases the blade along
 * the midrib (V section), `droop` bends the tip toward −Z (gravity after orientation), `shape` controls
 * where the blade is widest (0.5 = elliptic, >0.5 = obovate like a fiddle leaf), `notch` adds lobes.
 */
export function leafGeo(len: number, wid: number, fold: number, droop: number, segs = 6, shape = 0.45, curlTip = 0): THREE.BufferGeometry {
  const rows = segs + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < rows; i++) {
    const t = i / segs;
    // width profile: zero at both ends, peak at `shape`
    const a = t < shape ? t / shape : (1 - t) / (1 - shape);
    const prof = Math.pow(Math.sin(Math.max(0, Math.min(1, a)) * Math.PI / 2), 0.75) * (t < 0.04 ? t / 0.04 * 0.6 + 0.4 : 1);
    const hw = (wid / 2) * prof * (i === segs ? 0.02 : 1);
    // bend along length (droop) as an arc in the YZ plane
    const ang = droop * t * t + curlTip * Math.pow(t, 4);
    const yy = ang < 1e-3 ? len * t : (Math.sin(ang) / ang) * len * t;
    const zz = ang < 1e-3 ? 0 : -((1 - Math.cos(ang)) / ang) * len * t;
    const lift = Math.sin(fold) * hw;
    const span = Math.cos(fold) * hw;
    pos.push(-span, yy, zz + lift, 0, yy, zz, span, yy, zz + lift);
    uv.push(0.5 - prof / 2, t, 0.5, t, 0.5 + prof / 2, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3, b = (i + 1) * 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Scale a colour's linear value. */
export function shadeOf(col: Col, s: number): V3 {
  const [r, g, b] = linear(col);
  return [r * s, g * s, b * s];
}

/** Vary a colour (linear) by ±amount, deterministic from the kit rng. */
export function jitter(k: Kit, col: Col, amount: number, hueShift = 0): V3 {
  const [r, g, b] = linear(col);
  const s = 1 + (k.rand() - 0.5) * 2 * amount;
  const h = (k.rand() - 0.5) * 2 * hueShift;
  return [Math.max(0, r * s * (1 + h)), Math.max(0, g * s), Math.max(0, b * s * (1 - h))];
}

export { linear };

/** Fallback of the Blender-only kinds: a plain rounded block that fills the box. */
export const proxy: Model = (k, o) => {
  k.add('paint', rbox(k.w, k.h, k.d, Math.min(0.03, k.w / 6, k.h / 6, k.d / 6)), { color: o.color ?? C.warmGrey });
};
