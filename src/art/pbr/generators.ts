/**
 * Procedural PBR texture generators for the world materials. Each generator renders ONE tiling
 * repeat of `<NAME>_TILE_M` metres into `n`×`n` texels and returns albedo (sRGB), a tangent-space
 * normal map and an ORM map (R occlusion, G roughness, B metalness). Features are specified in
 * millimetres and converted with `pxPerMm`, so every quality tier shows the same design at a
 * different fidelity.
 *
 * DOM-free and deterministic: the same (generator, size) always yields the same pixels.
 * Inner loops are allocation-free (no per-pixel arrays / closures): 1024² sets take ≈50–200 ms.
 */
import { cavityAO, hex, img, type Img, normalMap, ormImage, type PbrImages } from './maps';
import {
  addValueNoise,
  blur,
  clamp01,
  disk,
  field,
  fbm,
  type Field,
  perlin,
  polyline,
  rect,
  rng,
  smoothstep,
  stroke,
  worley,
} from './noise';

/** White noise in [0,1) (per texel), optionally softened. */
function whiteNoise(n: number, seed: number, soften = 0): Field {
  const f = field(n);
  const r = rng(seed);
  for (let i = 0; i < f.d.length; i++) f.d[i] = r();
  if (soften > 0) blur(f, soften, soften, 1);
  return f;
}

// ═════════════════════════════ carpet ═════════════════════════════
/** Metres per repeat: 4×4 quarter-turned 50 cm carpet tiles. */
export const CARPET_TILE_M = 2;

interface CarpetStructure {
  height: Field; // mm
  yarn: Field; // 0‥1 multi-ply yarn speckle
  streak: Field; // 0‥1 linear texture (pile direction)
  fleck: Field; // accent-yarn coverage
  light: Field; // light-yarn coverage
  seam: Field; // tile seam groove
  shade: Field; // per-tile / pile-direction / wear brightness offset (±)
}

/** The yarn/pile structure shared by every carpet colourway (one normal + ORM for all of them). */
function carpetStructure(n: number): CarpetStructure {
  const tiles = 4;
  const T = n / tiles; // px per carpet tile
  const mm = CARPET_TILE_M * 1000;
  const pxPerMm = n / mm;
  // Linear "structured loop" texture: short dashes (≈14 mm × 3 mm) along each tile's tufting
  // direction. Quarter-turned tiles alternate the direction (classic office look).
  const along = mm / 14;
  const across = Math.min(n / 1.6, mm / 3);
  const sx = field(n);
  addValueNoise(sx, along, across, 11, 0.7);
  addValueNoise(sx, along * 2, Math.min(n / 1.2, across * 2), 12, 0.3);
  const sy = field(n);
  addValueNoise(sy, across, along, 13, 0.7);
  addValueNoise(sy, Math.min(n / 1.2, across * 2), along * 2, 14, 0.3);
  // individual loops / fibre ends: per-texel speckle, barely softened
  // (at 512² a texel is 4 mm: soften so the speckle doesn't read as grit)
  const tuft = whiteNoise(n, 15, 1);
  const yarn = whiteNoise(n, 16, n >= 2048 || n <= 512 ? 1 : 0);
  const wear = perlin(n, n, 3, 3, 3, 18);
  const r = rng(19);
  const tileShade: number[] = [];
  for (let i = 0; i < tiles * tiles; i++) tileShade.push((r() - 0.5) * 0.03);

  const height = field(n);
  const streak = field(n);
  const seam = field(n);
  const shade = field(n);
  const seamW = Math.max(0.7, 1.1 * pxPerMm); // half-width of the butt joint
  for (let y = 0; y < n; y++) {
    const ty = Math.floor(y / T);
    const ly = y - ty * T + 0.5;
    const dyE = Math.min(ly, T - ly);
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const i = row + x;
      const tx = Math.floor(x / T);
      const lx = x - tx * T + 0.5;
      const dE = Math.min(dyE, lx, T - lx);
      const turned = (tx + ty) & 1;
      const pile = turned ? sy.d[i] : sx.d[i];
      const sm = 1 - smoothstep(seamW * 0.4, seamW * 1.6, dE);
      seam.d[i] = sm;
      const worn = smoothstep(0.6, 0.85, wear.d[i]);
      streak.d[i] = pile;
      // pile height (mm): dashes ±0.6 mm, loop tops ±0.35 mm, crushed where worn, groove at seams
      height.d[i] = ((pile - 0.5) * 1.2 + (tuft.d[i] - 0.5) * 0.7) * (1 - worn * 0.4) - sm * 1.1;
      shade.d[i] = (turned ? 0.012 : -0.01) + tileShade[ty * tiles + tx] + worn * 0.025;
    }
  }
  // accent + light yarn flecks: short tufts aligned with each tile's pile direction
  const fleck = field(n);
  const light = field(n);
  const nF = Math.round(mm * mm * 0.00045);
  for (let k = 0; k < nF; k++) {
    const x = r() * n;
    const y = r() * n;
    const turned = (Math.floor(x / T) + Math.floor(y / T)) & 1;
    const len = (2 + r() * 4) * pxPerMm;
    const rad = Math.max(0.45, (0.5 + r() * 0.4) * pxPerMm);
    stroke(r() < 0.6 ? fleck : light, x, y, x + (turned ? 0 : len), y + (turned ? len : 0), rad, rad, 0.6 + r() * 0.4, 'max');
  }
  return { height, yarn, streak, fleck, light, seam, shade };
}

export interface CarpetColors {
  base: string;
  dark: string; // second ply
  fleck: string;
  light: string;
}

function carpetAlbedo(S: CarpetStructure, n: number, c: CarpetColors): Img {
  const out = img(n);
  const o = out.data;
  const [br, bg, bb] = hex(c.base);
  const [dr, dg, db] = hex(c.dark);
  const [fr, fg, fb] = hex(c.fleck);
  const [lr, lg, lb] = hex(c.light);
  for (let i = 0; i < n * n; i++) {
    // multi-ply yarn: ~35% darker ply, ~12% lighter ply, speckled per loop
    const yv = S.yarn.d[i];
    const dk = yv < 0.35 ? 0.5 : 0;
    const lt = yv > 0.9 ? 0.35 : 0;
    let r = br + (dr - br) * dk;
    let g = bg + (dg - bg) * dk;
    let b = bb + (db - bb) * dk;
    r += (lr - r) * lt;
    g += (lg - g) * lt;
    b += (lb - b) * lt;
    const f = S.fleck.d[i] * 0.85;
    r += (fr - r) * f;
    g += (fg - g) * f;
    b += (fb - b) * f;
    const l = S.light.d[i] * 0.5;
    r += (lr - r) * l;
    g += (lg - g) * l;
    b += (lb - b) * l;
    const k = (1 + S.shade.d[i] + (S.streak.d[i] - 0.5) * 0.12 + S.height.d[i] * 0.035 - S.seam.d[i] * 0.1) * 255;
    const p = i * 4;
    o[p] = r * k;
    o[p + 1] = g * k;
    o[p + 2] = b * k;
  }
  return out;
}

