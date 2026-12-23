/**
 * .scb — one level's baked light in one file (docs/GRAPHICS.md §4). Runs in Node (scripts/gfx/pack.mjs),
 * on the main thread and in a worker: no three.js, no DOM, erasable TypeScript only.
 *
 * Light is stored as log2 luminance + chromaticity + the directional vector L1. Logarithms make the
 * quantisation error relative (≈ 0.6 % RMS: far below what a display step shows) from the darkest
 * corner to a sun patch.
 *
 *   lightmap   8×8 DCT blocks per plane (luminance at full resolution, chromaticity and L1 at half), so
 *              gradients come back smooth instead of stepped; coefficients grouped by frequency
 *   volume     3-D Lorenzo prediction of the quantised values
 *   vertices   delta to the previous vertex
 *
 * Every integer stream is a section of its own, coded by entropy.ts (`n` = number of values). Files from before that have
 * bytes with an escape for large values, deflated (`raw` = number of bytes); both are read. scripts/gfx/repack.mjs turns the one
 * into the other without touching a value.
 *
 * File: 'SCB1' · u32 header length · header JSON · sections (offsets relative to the end of the header). Little endian.
 */
import { deflateSync, inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { decodeValues, encodeValues, type StreamKind } from './entropy.ts';

export const SCB_VERSION = 1;

export interface ScbSource {
  levelId: string;
  geomHash: string;
  layoutHash: string;
  defHash: string;
  lightmap: { width: number; height: number };
  vertexCount: number;
  volume: { min: number[]; max: number[]; dims: number[] };
  /** Passed through (receiver table, light sources, baker settings…). */
  meta: Record<string, unknown>;
  lmL0: Float32Array;
  lmL1: Float32Array;
  lmValid: Uint8Array;
  vtxL0: Float32Array;
  vtxL1: Float32Array;
  volL0: Float32Array;
  volL1: Float32Array;
  volValid: Uint8Array;
}

interface Section {
  name: string;
  off: number;
  len: number;
  /** Deflated bytes: how many when inflated. */
  raw?: number;
  /** Coded values: how many. */
  n?: number;
}

export interface ScbHeader {
  version: number;
  levelId: string;
  geomHash: string;
  layoutHash: string;
  defHash: string;
  lightmap: { width: number; height: number };
  vertexCount: number;
  volume: { min: number[]; max: number[]; dims: number[] };
  meta: Record<string, unknown>;
  /** Luminance statistics of the visible lightmap texels (L0): mean, percentiles. */
  stats: { mean: number; p05: number; p25: number; p50: number; p75: number; p95: number; p99: number };
  sections: Section[];
}

/** Decoded, GPU-ready arrays. */
export interface ScbData {
  header: ScbHeader;
  /** RGB9_E5 texels, L0. */
  lm0: Uint32Array;
  /** RGBA8: L1 × 0.5 + 0.5. */
  lm1: Uint8Array;
  /** Half floats ×4 per vertex: L0 rgb, 1. */
  vtx0: Uint16Array;
  /** Signed normalised bytes ×4 per vertex: L1, 0. */
  vtx1: Int8Array;
  vol0: Uint32Array;
  vol1: Uint8Array;
}

// ───────────────────────────── numbers ─────────────────────────────

const LOG_MIN = -11; // 2^-11 ≈ black
const LOG_MAX = 9;
/** Quantisation steps: log2 luminance (stops), chromaticity, L1. */
const Q_LM = { y: 0.03, c: 0.006, d: 0.024 };
const Q_VTX = { y: 0.045, c: 0.0085, d: 0.036 };
const Q_VOL = { y: 0.05, c: 0.01, d: 0.05 };
/** Higher spatial frequencies are quantised more coarsely (the eye and the bilinear filter forgive them). */
const FREQ_GAIN = 0.16;

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const logY = (l: number): number => Math.min(LOG_MAX, Math.max(LOG_MIN, Math.log2(Math.max(l, 1e-6))));

const fbuf = new Float32Array(1);
const ibuf = new Uint32Array(fbuf.buffer);

/** Shared-exponent packing of non-negative floats (GL_UNSIGNED_INT_5_9_9_9_REV). */
export function packRGB9E5(r: number, g: number, b: number): number {
  const MAX = 65408;
  r = r > 0 ? (r < MAX ? r : MAX) : 0;
  g = g > 0 ? (g < MAX ? g : MAX) : 0;
  b = b > 0 ? (b < MAX ? b : MAX) : 0;
  const m = r > g ? (r > b ? r : b) : g > b ? g : b;
  if (m < 1e-7) return 0;
  fbuf[0] = m;
  let e = Math.max(-16, ((ibuf[0] >>> 23) & 255) - 127) + 16; // shared exponent, bias 15
  let d = Math.pow(2, e - 24);
  if (Math.floor(m / d + 0.5) === 512) {
    d *= 2;
    e++;
  }
  return (((e << 27) | (Math.floor(b / d + 0.5) << 18) | (Math.floor(g / d + 0.5) << 9) | Math.floor(r / d + 0.5)) >>> 0);
}

export function unpackRGB9E5(v: number): [number, number, number] {
  const s = Math.pow(2, (v >>> 27) - 24);
  return [(v & 511) * s, ((v >>> 9) & 511) * s, ((v >>> 18) & 511) * s];
}

/** Positive floats up to 65504 → half. */
export function toHalf(v: number): number {
  if (!(v > 0)) return 0;
  if (v >= 65504) return 0x7bff;
  fbuf[0] = v;
  const x = ibuf[0];
  const e = ((x >>> 23) & 255) - 112;
  if (e <= 0) return e < -10 ? 0 : ((x & 0x7fffff) | 0x800000) >> (14 - e);
  return (e << 10) | ((x >>> 13) & 0x3ff);
}

export function fromHalf(h: number): number {
  const e = (h >>> 10) & 31;
  const m = h & 1023;
  return e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15);
}

