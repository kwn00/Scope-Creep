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
 *
 * Look (docs/ART_BIBLE.md): the waterworks under the tower. Two footbridges cross a canal of black water; both have lost
 * their floor. The side walls of the old concrete boxes are open where the chasms are: behind riveted glass walls lie the
 * sluice chamber (west) and the boiler hall (south-east), so the chasm reads as one canal that runs through the whole level.
 *   light    warm lamps at the bench → sodium from the water → cold tubes over the landing → fire and red beacons at the
 *            trench → white tiles and the lift. The way always leads to the brighter end.
 *   walls    the workshop is painted (pale green over the flood line), the landing is raw concrete, the lobby is tiled
 *   floor    a painted yellow lane leads from the bench to the lift; where it stops, the bridge goes. The missing pieces of
 *            it stand in a rack in the workshop.
 *   solids   colliders unchanged; what is drawn differently is hidden (`visible: false`) and rebuilt without collision
 */
import type { ArchDef, ArchShape, BakedLightDef, DecorDef, DecorKind, Finish, LevelDef, SolidDef, SolveStep, Vec3, VisualDef } from '../types';
import { arch, archRoom, ArchRoom, lettering, run, spotLights, wallTrack } from './arch';
import {
  againstWall, box, boxFromTo, decor, exitAt, onFloor, pit, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

const HGT = 5.5;

/** Workshop + descoped floor + landing: one long concrete hall, gap 1 across its middle. */
const H: RoomSpec = {
  x0: -4, z0: -19, x1: 4, z1: 0, height: HGT, floor: false, wall: 'concrete', ceiling: 'concrete', lights: false,
  doors: [{ side: 'e', at: -16, width: 1.8, height: 2.6 }],
};
/** Gap 1 (crossed northward). */
const HOLE1 = { x0: -4, z0: -13, x1: 4, z1: -8 };

/** Cable trench: gap 2 (crossed eastward), the NEXT SPRINT elevator on the far side. */
const T: RoomSpec = {
  x0: 4.2, z0: -19, x1: 18, z1: -13, height: HGT, floor: false, wall: 'concrete', ceiling: 'concrete', omit: ['w'], lights: false,
};
const HOLE2 = { x0: 6.6, z0: -19, x1: 12.6, z1: -13 };

/** Behind the glass, never entered: sluice chamber and boiler hall. The water lies above the height at which one respawns. */
const W: RoomSpec = { x0: -13, z0: -17, x1: -4.2, z1: -3.6, height: HGT };
const M: RoomSpec = { x0: 4.2, z0: -12.8, x1: 15.6, z1: -1.6, height: HGT };
const WATER = -6.6;
const DEEP = -7;
/** Lintel over the glass walls, and how far the western one runs on along the deck of the workshop. */
const LINTEL = 4.36;
const WEST_END = -6.4;
/** Height the flood reached: a joint of the formwork (panels of 2.4 x 1.2 m), below every notice. */
const FLOOD = 1.2;

// ───────────────────────────── set dressing helpers ─────────────────────────────

const NC = { collide: false } as const;
const SLAB: Finish = { name: 'polishedConcrete', tint: '#918f8f' };
/** Under the flood line the concrete is still damp: smooth and darker, in three steps down to the water. */
const wetTint = (tint: string): Finish => ({ name: 'polishedConcrete', tint });
const WET = wetTint('#bcc4c1'), SOAKED = wetTint('#8d9793'), ALGAE = wetTint('#59664e'), BLACK = wetTint('#252d22');
/** Masonry that is only drawn. */
const cast = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, finish?: SolidDef['finish']): SolidDef =>
  boxFromTo([x0, y0, z0], [x1, y1, z1], 'concrete', { ...NC, ...(finish ? { finish } : {}) });
