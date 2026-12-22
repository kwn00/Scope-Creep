/**
 * Level analysis for automatic detailing: turns the raw SolidDef boxes + elements of a LevelDef into
 * architectural facts — wall pieces and their faces, wall openings (doors, open doorways, windows,
 * glazed or not), fake windows (skyWindow panels hung on walls), ceilings, light panels, glass
 * walls — plus spatial queries (point-in-solid, box overlap, floor below) and "keep out" zones
 * around gameplay elements (plates + readouts, beams, exit, fields, signs, illusions).
 *
 * Pure data + math (no three.js scene objects), deterministic, and cheap: levels have a few hundred
 * solids, so every query is a brute-force scan over a coarse XZ bucket grid.
 */
import * as THREE from 'three';
import type { DoorDef, Face, Finish, FinishName, LevelDef, MaterialName, SolidDef, Vec3 } from '../../types';

export interface AABB { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

export interface Solid {
  i: number;
  def: SolidDef;
  mat: MaterialName;
  /** World AABB (conservative for rotated solids). */
  b: AABB;
  rotated: boolean;
  visible: boolean;
  collide: boolean;
  /** Oriented box for exact containment tests (rotated solids only). */
  obb?: { c: Vec3; ax: Vec3; ay: Vec3; az: Vec3; h: Vec3 };
}

export type Axis = 'x' | 'z';

/** A thin vertical box that reads as (part of) a wall. */
export interface WallPiece {
  s: Solid;
  axis: Axis;      // direction the wall runs
  c: number;       // centre coordinate across the wall (z for axis x, x for axis z)
  t: number;       // thickness
  s0: number;      // span along the axis
  s1: number;
  y0: number;
  y1: number;
  glass: boolean;
}

export type OpeningKind = 'door' | 'doorway' | 'window';

export interface Opening {
  kind: OpeningKind;
  axis: Axis;
  c: number;
  t: number;
  s0: number;
  s1: number;
  /** Bottom (floor or sill top) and top (lintel bottom) of the clear opening. */
  y0: number;
  y1: number;
  glazed: boolean;
  glassT: number;
  /** Opening cut in a glass wall (storefront), not in a masonry wall. */
  inGlass: boolean;
  /** Mullions already modelled by the level (metal bars in the opening plane). */
  hasMullions: boolean;
  door?: DoorDef;
  /** Interior (room) side flags for +normal and −normal faces. */
  sides: [boolean, boolean];
  wallMat: MaterialName;
}

/** skyWindow panel hung on a wall face (a fake window). */
export interface FakeWindow {
  s: Solid;
  axis: Axis;
  /** +1/−1: direction the panel faces (along the axis normal). */
  n: number;
  /** Coordinate of the wall face the panel hangs on. */
  wallFace: number;
  /** Coordinate of the panel's front face. */
  front: number;
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  /** The level already modelled a frame around it. */
  framed: boolean;
  /** Bottom of the existing frame (where a window board can sit), or y0. */
  frameBottom: number;
}

export interface Ceiling {
  s: Solid;
  /** Bottom face height. */
  y: number;
  kind: 'tile' | 'hard';
  /** Floor below the ceiling centre (for clear height), or null. */
  floorY: number | null;
}

export interface LightPanel {
  s: Solid;
  /** Gap between the panel's top and the surface above it (∞ if nothing above within 6 m). */
  gap: number;
}

export interface Zone extends AABB { why: string }

export interface Analysis {
  def: LevelDef;
  solids: Solid[];
  walls: WallPiece[];
  openings: Opening[];
  fakeWindows: FakeWindow[];
  skylights: Solid[];
  ceilings: Ceiling[];
  lights: LightPanel[];
  glassWalls: WallPiece[];
  zones: Zone[];
  /** Visual obstacles that are not solids (decor elements), as AABBs. */
  extraObstacles: AABB[];
  bounds: AABB;
  // queries
  solidAt(x: number, y: number, z: number, pred?: (s: Solid) => boolean): Solid | null;
  boxHit(b: AABB, pred?: (s: Solid) => boolean): Solid | null;
  floorBelow(x: number, z: number, yTop: number, yMin?: number): number | null;
  ceilingAbove(x: number, z: number, y: number, yMax?: number): number | null;
  inZone(b: AABB): Zone | null;
}

// ───────────────────────────── helpers ─────────────────────────────

const EPS = 0.003;

const NON_ARCH = new Set<MaterialName>(['trim', 'lightPanel', 'skyWindow', 'void', 'hazard', 'grass', 'cardboard', 'whiteboard', 'cork', 'blueprint']);
/** Materials that make a wall that can host fixtures. */
const HOST_MATS = new Set<MaterialName>(['wall', 'wallAccent', 'concrete', 'wood', 'tile']);
const CEIL_MATS = new Set<MaterialName>(['ceiling', 'concrete', 'wood', 'wall', 'wallAccent', 'metal', 'tile']);

export function overlaps(a: AABB, b: AABB, eps = EPS): boolean {
  return a.x0 < b.x1 - eps && a.x1 > b.x0 + eps && a.y0 < b.y1 - eps && a.y1 > b.y0 + eps && a.z0 < b.z1 - eps && a.z1 > b.z0 + eps;
}

export function aabb(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): AABB {
  return {
    x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1),
    x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1),
  };
}