// ───────────────────────────── integer streams ─────────────────────────────

/** Bytes of older files: value + 128 for |v| ≤ 126; 255 then i16 for the rest. */
function fromBytes(b: Uint8Array): Int32Array {
  const out = new Int32Array(b.length);
  let n = 0;
  for (let p = 0; p < b.length; ) {
    const v = b[p++];
    if (v !== 255) out[n++] = v - 128;
    else {
      out[n++] = ((b[p + 1] << 24) >> 16) | b[p];
      p += 2;
    }
  }
  return out.subarray(0, n);
}

/** Largest magnitude a stream can hold. */
const limit = (v: number): number => Math.max(-32768, Math.min(32767, v));

/**
 * How the values of a section hang together (the order of the channels matters: `known` are the ones before it).
 * lm.* are planes of 8×8 blocks, vt.* differences from vertex to vertex, vo.* errors of a grid predictor.
 */
function streamOf(name: string, h: Pick<ScbHeader, 'lightmap' | 'volume'>, known: (name: string) => Int32Array): StreamKind {
  if (name.startsWith('lm.')) {
    const half = name !== 'lm.y';
    const w = half ? (h.lightmap.width + 1) >> 1 : h.lightmap.width;
    const t = half ? (h.lightmap.height + 1) >> 1 : h.lightmap.height;
    const across = Math.ceil(w / 8);
    return { kind: 'plane', across, blocks: across * Math.ceil(t / 8) };
  }
  if (name.startsWith('vt.')) {
    const k = Number(name.slice(3));
    return { kind: 'chain', along: (k === 0 ? [] : k === 1 ? [0] : k === 2 ? [0, 1] : k === 3 ? [0, 1] : k === 4 ? [0, 3] : [3, 4]).map((c) => known(`vt.${c}`)) };
  }
  return { kind: 'grid', nx: h.volume.dims[0], ny: h.volume.dims[1] };
}

// ───────────────────────────── DCT planes ─────────────────────────────

const C = new Float32Array(64); // C[u*8+x]: orthonormal DCT-II basis
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) C[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);

const ZIGZAG = (() => {
  const order: number[] = [];
  for (let s = 0; s < 15; s++) {
    const d: number[] = [];
    for (let v = 0; v < 8; v++) {
      const u = s - v;
      if (u >= 0 && u < 8) d.push(v * 8 + u);
    }
    order.push(...(s & 1 ? d : d.reverse()));
  }
  return order;
})();