/** Both carpet colourways + their shared normal / ORM maps. */
export function genCarpets(n: number, light: CarpetColors, dark: CarpetColors): { albedo: Img; albedoDark: Img; normal: Img; orm: Img } {
  const S = carpetStructure(n);
  const texelMm = (CARPET_TILE_M * 1000) / n;
  const normal = normalMap(S.height, texelMm, 1, 0.5);
  const ao = cavityAO(S.height, Math.max(1, n / 512), 0.45, 0.45);
  const rough = field(n);
  for (let i = 0; i < n * n; i++) rough.d[i] = 0.9 + S.seam.d[i] * 0.08 - S.shade.d[i] * 0.8 - (S.streak.d[i] - 0.5) * 0.06;
  return { albedo: carpetAlbedo(S, n, light), albedoDark: carpetAlbedo(S, n, dark), normal, orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ painted drywall ═════════════════════════════
export const WALL_TILE_M = 2;

/**
 * Rolled latex paint over drywall: orange-peel micro-relief, roller-nap stipple and faint vertical
 * roller lanes (mostly visible as sheen variation, like real paint). Albedo is NEUTRAL (≈1) so the
 * same maps serve every paint colour via material.color (wall, wallAccent, trim).
 */
export function genPaint(n: number): PbrImages {
  const tileMm = WALL_TILE_M * 1000;
  const texelMm = tileMm / n;
  // orange peel: soft domes ≈ 5 mm (smooth value noise is indistinguishable from cells at 2–3 px)
  const peelCells = Math.min(n / 2.6, tileMm / 5);
  const peel = field(n);
  addValueNoise(peel, peelCells, peelCells, 31);
  // roller nap stipple: slightly elongated vertically
  const nap = fbm(n, n, Math.min(n / 3, tileMm / 9), Math.min(n / 3, tileMm / 14), 2, 32);
  // roller lanes: 9 vertical lanes ≈ 22 cm per 2 m repeat, each with its own sheen + lap ridges
  const lanes = 9;
  const r = rng(33);
  const laneSheen = new Float32Array(lanes);
  const laneOff = new Float32Array(lanes);
  for (let k = 0; k < lanes; k++) {
    laneSheen[k] = (r() - 0.5) * 0.09;
    laneOff[k] = (r() - 0.5) * 0.35;
  }
  const wobble = perlin(n, n, 1, 6, 2, 34); // lanes are not perfectly straight
  const blotch = perlin(n, n, 3, 3, 4, 35);
  const height = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const rough = field(n);
  const lanePx = n / lanes;
  const lapK = texelMm / 3; // lap ridge ≈ 3 mm
  for (let y = 0; y < n; y++) {
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const i = row + x;
      const pu = (x + (wobble.d[i] - 0.5) * lanePx * 0.25) / lanePx;
      const fl = Math.floor(pu);
      const li = ((fl % lanes) + lanes) % lanes;
      const fr = pu - fl;
      const q = Math.min(fr, 1 - fr) * lanePx * lapK;
      const lap = q > 3 ? 0 : Math.exp(-q * q);
      const dome = smoothstep(0.35, 0.9, peel.d[i]);
      const h = dome * dome * 0.05 + (nap.d[i] - 0.5) * 0.035 + lap * 0.02;
      height.d[i] = h;
      const lane = laneSheen[li] + laneOff[li] * (blotch.d[i] - 0.5) * 0.2;
      const v = (0.992 + (blotch.d[i] - 0.5) * 0.03 + (nap.d[i] - 0.5) * 0.012 + lane * 0.05 - lap * 0.006) * 255;
      const p = i * 4;
      o[p] = v;
      o[p + 1] = v;
      o[p + 2] = v;
      // satin finish: dome crests polish a little, lanes + laps differ in sheen
      rough.d[i] = 0.6 + lane - lap * 0.06 - h * 0.6 + (blotch.d[i] - 0.5) * 0.05;
    }
  }
  const normal = normalMap(height, texelMm, 1, 3.2);
  const ao = cavityAO(height, 2, 4, 0.8);
  return { albedo, normal, orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ acoustic ceiling ═════════════════════════════
/** Metres per repeat: 2×2 tegular 60 cm tiles in a 24 mm exposed T-bar grid. */
export const CEILING_TILE_M = 1.2;

/**
 * Perforated mineral-fibre tiles: sandy face with random pinhole perforations, a stepped tegular
 * edge, and the painted T-bar grid recessed between tiles (height = toward the viewer below).
 */
export function genCeiling(n: number): PbrImages {
  const tileMm = CEILING_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const T = n / 2;
  const flange = 12 * pxPerMm; // half the 24 mm T-bar
  const step = 7 * pxPerMm; // tegular step width
  const sand = fbm(n, n, Math.min(n / 2, tileMm / 2.5), Math.min(n / 2, tileMm / 2.5), 2, 41);
  const mott = perlin(n, n, 4, 4, 3, 42);
  const height = field(n); // mm, + = toward the room
  const bar = field(n);
  for (let y = 0; y < n; y++) {
    const ly = (y % T) + 0.5;
    const dy = Math.min(ly, T - ly);
    for (let x = 0; x < n; x++) {
      const lx = (x % T) + 0.5;
      const d = Math.min(dy, Math.min(lx, T - lx));
      const i = y * n + x;
      const b = 1 - smoothstep(flange - 0.6, flange + 0.6, d);
      bar.d[i] = b;
      // tile face 8 mm proud of the grid, rounded tegular step
      const e = smoothstep(flange, flange + step, d);
      height.d[i] = b > 0.5 ? 0 : 3 + 5 * e + (sand.d[i] - 0.5) * 0.35;
    }
  }
  // random pinhole perforations (≈1.8 mm on a jittered 9 mm lattice), not on the bevel or bar
  const holes = field(n);
  const r = rng(43);
  const pitch = 9 * pxPerMm;
  const cells = Math.round(n / pitch);
  const margin = flange + step + 4 * pxPerMm;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      if (r() < 0.22) continue;
      const x = ((cx + 0.15 + r() * 0.7) * n) / cells;
      const y = ((cy + 0.15 + r() * 0.7) * n) / cells;
      const lx = x % T;
      const ly = y % T;
      const rad = Math.max(0.55, (0.7 + r() * 0.35) * pxPerMm);
      if (Math.min(lx, T - lx, ly, T - ly) < margin) continue;
      disk(holes, x, y, rad, 1, 'max', 'dome');
    }
  }
  for (let i = 0; i < n * n; i++) height.d[i] -= holes.d[i] * 2.2;
  const albedo = img(n);
  const glow = img(n);
  const o = albedo.data;
  const e = glow.data;
  const [fr, fg, fb] = hex('#f2f0ea');
  const [gr, gg, gb] = hex('#f7f7f4');
  const [hr, hg, hb] = hex('#b8b2a5');
  const rough = field(n);
  const ao = cavityAO(height, Math.max(2, 3 * pxPerMm), 0.12, 0.5);
  for (let y = 0; y < n; y++) {
    const ly = (y % T) + 0.5;
    const dy = Math.min(ly, T - ly);
    for (let x = 0; x < n; x++) {
      const lx = (x % T) + 0.5;
      const d = Math.min(dy, Math.min(lx, T - lx));
      const i = y * n + x;
      const b = bar.d[i];
      const hl = holes.d[i] * 0.85;
      const m = 1 + (mott.d[i] - 0.5) * 0.025 + (sand.d[i] - 0.5) * 0.03;
      let cr = fr + (gr - fr) * b;
      let cg = fg + (gg - fg) * b;
      let cb = fb + (gb - fb) * b;
      cr += (hr - cr) * hl;
      cg += (hg - cg) * hl;
      cb += (hb - cb) * hl;
      const p = i * 4;
      o[p] = cr * m * 255;
      o[p + 1] = cg * m * 255;
      o[p + 2] = cb * m * 255;
      rough.d[i] = 0.97 - b * 0.5 + holes.d[i] * 0.03;
      // the grid sits in the shadow of the tile edges
      if (b > 0) ao.d[i] = Math.min(ao.d[i], 0.78 + 0.22 * (1 - b));
      // Bounce-light "self lift" (the ceiling is lit from below): albedo with the occlusion baked
      // in, so the recessed grid, the tegular reveal and the pinholes read even without direct light.
      const reveal = d > flange ? 1 - smoothstep(flange, flange + step * 1.4, d) : 0.35;
      const lift = m * (1 - reveal * 0.32) * (0.55 + 0.45 * ao.d[i]) * (1 - hl * 0.4) * 255;
      e[p] = cr * lift;
      e[p + 1] = cg * lift;
      e[p + 2] = cb * lift;
    }
  }
  return { albedo, emissive: glow, normal: normalMap(height, tileMm / n, 1, 1.6), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ concrete ═════════════════════════════
/** Metres per repeat: 2×2 cast panels (1.2 m) with plugged form-tie holes. */
export const CONCRETE_TILE_M = 2.4;

export function genConcrete(n: number): PbrImages {
  const tileMm = CONCRETE_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const P = n / 2;
  const blot = perlin(n, n, 3, 3, 5, 51, 0.55);
  const mott = fbm(n, n, 24, 24, 3, 52, 0.55);
  const grain = fbm(n, n, Math.min(n / 2, tileMm / 3), Math.min(n / 2, tileMm / 3), 2, 53);
  const streak = perlin(n, n, 7, 1, 3, 54); // vertical water staining
  const r = rng(55);
  // power-trowel swirls: arcs where the surface was burnished (smoother, slightly darker)
  const trowel = field(n);
  for (let k = 0; k < 70; k++) {
    const cx = r() * n;
    const cy = r() * n;
    const rad = (180 + r() * 260) * pxPerMm;
    const a0 = r() * Math.PI * 2;
    const span = 0.6 + r() * 1.4;
    const pts: number[] = [];
    for (let s = 0; s <= 16; s++) {
      const a = a0 + (span * s) / 16;
      pts.push(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    polyline(trowel, pts, (14 + r() * 22) * pxPerMm, (6 + r() * 10) * pxPerMm, 0.35 + r() * 0.4, 'max', 'round');
  }
  blur(trowel, Math.max(1, 4 * pxPerMm), Math.max(1, 4 * pxPerMm), 1);
  // bug holes (surface pores) and plugged form-tie holes
  const pores = field(n);
  const nPores = Math.round(CONCRETE_TILE_M * CONCRETE_TILE_M * 1100);
  for (let k = 0; k < nPores; k++) {
    const rad = Math.max(0.5, (0.5 + r() ** 3 * 3.2) * pxPerMm);
    disk(pores, r() * n, r() * n, rad, 0.6 + r() * 0.4, 'max', 'dome');
  }
  const ties = field(n);
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 2; px++) {
      for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
        disk(ties, (px + fx) * P + (r() - 0.5) * 2, (py + fy) * P + (r() - 0.5) * 2, 14 * pxPerMm, 1, 'max', 'flat');
      }
    }
  }
  // hairline cracks
  const cracks = field(n);
  for (let k = 0; k < 7; k++) {
    let x = r() * n;
    let y = r() * n;
    let a = r() * Math.PI * 2;
    const pts = [x, y];
    const segs = 10 + Math.floor(r() * 18);
    for (let s = 0; s < segs; s++) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 14 * pxPerMm;
      y += Math.sin(a) * 14 * pxPerMm;
      pts.push(x, y);
    }
    polyline(cracks, pts, Math.max(0.45, 0.5 * pxPerMm), 0.35, 0.8, 'max');
  }
  const height = field(n);
  const rough = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const [br, bg, bb] = hex('#8f8d88');
  const [dr, dg, db] = hex('#6c6964');
  const [lr, lg, lb] = hex('#a9a69f');
  const [tr, tg, tb] = hex('#7a7772');
  const joint = 2 * pxPerMm; // panel joints (recessed 3 mm, 4 mm wide)
  for (let y = 0; y < n; y++) {
    const ly = (y % P) + 0.5;
    const dy = Math.min(ly, P - ly);
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const lx = (x % P) + 0.5;
      const dj = Math.min(dy, Math.min(lx, P - lx));
      const i = row + x;
      const j = 1 - smoothstep(joint - 0.7, joint + 0.7, dj);
      const t = trowel.d[i];
      const po = pores.d[i];
      const ti = ties.d[i];
      const ck = cracks.d[i];
      height.d[i] = (blot.d[i] - 0.5) * 1.2 + (mott.d[i] - 0.5) * 0.6 + (grain.d[i] - 0.5) * 0.25 - j * 3 - po * 1.6 - ti * 1.2 - ck * 0.6 - t * 0.15;
      const kd = clamp01((0.5 - blot.d[i]) * 1.6 + (streak.d[i] - 0.45) * 0.9);
      const kl = clamp01((blot.d[i] - 0.62) * 2.2) * 0.6;
      let cr = br + (dr - br) * kd;
      let cg = bg + (dg - bg) * kd;
      let cb = bb + (db - bb) * kd;
      cr += (lr - cr) * kl;
      cg += (lg - cg) * kl;
      cb += (lb - cb) * kl;
      const kt = ti * 0.55;
      cr += (tr - cr) * kt;
      cg += (tg - cg) * kt;
      cb += (tb - cb) * kt;
      const m = (1 + (mott.d[i] - 0.5) * 0.12 + (grain.d[i] - 0.5) * 0.09 - t * 0.05 - po * 0.35 - ck * 0.25 - j * 0.12) * 255;
      const p = i * 4;
      o[p] = cr * m;
      o[p + 1] = cg * m;
      o[p + 2] = cb * m * 1.01;
      rough.d[i] = clamp01(0.84 + (grain.d[i] - 0.5) * 0.12 + j * 0.1 - t * 0.28 + po * 0.1 - ti * 0.06);
    }
  }
  const ao = cavityAO(height, Math.max(2, 3 * pxPerMm), 0.22, 0.45);
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.4), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ glazed floor tiles ═════════════════════════════
/** Metres per repeat: 4×4 glazed 30 cm tiles with 3 mm grout. */
export const TILE_TILE_M = 1.2;