export function grow(b: AABB, m: number, my = m): AABB {
  return { x0: b.x0 - m, y0: b.y0 - my, z0: b.z0 - m, x1: b.x1 + m, y1: b.y1 + my, z1: b.z1 + m };
}

/** AABB from wall-space coordinates (along s, height y, across c). */
export function wallBox(axis: Axis, s0: number, s1: number, y0: number, y1: number, c0: number, c1: number): AABB {
  return axis === 'x' ? aabb(s0, y0, c0, s1, y1, c1) : aabb(c0, y0, s0, c1, y1, s1);
}

/** World point from wall-space coordinates. */
export function wallPoint(axis: Axis, s: number, y: number, c: number): Vec3 {
  return axis === 'x' ? [s, y, c] : [c, y, s];
}

const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const DEG = Math.PI / 180;

function makeSolid(def: SolidDef, i: number): Solid | null {
  const [sx, sy, sz] = def.size;
  if (!(sx > 0 && sy > 0 && sz > 0)) return null;
  const r = def.rot ?? [0, 0, 0];
  const rotated = r[0] !== 0 || r[1] !== 0 || r[2] !== 0;
  const visible = def.visible !== false;
  const collide = def.collide !== false;
  if (!rotated) {
    return {
      i, def, mat: def.material, rotated, visible, collide,
      b: { x0: def.pos[0] - sx / 2, y0: def.pos[1] - sy / 2, z0: def.pos[2] - sz / 2, x1: def.pos[0] + sx / 2, y1: def.pos[1] + sy / 2, z1: def.pos[2] + sz / 2 },
    };
  }
  _e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ');
  _q.setFromEuler(_e);
  _m.compose(_p.set(def.pos[0], def.pos[1], def.pos[2]), _q, _one);
  const e = _m.elements;
  const ax: Vec3 = [e[0], e[1], e[2]];
  const ay: Vec3 = [e[4], e[5], e[6]];
  const az: Vec3 = [e[8], e[9], e[10]];
  const h: Vec3 = [sx / 2, sy / 2, sz / 2];
  const ext = (k: number) => Math.abs(ax[k]) * h[0] + Math.abs(ay[k]) * h[1] + Math.abs(az[k]) * h[2];
  const [cx, cy, cz] = def.pos;
  return {
    i, def, mat: def.material, rotated, visible, collide,
    b: { x0: cx - ext(0), y0: cy - ext(1), z0: cz - ext(2), x1: cx + ext(0), y1: cy + ext(1), z1: cz + ext(2) },
    obb: { c: [cx, cy, cz], ax, ay, az, h },
  };
}

function contains(s: Solid, x: number, y: number, z: number, eps = EPS): boolean {
  const b = s.b;
  if (x <= b.x0 + eps || x >= b.x1 - eps || y <= b.y0 + eps || y >= b.y1 - eps || z <= b.z0 + eps || z >= b.z1 - eps) return false;
  if (!s.obb) return true;
  const o = s.obb;
  const dx = x - o.c[0], dy = y - o.c[1], dz = z - o.c[2];
  return (
    Math.abs(dx * o.ax[0] + dy * o.ax[1] + dz * o.ax[2]) < o.h[0] - eps &&
    Math.abs(dx * o.ay[0] + dy * o.ay[1] + dz * o.ay[2]) < o.h[1] - eps &&
    Math.abs(dx * o.az[0] + dy * o.az[1] + dz * o.az[2]) < o.h[2] - eps
  );
}

