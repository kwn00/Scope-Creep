/**
 * SC-105 "Line of Sight" — if you can see it, you can put it there.
 *
 *   Reception (A)   An open service window looks into the sealed Intake room. Hold a form box, look
 *                   through the window at the intake scale, let go: the box lands in a room you can
 *                   never enter (and arrives big, because it was far away). The "Express lane" next
 *                   to it is glass — you can see through it, but the box just bumps the pane.
 *                   Everything that ends up in Intake stays within reach of the window (no softlock).
 *   Archive (B)     The Records Vault has no door at all. Its glass front shows the 0/80 kg scale
 *                   but blocks the view ray. Upstairs on the mezzanine: a glass floor panel (blocks
 *                   again) and a 0.55 m document chute — far too narrow for you, but you can SEE
 *                   through it, so a box held over it lands in the vault metres below, several times
 *                   larger than the chute it "went through". The vault scale opens the NEXT SPRINT
 *                   door on the mezzanine.
 *
 * The vault floor is entirely scale (any box that gets in counts) and there are six boxes plus a
 * cabinet on hand, so even wasteful deposits can't leave the vault short.
 */
import type { DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Vec3 } from '../types';
import {
  againstWall, box, boxFromTo, decor, deskSet, doorFor, dress, exitAt, lightPanels, onFloor, plate, prop, room, stairs, wall,
  wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

const A: RoomSpec = {
  x0: -5, z0: -8, x1: 5, z1: 0, height: 3.4,
  wallBySide: { n: 'wallAccent' },
  doors: [{ side: 'e', at: -4, width: 1.6, height: 2.6 }],
  windows: [
    { side: 'n', at: -2.0, width: 2.0, height: 0.95, sill: 0.55, glass: false }, // INTAKE (open, too low to climb through)
    { side: 'n', at: 2.6, width: 1.6, height: 0.95, sill: 0.55, glass: true },   // EXPRESS (glass)
    { side: 's', at: -2.6, width: 2.6, height: 1.5, sill: 0.95, glass: true },
    { side: 's', at: 2.6, width: 2.6, height: 1.5, sill: 0.95, glass: true },
    { side: 'w', at: -4, width: 3.0, height: 1.5, sill: 0.95, glass: true },
  ],
};

/**
 * Sealed intake room behind the open service window. Shallow on purpose: at 2.2 m every floor spot you
 * can see through the window is within grab reach (3.2 m) of it, even a deliberately shrunk box in a
 * back corner — at 2.6 m deep a tiny box there was out of reach, and losing both forms that way was a
 * softlock.
 */
const I: RoomSpec = {
  x0: -3.6, z0: -10.4, x1: -0.4, z1: -8.2, height: 3.0, omit: ['s'], floor: 'tile', lights: false,
};
/** "Express lane" booth behind the glass window (empty, closed since forever). */
const X: RoomSpec = {
  x0: -0.2, z0: -10.0, x1: 4.8, z1: -8.2, height: 3.0, omit: ['s', 'w'], floor: 'tile', lights: false,
};

const HB = 7.4;      // archive hall height
const MZ = 3.6;      // mezzanine floor top
const MZ_T = 0.2;    // mezzanine slab thickness
const B: RoomSpec = {
  x0: 5.2, z0: -13.0, x1: 17.0, z1: 0, height: HB, omit: ['w'],
  wallBySide: { n: 'wallAccent' },
  // NEXT SPRINT doorway on the mezzanine level (an opening with a 3.6 m sill).
  windows: [{ side: 'n', at: 13.7, width: 1.6, height: 2.6, sill: MZ, glass: false }],
  lights: 3.6,
};

/** Records vault: under the mezzanine, no door. Its floor is one big scale. */
const V = { x0: 5.2, z0: -13.0, x1: 9.2, z1: -10.4 };
/** Document chute (open slot, narrower than the player) and glass floor panel, both over the vault. */
const CHUTE = { x0: 8.35, z0: -12.6, x1: 8.9, z1: -10.8 };
const GLASSF = { x0: 5.7, z0: -12.5, x1: 7.4, z1: -10.9 };

/** Stairs to the mezzanine: 0.15 m risers (the controller's real autostep limit is ≈0.19 m). */
const STAIR_N = 24;
const STAIR_RUN = 0.26;

const E: RoomSpec = { x0: 12.4, z0: -16.2, x1: 15.0, z1: -13.2, y: MZ, height: 3.4, omit: ['s'], wallBySide: { n: 'wallAccent' } };

// ───────────────────────────── helpers ─────────────────────────────

type Rect = { x0: number; z0: number; x1: number; z1: number };

/** Horizontal slab over `r` (top at `top`) with rectangular holes cut out (grid decomposition). */
function slabWithHoles(r: Rect, holes: Rect[], top: number, thick: number, material: SolidDef['material']): SolidDef[] {
  const xs = [...new Set([r.x0, r.x1, ...holes.flatMap((h) => [h.x0, h.x1])])].sort((a, b) => a - b);
  const zs = [...new Set([r.z0, r.z1, ...holes.flatMap((h) => [h.z0, h.z1])])].sort((a, b) => a - b);
  const inHole = (cx: number, cz: number) => holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1);
  const out: SolidDef[] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    let i = 0;
    while (i < xs.length - 1) {
      const cz = (zs[j] + zs[j + 1]) / 2;
      if (inHole((xs[i] + xs[i + 1]) / 2, cz)) { i++; continue; }
      let k = i;
      while (k + 1 < xs.length - 1 && !inHole((xs[k + 1] + xs[k + 2]) / 2, cz)) k++;
      out.push(boxFromTo([xs[i], top - thick, zs[j]], [xs[k + 1], top, zs[j + 1]], material));
      i = k + 1;
    }
  }
  return out;
}

