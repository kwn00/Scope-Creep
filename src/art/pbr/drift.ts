/** The small tiling noise texture behind metre-scale variation (see surface.ts). */
import * as THREE from 'three';
import { run, type Steps } from '../../render/slices';

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One octave of periodic gradient noise, `cells` per side, added to `out` (≈ −0.7‥0.7 × amp). */
function* octave(out: Float32Array, n: number, cells: number, seed: number, amp: number): Steps {
  const g = new Float32Array(cells * cells * 2);
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    const a = hash(x, y, seed) * Math.PI * 2;
    g[(y * cells + x) * 2] = Math.cos(a);
    g[(y * cells + x) * 2 + 1] = Math.sin(a);
  }
  const at = (x: number, y: number, dx: number, dy: number): number => {
    const i = ((y % cells) * cells + (x % cells)) * 2;
    return g[i] * dx + g[i + 1] * dy;
  };
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  for (let j = 0; j < n; j++) {
    if (j % 64 === 63) yield;
    const v = (j / n) * cells;
    const y = Math.floor(v);
    const fy = v - y;
    const wy = fade(fy);
    for (let i = 0; i < n; i++) {
      const u = (i / n) * cells;
      const x = Math.floor(u);
      const fx = u - x;
      const wx = fade(fx);
      const a = at(x, y, fx, fy) * (1 - wx) + at(x + 1, y, fx - 1, fy) * wx;
      const b = at(x, y + 1, fx, fy - 1) * (1 - wx) + at(x + 1, y + 1, fx - 1, fy - 1) * wx;
      out[j * n + i] += (a * (1 - wy) + b * wy) * amp;
    }
  }
}

/** Mean 0.5, standard deviation ≈ 0.16, clamped to 0‥1. */
function normalise(a: Float32Array): void {
  let s = 0;
  let q = 0;
  for (const v of a) { s += v; q += v * v; }
  const mean = s / a.length;
  const k = 0.16 / Math.sqrt(Math.max(1e-9, q / a.length - mean * mean));
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, 0.5 + (a[i] - mean) * k));
}

/** RGBA8 noise with mipmaps: fbm (3, 6, …), fbm (7, …), fbm (4, …), one smooth octave (3). */
export const fbmNoise = (n: number): THREE.DataTexture => run(fbmSteps(n));

export function* fbmSteps(n: number): Steps<THREE.DataTexture> {
  const spec: Array<[number, number, number]> = [[3, 5, 0.55], [7, 4, 0.5], [4, 4, 0.5], [3, 1, 1]];
  const data = new Uint8Array(n * n * 4);
  for (const [c, [cells, octaves, gain]] of spec.entries()) {
    const f = new Float32Array(n * n);
    for (let o = 0, a = 1, k = cells; o < octaves; o++, a *= gain, k *= 2) yield* octave(f, n, k, 901 + c * 37 + o, a);
    normalise(f);
    for (let i = 0; i < f.length; i++) data[i * 4 + c] = Math.round(f[i] * 255);
    yield;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