export function genTile(n: number): PbrImages {
  const tileMm = TILE_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const T = n / 4;
  const grout = Math.max(1.1, 2.1 * pxPerMm); // half of a 4 mm joint (stays legible when mip-mapped)
  const bevel = 2.5 * pxPerMm;
  const wave = perlin(n, n, 16, 16, 3, 61, 0.5); // glaze undulation ≈ 4 cm
  const mott = perlin(n, n, 12, 12, 3, 62, 0.55);
  const sand = fbm(n, n, Math.min(n / 2, tileMm / 1.5), Math.min(n / 2, tileMm / 1.5), 1, 63);
  const smudge = perlin(n, n, 5, 5, 4, 64, 0.6);
  const r = rng(65);
  const tone = new Float32Array(16);
  const tiltX = new Float32Array(16);
  const tiltY = new Float32Array(16);
  for (let i = 0; i < 16; i++) {
    tone[i] = (r() - 0.5) * 0.045;
    tiltX[i] = (r() - 0.5) * 1.6; // mm across the tile (lippage)
    tiltY[i] = (r() - 0.5) * 1.6;
  }
  // porcelain speckle: fine multi-tone flecks fired into the glaze
  const speck = field(n);
  const nS = Math.round(TILE_TILE_M * TILE_TILE_M * 5200);
  for (let k = 0; k < nS; k++) disk(speck, r() * n, r() * n, Math.max(0.45, (0.25 + r() * 0.6) * pxPerMm), r() < 0.62 ? -1 : 0.7, 'add');
  const height = field(n);
  const rough = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const [zr, zg, zb] = hex('#e2ded5');
  const [qr, qg, qb] = hex('#a0988a');
  for (let y = 0; y < n; y++) {
    const ty = Math.floor(y / T);
    const ly = y - ty * T + 0.5;
    for (let x = 0; x < n; x++) {
      const tx = Math.floor(x / T);
      const lx = x - tx * T + 0.5;
      const d = Math.min(lx, T - lx, ly, T - ly);
      const i = y * n + x;
      const g = 1 - smoothstep(grout - 0.6, grout + 0.6, d);
      const ti = ty * 4 + tx;
      const e = smoothstep(grout, grout + bevel, d);
      const edge = Math.sqrt(e);
      const tile = 2 + 1.2 * edge + ((lx / T - 0.5) * tiltX[ti] + (ly / T - 0.5) * tiltY[ti]) * edge + (wave.d[i] - 0.5) * 0.35 * edge;
      height.d[i] = tile * (1 - g) + (0.4 + (sand.d[i] - 0.5) * 0.5) * g;
      const m = 1 + tone[ti] + (mott.d[i] - 0.5) * 0.05 + speck.d[i] * 0.09;
      const gm = 1 + (sand.d[i] - 0.5) * 0.12;
      const p = i * 4;
      o[p] = (zr * m + (qr * gm - zr * m) * g) * 255;
      o[p + 1] = (zg * m + (qg * gm - zg * m) * g) * 255;
      o[p + 2] = (zb * m + (qb * gm - zb * m) * g) * 255;
      rough.d[i] = (0.075 + clamp01(smudge.d[i] - 0.45) * 0.18) * (1 - g) + 0.88 * g;
    }
  }
  const ao = cavityAO(height, Math.max(2, 2.5 * pxPerMm), 0.35, 0.4);
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.1), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ light oak ═════════════════════════════
/** Metres per repeat: eight 18.75 cm flat-sawn oak strips running along u. */
export const WOOD_TILE_M = 1.5;