const freqStep = (k: number): number => 1 + FREQ_GAIN * ((k & 7) + (k >> 3));

/** Plane (w×h floats) → quantised, frequency-ordered coefficient stream. */
function encodePlane(p: Float32Array, w: number, h: number, q: number): Int32Array {
  const bw = Math.ceil(w / 8);
  const bh = Math.ceil(h / 8);
  const n = bw * bh;
  const coef = new Int32Array(n * 64);
  const blk = new Float32Array(64);
  const tmp = new Float32Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) blk[y * 8 + x] = p[Math.min(h - 1, by * 8 + y) * w + Math.min(w - 1, bx * 8 + x)];
    for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) s += C[u * 8 + x] * blk[y * 8 + x];
      tmp[y * 8 + u] = s;
    }
    const b = by * bw + bx;
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) s += C[v * 8 + y] * tmp[y * 8 + u];
      const k = v * 8 + u;
      const t = s / (q * freqStep(k));
      // small dead zone for AC: kills denoiser residue, costs nothing visible
      coef[b * 64 + k] = k === 0 ? Math.round(t) : Math.sign(t) * Math.floor(Math.abs(t) + 0.42);
    }
  }
  const out = new Int32Array(n * 64);
  let o = 0;
  for (const k of ZIGZAG) for (let b = 0; b < n; b++) {
    let v = coef[b * 64 + k];
    if (k === 0) {
      const x = b % bw;
      const left = x > 0 ? coef[(b - 1) * 64] : 0;
      const up = b >= bw ? coef[(b - bw) * 64] : 0;
      const ul = x > 0 && b >= bw ? coef[(b - bw - 1) * 64] : 0;
      v -= x > 0 && b >= bw ? median(left, up, left + up - ul) : x > 0 ? left : up;
    }
    out[o++] = limit(v);
  }
  return out;
}

function median(a: number, b: number, c: number): number {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

function decodePlane(values: Int32Array, w: number, h: number, q: number): Float32Array {
  const bw = Math.ceil(w / 8);
  const bh = Math.ceil(h / 8);
  const n = bw * bh;
  const coef = new Float32Array(n * 64);
  const rows = new Uint8Array(n); // bit v: row v has a non-zero coefficient
  let at = 0;
  const dc = new Int32Array(n);
  for (const k of ZIGZAG) {
    const st = q * freqStep(k);
    if (k === 0) {
      for (let b = 0; b < n; b++) {
        const x = b % bw;
        const left = x > 0 ? dc[b - 1] : 0;
        const up = b >= bw ? dc[b - bw] : 0;
        const ul = x > 0 && b >= bw ? dc[b - bw - 1] : 0;
        dc[b] = values[at++] + (x > 0 && b >= bw ? median(left, up, left + up - ul) : x > 0 ? left : up);
        coef[b * 64] = dc[b] * st;
      }
    } else {
      const bit = 1 << (k >> 3);
      for (let b = 0; b < n; b++) {
        const v = values[at++];
        if (v !== 0) {
          coef[b * 64 + k] = v * st;
          rows[b] |= bit;
        }
      }
    }
  }
  const out = new Float32Array(w * h);
  const tmp = new Float32Array(64);
  const px = new Float32Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const b = by * bw + bx;
    const o = b * 64;
    const x1 = Math.min(8, w - bx * 8);
    const y1 = Math.min(8, h - by * 8);
    const base = by * 8 * w + bx * 8;
    const used = rows[b] | 1;
    // rows (u → x) for every used v
    let ac = false;
    for (let v = 0; v < 8; v++) {
      if (!(used & (1 << v))) continue;
      const i = o + v * 8;
      const c0 = coef[i], c1 = coef[i + 1], c2 = coef[i + 2], c3 = coef[i + 3], c4 = coef[i + 4], c5 = coef[i + 5], c6 = coef[i + 6], c7 = coef[i + 7];
      if (c1 !== 0 || c2 !== 0 || c3 !== 0 || c4 !== 0 || c5 !== 0 || c6 !== 0 || c7 !== 0 || v > 0) ac = true;
      for (let x = 0; x < 8; x++) {
        tmp[v * 8 + x] = c0 * C[x] + c1 * C[8 + x] + c2 * C[16 + x] + c3 * C[24 + x] + c4 * C[32 + x] + c5 * C[40 + x] + c6 * C[48 + x] + c7 * C[56 + x];
      }
    }
    if (!ac) {
      const v = coef[o] * 0.125;
      for (let y = 0; y < y1; y++) out.fill(v, base + y * w, base + y * w + x1);
      continue;
    }
    px.fill(0);
    for (let v = 0; v < 8; v++) {
      if (!(used & (1 << v))) continue;
      for (let y = 0; y < 8; y++) {
        const c = C[v * 8 + y];
        const r = y * 8;
        const t = v * 8;
        px[r] += c * tmp[t]; px[r + 1] += c * tmp[t + 1]; px[r + 2] += c * tmp[t + 2]; px[r + 3] += c * tmp[t + 3];
        px[r + 4] += c * tmp[t + 4]; px[r + 5] += c * tmp[t + 5]; px[r + 6] += c * tmp[t + 6]; px[r + 7] += c * tmp[t + 7];
      }
    }
    for (let y = 0; y < y1; y++) for (let x = 0; x < x1; x++) out[base + y * w + x] = px[y * 8 + x];
  }
  return out;
}

