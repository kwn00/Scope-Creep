/**
 * SC-110 — "Scope Creep". The finale, in the Parallax & Partners atrium (28 m to the glass roof).
 *
 * Seen from the reception's glass wall, the whole route climbs north toward the NEXT SPRINT elevator
 * shaft on the rooftop deck:
 *
 *   RECEPTION  Security theater (beams): the gate opens while the LOW laser is clear and the HIGH
 *              laser (4.6 m — out of reach even jumping off the box) is broken. The only box sits in
 *              the low laser: lift it out and grow it to > 4.6 m under the high one (latching gate).
 *   ATRIUM     "Decorative" escalator up to the mezzanine (L1, 4.5 m).
 *   L1         Illusion: from the eye marker the floating shards assemble into the Big Ruler, which
 *              lands on a workbench on the upper walk (L2). Climb: L2 is 2.1 m above L1; the STRETCH
 *              GOAL box only gets you there once it's ~1 m tall.
 *   L2 → L3    Bridge: a 4.5 m bottomless chasm under the deck. Turn the ruler lengthwise (Q/F), look
 *              across, let go: it grows until its far end meets L3.
 *   L3         Line of sight: the War Room (downsized to a sealed glass closet) wants ≥ 300 kg on its
 *              floor; deliveries only through a hatch you can see through but can't climb through.
 *              That opens the rooftop ramp.
 *   ROOFTOP    Scope freeze zone: a glass curtain wall + a field over the stairwell, so nothing comes
 *              up and nothing leaves — except the CEO's rubber duck that's already there. THE BOARD
 *              wants 50 000 kg on its plate. One grab can make the duck ~4 t at most (it sits on a desk,
 *              so the grab ratio stays ≤ ~1), so the scope has to creep: grow it, grab it again up
 *              close (grab ratio ×6+), grow it again — into a 9–12 m, 70–180 t duck. The Board signs
 *              off; the elevator shaft opens. Whoa.
 *
 * Cheese closed: the high beam is 4.6 m up and nothing climbable is near it (measured: the tallest box
 * the player can climb is ≈1.40 m, and standing on it a jump puts the top of the head at ≈4.35 m — at
 * the old 4.2 m that opened the gate); reception is closed except through the gate; the chasm is
 * bottomless and 4.5 m (a running jump from the floor lands short) and a low edge beam over it (2.7 m
 * of headroom) caps every jump arc, so no box or stack on L2 can turn into a launch pad (measured
 * without it: a ≈1.1 m box at the edge, e.g. the STRETCH GOAL box pulled up from L2's lip, cleared the
 * chasm and skipped the ruler entirely); invisible props-only curtains stop props being
 * thrown up onto L2 (where they could end up out of reach) and keep a ruler from coming to rest on L3's
 * edge unless it actually bridges the gap (otherwise it tips into the chasm and respawns on its bench);
 * the War Room and the ramp enclosure are sealed glass up to the deck soffit; the rooftop zone keeps
 * foreign props off the roof (the duck is THE way to 50 t) and the duck on it (can't be lost).
 * Lost props respawn (killY) at their spawn.
 */
import type { ElementDef, LevelDef, PropDef, SolidDef, SolveStep, Vec3 } from '../types';
import {
  box, boxFromTo, doorFor, doorInWall, exitAt, floor, plate, prop, ramp, room, wall, wallSign, type RoomSpec,
} from './builders';

// ───────────────────────────── key dimensions ─────────────────────────────
const AX = 11;          // atrium half-width (x ∈ [-11, 11])
const ROOF_Y = 28;      // glass roof
const L1 = 4.5;         // mezzanine top
const L2 = 6.6;         // upper walk top (2.1 m above L1)
const L3 = 6.6;         // north terrace top (beyond the chasm)
const DECK = 12;        // rooftop deck top
const DECK_SOFFIT = 11.7;
const DECK_EDGE = -32;   // the deck roofs over L2, the chasm and L3 (so nothing on L2 can be stacked into a launch pad)
const CHASM = { z0: -40.5, z1: -36 };
const BOTTOM = -8;      // visual bottom of the chasm (killY above it)
const BACKSTOP = 0.35;  // props-only strip on L3's edge (see below)
/** Headroom under the edge beam over the chasm: walkable on a bridge, too low for a jump to carry. */
const CHASM_HEAD = 2.7;

/** Reception (start): a tall lobby whose north wall is glass, so the whole climb is on show. */
const RC_H = 9;
const RC: RoomSpec = {
  x0: -AX, z0: -12, x1: AX, z1: 0, height: RC_H,
  floor: 'tile', wallBySide: { s: 'wallAccent' }, lights: 6,
  doors: [{ side: 'n', at: 0, width: 2.4, height: 3.2 }],
  windows: [
    { side: 'n', at: -6.0, width: 9.0, height: 7.6, sill: 0.6 },
    { side: 'n', at: 6.0, width: 9.0, height: 7.6, sill: 0.6 },
  ],
};
const GATE = RC.doors![0];

// reception lasers
const HIGH_Y = 4.6;
const HIGH_Z = -7.5;
const LOW_Y = 0.3;
const LOW_Z = -3.6;