export function genWood(n: number): PbrImages {
  const tileMm = WOOD_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const strips = 8;
  const SW = n / strips;
  const stripMm = tileMm / strips;
  const r = rng(71);
  // long, gentle figure: warp mostly along the length
  const warpA = perlin(n, n, 3, 8, 3, 72, 0.5);
  const warpB = perlin(n, n, 8, 48, 2, 73, 0.5);
  const poreN = fbm(n, n, Math.min(n / 2, tileMm / 7), Math.min(n / 1.5, tileMm / 1.1), 1, 74);
  const fiber = fbm(n, n, Math.min(n / 2, tileMm / 60), Math.min(n / 2, tileMm / 1.6), 2, 75);
  const sd0 = new Float32Array(strips);
  const samp = new Float32Array(strips);
  const sk = new Float32Array(strips);
  const sph = new Float32Array(strips);
  const sdens = new Float32Array(strips);
  const stone = new Float32Array(strips);
  const shue = new Float32Array(strips);
  const soff = new Float32Array(strips);
  for (let s = 0; s < strips; s++) {
    sd0[s] = 25 + r() * 70; // mm from the log's pith to the board face
    samp[s] = 10 + r() * 30;
    sk[s] = 1 + Math.floor(r() * 2); // cathedral arches per repeat (integer ⇒ tiles)
    sph[s] = r() * Math.PI * 2;
    sdens[s] = 0.12 + r() * 0.07; // growth rings per mm (5–8 mm apart: readable at a distance)
    stone[s] = (r() - 0.5) * 0.07;
    shue[s] = (r() - 0.5) * 0.035;
    soff[s] = (r() - 0.5) * 60;
  }
  const [er, eg, eb] = hex('#dfc196');
  const [lr, lg, lb] = hex('#ad8152');
  const [pr, pg, pb] = hex('#8a6640');
  const height = field(n);
  const rough = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const seamW = 0.5 * pxPerMm;
  const TAU = Math.PI * 2;
  for (let y = 0; y < n; y++) {
    const si = Math.min(strips - 1, Math.floor(y / SW));
    const ly = y - si * SW + 0.5;
    const across = (ly / SW - 0.5) * stripMm + soff[si]; // mm across the board
    const dSeam = Math.min(ly, SW - ly);
    const seam = 1 - smoothstep(seamW * 0.5, seamW * 2.2, dSeam);
    const d0 = sd0[si];
    const amp = samp[si];
    const kk = sk[si] * TAU;
    const ph = sph[si];
    const dens = sdens[si];
    const tone = (1 + stone[si] - seam * 0.25) * 255;
    const hue = shue[si];
    const row = y * n;
    for (let x = 0; x < n; x++) {
      const i = row + x;
      const dist = d0 + amp * (0.5 + 0.5 * Math.sin((x / n) * kk + ph)) + (warpA.d[i] - 0.5) * 24;
      const ringR = Math.sqrt(dist * dist + across * across) + (warpB.d[i] - 0.5) * 3;
      const ring = ringR * dens;
      const f = ring - Math.floor(ring);
      // latewood: the dense, darker end of each growth ring (thin line)
      const lw = smoothstep(0.7, 0.93, f) * (1 - smoothstep(0.96, 1, f));
      // ring-porous oak: big earlywood pores just after each ring boundary
      const ew = 1 - smoothstep(0.0, 0.25, f);
      const pore = smoothstep(0.6, 0.8, poreN.d[i]) * (0.3 + 0.7 * ew);
      const t = clamp01(lw * 0.75 + (fiber.d[i] - 0.5) * 0.45);
      let cr = er + (lr - er) * t;
      let cg = eg + (lg - eg) * t;
      let cb = eb + (lb - eb) * t;
      const kp = pore * 0.6;
      cr += (pr - cr) * kp;
      cg += (pg - cg) * kp;
      cb += (pb - cb) * kp;
      const p = i * 4;
      o[p] = cr * tone * (1 + hue);
      o[p + 1] = cg * tone;
      o[p + 2] = cb * tone * (1 - hue);
      height.d[i] = -pore * 0.12 + lw * 0.03 + (fiber.d[i] - 0.5) * 0.04 - seam * 0.5;
      rough.d[i] = 0.5 + pore * 0.25 + seam * 0.3 + (fiber.d[i] - 0.5) * 0.08;
    }
  }
  const ao = cavityAO(height, 2, 2.2, 0.55);
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.6), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ brushed metal ═════════════════════════════
export const METAL_TILE_M = 1;

