/**
 * Typed-array procedural toolkit for the PBR texture generators: tileable value / gradient / cellular
 * noise, separable blurs, domain warping and anti-aliased stroke / disk rasterisation into float
 * fields. Everything wraps at the field edges, so textures built from it tile seamlessly.
 *
 * DOM-free and deterministic (seeded): usable on the main thread, in a worker and in Node tests.
 * Hot loops avoid closures and allocate nothing per pixel (1024² fields in a few ms per octave).
 */

/** A w×h float field (row-major, row 0 = texture v = 0, i.e. the BOTTOM row of a DataTexture). */
export interface Field {
  w: number;
  h: number;
  d: Float32Array;
}

export function field(w: number, h = w, fill = 0): Field {
  const d = new Float32Array(w * h);
  if (fill !== 0) d.fill(fill);
  return { w, h, d };
}

export function cloneField(f: Field): Field {
  return { w: f.w, h: f.h, d: new Float32Array(f.d) };
}

// ───────────────────────────── PRNG ─────────────────────────────
/** mulberry32: small, fast, deterministic. Floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash → [0, 1). */
export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ───────────────────────────── value noise ─────────────────────────────
/** Per-axis interpolation tables (lattice indices + smootherstep weights) for one octave. */
function axisTable(n: number, cells: number): { i0: Int32Array; i1: Int32Array; t: Float32Array } {
  const i0 = new Int32Array(n);
  const i1 = new Int32Array(n);
  const t = new Float32Array(n);
  const s = cells / n;
  for (let x = 0; x < n; x++) {
    const f = (x + 0.5) * s;
    const ix = Math.floor(f);
    const fr = f - ix;
    i0[x] = ix % cells;
    i1[x] = (ix + 1) % cells;
    t[x] = fr * fr * fr * (fr * (fr * 6 - 15) + 10);
  }
  return { i0, i1, t };
}

/**
 * Add one octave of tileable value noise (values in [0,1) × amp) to `out`.
 * `cx`, `cy` = lattice cells across the field (integers ⇒ seamless; cx ≠ cy ⇒ anisotropic streaks).
 */
export function addValueNoise(out: Field, cx: number, cy: number, seed: number, amp = 1): void {
  const { w, h, d } = out;
  cx = Math.max(1, Math.round(cx));
  cy = Math.max(1, Math.round(cy));
  const lat = new Float32Array(cx * cy);
  const r = rng(seed);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  const X = axisTable(w, cx);
  const Y = axisTable(h, cy);
  for (let y = 0; y < h; y++) {
    const r0 = Y.i0[y] * cx;
    const r1 = Y.i1[y] * cx;
    const ty = Y.t[y];
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = lat[r0 + X.i0[x]];
      const b = lat[r0 + X.i1[x]];
      const c = lat[r1 + X.i0[x]];
      const e = lat[r1 + X.i1[x]];
      const tx = X.t[x];
      const top = a + (b - a) * tx;
      const bot = c + (e - c) * tx;
      d[row + x] += (top + (bot - top) * ty) * amp;
    }
  }
}

/**
 * Tileable fractal value noise normalised to ≈[0,1]. Octave k has (cx·lac^k) × (cy·lac^k) cells
 * (lac should be an integer for perfect tiling; 2 by default).
 */
export function fbm(w: number, h: number, cx: number, cy: number, octaves: number, seed: number, gain = 0.5, lac = 2): Field {
  const out = field(w, h);
  let amp = 1;
  let total = 0;
  let fx = cx;
  let fy = cy;
  for (let o = 0; o < octaves; o++) {
    if (fx > w || fy > h) break;
    addValueNoise(out, fx, fy, seed + o * 7919, amp);
    total += amp;
    amp *= gain;
    fx *= lac;
    fy *= lac;
  }
  const inv = 1 / total;
  for (let i = 0; i < out.d.length; i++) out.d[i] *= inv;
  return out;
}