// rooftop stairwell (ramp from L3 up to the deck along the north wall)
const RAMP = { x0: -9.5, x1: -1.5, z0: -50, z1: -47.6 };
const HOLE = { x0: -9.5, x1: -5.8, z0: -50, z1: -47.6 };
const RAMP_WALL_Z = -47.55;
const RAMP_DOOR_X = -0.5;
const RAMP_DOOR = { at: -48.8, width: 1.8, height: 2.6 };

// War Room (sealed glass closet on L3, against the north-east corner)
const WAR = { x0: 4.6, x1: AX, z0: -50, z1: -44 };
const HATCH = { at: 7.8, width: 1.6, sill: 1.3, height: 0.75 };

// the Board's plate: 5 × 5 m in the middle of a 9 × 9 m dais (0.4 m: above step height, so nobody
// wanders across the plate by accident)
const BOARD = { x0: -2.5, x1: 2.5, z0: -46.5, z1: -41.5 };
const DAIS_R = { x0: -4.5, x1: 4.5, z0: -48.5, z1: -39.5 };
const DAIS = DECK + 0.4;

// elevator shaft on the deck (east end)
const SHAFT = { x0: 7.4, x1: AX, z0: -47, z1: -41 };
const SHAFT_DOOR = { at: -44, width: 1.8, height: 2.8 };

// ───────────────────────────── props ─────────────────────────────
const crate = prop('crate', 'crate', -1.8, LOW_Z, { scale: 2, rotY: 12, label: { en: 'MISSION CRITICAL', ko: '최우선 과제' } });
const stretch = prop('stretch', 'crate', 5, -26, { y: L1, rotY: -10, label: { en: 'STRETCH GOAL', ko: '스트레치 목표' } });
const mvp = prop('mvp', 'mvp', 1.5, -45.1, { y: L3 + 0.75, rotY: 15, label: 'MVP' });
const mvp2 = prop('mvp2', 'mvp', -0.4, -45.4, { y: L3, rotY: -20, label: 'MVP v2' });
const duck = prop('duck', 'duck', -9.6, -44.7, { y: DECK + 0.75, rotY: -60 });

const BENCH_TOP = L2 + 0.9;
const ruler: PropDef = prop('ruler', 'plank', -6, -35.0, { y: BENCH_TOP, scale: 3, rotY: 0 });
const EYE: Vec3 = [-3, L1 + 1.6, -25];

// ───────────────────────────── helpers ─────────────────────────────
function tree(x: number, z: number, y = 0): SolidDef[] {
  return [
    box([x, y + 0.4, z], [1.3, 0.8, 1.3], 'concrete'),
    box([x, y + 0.85, z], [1.1, 0.1, 1.1], 'grass', { collide: false }),
    box([x, y + 2.1, z], [0.22, 2.6, 0.22], 'wood'),
    box([x, y + 3.55, z], [2.2, 0.9, 2.2], 'grass', { collide: false }),
    box([x, y + 4.3, z], [1.5, 0.8, 1.5], 'grass', { collide: false }),
    box([x, y + 4.85, z], [0.8, 0.45, 0.8], 'grass', { collide: false }),
  ];
}

function planter(x: number, z: number, y: number, w = 1.6, d = 0.7): SolidDef[] {
  return [
    box([x, y + 0.3, z], [w, 0.6, d], 'concrete'),
    box([x, y + 0.75, z], [w - 0.15, 0.4, d - 0.15], 'grass', { collide: false }),
  ];
}

function desk(x: number, z: number, y: number, w = 1.6, d = 0.8): SolidDef[] {
  return [
    box([x, y + 0.36, z], [w - 0.2, 0.72, d - 0.2], 'metal'),
    box([x, y + 0.735, z], [w, 0.03, d], 'wood'),
  ];
}