/** Brushed stainless: long brushing grooves along u, scattered scratches, faint smudges. */
export function genMetal(n: number): PbrImages {
  const tileMm = METAL_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const lines = field(n);
  addValueNoise(lines, 2, Math.min(n / 1.5, 700), 81, 0.55);
  addValueNoise(lines, 5, Math.min(n / 2.5, 300), 82, 0.3);
  addValueNoise(lines, 12, Math.min(n / 4, 120), 83, 0.15);
  const smudge = perlin(n, n, 4, 4, 4, 84, 0.6);
  const blot = perlin(n, n, 2, 2, 3, 85, 0.5);
  const scratches = field(n);
  const r = rng(86);
  for (let k = 0; k < 220; k++) {
    const x = r() * n;
    const y = r() * n;
    const along = r() < 0.7;
    const a = along ? (r() - 0.5) * 0.25 : r() * Math.PI;
    const len = (along ? 30 + r() * 140 : 6 + r() * 40) * pxPerMm;
    stroke(scratches, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, Math.max(0.4, 0.3 * pxPerMm), 0.35, 0.4 + r() * 0.6, 'max');
  }
  const height = field(n);
  const rough = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const [br, bg, bb] = hex('#cdd2d7');
  for (let i = 0; i < n * n; i++) {
    const l = lines.d[i];
    const sc = scratches.d[i];
    height.d[i] = l * 0.02 - sc * 0.01;
    const m = (1 + (l - 0.5) * 0.06 + (blot.d[i] - 0.5) * 0.04 - sc * 0.04) * 255;
    const p = i * 4;
    o[p] = br * m;
    o[p + 1] = bg * m;
    o[p + 2] = bb * m;
    rough.d[i] = 0.32 + (l - 0.5) * 0.1 + clamp01(smudge.d[i] - 0.55) * 0.12 - sc * 0.06;
  }
  return { albedo, normal: normalMap(height, tileMm / n, 1, 2.2), orm: ormImage(n, 1, rough, 0.92) };
}

// ═════════════════════════════ hazard stripes ═════════════════════════════
export const HAZARD_TILE_M = 0.5;

/** Worn 45° yellow/black floor paint: flaked to the concrete in worn zones, scratched, scuffed. */
export function genHazard(n: number): PbrImages {
  const tileMm = HAZARD_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const period = n / 2;
  const wear = perlin(n, n, 4, 4, 4, 91, 0.55);
  // paint flakes: cellular chips (≈8 mm) whose cell value decides if they have come off
  const flakeCells = Math.min(n / 4, tileMm / 8);
  const flakes = worley(n, n, flakeCells, flakeCells, 92, 1);
  const rag = fbm(n, n, Math.min(n / 2, tileMm / 2), Math.min(n / 2, tileMm / 2), 2, 96);
  const grime = perlin(n, n, 3, 3, 3, 93);
  const fine = fbm(n, n, Math.min(n / 2, tileMm / 1.5), Math.min(n / 2, tileMm / 1.5), 1, 94);
  const [yr, yg, yb] = hex('#f1c02e');
  const [kr, kg, kb] = hex('#24262b');
  const [sr, sg, sb] = hex('#77746e');
  const height = field(n);
  const rough = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const chipM = field(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const p = (x + y) % period;
      const e = Math.min(p, period - p, Math.abs(p - period / 2)) / Math.SQRT2;
      const yellowSide = p < period / 2 ? 1 : 0;
      const aa = clamp01(e / 0.9);
      const t = yellowSide ? 0.5 + 0.5 * aa : 0.5 - 0.5 * aa;
      // a flake is gone where local wear exceeds its cell value; ragged edge from fine noise
      const wv = smoothstep(0.56, 0.8, wear.d[i]);
      const edgeBias = flakes.f2.d[i] - flakes.f1.d[i] < 0.12 ? 0.06 : 0;
      const chip = smoothstep(0.0, 0.08, wv * 0.55 - flakes.id.d[i] * 0.9 + (rag.d[i] - 0.5) * 0.22 + edgeBias);
      chipM.d[i] = chip;
      const g = (1 - clamp01(grime.d[i] - 0.4) * 0.3 - wv * 0.08 + (fine.d[i] - 0.5) * 0.07) * 255;
      const cr = kr + (yr - kr) * t;
      const cg = kg + (yg - kg) * t;
      const cb = kb + (yb - kb) * t;
      const q = i * 4;
      o[q] = (cr + (sr - cr) * chip) * g;
      o[q + 1] = (cg + (sg - cg) * chip) * g;
      o[q + 2] = (cb + (sb - cb) * chip) * g;
      height.d[i] = (1 - chip) * 0.2 + (fine.d[i] - 0.5) * 0.03;
      rough.d[i] = 0.5 + chip * 0.35 + clamp01(grime.d[i] - 0.4) * 0.2 + wv * 0.08;
    }
  }
  // scratches through the paint
  const r = rng(95);
  const scr = field(n);
  for (let k = 0; k < 120; k++) {
    const x = r() * n;
    const y = r() * n;
    const a = r() * Math.PI * 2;
    const len = (8 + r() * 60) * pxPerMm;
    stroke(scr, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, Math.max(0.4, 0.3 * pxPerMm), 0.3, 0.4 + r() * 0.5, 'max');
  }
  for (let i = 0; i < n * n; i++) {
    const s = scr.d[i] * (1 - chipM.d[i]) * 0.55;
    if (s <= 0) continue;
    const p = i * 4;
    o[p] += (190 - o[p]) * s;
    o[p + 1] += (186 - o[p + 1]) * s;
    o[p + 2] += (176 - o[p + 2]) * s;
    height.d[i] -= s * 0.15;
    rough.d[i] += s * 0.25;
  }
  const ao = cavityAO(height, 2, 1.5, 0.7);
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.4), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ whiteboard ═════════════════════════════
export const WHITEBOARD_TILE_M = 2;

