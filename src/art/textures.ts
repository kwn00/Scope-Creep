/**
 * Procedural canvas painters for the tiling world materials. Each painter returns canvases for one
 * texture repeat; materials.ts turns them into textures and decides how many metres a repeat covers.
 * All painters are deterministic (seeded) and seamless.
 */
import {
  type Canvas2D,
  canvasToHeight,
  contrast,
  fbm,
  FONT_HAND,
  heightToNormal,
  hexToRgb,
  makeCanvas,
  paintPixels,
  rng,
  speckle,
} from './util';

export interface PaintedSet {
  map: Canvas2D;
  normal?: Canvas2D;
  rough?: Canvas2D;
  emissive?: Canvas2D;
}

const TAU = Math.PI * 2;

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function greyCanvas(values: Float32Array, w: number, h: number, lo: number, hi: number): Canvas2D {
  const c = makeCanvas(w, h);
  paintPixels(c, (_x, _y, i, px, o) => {
    const v = (lo + (hi - lo) * values[i]) * 255;
    px[o] = v;
    px[o + 1] = v;
    px[o + 2] = v;
  });
  return c;
}

// ───────────────────────────── carpet ─────────────────────────────
/** 1 m repeat: 2×2 quarter-turned carpet tiles (0.5 m) with a fine loop-pile weave. */
export function paintCarpet(base: string, fleck: string, seed: number, loopAccent: number): PaintedSet {
  const S = 512;
  const TILE = 256;
  const c = makeCanvas(S, S);
  const mott = fbm(S, S, 4, 4, 4, seed, 0.55);
  const fine = fbm(S, S, 128, 128, 2, seed + 1, 0.6);
  const height = new Float32Array(S * S);
  const [r, g, b] = hexToRgb(base);
  const tileShade = [0.035, -0.03, -0.02, 0.025];
  paintPixels(c, (x, y, i, px, o) => {
    const tx = (x / TILE) | 0;
    const ty = (y / TILE) | 0;
    const quarter = (tx + ty) & 1;
    const lx = x - tx * TILE;
    const ly = y - ty * TILE;
    const across = quarter ? lx : ly;
    const along = quarter ? ly : lx;
    // loop pile: rows of little loops, every other row staggered by half a loop
    const row = (across / 4) | 0;
    const rib = 0.5 + 0.5 * Math.sin((across / 4) * TAU);
    const loop = 0.5 + 0.5 * Math.sin((along / 4) * TAU + (row & 1) * Math.PI);
    const pile = rib * loop;
    // a larger, very subtle woven motif (makes the "loop pattern" visible at mid distance)
    const motif = Math.sin((lx / TILE) * TAU * 8) * Math.sin((ly / TILE) * TAU * 8);
    const seam = lx < 1 || ly < 1 ? 1 : 0;
    const shade =
      1 +
      (mott[i] - 0.5) * 0.14 +
      (fine[i] - 0.5) * 0.22 +
      (pile - 0.25) * 0.12 +
      tileShade[ty * 2 + tx] +
      motif * loopAccent -
      seam * 0.1;
    px[o] = clamp255(r * shade);
    px[o + 1] = clamp255(g * shade);
    px[o + 2] = clamp255(b * shade);
    height[i] = pile * 0.5 + fine[i] * 0.5 - seam * 0.6;
  });
  speckle(c, 900, fleck, 0.5, 1.2, 0.35, seed + 7);
  speckle(c, 500, '#ffffff', 0.4, 1.0, 0.08, seed + 8);
  return { map: c, normal: heightToNormal(height, S, S, 1.1) };
}

// ───────────────────────────── painted drywall ─────────────────────────────
/** 2 m repeat: matte paint with very soft roller unevenness and orange-peel micro texture. */
export function paintWall(base: string, seed: number): PaintedSet {
  const S = 512;
  const c = makeCanvas(S, S);
  const low = fbm(S, S, 3, 3, 4, seed, 0.5);
  const peel = fbm(S, S, 96, 96, 2, seed + 3, 0.5);
  const roller = fbm(S, S, 1, 24, 2, seed + 5, 0.5); // faint vertical roller streaks
  const [r, g, b] = hexToRgb(base);
  paintPixels(c, (_x, _y, i, px, o) => {
    const s = 1 + (low[i] - 0.5) * 0.05 + (peel[i] - 0.5) * 0.025 + (roller[i] - 0.5) * 0.02;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
  });
  return { map: c, normal: heightToNormal(peel, S, S, 0.9) };
}

