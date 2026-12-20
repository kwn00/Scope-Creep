/**
 * SC-104 — "Bridge the Gap" (Facilities, sub-basement B2).
 *
 * Idea: a ruler enlarged by looking across a chasm becomes a bridge — but only if it points the
 * right way. The held prop turns with you; the wheel / Q / F rotate it 15° per notch.
 *
 *   Workshop (spawn)   The ruler lies on a workbench tucked between two cabinets (a shelf above it), so
 *                      you can only pick it up broadside. Face the 5 m "descoped" floor and it's
 *                      crosswise: rotate it lengthwise (6 notches), look at the far landing, let go → bridge.
 *   Landing            Twist: the exit is through a side door, across a second, wider chasm running the
 *                      other way — and the budget is "one (1) ruler per contractor". Pick your bridge up
 *                      behind you, carry it through the doorway and bridge the cable trench eastward.
 *
 * Cheese closed: gaps are 5 m and 6 m (run-up jump + coyote time tops out well short, probed); both
 * pits span wall to wall (wall-hug re-jumps fall: probed after the engine's grounded fix; the old
 * pitLiners workaround is kept, harmless); the trench is only reachable
 * through a 1.8 m doorway in line with it, so a single giant ruler can't be laid diagonally from the
 * workshop to the far side (jambs block it); the bench niche prevents an end-on (pre-aligned)
 * pickup, and the shelf over the bench stops you standing on it to pick it up end-on from above.
 * (A pick-up from the niche's corner still leaves the ruler only ~30–45° off lengthwise, which can
 * bridge without rotating — probed; accepted: it still has to point roughly the right way.)
 * Softlocks: losing the ruler in a pit respawns it on the bench; falling in respawns you in the
 * workshop (signposted on the landing and in the trench). A ruler let go crosswise at the near edge
 * lands flat on the far floor, out of reach for good — so a spare waits in the LOST & FOUND cubby
 * under the bench (same niche: broadside pick-up only). Strand ruler 1 on the landing: bridge with
 * the spare. Strand it past the trench: jump in (back to the workshop), bridge with the spare, reuse it.
 */
