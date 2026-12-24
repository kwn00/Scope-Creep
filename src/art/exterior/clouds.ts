/**
 * Art-directed cloud placement: a CPU port of the sky shader's cloud density (glsl.ts) used to pick,
 * per level, a cloud-field offset whose coverage in the part of the sky the player will actually see
 * (low elevations through windows, the zenith through the atrium roof) lands near a target — no
 * level gets an empty sky or a solid overcast by bad luck.
 */
import type { ExteriorLook } from './presets';

const fract = (x: number): number => x - Math.floor(x);

function hash(px: number, py: number): number {
  let x = fract(px * 0.1031);
  let y = fract(py * 0.1031);
  let z = fract(px * 0.1031);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d;
  y += d;
  z += d;
  return fract((x + y) * z);
}

function noise(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const e = hash(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (e - c) * ux) * uy;
}

function fbm(px: number, py: number, oct: number, norm: number): number {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < oct; i++) {
    s += a * noise(px, py);
    const nx = 1.6 * px - 1.2 * py + 1.7;
    const ny = 1.2 * px + 1.6 * py + 1.7;
    px = nx;
    py = ny;
    a *= 0.5;
  }
  return s / norm;
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function density(px: number, py: number, coverage: number): number {
  const wx = fbm(px * 0.45 + 3.1, py * 0.45 + 3.1, 3, 0.875) - 0.5;
  const wy = fbm(px * 0.45 + 7.7, py * 0.45 + 7.7, 3, 0.875) - 0.5;
  const base = fbm(px + wx * 1.4, py + wy * 1.4, 6, 0.984);
  const thr = 0.72 + (0.36 - 0.72) * coverage;
  return smooth(thr, thr + 0.11, base) * (0.75 + 0.25 * smooth(thr + 0.05, thr + 0.25, base));
}

/** Share of the sky covered by cloud for an offset, in `rows` bands of elevation between lo and hi degrees. */
function coverageAt(look: ExteriorLook, ox: number, oy: number, lo: number, hi: number, rows = 3): number[] {
  const c = look.clouds;
  return Array.from({ length: rows }, (_, e) => {
    const el = ((lo + ((hi - lo) * (e + 0.5)) / rows) * Math.PI) / 180;
    let hit = 0;
    for (let k = 0; k < 20; k++) {
      const az = (k / 20) * Math.PI * 2 + e * 0.3;
      const dy = Math.sin(el);
      const h = Math.cos(el);
      const t = c.altitude / dy;
      const px = Math.sin(az) * h * t * c.scale + ox;
      const py = Math.cos(az) * h * t * c.scale + oy;
      if (density(px, py, c.coverage) > 0.35) hit++;
    }
    return hit / 20;
  });
}

/**
 * Pick a cloud offset for this level (deterministic in `seed`). `painted`: the clouds stand still in the captured sky (tier low), where
 * one big cloud overhead would be all that a tall window ever shows: every band of the sky up to 60 degrees has to be mixed then.
 */
export function chooseCloudOffset(look: ExteriorLook, seed: number, atrium: boolean, painted = false): [number, number] {
  const [lo, hi] = atrium ? [35, 85] : painted ? [6, 60] : [5, 32];
  const target = look.clouds.coverage >= 0.7 ? 0.75 : painted ? 0.35 : 0.42;
  let best: [number, number] = [0, 0];
  let bestErr = Infinity;
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < (painted ? 40 : 14); i++) {
    const ox = rnd() * 170;
    const oy = rnd() * 170;
    const bands = coverageAt(look, ox, oy, lo, hi, painted ? 5 : 3);
    const err = painted ? Math.max(...bands.map((c) => Math.abs(c - target))) : Math.abs(bands.reduce((a, c) => a + c, 0) / bands.length - target);
    if (err < bestErr) {
      bestErr = err;
      best = [ox, oy];
      if (err < 0.04) break;
    }
  }
  return best;
}