// ───────────────────────────── acoustic ceiling ─────────────────────────────
/** 1.2 m repeat: 2×2 acoustic tiles (0.6 m) in a T-bar grid, fissured surface. */
export function paintCeiling(seed: number): PaintedSet {
  const S = 512;
  const TILE = 256;
  const BAR = 5; // half bar width in px (≈ 2.4 cm total)
  const c = makeCanvas(S, S);
  const hc = makeCanvas(S, S);
  const fine = fbm(S, S, 64, 64, 3, seed, 0.6);
  const [r, g, b] = hexToRgb('#f3f1ea');
  const height = new Float32Array(S * S);
  paintPixels(c, (x, y, i, px, o) => {
    const lx = x % TILE;
    const ly = y % TILE;
    const dx = Math.min(lx, TILE - lx);
    const dy = Math.min(ly, TILE - ly);
    const d = Math.min(dx, dy);
    let s: number;
    let hgt: number;
    if (d < BAR) {
      // painted steel T-bar, slight highlight in the middle
      s = 0.965 + (d < 1.5 ? 0.02 : 0);
      hgt = 1;
    } else {
      // tegular tile: recessed edge shadow then flat fissured face
      const edge = Math.min(1, (d - BAR) / 7);
      s = 0.86 + 0.14 * edge + (fine[i] - 0.5) * 0.06;
      hgt = 0.35 + 0.4 * edge + fine[i] * 0.08;
    }
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s * 0.995);
    height[i] = hgt;
  });
  // fissures: short wandering worms, generated once and drawn into colour + height
  const rand = rng(seed + 11);
  const fissures: Array<{ pts: number[]; w: number; a: number }> = [];
  for (let k = 0; k < 520; k++) {
    let x = rand() * S;
    let y = rand() * S;
    const lx = x % TILE;
    const ly = y % TILE;
    if (Math.min(lx, TILE - lx, ly, TILE - ly) < BAR + 9) continue;
    let a = rand() * TAU;
    const pts = [x, y];
    const n = 2 + ((rand() * 4) | 0);
    for (let s = 0; s < n; s++) {
      a += (rand() - 0.5) * 1.6;
      x += Math.cos(a) * 3.5;
      y += Math.sin(a) * 3.5;
      pts.push(x, y);
    }
    fissures.push({ pts, w: 0.8 + rand() * 1.2, a: 0.5 + 0.5 * rand() });
  }
  const drawFissures = (ctx: CanvasRenderingContext2D, color: string, alpha: number): void => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    for (const f of fissures) {
      ctx.globalAlpha = alpha * f.a;
      ctx.lineWidth = f.w;
      ctx.beginPath();
      ctx.moveTo(f.pts[0], f.pts[1]);
      for (let k = 2; k < f.pts.length; k += 2) ctx.lineTo(f.pts[k], f.pts[k + 1]);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawFissures(c.ctx, '#b9b2a4', 0.55);
  const hImg = hc.ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = height[i] * 255;
    hImg.data[i * 4] = v;
    hImg.data[i * 4 + 1] = v;
    hImg.data[i * 4 + 2] = v;
    hImg.data[i * 4 + 3] = 255;
  }
  hc.ctx.putImageData(hImg, 0, 0);
  drawFissures(hc.ctx, '#000000', 0.3);
  speckle(c, 1600, '#c9c2b4', 0.5, 1.1, 0.45, seed + 12);
  speckle(hc, 1600, '#000000', 0.5, 1.1, 0.25, seed + 12);
  return { map: c, normal: heightToNormal(canvasToHeight(hc), S, S, 2.2) };
}