import type { DecorDef, DecorKind, LevelDef, MaterialName, SolidDef, SolveStep, Vec3 } from '../types';
import {
  againstWall, box, decor, exitAt, onFloor, pit, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

const HGT = 5.5;

/** Workshop + descoped floor + landing: one long concrete hall, gap 1 across its middle. */
const H: RoomSpec = {
  x0: -4, z0: -19, x1: 4, z1: 0, height: HGT,
  floor: false, wall: 'concrete', ceiling: 'concrete', wallBySide: { s: 'wallAccent' },
  doors: [{ side: 'e', at: -16, width: 1.8, height: 2.6 }],
  lights: 3.4,
};
/** Gap 1 (crossed northward). */
const HOLE1 = { x0: -4, z0: -13, x1: 4, z1: -8 };

/** Cable trench: gap 2 (crossed eastward), the NEXT SPRINT elevator on the far side. */
const T: RoomSpec = {
  x0: 4.2, z0: -19, x1: 18, z1: -13, height: HGT,
  floor: false, wall: 'concrete', ceiling: 'concrete', omit: ['w'], wallBySide: { e: 'wallAccent' },
  lights: 3.4,
};
const HOLE2 = { x0: 6.6, z0: -19, x1: 12.6, z1: -13 };

// ───────────────────────────── set dressing helpers ─────────────────────────────

const deco = (pos: Vec3, size: Vec3, m: MaterialName): SolidDef => box(pos, size, m, { collide: false });
/** Invisible collision block (furniture collides as one simple box). */
const block = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): SolidDef =>
  box([(x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], 'metal', { visible: false });

/** Every decor (visual-only furniture) of the level, collected while the solids are built. */
const DECOR: DecorDef[] = [];
type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide' | 'rotY'>;

/**
 * A decor model fitted to the box `pos`/`size` (world extents), its front turned to `rotY`
 * (0 faces +Z / south; ±90 swap the box's x and z extents into the model's frame).
 */
function fit(kind: DecorKind, pos: Vec3, size: Vec3, rotY = 0, opts: FitOpts = {}): DecorDef {
  const side = Math.abs(Math.round(rotY)) % 180 === 90;
  return decor(kind, pos, { ...opts, size: side ? [size[2], size[1], size[0]] : size, rotY, onFloor: false });
}

/** Furniture box → detailed model: the box keeps colliding (hidden), the decor draws it. */
function dressed(s: SolidDef, kind: DecorKind, rotY = 0, opts: FitOpts = {}): SolidDef {
  DECOR.push(fit(kind, s.pos, s.size, rotY, opts));
  return { ...s, visible: false };
}

/** Tall steel tool locker (static), doors facing +X (east) when `faceX` = 1. */
function steelCabinet(x0: number, z0: number, x1: number, z1: number, h: number, faceX: 1 | -1): SolidDef {
  return dressed(box([(x0 + x1) / 2, h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], 'metal'), 'locker', faceX === 1 ? 90 : -90, { variant: 0, color: '#56616b' });
}

/** Server rack with blinking LEDs, its front facing −X. */
function rack(x: number, z: number, variant = 0): SolidDef {
  return dressed(box([x, 1.05, z], [0.9, 2.1, 0.7], 'trim'), 'serverRack', -90, { variant });
}

/**
 * A run of round ductwork along X or Z, centre height `y` (diameter `d`), hung from the ceiling at
 * `HGT` (hangers ≤ 0.3 m: a pipe hung lower is raised to 0.3 m under the ceiling).
 */
function pipe(a: number, b: number, fixed: number, y: number, alongX: boolean, d = 0.16, variant = 0): void {
  const hang = Math.min(0.3, Math.max(0.02, HGT - (y + d / 2)));
  const h = d + 2 * hang;
  const cy = HGT - h / 2;
  const len = Math.abs(b - a);
  const mid = (a + b) / 2;
  DECOR.push(decor('ductPipe', alongX ? [mid, cy, fixed] : [fixed, cy, mid], { size: alongX ? [len, h, d] : [d, h, len], variant }));
}

/**
 * Invisible pit liners. `pit()` builds each chasm face from three stacked colliders (room wall above
 * the floor, a 0.2 m floor strip, the shaft wall below) whose shared horizontal edges sit at y = 0 and
 * y = −0.2. The character controller reports "grounded" on those internal edges, so a player hugging
 * a pit wall could re-jump over and over and run along the wall to the far side (probed: both gaps
 * crossed with no ruler). One flat box per face, standing 12 cm proud of the visible wall, hides
 * those edges. Side faces run up to the ceiling (no edge within reach); lip faces stop flush with the
 * floor top (the lip is the only edge left, as on any floor).
 * Now redundant: pit() builds each face as one collider and the player is only grounded on
 * walkable normals (wall-hug re-jump probed again: falls). Kept — it only narrows the gaps by 12 cm.
 */
const LINER = 0.12; // > the controller's ground-prediction distance (offset + 0.05 m), or it still "sees" the edges
const LINER_BOT = -9.5;
function pitLiners(h: { x0: number; z0: number; x1: number; z1: number }, sides: 'x' | 'z', top: number): SolidDef[] {
  const inv = { visible: false } as const;
  const out: SolidDef[] = [];
  // `sides`: which pair of faces are full-height walls ('x' ⇒ the faces at x0/x1, i.e. walls running N–S).
  const wallTop = top, lipTop = 0;
  const xTop = sides === 'x' ? wallTop : lipTop;
  const zTop = sides === 'z' ? wallTop : lipTop;
  out.push(box([h.x0 + LINER / 2, (LINER_BOT + xTop) / 2, (h.z0 + h.z1) / 2], [LINER, xTop - LINER_BOT, h.z1 - h.z0], 'concrete', inv));
  out.push(box([h.x1 - LINER / 2, (LINER_BOT + xTop) / 2, (h.z0 + h.z1) / 2], [LINER, xTop - LINER_BOT, h.z1 - h.z0], 'concrete', inv));
  const ix0 = h.x0 + LINER, ix1 = h.x1 - LINER;
  out.push(box([(ix0 + ix1) / 2, (LINER_BOT + zTop) / 2, h.z0 + LINER / 2], [ix1 - ix0, zTop - LINER_BOT, LINER], 'concrete', inv));
  out.push(box([(ix0 + ix1) / 2, (LINER_BOT + zTop) / 2, h.z1 - LINER / 2], [ix1 - ix0, zTop - LINER_BOT, LINER], 'concrete', inv));
  return out;
}

/** Painted accent band along a wall's inside face (purely decorative). */
function band(side: 'n' | 's' | 'e' | 'w', r: RoomSpec, a: number, b: number, y = 1.15, h = 0.22): SolidDef {
  const o = 0.012;
  switch (side) {
    case 'n': return deco([(a + b) / 2, y, r.z0 + o], [b - a, h, 0.02], 'wallAccent');
    case 's': return deco([(a + b) / 2, y, r.z1 - o], [b - a, h, 0.02], 'wallAccent');
    case 'w': return deco([r.x0 + o, y, (a + b) / 2], [0.02, h, b - a], 'wallAccent');
    case 'e': return deco([r.x1 - o, y, (a + b) / 2], [0.02, h, b - a], 'wallAccent');
  }
}

// ───────────────────────────── props ─────────────────────────────

/** The one ruler, broadside on the workbench (long axis N–S), on a blue cutting mat so it pops. */
const BENCH_TOP = 0.95;
const MAT_T = 0.008;
const RULER_Y = BENCH_TOP + MAT_T;
const ruler = prop('ruler', 'plank', -3.5, -4.0, { y: RULER_Y, rotY: 90 });
/** Top of the bench's lower shelf (the LOST & FOUND cubby under the bench top) and of its front lip. */
const CUBBY_FLOOR = 0.265;
const CUBBY_LIP = 0.5;
/**
 * Spare ruler in the LOST & FOUND cubby, in the same niche (so it too can only be picked up broadside).
 * It exists because a ruler can be stranded out of reach on the far side of a gap — let go of it
 * crosswise at the near edge and it lands flat on the landing, 6 m away (probed: that's the most
 * natural first mistake) — and props only come back by themselves when they fall into a pit.
 */
const spare = prop('spare', 'plank', -3.55, -4.0, { y: CUBBY_FLOOR, rotY: 90 });
/** Shelf over the bench: too little headroom to stand on the bench (from up there the ruler could be
 * picked up end-on, i.e. already pointing the right way, skipping the rotation lesson — probed). */
const SHELF_Y = 1.96;

// ───────────────────────────── level ─────────────────────────────

const solids: SolidDef[] = [
  ...room(H),
  ...room(T),
  ...pit({ x0: H.x0 - 0.2, z0: H.z0 - 0.2, x1: H.x1 + 0.2, z1: H.z1 + 0.2, hole: HOLE1, floor: 'concrete', depth: 9 }),
  ...pit({ x0: T.x0, z0: T.z0 - 0.2, x1: T.x1 + 0.2, z1: T.z1 + 0.2, hole: HOLE2, floor: 'concrete', depth: 9 }),
  // Gap 1 runs wall to wall between the hall's E/W walls; gap 2 between the trench's N/S walls.
  ...pitLiners(HOLE1, 'x', HGT),
  ...pitLiners(HOLE2, 'z', HGT),

  // ── Workshop: workbench in a niche between two steel cabinets (pick-up is broadside only).
  deco([-3.55, 0.93, -4.0], [0.8, 0.04, 2.6], 'wood'),
  ...[-5.2, -2.8].flatMap((z) => [-3.85, -3.25].map((x) => deco([x, 0.455, z], [0.06, 0.91, 0.06], 'metal'))),
  deco([-3.55, CUBBY_FLOOR - 0.015, -4.0], [0.7, 0.03, 2.4], 'wood'),
  // Collision: lower shelf (cubby floor) and bench top; the cubby between them is open to the east only.
  block(-4, -5.3, -3.15, -2.7, CUBBY_FLOOR),
  block(-4, -5.3, -3.15, -2.7, RULER_Y - 0.91, 0.91),
  // Cubby lip (carries the LOST & FOUND label): hides the spare from across the room (it reads as
  // "one ruler" from spawn), but it is in plain view and in reach from in front of the bench.
  box([-3.17, (CUBBY_FLOOR + CUBBY_LIP) / 2, -4.0], [0.03, CUBBY_LIP - CUBBY_FLOOR, 2.6], 'wood'),
  // Cutting mat under the ruler: a wooden ruler on a wooden bench was nearly invisible from spawn.
  box([-3.5, BENCH_TOP + MAT_T / 2, -4.0], [0.6, MAT_T, 1.7], 'blueprint', { collide: false, uvScale: 2.5 }),
  // Shelf over the bench (colliding), overhanging the bench front so nobody can perch on its edge.
  box([-3.5, SHELF_Y + 0.02, -4.0], [1.0, 0.04, 2.6], 'wood'),
  ...[-5.15, -2.85].map((z) => deco([-3.9, SHELF_Y - 0.1, z], [0.18, 0.18, 0.03], 'metal')),
  dressed(box([-3.7, SHELF_Y + 0.17, -4.75], [0.32, 0.26, 0.36], 'cardboard'), 'boxStack', 90, { variant: 3 }),
  dressed(box([-3.75, SHELF_Y + 0.13, -3.3], [0.2, 0.18, 0.2], 'wallAccent'), 'boxStack', 84, { variant: 5 }),
  steelCabinet(-4, -6.1, -3.2, -5.3, 2.3, 1),
  steelCabinet(-4, -2.7, -3.2, -1.9, 2.3, 1),
  // Tool chest, a mop bucket and stacked spare parts by the east wall.
  dressed(box([3.5, 0.25, -1.4], [0.7, 0.5, 0.45], 'wallAccent'), 'filingCabinet', -90, { color: '#c7382b' }),
  dressed(box([3.6, 0.2, -3.2], [0.45, 0.4, 0.45], 'hazard'), 'trashBin', -90, { variant: 0, color: '#e8b03a' }),
  deco([3.55, 0.78, -3.2], [0.03, 0.95, 0.03], 'wood'),
  deco([3.55, 0.37, -3.2], [0.16, 0.05, 0.12], 'cardboard'),
  ...[-6.6, -5.0].map((z, i) => dressed(box([3.6, 0.6, z], [0.8, 1.2, 1.4], 'cardboard'), 'boxStack', -90, { variant: 6 + i })),
  dressed(box([3.55, 1.45, -5.8], [0.7, 0.5, 0.9], 'cardboard'), 'boxStack', -94, { variant: 2 }),
  // Safety rail stubs at the near edge corners (keep the middle clear for bridges).
  ...[-3.7, 3.7].map((x) => box([x, 0.55, -7.85], [0.12, 1.1, 0.12], 'hazard')),
  // Steel beam over the near edge carrying the MIND THE GAP sign.
  deco([0, HGT - 0.2, -7.9], [8, 0.4, 0.3], 'metal'),
  ...[-0.9, 0.9].map((x) => deco([x, (3.8 + HGT - 0.4) / 2, -7.9], [0.03, HGT - 0.4 - 3.8, 0.03], 'trim')),
  deco([0, 3.55, -7.88], [2.5, 0.56, 0.03], 'trim'),
  // Accent bands.
  band('w', H, -19, -6.2), band('w', H, -1.8, 0),
  band('e', H, -19, -16.95), band('e', H, -15.05, -0.0),
  band('n', H, -4, 4),

  // ── Landing (north of gap 1): lockers, a Facilities door that's (very) locked.
  ...[-3.3, -2.6, -1.9].map((x, i) => dressed(box([x, 1.0, -18.72], [0.66, 2.0, 0.55], 'metal'), 'locker', 0, { variant: 1 + i * 2, color: '#2a7c78' })),
  deco([1.8, 1.2, -18.99], [1.2, 2.4, 0.03], 'metal'),
  deco([1.8, 2.45, -18.98], [1.3, 0.1, 0.04], 'trim'),
  dressed(box([3.55, 0.45, -18.4], [0.8, 0.9, 1.1], 'cardboard'), 'boxStack', -90, { variant: 4 }),

  // ── Cable trench: cable trays across the chasm, racks on the far side.
  ...[-14.2, -17.8].map((z) => deco([9.6, 4.6, z], [6.6, 0.06, 0.5], 'metal')),
  ...[-14.2, -17.8].flatMap((z) => [7.2, 9.6, 12.0].map((x) => deco([x, 5.05, z], [0.04, 0.9, 0.04], 'metal'))),
  ...[-14.2, -17.8].map((z) => deco([9.6, 4.68, z], [6.5, 0.1, 0.4], 'trim')),
  rack(17.4, -14.0, 1), rack(17.4, -18.0, 0),
  dressed(box([13.4, 0.5, -18.6], [1.0, 1.0, 0.7], 'cardboard'), 'boxStack', 0, { variant: 8 }),
  dressed(box([13.3, 1.25, -18.6], [0.7, 0.5, 0.6], 'cardboard'), 'boxStack', 4, { variant: 9 }),
  dressed(box([5.4, 0.35, -18.6], [1.6, 0.7, 0.7], 'metal'), 'workbench', 0, { variant: 2 }),
  band('n', T, 4.2, 18), band('s', T, 4.2, 18),
];

// ───────────────────────────── decor (visual only) ─────────────────────────────
// Nothing here collides. Floor-standing pieces stand against walls, off every route the solution
// (or a carried / rotated / enlarged ruler) takes; both chasms, their lips, the bench niche and the
// line of sight across each gap stay clear.

// Ductwork under the ceiling. The hall runs are split at the MIND THE GAP beam (they pass through it).
for (const [x, d, v] of [[-3.5, 0.22, 0], [-3.1, 0.14, 0], [3.4, 0.18, 1]] as const) {
  pipe(-19, -8.05, x, 4.9, false, d, v);
  pipe(-7.75, 0, x, 4.9, false, d, v);
}
pipe(-4, 4, -10.5, 5.32, true, 0.12);
pipe(4.2, 18, -13.3, 5.0, true, 0.2);
pipe(4.2, 18, -18.7, 4.8, true, 0.16, 1);
// Services exposed in both chasms (depth cue): runs along the pit walls, below the floor.
/** A wall-hugging run (no hangers) inside a chasm, centre (x|z fixed, y), diameter d. */
const pitRun = (a: number, b: number, fixed: number, y: number, alongX: boolean, d: number, variant = 0): DecorDef =>
  decor('ductPipe', alongX ? [(a + b) / 2, y, fixed] : [fixed, y, (a + b) / 2], { size: alongX ? [Math.abs(b - a), d, d] : [d, d, Math.abs(b - a)], variant });
DECOR.push(
  pitRun(HOLE1.z0, HOLE1.z1, HOLE1.x0 + 0.16, -0.75, false, 0.26),
  pitRun(HOLE1.z0, HOLE1.z1, HOLE1.x0 + 0.13, -1.25, false, 0.18, 1),
  pitRun(HOLE1.z0, HOLE1.z1, HOLE1.x1 - 0.14, -0.95, false, 0.22),
  pitRun(HOLE2.x0, HOLE2.x1, HOLE2.z0 + 0.16, -0.8, true, 0.26),
  pitRun(HOLE2.x0, HOLE2.x1, HOLE2.z0 + 0.13, -1.3, true, 0.18, 1),
  pitRun(HOLE2.x0, HOLE2.x1, HOLE2.z1 - 0.14, -1.0, true, 0.22),
);

/** Workshop interior as a room rect (for wall-mounted decor). */
const WS = { x0: H.x0, z0: -8, x1: H.x1, z1: H.z1 };

DECOR.push(
  // ── Workshop: tools over the bench (the ruler's mat stays clear), storage behind the spawn.
  ...[-4.62, -3.38].map((z, i) => wallDecor(H, 'w', 'toolPegboard', z, 1.5, { size: [1.12, 0.74, 0.05], variant: i })),
  decor('deskLamp', [-3.6, BENCH_TOP, -5.08], { rotY: 70, variant: 2, onFloor: true }),
  decor('paperStack', [-3.55, BENCH_TOP, -2.92], { rotY: 96, onFloor: true }),
  wallDecor(H, 'e', 'toolPegboard', -1.45, 1.45, { size: [1.2, 0.9, 0.06], variant: 2 }),
  againstWall(H, 'e', 'fireExtinguisher', -2.35, { size: [0.24, 0.62, 0.24], gap: 0.04 }),
  againstWall(WS, 's', 'shelfUnit', 2.9, { size: [1.2, 1.95, 0.45], variant: 0 }),
  onFloor('trashBin', 1.85, -0.26, 0, { size: [0.36, 0.6, 0.36], variant: 1 }),
  onFloor('trolley', -3.55, -0.9, 0, { size: [0.6, 1.0, 0.9], variant: 1, color: '#3a3f46' }),
  wallDecor(H, 's', 'wallClock', 1.2, 3.05, { size: [0.44, 0.44, 0.06], variant: 1 }),

  // ── Landing: locker bay, the locked Facilities door, the way out.
  onFloor('bench', -2.6, -17.95, 0, { size: [1.9, 0.45, 0.4], variant: 0 }),
  againstWall(H, 'n', 'fireExtinguisher', 0.95, { size: [0.24, 0.62, 0.24], gap: 0.04 }),
  wallDecor(H, 'n', 'wallClock', -0.2, 3.0, { size: [0.44, 0.44, 0.06], variant: 0 }),
  wallDecor(H, 'w', 'pictureFrame', -17.7, 1.95, {
    size: [0.62, 0.84, 0.04], variant: 0, label: { en: 'Days since last gap incident: 0', ko: '마지막 간극 사고 이후: 0일' },
  }),
  wallDecor(H, 'e', 'exitSign', -16, 2.86, { variant: 1 }),

  // ── Trench, far side: a server aisle leading to the elevator.
  ...[14.45, 15.1].map((x, i) => againstWall(T, 'n', 'serverRack', x, { size: [0.62, 2.0, 0.95], variant: i, gap: 0.03 })),
  ...[14.45, 15.1].map((x, i) => againstWall(T, 's', 'serverRack', x, { size: [0.62, 2.0, 0.95], variant: i + 1, gap: 0.03 })),
);

export const level: LevelDef = {
  id: 'sc-104',
  order: 4,
  ticket: 'SC-104',
  title: { en: 'Bridge the Gap', ko: '간극 메우기' },
  objective: {
    en: 'Facilities descoped the floor. Bridge your way to the NEXT SPRINT elevator.',
    ko: '시설팀이 바닥을 범위에서 뺐습니다. 다리를 놓아 NEXT SPRINT 엘리베이터까지 가세요.',
  },
  spawn: { pos: [0.5, 0, -1.2], yaw: 20 },
  killY: -7,
  lighting: 'basement',
  parSeconds: 60,
  solids,
  props: [ruler, spare],
  elements: [
    exitAt(16.6, -16, 'w'),

    // ── Workshop signage.
    // On the lip of the cubby that holds the spare.
    { type: 'sign', pos: [-3.14, (CUBBY_FLOOR + CUBBY_LIP) / 2, -4.0], rotY: 90, size: [1.0, 0.18], style: 'label', text: { en: 'LOST & FOUND', ko: '분실물 보관함' } },
    wallSign(H, 's', -1.6, 2.0, [1.6, 1.1], {
      en: 'FROM: Facilities\nPer Q3 cost-cutting, the floor\nhas been descoped.\nPlease bridge the gap\nbetween departments.',
      ko: '발신: 시설관리팀\n3분기 비용 절감에 따라\n바닥이 범위에서 제외되었습니다.\n부서 간 간극은\n각자 메워 주세요.',
    }, 'memo'),
    wallSign(H, 'w', -4.0, 2.75, [1.7, 0.75], {
      en: 'Measure twice.\nEnlarge once.',
      ko: '두 번 재고,\n한 번 키우세요.',
    }, 'poster'),
    wallSign(H, 'e', -6.6, 2.3, [1.7, 0.9], {
      en: 'Holding something?\nWheel / Q / F turns it.\nPoint it where you\'re going.',
      ko: '뭔가 들고 있나요?\n휠 / Q / F로 돌릴 수 있어요.\n가려는 방향으로 길게.',
    }, 'memo'),
    { type: 'sign', pos: [0, 3.55, -7.84], rotY: 0, size: [2.4, 0.5], style: 'label', text: { en: 'MIND THE GAP', ko: '간극 주의' } },
    { type: 'hint', pos: [-2.6, 1, -4.0], size: [2.4, 2, 3.2],
      text: { en: 'Pick up the ruler, then turn it with the mouse wheel (or Q / F) so it points away from you.', ko: '자를 집은 다음 마우스 휠(또는 Q / F)로 돌려서 앞쪽으로 길게 향하게 하세요.' } },
    { type: 'hint', pos: [0, 1, -6.6], size: [8, 2, 2.4],
      text: { en: 'Look across at the far floor. If the ruler reaches both edges, let go — then hop on (Space).', ko: '건너편 바닥을 보세요. 자가 양쪽 끝에 걸치면 놓고, 점프(Space)해서 올라타세요.' } },

    // ── Landing signage.
    wallSign(H, 'n', -0.2, 1.9, [1.5, 0.95], {
      en: 'BUDGET UPDATE\nOne (1) ruler per contractor.\nPlease reuse.',
      ko: '예산 공지\n외주 인력 1인당 자 1개.\n재사용 바랍니다.',
    }, 'memo'),
    wallSign(H, 'e', -14.2, 2.4, [1.4, 0.45], { en: '← CABLE TRENCH', ko: '← 케이블 트렌치' }, 'arrow'),
    // Landing west wall: if the ruler was lost behind you, the way back is down (falls respawn you).
    wallSign(H, 'w', -15.8, 1.85, [1.5, 0.95], {
      en: 'Wrong side of the gap?\nThe express route\nback to the workshop\nis straight down.',
      ko: '간극 반대편에 갇혔나요?\n작업실행 급행 노선은\n바로 아래입니다.',
    }, 'memo'),
    { type: 'hint', pos: [2.6, 1, -16], size: [2.6, 2, 3.4],
      text: { en: 'Another gap. Same budget. Where did you leave that ruler?', ko: '간극이 또 있네요. 예산은 그대로고요. 자를 어디 뒀더라?' } },
    { type: 'sign', pos: [1.8, 2.75, -18.97], rotY: 0, size: [1.2, 0.3], style: 'label', text: { en: 'FACILITIES (LOCKED)', ko: '시설관리팀 (잠김)' } },
    wallSign(H, 'n', 3.0, 1.6, [0.9, 0.6], { en: 'SC-104\nBridge the Gap', ko: 'SC-104\n간극 메우기' }, 'ticket'),

    // ── Trench signage.
    // A memo, not a poster: posters render body text tiny, and this is the "you're not stuck" note.
    wallSign(T, 's', 5.4, 1.8, [1.4, 0.95], {
      en: 'LOST & FOUND\nDropped something\nin the gap? Facilities\nreturns everything to\nthe workshop. Including you.',
      ko: '분실물 안내\n틈에 뭔가 빠뜨렸나요?\n시설팀이 전부\n작업실로 돌려보냅니다.\n당신도요.',
    }, 'memo'),
    wallSign(T, 'n', 9.6, 3.2, [2.6, 0.5], { en: 'AUTHORISED BRIDGES ONLY', ko: '승인된 다리만 통행' }, 'label'),

    // ── Lights (≤ 6).
    { type: 'light', pos: [0, 4.2, -3.5], color: '#ffd9a8', intensity: 9, distance: 11 },
    { type: 'light', pos: [0, 4.4, -10.5], color: '#bfe6ff', intensity: 7, distance: 11 },
    { type: 'light', pos: [0, 4.2, -16.5], color: '#ffe8c8', intensity: 8, distance: 10 },
    { type: 'light', pos: [9.6, 4.3, -16], color: '#9fd8ff', intensity: 9, distance: 12 },
    { type: 'light', pos: [16.0, 3.8, -16], color: '#ffe0b0', intensity: 7, distance: 9 },
    // Bench lamp practical: a warm pool on the ruler's cutting mat (the first thing to pick up).
    { type: 'light', pos: [-3.3, 1.4, -4.75], color: '#ffcf96', intensity: 2.4, distance: 3.2 },

    ...DECOR,
  ],
};

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-workshop-arrival' },
  // ── Gap 1: pick the ruler up broadside, turn it lengthwise, look across, let go.
  { op: 'walkTo', to: [-2.7, -4.0], tol: 0.08 },
  { op: 'lookAt', target: [ruler.pos[0], ruler.pos[1], ruler.pos[2]] },
  { op: 'grab', expect: 'ruler' },
  { op: 'shot', name: '02-ruler-held-near' },
  { op: 'walkTo', to: [0, -4.5], tol: 0.08 },
  { op: 'look', yaw: 0, pitch: -12 },
  { op: 'wait', steps: 2 },
  { op: 'shot', name: '03-ruler-crosswise' },
  { op: 'rotate', steps: 6 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 5.0 },
  { op: 'shot', name: '04-ruler-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'shot', name: '05-bridge-1' },
  { op: 'walkTo', to: [0, -14.0], jump: true },
  { op: 'walkTo', to: [0, -16.4], tol: 0.1 },
  // ── Twist: the exit is across a second gap, east. Pick the bridge up behind you…
  { op: 'look', yaw: 180, pitch: -45 },
  { op: 'grab', expect: 'ruler' },
  { op: 'walkTo', to: [2.6, -16.0], tol: 0.1 },
  { op: 'walkTo', to: [4.4, -16.0], tol: 0.1 },
  { op: 'look', yaw: -90, pitch: -12 },
  { op: 'wait', steps: 2 },
  { op: 'shot', name: '06-ruler-carried-east' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'shot', name: '07-bridge-2' },
  { op: 'walkTo', to: [13.4, -16.0], jump: true },
  { op: 'look', yaw: 90, pitch: -8 },
  { op: 'shot', name: '08-across-looking-back' },
  { op: 'walkTo', to: [16.6, -16.0] },
];