// ───────────────────────────── image helpers ─────────────────────────────

/** Fill texels without data from their surroundings (pull–push), so blocks and filters see no edges. */
function fillHoles(planes: Float32Array[], valid: Uint8Array, w: number, h: number): void {
  interface Level { w: number; h: number; d: Float32Array[]; a: Float32Array }
  const levels: Level[] = [{ w, h, d: planes, a: Float32Array.from(valid, (v) => (v ? 1 : 0)) }];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const L = levels[levels.length - 1];
    const W = Math.max(1, (L.w + 1) >> 1);
    const H = Math.max(1, (L.h + 1) >> 1);
    const a = new Float32Array(W * H);
    const d = planes.map(() => new Float32Array(W * H));
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      const wgt = Math.min(1, L.a[i]);
      if (wgt === 0) continue;
      const j = (y >> 1) * W + (x >> 1);
      a[j] += wgt;
      for (let k = 0; k < d.length; k++) d[k][j] += L.d[k][i] * wgt;
    }
    for (let j = 0; j < a.length; j++) if (a[j] > 0) for (const p of d) p[j] /= a[j];
    levels.push({ w: W, h: H, d, a });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const L = levels[l];
    const P = levels[l + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x;
      if (L.a[i] > 0) continue;
      // bilinear from the coarser level
      const fx = Math.max(0, Math.min(P.w - 1, (x - 0.5) / 2));
      const fy = Math.max(0, Math.min(P.h - 1, (y - 0.5) / 2));
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(P.w - 1, x0 + 1), y1 = Math.min(P.h - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      for (let k = 0; k < L.d.length; k++) {
        const s = P.d[k];
        L.d[k][i] = (s[y0 * P.w + x0] * (1 - tx) + s[y0 * P.w + x1] * tx) * (1 - ty) + (s[y1 * P.w + x0] * (1 - tx) + s[y1 * P.w + x1] * tx) * ty;
      }
      L.a[i] = 1e-6;
    }
  }
}

/**
 * Chroma at half resolution, weighted by brightness: a nearly black texel under a skirting has no colour worth
 * keeping and must not tint its lit neighbours (it showed as a red seam under brass sills). A cell that is dark as a
 * whole next to a lit one takes the colour of the lit side, because the decoder blends the two.
 */