// ───────────────────────────── board-formed concrete ─────────────────────────────
/** 2.4 m repeat: 2×2 cast panels (1.2 m) with soft blotches, pores and a few hairline cracks. */
export function paintConcrete(seed: number): PaintedSet {
  const S = 512;
  const P = 256;
  const c = makeCanvas(S, S);
  const blot = contrast(fbm(S, S, 3, 3, 5, seed, 0.55), 1.6);
  const fine = fbm(S, S, 48, 48, 3, seed + 1, 0.55);
  const streak = fbm(S, S, 6, 1, 3, seed + 2, 0.5); // faint water staining
  const [r, g, b] = hexToRgb('#8e8c87');
  const height = new Float32Array(S * S);
  const panelShade = [0.025, -0.02, -0.01, 0.03];
  paintPixels(c, (x, y, i, px, o) => {
    const px0 = (x / P) | 0;
    const py0 = (y / P) | 0;
    const lx = x - px0 * P;
    const ly = y - py0 * P;
    const seam = lx < 1.5 || ly < 1.5 ? 1 : 0;
    const s =
      1 +
      (blot[i] - 0.5) * 0.18 +
      (fine[i] - 0.5) * 0.1 +
      (streak[i] - 0.5) * 0.06 +
      panelShade[py0 * 2 + px0] -
      seam * 0.14;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s * 1.01);
    height[i] = blot[i] * 0.25 + fine[i] * 0.35 - seam * 0.5;
  });
  speckle(c, 2600, '#55524d', 0.4, 1.3, 0.4, seed + 3);
  speckle(c, 700, '#c9c5bd', 0.4, 1.0, 0.22, seed + 4);
  // hairline cracks (wrapped so the tile stays seamless)
  const rand = rng(seed + 5);
  const { ctx } = c;
  ctx.save();
  ctx.strokeStyle = '#4a4743';
  ctx.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    let x = rand() * S;
    let y = rand() * S;
    let a = rand() * TAU;
    const pts: number[] = [x, y];
    for (let sgm = 0; sgm < 14; sgm++) {
      a += (rand() - 0.5) * 0.9;
      x += Math.cos(a) * 6;
      y += Math.sin(a) * 6;
      pts.push(x, y);
    }
    ctx.globalAlpha = 0.18 + rand() * 0.12;
    ctx.lineWidth = 0.7 + rand() * 0.5;
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]] as const) {
      ctx.beginPath();
      ctx.moveTo(pts[0] + ox, pts[1] + oy);
      for (let q = 2; q < pts.length; q += 2) ctx.lineTo(pts[q] + ox, pts[q + 1] + oy);
      ctx.stroke();
    }
  }
  ctx.restore();
  return { map: c, normal: heightToNormal(height, S, S, 1.6) };
}

// ───────────────────────────── floor tiles ─────────────────────────────
/** 1.2 m repeat: 4×4 glazed tiles (0.3 m) with grout. Returns roughness too. */
export function paintTile(seed: number): PaintedSet {
  const S = 512;
  const T = 128;
  const G = 1.6; // half grout width px
  const c = makeCanvas(S, S);
  const mott = fbm(S, S, 16, 16, 3, seed, 0.55);
  const rand = rng(seed + 1);
  const tileVar: number[] = [];
  for (let i = 0; i < 16; i++) tileVar.push((rand() - 0.5) * 0.05);
  const [r, g, b] = hexToRgb('#e2ded5');
  const [gr, gg, gb] = hexToRgb('#a9a397');
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  paintPixels(c, (x, y, i, px, o) => {
    const tx = (x / T) | 0;
    const ty = (y / T) | 0;
    const lx = x - tx * T;
    const ly = y - ty * T;
    const d = Math.min(lx, T - lx, ly, T - ly);
    if (d < G) {
      px[o] = gr;
      px[o + 1] = gg;
      px[o + 2] = gb;
      height[i] = 0;
      rough[i] = 0.9;
    } else {
      const bevel = Math.min(1, (d - G) / 2.5);
      const glaze = 1 + ((lx + ly) / (2 * T) - 0.5) * 0.025; // soft directional sheen
      const s = (1 + tileVar[ty * 4 + tx] + (mott[i] - 0.5) * 0.05) * glaze * (0.93 + 0.07 * bevel);
      px[o] = clamp255(r * s);
      px[o + 1] = clamp255(g * s);
      px[o + 2] = clamp255(b * s);
      height[i] = 0.6 + 0.4 * bevel;
      rough[i] = 0.22 + (mott[i] - 0.5) * 0.1;
    }
  });
  return {
    map: c,
    normal: heightToNormal(height, S, S, 1.4),
    rough: greyCanvas(rough, S, S, 0, 1),
  };
}

