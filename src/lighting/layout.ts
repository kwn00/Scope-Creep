/**
 * Lightmap atlas for the static solids of a level: a pure, deterministic function of the level definition
 * (no trigonometry in anything that ends up in the layout, so every browser computes the same atlas).
 *
 * 1. All axis-aligned solids span an irregular grid (one plane per box side). Cells inside opaque solids
 *    are blocked; a flood fill from the spawn point finds the air the player can look at (through glass).
 * 2. Every box face is split into the rectangles that touch reachable air and the ones nobody can see
 *    (inside other solids, outside of the building). Visible rectangles become charts whose edges sit
 *    exactly on texel centres, so light stops at a wall instead of bleeding under it.
 * 3. Rectangles get extra boundary vertices wherever a neighbour has a corner: no T-junction cracks.
 * 4. Skyline packing at ~16 texels per metre, lowered until everything fits the maximum atlas size.
 */
import type { LevelDef, MaterialName, SolidDef } from '../types';

export interface LayoutSolid {
  /** Index in `def.solids`. */
  index: number;
  /** Box geometry relative to the solid's centre (before its rotation), CCW from outside. */
  position: Float32Array;
  normal: Float32Array;
  /** Atlas coordinates 0‥1; all zero-area for faces nobody sees and for solids that are not lightmapped. */
  uv1: Float32Array;
  indices: Uint32Array;
  /** False for glass, sky windows, light panels and voids. */
  lightmapped: boolean;
}

export interface StaticLayout {
  width: number;
  height: number;
  texelsPerMetre: number;
  solids: LayoutSolid[];
  /** AABB of the visible solids. */
  min: [number, number, number];
  max: [number, number, number];
  /** skyWindow panels: the light of the sky and of the sun enters through them, whatever is behind. */
  portals: Portal[];
  /** Air the player can see reaches the edge of the level (no closed shell). */
  open: boolean;
  /** Is this point in air the player can see, inside the building? */
  indoorAir(x: number, y: number, z: number): boolean;
  /** Hash of every chart rectangle and solid (exact numbers only). */
  hash: string;
  stats: { charts: number; area: number; hiddenArea: number; usage: number; ms: number };
}

export type LayoutInput = Pick<LevelDef, 'solids' | 'spawn'> & { elements?: LevelDef['elements'] };

export interface Portal {
  min: V3;
  max: V3;
  /** Unit axis vector from the panel into the room. */
  inward: V3;
}

const DENSITY = 16;
const MAX_SIZE = 2048;
/**
 * Free texels kept around every chart (each side). Colour is stored at half resolution (codec.ts), so charts start on even
 * texels and keep two to themselves: with one, the edge of a white wall took on the tint of its neighbour in the atlas.
 */
const PAD = 2;
/** Texels a chart of this size takes up in one direction. */
const cell = (n: number): number => n + (n & 1) + 2 * PAD;
/** Downward-facing surfaces only receive smooth bounce light. */
const CEILING_DENSITY = 0.75;
/** Hidden spots smaller than this (m, both directions) do not split a face: the baker dilates over them. */
const MIN_ISLAND = 1.0;
const MERGE = 1e-4;
/** How far behind a window the outside of the building still gets light of its own (m). */
const OUTSIDE_REACH = 1.2;
/** Gaps between solids narrower than this do not connect rooms with the outside (m). */
const CRACK = 0.35;
/** Visible parts of a face reach this far into the solids they end at (m). Not part of the hash. */
const OVERLAP = 1e-3;

type V3 = [number, number, number];

const NOT_LIGHTMAPPED = new Set<MaterialName>(['glass', 'skyWindow', 'lightPanel', 'void']);

interface Chart {
  /** Texel size including the edge texels, density scale and metres. */
  wm: number;
  hm: number;
  density: number;
  w: number;
  h: number;
  x: number;
  y: number;
  rot: boolean;
}