function halveChroma(p: Float32Array, light: Float32Array, w: number, h: number): Float32Array {
  const W = (w + 1) >> 1;
  const H = (h + 1) >> 1;
  const c = new Float32Array(W * H);
  const s = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x1 = Math.min(w - 1, 2 * x + 1);
    const y1 = Math.min(h - 1, 2 * y + 1);
    let a = 0;
    let b = 0;
    for (const i of [2 * y * w + 2 * x, 2 * y * w + x1, y1 * w + 2 * x, y1 * w + x1]) {
      const l = light[i] + 1e-6;
      a += p[i] * l;
      b += l;
    }
    c[y * W + x] = a / b;
    s[y * W + x] = b / 4;
  }
  const out = c.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let a = 0;
    let b = 0;
    let top = 0;
    for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) {
      const j = v * W + u;
      a += c[j] * s[j];
      b += s[j];
      if (s[j] > top) top = s[j];
    }
    const t = Math.min(1, Math.max(0, 1 - (s[i] / top) * 6)); // 1 = black beside light
    if (t > 0) out[i] += (a / b - out[i]) * t;
  }
  return out;
}

/** Half resolution; sample j sits between texels 2j and 2j+1. */
function halve(p: Float32Array, w: number, h: number): Float32Array {
  const W = (w + 1) >> 1;
  const H = (h + 1) >> 1;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x1 = Math.min(w - 1, 2 * x + 1);
    const y1 = Math.min(h - 1, 2 * y + 1);
    out[y * W + x] = (p[2 * y * w + 2 * x] + p[2 * y * w + x1] + p[y1 * w + 2 * x] + p[y1 * w + x1]) / 4;
  }
  return out;
}

/** Bilinear upsampling that undoes `halve`. Writes row `y` of the full-size plane into `row`. */
function upRow(p: Float32Array, w: number, W: number, H: number, y: number, row: Float32Array): void {
  const fy = Math.max(0, Math.min(H - 1, (y - 0.5) / 2));
  const y0 = Math.floor(fy);
  const y1 = Math.min(H - 1, y0 + 1);
  const ty = fy - y0;
  const a = y0 * W;
  const b = y1 * W;
  for (let x = 0; x < w; x++) {
    const x0 = x === 0 ? 0 : (x - 1) >> 1;
    const x1 = x0 + 1 < W ? x0 + 1 : W - 1;
    const u = x === 0 ? 0 : x & 1 ? 0.25 : 0.75; // position (x − 0.5) / 2 … see halve()
    const v0 = p[a + x0] * (1 - u) + p[a + x1] * u;
    const v1 = p[b + x0] * (1 - u) + p[b + x1] * u;
    row[x] = v0 * (1 - ty) + v1 * ty;
  }
}

// ───────────────────────────── encode ─────────────────────────────

function split(l0: Float32Array, l1: Float32Array, n: number): Float32Array[] {
  const y = new Float32Array(n);
  const cr = new Float32Array(n);
  const cb = new Float32Array(n);
  const d = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const r = Math.max(0, l0[i * 3]);
    const g = Math.max(0, l0[i * 3 + 1]);
    const b = Math.max(0, l0[i * 3 + 2]);
    const s = r + g + b;
    y[i] = logY(lum(r, g, b));
    cr[i] = s > 1e-6 ? r / s : 1 / 3;
    cb[i] = s > 1e-6 ? b / s : 1 / 3;
    for (let k = 0; k < 3; k++) {
      const v = l1[i * 3 + k];
      d[k][i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    }
  }
  return [y, cr, cb, ...d];
}

function percentile(sorted: Float32Array, p: number): number {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
}