// ───────────────────────────── light wood ─────────────────────────────
/** 1 m repeat: light oak veneer strips (12.5 cm) with flowing grain along u. */
export function paintWood(seed: number): PaintedSet {
  const S = 512;
  const STRIP = 64;
  const c = makeCanvas(S, S);
  const warp = fbm(S, S, 2, 16, 4, seed, 0.55);
  const fine = fbm(S, S, 4, 128, 2, seed + 1, 0.5);
  const pores = fbm(S, S, 128, 256, 1, seed + 2, 0.5);
  const rand = rng(seed + 3);
  const strips: Array<{ tone: number; phase: number; freq: number }> = [];
  for (let k = 0; k < S / STRIP; k++) {
    strips.push({ tone: (rand() - 0.5) * 0.08, phase: rand() * 10, freq: 3 + rand() * 3 });
  }
  const light = hexToRgb('#ddbd91');
  const dark = hexToRgb('#b88a59');
  const height = new Float32Array(S * S);
  paintPixels(c, (x, y, i, px, o) => {
    const si = (y / STRIP) | 0;
    const st = strips[si];
    const ly = (y - si * STRIP) / STRIP;
    const ring = ly * st.freq + warp[i] * 3.2 + st.phase;
    const f = ring - Math.floor(ring);
    const line = Math.pow(Math.max(0, Math.sin(f * Math.PI)), 6);
    const t = Math.min(1, Math.max(0, 0.25 + line * 0.55 + (fine[i] - 0.5) * 0.5 + (pores[i] - 0.5) * 0.25));
    const seam = y % STRIP === 0 ? 0.06 : 0;
    const s = 1 + st.tone - seam;
    px[o] = clamp255((light[0] + (dark[0] - light[0]) * t) * s);
    px[o + 1] = clamp255((light[1] + (dark[1] - light[1]) * t) * s);
    px[o + 2] = clamp255((light[2] + (dark[2] - light[2]) * t) * s);
    height[i] = 1 - line * 0.4 - pores[i] * 0.2 - seam * 4;
    void x;
  });
  return { map: c, normal: heightToNormal(height, S, S, 0.8) };
}

// ───────────────────────────── brushed metal ─────────────────────────────
export function paintMetal(seed: number): PaintedSet {
  const S = 512;
  const c = makeCanvas(S, S);
  // fine, low-contrast brushing in colour (robust when callers stretch UVs); the anisotropic feel
  // comes mostly from the roughness + normal streaks
  const streak = fbm(S, S, 2, 256, 2, seed, 0.6);
  const streak2 = fbm(S, S, 4, 128, 2, seed + 1, 0.5);
  const blot = fbm(S, S, 3, 3, 3, seed + 2, 0.5);
  const [r, g, b] = hexToRgb('#aeb5bd');
  const rough = new Float32Array(S * S);
  const height = new Float32Array(S * S);
  paintPixels(c, (_x, _y, i, px, o) => {
    const s = 1 + (streak[i] - 0.5) * 0.045 + (streak2[i] - 0.5) * 0.03 + (blot[i] - 0.5) * 0.06;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
    rough[i] = 0.34 + (streak[i] - 0.5) * 0.14 + (blot[i] - 0.5) * 0.1;
    height[i] = streak[i] * 0.7 + streak2[i] * 0.3;
  });
  speckle(c, 300, '#7d848c', 0.4, 1.0, 0.25, seed + 3);
  return { map: c, normal: heightToNormal(height, S, S, 0.5), rough: greyCanvas(rough, S, S, 0, 1) };
}