// ───────────────────────────── gradient noise ─────────────────────────────
/** Tileable gradient (Perlin-style) noise, one octave added to `out` (≈[-1,1] × amp). */
export function addGradientNoise(out: Field, cx: number, cy: number, seed: number, amp = 1): void {
  const { w, h, d } = out;
  cx = Math.max(1, Math.round(cx));
  cy = Math.max(1, Math.round(cy));
  const gx = new Float32Array(cx * cy);
  const gy = new Float32Array(cx * cy);
  const r = rng(seed);
  for (let i = 0; i < gx.length; i++) {
    const a = r() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  const sx = cx / w;
  const sy = cy / h;
  // per-column tables
  const xi0 = new Int32Array(w);
  const xi1 = new Int32Array(w);
  const xf = new Float32Array(w);
  const xt = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const f = (x + 0.5) * sx;
    const ix = Math.floor(f);
    const fr = f - ix;
    xi0[x] = ix % cx;
    xi1[x] = (ix + 1) % cx;
    xf[x] = fr;
    xt[x] = fr * fr * fr * (fr * (fr * 6 - 15) + 10);
  }
  const k = amp * 1.42;
  for (let y = 0; y < h; y++) {
    const f = (y + 0.5) * sy;
    const iy = Math.floor(f);
    const fy = f - iy;
    const ty = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const r0 = (iy % cy) * cx;
    const r1 = ((iy + 1) % cy) * cx;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const fx = xf[x];
      const i00 = r0 + xi0[x];
      const i10 = r0 + xi1[x];
      const i01 = r1 + xi0[x];
      const i11 = r1 + xi1[x];
      const n00 = gx[i00] * fx + gy[i00] * fy;
      const n10 = gx[i10] * (fx - 1) + gy[i10] * fy;
      const n01 = gx[i01] * fx + gy[i01] * (fy - 1);
      const n11 = gx[i11] * (fx - 1) + gy[i11] * (fy - 1);
      const tx = xt[x];
      const a = n00 + (n10 - n00) * tx;
      const b = n01 + (n11 - n01) * tx;
      d[row + x] += (a + (b - a) * ty) * k;
    }
  }
}

/** Tileable fractal gradient noise remapped to ≈[0,1] (0.5 = mean). */
export function perlin(w: number, h: number, cx: number, cy: number, octaves: number, seed: number, gain = 0.5, lac = 2): Field {
  // Low-frequency fields are evaluated at a reduced resolution (≥ 6 px per finest lattice cell) and
  // upsampled with a separable Catmull-Rom filter: same look, a fraction of the cost.
  const finest = Math.max(cx, cy) * lac ** Math.max(0, octaves - 1);
  let f = 1;
  while (f < 8 && w % (f * 2) === 0 && h % (f * 2) === 0 && w / (f * 2) >= finest * 6 && h / (f * 2) >= 32) f *= 2;
  const lw = w / f;
  const lh = h / f;
  const out = field(lw, lh);
  let amp = 1;
  let total = 0;
  let fx = cx;
  let fy = cy;
  for (let o = 0; o < octaves; o++) {
    if (fx > lw || fy > lh) break;
    addGradientNoise(out, fx, fy, seed + o * 104729, amp);
    total += amp;
    amp *= gain;
    fx *= lac;
    fy *= lac;
  }
  const inv = 0.5 / total;
  for (let i = 0; i < out.d.length; i++) out.d[i] = out.d[i] * inv + 0.5;
  return f === 1 ? out : upsample(out, f);
}