/** Pseudo-handwriting: a row of loopy cursive strokes starting at (x, y), `h` px tall. */
function scribble(f: Field, r: () => number, x: number, y: number, h: number, words: number, rad: number): void {
  let cx = x;
  for (let w = 0; w < words; w++) {
    const letters = 2 + Math.floor(r() * 6);
    const pts: number[] = [];
    let px = cx;
    for (let l = 0; l < letters; l++) {
      const tall = r() < 0.25 ? 1.7 : 1;
      const wdt = h * (0.45 + r() * 0.35);
      const steps = 6;
      const amp = tall * (0.8 + r() * 0.3);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const ang = t * Math.PI * 2;
        pts.push(px + wdt * t + Math.sin(ang) * wdt * 0.25, y + (0.5 - 0.5 * Math.cos(ang)) * h * amp);
      }
      px += wdt;
    }
    polyline(f, pts, rad, rad * 0.8, 1, 'max');
    cx = px + h * (0.6 + r() * 0.5);
  }
}

export function genWhiteboard(n: number): PbrImages {
  const tileMm = WHITEBOARD_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const r = rng(101);
  const ghostBlue = field(n);
  const ghostRed = field(n);
  const wipe = field(n);
  const rad = Math.max(0.6, 1.6 * pxPerMm);
  // a few lines of erased notes, a box diagram and an arrow
  for (let k = 0; k < 7; k++) {
    const target = r() < 0.75 ? ghostBlue : ghostRed;
    scribble(target, r, r() * n * 0.7, r() * n * 0.9 + n * 0.05, (28 + r() * 20) * pxPerMm, 2 + Math.floor(r() * 3), rad);
  }
  for (let k = 0; k < 3; k++) {
    const x = r() * n * 0.8;
    const y = r() * n * 0.8;
    const w = (200 + r() * 260) * pxPerMm;
    const h = (120 + r() * 160) * pxPerMm;
    polyline(ghostBlue, [x, y, x + w, y + 3, x + w - 2, y + h, x + 2, y + h - 3, x, y], rad, rad, 0.8, 'max');
    if (k < 2) polyline(ghostBlue, [x + w, y + h / 2, x + w + 180 * pxPerMm, y + h / 2 + 40 * pxPerMm], rad, rad, 0.8, 'max');
  }
  // eraser swipes: broad soft arcs that smear the ghosts and leave a slightly duller finish
  for (let k = 0; k < 10; k++) {
    const x = r() * n;
    const y = r() * n;
    const pts: number[] = [];
    for (let s = 0; s <= 10; s++) pts.push(x + s * 30 * pxPerMm, y + Math.sin(s * 0.7 + k) * 40 * pxPerMm);
    polyline(wipe, pts, 30 * pxPerMm, 30 * pxPerMm, 0.6 + r() * 0.4, 'max', 'round');
  }
  blur(ghostBlue, Math.max(1, 1.5 * pxPerMm), Math.max(1, 1.5 * pxPerMm), 2);
  blur(ghostRed, Math.max(1, 1.5 * pxPerMm), Math.max(1, 1.5 * pxPerMm), 2);
  blur(wipe, Math.max(1, 10 * pxPerMm), Math.max(1, 10 * pxPerMm), 2);
  const peel = fbm(n, n, Math.min(n / 3, tileMm / 8), Math.min(n / 3, tileMm / 8), 2, 102);
  const low = perlin(n, n, 3, 3, 3, 103);
  const albedo = img(n);
  const o = albedo.data;
  const [wr, wg, wb] = hex('#f7f8f6');
  const [ur, ug, ub] = hex('#9aaac2');
  const [rr, rg, rb] = hex('#d4a29b');
  const [sr, sg, sb] = hex('#dfe3e8');
  const rough = field(n);
  const height = field(n);
  for (let i = 0; i < n * n; i++) {
    const wp = wipe.d[i];
    const gb = ghostBlue.d[i];
    const gr = ghostRed.d[i];
    const kb = gb * 0.09 * (1 - wp * 0.5);
    const kr = gr * 0.08 * (1 - wp * 0.5);
    const ks = wp * 0.06;
    let cr = wr + (ur - wr) * kb;
    let cg = wg + (ug - wg) * kb;
    let cb = wb + (ub - wb) * kb;
    cr += (rr - cr) * kr;
    cg += (rg - cg) * kr;
    cb += (rb - cb) * kr;
    cr += (sr - cr) * ks;
    cg += (sg - cg) * ks;
    cb += (sb - cb) * ks;
    const m = (1 + (low.d[i] - 0.5) * 0.015) * 255;
    const p = i * 4;
    o[p] = cr * m;
    o[p + 1] = cg * m;
    o[p + 2] = cb * m;
    rough.d[i] = 0.07 + wp * 0.12 + (gb + gr) * 0.06 + clamp01(low.d[i] - 0.55) * 0.05;
    height.d[i] = (peel.d[i] - 0.5) * 0.01;
  }
  return { albedo, normal: normalMap(height, tileMm / n, 1, 2), orm: ormImage(n, 1, rough, 0) };
}

// ═════════════════════════════ cork ═════════════════════════════
export const CORK_TILE_M = 0.5;