// ───────────────────────────── hazard stripes ─────────────────────────────
/** 0.5 m repeat: worn 45° yellow/black safety stripes. */
export function paintHazard(seed: number): PaintedSet {
  const S = 256;
  const PERIOD = 128; // along an axis ⇒ 0.25 m
  const c = makeCanvas(S, S);
  const wear = contrast(fbm(S, S, 6, 6, 4, seed, 0.55), 2.2);
  const fine = fbm(S, S, 64, 64, 2, seed + 1, 0.5);
  const Y = hexToRgb('#f4c22b');
  const K = hexToRgb('#23252a');
  const D = hexToRgb('#b3a582');
  paintPixels(c, (x, y, i, px, o) => {
    const p = (((x + y) % PERIOD) + PERIOD) % PERIOD;
    // anti-aliased edges at p = 0 and p = PERIOD/2
    const e1 = Math.min(p, PERIOD - p);
    const e2 = Math.abs(p - PERIOD / 2);
    const yellow = p < PERIOD / 2 ? 1 : 0;
    const edge = Math.min(e1, e2) / Math.SQRT2;
    const aa = Math.min(1, edge / 0.8);
    const t = yellow ? 0.5 + 0.5 * aa : 0.5 - 0.5 * aa;
    let rr = K[0] + (Y[0] - K[0]) * t;
    let gg = K[1] + (Y[1] - K[1]) * t;
    let bb = K[2] + (Y[2] - K[2]) * t;
    const w = Math.max(0, wear[i] - 0.72) * 0.9; // light scuffing on the most worn patches
    rr += (D[0] - rr) * w;
    gg += (D[1] - gg) * w;
    bb += (D[2] - bb) * w;
    const s = 1 + (fine[i] - 0.5) * 0.12;
    px[o] = clamp255(rr * s);
    px[o + 1] = clamp255(gg * s);
    px[o + 2] = clamp255(bb * s);
  });
  // scratches
  const rand = rng(seed + 2);
  const { ctx } = c;
  ctx.save();
  ctx.strokeStyle = '#d9d2bd';
  for (let k = 0; k < 60; k++) {
    ctx.globalAlpha = 0.12 + rand() * 0.2;
    ctx.lineWidth = 0.6 + rand() * 0.8;
    const x = rand() * S;
    const y = rand() * S;
    const a = rand() * TAU;
    const l = 6 + rand() * 26;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  ctx.restore();
  return { map: c };
}

// ───────────────────────────── whiteboard ─────────────────────────────
/** 2 m repeat: glossy board with faint ghosting of erased marker. */
export function paintWhiteboard(seed: number): PaintedSet {
  const S = 512;
  const c = makeCanvas(S, S);
  const rc = makeCanvas(S, S);
  const low = fbm(S, S, 4, 4, 3, seed, 0.5);
  const [r, g, b] = hexToRgb('#f6f7f5');
  paintPixels(c, (_x, _y, i, px, o) => {
    const s = 1 + (low[i] - 0.5) * 0.02;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
  });
  rc.ctx.fillStyle = 'rgb(28,28,28)'; // roughness ≈ 0.11
  rc.ctx.fillRect(0, 0, S, S);
  const rand = rng(seed + 1);
  const smear = (ctx: CanvasRenderingContext2D, color: string, alpha: number, width: number): void => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k < 9; k++) {
      ctx.globalAlpha = alpha * (0.5 + rand() * 0.5);
      ctx.lineWidth = width * (0.6 + rand() * 0.8);
      let x = rand() * S;
      let y = rand() * S;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (rand() - 0.3) * 60;
        y += (rand() - 0.5) * 30;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  };
  smear(c.ctx, '#7f93ad', 0.05, 26);
  smear(rc.ctx, '#7a7a7a', 0.35, 26);
  // ghosted handwriting
  const ctx = c.ctx;
  ctx.save();
  ctx.fillStyle = '#5d7395';
  ctx.globalAlpha = 0.06;
  ctx.font = `34px ${FONT_HAND}`;
  ctx.fillText('Q3 OKRs →', 40, 120);
  ctx.fillText('scope?? ', 300, 330);
  ctx.globalAlpha = 0.045;
  ctx.fillStyle = '#a2584f';
  ctx.fillText('MVP = v7', 90, 430);
  ctx.restore();
  return { map: c, rough: rc };
}

// ───────────────────────────── cork ─────────────────────────────
export function paintCork(seed: number): PaintedSet {
  const S = 256;
  const c = makeCanvas(S, S);
  const n = contrast(fbm(S, S, 32, 32, 3, seed, 0.6), 1.8);
  const [r, g, b] = hexToRgb('#b98a5c');
  paintPixels(c, (_x, _y, i, px, o) => {
    const s = 0.86 + n[i] * 0.28;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
  });
  speckle(c, 1500, '#7c5130', 0.6, 1.8, 0.5, seed + 1);
  speckle(c, 1300, '#dcae7a', 0.6, 1.8, 0.45, seed + 2);
  speckle(c, 400, '#4f321d', 0.4, 0.9, 0.6, seed + 3);
  return { map: c, normal: heightToNormal(canvasToHeight(c), S, S, 3) };
}