/** Thin hazard trim ring (non-colliding) around a floor hole. */
function hazardRing(h: Rect, y: number, w = 0.12): SolidDef[] {
  const t = (a: Vec3, b: Vec3) => boxFromTo(a, b, 'hazard', { collide: false });
  return [
    t([h.x0 - w, y, h.z0 - w], [h.x1 + w, y + 0.008, h.z0]),
    t([h.x0 - w, y, h.z1], [h.x1 + w, y + 0.008, h.z1 + w]),
    t([h.x0 - w, y, h.z0], [h.x0, y + 0.008, h.z1]),
    t([h.x1, y, h.z0], [h.x1 + w, y + 0.008, h.z1]),
  ];
}

/** Thin metal frame ring (non-colliding) around a floor opening. */
function frameRing(h: Rect, y: number, w = 0.06): SolidDef[] {
  const t = (a: Vec3, b: Vec3) => boxFromTo(a, b, 'metal', { collide: false });
  return [
    t([h.x0 - w, y, h.z0 - w], [h.x1 + w, y + 0.006, h.z0]),
    t([h.x0 - w, y, h.z1], [h.x1 + w, y + 0.006, h.z1 + w]),
    t([h.x0 - w, y, h.z0], [h.x0, y + 0.006, h.z1]),
    t([h.x1, y, h.z0], [h.x1 + w, y + 0.006, h.z1]),
  ];
}

/** Bench (seat + back), back on the `backSide` (n/s). */
function bench(x: number, z: number, len: number, backSide: 'n' | 's'): SolidDef[] {
  const bz = backSide === 'n' ? z - 0.24 : z + 0.24;
  return [
    box([x, 0.22, z], [len, 0.44, 0.5], 'wood'),
    box([x, 0.72, bz], [len, 0.56, 0.07], 'wood'),
  ];
}

/** Office chair: seat + back, back on the `backSide` (n/s). */
function chair(x: number, z: number, backSide: 'n' | 's'): SolidDef[] {
  const bz = backSide === 'n' ? z - 0.2 : z + 0.2;
  return [
    box([x, 0.23, z], [0.46, 0.46, 0.44], 'trim'),
    box([x, 0.72, bz], [0.46, 0.52, 0.06], 'wallAccent'),
  ];
}

/** Potted plant: pot + foliage block. */
function plant(x: number, z: number, h = 1.3, y = 0): SolidDef[] {
  return [
    box([x, y + 0.25, z], [0.5, 0.5, 0.5], 'trim'),
    box([x, y + 0.5 + (h - 0.5) / 2, z], [0.62, h - 0.5, 0.62], 'grass'),
  ];
}

/**
 * Archive shelving unit: metal end panels, a back panel and boards, with rows of archive boxes.
 * Long axis along z unless `alongX`. Solid as a whole (a back panel fills it), so nothing slips in.
 */
function shelf(x: number, z: number, len: number, h: number, alongX = false, y = 0): SolidDef[] {
  const D = 0.55;
  const at = (u: number, v: number, w: number): Vec3 => (alongX ? [x + u, y + v, z + w] : [x + w, y + v, z + u]);
  const sz = (u: number, v: number, w: number): Vec3 => (alongX ? [u, v, w] : [w, v, u]);
  const out: SolidDef[] = [
    box(at(-len / 2 + 0.03, h / 2, 0), sz(0.06, h, D), 'metal'),
    box(at(len / 2 - 0.03, h / 2, 0), sz(0.06, h, D), 'metal'),
    box(at(0, h / 2, 0), sz(len - 0.12, h, 0.08), 'trim'),           // back/spine
  ];
  const boards = 2;
  for (let i = 0; i <= boards; i++) {
    const by = Math.min(h - 0.02, 0.06 + (i * (h - 0.1)) / boards);
    out.push(box(at(0, by, 0), sz(len - 0.12, 0.04, D), 'wood'));
    if (i < boards) {
      // a row of archive boxes on each board (leave a gap so it reads as boxes, not a slab)
      const bh = Math.min(0.42, (h - 0.1) / boards - 0.12);
      out.push(box(at(-0.12, by + 0.02 + bh / 2, 0), sz(len - 0.6, bh, D - 0.08), 'cardboard'));
    }
  }
  return out;
}

// ───────────────────────────── set dressing ─────────────────────────────
// Furniture boxes keep colliding exactly as before but are hidden; detailed decor models (fitted to the
// same bounds) draw them. Everything else here is visual only (decor never collides).

type DressOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'>;
type Dressed = { solids: SolidDef[]; decor: DecorDef[] };