// ───────────────────────────── solids ─────────────────────────────
const solids: SolidDef[] = [
  // ── Reception
  ...room(RC),
  // window mullions + transom (decor) on the glass north wall
  ...[-6.0, 6.0].flatMap((x) => [
    box([x, 4.4, -12.0], [0.12, 7.6, 0.1], 'metal', { collide: false }),
    box([x, 4.4, -12.0], [9.0, 0.1, 0.1], 'metal', { collide: false }),
  ]),
  // reception desk (east), sofa + coffee table (west): all well clear of the high laser
  boxFromTo([7.0, 0, -2.6], [10.2, 1.02, -1.2], 'wallAccent'),
  boxFromTo([6.9, 1.02, -2.7], [10.3, 1.08, -1.1], 'wood'),
  boxFromTo([-10.4, 0, -2.4], [-7.4, 0.45, -1.0], 'carpetDark'),
  boxFromTo([-10.4, 0.45, -1.2], [-7.4, 1.0, -1.0], 'carpetDark'),
  box([-8.9, 0.2, -0.3], [1.0, 0.4, 0.5], 'wood'),
  boxFromTo([-4.5, 0, -2.8], [4.5, 0.012, -0.3], 'carpetDark', { collide: false }),    // rug
  ...planter(-10.2, -11.2, 0, 1.2, 1.2),
  ...planter(10.2, -11.2, 0, 1.2, 1.2),

  // ── Atrium shell: walls (down into the chasm), the wall above reception, glass roof + beams
  boxFromTo([-AX - 0.2, BOTTOM - 0.2, -50.2], [-AX, ROOF_Y, -12.0], 'wall'),
  boxFromTo([AX, BOTTOM - 0.2, -50.2], [AX + 0.2, ROOF_Y, -12.0], 'wall'),
  boxFromTo([-AX - 0.2, BOTTOM - 0.2, -50.2], [AX + 0.2, ROOF_Y, -50.0], 'wallAccent'),
  boxFromTo([-AX - 0.2, RC_H + 0.2, -12.2], [AX + 0.2, ROOF_Y, -12.0], 'wall'),
  boxFromTo([-AX - 0.2, ROOF_Y, -50.2], [AX + 0.2, ROOF_Y + 0.1, -12.0], 'glass'),
  ...[-18, -26, -34, -42].map((z) => box([0, ROOF_Y - 0.35, z], [2 * AX, 0.5, 0.35], 'metal', { collide: false })),
  box([0, ROOF_Y - 0.35, -31], [0.35, 0.5, 38], 'metal', { collide: false }),
  // city views: tall window bands high on the side walls
  ...[-20, -30, -40].flatMap((z) => [
    box([-AX + 0.03, 19, z], [0.04, 13, 6.5], 'skyWindow', { collide: false }),
    box([AX - 0.03, 19, z], [0.04, 13, 6.5], 'skyWindow', { collide: false }),
  ]),

  // ── Atrium floor (A0) + the "decorative" escalator to L1
  floor(-AX, -22, AX, -12.2, { material: 'tile' }),
  ramp({ x0: -1.5, x1: 1.5, z0: -22, z1: -13.4, y0: 0, y1: L1, dir: 'n', material: 'metal' }),
  { ...ramp({ x0: -1.6, x1: -1.48, z0: -22, z1: -13.4, y0: 1.0, y1: L1 + 1.0, dir: 'n', thickness: 0.08, material: 'trim' }), collide: false },
  { ...ramp({ x0: 1.48, x1: 1.6, z0: -22, z1: -13.4, y0: 1.0, y1: L1 + 1.0, dir: 'n', thickness: 0.08, material: 'trim' }), collide: false },
  { ...ramp({ x0: -1.62, x1: -1.5, z0: -22, z1: -13.4, y0: 0.9, y1: L1 + 0.9, dir: 'n', thickness: 0.9, material: 'metal' }), collide: false },
  { ...ramp({ x0: 1.5, x1: 1.62, z0: -22, z1: -13.4, y0: 0.9, y1: L1 + 0.9, dir: 'n', thickness: 0.9, material: 'metal' }), collide: false },
  ...tree(-6.5, -17),
  ...tree(6.5, -17),
  boxFromTo([-9.6, 0, -13.6], [-7.0, 0.45, -13.0], 'wood'),            // benches
  boxFromTo([7.0, 0, -13.6], [9.6, 0.45, -13.0], 'wood'),

  // ── L1 mezzanine (facade block + carpet), railing with a gap for the escalator
  boxFromTo([-AX, 0, -32], [AX, L1 - 0.05, -22], 'wallAccent'),
  boxFromTo([-AX, L1 - 0.05, -32], [AX, L1, -22], 'carpet'),
  boxFromTo([-AX, L1, -22.06], [-1.62, L1 + 1.1, -22.0], 'glass'),
  boxFromTo([1.62, L1, -22.06], [AX, L1 + 1.1, -22.0], 'glass'),
  box([-6.3, L1 + 1.12, -22.03], [9.4, 0.05, 0.08], 'metal', { collide: false }),
  box([6.3, L1 + 1.12, -22.03], [9.4, 0.05, 0.08], 'metal', { collide: false }),
  ...desk(-8.0, -24.2, L1),
  ...desk(-8.0, -25.6, L1),
  ...desk(8.4, -23.6, L1),
  ...planter(-10.2, -27.6, L1, 1.2, 1.2),
  ...planter(10.2, -23.4, L1, 1.2, 1.2),

  // ── L2 upper walk (2.1 m above L1), hazard edge over the chasm, the ruler's workbench
  // (the chasm-facing strip is bare concrete, so the drop reads as a deep shaft, not a teal floor)
  boxFromTo([-AX, BOTTOM, CHASM.z1], [AX, L2 - 0.05, CHASM.z1 + 0.4], 'concrete'),
  boxFromTo([-AX, BOTTOM, CHASM.z1 + 0.4], [AX, L2 - 0.05, -32], 'wallAccent'),
  boxFromTo([-AX, L2 - 0.05, CHASM.z1], [AX, L2, -32], 'carpetDark'),
  boxFromTo([-AX, L2, CHASM.z1], [AX, L2 + 0.008, CHASM.z1 + 0.14], 'hazard', { collide: false }),
  boxFromTo([-8.1, L2, -35.6], [-3.9, BENCH_TOP, -34.4], 'wood'),
  // invisible props-only curtain over L2's front face: nothing can be thrown up onto L2 (where it
  // could end up out of reach) and the ruler can't fall off it. The player walks straight through.
  boxFromTo([-AX, L2, -32.04], [AX, DECK_SOFFIT, -32.0], 'glass', { visible: false, layer: 'propsOnly' }),
  // columns carrying the deck's front edge
  box([-7.5, (L2 + DECK_SOFFIT) / 2, -32.45], [0.5, DECK_SOFFIT - L2, 0.5], 'concrete'),
  box([7.5, (L2 + DECK_SOFFIT) / 2, -32.45], [0.5, DECK_SOFFIT - L2, 0.5], 'concrete'),

  // ── The chasm (bottomless): a dark bottom far below, columns holding up the deck overhang
  boxFromTo([-AX, BOTTOM - 0.2, CHASM.z0], [AX, BOTTOM, CHASM.z1], 'void', { collide: false }),
  box([-10.5, (BOTTOM + DECK_SOFFIT) / 2, -39.4], [0.7, DECK_SOFFIT - BOTTOM, 0.7], 'concrete'),
  box([10.5, (BOTTOM + DECK_SOFFIT) / 2, -39.4], [0.7, DECK_SOFFIT - BOTTOM, 0.7], 'concrete'),
  // the deck's edge beam spans the chasm, 2.7 m over L2/L3: you walk across a bridge under it, but a
  // jump can't carry over 4.5 m with that little headroom (and a launch box under it only lowers the
  // arc; a box behind it can't be jumped from without hitting its face).
  boxFromTo([-AX, L2 + CHASM_HEAD, CHASM.z0], [AX, DECK_SOFFIT, CHASM.z1], 'concrete'),

  // ── L3 north terrace (under the deck)
  boxFromTo([-AX, BOTTOM, -50], [AX, L3 - 0.05, CHASM.z0], 'concrete'),
  boxFromTo([-AX, L3 - 0.05, -50], [AX, L3, CHASM.z0], 'tile'),
  boxFromTo([-AX, L3, CHASM.z0 - 0.14], [AX, L3 + 0.008, CHASM.z0], 'hazard', { collide: false }),
  // invisible props-only backstop 35 cm in from L3's edge: a bridge's far end rests on that strip,
  // but nothing narrower than the strip can come to rest on L3 itself (it tips back into the chasm
  // and respawns) — so the ruler can never get stranded out of reach on the far side.
  boxFromTo([-AX, L3, CHASM.z0 - BACKSTOP - 0.05], [AX, DECK_SOFFIT, CHASM.z0 - BACKSTOP], 'glass', { visible: false, layer: 'propsOnly' }),
  ...desk(1.5, -45.1, L3, 1.8, 0.9),
  ...planter(-10.2, -42.2, L3, 1.2, 1.2),

  // War Room: sealed glass closet, a hatch in its south pane, corner posts
  ...wall([WAR.x0, WAR.z1], [WAR.x1, WAR.z1], {
    height: DECK_SOFFIT - L3, y: L3, thickness: 0.06, material: 'glass',
    openings: [{ at: HATCH.at, width: HATCH.width, sill: HATCH.sill, height: HATCH.height }],
  }),
  boxFromTo([WAR.x0 - 0.06, L3, WAR.z0], [WAR.x0, DECK_SOFFIT, WAR.z1], 'glass'),
  box([WAR.x0, (L3 + DECK_SOFFIT) / 2, WAR.z1], [0.14, DECK_SOFFIT - L3, 0.14], 'metal'),
  box([HATCH.at, L3 + HATCH.sill - 0.03, WAR.z1 + 0.08], [HATCH.width + 0.2, 0.06, 0.24], 'metal'),  // hatch shelf
  box([8.0, 9.4, WAR.z0 + 0.03], [3.2, 1.6, 0.04], 'blueprint', { collide: false }),                // war-room screen

  // rooftop ramp in a sealed glass enclosure, door at its foot
  ramp({ x0: RAMP.x0, x1: RAMP.x1, z0: RAMP.z0, z1: RAMP.z1, y0: L3, y1: DECK, dir: 'w', material: 'metal' }),
  boxFromTo([-AX, L3, RAMP_WALL_Z - 0.05], [RAMP_DOOR_X, DECK_SOFFIT, RAMP_WALL_Z], 'glass'),
  ...wall([RAMP_DOOR_X, -50], [RAMP_DOOR_X, RAMP_WALL_Z], {
    height: DECK_SOFFIT - L3, y: L3, material: 'wallAccent', openings: [RAMP_DOOR],
  }),

  // ── Rooftop deck (wood decking) around the stairwell hole, glass railing on its south edge
  boxFromTo([-AX, DECK_SOFFIT, HOLE.z1], [AX, DECK, DECK_EDGE], 'wood'),
  boxFromTo([-AX, DECK_SOFFIT, -50], [HOLE.x0, DECK, HOLE.z1], 'wood'),
  boxFromTo([HOLE.x1, DECK_SOFFIT, -50], [AX, DECK, HOLE.z1], 'wood'),
  // the Board's dais (raised above step height so nobody wanders onto the plate by accident)
  boxFromTo([DAIS_R.x0, DECK, DAIS_R.z0], [DAIS_R.x1, DAIS, DAIS_R.z1], 'wallAccent'),
  boxFromTo([-AX, DECK, DECK_EDGE - 0.08], [AX, ROOF_Y, DECK_EDGE], 'glass'),      // curtain wall (scope freeze zone)
  box([0, DECK + 1.1, DECK_EDGE - 0.1], [2 * AX, 0.06, 0.1], 'metal', { collide: false }),
  ...[-7.3, -3.65, 0, 3.65, 7.3].map((x) => box([x, (DECK + ROOF_Y) / 2, DECK_EDGE - 0.1], [0.1, ROOF_Y - DECK, 0.1], 'metal', { collide: false })),
  box([0, DECK - 0.15, DECK_EDGE + 0.02], [2 * AX, 0.34, 0.06], 'trim', { collide: false }),     // deck fascia
  boxFromTo([HOLE.x0, DECK, HOLE.z1], [HOLE.x1 + 0.06, DECK + 1.1, HOLE.z1 + 0.06], 'glass'),     // stairwell railing
  boxFromTo([HOLE.x1, DECK, HOLE.z0], [HOLE.x1 + 0.06, DECK + 1.1, HOLE.z1], 'glass'),
  boxFromTo([HOLE.x0, DECK + 1.1, HOLE.z1], [HOLE.x1 + 0.06, DECK + 1.15, HOLE.z1 + 0.06], 'metal', { collide: false }),
  boxFromTo([HOLE.x1, DECK + 1.1, HOLE.z0], [HOLE.x1 + 0.06, DECK + 1.15, HOLE.z1], 'metal', { collide: false }),
  // CEO's desk with the duck
  boxFromTo([-10.6, DECK, -45.2], [-8.6, DECK + 0.72, -44.2], 'trim'),
  boxFromTo([-10.7, DECK + 0.72, -45.3], [-8.5, DECK + 0.75, -44.1], 'wood'),
  ...planter(-6.5, -33.0, DECK, 2.4, 0.9),
  ...planter(4.8, -33.0, DECK, 2.4, 0.9),
  ...planter(-9.8, -36.5, DECK, 1.2, 1.2),
  // elevator shaft (up to the roof): door in its west wall
  ...wall([SHAFT.x0, SHAFT.z0], [SHAFT.x0, SHAFT.z1], {
    height: ROOF_Y - DECK, y: DECK, material: 'wallAccent', openings: [SHAFT_DOOR],
  }),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z0 - 0.2], [SHAFT.x1, ROOF_Y, SHAFT.z0], 'wallAccent'),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z1], [SHAFT.x1, ROOF_Y, SHAFT.z1 + 0.2], 'wallAccent'),
];