// ───────────────────────────── cardboard ─────────────────────────────
export function paintCardboard(seed: number, base = '#c79c6b', size = 512): PaintedSet {
  const S = size;
  const c = makeCanvas(S, S);
  const fib = fbm(S, S, 96, 32, 2, seed, 0.6);
  const low = fbm(S, S, 3, 3, 3, seed + 1, 0.5);
  const [r, g, b] = hexToRgb(base);
  const height = new Float32Array(S * S);
  paintPixels(c, (_x, y, i, px, o) => {
    const flute = Math.sin((y / (S / 128)) * TAU) * 0.5 + 0.5;
    const s = 1 + (fib[i] - 0.5) * 0.1 + (low[i] - 0.5) * 0.08 + (flute - 0.5) * 0.018;
    px[o] = clamp255(r * s);
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
    height[i] = flute * 0.5 + fib[i] * 0.5;
  });
  speckle(c, Math.round(S * S * 0.004), '#8a6440', 0.3, 0.9, 0.35, seed + 2);
  return { map: c, normal: heightToNormal(height, S, S, 0.5) };
}

// ───────────────────────────── grass ─────────────────────────────
export function paintGrass(seed: number): PaintedSet {
  const S = 512;
  const c = makeCanvas(S, S);
  const hc = makeCanvas(S, S);
  const mott = fbm(S, S, 4, 4, 4, seed, 0.55);
  const [r, g, b] = hexToRgb('#4f8c3e');
  paintPixels(c, (_x, _y, i, px, o) => {
    const s = 0.85 + mott[i] * 0.3;
    px[o] = clamp255(r * s * (0.95 + mott[i] * 0.1));
    px[o + 1] = clamp255(g * s);
    px[o + 2] = clamp255(b * s);
  });
  hc.ctx.fillStyle = '#404040';
  hc.ctx.fillRect(0, 0, S, S);
  const greens = ['#5fa14a', '#6fb455', '#4a8a39', '#86c463', '#3f7a31', '#9bcf6e', '#5b9945'];
  const rand = rng(seed + 1);
  const blade = (ctx: CanvasRenderingContext2D, x: number, y: number, a: number, l: number, w: number): void => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 2, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  };
  c.ctx.lineCap = 'round';
  hc.ctx.lineCap = 'round';
  for (let k = 0; k < 7000; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const a = -Math.PI / 2 + (rand() - 0.5) * 1.1;
    const l = 6 + rand() * 12;
    const w = 1.2 + rand() * 1.6;
    const col = greens[(rand() * greens.length) | 0];
    const bright = 0.35 + rand() * 0.65;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * S;
        const py = y + oy * S;
        if (px < -20 || px > S + 20 || py < -20 || py > S + 20) continue;
        c.ctx.strokeStyle = col;
        c.ctx.globalAlpha = 0.85;
        blade(c.ctx, px, py, a, l, w);
        hc.ctx.strokeStyle = `rgb(${(bright * 255) | 0},${(bright * 255) | 0},${(bright * 255) | 0})`;
        blade(hc.ctx, px, py, a, l, w);
      }
    }
  }
  c.ctx.globalAlpha = 1;
  return { map: c, normal: heightToNormal(canvasToHeight(hc), S, S, 2.5) };
}

// ───────────────────────────── blueprint ─────────────────────────────
export function paintBlueprint(seed: number): PaintedSet {
  const S = 512;
  const c = makeCanvas(S, S);
  const n = fbm(S, S, 6, 6, 4, seed, 0.55);
  const [r, g, b] = hexToRgb('#1e5aa8');
  paintPixels(c, (x, y, i, px, o) => {
    const minor = x % 32 === 0 || y % 32 === 0;
    const major = x % 128 <= 1 || y % 128 <= 1;
    const s = 1 + (n[i] - 0.5) * 0.12;
    let rr = r * s;
    let gg = g * s;
    let bb = b * s;
    const a = major ? 0.5 : minor ? 0.2 : 0;
    rr += (235 - rr) * a;
    gg += (244 - gg) * a;
    bb += (255 - bb) * a;
    px[o] = clamp255(rr);
    px[o + 1] = clamp255(gg);
    px[o + 2] = clamp255(bb);
  });
  return { map: c };
}