/** Catmull-Rom weights for a fractional offset t. */
function crWeights(t: number, o: Float32Array, k: number): void {
  const t2 = t * t;
  const t3 = t2 * t;
  o[k] = -0.5 * t3 + t2 - 0.5 * t;
  o[k + 1] = 1.5 * t3 - 2.5 * t2 + 1;
  o[k + 2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  o[k + 3] = 0.5 * t3 - 0.5 * t2;
}

/** Separable Catmull-Rom upsample by an integer factor (wrapped). */
export function upsample(src: Field, f: number): Field {
  const { w: sw, h: sh } = src;
  const w = sw * f;
  const h = sh * f;
  // per output coordinate: 4 source indices + 4 weights (tables for x and y)
  const table = (sn: number, n: number): { idx: Int32Array; wt: Float32Array } => {
    const idx = new Int32Array(n * 4);
    const wt = new Float32Array(n * 4);
    for (let x = 0; x < n; x++) {
      const s = (x + 0.5) / f - 0.5;
      const b = Math.floor(s);
      crWeights(s - b, wt, x * 4);
      for (let j = 0; j < 4; j++) idx[x * 4 + j] = (((b - 1 + j) % sn) + sn) % sn;
    }
    return { idx, wt };
  };
  const X = table(sw, w);
  const Y = table(sh, h);
  const tmp = new Float32Array(sh * w);
  const d = src.d;
  for (let y = 0; y < sh; y++) {
    const ro = y * sw;
    const to = y * w;
    for (let x = 0; x < w; x++) {
      const k = x * 4;
      tmp[to + x] = d[ro + X.idx[k]] * X.wt[k] + d[ro + X.idx[k + 1]] * X.wt[k + 1] + d[ro + X.idx[k + 2]] * X.wt[k + 2] + d[ro + X.idx[k + 3]] * X.wt[k + 3];
    }
  }
  const out = field(w, h);
  for (let y = 0; y < h; y++) {
    const k = y * 4;
    const r0 = Y.idx[k] * w;
    const r1 = Y.idx[k + 1] * w;
    const r2 = Y.idx[k + 2] * w;
    const r3 = Y.idx[k + 3] * w;
    const w0 = Y.wt[k];
    const w1 = Y.wt[k + 1];
    const w2 = Y.wt[k + 2];
    const w3 = Y.wt[k + 3];
    const o = y * w;
    for (let x = 0; x < w; x++) out.d[o + x] = tmp[r0 + x] * w0 + tmp[r1 + x] * w1 + tmp[r2 + x] * w2 + tmp[r3 + x] * w3;
  }
  return out;
}

// ───────────────────────────── cellular noise ─────────────────────────────
export interface Cells {
  /** Distance to the nearest feature point, in cell units (≈0‥0.9). */
  f1: Field;
  /** Distance to the second-nearest feature point (f2 − f1 ⇒ cell borders). */
  f2: Field;
  /** Per-pixel random value of the nearest cell (stable per cell: colour each granule). */
  id: Field;
}

/** Tileable Worley noise with one jittered feature point per cell. */
export function worley(w: number, h: number, cx: number, cy: number, seed: number, jitter = 0.9): Cells {
  cx = Math.max(1, Math.round(cx));
  cy = Math.max(1, Math.round(cy));
  const px = new Float32Array(cx * cy);
  const py = new Float32Array(cx * cy);
  const pv = new Float32Array(cx * cy);
  const r = rng(seed);
  for (let i = 0; i < px.length; i++) {
    px[i] = 0.5 + (r() - 0.5) * jitter;
    py[i] = 0.5 + (r() - 0.5) * jitter;
    pv[i] = r();
  }
  const f1 = field(w, h);
  const f2 = field(w, h);
  const id = field(w, h);
  // per-column: local x and the three neighbour cell columns
  const lxT = new Float32Array(w);
  const cols = new Int32Array(w * 3);
  for (let x = 0; x < w; x++) {
    const fx = ((x + 0.5) * cx) / w;
    const ix = Math.floor(fx);
    lxT[x] = fx - ix;
    cols[x * 3] = (ix - 1 + cx) % cx;
    cols[x * 3 + 1] = ix % cx;
    cols[x * 3 + 2] = (ix + 1) % cx;
  }
  for (let y = 0; y < h; y++) {
    const fy = ((y + 0.5) * cy) / h;
    const iy = Math.floor(fy);
    const ly = fy - iy;
    const r0 = ((iy - 1 + cy) % cy) * cx;
    const r1 = (iy % cy) * cx;
    const r2 = ((iy + 1) % cy) * cx;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const lx = lxT[x];
      let d1 = 1e9;
      let d2 = 1e9;
      let v = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const rb = oy < 0 ? r0 : oy > 0 ? r2 : r1;
        const ddy = oy - ly;
        for (let ox = -1; ox <= 1; ox++) {
          const k = rb + cols[x * 3 + ox + 1];
          const dx = ox + px[k] - lx;
          const dy = ddy + py[k];
          const dd = dx * dx + dy * dy;
          if (dd < d1) {
            d2 = d1;
            d1 = dd;
            v = pv[k];
          } else if (dd < d2) d2 = dd;
        }
      }
      const i = row + x;
      f1.d[i] = Math.sqrt(d1);
      f2.d[i] = Math.sqrt(d2);
      id.d[i] = v;
    }
  }
  return { f1, f2, id };
}