/** Anything that blocks the view (visible and not see-through). */
export const opaque = (s: Solid): boolean => s.visible && s.mat !== 'glass';
/** Anything visible. */
export const visibleSolid = (s: Solid): boolean => s.visible;
/** Something you could stand on / that bounds space (visible, or an invisible world collider). */
const physical = (s: Solid): boolean => s.visible || (s.collide && s.def.layer !== 'propsOnly');

export function wallPieceOf(s: Solid): WallPiece | null {
  if (s.rotated || !s.visible || NON_ARCH.has(s.mat)) return null;
  const b = s.b;
  const sx = b.x1 - b.x0, sy = b.y1 - b.y0, sz = b.z1 - b.z0;
  const axis: Axis = sx >= sz ? 'x' : 'z';
  const t = Math.min(sx, sz);
  const L = Math.max(sx, sz);
  const glass = s.mat === 'glass';
  // masonry walls are ≥ 8 cm (thinner boxes are boards, frames, mullions); glass panes ≥ 1.5 cm
  if (t > 0.6 || L < 0.3 || sy < 0.05 || t < (glass ? 0.015 : 0.08)) return null;
  if (t > 0.45 * L) return null; // block, not a wall
  return {
    s, axis, t, glass,
    c: axis === 'x' ? (b.z0 + b.z1) / 2 : (b.x0 + b.x1) / 2,
    s0: axis === 'x' ? b.x0 : b.z0,
    s1: axis === 'x' ? b.x1 : b.z1,
    y0: b.y0,
    y1: b.y1,
  };
}

// ───────────────────────────── analysis ─────────────────────────────