export function encodeScb(src: ScbSource): Uint8Array {
  const { width: w, height: h } = src.lightmap;
  const n = w * h;
  const chunks: Array<{ name: string; values: Int32Array }> = [];
  const add = (name: string, values: Int32Array): void => void chunks.push({ name, values });

  // lightmap
  const valid = src.lmValid;
  const lm = split(src.lmL0, src.lmL1, n);
  const lums: number[] = [];
  for (let i = 0; i < n; i++) if (valid[i]) lums.push(lum(src.lmL0[i * 3], src.lmL0[i * 3 + 1], src.lmL0[i * 3 + 2]));
  fillHoles(lm, valid, w, h);
  const W = (w + 1) >> 1;
  const H = (h + 1) >> 1;
  add('lm.y', encodePlane(lm[0], w, h, Q_LM.y));
  const light = new Float32Array(n);
  for (let i = 0; i < n; i++) if (valid[i]) light[i] = lum(Math.max(0, src.lmL0[i * 3]), Math.max(0, src.lmL0[i * 3 + 1]), Math.max(0, src.lmL0[i * 3 + 2]));
  ['lm.cr', 'lm.cb', 'lm.dx', 'lm.dy', 'lm.dz'].forEach((name, k) => add(name, encodePlane(k < 2 ? halveChroma(lm[k + 1], light, w, h) : halve(lm[k + 1], w, h), W, H, k < 2 ? Q_LM.c : Q_LM.d)));

  // vertices
  const vt = split(src.vtxL0, src.vtxL1, src.vertexCount);
  vt.forEach((p, k) => {
    const q = k === 0 ? Q_VTX.y : k < 3 ? Q_VTX.c : Q_VTX.d;
    const out = new Int32Array(p.length);
    let prev = 0;
    for (let i = 0; i < p.length; i++) {
      const v = Math.round(p[i] / q);
      out[i] = limit(v - prev);
      prev = v;
    }
    add(`vt.${k}`, out);
  });

  // volume
  const [nx, ny, nz] = src.volume.dims;
  const vn = nx * ny * nz;
  const vo = split(src.volL0, src.volL1, vn);
  fillVolume(vo, src.volValid, nx, ny, nz);
  vo.forEach((p, k) => {
    const q = k === 0 ? Q_VOL.y : k < 3 ? Q_VOL.c : Q_VOL.d;
    const v = Int32Array.from(p, (x) => Math.round(x / q));
    const out = new Int32Array(vn);
    for (let i = 0; i < vn; i++) out[i] = limit(v[i] - lorenzo(v, i, nx, ny));
    add(`vo.${k}`, out);
  });

  const sorted = Float32Array.from(lums).sort();
  let mean = 0;
  for (const l of lums) mean += l;
  const r4 = (v: number): number => Number(v.toPrecision(4));
  const header: ScbHeader = {
    version: SCB_VERSION,
    levelId: src.levelId, geomHash: src.geomHash, layoutHash: src.layoutHash, defHash: src.defHash,
    lightmap: { width: w, height: h },
    vertexCount: src.vertexCount,
    volume: src.volume,
    meta: src.meta,
    stats: {
      mean: r4(mean / Math.max(1, lums.length)),
      p05: r4(percentile(sorted, 0.05)), p25: r4(percentile(sorted, 0.25)), p50: r4(percentile(sorted, 0.5)),
      p75: r4(percentile(sorted, 0.75)), p95: r4(percentile(sorted, 0.95)), p99: r4(percentile(sorted, 0.99)),
    },
    sections: [],
  };
  return write(header, chunks);
}

/** Header and coded sections → file. */
function write(header: ScbHeader, streams: ReadonlyArray<{ name: string; values: Int32Array }>): Uint8Array {
  const known = new Map(streams.map((s) => [s.name, s.values]));
  const packed: Uint8Array[] = [];
  const sections: Section[] = [];
  let off = 0;
  for (const { name, values } of streams) {
    const z = encodeValues(values, streamOf(name, header, (k) => known.get(k)!));
    sections.push({ name, off, len: z.length, n: values.length });
    packed.push(z);
    off += z.length;
  }
  header.sections = sections;
  const head = new TextEncoder().encode(JSON.stringify(header));
  const zhead = deflateSync(head, { level: 9 });
  const file = new Uint8Array(12 + zhead.length + off);
  const dv = new DataView(file.buffer);
  file.set([0x53, 0x43, 0x42, 0x31]);
  dv.setUint32(4, zhead.length, true);
  dv.setUint32(8, head.length, true);
  file.set(zhead, 12);
  let p = 12 + zhead.length;
  for (const z of packed) {
    file.set(z, p);
    p += z.length;
  }
  return file;
}

function lorenzo(v: Int32Array, i: number, nx: number, ny: number): number {
  const x = i % nx;
  const y = ((i - x) / nx) % ny;
  const nxy = nx * ny;
  const z = (i - x - y * nx) / nxy;
  if (x && y) return median(v[i - 1], v[i - nx], v[i - 1] + v[i - nx] - v[i - 1 - nx]);
  return x ? v[i - 1] : y ? v[i - nx] : z ? v[i - nxy] : 0;
}