// ───────────────────────────── filters ─────────────────────────────
/** In-place separable box blur with wrap-around; `passes` ≥ 2 approximates a Gaussian. */
export function blur(f: Field, rx: number, ry = rx, passes = 2): Field {
  const { w, h, d } = f;
  rx = Math.min(Math.max(0, Math.round(rx)), (w >> 1) - 1);
  ry = Math.min(Math.max(0, Math.round(ry)), (h >> 1) - 1);
  const row = new Float32Array(w);
  const addX = new Int32Array(w);
  const subX = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    addX[x] = (x + rx + 1) % w;
    subX[x] = (x - rx + w) % w;
  }
  const colSum = new Float64Array(w);
  const out = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    if (rx > 0) {
      const inv = 1 / (rx * 2 + 1);
      for (let y = 0; y < h; y++) {
        const o = y * w;
        let s = 0;
        for (let k = -rx; k <= rx; k++) s += d[o + ((k + w) % w)];
        for (let x = 0; x < w; x++) {
          row[x] = s * inv;
          s += d[o + addX[x]] - d[o + subX[x]];
        }
        d.set(row, o);
      }
    }
    if (ry > 0) {
      // running column sums, processed row by row (cache friendly)
      const inv = 1 / (ry * 2 + 1);
      colSum.fill(0);
      for (let k = -ry; k <= ry; k++) {
        const o = ((k + h) % h) * w;
        for (let x = 0; x < w; x++) colSum[x] += d[o + x];
      }
      for (let y = 0; y < h; y++) {
        const o = y * w;
        const oa = ((y + ry + 1) % h) * w;
        const os = ((y - ry + h) % h) * w;
        for (let x = 0; x < w; x++) {
          out[o + x] = colSum[x] * inv;
          colSum[x] += d[oa + x] - d[os + x];
        }
      }
      d.set(out);
    }
  }
  return f;
}

/** Bilinear sample with wrap-around at fractional pixel coordinates. */
export function sample(f: Field, x: number, y: number): number {
  const { w, h, d } = f;
  x -= 0.5;
  y -= 0.5;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = x - ix;
  const ty = y - iy;
  const x0 = ((ix % w) + w) % w;
  const x1 = (x0 + 1) % w;
  const y0 = ((iy % h) + h) % h;
  const y1 = (y0 + 1) % h;
  const a = d[y0 * w + x0];
  const b = d[y0 * w + x1];
  const c = d[y1 * w + x0];
  const e = d[y1 * w + x1];
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + e) * tx * ty;
}

/** Domain warp: out(x,y) = src(x + ax·(wx−0.5), y + ay·(wy−0.5)) (amounts in pixels). */
export function warp(src: Field, wx: Field, wy: Field, ax: number, ay = ax): Field {
  const out = field(src.w, src.h);
  const { w, h } = src;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      out.d[i] = sample(src, x + 0.5 + ax * (wx.d[i] - 0.5), y + 0.5 + ay * (wy.d[i] - 0.5));
    }
  }
  return out;
}

/** Resample a field to a new (power-of-two friendly) size: box filter down, bilinear up. */
export function resize(f: Field, w: number, h = w): Field {
  if (w === f.w && h === f.h) return f;
  const out = field(w, h);
  if (w < f.w && f.w % w === 0 && f.h % h === 0) {
    const kx = f.w / w;
    const ky = f.h / h;
    const inv = 1 / (kx * ky);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let j = 0; j < ky; j++) {
          const row = (y * ky + j) * f.w + x * kx;
          for (let i = 0; i < kx; i++) s += f.d[row + i];
        }
        out.d[y * w + x] = s * inv;
      }
    }
    return out;
  }
  const sx = f.w / w;
  const sy = f.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.d[y * w + x] = sample(f, (x + 0.5) * sx, (y + 0.5) * sy);
  return out;
}