// ───────────────────────────── fluorescent panel ─────────────────────────────
/** 0.6 m repeat: framed troffer with a softly vignetted prismatic diffuser. */
export function paintLightPanel(): PaintedSet {
  const S = 256;
  const F = 9; // frame px
  const map = makeCanvas(S, S);
  const em = makeCanvas(S, S);
  paintPixels(map, (x, y, _i, px, o) => {
    const d = Math.min(x, y, S - 1 - x, S - 1 - y);
    const frame = d < F;
    const prism = (x % 4 === 0 || y % 4 === 0) ? 0.97 : 1;
    const v = frame ? (d < 2 ? 190 : 214) : 250 * prism;
    px[o] = v;
    px[o + 1] = v;
    px[o + 2] = frame ? v + 2 : v;
  });
  paintPixels(em, (x, y, _i, px, o) => {
    const d = Math.min(x, y, S - 1 - x, S - 1 - y);
    let v: number;
    if (d < F) v = 0.05;
    else {
      const inner = Math.min(1, (d - F) / 22);
      const prism = (x % 4 === 0 || y % 4 === 0) ? 0.94 : 1;
      v = (0.72 + 0.28 * inner) * prism;
    }
    const b = v * 255;
    px[o] = b;
    px[o + 1] = b;
    px[o + 2] = b;
  });
  return { map, emissive: em };
}

// ───────────────────────────── outside panorama (skyWindow) ─────────────────────────────
/** Panorama covers 180° of azimuth (u) and elevations EL_MIN…EL_MAX (v). */
export const SKY_EL_MIN = -24;
export const SKY_EL_MAX = 56;

interface SkyLook {
  top: string;
  mid: string;
  horizon: string;
  ground: string;
  groundDeep: string;
  cloud: string;
  cloudShade: string;
  layers: string[]; // far → near
  windows: string;
  windowChance: number;
  windowAlpha: number;
  beacon: boolean;
  sunGlow: string | null;
}

const SKY_LOOKS: Record<'day' | 'dusk', SkyLook> = {
  day: {
    top: '#4f8fd9',
    mid: '#8dbbe8',
    horizon: '#e3eef4',
    ground: '#9eb0bf',
    groundDeep: '#71859a',
    cloud: '#ffffff',
    cloudShade: '#dbe5ef',
    layers: ['#bccbd8', '#9fb3c5', '#7f96ab', '#62788f'],
    windows: '#e9f2fa',
    windowChance: 0.55,
    windowAlpha: 0.35,
    beacon: false,
    sunGlow: '#fffbe8',
  },
  dusk: {
    top: '#1f2457',
    mid: '#6b4a8c',
    horizon: '#ffb26b',
    ground: '#3b2f4a',
    groundDeep: '#1c1a2b',
    cloud: '#ffb08a',
    cloudShade: '#8a5a8a',
    layers: ['#8a6a8f', '#5e4a72', '#3d3254', '#26213a'],
    windows: '#ffd480',
    windowChance: 0.35,
    windowAlpha: 0.9,
    beacon: true,
    sunGlow: '#ffcf8a',
  },
};