export function analyzeLevel(def: LevelDef): Analysis {
  const solids: Solid[] = [];
  def.solids.forEach((d, i) => {
    const s = makeSolid(d, i);
    if (s) solids.push(s);
  });
  const bounds: AABB = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (const s of solids) {
    bounds.x0 = Math.min(bounds.x0, s.b.x0); bounds.y0 = Math.min(bounds.y0, s.b.y0); bounds.z0 = Math.min(bounds.z0, s.b.z0);
    bounds.x1 = Math.max(bounds.x1, s.b.x1); bounds.y1 = Math.max(bounds.y1, s.b.y1); bounds.z1 = Math.max(bounds.z1, s.b.z1);
  }

  // coarse XZ bucket grid (2 m) for queries
  const CELL = 2;
  const grid = new Map<number, Solid[]>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (const s of solids) {
    const i0 = Math.floor(s.b.x0 / CELL), i1 = Math.floor(s.b.x1 / CELL);
    const j0 = Math.floor(s.b.z0 / CELL), j1 = Math.floor(s.b.z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j);
      let arr = grid.get(k);
      if (!arr) grid.set(k, (arr = []));
      arr.push(s);
    }
  }
  let stamp = 0;
  const seen = new Int32Array(def.solids.length);
  const forCells = (x0: number, z0: number, x1: number, z1: number, fn: (s: Solid) => boolean | void): void => {
    stamp++;
    const i0 = Math.floor(x0 / CELL), i1 = Math.floor(x1 / CELL);
    const j0 = Math.floor(z0 / CELL), j1 = Math.floor(z1 / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const arr = grid.get(key(i, j));
      if (!arr) continue;
      for (const s of arr) {
        if (seen[s.i] === stamp) continue;
        seen[s.i] = stamp;
        if (fn(s) === true) return;
      }
    }
  };

  const solidAt = (x: number, y: number, z: number, pred: (s: Solid) => boolean = visibleSolid): Solid | null => {
    let hit = null as Solid | null;
    forCells(x, z, x, z, (s) => {
      if (pred(s) && contains(s, x, y, z)) { hit = s; return true; }
      return false;
    });
    return hit;
  };

  const boxHit = (b: AABB, pred: (s: Solid) => boolean = visibleSolid): Solid | null => {
    let hit = null as Solid | null;
    forCells(b.x0, b.z0, b.x1, b.z1, (s) => {
      if (pred(s) && overlaps(s.b, b)) { hit = s; return true; }
      return false;
    });
    return hit;
  };

  /** Highest top face (unrotated physical solid covering x,z) at or below yTop. */
  const floorBelow = (x: number, z: number, yTop: number, yMin = -1e9): number | null => {
    let best = null as number | null;
    forCells(x, z, x, z, (s) => {
      if (s.rotated || !physical(s)) return;
      const b = s.b;
      if (x <= b.x0 || x >= b.x1 || z <= b.z0 || z >= b.z1) return;
      if (b.y1 <= yTop + 1e-3 && b.y1 >= yMin && (best === null || b.y1 > best)) best = b.y1;
    });
    return best;
  };

  /** Lowest bottom face (any visible solid covering x,z) at or above y. */
  const ceilingAbove = (x: number, z: number, y: number, yMax = 1e9): number | null => {
    let best = null as number | null;
    forCells(x, z, x, z, (s) => {
      if (!s.visible || s.mat === 'lightPanel') return;
      const b = s.b;
      if (x <= b.x0 || x >= b.x1 || z <= b.z0 || z >= b.z1) return;
      if (b.y0 >= y - 1e-3 && b.y0 <= yMax && (best === null || b.y0 < best)) best = b.y0;
    });
    return best;
  };

  // ── walls
  const walls: WallPiece[] = [];
  for (const s of solids) {
    const w = wallPieceOf(s);
    if (w) walls.push(w);
  }
  const at = (axis: Axis, s: number, y: number, c: number, pred?: (s: Solid) => boolean) =>
    axis === 'x' ? solidAt(s, y, c, pred) : solidAt(c, y, s, pred);

  /** Room side test: free just in front of the face and some floor below it. */
  const roomSide = (axis: Axis, s: number, y: number, c: number): boolean => {
    const [x, , z] = wallPoint(axis, s, y, c);
    if (solidAt(x, y, z, opaque)) return false;
    return floorBelow(x, z, y + 0.05, y - 16) !== null;
  };

  // ── openings: a lintel piece with solid jambs on both ends and a clear gap underneath
  const openings: Opening[] = [];
  const seenOpen = new Set<string>();
  for (const P of walls) {
    const { axis, c, t } = P;
    const s0 = P.s0, s1 = P.s1;
    const width = s1 - s0;
    if (width < 0.45 || width > 14) continue;
    const yb = P.y0;
    const probeY = yb - 0.2;
    // gap under the lintel: nothing opaque (glass is fine)
    if (at(axis, (s0 + s1) / 2, probeY, c, opaque) || at(axis, s0 + 0.08, probeY, c, opaque) || at(axis, s1 - 0.08, probeY, c, opaque)) continue;
    // jambs
    const jPred = (s: Solid) => s.visible && s !== P.s;
    if (!at(axis, s0 - 0.03, probeY, c, jPred) || !at(axis, s1 + 0.03, probeY, c, jPred)) continue;
    // bottom: highest top under the middle of the gap, on the wall line
    let bottom = null as Solid | null;
    let yBot = -Infinity;
    const mid = (s0 + s1) / 2;
    const [mx, , mz] = wallPoint(axis, mid, 0, c);
    forCells(mx, mz, mx, mz, (s) => {
      if (!s.visible || s.rotated || s === P.s) return;
      const b = s.b;
      if (mx <= b.x0 || mx >= b.x1 || mz <= b.z0 || mz >= b.z1) return;
      if (b.y1 <= yb - 0.25 && b.y1 > yBot) {
        if (s.mat === 'glass' && b.y1 - b.y0 > 0.3) return; // the pane itself, not a sill
        yBot = b.y1;
        bottom = s;
      }
    });
    if (!bottom || yBot < yb - 12) continue;
    const bw = wallPieceOf(bottom);
    const sill = !!bw && bw.axis === axis && Math.abs(bw.c - c) < 0.08;
    const height = yb - yBot;
    if (height < 0.3) continue;
    // very wide "doorways" are spans under mezzanines / beams, not doors: leave them alone
    if (!sill && width > 3.6) continue;
    const k = `${axis}|${c.toFixed(2)}|${s0.toFixed(2)}|${s1.toFixed(2)}|${yb.toFixed(2)}`;
    if (seenOpen.has(k)) continue;
    seenOpen.add(k);
    // glazing inside the opening rect
    const rect = wallBox(axis, s0 + 0.02, s1 - 0.02, yBot + 0.02, yb - 0.02, c - t / 2 - 0.01, c + t / 2 + 0.01);
    let glazed = false as boolean;
    let glassT = 0;
    let hasMullions = false as boolean;
    forCells(rect.x0, rect.z0, rect.x1, rect.z1, (s) => {
      if (!s.visible || !overlaps(s.b, rect)) return;
      // only things lying IN the wall plane count (not a glass barrier or a desk butting the wall)
      const across0 = axis === 'x' ? s.b.z0 : s.b.x0, across1 = axis === 'x' ? s.b.z1 : s.b.x1;
      if (across1 - across0 > t + 0.25 || Math.abs((across0 + across1) / 2 - c) > t / 2 + 0.12) return;
      if (s.mat === 'glass') {
        glazed = true;
        glassT = across1 - across0;
      } else if (s.mat === 'metal' || s.mat === 'trim') hasMullions = true;
    });
    const sides: [boolean, boolean] = [
      roomSide(axis, mid, yBot + Math.min(1, height / 2), c + (t / 2 + 0.3)),
      roomSide(axis, mid, yBot + Math.min(1, height / 2), c - (t / 2 + 0.3)),
    ];
    openings.push({
      kind: sill ? 'window' : 'doorway',
      axis, c, t, s0, s1, y0: yBot, y1: yb,
      glazed, glassT: glazed ? glassT : 0, inGlass: P.glass, hasMullions, sides, wallMat: P.s.mat,
    });
  }

  // ── doors: attach DoorDefs to the detected openings (or synthesise the opening)
  for (const e of def.elements) {
    if (e.type !== 'door') continue;
    const yaw = (e.rotY ?? 0) * DEG;
    const axis: Axis = Math.abs(Math.cos(yaw)) > 0.7 ? 'x' : 'z';
    const c = axis === 'x' ? e.pos[2] : e.pos[0];
    const sc = axis === 'x' ? e.pos[0] : e.pos[2];
    const s0 = sc - e.width / 2, s1 = sc + e.width / 2;
    const y0 = e.pos[1], y1 = y0 + e.height;
    let best: Opening | null = null;
    for (const o of openings) {
      if (o.axis !== axis || Math.abs(o.c - c) > Math.max(0.12, o.t / 2)) continue;
      const ov = Math.min(o.s1, s1) - Math.max(o.s0, s0);
      if (ov < 0.5 * e.width || Math.abs(o.y1 - y1) > 0.6) continue;
      best = o;
      break;
    }
    if (best) {
      best.kind = 'door';
      best.door = e;
      best.s0 = s0; best.s1 = s1; best.y0 = y0; best.y1 = y1;
      continue;
    }
    // no lintel found: thickness from the wall beside the door
    const side = at(axis, s0 - 0.05, y0 + 1, c, (s) => s.visible && !s.rotated);
    const sw = side ? wallPieceOf(side) : null;
    const t = sw && sw.axis === axis ? sw.t : 0.2;
    const cc = sw && sw.axis === axis ? sw.c : c;
    const mid = (s0 + s1) / 2;
    openings.push({
      kind: 'door', axis, c: cc, t, s0, s1, y0, y1, glazed: false, glassT: 0, inGlass: !!sw?.glass, hasMullions: false,
      door: e, wallMat: side?.mat ?? 'wall',
      sides: [roomSide(axis, mid, y0 + 1, cc + t / 2 + 0.3), roomSide(axis, mid, y0 + 1, cc - t / 2 - 0.3)],
    });
  }

  // ── fake windows (skyWindow panels hung on a wall) and skylights
  const fakeWindows: FakeWindow[] = [];
  const skylights: Solid[] = [];
  for (const s of solids) {
    if (s.mat !== 'skyWindow' || !s.visible || s.rotated) continue;
    const b = s.b;
    const sx = b.x1 - b.x0, sy = b.y1 - b.y0, sz = b.z1 - b.z0;
    if (sy <= Math.min(sx, sz)) {
      if (sx > 0.8 && sz > 0.8) skylights.push(s);
      continue;
    }
    if (sy < 0.4) continue;
    const axis: Axis = sx >= sz ? 'x' : 'z';
    const t = Math.min(sx, sz);
    const c = axis === 'x' ? (b.z0 + b.z1) / 2 : (b.x0 + b.x1) / 2;
    const s0 = axis === 'x' ? b.x0 : b.z0, s1 = axis === 'x' ? b.x1 : b.z1;
    const midS = (s0 + s1) / 2, midY = (b.y0 + b.y1) / 2;
    for (const n of [1, -1]) {
      const back = at(axis, midS, midY, c - n * (t / 2 + 0.05), (o) => opaque(o) && o !== s);
      if (!back) continue;
      if (at(axis, midS, midY, c + n * (t / 2 + 0.08), opaque)) continue;
      const bw = wallPieceOf(back);
      const wallFace = bw && bw.axis === axis ? bw.c + n * (bw.t / 2) : c - n * (t / 2);
      const front = c + n * (t / 2);
      // existing frame: metal/trim bars along the left and bottom edges
      const frameAt = (bb: AABB) => boxHit(bb, (o) => o.visible && (o.mat === 'metal' || o.mat === 'trim'));
      const cn0 = Math.min(front, front + n * 0.12), cn1 = Math.max(front - n * 0.04, front + n * 0.12);
      const leftF = frameAt(wallBox(axis, s0 - 0.14, s0 + 0.02, b.y0 + 0.2, b.y1 - 0.2, Math.min(cn0, cn1), Math.max(cn0, cn1)));
      const botF = frameAt(wallBox(axis, s0 + 0.2, s1 - 0.2, b.y0 - 0.14, b.y0 + 0.02, Math.min(cn0, cn1), Math.max(cn0, cn1)));
      const framed = !!leftF && !!botF;
      fakeWindows.push({
        s, axis, n, wallFace, front, s0, s1, y0: b.y0, y1: b.y1, framed,
        frameBottom: framed && botF ? Math.min(b.y0, botF.b.y0) : b.y0,
      });
      break;
    }
  }

  // ── ceilings: slab-like solids whose underside faces open space with a floor beneath
  const ceilings: Ceiling[] = [];
  for (const s of solids) {
    if (!s.visible || s.rotated || !CEIL_MATS.has(s.mat)) continue;
    const b = s.b;
    const sx = b.x1 - b.x0, sy = b.y1 - b.y0, sz = b.z1 - b.z0;
    if (sy > 0.8 || sx < 1.2 || sz < 1.2 || sx * sz < 4) continue;
    const y = b.y0;
    let free = 0;
    let floorY: number | null = null;
    for (const [fx, fz] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const x = b.x0 + sx * fx, z = b.z0 + sz * fz;
      if (solidAt(x, y - 0.06, z, opaque)) continue;
      const f = floorBelow(x, z, y - 2.3, y - 30);
      if (f === null) continue;
      free++;
      if (floorY === null || f > floorY) floorY = f;
    }
    if (free < 2) continue;
    ceilings.push({ s, y, kind: tiled(s) ? 'tile' : 'hard', floorY });
  }

  // ── light panels
  const lights: LightPanel[] = [];
  for (const s of solids) {
    if (s.mat !== 'lightPanel' || !s.visible || s.rotated) continue;
    const b = s.b;
    // overhead fittings only: thin horizontal slabs (not lamp shades, emitter caps, wall panels…)
    if (b.y1 - b.y0 > 0.06 || b.x1 - b.x0 < 0.3 || b.z1 - b.z0 < 0.3) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const above = ceilingAbove(cx, cz, b.y1 - 0.002, b.y1 + 6);
    lights.push({ s, gap: above === null ? Infinity : Math.max(0, above - b.y1) });
  }

  // ── free-standing glass walls / railings (not lintels or sills of an opening)
  const glassWalls = walls.filter((w) => w.glass && w.s.collide !== false && w.y1 - w.y0 >= 0.6 && w.s1 - w.s0 >= 0.6);

  // ── keep-out zones around gameplay elements
  const zones: Zone[] = [];
  const extraObstacles: AABB[] = [];
  const yawBox = (pos: Vec3, sx: number, sy: number, sz: number, rotY: number, yBase: boolean): AABB => {
    const r = rotY * DEG;
    const c = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
    const ex = (c * sx + sn * sz) / 2, ez = (sn * sx + c * sz) / 2;
    const y0 = yBase ? pos[1] : pos[1] - sy / 2;
    return { x0: pos[0] - ex, y0, z0: pos[2] - ez, x1: pos[0] + ex, y1: y0 + sy, z1: pos[2] + ez };
  };
  for (const e of def.elements) {
    switch (e.type) {
      case 'plate': {
        const [sx, sz] = e.size ?? [1.4, 1.4];
        zones.push({ ...grow(yawBox(e.pos, sx, 2.6, sz, 0, true), 1.15, 0), y0: e.pos[1] - 0.3, why: 'plate' });
        break;
      }
      case 'beam': {
        const b = aabb(e.from[0], e.from[1], e.from[2], e.to[0], e.to[1], e.to[2]);
        zones.push({ ...grow(b, 0.55), why: 'beam' });
        break;
      }
      case 'exit': {
        const [sx, sy, sz] = e.size ?? [1.6, 2.6, 1.6];
        zones.push({ ...grow(yawBox(e.pos, sx, sy + 0.9, sz, e.rotY ?? 0, true), 0.7, 0), y0: e.pos[1] - 0.3, why: 'exit' });
        break;
      }
      case 'field':
        zones.push({ ...grow(yawBox(e.pos, e.size[0], e.size[1], e.size[2], 0, false), 0.45), why: 'field' });
        break;
      case 'sign': {
        const [w, h] = e.size;
        const bb = yawBox(e.pos, w + 0.2, h + 0.2, 0.5, e.rotY ?? 0, false);
        zones.push({ ...bb, why: 'sign' });
        break;
      }
      case 'illusion': {
        const v = e.viewpoint;
        zones.push({ ...aabb(v[0] - 0.8, v[1] - 2.2, v[2] - 0.8, v[0] + 0.8, v[1] + 0.6, v[2] + 0.8), why: 'illusion' });
        const p = e.reward.pos;
        zones.push({ ...aabb(p[0] - 1.6, p[1] - 1.6, p[2] - 1.6, p[0] + 1.6, p[1] + 1.6, p[2] + 1.6), why: 'illusion' });
        break;
      }
      case 'decor':
        extraObstacles.push(grow(yawBox(e.pos, e.size[0], e.size[1], e.size[2], e.rotY ?? 0, false), 0.03));
        break;
      default:
        break;
    }
  }
  // props at spawn: keep fixtures off the spots where the key props start (they are often against walls)
  for (const p of def.props) {
    const r = 0.45 * (p.scale ?? 1);
    zones.push({ ...aabb(p.pos[0] - r, p.pos[1] - r, p.pos[2] - r, p.pos[0] + r, p.pos[1] + r, p.pos[2] + r), why: 'prop' });
  }

  const inZone = (b: AABB): Zone | null => {
    for (const z of zones) if (overlaps(z, b, 0)) return z;
    return null;
  };

  return {
    def, solids, walls, openings, fakeWindows, skylights, ceilings, lights, glassWalls, zones, extraObstacles, bounds,
    solidAt, boxHit, floorBelow, ceilingAbove, inZone,
  };
}