/** Cells inside solids take the average of their valid neighbours, ring by ring, so filtering never sees black. */
function fillVolume(planes: Float32Array[], valid: Uint8Array, nx: number, ny: number, nz: number): void {
  const ok = Uint8Array.from(valid);
  const n = nx * ny * nz;
  let missing: number[] = [];
  for (let i = 0; i < n; i++) if (!ok[i]) missing.push(i);
  if (missing.length === n) return;
  while (missing.length) {
    const done: Array<[number, number[]]> = [];
    const rest: number[] = [];
    for (const i of missing) {
      const x = i % nx;
      const y = ((i - x) / nx) % ny;
      const z = (i - x - y * nx) / (nx * ny);
      let wgt = 0;
      const sum = planes.map(() => 0);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const j = X + nx * (Y + ny * Z);
        if (!ok[j]) continue;
        const k = 1 / (Math.abs(dx) + Math.abs(dy) + Math.abs(dz));
        wgt += k;
        for (let p = 0; p < planes.length; p++) sum[p] += planes[p][j] * k;
      }
      if (wgt > 0) done.push([i, sum.map((s) => s / wgt)]);
      else rest.push(i);
    }
    if (!done.length) break;
    for (const [i, v] of done) {
      ok[i] = 1;
      for (let p = 0; p < planes.length; p++) planes[p][i] = v[p];
    }
    missing = rest;
  }
}

// ───────────────────────────── decode ─────────────────────────────

/** Header only (cheap): hashes, table, statistics. */
export function readScbHeader(file: Uint8Array): { header: ScbHeader; body: number } {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 12 || file[0] !== 0x53 || file[1] !== 0x43 || file[2] !== 0x42 || file[3] !== 0x31) throw new Error('not an .scb file');
  const zlen = dv.getUint32(4, true);
  const raw = inflateSync(file.subarray(12, 12 + zlen), { out: new Uint8Array(dv.getUint32(8, true)) });
  const header = JSON.parse(new TextDecoder().decode(raw)) as ScbHeader;
  if (header.version !== SCB_VERSION) throw new Error(`.scb version ${header.version}`);
  return { header, body: 12 + zlen };
}

/** The integer streams of a file, whichever way they were written. */
function streams(file: Uint8Array): { header: ScbHeader; section(name: string): Int32Array } {
  const { header, body } = readScbHeader(file);
  const done = new Map<string, Int32Array>();
  const section = (name: string): Int32Array => {
    let v = done.get(name);
    if (v) return v;
    const s = header.sections.find((x) => x.name === name);
    if (!s) throw new Error(`.scb: section ${name} missing`);
    if (body + s.off + s.len > file.length) throw new Error('.scb: file is cut off');
    const data = file.subarray(body + s.off, body + s.off + s.len);
    v = s.n !== undefined ? decodeValues(data, s.n, streamOf(name, header, section)) : fromBytes(inflateSync(data, { out: new Uint8Array(s.raw ?? 0) }));
    done.set(name, v);
    return v;
  };
  return { header, section };
}

/** The same light in the current form of the file; null when it has it already. */
export function recodeScb(file: Uint8Array): Uint8Array | null {
  const { header, section } = streams(file);
  if (header.sections.every((s) => s.n !== undefined)) return null;
  return write({ ...header }, header.sections.map((s) => ({ name: s.name, values: section(s.name) })));
}