interface FaceRect {
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  /** Plane coordinate, then the rectangle along the other two axes (world, or local for rotated solids). */
  plane: number;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  chart: Chart | null;
  /** Edges u0, u1, v0, v1: does the face run into another solid there? */
  into: [boolean, boolean, boolean, boolean];
}

/** The two in-plane axes of a face with normal axis `a`. */
const UAX = [2, 0, 0] as const;
const VAX = [1, 2, 1] as const;

function uniqueSorted(values: number[]): number[] {
  values.sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of values) if (out.length === 0 || v - out[out.length - 1] > MERGE) out.push(v);
  return out;
}

function indexOf(arr: number[], v: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < v - MERGE * 1.5) lo = mid + 1;
    else hi = mid;
  }
  // nearest of lo and its neighbour (values merged into the previous plane)
  if (lo > 0 && Math.abs(arr[lo - 1] - v) < Math.abs(arr[lo] - v)) return lo - 1;
  return lo;
}

/** Largest rectangle (by metric area) of `true` cells in an irregular grid; null when none is left. */
function largestRect(mask: Uint8Array, nu: number, nv: number, us: number[], vs: number[], u0: number, v0: number): { a0: number; a1: number; b0: number; b1: number } | null {
  let best = 0;
  let res: { a0: number; a1: number; b0: number; b1: number } | null = null;
  const height = new Int32Array(nu); // consecutive true cells below the current row
  const stack: number[] = [];
  for (let b = 0; b < nv; b++) {
    for (let a = 0; a < nu; a++) height[a] = mask[b * nu + a] ? height[a] + 1 : 0;
    stack.length = 0;
    for (let a = 0; a <= nu; a++) {
      const h = a < nu ? height[a] : 0;
      while (stack.length && height[stack[stack.length - 1]] >= h) {
        const top = stack.pop()!;
        const hh = height[top];
        if (hh === 0) continue;
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const wm = us[u0 + a] - us[u0 + left];
        const hm = vs[v0 + b + 1] - vs[v0 + b + 1 - hh];
        const area = wm * hm;
        if (area > best * (1 + 1e-9) + 1e-12) {
          best = area;
          res = { a0: left, a1: a, b0: b + 1 - hh, b1: b + 1 };
        }
      }
      stack.push(a);
    }
  }
  return res;
}

/** Treat small hidden islands as visible (posts, table legs…): splitting around them costs more than it gives. */
function fillIslands(vis: Uint8Array, nu: number, nv: number, us: number[], vs: number[], u0: number, v0: number): void {
  const seen = new Uint8Array(nu * nv);
  const queue: number[] = [];
  for (let s = 0; s < vis.length; s++) {
    if (vis[s] || seen[s]) continue;
    queue.length = 0;
    queue.push(s);
    seen[s] = 1;
    let a0 = nu, a1 = 0, b0 = nv, b1 = 0;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q];
      const a = c % nu;
      const b = (c - a) / nu;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a + 1);
      b0 = Math.min(b0, b); b1 = Math.max(b1, b + 1);
      if (a > 0 && !vis[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; queue.push(c - 1); }
      if (a < nu - 1 && !vis[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; queue.push(c + 1); }
      if (b > 0 && !vis[c - nu] && !seen[c - nu]) { seen[c - nu] = 1; queue.push(c - nu); }
      if (b < nv - 1 && !vis[c + nu] && !seen[c + nu]) { seen[c + nu] = 1; queue.push(c + nu); }
    }
    if (queue.length === nu * nv) return; // the whole face is hidden
    if (us[u0 + a1] - us[u0 + a0] < MIN_ISLAND && vs[v0 + b1] - vs[v0 + b0] < MIN_ISLAND) for (const c of queue) vis[c] = 1;
  }
}

// ───────────────────────────── packing ─────────────────────────────