/** Name of the finish on one face of a solid. */
export function finishOf(s: Solid, face: Face): FinishName | null {
  const f = s.def.finish;
  if (!f) return null;
  const one = typeof f === 'string' || 'name' in f ? (f as Finish) : f[face];
  return !one ? null : typeof one === 'string' ? one : one.name;
}

/** Underside of acoustic tiles on a T-grid? */
function tiled(s: Solid): boolean {
  const f = finishOf(s, 'ny');
  return f ? f === 'acousticTile' : s.mat === 'ceiling';
}

/** Surfaces nobody would cut a socket into. */
const NO_SOCKETS = new Set<FinishName>(['woodSlat', 'flutedPlaster', 'flutedWood', 'corrugated', 'leatherPanel', 'feltPanel', 'rivetSteel', 'openCell', 'perforated', 'marbleGreen', 'marbleDark']);

/** Wall pieces suitable for hosting small fixtures (outlets, switches…). */
export function isHostWall(w: WallPiece, n?: number): boolean {
  if (w.glass || !HOST_MATS.has(w.s.mat) || w.y1 - w.y0 < 2.0) return false;
  if (n === undefined) return true;
  const f = finishOf(w.s, w.axis === 'x' ? (n > 0 ? 'pz' : 'nz') : n > 0 ? 'px' : 'nx');
  return !f || !NO_SOCKETS.has(f);
}