export function paintSkyPanorama(mode: 'day' | 'dusk', seed: number): Canvas2D {
  const W = 1024;
  const H = 512;
  const look = SKY_LOOKS[mode];
  const c = makeCanvas(W, H);
  const { ctx } = c;
  const yOf = (elDeg: number): number => (1 - (elDeg - SKY_EL_MIN) / (SKY_EL_MAX - SKY_EL_MIN)) * H;
  const horizonY = yOf(0);
  // sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, look.top);
  sky.addColorStop(0.55, look.mid);
  sky.addColorStop(1, look.horizon);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizonY + 1);
  // soft sun glow low on the horizon (wraps horizontally)
  if (look.sunGlow) {
    for (const ox of [-W, 0, W]) {
      const gx = W * 0.3 + ox;
      const g = ctx.createRadialGradient(gx, horizonY - 20, 0, gx, horizonY - 20, 260);
      g.addColorStop(0, look.sunGlow);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = mode === 'dusk' ? 0.75 : 0.35;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, horizonY);
    }
    ctx.globalAlpha = 1;
  }
  // clouds: thresholded fbm, flattened toward the horizon
  const cw = 512;
  const ch = 128;
  const cl = makeCanvas(cw, ch);
  const n = fbm(cw, ch, 8, 2, 5, seed, 0.55);
  const cc = hexToRgb(look.cloud);
  const cs = hexToRgb(look.cloudShade);
  paintPixels(cl, (_x, y, i, px, o) => {
    const v = n[i];
    const a = Math.max(0, Math.min(1, (v - 0.5) * 4));
    const shade = Math.min(1, Math.max(0, (y / ch) * 0.8 + (0.6 - v)));
    px[o] = cc[0] + (cs[0] - cc[0]) * shade;
    px[o + 1] = cc[1] + (cs[1] - cc[1]) * shade;
    px[o + 2] = cc[2] + (cs[2] - cc[2]) * shade;
    px[o + 3] = a * 235;
  });
  ctx.drawImage(cl.canvas, 0, yOf(48), W, yOf(14) - yOf(48));
  ctx.globalAlpha = 0.6;
  ctx.drawImage(cl.canvas, 0, 0, cw, ch / 2, 0, yOf(13), W, yOf(5) - yOf(13));
  ctx.globalAlpha = 1;
  // ground / far city floor
  const ground = ctx.createLinearGradient(0, horizonY, 0, H);
  ground.addColorStop(0, look.ground);
  ground.addColorStop(1, look.groundDeep);
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizonY, W, H - horizonY);
  const rand = rng(seed + 1);
  // street-light / roof grid below the horizon (dusk) or roofs (day)
  for (let k = 0; k < 900; k++) {
    const y = horizonY + 2 + Math.pow(rand(), 1.6) * (H - horizonY);
    const x = rand() * W;
    const d = (y - horizonY) / (H - horizonY);
    ctx.globalAlpha = mode === 'dusk' ? 0.5 + rand() * 0.5 : 0.15 + rand() * 0.2;
    ctx.fillStyle = mode === 'dusk' ? (rand() < 0.7 ? '#ffc86b' : '#ffffff') : (rand() < 0.5 ? '#c7d3dd' : '#5f7184');
    const s = 1 + d * 2.5;
    ctx.fillRect(x, y, s * (mode === 'dusk' ? 1 : 4 + rand() * 6), s * (mode === 'dusk' ? 1 : 2));
  }
  ctx.globalAlpha = 1;
  // building layers (far → near)
  const layers = look.layers;
  for (let L = 0; L < layers.length; L++) {
    const depth = L / (layers.length - 1); // 0 far … 1 near
    const maxEl = 2.5 + depth * 9;
    const baseEl = -1.5 - depth * 6;
    let x = -rand() * 30;
    while (x < W) {
      const bw = 10 + rand() * (18 + depth * 40);
      const topEl = 0.4 + Math.pow(rand(), 1.8) * maxEl;
      const top = yOf(topEl);
      const bottom = yOf(baseEl);
      drawBuilding(ctx, x, top, bw, bottom - top, layers[L], look, depth, rand, W);
      x += bw * (0.75 + rand() * 0.5);
    }
  }
  // atmospheric haze band over the horizon
  const haze = ctx.createLinearGradient(0, yOf(4), 0, yOf(-6));
  haze.addColorStop(0, 'rgba(255,255,255,0)');
  haze.addColorStop(0.5, mode === 'dusk' ? 'rgba(255,170,120,0.22)' : 'rgba(235,243,248,0.35)');
  haze.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, yOf(4), W, yOf(-6) - yOf(4));
  return c;
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  look: SkyLook,
  depth: number,
  rand: () => number,
  W: number,
): void {
  const crown = rand();
  const winSeed = (rand() * 1e9) | 0;
  const offsets = [0];
  if (x + w > W) offsets.push(-W);
  if (x < 0) offsets.push(W);
  for (const ox of offsets) {
    const bx = x + ox;
    ctx.fillStyle = color;
    ctx.fillRect(bx, y, w, h);
    // occasional setback crown / spire
    if (crown < 0.25) ctx.fillRect(bx + w * 0.25, y - h * 0.06, w * 0.5, h * 0.06 + 1);
    if (crown > 0.88) {
      ctx.fillRect(bx + w * 0.47, y - h * 0.18, Math.max(1, w * 0.06), h * 0.18);
      if (look.beacon) {
        ctx.fillStyle = '#ff4040';
        ctx.fillRect(bx + w * 0.47 - 0.5, y - h * 0.18 - 2, 2, 2);
      }
    }
    // windows (same sub-seed for every wrapped copy so the seam matches)
    const wr = rng(winSeed);
    const cell = 3 + depth * 3;
    ctx.fillStyle = look.windows;
    for (let wy = y + cell; wy < y + h - cell; wy += cell * 1.6) {
      for (let wx = bx + cell * 0.6; wx < bx + w - cell * 0.6; wx += cell * 1.3) {
        const r = wr();
        const a = wr();
        if (r > look.windowChance) continue;
        ctx.globalAlpha = look.windowAlpha * (0.4 + a * 0.6) * (0.5 + depth * 0.5);
        ctx.fillRect(wx, wy, cell * 0.7, cell * 0.8);
      }
    }
    ctx.globalAlpha = 1;
  }
}