/** Skyline bottom-left. Returns the used height, or Infinity when a chart does not fit in `maxH`. */
function pack(charts: Chart[], W: number, maxH: number): number {
  let sky: Array<{ x: number; y: number; w: number }> = [{ x: 0, y: 0, w: W }];
  let top = 0;
  for (const c of charts) {
    const w = cell(c.w);
    const h = cell(c.h);
    if (w > W) return Infinity;
    let bestY = Infinity;
    let bestX = 0;
    let bestI = -1;
    for (let i = 0; i < sky.length; i++) {
      const x = sky[i].x;
      if (x + w > W) break;
      let y = 0;
      let left = w;
      for (let j = i; left > 0; j++) {
        y = Math.max(y, sky[j].y);
        left -= sky[j].w;
        if (y >= bestY) break;
      }
      if (y < bestY) {
        bestY = y;
        bestX = x;
        bestI = i;
      }
    }
    if (bestI < 0 || bestY + h > maxH) return Infinity;
    c.x = bestX + PAD;
    c.y = bestY + PAD;
    top = Math.max(top, bestY + h);
    // raise the skyline over [bestX, bestX + w)
    const next: typeof sky = [];
    let placed = false;
    for (const s of sky) {
      const s1 = s.x + s.w;
      if (s1 <= bestX || s.x >= bestX + w) {
        if (!placed && s.x >= bestX + w) {
          next.push({ x: bestX, y: bestY + h, w });
          placed = true;
        }
        next.push(s);
        continue;
      }
      if (s.x < bestX) next.push({ x: s.x, y: s.y, w: bestX - s.x });
      if (!placed) {
        next.push({ x: bestX, y: bestY + h, w });
        placed = true;
      }
      if (s1 > bestX + w) next.push({ x: bestX + w, y: s.y, w: s1 - bestX - w });
    }
    if (!placed) next.push({ x: bestX, y: bestY + h, w });
    // merge equal heights
    sky = [];
    for (const s of next) {
      const l = sky[sky.length - 1];
      if (l && l.y === s.y) l.w += s.w;
      else sky.push(s);
    }
  }
  return top;
}

function sizeCharts(charts: Chart[], tpm: number): void {
  for (const c of charts) {
    let w = Math.max(2, Math.ceil(c.wm * tpm * c.density - 1e-6) + 1);
    let h = Math.max(2, Math.ceil(c.hm * tpm * c.density - 1e-6) + 1);
    c.rot = h > w;
    if (c.rot) [w, h] = [h, w];
    c.w = w;
    c.h = h;
  }
}

function packAll(charts: Chart[], density: number, maxSize: number): { width: number; height: number; tpm: number } {
  for (let tpm = density; ; tpm *= 0.94) {
    sizeCharts(charts, tpm);
    const order = charts.slice().sort((a, b) => b.h - a.h || b.w - a.w || charts.indexOf(a) - charts.indexOf(b));
    let area = 0;
    for (const c of charts) area += cell(c.w) * cell(c.h);
    let best: { w: number; h: number } | null = null;
    for (const W of [256, 512, 1024, 2048]) {
      if (W > maxSize || W * maxSize < area) continue;
      const h = pack(order, W, maxSize);
      if (!Number.isFinite(h)) continue;
      const H = Math.max(4, Math.ceil(h / 4) * 4);
      // prefer the smaller texture, then the squarer one
      if (!best || W * H < best.w * best.h * 0.98) best = { w: W, h: H };
      if (H <= W) break;
    }
    if (best) {
      pack(order, best.w, maxSize);
      return { width: best.w, height: best.h, tpm };
    }
    if (tpm < 0.5) throw new Error('lightmap atlas does not fit');
  }
}

// ───────────────────────────── hash ─────────────────────────────

/** 53-bit string hash (two FNV-1a lanes), hex. */
export function hashText(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ (c + 0x9e37), 0x85ebca6b);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const num = (n: number): string => (Math.round(n * 1e4) / 1e4 + 0).toString();

// ───────────────────────────── layout ─────────────────────────────

/** The two in-plane coordinates of a face corner → position in xyz. */
function facePoint(axis: number, plane: number, u: number, v: number): V3 {
  const p: V3 = [0, 0, 0];
  p[axis] = plane;
  p[UAX[axis]] = u;
  p[VAX[axis]] = v;
  return p;
}