/** Agglomerated cork: granules of varied tone, dark crevices, a few push-pin holes. */
export function genCork(n: number): PbrImages {
  const tileMm = CORK_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const cellsA = Math.min(n / 3, tileMm / 3.2);
  const A = worley(n, n, cellsA, cellsA, 111, 1);
  const cellsB = Math.min(n / 2.2, tileMm / 1.4);
  const B = worley(n, n, cellsB, cellsB, 112, 1);
  const pal = ['#d4a771', '#c3925f', '#b07e4f', '#9a6a40', '#e0b887', '#7c5232'].map(hex);
  const PR = new Float32Array(pal.map((c) => c[0]));
  const PG = new Float32Array(pal.map((c) => c[1]));
  const PB = new Float32Array(pal.map((c) => c[2]));
  const np = pal.length;
  const height = field(n);
  const albedo = img(n);
  const o = albedo.data;
  const rough = field(n);
  for (let i = 0; i < n * n; i++) {
    const crev = 1 - smoothstep(0.0, 0.16, A.f2.d[i] - A.f1.d[i]);
    const crevB = 1 - smoothstep(0.0, 0.12, B.f2.d[i] - B.f1.d[i]);
    const idv = A.id.d[i];
    const k = Math.min(np - 1, Math.floor(idv * idv * np * 1.05));
    const k2 = (k + 2) % np;
    const t = B.id.d[i] * 0.35;
    const m = (1 - crev * 0.45 - crevB * 0.15) * 255;
    const p = i * 4;
    o[p] = (PR[k] + (PR[k2] - PR[k]) * t) * m;
    o[p + 1] = (PG[k] + (PG[k2] - PG[k]) * t) * m;
    o[p + 2] = (PB[k] + (PB[k2] - PB[k]) * t) * m;
    height.d[i] = (1 - A.f1.d[i]) * 0.5 + (1 - B.f1.d[i]) * 0.2 - crev * 0.5 - crevB * 0.2;
    rough.d[i] = 0.86 + crev * 0.1;
  }
  const r = rng(113);
  for (let k = 0; k < 9; k++) {
    const x = r() * n;
    const y = r() * n;
    disk(height, x, y, Math.max(0.6, 0.7 * pxPerMm), -1.5, 'min', 'flat');
    const p = (Math.floor(y) * n + Math.floor(x)) * 4;
    o[p] *= 0.4;
    o[p + 1] *= 0.4;
    o[p + 2] *= 0.4;
  }
  const ao = cavityAO(height, Math.max(1, 1.5 * pxPerMm), 0.9, 0.45);
  return { albedo, normal: normalMap(height, tileMm / n, 1, 2.2), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ cardboard ═════════════════════════════
export const CARDBOARD_TILE_M = 1;

/** Kraft liner over C-flute: faint flute ridges (8 mm pitch along u), fibres, scuffs. */
export function genCardboard(n: number): PbrImages {
  const tileMm = CARDBOARD_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const flutes = Math.round(tileMm / 8);
  const fib = fbm(n, n, Math.min(n / 2, tileMm / 4), Math.min(n / 2, tileMm / 14), 2, 121, 0.6);
  const low = perlin(n, n, 3, 3, 4, 122);
  const r = rng(123);
  const fibres = field(n);
  const nF = Math.round(CARDBOARD_TILE_M * CARDBOARD_TILE_M * 9000);
  for (let k = 0; k < nF; k++) {
    const x = r() * n;
    const y = r() * n;
    const a = r() * Math.PI * 2;
    const len = (1.5 + r() * 4) * pxPerMm;
    stroke(fibres, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, Math.max(0.35, 0.18 * pxPerMm), 0.3, r() < 0.5 ? 1 : -1, 'add');
  }
  const flute = new Float32Array(n);
  for (let x = 0; x < n; x++) flute[x] = 0.5 + 0.5 * Math.cos((x / n) * flutes * Math.PI * 2);
  const [cr, cg, cb] = hex('#c49a68');
  const albedo = img(n);
  const o = albedo.data;
  const height = field(n);
  const rough = field(n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const fl = flute[x];
      const m = (1 + (fib.d[i] - 0.5) * 0.09 + (low.d[i] - 0.5) * 0.09 + fibres.d[i] * 0.06 + (fl - 0.5) * 0.025) * 255;
      const p = i * 4;
      o[p] = cr * m;
      o[p + 1] = cg * m;
      o[p + 2] = cb * m * 0.98;
      height.d[i] = fl * 0.12 + (fib.d[i] - 0.5) * 0.03 + fibres.d[i] * 0.01;
      rough.d[i] = 0.86 + (fib.d[i] - 0.5) * 0.08;
    }
  }
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.6), orm: ormImage(n, 1, rough, 0) };
}

// ═════════════════════════════ grass ═════════════════════════════
export const GRASS_TILE_M = 1;

/**
 * Dense stylised turf: thousands of tapered blades rasterised with a height test (taller blades and
 * blade tips win), dark thatch between them, colour drifting from deep green to sun-bleached tips.
 */
export function genGrass(n: number): PbrImages {
  const tileMm = GRASS_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const H = field(n, n, -1);
  const R = field(n);
  const Gc = field(n);
  const B = field(n);
  const soil = perlin(n, n, 8, 8, 3, 131);
  const patch = perlin(n, n, 3, 3, 3, 132);
  const [s1r, s1g, s1b] = hex('#2a3d20');
  const [s2r, s2g, s2b] = hex('#3f4a26');
  for (let i = 0; i < n * n; i++) {
    const t = soil.d[i];
    R.d[i] = s1r + (s2r - s1r) * t;
    Gc.d[i] = s1g + (s2g - s1g) * t;
    B.d[i] = s1b + (s2b - s1b) * t;
  }
  const greens = ['#4a8a38', '#579a41', '#64a84b', '#73b553', '#82c05c', '#539040', '#93c866'].map(hex);
  const [tr, tg, tb] = hex('#c2d277');
  const r = rng(133);
  // enough blades to cover the thatch ~2.4× over at any resolution (area ≈ length × 2·width × taper)
  const avgArea = 27 * 0.75 * pxPerMm * Math.max(0.6, 2.1 * pxPerMm) * 2 * 0.55;
  const blades = Math.round((n * n * 2.2) / avgArea);
  for (let k = 0; k < blades; k++) {
    const x0 = r() * n;
    const y0 = r() * n;
    const lenMm = 12 + r() * 30;
    const a = r() * Math.PI * 2; // seen from above: blades lean every which way
    const len = lenMm * pxPerMm * (0.5 + 0.5 * r());
    const wdt = Math.max(0.6, (1.4 + r() * 1.4) * pxPerMm);
    const bright = 0.86 + r() * 0.26;
    const pi = Math.floor(patch.d[(Math.floor(y0) % n) * n + (Math.floor(x0) % n)] * 4.2 + r() * 3) % greens.length;
    const [gr, gg, gb] = greens[pi];
    const top = 0.4 + r() * 0.6; // blade tip height
    // rasterise as a tapered capsule with per-pixel height = lerp(base, top, t)
    const x1 = x0 + Math.cos(a) * len;
    const y1 = y0 + Math.sin(a) * len;
    const minX = Math.floor(Math.min(x0, x1) - wdt - 1);
    const maxX = Math.ceil(Math.max(x0, x1) + wdt + 1);
    const minY = Math.floor(Math.min(y0, y1) - wdt - 1);
    const maxY = Math.ceil(Math.max(y0, y1) + wdt + 1);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l2 = dx * dx + dy * dy || 1;
    for (let py = minY; py <= maxY; py++) {
      const wy = ((py % n) + n) % n;
      const cy = py + 0.5;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        let t = ((cx - x0) * dx + (cy - y0) * dy) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x0 + dx * t - cx;
        const ey = y0 + dy * t - cy;
        const rad = wdt * (1 - t * 0.85);
        const d2 = ex * ex + ey * ey;
        if (d2 > rad * rad) continue;
        const q2 = d2 / (rad * rad);
        const hgt = top * (0.25 + 0.75 * t) + Math.sqrt(1 - q2) * 0.06;
        const i = wy * n + (((px % n) + n) % n);
        if (hgt <= H.d[i]) continue;
        H.d[i] = hgt;
        const tip = smoothstep(0.55, 1, t) * 0.55;
        const shade = (0.62 + 0.38 * t * top) * bright; // low blades / blade bases sit in the shade
        R.d[i] = (gr + (tr - gr) * tip) * shade;
        Gc.d[i] = (gg + (tg - gg) * tip) * shade;
        B.d[i] = (gb + (tb - gb) * tip) * shade;
      }
    }
  }
  const albedo = img(n);
  const o = albedo.data;
  const rough = field(n);
  for (let i = 0; i < n * n; i++) {
    const h = H.d[i] < 0 ? -0.15 : H.d[i];
    const p = i * 4;
    o[p] = R.d[i] * 255;
    o[p + 1] = Gc.d[i] * 255;
    o[p + 2] = B.d[i] * 255;
    rough.d[i] = h < 0 ? 0.95 : 0.62 + (1 - h) * 0.2;
    H.d[i] = h * 6; // mm
  }
  const ao = cavityAO(H, Math.max(2, 3 * pxPerMm), 0.18, 0.35);
  return { albedo, normal: normalMap(H, tileMm / n, 1, 0.9), orm: ormImage(n, ao, rough, 0) };
}