// ───────────────────────────── elements ─────────────────────────────
const elements: ElementDef[] = [
  // reception: security theater
  { type: 'beam', id: 'b-high', from: [-AX, HIGH_Y, HIGH_Z], to: [AX, HIGH_Y, HIGH_Z], signal: 'high', activeWhen: 'blocked' },
  { type: 'beam', id: 'b-low', from: [-AX, LOW_Y, LOW_Z], to: [AX, LOW_Y, LOW_Z], signal: 'low', activeWhen: 'clear' },
  doorFor(RC, GATE, { id: 'd-gate', requires: ['high', 'low'], mode: 'all', latch: true }),

  // L1 → L2: the Big Ruler illusion
  { type: 'illusion', id: 'i-ruler', viewpoint: EYE, reward: ruler, pieces: 22, scatter: [0.5, 1.45], signal: 'ruler' },

  // L3: war room
  plate('p-war', 'warroom', 7.8, -47, 300, { y: L3, size: [6.0, 5.6] }),
  doorInWall([RAMP_DOOR_X, -50], [RAMP_DOOR_X, RAMP_WALL_Z], RAMP_DOOR, { id: 'd-ramp', requires: ['warroom'], latch: true, y: L3 }),

  // rooftop: scope freeze zone, the board, the elevator
  { type: 'field', id: 'f-stair', pos: [(HOLE.x0 + HOLE.x1) / 2, DECK, (HOLE.z0 + HOLE.z1) / 2], size: [HOLE.x1 - HOLE.x0, 0.12, HOLE.z1 - HOLE.z0] },
  // L3's edge, on the backstop line (up to the edge beam): the bridge can't be carried off onto L3. A
  // ruler taken off the chasm (e.g. into the war room) stranded anyone who later fell back to the
  // start — the beam over the chasm leaves no other way across.
  {
    type: 'field', id: 'f-l3edge',
    pos: [0, L3 + (0.02 + CHASM_HEAD) / 2, CHASM.z0 - BACKSTOP - 0.025], size: [2 * AX, CHASM_HEAD - 0.02, 0.05],
  },
  plate('p-board', 'board', 0, -44, 50000, { y: DAIS, size: [BOARD.x1 - BOARD.x0, BOARD.z1 - BOARD.z0] }),
  doorInWall([SHAFT.x0, SHAFT.z0], [SHAFT.x0, SHAFT.z1], SHAFT_DOOR, { id: 'd-board', requires: ['board'], latch: true, y: DECK }),
  exitAt(9.6, -44, 'w', DECK),

  // ── signs: reception
  wallSign(RC, 'n', 0, 5.8, [2.3, 0.95], {
    en: 'SC-110\nSCOPE CREEP · Acceptance criteria: yes.',
    ko: 'SC-110\n스코프 크립 · 인수 조건: 네.',
  }, 'ticket'),
  wallSign(RC, 'w', -3.4, 2.0, [2.2, 1.5], {
    en: '[red]SECURITY THEATER\nThe gate opens while the LOW laser\nis CLEAR and the HIGH laser is BROKEN.\n(The high one is for very tall intruders.)',
    ko: '[red]보안 연극\n낮은 레이저는 비어 있고\n높은 레이저는 끊겨 있으면 게이트가 열립니다.\n(높은 건 아주 키 큰 침입자용이래요.)',
  }, 'memo'),
  // (north of the high laser's emitter at z −7.5, so the laser doesn't come out of the poster)
  wallSign(RC, 'w', -9.8, 4.6, [2.4, 3.2], { en: 'VISION\nLook up. Way up.', ko: '비전\n위를 보세요. 훨씬 더 위를.' }, 'poster'),
  wallSign(RC, 'e', -1.9, 3.6, [4.6, 0.9], { en: '[coral]PARALLAX & PARTNERS', ko: '[coral]패럴랙스 앤 파트너스' }, 'neon'),
  { type: 'sign', pos: [8.6, 0.6, -2.62], rotY: 0, size: [2.0, 0.36], text: { en: 'RECEPTION', ko: '안내 데스크' }, style: 'label' },
  wallSign(RC, 's', 0, 3.2, [3.2, 0.7], {
    en: 'Last ticket of the backlog. Probably.',
    ko: '백로그의 마지막 티켓입니다. 아마도요.',
  }, 'label'),

  // ── signs: atrium & L1
  { type: 'sign', pos: [-6.2, 2.9, -21.98], rotY: 0, size: [6.4, 1.1], text: { en: '[teal]THE FINAL SPRINT', ko: '[teal]마지막 스프린트' }, style: 'neon' },
  { type: 'sign', pos: [5.6, 2.2, -21.98], rotY: 0, size: [2.2, 1.1], text: {
    en: 'ESCALATOR STATUS:\ndecorative.\nWalk up anyway.',
    ko: '에스컬레이터 상태:\n장식용.\n그래도 걸어 올라가세요.',
  }, style: 'memo' },
  { type: 'sign', pos: [5.0, L1 + 1.15, -31.98], rotY: 0, size: [2.0, 0.9], text: {
    en: 'STRETCH GOALS are, by definition,\njust out of reach.',
    ko: '스트레치 목표는 원래\n손이 살짝 안 닿는 법입니다.',
  }, style: 'memo' },
  { type: 'sign', pos: [-3.0, L1 + 1.2, -31.98], rotY: 0, size: [2.4, 1.0], text: {
    en: 'The bridge budget arrived in pieces.\nStand on the eye. Squint a little.',
    ko: '다리 예산이 조각조각 도착했어요.\n눈 표시 위에 서서 잘 보세요.',
  }, style: 'memo' },
  { type: 'sign', pos: [-AX + 0.03, 16, -27], rotY: 90, size: [5, 6.5], text: {
    en: 'DREAM BIGGER\nNo, bigger than that.',
    ko: '더 크게 꿈꾸세요\n아니, 그것보다 더.',
  }, style: 'poster' },

  // ── signs: L2 / L3
  { type: 'sign', pos: [-6, L2 + 0.5, -34.38], rotY: 0, size: [2.2, 0.32], text: { en: 'THE BIG RULER · measures gaps', ko: '큰 자 · 틈을 재는 도구' }, style: 'label' },
  { type: 'sign', pos: [8.2, L3 + 3.2, WAR.z1 + 0.04], rotY: 0, size: [2.2, 0.45], text: { en: 'WAR ROOM', ko: '워룸' }, style: 'label' },
  { type: 'sign', pos: [5.6, L3 + 2.2, WAR.z1 + 0.04], rotY: 0, size: [1.5, 1.25], text: {
    en: 'Downsized to a closet in Q3.\nDeliveries through the hatch.\n300 kg minimum.\nSign-off opens the rooftop.',
    ko: '3분기에 창고로 축소됨.\n납품은 창구로.\n최소 300kg.\n승인이 나면 옥상이 열립니다.',
  }, style: 'memo' },
  { type: 'sign', pos: [RAMP_DOOR_X + 0.12, L3 + 3.3, -48.8], rotY: -90, size: [1.8, 0.55], text: { en: '↑ ROOFTOP', ko: '↑ 옥상' }, style: 'arrow' },

  // ── signs: rooftop
  { type: 'sign', pos: [-10.2, DECK + 2.6, -49.97], rotY: 0, size: [1.6, 1.5], text: {
    en: '[cyan]SCOPE FREEZE ZONE\nNothing new comes up here.\nNothing leaves.',
    ko: '[cyan]스코프 동결 구역\n새로 들어오는 것 없음.\n나가는 것도 없음.',
  }, style: 'memo' },
  { type: 'sign', pos: [-9.6, DECK + 0.45, -44.08], rotY: 0, size: [2.0, 0.3], text: { en: "CEO'S DUCK · DO NOT ENLARGE", ko: 'CEO의 오리 · 절대 키우지 마시오' }, style: 'label' },
  { type: 'sign', pos: [-1.0, DECK + 2.4, -49.97], rotY: 0, size: [3.2, 1.7], text: {
    en: 'THE BOARD wants 50 000 kg of results by EOD.\n\nScope creep is iterative:\ngrow it, grab it again, grow it more.',
    ko: '이사회는 오늘 안에 성과 50,000kg을 원합니다.\n\n스코프 크립은 점진적입니다:\n키우고, 다시 집고, 더 키우세요.',
  }, style: 'memo' },
  { type: 'sign', pos: [SHAFT.x0 - 0.12, DECK + 5.2, -44], rotY: -90, size: [4.4, 1.1], text: { en: '[amber]NEXT SPRINT', ko: '[amber]다음 스프린트' }, style: 'neon' },
  { type: 'sign', pos: [(SHAFT.x0 + SHAFT.x1) / 2, DECK + 7.5, SHAFT.z1 + 0.22], rotY: 0, size: [3.4, 0.9], text: { en: '[amber]NEXT SPRINT ↑', ko: '[amber]다음 스프린트 ↑' }, style: 'neon' },
  { type: 'sign', pos: [10.95, DECK + 1.7, -45.9], rotY: -90, size: [1.1, 0.9], text: {
    en: 'Congratulations!\nYour reward for finishing\nthe project: a bigger project.',
    ko: '축하합니다!\n프로젝트를 끝낸 보상:\n더 큰 프로젝트.',
  }, style: 'memo' },

  // first-time hints
  {
    type: 'hint', pos: [0, 1, -1.6], size: [6, 2, 2.4],
    text: {
      en: 'Security theater: the gate wants the LOW laser clear and the HIGH laser broken.',
      ko: '보안 연극: 게이트는 낮은 레이저가 비어 있고 높은 레이저가 끊겨 있어야 열려요.',
    },
  },
  {
    // on the upper walk (L2): the bridging lesson was six tickets ago
    type: 'hint', pos: [0, L2 + 1, -34], size: [2 * AX, 2, 4],
    text: {
      en: 'Turn the ruler to point across the gap (Q/F), look across, let go. Too short? Step back from the edge: farther means longer.',
      ko: '자가 틈을 가로지르도록 돌리고(Q/F) 건너편을 보며 놓으세요. 짧으면 가장자리에서 물러서세요. 멀리서 볼수록 길어져요.',
    },
  },
  {
    type: 'hint', pos: [-8.8, DECK + 1, -47], size: [4.4, 2, 6],
    text: {
      en: 'Grab something from up close and it grows much faster.',
      ko: '가까이에서 집을수록 훨씬 빨리 커져요.',
    },
  },

  // lights (≤ 6)
  { type: 'light', pos: [0, 7.0, -5], color: '#ffe8cc', intensity: 12, distance: 16 },
  { type: 'light', pos: [-6, L2 + 2.4, -34.4], color: '#ffd9a8', intensity: 8, distance: 9 },
  { type: 'light', pos: [-2, DECK_SOFFIT - 0.6, -45.5], color: '#e6f0ff', intensity: 10, distance: 14 },
  { type: 'light', pos: [7.8, DECK_SOFFIT - 0.8, -47], color: '#9ff0e6', intensity: 8, distance: 8 },
  { type: 'light', pos: [-9.6, DECK + 2.6, -44.7], color: '#fff0c8', intensity: 7, distance: 7 },
];