/** Bounds of a set of unrotated boxes. */
function bounds(parts: SolidDef[]): { pos: Vec3; size: Vec3 } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of parts) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], s.pos[i] - s.size[i] / 2);
    hi[i] = Math.max(hi[i], s.pos[i] + s.size[i] / 2);
  }
  return { pos: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** Hide a multi-box furniture cluster (it still collides) and draw ONE decor model fitted to its bounds. */
function dressAll(parts: SolidDef[], kind: DecorKind, opts: DressOpts = {}): Dressed {
  const b = bounds(parts);
  return { solids: parts.map((s) => ({ ...s, visible: false })), decor: [decor(kind, b.pos, { ...opts, size: b.size, onFloor: false })] };
}

/**
 * Hide a long box cluster (shelving run) and draw it as `n` decor units side by side along its long
 * horizontal axis (the models face ±the short axis; `rotY` picks which side is the front).
 */
function dressRow(parts: SolidDef[], kind: DecorKind, n: number, opts: DressOpts & { variants?: number[] } = {}): Dressed {
  const b = bounds(parts);
  const alongX = b.size[0] >= b.size[2];
  const len = alongX ? b.size[0] : b.size[2];
  const u = len / n;
  const out: DecorDef[] = [];
  for (let i = 0; i < n; i++) {
    const o = -len / 2 + u * (i + 0.5);
    const pos: Vec3 = alongX ? [b.pos[0] + o, b.pos[1], b.pos[2]] : [b.pos[0], b.pos[1], b.pos[2] + o];
    const size: Vec3 = alongX ? [u, b.size[1], b.size[2]] : [u, b.size[1], b.size[0]];
    const variant = opts.variants ? opts.variants[i % opts.variants.length] : opts.variant;
    out.push(decor(kind, pos, { ...opts, variant, size, rotY: opts.rotY ?? (alongX ? 0 : 90), onFloor: false }));
  }
  return { solids: parts.map((s) => ({ ...s, visible: false })), decor: out };
}

function merge(...d: Dressed[]): Dressed {
  return { solids: d.flatMap((x) => x.solids), decor: d.flatMap((x) => x.decor) };
}

function dressOne(s: SolidDef, kind: DecorKind, opts: DressOpts = {}): Dressed {
  const r = dress(s, kind, opts);
  return { solids: [r.solid], decor: [r.decor] };
}

/** Reception: waiting sofas, the forms table, cooler, plants. */
const RECEPTION = merge(
  dressAll(bench(-2.4, -3.6, 2.4, 's'), 'sofa', { rotY: 180, variant: 1, color: '#b45a44' }),
  dressAll(bench(2.4, -3.6, 2.4, 's'), 'sofa', { rotY: 180, variant: 1, color: '#b45a44' }),
  dressOne(box([-4.4, 0.35, -5.8], [0.8, 0.7, 0.8], 'wood'), 'desk', { variant: 1, rotY: 90 }), // forms table
  dressAll([box([4.55, 0.45, -1.0], [0.4, 0.9, 0.4], 'metal'), box([4.55, 1.12, -1.0], [0.3, 0.44, 0.3], 'glass')], 'waterCooler', { rotY: -90 }),
  dressAll(plant(-4.5, -0.5), 'plant', { variant: 1 }),
  dressAll(plant(4.5, -7.5, 1.5), 'tallPlant', { variant: 0 }),
);

/** Express booth (seen through the glass): an abandoned desk, its chair, a plant. */
const EXPRESS = merge(
  dressOne(box([2.6, 0.4, -9.5], [1.6, 0.8, 0.7], 'wood'), 'desk', { rotY: 180, variant: 2 }),
  { solids: [box([2.6, 0.5, -9.95], [0.5, 1.0, 0.08], 'trim', { visible: false })], decor: [onFloor('officeChair', 2.78, -9.72, 0, { size: [0.56, 1.0, 0.5], rotY: 8, variant: 1 })] },
  dressAll(plant(4.3, -9.6, 0.9), 'plant', { variant: 3 }),
);

/** Archive hall, ground floor: stacks under the mezzanine, reading area, boxes waiting to be filed. */
const STACK_VARIANTS = [[0, 2, 4, 6], [8, 10, 12, 14], [16, 18, 20, 22]];
const ARCHIVE = merge(
  ...[10.2, 12.2, 14.2].map((x, i) => dressRow(shelf(x, -10.6, 4.0, 2.4), 'shelfUnit', 4, { color: '#7f8891', variants: STACK_VARIANTS[i] })),
  dressAll([
    box([10.5, 0.72, -3.6], [2.4, 0.06, 1.1], 'wood'),
    box([9.45, 0.345, -3.6], [0.1, 0.69, 0.9], 'metal'),
    box([11.55, 0.345, -3.6], [0.1, 0.69, 0.9], 'metal'),
  ], 'meetingTable', { variant: 1 }),
  dressAll(chair(9.9, -2.75, 's'), 'officeChair', { rotY: 186, variant: 0 }),
  dressAll(chair(11.1, -2.75, 's'), 'officeChair', { rotY: 172, variant: 0 }),
  dressAll(chair(9.9, -4.45, 'n'), 'officeChair', { rotY: -5, variant: 0 }),
  dressAll(chair(11.1, -4.45, 'n'), 'officeChair', { rotY: 9, variant: 0 }),
  dressAll([box([7.0, 0.25, -6.2], [0.6, 0.5, 0.45], 'cardboard'), box([7.05, 0.7, -6.2], [0.55, 0.4, 0.42], 'cardboard')], 'boxStack', { variant: 1 }),
  dressAll([box([7.7, 0.25, -6.3], [0.6, 0.5, 0.45], 'cardboard')], 'boxStack', { variant: 4 }),
  dressAll(plant(6.0, -0.6, 1.6), 'tallPlant', { variant: 1 }),
  dressAll(plant(7.4, -0.6, 1.2), 'plant', { variant: 2 }),
);

/** Mezzanine: wall shelving and the TPS desk. */
const MEZZ = merge(
  dressRow(shelf(10.7, -12.62, 2.6, 2.2, true, MZ), 'bookshelf', 2, { variants: [1, 5] }),
  dressRow(shelf(15.9, -12.62, 2.0, 2.2, true, MZ), 'bookshelf', 2, { variants: [9, 13] }),
  // the desk box is exactly deskSet's desk: hide it and let the set draw desk, chair, screens, lamp
  { solids: [box([11.4, MZ + 0.375, -8.4], [1.6, 0.75, 0.8], 'wood', { visible: false })], decor: deskSet(11.4, -8.4, { rotY: 180, floorY: MZ, variant: 1, label: { en: 'TPS REPORT v38', ko: 'TPS 보고서 v38' } }) },
);

/**
 * Handrail + posts along the open (west) side of the stairs: non-colliding visual solids following the
 * nosing line (0.15 m rise / 0.26 m run → 30°), 0.9 m above it.
 */
const STAIR_Z0 = -7.4 + STAIR_N * STAIR_RUN;
const RISE = MZ / STAIR_N;
const RAIL_X = 15.66;
const nosingY = (z: number): number => RISE + ((STAIR_Z0 - z) / STAIR_RUN) * RISE;
const RAIL_LEN = Math.hypot((STAIR_N - 1) * STAIR_RUN, (STAIR_N - 1) * RISE);
const STAIR_RAIL: SolidDef[] = [
  box([RAIL_X, nosingY(STAIR_Z0 - ((STAIR_N - 1) * STAIR_RUN) / 2) + 0.92, STAIR_Z0 - ((STAIR_N - 1) * STAIR_RUN) / 2], [0.05, 0.05, RAIL_LEN],
    'metal', { collide: false, rot: [(Math.atan2(RISE, STAIR_RUN) * 180) / Math.PI, 0, 0] }),
  ...[0, 4, 8, 12, 16, 20, 23].map((i) => {
    const zc = STAIR_Z0 - (i + 0.5) * STAIR_RUN;
    const top = (i + 1) * RISE;
    const h = nosingY(zc) + 0.92 - top;
    return box([RAIL_X, top + h / 2, zc], [0.04, h, 0.04], 'metal', { collide: false });
  }),
];

/** Pure set dressing (no colliders anywhere). */
const SET: DecorDef[] = [
  // ── Reception
  wallDecor(A, 'n', 'wallClock', 0.2, 2.68, { size: [0.42, 0.42, 0.06] }),
  againstWall(A, 'e', 'vendingMachine', -2.15, { variant: 1 }),
  wallDecor(A, 'e', 'fireExtinguisher', -5.3, 0.72, { rotY: -90 }),
  wallDecor(A, 's', 'blinds', -2.6, 2.17, { size: [2.7, 0.56, 0.07] }),
  wallDecor(A, 's', 'blinds', 2.6, 2.17, { size: [2.7, 0.56, 0.07] }),
  wallDecor(A, 'w', 'blinds', -4, 2.17, { size: [3.1, 0.56, 0.07] }),
  wallDecor(A, 'w', 'pictureFrame', -1.2, 1.75, { size: [0.56, 0.72, 0.04], variant: 2, label: { en: 'OUR VALUES: PATIENCE', ko: '우리의 가치: 인내' } }),
  againstWall(A, 'w', 'printer', -7.25, { variant: 0 }),
  onFloor('trashBin', -3.95, -3.55, 0, { variant: 0 }),
  onFloor('trashBin', 3.95, -3.55, 0, { variant: 0 }),
  // ── Express booth: the screen faces the customers it no longer serves
  decor('monitor', [2.2, 0.8, -9.6], { rotY: 0, variant: 0, label: { en: 'BE RIGHT BACK', ko: '곧 돌아옵니다' }, onFloor: true }),
  decor('deskLamp', [3.25, 0.8, -9.72], { rotY: 200, variant: 1, onFloor: true }),
  decor('paperStack', [2.85, 0.8, -9.35], { rotY: 12, variant: 2, onFloor: true }),
  onFloor('trashBin', 1.55, -9.45, 0, { variant: 1 }),
  onFloor('boxStack', 0.6, -9.55, 0, { size: [0.7, 0.85, 0.55], variant: 7 }),
  // ── Archive hall
  decor('rug', [10.5, 0, -3.6], { size: [3.8, 0.012, 2.8], variant: 1 }),
  decor('pendantLamp', [9.95, HB - 2.7, -3.6], { size: [0.42, 5.4, 0.42], variant: 1 }),
  decor('pendantLamp', [11.05, HB - 2.7, -3.6], { size: [0.42, 5.4, 0.42], variant: 1 }),
  decor('deskLamp', [9.75, 0.75, -3.95], { rotY: 20, variant: 2, onFloor: true }),
  decor('deskLamp', [11.3, 0.75, -3.25], { rotY: 200, variant: 2, onFloor: true }),
  decor('paperStack', [10.2, 0.75, -3.4], { rotY: -8, variant: 0, onFloor: true }),
  decor('paperStack', [10.95, 0.75, -3.85], { rotY: 25, variant: 3, onFloor: true }),
  decor('laptop', [10.55, 0.75, -3.9], { rotY: 4, variant: 1, onFloor: true }),
  ...[-7.1, -6.64, -6.18, -5.72].map((z, i) => againstWall(B, 'w', 'filingCabinet', z, { variant: i % 2 })),
  onFloor('trolley', 8.45, -6.55, 0, { rotY: 0, variant: 1 }),
  // records cabinets + copier under the mezzanine (east wall)
  ...[-12.45, -11.99, -11.53, -11.07, -10.61, -10.15].map((z, i) => againstWall(B, 'e', 'filingCabinet', z, { variant: 2 + (i % 2) })),
  againstWall(B, 'e', 'printer', -9.2, { size: [0.7, 1.15, 0.62], variant: 1 }),
  // portraits up the stairs, a clock and "employee of the month" frames on the south wall
  wallDecor(B, 'e', 'pictureFrame', -2.6, 2.45, { size: [0.6, 0.8, 0.04], variant: 0 }),
  wallDecor(B, 'e', 'pictureFrame', -4.5, 3.55, { size: [0.6, 0.8, 0.04], variant: 1 }),
  wallDecor(B, 's', 'pictureFrame', 9.4, 1.75, { size: [0.5, 0.66, 0.04], variant: 3, label: { en: 'EMPLOYEE OF THE MONTH', ko: '이달의 직원' } }),
  wallDecor(B, 's', 'pictureFrame', 10.4, 1.75, { size: [0.5, 0.66, 0.04], variant: 3, label: { en: 'ALSO EMPLOYEE OF THE MONTH', ko: '역시 이달의 직원' } }),
  wallDecor(B, 's', 'pictureFrame', 11.4, 1.75, { size: [0.5, 0.66, 0.04], variant: 3, label: { en: 'STILL EMPLOYEE OF THE MONTH', ko: '여전히 이달의 직원' } }),
  wallDecor(B, 's', 'wallClock', 13.2, 2.7, { size: [0.5, 0.5, 0.06], variant: 1 }),
  // ── Mezzanine
  ...[-11.85, -11.39, -10.93, -10.47, -10.01].map((z, i) => againstWall({ ...B, y: MZ }, 'e', 'filingCabinet', z, { variant: i % 2 })),
  onFloor('tallPlant', 5.75, -7.95, MZ, { size: [0.7, 1.7, 0.7], variant: 2 }),
  onFloor('trashBin', 10.35, -8.3, MZ, { variant: 1 }),
  wallDecor(B, 'n', 'wallClock', 10.7, MZ + 2.8, { size: [0.46, 0.46, 0.06] }),
  // ── NEXT SPRINT lobby: plants either side of the lift
  onFloor('plant', 12.68, -15.85, MZ, { size: [0.45, 0.95, 0.45], variant: 4 }),
  onFloor('plant', 14.72, -15.85, MZ, { size: [0.45, 0.95, 0.45], variant: 5 }),
];

// ───────────────────────────── props ─────────────────────────────

const form = prop('form', 'crate', -4.4, -5.8, { y: 0.7, label: { en: 'FORM 27-B', ko: '서식 27-B' } });
const formCopy = prop('form2', 'crate', -4.3, -2.2, { rotY: 20, label: { en: 'FORM 27-B (COPY)', ko: '서식 27-B (사본)' } });
const tps19 = prop('tps19', 'crate', 14.2, -9.4, { y: MZ, rotY: 8, label: { en: 'TPS 2019', ko: 'TPS 보고서 2019' } });
const tps20 = prop('tps20', 'crate', 14.85, -10.2, { y: MZ, rotY: -12, label: { en: 'TPS 2020', ko: 'TPS 보고서 2020' } });
const tps21 = prop('tps21', 'crate', 14.3, -11.0, { y: MZ, rotY: 30, label: { en: 'TPS 2021', ko: 'TPS 보고서 2021' } });
const cabinet = prop('cabinet', 'cabinet', 12.55, -12.3, { y: MZ, rotY: 0 });

// ───────────────────────────── level ─────────────────────────────

const VAULT_PLATE = plate('vaultScale', 'vault', (V.x0 + V.x1) / 2, (V.z0 + V.z1) / 2, 80, {
  size: [V.x1 - V.x0 - 0.1, V.z1 - V.z0 - 0.1],
});

export const level: LevelDef = {
  id: 'sc-105',
  order: 5,
  ticket: 'SC-105',
  title: { en: 'Line of Sight', ko: '시야 확보' },
  objective: {
    en: 'Get the forms onto the scales in rooms you can’t enter. If you can see it, you can put it there.',
    ko: '들어갈 수 없는 방의 저울에 서류 상자를 올리세요. 보이기만 하면 거기 둘 수 있어요.',
  },
  spawn: { pos: [0, 0, -1.5], yaw: 0 },
  killY: -10,
  lighting: 'office',
  parSeconds: 90,
  solids: [
    // ── Reception
    ...room(A),
    // service-window sills (wood trim, cosmetic)
    box([-2.0, 0.56, -7.97], [2.2, 0.04, 0.1], 'wood', { collide: false }),
    box([2.6, 0.56, -7.97], [1.8, 0.04, 0.1], 'wood', { collide: false }),
    // outside views behind the glazed windows
    box([-2.6, 1.7, 0.32], [3.0, 1.9, 0.06], 'skyWindow', { collide: false }),
    box([2.6, 1.7, 0.32], [3.0, 1.9, 0.06], 'skyWindow', { collide: false }),
    box([-5.32, 1.7, -4], [0.06, 1.9, 3.4], 'skyWindow', { collide: false }),
    // waiting sofas, forms table (with the form box), water cooler, plants — hidden boxes, decor look
    ...RECEPTION.solids,
    box([0.3, 0.6, -7.75], [0.06, 1.2, 0.06], 'metal'),       // take-a-number dispenser
    box([0.3, 1.32, -7.75], [0.28, 0.26, 0.2], 'wallAccent'),
    box([0.2, 1.75, -7.98], [1.1, 0.5, 0.04], 'trim', { collide: false }), // NOW SERVING board backing
    // ── Intake (sealed, behind the open window) + Express booth (behind glass)
    ...room(I),
    ...room(X),
    ...EXPRESS.solids,                                         // abandoned express desk, chair, plant
    // ── Archive hall: shared A/B wall above reception and beside the vault
    boxFromTo([5.0, 0, -13.2], [5.2, HB, -8.2], 'wall'),
    boxFromTo([5.0, A.height, -8.2], [5.21, HB, 0.2], 'wall'),
    ...room(B),
    boxFromTo([16.94, 4.4, -6.5], [16.97, 6.6, -1.0], 'skyWindow', { collide: false }), // clerestory
    boxFromTo([9.0, 4.4, -0.03], [14.5, 6.6, 0.0], 'skyWindow', { collide: false }),
    // Vault walls (metal) + full-height glass front
    ...wall([V.x1 + 0.1, V.z0], [V.x1 + 0.1, V.z1 + 0.2], { height: MZ - MZ_T, material: 'metal' }),
    ...wall([V.x0, V.z1 + 0.1], [V.x1 + 0.2, V.z1 + 0.1], {
      height: MZ - MZ_T, material: 'metal',
      openings: [{ at: (V.x0 + V.x1) / 2, width: V.x1 - V.x0 - 0.2, sill: 0, height: MZ - MZ_T, glass: true }],
    }),
    boxFromTo([V.x0, 0, V.z0], [V.x1, 0.004, V.z1], 'concrete', { collide: false }), // vault floor finish
    // Mezzanine: wood slab with the chute slot and a glass panel, parapet, stairs
    ...slabWithHoles({ x0: 5.2, z0: -13.0, x1: 17.0, z1: -7.4 }, [CHUTE, GLASSF], MZ, MZ_T, 'wood'),
    boxFromTo([GLASSF.x0, MZ - 0.06, GLASSF.z0], [GLASSF.x1, MZ, GLASSF.z1], 'glass'),
    ...frameRing(GLASSF, MZ, 0.06),
    boxFromTo([(GLASSF.x0 + GLASSF.x1) / 2 - 0.03, MZ - 0.05, GLASSF.z0], [(GLASSF.x0 + GLASSF.x1) / 2 + 0.03, MZ + 0.004, GLASSF.z1], 'metal', { collide: false }),
    boxFromTo([GLASSF.x0, MZ - 0.05, -11.73], [GLASSF.x1, MZ + 0.004, -11.67], 'metal', { collide: false }),
    box([7.87, MZ - MZ_T - 0.015, -11.7], [0.5, 0.03, 1.6], 'lightPanel', { collide: false }), // vault ceiling light
    ...hazardRing(CHUTE, MZ),
    boxFromTo([CHUTE.x0 - 0.02, MZ - MZ_T, CHUTE.z0], [CHUTE.x0, MZ - 0.02, CHUTE.z1], 'metal', { collide: false }),
    boxFromTo([CHUTE.x1, MZ - MZ_T, CHUTE.z0], [CHUTE.x1 + 0.02, MZ - 0.02, CHUTE.z1], 'metal', { collide: false }),
    boxFromTo([5.2, MZ, -7.55], [15.6, MZ + 1.05, -7.4], 'wallAccent'),       // parapet
    boxFromTo([5.2, MZ + 1.05, -7.59], [15.6, MZ + 1.1, -7.36], 'wood'),     // parapet cap
    ...stairs({ x: 16.3, z: -7.4 + STAIR_N * STAIR_RUN, dir: 'n', width: 1.4, rise: MZ, steps: STAIR_N, run: STAIR_RUN }),
    ...STAIR_RAIL,
    ...lightPanels(9.6, -13.0, 17.0, -7.4, MZ - MZ_T, 3.4),                   // under the mezzanine
    // Ground-floor stacks under the mezzanine, reading area, archive boxes waiting to be filed, plants
    ...ARCHIVE.solids,
    box([14.2, 1.3, -8.45], [0.5, 2.6, 0.06], 'metal', { rot: [-12, 0, 0] }),  // rolling library ladder
    // Mezzanine dressing: shelves along the north wall, a desk
    ...MEZZ.solids,
    // ── NEXT SPRINT room on the mezzanine level
    ...room(E),
  ],
  props: [form, formCopy, tps19, tps20, tps21, cabinet],
  elements: [
    // Reception → Intake
    plate('intakeScale', 'intake', -2.0, -9.66, 150, { size: [3.1, 1.42] }),
    doorFor(A, A.doors![0], { id: 'dArchive', requires: ['intake'], latch: true }),
    // Archive → vault scale → NEXT SPRINT
    VAULT_PLATE,
    { type: 'door', id: 'dSprint', pos: [13.7, MZ, -13.1], width: 1.6, height: 2.6, rotY: 0, requires: ['vault'], latch: true },
    exitAt(13.7, -15.3, 's', MZ),

    // Signs — reception
    { type: 'sign', pos: [-2.0, 2.35, -7.97], rotY: 0, size: [1.9, 0.62], style: 'label', text: { en: 'INTAKE', ko: '서류 접수' } },
    { type: 'sign', pos: [2.6, 2.35, -7.97], rotY: 0, size: [1.7, 0.62], style: 'label', text: { en: 'EXPRESS LANE', ko: '빠른 창구' } },
    { type: 'sign', pos: [2.96, 0.92, -8.04], rotY: 0, size: [0.9, 0.42], style: 'memo', text: { en: '[coral]CLOSED\nsince 2019', ko: '[coral]마감\n2019년부터' } },
    { type: 'sign', pos: [0.2, 1.75, -7.95], rotY: 0, size: [1.0, 0.42], style: 'neon', text: { en: '[red]NOW SERVING 000', ko: '[red]호출 번호 000' } },
    wallSign(A, 'n', -4.2, 1.7, [1.2, 1.25], {
      en: 'INTAKE POLICY\nSubmit forms through the window.\nDo not climb through the window.\nWe have tried.',
      ko: '접수 안내\n서류는 창구로 제출하세요.\n창구로 기어 들어오지 마세요.\n저희가 해 봤어요.',
    }),
    wallSign(A, 'n', 4.2, 1.75, [1.1, 1.0], {
      en: 'Glass is see-through,\nnot reach-through.\n— Facilities',
      ko: '유리는 보이기만 해요.\n통과는 안 돼요.\n— 시설팀',
    }, 'memo'),
    wallSign(A, 's', 0, 2.2, [2.2, 1.0], {
      en: 'IF YOU CAN SEE IT\nyou can put it there',
      ko: '보이는 곳이라면\n어디든 둘 수 있습니다',
    }, 'poster'),
    wallSign(A, 'e', -6.3, 1.6, [1.0, 0.7], { en: '→ ARCHIVE', ko: '→ 문서 보관실' }, 'arrow'),
    { type: 'sign', pos: [-2.0, 1.55, -10.38], rotY: 0, size: [1.4, 0.7], style: 'poster', text: { en: 'INTAKE\nYour form matters to us', ko: '접수처\n고객님의 서류는 소중합니다' } },
    { type: 'hint', pos: [0, 1, -2.5], size: [8, 2, 4], text: {
      en: 'Hold a box and look through the open window. Wherever you can see, you can put it.',
      ko: '상자를 들고 열린 창구 너머를 보세요. 보이는 곳이면 어디든 놓을 수 있어요.',
    } },

    // Signs — archive
    { type: 'sign', pos: [V.x0 + 2.0, 2.75, V.z1 + 0.15], rotY: 0, size: [2.6, 0.6], style: 'label', text: { en: 'RECORDS VAULT', ko: '기록 보관 금고' } },
    { type: 'sign', pos: [V.x0 + 0.9, 1.75, V.z1 + 0.15], rotY: 0, size: [1.0, 0.9], style: 'memo', text: {
      en: 'No door.\nDeposits via the\nDOCUMENT CHUTE\n(upstairs).',
      ko: '문 없음.\n보관할 서류는\n2층 서류 투입구로.',
    } },
    { type: 'sign', pos: [5.22, 5.6, -4.5], rotY: 90, size: [4.0, 1.1], style: 'neon', text: { en: '[teal]ARCHIVE', ko: '[teal]문서 보관실' } },
    wallSign(B, 's', 15.0, 2.0, [1.1, 1.0], { en: '↑ 2F\nDocument chute\nNEXT SPRINT', ko: '↑ 2층\n서류 투입구\nNEXT SPRINT' }, 'arrow'),
    // mezzanine
    { type: 'sign', pos: [(CHUTE.x0 + CHUTE.x1) / 2, MZ + 1.2, -12.98], rotY: 0, size: [1.1, 0.5], style: 'arrow', text: { en: '↓ DOCUMENT CHUTE', ko: '↓ 서류 투입구' } },
    { type: 'sign', pos: [6.55, MZ + 1.3, -12.98], rotY: 0, size: [1.0, 0.7], style: 'memo', text: {
      en: 'Glass floor.\nNot a chute.\nStop filing on it.',
      ko: '유리 바닥.\n투입구 아님.\n여기에 서류 두지 마세요.',
    } },
    wallSign(B, 'n', 7.25, MZ + 2.55, [1.7, 1.0], {
      en: 'The chute is 55 cm wide.\nYour box doesn’t have to be.\nIt only has to be SEEN.',
      ko: '투입구 폭은 55cm.\n상자까지 작을 필요는 없어요.\n보이기만 하면 됩니다.',
    }, 'memo'),
    wallSign(B, 'n', 13.7, MZ + 3.0, [1.6, 0.5], { en: 'NEXT SPRINT →', ko: 'NEXT SPRINT →' }, 'label'),

    // Set dressing (visual only)
    ...RECEPTION.decor, ...EXPRESS.decor, ...ARCHIVE.decor, ...MEZZ.decor, ...SET,

    // Lights
    { type: 'light', pos: [0, 3.0, -4.5], color: '#ffe8cc', intensity: 7, distance: 11 },
    { type: 'light', pos: [-2.0, 2.6, -9.3], color: '#f4f8ff', intensity: 6, distance: 6 },
    { type: 'light', pos: [7.2, 2.9, -11.7], color: '#fff2d8', intensity: 9, distance: 7 },
    { type: 'light', pos: [10.5, 2.5, -3.6], color: '#ffd9a8', intensity: 9, distance: 10 },   // reading-lamp practical
    { type: 'light', pos: [10.5, MZ + 2.6, -10.2], color: '#ffe7c4', intensity: 8, distance: 10 },
    { type: 'light', pos: [13.7, MZ + 2.6, -14.6], color: '#d7f3ff', intensity: 6, distance: 6 },
  ],
};

// ───────────────────────────── solution ─────────────────────────────

const vaultCentre: Vec3 = [(V.x0 + V.x1) / 2, 0.3, (V.z0 + V.z1) / 2];

export const solution: SolveStep[] = [
  { op: 'expect', signal: 'intake', value: false },
  { op: 'shot', name: '01-arrival' },
  // ── Reception: the form box through the open intake window.
  { op: 'walkTo', to: [-0.6, -4.6] },
  { op: 'walkTo', to: [-3.45, -5.8], tol: 0.1 },
  { op: 'lookAt', target: form.pos },
  { op: 'grab', expect: 'form' },
  { op: 'shot', name: '02-form-held-near' },
  // Glass first: the express window stops the view ray, the box stays on our side.
  { op: 'walkTo', to: [2.6, -7.1], tol: 0.12 },
  { op: 'lookAt', target: [2.6, 0.4, -9.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 1.0 },
  { op: 'shot', name: '03-glass-blocks' },
  // The open window: the box goes through and grows.
  { op: 'walkTo', to: [-2.0, -6.6], tol: 0.1 },
  { op: 'lookAt', target: [-2.0, 0.5, -10.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.3 },
  { op: 'shot', name: '04-form-through-window' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'intake', value: true },
  { op: 'shot', name: '05-intake-solved' },
  // ── To the archive and up the stairs.
  { op: 'walkTo', to: [3.8, -4.6] },
  { op: 'walkTo', to: [6.4, -4.0] },
  { op: 'shot', name: '06-archive-arrival' },
  { op: 'expect', signal: 'vault', value: false },
  { op: 'walkTo', to: [9.0, -1.4] },
  { op: 'walkTo', to: [16.3, -0.7] },
  { op: 'walkTo', to: [16.3, -8.2] },
  // ── Mezzanine: grab a TPS box.
  { op: 'walkTo', to: [13.0, -8.4] },
  { op: 'walkTo', to: [13.35, -9.4], tol: 0.1 },
  { op: 'lookAt', target: tps19.pos },
  { op: 'grab', expect: 'tps19' },
  // Standing on the glass floor panel: blocked again.
  { op: 'walkTo', to: [9.6, -10.35] },
  { op: 'walkTo', to: [7.2, -10.35] },
  { op: 'walkTo', to: [6.55, -11.7], tol: 0.12 },
  { op: 'lookAt', target: [6.55, 0.3, -12.3] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 1.2 },
  { op: 'shot', name: '07-glass-floor-blocks' },
  // Beside the chute (east of it): look down through the slot at the vault scale.
  { op: 'walkTo', to: [7.2, -10.35], tol: 0.15 },
  { op: 'walkTo', to: [9.3, -10.35], tol: 0.12 },
  { op: 'walkTo', to: [9.3, -11.7], tol: 0.08 },
  { op: 'lookAt', target: [7.4, 0.4, -11.7] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.5 },
  { op: 'shot', name: '08-box-down-the-chute' },
  { op: 'drop' },
  { op: 'wait', steps: 90 },
  { op: 'expect', signal: 'vault', value: true },
  { op: 'lookAt', target: vaultCentre },
  { op: 'shot', name: '09-vault-from-above' },
  // ── NEXT SPRINT
  { op: 'walkTo', to: [9.6, -10.35] },
  { op: 'walkTo', to: [13.0, -10.3] },
  { op: 'walkTo', to: [13.7, -12.2] },
  { op: 'walkTo', to: [13.7, -14.0] },
  { op: 'walkTo', to: [13.7, -15.3] },
];