// ═════════════════════════════ blueprint ═════════════════════════════
export const BLUEPRINT_TILE_M = 1;

/** Cyanotype paper: 6.25 cm grid, 25 cm major lines, faint drafting, paper tooth. */
export function genBlueprint(n: number): PbrImages {
  const tileMm = BLUEPRINT_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const lines = field(n);
  const minor = n / 16;
  const lw = Math.max(0.5, 0.45 * pxPerMm);
  for (let k = 0; k < 16; k++) {
    const p = k * minor;
    const v = k % 4 === 0 ? 1 : 0.4;
    const wdt = k % 4 === 0 ? lw * 1.8 : lw;
    rect(lines, p - wdt, 0, p + wdt, n, v, 'max');
    rect(lines, 0, p - wdt, n, p + wdt, v, 'max');
  }
  // faint drafting: a few circles and dimension lines
  const r = rng(141);
  const draft = field(n);
  for (let k = 0; k < 5; k++) {
    const cx = r() * n;
    const cy = r() * n;
    const rad = (40 + r() * 120) * pxPerMm;
    const pts: number[] = [];
    for (let s = 0; s <= 48; s++) pts.push(cx + Math.cos((s / 48) * Math.PI * 2) * rad, cy + Math.sin((s / 48) * Math.PI * 2) * rad);
    polyline(draft, pts, lw * 0.8, lw * 0.8, 1, 'max');
    stroke(draft, cx - rad * 1.3, cy, cx + rad * 1.3, cy, lw * 0.6, lw * 0.6, 0.7, 'max');
  }
  const paper = fbm(n, n, Math.min(n / 2, tileMm / 1.5), Math.min(n / 2, tileMm / 1.5), 2, 142);
  const blot = perlin(n, n, 4, 4, 4, 143);
  const [br, bg, bb] = hex('#1e5aa8');
  const [ir, ig, ib] = hex('#eaf3ff');
  const albedo = img(n);
  const o = albedo.data;
  const height = field(n);
  for (let i = 0; i < n * n; i++) {
    const s = 1 + (blot.d[i] - 0.5) * 0.14 + (paper.d[i] - 0.5) * 0.06;
    const a = clamp01(lines.d[i] * 0.55 + draft.d[i] * 0.35);
    const p = i * 4;
    o[p] = (br * s + (ir - br * s) * a) * 255;
    o[p + 1] = (bg * s + (ig - bg * s) * a) * 255;
    o[p + 2] = (bb * s + (ib - bb * s) * a) * 255;
    height.d[i] = (paper.d[i] - 0.5) * 0.05;
  }
  return { albedo, normal: normalMap(height, tileMm / n, 1, 1.5), orm: ormImage(n, 1, 0.82, 0) };
}

// ═════════════════════════════ fluorescent light panel ═════════════════════════════
export const LIGHTPANEL_TILE_M = 0.6;

/**
 * 60 cm recessed troffer: painted steel frame, prismatic acrylic lens (5 mm pyramids) glowing with
 * three soft lamp bands and a gentle fall-off toward the frame. Emissive = glow mask.
 */
export function genLightPanel(n: number): PbrImages {
  const tileMm = LIGHTPANEL_TILE_M * 1000;
  const pxPerMm = n / tileMm;
  const F = 21 * pxPerMm; // frame width
  const pitch = Math.max(3, 5 * pxPerMm);
  const albedo = img(n);
  const emissive = img(n);
  const o = albedo.data;
  const e = emissive.data;
  const height = field(n);
  const rough = field(n);
  for (let y = 0; y < n; y++) {
    const v = y / n;
    const bands =
      0.5 * Math.exp(-(((v - 0.22) * 9) ** 2)) + 0.5 * Math.exp(-(((v - 0.5) * 9) ** 2)) + 0.5 * Math.exp(-(((v - 0.78) * 9) ** 2));
    const py = (y / pitch) % 1;
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const d = Math.min(x + 0.5, y + 0.5, n - x - 0.5, n - y - 0.5);
      const frame = 1 - smoothstep(F - 0.7, F + 0.7, d);
      // prism pyramids: |sawtooth| in both axes
      const px = (x / pitch) % 1;
      const pyr = 1 - Math.max(Math.abs(px - 0.5), Math.abs(py - 0.5)) * 2;
      const inner = smoothstep(F, F + 55 * pxPerMm, d);
      const glow = (0.62 + 0.22 * inner + 0.2 * bands) * (0.93 + 0.07 * pyr) * (1 - frame);
      const fc = 0.86 - (d < 2.5 * pxPerMm ? 0.12 : 0);
      const ac = (frame * fc + (1 - frame) * 0.97) * 255;
      const p = i * 4;
      o[p] = ac;
      o[p + 1] = ac;
      o[p + 2] = ac;
      const ev = clamp01(glow * 0.97) * 255;
      e[p] = ev;
      e[p + 1] = ev;
      e[p + 2] = ev;
      height.d[i] = frame * 2.5 + (1 - frame) * pyr * 0.35;
      rough.d[i] = frame * 0.38 + (1 - frame) * 0.25;
    }
  }
  return { albedo, emissive, normal: normalMap(height, tileMm / n, 1, 1), orm: ormImage(n, 1, rough, 0) };
}