function build(def: LayoutInput, density: number, maxSize: number): StaticLayout {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const solids = def.solids;
  const usable = (s: SolidDef): boolean => s.visible !== false && s.size[0] > 0 && s.size[1] > 0 && s.size[2] > 0;
  const rotated = (s: SolidDef): boolean => !!s.rot && (s.rot[0] !== 0 || s.rot[1] !== 0 || s.rot[2] !== 0);

  // ── irregular grid ──
  const raw: [number[], number[], number[]] = [[], [], []];
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const s of solids) {
    if (!usable(s) || rotated(s)) continue;
    for (let k = 0; k < 3; k++) {
      const a = s.pos[k] - s.size[k] / 2;
      const b = s.pos[k] + s.size[k] / 2;
      raw[k].push(a, b);
      min[k] = Math.min(min[k], a);
      max[k] = Math.max(max[k], b);
    }
  }
  // a ring of open cells around the level: the world outside
  for (let k = 0; k < 3; k++) if (raw[k].length) raw[k].push(min[k] - 2, max[k] + 2);
  const G = raw.map(uniqueSorted) as [number[], number[], number[]];
  const n: V3 = [Math.max(0, G[0].length - 1), Math.max(0, G[1].length - 1), Math.max(0, G[2].length - 1)];
  const cells = n[0] * n[1] * n[2];
  const at = (x: number, y: number, z: number): number => x + n[0] * (y + n[1] * z);
  const state = new Uint8Array(cells); // 0 free, 1 blocked, 2 reached
  const range = (s: Pick<SolidDef, 'pos' | 'size'>): Array<[number, number]> =>
    [0, 1, 2].map((k) => [indexOf(G[k], s.pos[k] - s.size[k] / 2), indexOf(G[k], s.pos[k] + s.size[k] / 2)]);
  for (const s of solids) {
    if (!usable(s) || rotated(s) || s.material === 'glass') continue;
    const [rx, ry, rz] = range(s);
    for (let z = rz[0]; z < rz[1]; z++) for (let y = ry[0]; y < ry[1]; y++) {
      const o = at(0, y, z);
      state.fill(1, o + rx[0], o + rx[1]);
    }
  }
  // ── flood fill from the player's eye ──
  const sxy = n[0] * n[1];
  const cellOf = (k: number, v: number): number => {
    const g = G[k];
    let i = 0;
    while (i < n[k] - 1 && g[i + 1] <= v) i++;
    return i;
  };
  const seeds: number[] = [];
  if (cells > 0) {
    const sp = def.spawn.pos;
    for (const dy of [1.6, 0.9, 0.3]) {
      const i = at(cellOf(0, sp[0]), cellOf(1, sp[1] + dy), cellOf(2, sp[2]));
      if (state[i] === 0) seeds.push(i);
    }
  }
  /** Visit the free neighbours of cell `i`: f(neighbour, metres between the cell centres). */
  const around = (i: number, f: (j: number, d: number, axis: number) => void): void => {
    const x = i % n[0];
    const y = ((i - x) / n[0]) % n[1];
    const z = (i - x - y * n[0]) / sxy;
    const c = [x, y, z];
    const step = [1, n[0], sxy];
    for (let k = 0; k < 3; k++) {
      const g = G[k];
      if (c[k] > 0) f(i - step[k], (g[c[k] + 1] - g[c[k] - 1]) / 2, k);
      if (c[k] < n[k] - 1) f(i + step[k], (g[c[k] + 2] - g[c[k]]) / 2, k);
    }
  };
  // outside air: connected to the edge of the grid without passing through glass
  const outside = new Uint8Array(cells);
  {
    const shut = new Uint8Array(cells);
    const close = (s: Pick<SolidDef, 'pos' | 'size'>): void => {
      const [rx, ry, rz] = range(s);
      for (let z = rz[0]; z < rz[1]; z++) for (let y = ry[0]; y < ry[1]; y++) shut.fill(1, at(0, y, z) + rx[0], at(0, y, z) + rx[1]);
    };
    for (const s of solids) if (usable(s) && !rotated(s) && s.material === 'glass') close(s);
    // elevator cabins bring their own walls and often stand outside of the building's shell
    for (const e of def.elements ?? []) {
      if (e.type !== 'exit') continue;
      const [ex, ey, ez] = e.size ?? [1.6, 2.6, 1.6];
      const half = Math.max(ex, ez) / 2 + 0.45;
      for (let z = cellOf(2, e.pos[2] - half); z <= cellOf(2, e.pos[2] + half); z++) {
        for (let y = cellOf(1, e.pos[1]); y <= cellOf(1, e.pos[1] + ey + 0.4); y++) {
          for (let x = cellOf(0, e.pos[0] - half); x <= cellOf(0, e.pos[0] + half); x++) shut[at(x, y, z)] = 1;
        }
      }
    }
    const queue: number[] = [];
    const push = (i: number): void => {
      if (state[i] === 0 && !shut[i] && !outside[i]) {
        outside[i] = 1;
        queue.push(i);
      }
    };
    for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
      if (x === 0 || y === 0 || z === 0 || x === n[0] - 1 || y === n[1] - 1 || z === n[2] - 1) push(at(x, y, z));
    }
    /** Cracks between solids are not openings: the way in must be wide enough across our direction. */
    const wide = (i: number, axis: number): boolean => {
      const x = i % n[0];
      const y = ((i - x) / n[0]) % n[1];
      const c = [x, y, (i - x - y * n[0]) / sxy];
      const step = [1, n[0], sxy];
      for (let k = 0; k < 3; k++) {
        if (k === axis) continue;
        const g = G[k];
        let free = g[c[k] + 1] - g[c[k]];
        for (const dir of [1, -1]) {
          for (let l = c[k] + dir, j = i + dir * step[k]; free < CRACK && l >= 0 && l < n[k] && state[j] === 0 && !shut[j]; l += dir, j += dir * step[k]) free += g[l + 1] - g[l];
        }
        if (free < CRACK) return false;
      }
      return true;
    };
    for (let q = 0; q < queue.length; q++) around(queue[q], (j, _d, axis) => {
      if (state[j] === 0 && !outside[j] && wide(j, axis)) push(j);
    });
    // a level without a closed shell has no "outside"
    if (seeds.some((i) => outside[i])) outside.fill(0);
  }
  let open = false;
  if (cells > 0) {
    const far = new Float32Array(cells).fill(Infinity); // metres walked through outside air
    const queue: number[] = [];
    const push = (i: number, d: number): void => {
      if (state[i] === 1) return;
      if (outside[i]) open = true;
      const w = outside[i] ? d : 0;
      if (w > OUTSIDE_REACH || w >= far[i]) return;
      far[i] = w;
      state[i] = 2;
      queue.push(i);
    };
    if (seeds.length) for (const i of seeds) push(i, 0);
    else for (let i = 0; i < cells; i++) push(i, 0); // no free seed: treat every free cell as visible
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      around(i, (j, d) => push(j, far[i] + d));
    }
  }

  // ── openings ──
  const portals: Portal[] = [];
  for (const s of solids) {
    if (!usable(s) || rotated(s) || s.material !== 'skyWindow') continue;
    const R = range(s);
    const axis = s.size[0] <= s.size[1] && s.size[0] <= s.size[2] ? 0 : s.size[1] <= s.size[2] ? 1 : 2;
    const ua = UAX[axis], va = VAX[axis];
    // the room is on the side with more indoor air
    const seen = [0, 0];
    for (const k of [0, 1]) {
      const c: V3 = [0, 0, 0];
      for (let b = R[va][0]; b < R[va][1]; b++) for (let a = R[ua][0]; a < R[ua][1]; a++) {
        c[ua] = a;
        c[va] = b;
        const area = (G[ua][a + 1] - G[ua][a]) * (G[va][b + 1] - G[va][b]);
        let depth = 0;
        for (let l = k ? R[axis][1] : R[axis][0] - 1; l >= 0 && l < n[axis] && depth < 3; l += k ? 1 : -1) {
          c[axis] = l;
          const i = at(c[0], c[1], c[2]);
          if (state[i] === 1) break;
          if (!outside[i]) depth += G[axis][l + 1] - G[axis][l];
        }
        seen[k] += area * Math.min(depth, 3);
      }
    }
    const inward: V3 = [0, 0, 0];
    inward[axis] = seen[1] >= seen[0] ? 1 : -1;
    portals.push({
      min: [s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2],
      max: [s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2],
      inward,
    });
  }

  // ── faces → rectangles ──
  const charts: Chart[] = [];
  const perSolid: Array<{ index: number; solid: SolidDef; rects: FaceRect[]; lightmapped: boolean; local: boolean }> = [];
  let area = 0;
  let hiddenArea = 0;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!usable(s)) continue;
    const rects: FaceRect[] = [];
    const lightmapped = !NOT_LIGHTMAPPED.has(s.material);
    const local = rotated(s);
    const addChart = (wm: number, hm: number, dens: number): Chart => {
      const c: Chart = { wm, hm, density: dens, w: 0, h: 0, x: 0, y: 0, rot: false };
      charts.push(c);
      return c;
    };
    if (!lightmapped || local) {
      const h: V3 = [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
      const o: V3 = local ? [0, 0, 0] : [s.pos[0], s.pos[1], s.pos[2]];
      for (let axis = 0 as 0 | 1 | 2; axis < 3; axis++) for (const sign of [1, -1] as const) {
        const ua = UAX[axis], va = VAX[axis];
        const r: FaceRect = { axis, sign, plane: o[axis] + sign * h[axis], u0: o[ua] - h[ua], u1: o[ua] + h[ua], v0: o[va] - h[va], v1: o[va] + h[va], chart: null, into: [false, false, false, false] };
        if (lightmapped) {
          r.chart = addChart(2 * h[ua], 2 * h[va], 1);
          area += 4 * h[ua] * h[va];
        }
        rects.push(r);
      }
      perSolid.push({ index: i, solid: s, rects, lightmapped, local });
      continue;
    }
    const R = range(s);
    for (let axis = 0 as 0 | 1 | 2; axis < 3; axis++) for (const sign of [1, -1] as const) {
      const ua = UAX[axis], va = VAX[axis];
      const u0 = R[ua][0], v0 = R[va][0];
      const nu = R[ua][1] - u0, nv = R[va][1] - v0;
      if (nu <= 0 || nv <= 0) continue;
      const layer = sign > 0 ? R[axis][1] : R[axis][0] - 1;
      const plane = G[axis][sign > 0 ? R[axis][1] : R[axis][0]];
      const vis = new Uint8Array(nu * nv);
      if (layer >= 0 && layer < n[axis]) {
        const c: V3 = [0, 0, 0];
        c[axis] = layer;
        for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
          c[ua] = u0 + a;
          c[va] = v0 + b;
          if (state[at(c[0], c[1], c[2])] === 2) vis[b * nu + a] = 1;
        }
      }
      fillIslands(vis, nu, nv, G[ua], G[va], u0, v0);
      const hidden = vis.map((x) => 1 - x) as Uint8Array;
      const dens = axis === 1 && sign < 0 ? CEILING_DENSITY : 1;
      for (const [mask, seen] of [[vis, true], [hidden, false]] as const) {
        for (;;) {
          const q = largestRect(mask, nu, nv, G[ua], G[va], u0, v0);
          if (!q) break;
          for (let b = q.b0; b < q.b1; b++) mask.fill(0, b * nu + q.a0, b * nu + q.a1);
          const r: FaceRect = { axis, sign, plane, u0: G[ua][u0 + q.a0], u1: G[ua][u0 + q.a1], v0: G[va][v0 + q.b0], v1: G[va][v0 + q.b1], chart: null, into: [false, false, false, false] };
          const A = (r.u1 - r.u0) * (r.v1 - r.v0);
          if (seen) {
            r.chart = addChart(r.u1 - r.u0, r.v1 - r.v0, dens);
            const solidAt = (a: number, b: number): boolean => {
              const c: V3 = [0, 0, 0];
              c[axis] = layer;
              c[ua] = u0 + a;
              c[va] = v0 + b;
              return layer >= 0 && layer < n[axis] && c[ua] >= 0 && c[ua] < n[ua] && c[va] >= 0 && c[va] < n[va] && state[at(c[0], c[1], c[2])] === 1;
            };
            const span = (from: number, to: number, f: (k: number) => boolean): boolean => {
              for (let k = from; k < to; k++) if (!f(k)) return false;
              return true;
            };
            r.into = [span(q.b0, q.b1, (b) => solidAt(q.a0 - 1, b)), span(q.b0, q.b1, (b) => solidAt(q.a1, b)), span(q.a0, q.a1, (a) => solidAt(a, q.b0 - 1)), span(q.a0, q.a1, (a) => solidAt(a, q.b1))];
            area += A;
          } else hiddenArea += A;
          rects.push(r);
        }
      }
    }
    perSolid.push({ index: i, solid: s, rects, lightmapped, local });
  }

  // one shared texel (3×3 chart) for everything nobody can see
  const dark: Chart = { wm: 0, hm: 0, density: 1, w: 0, h: 0, x: 0, y: 0, rot: false };
  charts.push(dark);
  const { width, height, tpm } = packAll(charts, density, maxSize);

  // ── geometry ──
  const out: LayoutSolid[] = [];
  for (const ps of perSolid) {
    const position: number[] = [];
    const normal: number[] = [];
    const uv1: number[] = [];
    const indices: number[] = [];
    // all rectangle corners of this solid: potential T-junctions on any of its edges
    const pts: V3[] = [];
    for (const r of ps.rects) for (const [u, v] of [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]]) pts.push(facePoint(r.axis, r.plane, u, v));
    const org: V3 = ps.local ? [0, 0, 0] : [ps.solid.pos[0], ps.solid.pos[1], ps.solid.pos[2]];
    for (const r of ps.rects) {
      const ua = UAX[r.axis], va = VAX[r.axis];
      // boundary polygon in (u, v), counter-clockwise in the (u, v) plane
      const loop: Array<[number, number]> = [];
      const corner: Array<[number, number]> = [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]];
      for (let e = 0; e < 4; e++) {
        const A = corner[e];
        const B = corner[(e + 1) % 4];
        loop.push(A);
        const alongU = e % 2 === 0;
        const mids: number[] = [];
        const lo = Math.min(alongU ? A[0] : A[1], alongU ? B[0] : B[1]);
        const hi = Math.max(alongU ? A[0] : A[1], alongU ? B[0] : B[1]);
        const fix = alongU ? A[1] : A[0];
        for (const p of pts) {
          if (Math.abs(p[r.axis] - r.plane) > MERGE || Math.abs((alongU ? p[va] : p[ua]) - fix) > MERGE) continue;
          const t = alongU ? p[ua] : p[va];
          if (t > lo + MERGE && t < hi - MERGE && !mids.some((m) => Math.abs(m - t) <= MERGE)) mids.push(t);
        }
        mids.sort((a, b) => a - b);
        if ((alongU ? A[0] : A[1]) > (alongU ? B[0] : B[1])) mids.reverse();
        for (const t of mids) loop.push(alongU ? [t, fix] : [fix, t]);
      }
      const extra = loop.length > 4;
      if (extra) loop.push([(r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2]);
      const base = position.length / 3;
      const c = r.chart ?? dark;
      const N: V3 = [0, 0, 0];
      N[r.axis] = r.sign;
      for (const [u, v] of loop) {
        const p = facePoint(r.axis, r.plane, u, v);
        position.push(p[0] - org[0], p[1] - org[1], p[2] - org[2]);
        normal.push(N[0], N[1], N[2]);
        if (r.chart) {
          let a = (u - r.u0) / (r.u1 - r.u0);
          let b = (v - r.v0) / (r.v1 - r.v0);
          if (c.rot) [a, b] = [b, a];
          uv1.push((c.x + 0.5 + a * (c.w - 1)) / width, (c.y + 0.5 + b * (c.h - 1)) / height);
        } else uv1.push((dark.x + 0.5) / width, (dark.y + 0.5) / height);
      }
      // (u, v, axis) is right-handed when u × v = +axis
      const right = r.axis === 2 ? 1 : -1; // x: z×y = −x · y: x×z = −y · z: x×y = +z
      const flip = right * r.sign < 0;
      const tri = (a: number, b: number, d: number): void => {
        if (flip) indices.push(base + a, base + d, base + b);
        else indices.push(base + a, base + b, base + d);
      };
      if (!extra) {
        tri(0, 1, 2);
        tri(0, 2, 3);
      } else {
        const m = loop.length - 1;
        for (let k = 0; k < m; k++) tri(m, k, (k + 1) % m);
      }
      // Where a visible part ends at another solid (a floor at a wall) two edges merely touch, and single pixels stay
      // open between them: a strip of a millimetre runs on into the neighbour. It hangs on the very same edge
      // vertices, so it cannot open a crack of its own.
      const rim = extra ? loop.length - 1 : loop.length;
      for (let k = 0; k < rim; k++) {
        const A = loop[k];
        const B = loop[(k + 1) % rim];
        const side = A[1] === B[1] ? (A[1] === r.v0 ? 2 : 3) : A[0] === r.u1 ? 1 : 0;
        if (!r.into[side]) continue;
        const du = side === 0 ? -OVERLAP : side === 1 ? OVERLAP : 0;
        const dv = side === 2 ? -OVERLAP : side === 3 ? OVERLAP : 0;
        const at = position.length / 3 - base;
        for (const [q, src] of [[A, k], [B, (k + 1) % rim]] as const) {
          const p = facePoint(r.axis, r.plane, q[0] + du, q[1] + dv);
          position.push(p[0] - org[0], p[1] - org[1], p[2] - org[2]);
          normal.push(N[0], N[1], N[2]);
          uv1.push(uv1[(base + src) * 2], uv1[(base + src) * 2 + 1]);
        }
        tri(k, at, at + 1);
        tri(k, at + 1, (k + 1) % rim);
      }
    }
    out.push({
      index: ps.index,
      position: new Float32Array(position),
      normal: new Float32Array(normal),
      uv1: new Float32Array(uv1),
      indices: new Uint32Array(indices),
      lightmapped: ps.lightmapped,
    });
  }

  const indoorAir = (x: number, y: number, z: number): boolean => {
    if (!cells) return false;
    const i = at(cellOf(0, x), cellOf(1, y), cellOf(2, z));
    return state[i] === 2 && !outside[i];
  };

  let used = 0;
  let text = `${width}x${height}`;
  for (const c of charts) {
    used += cell(c.w) * cell(c.h);
    text += `|${c.x},${c.y},${c.w},${c.h},${c.rot ? 1 : 0}`;
  }
  for (const ps of perSolid) {
    const s = ps.solid;
    text += `;${ps.index}:${s.pos.map(num).join(',')}/${s.size.map(num).join(',')}/${(s.rot ?? [0, 0, 0]).map(num).join(',')}/${ps.lightmapped ? 1 : 0}/${ps.rects.length}`;
  }
  return {
    width, height, texelsPerMetre: tpm, solids: out, min, max, portals, open, indoorAir, hash: hashText(text),
    stats: { charts: charts.length, area, hiddenArea, usage: used / (width * height), ms: (typeof performance !== 'undefined' ? performance.now() : 0) - t0 },
  };
}

const cache = new WeakMap<object, StaticLayout>();

/** Atlas and split geometry of a level's visible solids (cached per definition object). */
export function layoutStatic(def: LayoutInput): StaticLayout {
  let l = cache.get(def);
  if (!l) cache.set(def, (l = build(def, DENSITY, MAX_SIZE)));
  return l;
}