/** Heights (from the water) at which the walls of the canal get darker: joints of the formwork. */
const STEPS = [0, 0.06, 0.6, 1.8] as const;
/** Pier that carries the edge beam of a deck, from the bottom of the canal up. */
const pier = (x0: number, z0: number, x1: number, z1: number): SolidDef[] => ([
  [DEEP, WATER + STEPS[2], ALGAE], [WATER + STEPS[2], WATER + STEPS[3], SOAKED], [WATER + STEPS[3], -0.55, WET],
] as const).map(([y0, y1, finish]) => cast(x0, y0, z0, x1, y1, z1, finish));
const deco = (pos: Vec3, size: Vec3, finish: Finish): SolidDef => box(pos, size, 'metal', { ...NC, finish });
/** Hide boxes: they keep colliding exactly as before; decor or masonry without collision draws the place. */
const hide = (s: SolidDef): SolidDef => ({ ...s, visible: false });
/** Invisible collision block (furniture collides as one simple box). */
const block = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): SolidDef =>
  box([(x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], 'metal', { visible: false });

/** Every decor (visual-only furniture) of the level, collected while the solids are built. */
const DECOR: DecorDef[] = [];
type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide' | 'rotY'>;

/** Furniture box → detailed model on its bounds (`rotY` 0 faces south; ±90 swap x and z): the box keeps colliding, hidden. */
function dressed(s: SolidDef, kind: DecorKind, rotY = 0, opts: FitOpts = {}): SolidDef {
  const side = Math.abs(Math.round(rotY / 90)) % 2 === 1;
  DECOR.push(decor(kind, s.pos, { ...opts, size: side ? [s.size[2], s.size[1], s.size[0]] : s.size, rotY, onFloor: false }));
  return hide(s);
}

/** Room without its skirting boards; walls for which `open` is true are hidden. Smooth cast concrete comes with the material. */
const shell = (r: RoomSpec, open: (s: SolidDef) => boolean): SolidDef[] =>
  room(r).filter((s) => s.material !== 'trim').map((s) => (open(s) ? hide(s) : s));

/** Colliders of a pit; what one sees of it is built by hand below. */
const pitColliders = (p: Parameters<typeof pit>[0]): SolidDef[] => pit(p).filter((s) => s.collide !== false);
/** Painted edge of a chasm. The void lies far below the water: it only marks the place for the steel nosing. */
const lip = (x0: number, z0: number, x1: number, z1: number): SolidDef => boxFromTo([x0, 0, z0], [x1, 0.008, z1], 'hazard', NC);
const depth = (h: { x0: number; z0: number; x1: number; z1: number }): SolidDef =>
  boxFromTo([h.x0, -40.2, h.z0], [h.x1, -40, h.z1], 'void', { ...NC, visible: false });
const pane = (x0: number, z0: number, x1: number, z1: number): SolidDef => boxFromTo([x0, 0.17, z0], [x1, LINTEL - 0.24, z1], 'glass', NC);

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

// ───────────────────────────── masonry ─────────────────────────────

/** The two chambers behind the glass, the canal and everything of the old rooms that had to open up. */
const MASONRY: SolidDef[] = [
  // decks and the faces of the canal under them
  cast(-4.2, -0.2, -19.2, 4.2, 0, -13, SLAB), cast(-4.2, -0.2, -8, 4.2, 0, 0.2, SLAB),
  cast(-4.2, DEEP, -13.2, 4.2, -0.2, -13), cast(-4.2, DEEP, -8, 4.2, -0.2, -7.8),
  cast(4.2, -0.2, -19.2, 6.6, 0, -12.8, SLAB), cast(12.6, -0.2, -19.2, 18.2, 0, -12.8, { py: { name: 'epoxy', tint: '#2f5047' }, nx: SLAB }),
  cast(6.6, -0.2, -19.2, 12.6, 0, -19), cast(6.4, DEEP, -19.2, 12.8, -0.2, -19),
  // edge beams under the nosings of all four decks, on piers
  cast(-4.2, -0.55, -13, 4.2, -0.2, -12.88), cast(-4.2, -0.55, -8.12, 4.2, -0.2, -8), cast(6.6, -0.55, -19, 6.72, -0.2, -12.8), cast(12.48, -0.55, -19, 12.6, -0.2, -12.8),
  ...[-4.05, -1.45, 1.45, 4.05].flatMap((x) => [...pier(x - 0.21, -13, x + 0.21, -12.88), ...pier(x - 0.21, -8.12, x + 0.21, -8)]),
  ...[-18.79, -15.9, -13.01].flatMap((z) => [...pier(6.6, z - 0.21, 6.72, z + 0.21), ...pier(12.48, z - 0.21, 12.6, z + 0.21)]),
  cast(6.4, DEEP, -19, 6.6, -0.2, -12.8), cast(12.6, DEEP, -19, 12.8, -0.2, -12.8),
  // hall, west: open from the corner of the workshop to the landing
  cast(-4.2, 0, WEST_END, -4, HGT, 0), cast(-4.2, 0, -19, -4, HGT, -13), cast(-4.2, LINTEL, -13, -4, HGT, WEST_END),
  // hall, east: open over the canal
  cast(4, 0, -15.1, 4.2, HGT, -13), cast(4, 0, -8, 4.2, HGT, 0), cast(4, LINTEL, -13, 4.2, HGT, -8),
  // trench, south: open to the boiler hall
  cast(4.2, 0, -13, 6.6, HGT, -12.8), cast(12.6, 0, -13, 18.2, HGT, -12.8), cast(6.6, LINTEL, -13, 12.6, HGT, -12.8),
  // sluice chamber: walls, foundations, a quay in the far corner
  cast(-13.2, DEEP, -17.2, -4.2, HGT, -17), cast(-13.2, DEEP, -17, -13, HGT, -3.6), cast(-13.2, DEEP, -3.6, -4, HGT, -3.4),
  cast(-4.2, DEEP, -17, -4, -0.2, -13.2), cast(-4.2, DEEP, -7.8, -4, -0.2, -3.6), cast(-13.2, HGT, -17.2, -4.2, HGT + 0.2, -3.4),
  cast(-13, DEEP, -9.6, -9.2, -2.4, -3.6, { py: { name: 'polishedConcrete', tint: '#6f7372' } }),
  // boiler hall: walls, foundations, the pier of the boiler
  cast(15.6, DEEP, -13, 15.8, HGT, -1.6), cast(4, DEEP, -1.6, 15.8, HGT, -1.4), cast(4, DEEP, -7.8, 4.2, -0.2, -1.6),
  cast(4.2, DEEP, -13, 6.4, -0.2, -12.8), cast(12.8, DEEP, -13, 15.8, -0.2, -12.8), cast(4.2, HGT, -12.8, 15.8, HGT + 0.2, -1.4),
  cast(5.9, DEEP, -10, 13.3, -2.35, -1.6, { py: { name: 'polishedConcrete', tint: '#6f7372' } }),
  // the bottom, just under the water (landmark 1045): it closes the shell, nobody sees it
  ...([[-4.2, -13, 4.2, -8], [6.6, -19, 12.6, -12.8]] as const).map(([x0, z0, x1, z1]) => cast(x0, WATER - 0.25, z0, x1, WATER - 0.05, z1, BLACK)),
  ...([[-13, -17, -4.2, -3.6], [4.2, -12.8, 15.6, -1.6]] as const).map(([x0, z0, x1, z1]) => boxFromTo([x0, WATER - 0.25, z0], [x1, WATER - 0.05, z1], 'void', NC)),
  // glass
  pane(-4.106, -12.93, -4.094, WEST_END - 0.02), pane(4.094, -12.93, 4.106, -8.07), pane(6.67, -12.906, 12.53, -12.894),
];

// ───────────────────────────── level ─────────────────────────────

const OAK: Finish = { name: 'oakPlank', tint: '#a98f70' };
const IRON: Finish = { name: 'blackSteel', tint: '#6d7674' };

const solids: SolidDef[] = [
  ...shell(H, (s) => s.pos[0] < -4 || (s.pos[0] > 4 && s.pos[2] > -15)),
  ...shell(T, (s) => s.pos[2] > -13 && s.size[1] > 1),
  ...pitColliders({ x0: H.x0 - 0.2, z0: H.z0 - 0.2, x1: H.x1 + 0.2, z1: H.z1 + 0.2, hole: HOLE1, floor: 'concrete', depth: 9 }),
  ...pitColliders({ x0: T.x0, z0: T.z0 - 0.2, x1: T.x1 + 0.2, z1: T.z1 + 0.2, hole: HOLE2, floor: 'concrete', depth: 9 }),
  // Gap 1 runs wall to wall between the hall's E/W walls; gap 2 between the trench's N/S walls.
  ...pitLiners(HOLE1, 'x', HGT),
  ...pitLiners(HOLE2, 'z', HGT),
  ...MASONRY,
  lip(-4, -13.14, 4, -13), lip(-4, -8, 4, -7.86), depth(HOLE1),
  lip(6.46, -19, 6.6, -13), lip(12.6, -19, 12.74, -13), depth(HOLE2),

  // ── Workshop: workbench in a niche between two steel cabinets (pick-up is broadside only).
  deco([-3.55, 0.925, -4.0], [0.82, 0.05, 2.6], OAK),
  ...[-5.2, -2.8].flatMap((z) => [-3.85, -3.25].map((x) => deco([x, 0.45, z], [0.08, 0.9, 0.08], IRON))),
  deco([-3.19, 0.855, -4.0], [0.03, 0.09, 2.32], IRON),
  deco([-3.55, CUBBY_FLOOR - 0.015, -4.0], [0.7, 0.03, 2.4], OAK),
  // Collision: lower shelf (cubby floor) and bench top; the cubby between them is open to the east only.
  block(-4, -5.3, -3.15, -2.7, CUBBY_FLOOR),
  block(-4, -5.3, -3.15, -2.7, RULER_Y - 0.91, 0.91),
  // Cubby lip (carries the LOST & FOUND label): hides the spare from across the room (it reads as
  // "one ruler" from spawn), but it is in plain view and in reach from in front of the bench.
  box([-3.17, (CUBBY_FLOOR + CUBBY_LIP) / 2, -4.0], [0.03, CUBBY_LIP - CUBBY_FLOOR, 2.6], 'wood', { finish: OAK }),
  // Cutting mat under the ruler: a wooden ruler on a wooden bench was nearly invisible from spawn.
  box([-3.5, BENCH_TOP + MAT_T / 2, -4.0], [0.6, MAT_T, 1.7], 'blueprint', { collide: false, uvScale: 2.5 }),
  // Shelf over the bench (colliding), overhanging the bench front so nobody can perch on its edge.
  box([-3.5, SHELF_Y + 0.02, -4.0], [1.0, 0.04, 2.6], 'wood', { finish: OAK }),
  ...[-5.15, -2.85].map((z) => deco([-3.9, SHELF_Y - 0.1, z], [0.18, 0.18, 0.03], IRON)),
  dressed(box([-3.7, SHELF_Y + 0.17, -4.75], [0.32, 0.26, 0.36], 'cardboard'), 'boxStack', 90, { variant: 3 }),
  dressed(box([-3.75, SHELF_Y + 0.13, -3.3], [0.2, 0.18, 0.2], 'wallAccent'), 'boxStack', 84, { variant: 5 }),
  dressed(box([-3.6, 1.15, -5.7], [0.8, 2.3, 0.8], 'metal'), 'locker', 90, { variant: 3, color: '#64736a' }),
  dressed(box([-3.6, 1.15, -2.3], [0.8, 2.3, 0.8], 'metal'), 'locker', 90, { variant: 0, color: '#64736a' }),
  // Lane paint and dustbin by the east wall; behind the next three boxes stands the floor that was taken out (landmark 1043).
  dressed(box([3.5, 0.25, -1.4], [0.7, 0.5, 0.45], 'wallAccent'), 'paintCans', -90, { variant: 2 }),
  dressed(box([3.6, 0.2, -3.2], [0.45, 0.4, 0.45], 'hazard'), 'trashBin', -90, { variant: 5 }),
  ...[-6.6, -5.0].map((z) => hide(box([3.6, 0.6, z], [0.8, 1.2, 1.4], 'cardboard'))),
  hide(box([3.55, 1.45, -5.8], [0.7, 0.5, 0.9], 'cardboard')),
  // Safety rail stubs at the near edge corners (keep the middle clear for bridges).
  ...[-3.7, 3.7].map((x) => box([x, 0.55, -7.85], [0.12, 1.1, 0.12], 'hazard')),
  // Hangers and board of the MIND THE GAP sign.
  ...[-0.9, 0.9].map((x) => deco([x, (3.8 + HGT - 0.4) / 2, -7.9], [0.03, HGT - 0.4 - 3.8, 0.03], IRON)),
  deco([0, 3.55, -7.88], [2.5, 0.6, 0.03], IRON),

  // ── Landing (north of gap 1): lockers, a Facilities door that's (very) locked.
  ...[-3.3, -2.6, -1.9].map((x, i) => dressed(box([x, 1.0, -18.72], [0.66, 2.0, 0.55], 'metal'), 'locker', 0, { variant: [1, 3, 0][i], color: ['#c9a24a', '#5c6f66', '#6d6a58'][i] })),
  dressed(box([3.55, 0.45, -18.4], [0.8, 0.9, 1.1], 'cardboard'), 'boxStack', -90, { variant: 16 }),

  // Brackets of the cables under the deck, and of the two beacons.
  ...[-0.92, -1.5].flatMap((y) => [7.35, 8.7, 10.3, 11.8].map((x) => deco([x, y - 0.055, -18.77], [0.05, 0.05, 0.46], IRON))),
  ...[7.0, 12.2].map((x) => deco([x, 4.025, -18.88], [0.22, 0.03, 0.24], IRON)),
  // ── Cable trench: control cabinets beside the lift, crates with a small bridge, a bench with a vice.
  dressed(box([17.4, 1.05, -14.0], [0.9, 2.1, 0.7], 'trim'), 'locker', -90, { variant: 2, color: '#5f7a70' }),
  dressed(box([17.4, 1.05, -18.0], [0.9, 2.1, 0.7], 'trim'), 'locker', -90, { variant: 2, color: '#5f7a70' }),
  dressed(box([13.4, 0.5, -18.6], [1.0, 1.0, 0.7], 'cardboard'), 'boxStack', 0, { variant: 4 }),
  dressed(box([13.3, 1.25, -18.6], [0.7, 0.5, 0.6], 'cardboard'), 'boxStack', 4, { variant: 28 }),
  dressed(box([5.4, 0.35, -18.6], [1.6, 0.7, 0.7], 'metal'), 'workbench', 0, { variant: 1, color: '#2f6257' }),
];

/** Swan-neck lamps over notices and work places: x, z of the wall, side it hangs on, height, cd, aim (m out of the wall, m down). */
const NOTICE_LAMPS: Array<[number, number, 'n' | 's' | 'e' | 'w', number, number, number, number]> = [
  [-1.6, 0, 's', 3.16, 6.3, 0.1, 1.25], [1.15, 0, 's', 4.72, 5, 0.2, 1.1],
  [4, -6.75, 'e', 3.46, 5.8, 0.1, 1.25], [4, -4.4, 'e', 3.62, 11, 0.1, 1.5], [4, -0.85, 'e', 3.62, 11, 0.1, 1.6],
  [-0.2, -19, 'n', 2.92, 6, 0.1, 1.2], [1.8, -19, 'n', 3.42, 17, 0.1, 1.3], [-4, -15.8, 'w', 2.92, 5.5, 0.1, 1.2],
  [5.4, -13, 's', 2.96, 7, 0.1, 1.2], [5.4, -19, 'n', 2.86, 15, 0.1, 1.2], [9.6, -19, 'n', 3.9, 9, 0.1, 0.9],
  [4.2, -16.0, 'w', 4.2, 9, 0.1, 1.0],
];
const LAMP: Vec3 = [0.36, 0.62, 0.56];
const facingIn = { n: [0, 1, 0], s: [0, -1, 180], w: [1, 0, 90], e: [-1, 0, -90] } as const;

// ───────────────────────────── decor (visual only) ─────────────────────────────
// Nothing here collides. Floor-standing pieces stand against walls, off every route the solution
// (or a carried / rotated / enlarged ruler) takes; both chasms, their lips, the bench niche and the
// line of sight across each gap stay clear.

/** Workshop interior as a room rect (for wall-mounted decor). */
const WS = { x0: H.x0, z0: -8, x1: H.x1, z1: H.z1 };
const FRAME_H = LINTEL - WATER;
/** The boiler looks at the first bridge: middle of its box, turned by 25° to the north-west. `inBoiler`: its own metres → world. */
const BOILER: Vec3 = [10.4926, -2.35, -5.2855], BOILER_YAW = 205;
const inBoiler = (x: number, y: number, z: number): Vec3 => [BOILER[0] - 0.9063 * x - 0.4226 * (z - 0.24), BOILER[1] + y, BOILER[2] + 0.4226 * x - 0.9063 * (z - 0.24)];

DECOR.push(
  // ── Behind the glass: the frames, the sluice gate, the boiler, plan B, two pumps on the quay.
  ...([[-8.6, -10.3, 8.8, 13.4], [0, -10.5, 8.4, 5.0], [9.9, -7.2, 11.4, 11.2], [9.6, -15.9, 6.0, 6.2]] as const)
    .map(([x, z, w, d]) => decor('landmark', [x, WATER - 0.04, z], { size: [w, 0.08, d], variant: 1045 })),
  // booms where the canal enters the chambers
  ...([[-4.2, -10.5, 4.96, 90], [4.2, -10.5, 4.96, 90], [9.6, -12.8, 5.96, 0]] as const)
    .map(([x, z, w, rotY]) => decor('landmark', [x, WATER - 0.11, z], { size: [w, 0.22, 0.22], rotY, variant: 1045 })),
  decor('landmark', [-4.1, WATER, -10.5], { size: [5.0, FRAME_H, 0.26], rotY: 90, variant: 1042 }),
  decor('landmark', [-4.1, 0, -7.2], { size: [1.6, LINTEL, 0.26], rotY: 90, variant: 1042 }),
  decor('landmark', [4.1, WATER, -10.5], { size: [5.0, FRAME_H, 0.26], rotY: -90, variant: 1042 }),
  decor('landmark', [9.6, WATER, -12.9], { size: [6.0, FRAME_H, 0.26], variant: 1042 }),
  ...[1040, 1048].map((variant) => decor('landmark', [-8.6, WATER - 0.2, -16.18], { size: [5.8, 11.4, 1.6], variant })),
  ...[1041, 1049, 1047].map((variant) => decor('landmark', BOILER, { size: [6.4, 7.8, 7.6], rotY: BOILER_YAW, variant })),
  decor('landmark', [-6.6, WATER - 0.08, -10.4], { size: [3.56, 1.04, 1.3], rotY: 62, variant: 1045 }),
  onFloor('pump', -11.2, -6.6, -2.4, { size: [1.9, 1.3, 0.95], rotY: 70, variant: 0 }),
  onFloor('boiler', -11.9, -8.4, -2.4, { size: [1.4, 3.4, 1.4], rotY: 60, variant: 1 }),
  decor('railing', [-11.1, -2.4, -9.5], { size: [3.7, 1.05, 0.08], variant: 1, color: '#d9a521' }),
  // ── Sodium lamps over the water.
  ...([[-2.55, -2.75, -12.6, 0], [2.1, -2.75, -12.6, 0], [-2.55, -2.75, -8.4, 180], [2.1, -2.75, -8.4, 180], [12.2, -2.75, -17.3, -90], [12.2, -2.75, -14.5, -90],
    [-4.6, -3.6, -7.3, -90], [-12.6, 1.5, -10.6, 90], [-10.4, 0.9, -4.0, 180], [-4.6, -2.4, -15.1, -90], [15.2, 0.6, -9.4, -90]] as const)
    .map(([x, y, z, rotY]) => decor('landmark', [x, y, z], { size: [0.56, 0.95, 0.8], rotY, variant: 1046, onFloor: false })),

  ...NOTICE_LAMPS.map(([x, z, side, y]) => {
    const [dx, dz, rotY] = facingIn[side];
    return decor('landmark', [x + dx * (LAMP[2] / 2 + 0.004), y, z + dz * (LAMP[2] / 2 + 0.004)], { size: LAMP, rotY, variant: 1046, onFloor: false });
  }),

  // ── Boiler hall: the firing floor has a railing, a drum of oil and somebody's ladder.
  decor('railing', [7.0, -2.35, -9.9], { size: [2.1, 1.05, 0.08], variant: 1, color: '#d9a521' }),
  decor('railing', [11.6, -2.35, -9.9], { size: [3.3, 1.05, 0.08], variant: 1, color: '#d9a521' }),
  onFloor('oilDrum', 12.75, -8.7, -2.35, { variant: 1 }),
  onFloor('gasCylinders', 12.95, -7.5, -2.35, { rotY: -90, variant: 2 }),
  onFloor('ladder', 6.35, -5.2, -2.35, { size: [0.8, 2.6, 1.3], rotY: 160, variant: 3 }),

  // ── Workshop: tools over the bench (the ruler's mat stays clear), storage and the goods lift behind the spawn.
  ...[-4.62, -3.38].map((z, i) => wallDecor(H, 'w', 'toolPegboard', z, 1.5, { size: [1.12, 0.74, 0.05], variant: [0, 2][i] })),
  ...[-4.62, -3.38].map((z) => wallDecor(H, 'w', 'wallSconce', z, 1.875, { size: [0.95, 0.1, 0.15], variant: 5, color: '#2f6257' })),
  ...([[-2.15, -4.0], [0.55, -6.2]] as const).map(([x, z]) => decor('landmark', [x, 3.55, z], { size: [0.7, HGT - 3.55, 0.7], variant: 1046, color: '#2f6257' })),
  decor('deskLamp', [-3.6, BENCH_TOP, -5.08], { rotY: 70, variant: 5, color: '#2f6257' }),
  decor('paperStack', [-3.55, BENCH_TOP, -2.92], { rotY: 96, variant: 5 }),
  decor('landmark', [3.6, 0, -5.8], { size: [3.0, 1.83, 0.8], rotY: -90, variant: 1043 }),
  wallDecor(H, 'e', 'toolPegboard', -1.45, 1.5, { size: [1.3, 0.98, 0.06], variant: 3 }),
  onFloor('gasCylinders', 3.72, -2.45, 0, { size: [0.5, 1.45, 0.35], rotY: -90, variant: 0, blocksPlayer: true }),
  againstWall(WS, 's', 'landmark', 3.05, { size: [1.3, 2.1, 0.45], variant: 1043, blocksPlayer: true }),
  onFloor('ladder', -2.9, -0.25, 0, { size: [0.6, 2.4, 0.5], rotY: 180, variant: 2 }),
  onFloor('handTruck', -3.55, -0.62, 0, { rotY: 62, variant: 0, blocksPlayer: true }),
  // the goods lift; low things that may stand in one's way, close to what already does
  decor('landmark', [1.15, 0, -0.066], { size: [2.84, 3.34, 0.13], rotY: 180, variant: 1044, color: '#a7b2ad' }),
  onFloor('cableSpool', 3.74, -2.84, 0, { size: [0.3, 0.28, 0.3], variant: 1 }),
  onFloor('pallet', 3.5, -0.82, 0, { size: [0.62, 0.13, 0.62], rotY: 4, variant: 1 }),
  decor('boxStack', [3.52, 0.13, -0.84], { size: [0.5, 0.16, 0.44], rotY: -8, variant: 1 }),
  wallDecor(H, 'e', 'breakerPanel', -0.6, 1.12, { size: [0.36, 0.5, 0.12], variant: 1 }),
  wallDecor(H, 's', 'wallClock', -3.1, 3.1, { size: [0.5, 0.5, 0.08], variant: 3 }),
  wallDecor(H, 's', 'fireExtinguisher', -0.5, 0.75, { variant: 0 }),

  // ── Landing: locker bay, the locked Facilities door, the way out.
  decor('landmark', [1.8, 0, -18.92], { size: [1.36, 2.52, 0.16], variant: 1044 }),
  // Knee-high, right in front of the lockers' colliders: no blocker of its own (one here shifts the ruler's fall by a step).
  onFloor('bench', -2.6, -18.2, 0, { size: [1.9, 0.45, 0.38], variant: 3 }),
  wallDecor(H, 'n', 'fireExtinguisher', 0.92, 0.75, { variant: 0 }),
  wallDecor(H, 'w', 'pictureFrame', -17.7, 1.95, {
    size: [0.62, 0.84, 0.04], variant: 6, label: { en: 'Days since last gap incident: 0', ko: '마지막 간극 사고 이후: 0일' },
  }),
  wallDecor(H, 'e', 'exitSign', -16, 2.86, { variant: 3 }),
  // (hung a little off the wall: folds that dip into it come out of the bake as black smudges)
  decor('banner', [-3.958, 3.78, -15.9], { size: [2.5, 1.0, 0.04], rotY: 90, variant: 5, onFloor: false }),

  // ── Trench: beacons over the drop, a switchboard, the only plant of the basement and its lamp.
  decor('warningBeacon', [7.0, 4.22, -18.85], { size: [0.26, 0.36, 0.26], variant: 0, onFloor: false }),
  decor('warningBeacon', [12.2, 4.22, -18.85], { size: [0.26, 0.36, 0.26], variant: 0, onFloor: false }),
  wallDecor(T, 'n', 'breakerPanel', 15.3, 1.55, { size: [1.3, 1.7, 0.2], variant: 2 }),
  decor('landmark', [15.3, 1.55, -18.925], { size: [1.3, 1.7, 0.01], variant: 1044, onFloor: false }),
  againstWall(T, 's', 'bench', 14.6, { size: [1.9, 0.45, 0.45], variant: 3, blocksPlayer: true }),
  onFloor('plant', 15.92, -13.4, 0, { size: [0.6, 1.0, 0.6], variant: 0 }),
  onFloor('trashBin', 13.4, -13.24, 0, { size: [0.34, 0.6, 0.34], variant: 3 }),
  decor('paperStack', [14.2, 0.45, -13.25], { size: [0.3, 0.05, 0.38], rotY: 14, variant: 0 }),
  wallDecor(T, 's', 'wallClock', 14.6, 2.55, { size: [0.52, 0.52, 0.08], variant: 4 }),
  wallDecor(T, 'n', 'pictureFrame', 5.4, 1.78, { size: [1.3, 0.86, 0.03], variant: 7 }),
  // the corner behind the door: what one needs when the bridge is late
  decor('landmark', [5.4, 0.2, -13.08], { size: [0.64, 0.86, 0.15], rotY: 180, variant: 1044 }),
  wallDecor(T, 'w', 'breakerPanel', -14.05, 1.5, { size: [0.5, 0.76, 0.13], variant: 1 }),
);

// ───────────────────────────── architecture ─────────────────────────────

const RH = archRoom(H), RT = archRoom(T), RW = archRoom(W), RM = archRoom(M);
/** Faces of the canal under the decks, as rooms whose one wall they are; `y` counts from the water. */
const FACE_N = new ArchRoom([-4.2, WATER, -13, 4.2, -0.2, -12]), FACE_S = new ArchRoom([-4.2, WATER, -9, 4.2, -0.2, -8]);
const FACE_T = new ArchRoom([6.6, WATER, -19, 12.6, -0.2, -18]);
const FACE_E = new ArchRoom([11.6, WATER, -19, 12.6, -0.2, -12.8]), FACE_W = new ArchRoom([6.6, WATER, -19, 7.6, -0.2, -12.8]);

const YELLOW = '#b88212', LANE = '#a87511', SHOP = '#acbcaa', LINE = '#3f9a5c', LINE_TEXT = '#58b476', WHITE = '#cfcec6', INK = '#1b1f20';
const PIPES = { water: 'paint#2f7d5a', hot: 'paint#a13726', gas: 'paint#d0a02c' } as const;
const STEEL = 'paint#2b3433' as const;

/** The lane that leads through the level, painted: rectangles x0, z0, x1, z1 on the floor. */
const lane = (R: ArchRoom, rects: Array<[number, number, number, number]>): ArchDef[] =>
  R.paint('floor', [0, 0], rects.map(([x0, z0, x1, z1]) => ({ t: 'rect', x: x0, y: -z1, w: x1 - x0, h: z1 - z0, color: LANE })), { wear: 0.08 });

/** Browsers and Node differ in the last digit of sine and cosine, and the baked light is keyed to the exact definition. */
const round = (v: number): number => Math.round(v * 1e4) / 1e4;
/** The green line that the flood left, `y` above the floor of the box. */
const floodLine = (R: ArchRoom, on: string, y: number, s?: [number, number]): ArchDef[] =>
  R.wall(on, { kind: 'field', finish: { name: 'plaster', tint: LINE }, ...(s ? { s } : {}), y: [y, y + 0.055] });
/** Rooms one walks in: the lowest lift is still damp, darkest where it meets the floor. */
const damp = (R: ArchRoom, on: 'n' | 'e' | 's' | 'w', s?: [number, number]): ArchDef[] => {
  const [a, b] = s ?? (on === 'n' || on === 's' ? [R.box[0], R.box[3]] : [R.box[2], R.box[5]]);
  return [
    ...R.wall(on, { kind: 'field', finish: WET, size: [2.4, FLOOD], gap: 0.012, thick: 0, tints: ['#a9b1ae', '#9fa7a4', '#b2bab7', '#a3aca8'], s: [a, b], y: [0, FLOOD] }), ...floodLine(R, on, FLOOD, [a, b]),
    ...R.paint(on, [(a + b) / 2, 0], [{ t: 'rect', x: (a - b) / 2, y: 0, w: b - a, h: 0.13, color: '#7c8481', mat: 'polishedConcrete' }], { wear: 0 }),
    ...R.paint(on, [(a + b) / 2, 0], [{ t: 'rect', x: (a - b) / 2, y: 0.13, w: b - a, h: 0.16, color: '#7c8481', mat: 'polishedConcrete' }], { wear: 0.6 }),
  ];
};
/** Above the flood line the workshop is painted, up to SHOP_TOP: somebody works here. Everything that hangs on the walls hangs on this field; the
 *  landing stays raw and cold, so the two sides of the gap differ at a glance. A surface of its own, not a coat of `paint`: seen along the wall a
 *  coat comes through the upper edge of the notices, which touches it. Where the water stood the colour has come off. */
const SHOP_TOP = 3.2;
/** How far up the paint has come off at x (0 … 0.17 m): patches a metre long with a ragged edge. Ends below the lowest notice. */
const peeled = (x: number): number => {
  const v = (i: number): number => { const h = Math.sin(i * 127.1) * 43758.5453; return h - Math.floor(h); };
  const n = (f: number, k: number): number => { const q = x * f + k, i = Math.floor(q), t = q - i, u = t * t * (3 - 2 * t); return v(i) * (1 - u) + v(i + 1) * u; };
  return round(Math.max(0, n(0.9, 3) * 0.5 + n(4.3, 17) * 0.3 + n(19, 5) * 0.2 - 0.34) * 0.26);
};
const shopPaint = (R: ArchRoom, on: 'e' | 's' | 'w', a: number, b: number, seed: number): ArchDef[] => {
  const y0 = round(FLOOD + 0.055), n = Math.round((b - a) / 0.045), at = (i: number): number => round(((b - a) * i) / n - (b - a) / 2), h = Array.from({ length: n + 1 }, (_, i) => peeled(at(i) + seed));
  return [
    ...R.wall(on, { kind: 'field', finish: { name: 'paintedConcrete', tint: SHOP }, s: [a, b], y: [y0, SHOP_TOP] }, { kind: 'field', finish: { name: 'plaster', tint: YELLOW }, s: [a, b], y: [SHOP_TOP, SHOP_TOP + 0.06] }),
    ...R.paint(on, [(a + b) / 2, 0], Array.from({ length: n }, (_, i): ArchShape[] => (h[i] + h[i + 1] > 0.008
      ? [{ t: 'poly', color: '#bdb9af', mat: 'polishedConcrete', pts: [[at(i), y0], [at(i + 1), y0], [at(i + 1), round(y0 + h[i + 1] + 0.001)], [at(i), round(y0 + h[i] + 0.001)]] }] : [])), { wear: 0.3 }),
  ];
};
/** Walls that stand in the canal, `y` counted from the water: black edge, algae, two steps of damp up to `top`; the edges are ragged. */
const drowned = (R: ArchRoom, on: 'n' | 'e' | 's' | 'w', a: number, b: number, top: number): ArchDef[] => {
  const L = b - a, band = (y: number, h: number, color: string): ArchShape => ({ t: 'rect', x: -L / 2, y, w: L, h, color, mat: 'polishedConcrete' });
  return [
    ...([[STEPS[0], STEPS[1], BLACK], [STEPS[1], STEPS[2], ALGAE], [STEPS[2], STEPS[3], SOAKED], [STEPS[3], top, WET]] as const)
      .flatMap(([y0, y1, finish]) => R.wall(on, { kind: 'field', finish, s: [a, b], y: [y0, y1] })),
    ...R.paint(on, [(a + b) / 2, 0], [band(STEPS[2], 0.2, '#59664e'), band(0.28, 0.09, '#cbc8ac'), band(STEPS[1], 0.05, '#252d22')], { wear: 0.6 }),
  ];
};
/** Sleeve where a pipe goes through a wall; `d`: 0 along x, 1 up, 2 along z. */
const sleeve = (at: Vec3, d: 0 | 1 | 2, r: number): ArchDef => {
  const e = (k: number): Vec3 => [at[0] + (d === 0 ? k : 0), at[1] + (d === 1 ? k : 0), at[2] + (d === 2 ? k : 0)];
  return run('pipe', [e(-0.016), e(0.016)], { r: round(r * 1.75), mat: STEEL });
};

const HALL_ARCH: ArchDef[] = arch(
  damp(RH, 'n'), damp(RH, 's'), damp(RH, 'w', [-19, -13]), damp(RH, 'w', [WEST_END, 0]), damp(RH, 'e', [-19, -13]), damp(RH, 'e', [-8, 0]),
  shopPaint(RH, 's', H.x0, H.x1, 11), shopPaint(RH, 'w', WEST_END, 0, 40), shopPaint(RH, 'e', -7.94, 0, 72),
  RH.paint('w', [-3.2, 3.5], [lettering('WORKSHOP', 0.7, '#cbd5c4', { align: 'c', style: 'stencil', weight: 0.24, width: 1.05, mat: 'paintedConcrete' })], { wear: 0.3 }),
  RH.paint('w', [-13.3, FLOOD + 0.1], [lettering('HIGH WATER', 0.17, LINE_TEXT, { weight: 0.2 }), lettering('FY 1987', 0.11, LINE_TEXT, { y: 0.27, weight: 0.19 })], { wear: 0.12 }),
  // where one is
  RH.paint('n', [-0.05, 3.1], [lettering('B2', 1.95, '#efece2', { align: 'c', style: 'stencil', weight: 0.24, width: 1.05, mat: 'paintedConcrete' })], { wear: 0.3 }),
  RH.paint('n', [-2.6, 2.16], [lettering('CREW 104', 0.2, WHITE, { align: 'c', weight: 0.18, width: 1.05 })], { wear: 0.04 }),
  RH.paint('e', [-2.55, 2.3], [
    { t: 'poly', pts: [[2.2, 0], [2.2, 0.62], [-1.95, 0.62], [-2.35, 0.31], [-1.95, 0]], color: YELLOW },
    lettering('FLOOR ENDS', 0.38, INK, { align: 'c', x: 0.1, y: 0.12, style: 'stencil', weight: 0.2 }),
  ], { wear: 0.12 }),
  // goods lift (landmark 1044) in its painted frame, a lamp on either side
  RH.paint('s', [1.15, 0], [
    { t: 'hazard', x: -1.42, y: 0, w: 0.2, h: 3.0, color: YELLOW, pitch: 0.24 }, { t: 'hazard', x: 1.22, y: 0, w: 0.2, h: 3.0, color: YELLOW, pitch: 0.24 },
    { t: 'rect', x: -1.55, y: 3.48, w: 3.1, h: 0.44, color: INK },
    lettering('GOODS IN, BADS OUT', 0.2, YELLOW, { align: 'c', y: 3.60, weight: 0.17 }),
  ], { wear: 0.04 }),
  RH.wall('s', { kind: 'wallLight', type: 'bulkhead', at: [-0.46, 2.76], h: 2.52, mat: STEEL, glow: { color: '#ffc27a', flux: 22 } }),
  RH.paint('s', [-3.05, 2.52], [lettering('EXIT STRATEGY', 0.12, INK, { align: 'c', weight: 0.19 })], { wear: 0.12 }),
  // structure
  RH.top({ kind: 'beams', type: 'concrete', mat: 'concrete#d9e2f2', along: 'x', at: [-1.5, -4.7, -10.5, -14.0, -17.2], w: 0.46, h: 0.42 }),
  RH.top({ kind: 'beams', type: 'steelI', mat: 'paint#d9a521', along: 'x', at: [-7.9], w: 0.3, h: 0.4 }),
  RH.top({ kind: 'crane', mat: 'paint#d9a521', along: 'x', at: -12.1, trolley: 2.3, hook: 1.05, drop: 0.16 }),
  RH.wall('e', { kind: 'surround', style: 'steel', mat: 'paint#d9a521', to: 'doors', w: 0.12 }),
  // services: water, heat and gas along the west side, second-hand air along the east side, power down the middle
  run('pipe', [[-3.55, 4.68, -19], [-3.55, 4.68, 0]], { r: 0.13, mat: PIPES.water, hang: HGT, valves: [12.4], band: '#e9e4d2' }),
  run('pipe', [[-3.12, 4.78, -19], [-3.12, 4.78, 0]], { r: 0.075, mat: PIPES.hot, hang: HGT, valves: [15.2], band: '#e9e4d2' }),
  run('pipe', [[-2.82, 4.82, -19], [-2.82, 4.82, 0]], { r: 0.045, mat: PIPES.gas, hang: HGT }),
  ([[-3.55, 4.68, 0.13], [-3.12, 4.78, 0.075], [-2.82, 4.82, 0.045]] as const).flatMap(([x, y, r]) => [sleeve([x, y, -18.984], 2, r), sleeve([x, y, -0.016], 2, r)]),
  run('ductRect', [[3.25, 4.86, -19], [3.25, 4.86, 0]], { size: [0.7, 0.42], hang: HGT, outlets: 4.2, mat: 'paint#87918e' }),
  run('conduit', [[3.97, 1.37, -0.6], [3.97, 4.86, -0.6], [3.62, 4.86, -0.6]], { n: 3 }),
  // cold tubes over the landing (the warm lamps over bench and edge: landmark 1046)
  RH.pendants('linear', [[-2.0, -17.7], [1.6, -17.7], [0, -14.9]], { along: 'x', size: 2.4, drop: 0.5, mat: STEEL, glow: { color: '#dcefff', flux: 5, look: 9 } }),
  // lane
  lane(RH, [
    [-0.6, -7.86, -0.5, -0.9], [0.5, -7.86, 0.6, -0.9],
    [0.5, -15.4, 0.6, -13.14], [0.6, -15.4, 4.2, -15.3], [-0.6, -16.7, -0.5, -13.14], [-0.5, -16.7, 4.2, -16.6],
  ]),
  RH.paint('floor', [0, -7.2], [lettering('BRIDGE', 0.23, LANE, { align: 'c', weight: 0.145, width: 0.7 })], { wear: 0.06 }),
  RH.paint('floor', [0, -5.5], [{ t: 'arrow', x: 0, y: 0, len: 0.8, w: 0.13, turn: 90, color: LANE }], { wear: 0.12 }),
  RH.paint('floor', [0, -13.8], [lettering('CONT.', 0.27, LANE, { align: 'c', weight: 0.15, width: 0.8 })], { wear: 0.12 }),
  RH.paint('floor', [2.2, -16.0], [{ t: 'arrow', x: 0, y: 0, len: 0.8, w: 0.13, turn: 0, color: LANE }], { wear: 0.12 }),
  RH.add({ kind: 'floorItem', type: 'channel', at: [[-2.05, -4.0, 0.2, 7.4]] }),
);

/** Projectors under the roofs of the two chambers. (The baker shares its rays out by candela: a few narrow spots of many hundred make everything
 *  else noisy, so lamps here are weak and close.) */
const gateTrack = RW.add({ kind: 'track', from: [-11.6, -12.5], to: [-5.6, -12.5], aim: [[-10.2, 0.2, -16.3], [-8.6, 2.6, -16.3], [-7.0, 0.2, -16.3]], drop: 0.5, mat: STEEL })[0] as Extract<ArchDef, { kind: 'track' }>;
const boilerTrack = RM.add({ kind: 'track', from: [5.6, -11.6], to: [11.6, -11.6], aim: [inBoiler(0.9, 3.2, 3.3), inBoiler(-0.2, 4.6, 3.3), inBoiler(-1.2, 2.2, 3.3)], drop: 0.5, mat: STEEL })[0] as Extract<ArchDef, { kind: 'track' }>;

const RWD = new ArchRoom([W.x0, WATER, W.z0, W.x1, HGT, W.z1]), RMD = new ArchRoom([M.x0, WATER, M.z0, M.x1, HGT, M.z1]);
/** Under the edge beams of the decks; up to the flood line in the chambers. */
const TO_BEAM = -0.55 - WATER, TO_LINE = FLOOD - WATER;
const CANAL_ARCH: ArchDef[] = arch(
  drowned(FACE_N, 'n', -4.2, 4.2, TO_BEAM), drowned(FACE_S, 's', -4.2, 4.2, TO_BEAM), drowned(FACE_T, 'n', 6.6, 12.6, -0.2 - WATER), drowned(FACE_E, 'e', -19, -12.8, TO_BEAM), drowned(FACE_W, 'w', -19, -12.8, TO_BEAM),
  drowned(RWD, 'n', W.x0, W.x1, TO_LINE), drowned(RWD, 'w', W.z0, W.z1, TO_LINE), drowned(RWD, 's', W.x0, W.x1, TO_LINE), drowned(RWD, 'e', W.z0, W.z1, TO_LINE),
  drowned(RMD, 'n', M.x0, M.x1, TO_LINE), drowned(RMD, 'w', M.z0, M.z1, TO_LINE), drowned(RMD, 's', M.x0, M.x1, TO_LINE), drowned(RMD, 'e', M.z0, M.z1, TO_LINE),
  floodLine(RWD, 'nsew', TO_LINE), floodLine(RMD, 'nsew', TO_LINE),
  // the face one looks at across the first gap: depth scale from the deck down, mains
  FACE_N.paint('n', [3.62, 0], [
    { t: 'rect', x: 0, y: 0.1, w: 0.04, h: 5.9, color: WHITE },
    ...Array.from({ length: 30 }, (_, i): ArchShape => {
      const n = i + 3, big = n % 5 === 0;
      return { t: 'rect', x: big ? -0.36 : -0.16, y: round(6.6 - 0.2 * n - 0.015), w: big ? 0.36 : 0.16, h: 0.03, color: WHITE };
    }),
    ...[1, 2, 3, 4, 5, 6].map((m) => lettering(`${m} M`, 0.24, WHITE, { x: -0.44, y: round(6.6 - m - 0.12), align: 'r', weight: 0.18 })),
  ], { wear: 0.24 }),
  run('pipe', [[-13, -1.15, -12.6], [15.6, -1.15, -12.6]], { r: 0.17, mat: PIPES.water, valves: [10.1], band: '#e9e4d2' }),
  run('pipe', [[-13, -1.62, -12.7], [15.6, -1.62, -12.7]], { r: 0.09, mat: PIPES.hot, band: '#e9e4d2' }),
  run('pipe', [[-13, -0.95, -8.32], [4.72, -0.95, -8.32], [4.72, -0.95, -1.6]], { r: 0.13, mat: PIPES.hot, band: '#e9e4d2' }),
  sleeve([-12.984, -1.15, -12.6], 0, 0.17), sleeve([15.584, -1.15, -12.6], 0, 0.17), sleeve([15.584, -1.62, -12.7], 0, 0.09), sleeve([-12.984, -0.95, -8.32], 0, 0.13),
  // chambers: beams, mains
  RW.top({ kind: 'beams', type: 'concrete', mat: 'concrete#d9e2f2', along: 'x', at: [-5.6, -8.4, -11.2, -14.0], w: 0.46, h: 0.42 }),
  RM.top({ kind: 'beams', type: 'concrete', mat: 'concrete#d9e2f2', along: 'x', at: [-9.6], w: 0.46, h: 0.42 }),
  run('duct', [[14.7, 3.7, -12.8], [14.7, 3.7, -1.6]], { r: 0.42, hang: HGT, mat: 'steel' }),
  run('pipe', [[14.9, 2.4, -12.8], [14.9, 2.4, -1.6]], { r: 0.12, n: 2, mats: [PIPES.water, PIPES.hot], band: '#e9e4d2' }),
  run('pipe', [[5.0, -4.4, -2.0], [5.0, 4.8, -2.0], [5.0, 4.8, -12.8]], { r: 0.2, mat: PIPES.water, hang: HGT, valves: [7.2], band: '#e9e4d2' }),
  gateTrack, boilerTrack,
  // cables of the trench: risers on the wall, trays under the deck
  ...[7.7, 11.3].map((x) => run('pipe', [[x, 5.45, -18.93], [x, WATER + 0.05, -18.93]], { n: 7, r: 0.03, pitch: 0.074, mats: ['rubber#1c1f22', 'rubber#1c1f22', 'rubber#7d3324', 'rubber#1c1f22', 'rubber#2a5f58', 'rubber#1c1f22', 'rubber#1c1f22'] })),
  ...([[-0.92, ['#17191b', '#1f2224', '#17191b', '#7a3226', '#17191b', '#1f2224']], [-1.5, ['#1f2224', '#17191b', '#28544e', '#17191b', '#1f2224']]] as const)
    .map(([y, cables]) => run('pipe', [[6.6, y, -18.74], [12.6, y, -18.74]], { n: cables.length, r: 0.03, pitch: 0.071, mats: cables.map((c) => `rubber${c}` as const) })),
  FACE_T.paint('n', [9.5, 1.5], [lettering('CABLES', 0.66, WHITE, { align: 'c', style: 'stencil', weight: 0.2 })], { wear: 0.3 }),
);

const TILE_X = 12.74;
const lobbyTrack = wallTrack(RT, 'e', { from: -18.9, to: -13.1, n: 2, h: 1.9, off: 2.3, drop: 0.5, mat: STEEL });
const benchTrack = wallTrack(RT, 's', { from: 13.2, to: 16.0, n: 2, h: 1.8, off: 1.5, drop: 0.5, mat: STEEL });
const TRENCH_ARCH: ArchDef[] = arch(
  damp(RT, 'n', [4.2, TILE_X]), damp(RT, 's', [4.2, TILE_X]), damp(RT, 'w', [-19, -13]),
  RT.wall('w', { kind: 'surround', style: 'steel', mat: 'paint#d9a521', to: 'doors', w: 0.12 }, { kind: 'wallLight', type: 'bulkhead', at: [-16], h: 2.84, mat: STEEL, glow: { color: '#ffc27a', flux: 15 } }),
  RT.paint('w', [-16, 3.12], [lettering('LAST SPRINT', 0.44, WHITE, { align: 'c', style: 'stencil', weight: 0.2 })], { wear: 0.1 }),
  run('conduit', [[4.23, 1.88, -14.05], [4.23, 4.6, -14.05]], { n: 2 }),
  // how wide the second gap is, as on a drawing; the first thing to be wrong in this department
  RT.paint('n', [9.6, 0.52], [
    { t: 'arrow', x: -0.85, y: 0.18, len: 2.05, w: 0.045, turn: 180, color: WHITE }, { t: 'arrow', x: 0.85, y: 0.18, len: 2.05, w: 0.045, color: WHITE },
    { t: 'rect', x: -2.94, y: -0.12, w: 0.035, h: 0.6, color: WHITE }, { t: 'rect', x: 2.905, y: -0.12, w: 0.035, h: 0.6, color: WHITE },
    lettering('6.0 M', 0.36, WHITE, { align: 'c', style: 'stencil', weight: 0.2 }), lettering('NOT TO SCALE', 0.1, WHITE, { align: 'c', y: -0.19, weight: 0.18 }),
  ], { wear: 0.14 }),
  // the lift lobby: white and green glazed brick with a frieze, a green floor as shiny as the tiles
  ...([['ns', [TILE_X, 18]], ['e', [-19, -13]]] as const).flatMap(([on, [a, b]]) => {
    const tile = (tint: string, y: [number, number]): ArchDef[] => RT.wall(on, { kind: 'field', finish: { name: 'glazedBrick', tint }, s: [a, b], y });
    return [
      ...tile('#2c5b4d', [0, 1.3]), ...tile('#e9e4d3', [1.3, 2.94]), ...tile('#2c5b4d', [2.94, 3.3]),
      ...RT.wall(on, { kind: 'moulding', profile: 'cap', mat: STEEL, at: 3.3, s: [a, b] }, ...[1.3, 2.92].map((at) => ({ kind: 'moulding' as const, profile: 'line' as const, mat: 'paint#14201c' as const, at, s: [a, b] as [number, number] }))),
    ];
  }),
  ...(['n', 's'] as const).map((w) => RT.paint(w, [15.4, 3.02], [-1.5, 0, 1.5].map((x) => lettering('B2', 0.2, '#e4dcc2', { x, align: 'c', weight: 0.18, width: 1.1 })), { wear: 0 })),
  RT.paint('e', [-16, 3.02], [-1.35, 1.35].map((x) => lettering('B2', 0.2, '#e4dcc2', { x, align: 'c', weight: 0.18, width: 1.1 })), { wear: 0 }),
  RT.wall('ns', { kind: 'piers', style: 'flat', mat: STEEL, at: [TILE_X - 0.04], w: 0.1, d: 0.026, y: [0, 3.36], base: false, capital: false }),
  RT.top({ kind: 'beams', type: 'concrete', mat: 'concrete#d9e2f2', along: 'z', at: [6.3, 9.6, 12.9, 16.0], w: 0.46, h: 0.42 }),
  // cable trays over the drop
  run('tray', [[4.2, 4.62, -14.0], [17.4, 4.62, -14.0], [17.4, 2.1, -14.0]], { size: [0.46, 0.08], hang: HGT, cables: ['#1c1f22', '#1c1f22', '#8e3a2c', '#1c1f22', '#2f625c'], mat: 'paint#4a5553' }),
  run('tray', [[4.2, 4.62, -18.0], [17.4, 4.62, -18.0], [17.4, 2.1, -18.0]], { size: [0.46, 0.08], hang: HGT, cables: ['#1c1f22', '#a8842c', '#1c1f22', '#8e3a2c', '#1c1f22'], mat: 'paint#4a5553' }),
  run('pipe', [[4.2, 4.9, -18.62], [18, 4.9, -18.62]], { r: 0.1, mat: PIPES.water, hang: HGT, band: '#e9e4d2' }),
  sleeve([4.216, 4.9, -18.62], 0, 0.1), sleeve([17.984, 4.9, -18.62], 0, 0.1),
  lobbyTrack, benchTrack,
  RT.pendants('linear', [[14.4, -16.0]], { along: 'z', size: 2.6, drop: 0.7, mat: STEEL, glow: { color: '#f2f6ff', flux: 6, look: 9 } }),
  // lane, on to the lift
  lane(RT, [[4.2, -16.7, 6.46, -16.6], [4.2, -15.4, 6.46, -15.3], [12.76, -16.7, 15.7, -16.6], [12.76, -15.4, 15.7, -15.3]]),
  RT.paint('floor', [5.95, -16.0], [lettering('BRIDGE', 0.23, LANE, { align: 'c', weight: 0.145, width: 0.7 })], { wear: 0.06, turn: -90 }),
  RT.paint('floor', [13.7, -16.0], [{ t: 'arrow', x: 0, y: 0, len: 0.8, w: 0.13, turn: 0, color: LANE }], { wear: 0.12 }),
);

// ───────────────────────────── light ─────────────────────────────

const WARM = '#ffbb88', BENCH = '#ffd6ae', SODIUM = '#ff8c2a', COLD = '#dcefff', MOON = '#cfe0ea', FIRE = '#ff6a1c', RED = '#ff3216', PAPER = '#ffecd6';
const spot = (pos: Vec3, to: Vec3, intensity: number, angle: number, color: string, o: Partial<BakedLightDef> = {}): BakedLightDef => {
  const d: Vec3 = [to[0] - pos[0], to[1] - pos[1], to[2] - pos[2]];
  const l = Math.hypot(...d);
  return { kind: 'spot', pos, dir: [round(d[0] / l), round(d[1] / l), round(d[2] / l)], intensity, angle, color, penumbra: 0.6, profile: 'spot', beam: 0, ...o };
};

const LIGHTS: BakedLightDef[] = [
  // workshop: the bench (the front edge, so that the ruler keeps its scale), the boards under the shelf, then the edge
  spot([-2.15, 3.46, -4.0], [-3.15, 0.95, -4.0], 36, 37, BENCH, { beam: 0.2 }),
  { kind: 'rect', pos: [-3.66, 1.86, -4.0], dir: [-0.42, -0.9075, 0], size: [2.3, 0.06], right: [0, 0, 1], color: BENCH, intensity: 17 },
  spot([-3.5, 1.27, -5.04], [-3.40, 0.95, -4.9], 2.6, 52, WARM),
  spot([0.55, 3.46, -6.2], [0.15, 0, -6.6], 23, 50, BENCH, { beam: 0.3 }),
  spot([-1.5, 3.3, -3.2], [-4, 3.95, -3.2], 7, 52, BENCH, { profile: 'flood', penumbra: 1 }),
  ...[[-2.15, -4.0], [0.55, -6.2]].map(([x, z]) => spot([x, 3.5, z], [x, 0, z], 6, 76, BENCH, { profile: 'flood' })),
  // goods lift: the light that comes out under the shutter
  { kind: 'rect', pos: [1.15, 0.036, -0.05], dir: [0, -0.12, -0.993], size: [2.05, 0.05], right: [1, 0, 0], color: '#ffbe80', intensity: 34 },
  spot([1.15, 5.0, -3.3], [1.15, 1.75, 0], 58, 25, WARM, { beam: 0.05 }),
  ...[-0.46, 2.76].map((x) => spot([x, 2.44, -0.13], [x, 0.2, -0.02], 7, 62, WARM, { profile: 'flood', penumbra: 1 })),
  // sodium from the water: lamps on the far face, lamps under the near deck, their bounce
  ...[-2.55, 2.1].map((x) => spot([x, -2.95, -12.35], [x, WATER, -12.1], 270, 52, SODIUM, { beam: 0.07 })),
  ...[-2.2, 2.2].map((x) => spot([x, -6.35, -11.6], [x * 0.8, 0, -13.05], 130, 34, SODIUM, { beam: 0.04 })),
  ...[-2.55, 2.1].map((x) => spot([x, -2.95, -8.65], [x, WATER, -8.9], 260, 52, SODIUM, { beam: 0.07 })),
  ...[-17.3, -14.5].map((z) => spot([11.95, -2.95, z], [11.7, WATER, z], 240, 52, SODIUM, { beam: 0.07 })),
  // what the water throws back at the ceiling: many small patches instead of one cloud
  ...([[-3.0, -9.0], [-1.7, -11.6], [-0.5, -9.4], [0.7, -11.9], [1.9, -9.1], [2.9, -11.5], [-3.1, -12.2], [0.4, -10.6]] as const)
    .map(([x, z]) => spot([x, 2.0, z], [round(x * 0.94), HGT, round(z * 0.94 - 0.6)], 12, 25, SODIUM, { profile: 'gobo', penumbra: 0.9 })),
  ...([[7.6, -14.4], [9.0, -17.0], [10.4, -14.7], [11.7, -16.8], [9.6, -15.8]] as const)
    .map(([x, z]) => spot([x, 2.0, z], [round(x * 0.94 + 0.55), HGT, round(z * 0.94 - 0.95)], 7, 25, SODIUM, { profile: 'gobo', penumbra: 0.9 })),
  // plan B has a lamp of its own
  spot([-4.78, -3.85, -7.3], [-6.5, WATER, -10.3], 90, 34, '#ffc68c', { beam: 0.12 }),
  // sluice chamber: cold light from above on the gate, one sodium lamp over the quay
  // (lamps on the tracks only draw their cones: strong spots right under a ceiling make it noisy, the light itself starts further down)
  ...spotLights(gateTrack, { intensity: 3, angle: 24, color: MOON, penumbra: 0.6 }).map((l) => ({ ...l, beam: 54 })),
  spot([-10.5, 3.4, -13.7], [-10.2, 0.2, -16.3], 170, 33, MOON), spot([-8.6, 4.0, -13.7], [-8.6, 2.6, -16.3], 170, 33, MOON), spot([-6.7, 3.4, -13.7], [-7.0, 0.2, -16.3], 170, 33, MOON),
  spot([-12.35, 1.3, -10.6], [-11.6, WATER, -10.4], 160, 55, SODIUM, { beam: 0.3 }),
  spot([-10.4, 0.7, -4.25], [-10.8, -2.4, -5.4], 110, 55, SODIUM, { beam: 0.3 }),
  spot([-4.85, -2.6, -15.1], [-5.4, WATER, -14.2], 140, 55, SODIUM, { beam: 0.1 }),
  { kind: 'point', pos: [-8.6, 4.4, -9.2], color: MOON, intensity: 14, radius: 0.3 },
  // boiler hall: one key from the side of the bridge, two weak lamps, cold rims from behind, three fires
  ...spotLights(boilerTrack, { intensity: 2, angle: 21, color: PAPER, penumbra: 0.7 }).map((l, i) => ({ ...l, beam: [22, 14, 0][i] })),
  spot([7.0, 2.2, -11.0], inBoiler(0.2, 3.1, 3.2), 200, 40, PAPER, { penumbra: 0.8 }), spot([11.2, 2.0, -11.2], inBoiler(-0.5, 2.6, 3.2), 45, 38, PAPER, { penumbra: 0.8 }),
  // clear of the open fire doors: their bars, right in front of a lamp, would be thrown over ceiling and walls
  ...[[1.42, 1.9, 4.0], [0.15, 1.35, 4.35], [-1.42, 1.9, 4.0]].map(([x, y, z], i) => spot(inBoiler(x, y, z), inBoiler(x * 1.5, y - 1.1, z + 4), [64, 92, 64][i], 74, FIRE, { radius: 0.3 })),
  { kind: 'point', pos: inBoiler(0, 2.4, 5.0), color: FIRE, intensity: 11, radius: 0.35 },
  spot([12.7, 3.6, -6.0], [11.3, 2.4, -6.4], 30, 62, '#9fc4e0'), spot([7.3, 3.7, -5.0], [8.7, 2.5, -5.9], 34, 60, '#9fc4e0'),
  spot([14.95, 0.4, -9.4], [14.4, WATER, -9.2], 120, 58, WARM, { beam: 0.08 }),
  // landing: cold; the notices a little warmer
  // from just below the pipes, so that these do not draw blots on banner and wall
  ...[[-2.0, -17.7], [1.6, -17.7], [0, -14.9]].map(([x, z]) => spot([x, 4.48, z], [x, 0, z], 15, 78, COLD, { profile: 'flood', penumbra: 1, radius: 0.5 })),
  spot([0, 4.5, -16.2], [0, 3.95, -19], 46, 34, COLD),
  spot([0.6, 3.8, -15.3], [-4, 3.2, -15.9], 13, 46, COLD, { profile: 'flood', penumbra: 1 }),
  // small lamps over every notice. What lights the paper starts a metre in front of the wall: from under the lamp itself the head of the letter
  // would get ten times the light of its last line. It passes well below the lamp, whose shadow would lie on the head of the letter. A tenth of
  // it stays under the lamp, for the glow on the wall
  ...NOTICE_LAMPS.flatMap(([x, z, side, y, cd, out, down]) => {
    const [dx, dz] = facingIn[side];
    const from = (o: number, under: number, f: number, angle: number): BakedLightDef =>
      spot([x + dx * o, y - under, z + dz * o], [x + dx * out, y - 0.12 - down, z + dz * out], round(cd * f), angle, PAPER, { penumbra: 0.9, profile: 'flood' });
    return [from(1.05, 0.62, 0.62, 50), from(0.56, 0.36, 0.09, 58)];
  }),
  spot([1.0, 4.4, -4.6], [3.4, 0.8, -5.8], 40, 28, PAPER),
  spot([0, 4.6, -5.4], [0, 3.55, -7.84], 30, 24, PAPER),
  // trench: beacons, the notices, the lobby
  spot([7.0, 4.05, -18.6], [8.6, -1.5, -17.6], 80, 40, RED, { beam: 0.4 }),
  spot([12.2, 4.05, -18.6], [10.6, -1.5, -17.6], 80, 40, RED, { beam: 0.4 }),
  ...[7.0, 12.2].map((x) => spot([x, 4.05, -18.45], [x, 1.6, -19], 15, 60, RED, { penumbra: 0.9, profile: 'flood' })),
  spot([9.6, -5.9, -17.6], [9.6, 0, -19], 34, 44, RED),
  spot([14.4, 4.7, -16.0], [14.4, 0, -16.0], 26, 78, '#f2f6ff', { profile: 'flood', penumbra: 1, radius: 0.5 }),
  ...spotLights(lobbyTrack, { intensity: 105, angle: 30, color: '#fff1dc', profile: 'scallop' }).map((l) => ({ ...l, beam: 0 })),
  ...spotLights(benchTrack, { intensity: 30, angle: 27, color: '#fff1dc', profile: 'scallop' }).map((l) => ({ ...l, beam: 0 })),
  spot([15.92, 3.3, -14.6], [15.92, 0.6, -13.4], 40, 20, '#fff1dc', { beam: 0.2 }),
  spot([15.3, 4.4, -16.4], [15.3, 1.5, -19], 40, 24, '#fff1dc'),
];

const VISUAL: VisualDef = {
  // workshop, canal, landing, trench, lobby, the two chambers. The canal's box is open towards the landing, where three bright tubes hang: seen from
  // the middle of the box, far below, they lay on the glass at the height of the eye, as a mark over the sluice. Seen from up here they are where
  // they belong, in the upper panes. The same goes for the trench and the tube in the lobby
  zones: [
    { min: [H.x0, 0, -8], max: [H.x1, HGT, H.z1] }, { min: [-4.2, WATER, -13], max: [4.2, HGT, -8], probe: [1.9, 4.0, -9.4] }, { min: [H.x0, 0, H.z0], max: [H.x1, HGT, -13] },
    { min: [T.x0, WATER, T.z0], max: [12.74, HGT, -12.8], probe: [8.4, 4.0, -15.8] }, { min: [12.74, 0, T.z0], max: [T.x1, HGT, T.z1] },
    { min: [W.x0, WATER, W.z0], max: [W.x1, HGT, W.z1] }, { min: [M.x0, WATER, M.z0], max: [M.x1, HGT, M.z1] },
  ],
  exposure: 1.18,
  volumetric: 0.75,
  grade: { contrast: 0.75, vignette: 0.5, dust: 1, haze: { density: 0.45 }, mist: { floor: WATER, height: 0.3, density: 0.12, color: '#46331f' } },
  arch: arch(HALL_ARCH, CANAL_ARCH, TRENCH_ARCH),
  lights: LIGHTS,
};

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
    { type: 'sign', pos: [-3.14, (CUBBY_FLOOR + CUBBY_LIP) / 2, -4.0], rotY: 90, size: [1.0, 0.18], style: 'label', finish: 'enamel', text: { en: 'LOST & FOUND', ko: '분실물 보관함' } },
    { ...wallSign(H, 's', -1.6, 2.0, [1.6, 1.1], {
      en: 'FROM: Facilities\nPer Q3 cost-cutting, the floor\nhas been descoped.\nPlease bridge the gap\nbetween departments.',
      ko: '발신: 시설관리팀\n3분기 비용 절감에 따라\n바닥이 범위에서 제외되었습니다.\n부서 간 간극은\n각자 메워 주세요.',
    }, 'memo'), finish: 'letter' },
    { ...wallSign(H, 'w', -4.0, 2.75, [1.7, 0.75], {
      en: 'Measure twice.\nEnlarge once.',
      ko: '두 번 재고,\n한 번 키우세요.',
    }, 'poster'), finish: 'black' },
    { ...wallSign(H, 'e', -6.75, 2.42, [1.7, 0.9], {
      en: 'Holding something?\nWheel / Q / F turns it.\nPoint it where you\'re going.',
      ko: '뭔가 들고 있나요?\n휠 / Q / F로 돌릴 수 있어요.\n가려는 방향으로 길게.',
    }, 'memo'), finish: 'letter' },
    { type: 'sign', pos: [0, 3.55, -7.84], rotY: 0, size: [2.4, 0.5], style: 'label', finish: 'enamel', text: { en: 'MIND THE GAP', ko: '간극 주의' } },
    { type: 'sign', pos: [0, 3.55, -7.92], rotY: 180, size: [2.4, 0.5], style: 'label', finish: 'enamel', text: { en: 'MIND THE OTHER ONE', ko: '다른 간극도 주의' } },
    { type: 'hint', pos: [-2.6, 1, -4.0], size: [2.4, 2, 3.2],
      text: { en: 'Pick up the ruler, then turn it with the mouse wheel (or Q / F) so it points away from you.', ko: '자를 집은 다음 마우스 휠(또는 Q / F)로 돌려서 앞쪽으로 길게 향하게 하세요.' } },
    { type: 'hint', pos: [0, 1, -6.6], size: [8, 2, 2.4],
      text: { en: 'Look across at the far floor. If the ruler reaches both edges, let go — then hop on (Space).', ko: '건너편 바닥을 보세요. 자가 양쪽 끝에 걸치면 놓고, 점프(Space)해서 올라타세요.' } },

    // ── Landing signage.
    { ...wallSign(H, 'n', -0.2, 1.9, [1.5, 0.95], {
      en: 'BUDGET UPDATE\nOne (1) ruler per contractor.\nPlease reuse.',
      ko: '예산 공지\n외주 인력 1인당 자 1개.\n재사용 바랍니다.',
    }, 'memo'), finish: 'letter' },
    { ...wallSign(H, 'e', -14.2, 2.1, [1.4, 0.45], { en: '← CABLE TRENCH', ko: '← 케이블 트렌치' }, 'arrow'), finish: 'enamel' },
    // Landing west wall: if the ruler was lost behind you, the way back is down (falls respawn you).
    { ...wallSign(H, 'w', -15.8, 1.85, [1.5, 0.95], {
      en: 'Wrong side of the gap?\nThe express route\nback to the workshop\nis straight down.',
      ko: '간극 반대편에 갇혔나요?\n작업실행 급행 노선은\n바로 아래입니다.',
    }, 'memo'), finish: 'legal' },
    { type: 'hint', pos: [2.6, 1, -16], size: [2.6, 2, 3.4],
      text: { en: 'Another gap. Same budget. Where did you leave that ruler?', ko: '간극이 또 있네요. 예산은 그대로고요. 자를 어디 뒀더라?' } },
    { type: 'sign', pos: [1.8, 2.72, -18.97], rotY: 0, size: [1.36, 0.3], style: 'label', finish: 'enamel', text: { en: 'FACILITIES (LOCKED)', ko: '시설관리팀 (잠김)' } },
    wallSign(H, 'n', 3.1, 1.75, [0.9, 0.6], { en: 'SC-104\nBridge the Gap', ko: 'SC-104\n간극 메우기' }, 'ticket'),

    // ── Trench signage.
    // A memo, not a poster: posters render body text tiny, and this is the "you're not stuck" note.
    { ...wallSign(T, 's', 5.4, 1.85, [1.4, 0.95], {
      en: 'LOST & FOUND\nDropped something\nin the gap? Facilities\nreturns everything to\nthe workshop. Including you.',
      ko: '분실물 안내\n틈에 뭔가 빠뜨렸나요?\n시설팀이 전부\n작업실로 돌려보냅니다.\n당신도요.',
    }, 'memo'), finish: 'letter' },
    { ...wallSign(T, 'n', 9.6, 3.2, [2.6, 0.5], { en: 'AUTHORISED BRIDGES ONLY', ko: '승인된 다리만 통행' }, 'label'), finish: 'enamel' },

    { ...wallSign(T, 'n', 5.4, 1.2, [0.74, 0.13], { en: 'BRIDGE, AS APPROVED', ko: '승인된 다리 설계안' }, 'label'), finish: 'enamel' },
    { ...wallSign(T, 'w', -13.42, 1.62, [0.5, 0.3], { en: 'TRENCH 2\nMIND THE BUDGET', ko: '트렌치 2\n예산 주의' }, 'label'), finish: 'enamel' },
    { ...wallSign(T, 'n', 15.3, 2.66, [1.3, 0.16], { en: 'MAIN SWITCH. DO NOT ASK.', ko: '주 차단기. 묻지 마세요.' }, 'label'), finish: 'enamel' },

    // ── Runtime lights (≤ 6): only for hardware without the bake.
    { type: 'light', pos: [-1.6, 3.2, -4.0], color: '#ffc588', intensity: 5, distance: 10 },
    { type: 'light', pos: [2.7, -3.2, -12.2], color: '#ff9a44', intensity: 5, distance: 11 },
    { type: 'light', pos: [0, 4.2, -16.5], color: '#dcefff', intensity: 8, distance: 10 },
    { type: 'light', pos: [9.6, 0.6, -7.4], color: '#ff9a5a', intensity: 4, distance: 12 },
    { type: 'light', pos: [15.4, 3.8, -16], color: '#f4f2ea', intensity: 7, distance: 9 },
    { type: 'light', pos: [-8.2, 3.4, -12.6], color: '#cfe4f0', intensity: 7, distance: 11 },

    ...DECOR,
  ],
  visual: VISUAL,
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