// ───────────────────────────── level ─────────────────────────────
export const level: LevelDef = {
  id: 'sc-110',
  order: 10,
  ticket: 'SC-110',
  title: { en: 'Scope Creep', ko: '스코프 크립' },
  objective: {
    en: 'Climb the atrium to the rooftop and get the Board’s sign-off. Then take the NEXT SPRINT elevator.',
    ko: '아트리움 꼭대기 옥상까지 올라가 이사회의 승인을 받은 뒤 NEXT SPRINT 엘리베이터를 타세요.',
  },
  spawn: { pos: [0, 0, -1.2], yaw: 0 },
  killY: -6,
  lighting: 'atrium',
  parSeconds: 300,
  solids,
  props: [crate, stretch, mvp, mvp2, duck],
  elements,
};

// ───────────────────────────── solution ─────────────────────────────
export const solution: SolveStep[] = [
  { op: 'shot', name: '01-arrival' },
  { op: 'expect', signal: 'high', value: false },
  { op: 'expect', signal: 'low', value: false },

  // ── Reception: lift the box out of the low laser and grow it under the high one (a ≈5 m box standing
  //    on the floor under the high laser; pressed against the north glass it would block the gate).
  { op: 'walkTo', to: [-1.8, -2.75], tol: 0.08 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'walkTo', to: [0, -0.8], tol: 0.1 },
  { op: 'lookAt', target: [0, 2.5, -7.5] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 9.5 },
  { op: 'expect', heldScaleMax: 10.8 },
  { op: 'expect', signal: 'low', value: true },
  { op: 'shot', name: '02-box-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'high', value: true },
  { op: 'expect', signal: 'low', value: true },
  { op: 'walkTo', to: [3.6, -3.0], tol: 0.3 },
  { op: 'walkTo', to: [3.6, -10.8], tol: 0.3 },
  { op: 'walkTo', to: [0, -11.4], tol: 0.25 },
  { op: 'walkTo', to: [0, -13.0], tol: 0.25 },
  { op: 'look', yaw: 0, pitch: 22 },
  { op: 'shot', name: '04-atrium-reveal' },

  // ── Up the escalator; the illusion from the eye marker on L1.
  { op: 'walkTo', to: [0, -23.0], tol: 0.3 },
  { op: 'walkTo', to: [EYE[0], EYE[2]], tol: 0.1 },
  { op: 'expect', signal: 'ruler', value: false },
  { op: 'lookAt', target: ruler.pos },
  { op: 'wait', steps: 6 },
  { op: 'shot', name: '05-illusion-aligned' },
  { op: 'wait', steps: 45 },
  { op: 'expect', signal: 'ruler', value: true },

  // ── Climb: the STRETCH GOAL box at ~1 m against the upper walk.
  { op: 'walkTo', to: [5, -24.8], tol: 0.1 },
  { op: 'lookAt', target: stretch.pos },
  { op: 'grab', expect: 'stretch' },
  { op: 'walkTo', to: [5, -28.0], tol: 0.1 },
  { op: 'lookAt', target: [5, L1 + 0.5, -31.5] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 1.8 },
  { op: 'expect', heldScaleMax: 2.3 },
  { op: 'drop' },
  { op: 'wait', steps: 40 },
  { op: 'walkTo', to: [5, -33.2], tol: 0.3, jump: true },

  // ── Bridge: the Big Ruler, turned lengthwise, across the chasm.
  { op: 'walkTo', to: [-6, -34.0], tol: 0.1 },
  { op: 'lookAt', target: ruler.pos },
  { op: 'grab', expect: 'ruler' },
  { op: 'rotate', steps: 6 },
  { op: 'walkTo', to: [-3.0, -35.2], tol: 0.1 },
  { op: 'look', yaw: 0, pitch: -12 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 4 },
  { op: 'shot', name: '06-ruler-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 90 },
  { op: 'shot', name: '07-bridge' },
  { op: 'walkTo', to: [-1.8, -33.2], tol: 0.25 },
  { op: 'walkTo', to: [-3.05, -33.2], tol: 0.15 },
  { op: 'walkTo', to: [-3.05, -42.6], tol: 0.3, jump: true },

  // ── War Room: an MVP through the hatch.
  { op: 'walkTo', to: [1.5, -44.0], tol: 0.1 },
  { op: 'lookAt', target: mvp.pos },
  { op: 'grab', expect: 'mvp' },
  { op: 'walkTo', to: [HATCH.at, -42.8], tol: 0.1 },
  { op: 'lookAt', target: [HATCH.at, L3 + 1.6, -49.8] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 4.3 },
  { op: 'shot', name: '08-mvp-through-hatch' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'warroom', value: true },

  // ── Up the rooftop ramp.
  { op: 'walkTo', to: [0.4, -48.8], tol: 0.25 },
  { op: 'walkTo', to: [-1.2, -48.8], tol: 0.25 },
  { op: 'walkTo', to: [-10.2, -48.8], tol: 0.3 },
  { op: 'walkTo', to: [-10.2, -46.5], tol: 0.3 },
  { op: 'look', yaw: -70, pitch: 2 },
  { op: 'shot', name: '09-rooftop' },

  // ── The CEO's duck: grow it once (a desk grab can only make it ~1 t), then grab it again up close
  //    (grab ratio ×6) and grow it again: a 9 m, 70-tonne duck for the Board.
  { op: 'walkTo', to: [-7.6, -46.4], tol: 0.25 },
  { op: 'walkTo', to: [-7.6, -43.4], tol: 0.25 },
  { op: 'walkTo', to: [-9.6, -43.5], tol: 0.1 },
  { op: 'lookAt', target: duck.pos },
  { op: 'grab', expect: 'duck' },
  { op: 'shot', name: '10-duck-held-near' },
  { op: 'lookAt', target: [5.8, 13.8, -44] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 8 },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'board', value: false },
  { op: 'walkTo', to: [-5.2, -43.5], tol: 0.3 },
  { op: 'walkTo', to: [-5.2, -49.2], tol: 0.3 },
  { op: 'walkTo', to: [5.6, -49.2], tol: 0.3 },
  { op: 'walkTo', to: [5.95, -45.6], tol: 0.1 },
  { op: 'lookAt', target: [5.95, 13.1, -44] },
  { op: 'grab', expect: 'duck' },
  { op: 'rotate', steps: -3 },
  { op: 'lookAt', target: [0, 17, -44] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 40 },
  { op: 'shot', name: '11-scope-creep' },
  { op: 'drop' },
  { op: 'wait', steps: 80 },
  { op: 'expect', signal: 'board', value: true },

  // ── NEXT SPRINT.
  { op: 'walkTo', to: [7.0, -44], tol: 0.25 },
  { op: 'look', yaw: 90, pitch: 30 },
  { op: 'shot', name: '12-board-approves' },
  { op: 'walkTo', to: [8.3, -44], tol: 0.25 },
  { op: 'walkTo', to: [9.6, -44], tol: 0.3 },
];