export function decodeScb(file: Uint8Array): ScbData {
  const { header, section } = streams(file);
  // exp2 table for the log-luminance range
  const LUT = 4096;
  const span = LOG_MAX + 1 - LOG_MIN;
  const exp = new Float32Array(LUT + 2);
  for (let i = 0; i < exp.length; i++) exp[i] = Math.pow(2, LOG_MIN + (i / LUT) * span);
  const toLum = (y: number): number => {
    const f = ((y - LOG_MIN) / span) * LUT;
    if (!(f > 0)) return exp[0];
    if (f >= LUT) return exp[LUT];
    const i = f | 0;
    return exp[i] + (exp[i + 1] - exp[i]) * (f - i);
  };

  // lightmap
  const { width: w, height: h } = header.lightmap;
  const W = (w + 1) >> 1;
  const H = (h + 1) >> 1;
  const y = decodePlane(section('lm.y'), w, h, Q_LM.y);
  const half = ['lm.cr', 'lm.cb', 'lm.dx', 'lm.dy', 'lm.dz'].map((name, k) => decodePlane(section(name), W, H, k < 2 ? Q_LM.c : Q_LM.d));
  const lm0 = new Uint32Array(w * h);
  const lm1 = new Uint8Array(w * h * 4);
  const rows = half.map(() => new Float32Array(w));
  for (let j = 0; j < h; j++) {
    for (let k = 0; k < 5; k++) upRow(half[k], w, W, H, j, rows[k]);
    const [cr, cb, dx, dy, dz] = rows;
    for (let i = 0; i < w; i++) {
      const o = j * w + i;
      const r = cr[i] > 0 ? cr[i] : 0;
      const b = cb[i] > 0 ? cb[i] : 0;
      const g = 1 - r - b > 0 ? 1 - r - b : 0;
      const s = toLum(y[o]) / (0.2126 * r + 0.7152 * g + 0.0722 * b + 1e-6);
      lm0[o] = packRGB9E5(r * s, g * s, b * s);
      const q = o * 4;
      lm1[q] = clampByte(dx[i] * 127.5 + 128);
      lm1[q + 1] = clampByte(dy[i] * 127.5 + 128);
      lm1[q + 2] = clampByte(dz[i] * 127.5 + 128);
      lm1[q + 3] = 255;
    }
  }

  // vertices
  const nv = header.vertexCount;
  const vtx0 = new Uint16Array(nv * 4);
  const vtx1 = new Int8Array(nv * 4);
  {
    const rd = [0, 1, 2, 3, 4, 5].map((k) => section(`vt.${k}`));
    const v = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < nv; i++) {
      for (let k = 0; k < 6; k++) v[k] += rd[k][i];
      const r = Math.max(0, v[1] * Q_VTX.c);
      const b = Math.max(0, v[2] * Q_VTX.c);
      const g = Math.max(0, 1 - r - b);
      const s = toLum(v[0] * Q_VTX.y) / (0.2126 * r + 0.7152 * g + 0.0722 * b + 1e-6);
      const o = i * 4;
      vtx0[o] = toHalf(r * s);
      vtx0[o + 1] = toHalf(g * s);
      vtx0[o + 2] = toHalf(b * s);
      vtx0[o + 3] = 0x3c00;
      for (let k = 0; k < 3; k++) vtx1[o + k] = Math.max(-127, Math.min(127, Math.round(v[3 + k] * Q_VTX.d * 127)));
    }
  }

  // volume
  const [nx, ny, nz] = header.volume.dims;
  const vn = nx * ny * nz;
  const vol0 = new Uint32Array(vn);
  const vol1 = new Uint8Array(vn * 4);
  {
    const pl = [0, 1, 2, 3, 4, 5].map((k) => {
      const e = section(`vo.${k}`);
      const v = new Int32Array(vn);
      for (let i = 0; i < vn; i++) v[i] = e[i] + lorenzo(v, i, nx, ny);
      return v;
    });
    for (let i = 0; i < vn; i++) {
      const r = Math.max(0, pl[1][i] * Q_VOL.c);
      const b = Math.max(0, pl[2][i] * Q_VOL.c);
      const g = Math.max(0, 1 - r - b);
      const s = toLum(pl[0][i] * Q_VOL.y) / (0.2126 * r + 0.7152 * g + 0.0722 * b + 1e-6);
      vol0[i] = packRGB9E5(r * s, g * s, b * s);
      for (let k = 0; k < 3; k++) vol1[i * 4 + k] = clampByte(pl[3 + k][i] * Q_VOL.d * 127.5 + 128);
      vol1[i * 4 + 3] = 255;
    }
  }
  return { header, lm0, lm1, vtx0, vtx1, vol0, vol1 };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}