// ───────────────────────────── value shaping ─────────────────────────────
/** Normalise to [0,1] by the field's own min/max. */
export function normalize(f: Field): Field {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < f.d.length; i++) {
    const v = f.d[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const k = hi > lo ? 1 / (hi - lo) : 0;
  for (let i = 0; i < f.d.length; i++) f.d[i] = (f.d[i] - lo) * k;
  return f;
}

/** Contrast around 0.5, clamped to [0,1]. */
export function contrast(f: Field, k: number, mid = 0.5): Field {
  for (let i = 0; i < f.d.length; i++) {
    const v = (f.d[i] - mid) * k + 0.5;
    f.d[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return f;
}

/** smoothstep(e0, e1, v) applied in place. */
export function smooth(f: Field, e0: number, e1: number): Field {
  const k = 1 / (e1 - e0);
  for (let i = 0; i < f.d.length; i++) {
    let t = (f.d[i] - e0) * k;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    f.d[i] = t * t * (3 - 2 * t);
  }
  return f;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(e0: number, e1: number, v: number): number {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// ───────────────────────────── rasterisation ─────────────────────────────
export type Blend = 'max' | 'min' | 'add' | 'mix';

function blendPx(d: Float32Array, i: number, value: number, cov: number, mode: Blend): void {
  if (cov <= 0) return;
  switch (mode) {
    case 'max': {
      const v = value * cov;
      if (v > d[i]) d[i] = v;
      break;
    }
    case 'min': {
      const v = d[i] + (value - d[i]) * cov;
      if (v < d[i]) d[i] = v;
      break;
    }
    case 'add':
      d[i] += value * cov;
      break;
    default:
      d[i] += (value - d[i]) * cov;
  }
}

/**
 * Anti-aliased capsule stroke from (x0,y0) to (x1,y1) with radius r0→r1 (pixels), wrapped.
 * `profile` 'flat' = solid coverage; 'round' = dome cross-section (heights: ridges / grooves).
 */
export function stroke(
  f: Field,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r0: number,
  r1: number,
  value: number,
  mode: Blend = 'max',
  profile: 'flat' | 'round' = 'flat',
): void {
  const { w, h, d } = f;
  const rm = Math.max(r0, r1);
  const minX = Math.floor(Math.min(x0, x1) - rm - 1);
  const maxX = Math.ceil(Math.max(x0, x1) + rm + 1);
  const minY = Math.floor(Math.min(y0, y1) - rm - 1);
  const maxY = Math.ceil(Math.max(y0, y1) + rm + 1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1e-9;
  for (let py = minY; py <= maxY; py++) {
    const wy = ((py % h) + h) % h;
    const cy = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const cx = px + 0.5;
      let t = ((cx - x0) * dx + (cy - y0) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x0 + dx * t - cx;
      const ey = y0 + dy * t - cy;
      const dist = Math.sqrt(ex * ex + ey * ey);
      const r = r0 + (r1 - r0) * t;
      let cov: number;
      if (profile === 'round') {
        const q = dist / Math.max(r, 0.35);
        cov = q >= 1 ? 0 : Math.sqrt(1 - q * q);
      } else {
        cov = r + 0.5 - dist;
        cov = cov < 0 ? 0 : cov > 1 ? 1 : cov;
      }
      if (cov > 0) blendPx(d, wy * w + (((px % w) + w) % w), value, cov, mode);
    }
  }
}

/** A polyline of strokes (radius tapering from r0 to r1 along the whole line). */
export function polyline(f: Field, pts: number[], r0: number, r1: number, value: number, mode: Blend = 'max', profile: 'flat' | 'round' = 'flat'): void {
  const n = pts.length / 2 - 1;
  for (let k = 0; k < n; k++) {
    const ra = r0 + (r1 - r0) * (k / n);
    const rb = r0 + (r1 - r0) * ((k + 1) / n);
    stroke(f, pts[k * 2], pts[k * 2 + 1], pts[k * 2 + 2], pts[k * 2 + 3], ra, rb, value, mode, profile);
  }
}

/** Anti-aliased disk / dome (wrapped). profile: 'flat' | 'dome' | 'cone'. */
export function disk(f: Field, x: number, y: number, r: number, value: number, mode: Blend = 'max', profile: 'flat' | 'dome' | 'cone' = 'flat'): void {
  const { w, h, d } = f;
  const minX = Math.floor(x - r - 1);
  const maxX = Math.ceil(x + r + 1);
  const minY = Math.floor(y - r - 1);
  const maxY = Math.ceil(y + r + 1);
  for (let py = minY; py <= maxY; py++) {
    const wy = ((py % h) + h) % h;
    const ey = py + 0.5 - y;
    for (let px = minX; px <= maxX; px++) {
      const ex = px + 0.5 - x;
      const dist = Math.sqrt(ex * ex + ey * ey);
      let cov: number;
      if (profile === 'flat') {
        cov = r + 0.5 - dist;
        cov = cov < 0 ? 0 : cov > 1 ? 1 : cov;
      } else {
        const q = dist / Math.max(r, 0.35);
        if (q >= 1) continue;
        cov = profile === 'dome' ? Math.sqrt(1 - q * q) : 1 - q;
      }
      if (cov > 0) blendPx(d, wy * w + (((px % w) + w) % w), value, cov, mode);
    }
  }
}

/** Fill an axis-aligned rectangle (pixel coordinates, wrapped) with anti-aliased edges. */
export function rect(f: Field, x0: number, y0: number, x1: number, y1: number, value: number, mode: Blend = 'mix'): void {
  const { w, h, d } = f;
  for (let py = Math.floor(y0); py < Math.ceil(y1); py++) {
    const cy = Math.min(py + 1, y1) - Math.max(py, y0);
    const wy = ((py % h) + h) % h;
    for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
      const cx = Math.min(px + 1, x1) - Math.max(px, x0);
      blendPx(d, wy * w + (((px % w) + w) % w), value, cx * cy, mode);
    }
  }
}
