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
import type { DecorDef, DecorKind, ElementDef, LevelDef, PropDef, SolidDef, SolveStep, Txt, Vec3 } from '../types';
import {
  againstWall, box, boxFromTo, decor, doorFor, doorInWall, exitAt, floor, onTop, plate, prop, ramp, room, wall, wallDecor, wallSign,
  type RoomSpec,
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

// ───────────────────────────── furniture & set dressing helpers ─────────────────────────────
// Furniture keeps its original box colliders (hidden) and is drawn by detailed decor models fitted to
// the same boxes; planters keep their (visible) concrete boxes and get real foliage sunk into them.
// Everything in DECOR is visual only (nothing collides). See the DECOR section for what stays clear.
const DECOR: DecorDef[] = [];

/**
 * Keep a furniture cluster's boxes as (hidden) colliders and draw ONE decor model fitted to their
 * bounding box instead. Decor sizes are given before rotY, so ±90° swaps the x/z extents.
 */
function furnish(boxes: SolidDef[], kind: DecorKind, rotY = 0, opts: { variant?: number; color?: string; label?: Txt } = {}): SolidDef[] {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.pos[i] - b.size[i] / 2);
      max[i] = Math.max(max[i], b.pos[i] + b.size[i] / 2);
    }
  }
  const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
  const turned = Math.abs((Math.abs(rotY) % 180) - 90) < 1e-6;
  DECOR.push(decor(kind, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], {
    size: turned ? [sz, sy, sx] : [sx, sy, sz], rotY, variant: opts.variant, color: opts.color, label: opts.label, onFloor: false,
  }));
  return boxes.map((b) => ({ ...b, visible: false }));
}

/** Snake-plant trough sunk into a concrete planter box whose top is at `top` (rim 2 cm proud). */
function sunkPlanter(x: number, z: number, top: number, w: number, d: number, h: number, variant = 2): DecorDef {
  const ph = Math.min(h * 0.45, 0.5); // trough height of the planter model
  return decor('planter', [x, top + 0.02 - ph, z], { size: [w, h, d], variant, onFloor: true });
}

/** Fiddle-leaf fig whose pot is sunk into a planter box (pot rim 3 cm above `top`). */
function sunkTree(x: number, z: number, top: number, spread: number, h: number, variant: number): DecorDef {
  const r = Math.min((spread / 2) * 0.55, 0.26);
  const ph = Math.min(h * 0.26, r * 1.6); // pot height of the tallPlant model
  return decor('tallPlant', [x, top + 0.03 - ph, z], { size: [spread, h, spread], variant, onFloor: true });
}

/** Atrium tree: the concrete planter (collides, visible) + its trunk collider (hidden), foliage as decor. */
function tree(x: number, z: number, y = 0): SolidDef[] {
  const top = y + 0.8;
  DECOR.push(
    sunkPlanter(x, z, top, 1.2, 1.2, 0.95),
    sunkTree(x - 0.22, z - 0.18, top, 2.3, y + 5.2 - top, 2),
    sunkTree(x + 0.3, z - 0.05, top, 1.8, y + 4.0 - top, 0),
    sunkTree(x - 0.1, z + 0.36, top, 1.6, y + 3.1 - top, 1),
  );
  return [
    box([x, y + 0.4, z], [1.3, 0.8, 1.3], 'concrete'),
    box([x, y + 2.1, z], [0.22, 2.6, 0.22], 'wood', { visible: false }),
  ];
}

/** Concrete planter box (collides) planted with a snake-plant trough (+ an optional fig). */
function planter(x: number, z: number, y: number, w = 1.6, d = 0.7, fig = false): SolidDef[] {
  const top = y + 0.6;
  DECOR.push(sunkPlanter(x, z, top, w - 0.1, d - 0.1, fig ? 0.9 : 1.25));
  if (fig) DECOR.push(sunkTree(x, z, top, Math.min(w, d) + 0.5, 2.1, 1));
  return [box([x, y + 0.3, z], [w, 0.6, d], 'concrete')];
}

/** Workstation: the old metal base + wood top (still colliding, hidden) drawn as a desk decor. */
function desk(x: number, z: number, y: number, w = 1.6, d = 0.8, rotY = 0, variant = 0): SolidDef[] {
  return furnish([
    box([x, y + 0.36, z], [w - 0.2, 0.72, d - 0.2], 'metal'),
    box([x, y + 0.735, z], [w, 0.03, d], 'wood'),
  ], 'desk', rotY, { variant });
}

/**
 * Monitors, chair, lamp and clutter for a desk at (x, z) on floor `y` (like builders.deskSet, minus
 * the desk). rotY 0: the sitter faces −Z (chair on the +Z side).
 */
function workstation(x: number, z: number, y: number, rotY: number, v: number, opts: { w?: number; monitors?: 0 | 1 | 2; label?: Txt } = {}): DecorDef[] {
  const W = opts.w ?? 1.6;
  const c = Math.cos((rotY * Math.PI) / 180), s = Math.sin((rotY * Math.PI) / 180);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const top = y + 0.75;
  const out: DecorDef[] = [];
  const [cx, cz] = at(-0.05, 0.62);
  out.push(decor('officeChair', [cx, y, cz], { rotY: rotY + 180 + ((v * 23) % 30) - 15, variant: v }));
  const n = opts.monitors ?? 2;
  for (let i = 0; i < n; i++) {
    const [mx, mz] = at(n === 1 ? -0.05 : i === 0 ? -0.36 : 0.26, -0.18);
    out.push(decor('monitor', [mx, top, mz], { rotY: rotY + (n === 2 ? (i === 0 ? 8 : -8) : 0), variant: v + i, label: i === 0 ? opts.label : undefined, onFloor: true }));
  }
  const [lx, lz] = at(W / 2 - 0.16, -0.2);
  out.push(decor('deskLamp', [lx, top, lz], { rotY: rotY - 25, variant: v, onFloor: true }));
  const [kx, kz] = at(-W / 2 + 0.3, 0.1);
  out.push(decor('deskClutter', [kx, top, kz], { rotY: rotY + 10, variant: v, onFloor: true }));
  return out;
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
  // reception desk (east, facing the room), sofa + console table (west): all well clear of the high
  // laser; drawn as decor over their original colliders
  ...furnish([
    boxFromTo([7.0, 0, -2.6], [10.2, 1.02, -1.2], 'wallAccent'),
    boxFromTo([6.9, 1.02, -2.7], [10.3, 1.08, -1.1], 'wood'),
  ], 'reception', 180, { variant: 0 }),
  ...furnish([
    boxFromTo([-10.4, 0, -2.4], [-7.4, 0.45, -1.0], 'carpetDark'),
    boxFromTo([-10.4, 0.45, -1.2], [-7.4, 1.0, -1.0], 'carpetDark'),
  ], 'sofa', 180, { variant: 1 }),
  ...furnish([box([-8.9, 0.2, -0.3], [1.0, 0.4, 0.5], 'wood')], 'coffeeTable', 180, { variant: 1 }),
  ...planter(-10.2, -11.2, 0, 1.2, 1.2, true),
  ...planter(10.2, -11.2, 0, 1.2, 1.2, true),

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
  ...furnish([boxFromTo([-9.6, 0, -13.6], [-7.0, 0.45, -13.0], 'wood')], 'bench', 0, { variant: 0 }), // benches
  ...furnish([boxFromTo([7.0, 0, -13.6], [9.6, 0.45, -13.0], 'wood')], 'bench', 0, { variant: 0 }),

  // ── L1 mezzanine (facade block + carpet), railing with a gap for the escalator
  boxFromTo([-AX, 0, -32], [AX, L1 - 0.05, -22], 'wallAccent'),
  boxFromTo([-AX, L1 - 0.05, -32], [AX, L1, -22], 'carpet'),
  boxFromTo([-AX, L1, -22.06], [-1.62, L1 + 1.1, -22.0], 'glass'),
  boxFromTo([1.62, L1, -22.06], [AX, L1 + 1.1, -22.0], 'glass'),
  box([-6.3, L1 + 1.12, -22.03], [9.4, 0.05, 0.08], 'metal', { collide: false }),
  box([6.3, L1 + 1.12, -22.03], [9.4, 0.05, 0.08], 'metal', { collide: false }),
  ...desk(-8.0, -24.2, L1, 1.6, 0.8, 0, 0),
  ...desk(-8.0, -25.6, L1, 1.6, 0.8, 180, 2),
  ...desk(8.4, -23.6, L1, 1.6, 0.8, 180, 1),
  ...planter(-10.2, -27.6, L1, 1.2, 1.2, true),
  ...planter(10.2, -23.4, L1, 1.2, 1.2, true),

  // ── L2 upper walk (2.1 m above L1), hazard edge over the chasm, the ruler's workbench
  // (the chasm-facing strip is bare concrete, so the drop reads as a deep shaft, not a teal floor)
  boxFromTo([-AX, BOTTOM, CHASM.z1], [AX, L2 - 0.05, CHASM.z1 + 0.4], 'concrete'),
  boxFromTo([-AX, BOTTOM, CHASM.z1 + 0.4], [AX, L2 - 0.05, -32], 'wallAccent'),
  boxFromTo([-AX, L2 - 0.05, CHASM.z1], [AX, L2, -32], 'carpetDark'),
  boxFromTo([-AX, L2, CHASM.z1], [AX, L2 + 0.008, CHASM.z1 + 0.14], 'hazard', { collide: false }),
  // the ruler's work table (walnut, its modesty panel carries the label); nothing stands on its top
  ...furnish([boxFromTo([-8.1, L2, -35.6], [-3.9, BENCH_TOP, -34.4], 'wood')], 'desk', 180, { variant: 1 }),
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
  // luminaires under the deck: no daylight gets this far in
  ...[[-7.6, -42.6], [-2.4, -44.4], [2.6, -44.4], [6.6, -42.4], [6.3, -47], [9.3, -47]]
    .map(([x, z]) => box([x, DECK_SOFFIT - 0.02, z], [1.6, 0.04, 0.5], 'lightPanel', { collide: false })),
  ...desk(1.5, -45.1, L3, 1.8, 0.9, 180, 2),
  ...planter(-10.2, -42.2, L3, 1.2, 1.2, true),

  // War Room: sealed glass closet, a hatch in its south pane, corner posts
  ...wall([WAR.x0, WAR.z1], [WAR.x1, WAR.z1], {
    height: DECK_SOFFIT - L3, y: L3, thickness: 0.06, material: 'glass',
    openings: [{ at: HATCH.at, width: HATCH.width, sill: HATCH.sill, height: HATCH.height }],
  }),
  boxFromTo([WAR.x0 - 0.06, L3, WAR.z0], [WAR.x0, DECK_SOFFIT, WAR.z1], 'glass'),
  box([WAR.x0, (L3 + DECK_SOFFIT) / 2, WAR.z1], [0.14, DECK_SOFFIT - L3, 0.14], 'metal'),
  box([HATCH.at, L3 + HATCH.sill - 0.03, WAR.z1 + 0.08], [HATCH.width + 0.2, 0.06, 0.24], 'metal'),  // hatch shelf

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
  // CEO's desk with the duck (walnut executive desk; the sitter's side faces north)
  ...furnish([
    boxFromTo([-10.6, DECK, -45.2], [-8.6, DECK + 0.72, -44.2], 'trim'),
    boxFromTo([-10.7, DECK + 0.72, -45.3], [-8.5, DECK + 0.75, -44.1], 'wood'),
  ], 'desk', 180, { variant: 1 }),
  ...planter(-6.5, -33.0, DECK, 2.4, 0.9),
  ...planter(4.8, -33.0, DECK, 2.4, 0.9),
  ...planter(-9.8, -36.5, DECK, 1.2, 1.2, true),
  // elevator shaft (up to the roof): door in its west wall
  ...wall([SHAFT.x0, SHAFT.z0], [SHAFT.x0, SHAFT.z1], {
    height: ROOF_Y - DECK, y: DECK, material: 'wallAccent', openings: [SHAFT_DOOR],
  }),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z0 - 0.2], [SHAFT.x1, ROOF_Y, SHAFT.z0], 'wallAccent'),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z1], [SHAFT.x1, ROOF_Y, SHAFT.z1 + 0.2], 'wallAccent'),
];

// ───────────────────────────── set dressing (visual only) ─────────────────────────────
// Nothing here collides. Kept clear: both laser lines and the reception floor where the box grows
// (x −4…4, z −3…−11), the route to the gate and up the escalator, the illusion's view from the eye
// marker toward the ruler's bench (and the shard fan above L1), the STRETCH GOAL drop by L2's face
// (x ≈ 5), the ruler's table top, the bridge landing on L3, the hatch line of sight, the dais and
// ~6 m around it (the duck grows to 9–12 m there), the duck's first landing east of the dais and the
// north walkway behind it.
const ATRIUM = { x0: -AX, z0: -22, x1: AX, z1: -12.2 };        // A0; its north "wall" is the L1 facade
const L1R = { x0: -AX, z0: -32, x1: AX, z1: -22, y: L1 };
const L2R = { x0: -AX, z0: CHASM.z1, x1: AX, z1: -32, y: L2 };
const L3R = { x0: -AX, z0: -50, x1: AX, z1: CHASM.z0, y: L3 };
const DECKR = { x0: -AX, z0: -50, x1: AX, z1: DECK_EDGE, y: DECK };
/** Table tops (world-aligned boxes) for `onTop`. */
const DESK3 = { pos: [1.5, L3 + 0.375, -45.1] as Vec3, size: [1.8, 0.75, 0.9] as Vec3 };
const CEO_DESK = { pos: [-9.6, DECK + 0.375, -44.7] as Vec3, size: [2.2, 0.75, 1.2] as Vec3 };

DECOR.push(
  // ── Reception: rugs, the waiting corner, the receptionist's chair, pendants over the desk, art.
  decor('rug', [0, 0, -1.55], { size: [9.0, 0.012, 2.5], variant: 0 }),
  decor('rug', [-8.9, 0, -2.4], { size: [3.6, 0.012, 2.1], variant: 3 }),
  decor('coffeeTable', [-8.9, 0, -2.95], { size: [1.2, 0.42, 0.6], variant: 0 }),
  decor('armchair', [-6.55, 0, -2.0], { rotY: -105, variant: 3 }),
  decor('floorLamp', [-10.62, 0, -0.55], { variant: 0 }),
  decor('officeChair', [8.4, 0, -0.5], { rotY: 192, variant: 1 }),
  ...[7.5, 8.6, 9.7].map((x) => decor('pendantLamp', [x, RC_H - 2.6, -1.9], { size: [0.42, 5.2, 0.42], variant: 2 })),
  // world clocks (all showing the same time: the offices are aligned)
  ...[-3.6, -1.2, 1.2, 3.6].map((x) => wallDecor(RC, 's', 'wallClock', x, 5.0, { size: [0.8, 0.8, 0.07], variant: 1 })),
  wallDecor(RC, 's', 'pictureFrame', -8.9, 2.55, {
    size: [2.4, 1.5, 0.05], variant: 2, label: { en: 'Untitled (Q3 Roadmap)', ko: '무제 (3분기 로드맵)' },
  }),
  wallDecor(RC, 's', 'pictureFrame', 8.6, 3.5, { size: [2.0, 1.3, 0.05], variant: 0 }),
  wallDecor(RC, 'w', 'fireExtinguisher', -5.3, 0.31, { size: [0.24, 0.62, 0.24] }),
  decor('tallPlant', [10.5, 0, -5.8], { size: [0.8, 2.0, 0.8], variant: 1 }),
  ...[-6.5, 6.5].map((x) => decor('bench', [x, 0, -11.4], { size: [2.4, 0.45, 0.5], variant: 1 })),

  // ── Atrium floor: snacks under THE FINAL SPRINT, plants at the escalator's foot, statement pendants
  //    hanging from the roof beams.
  againstWall(ATRIUM, 'n', 'vendingMachine', -9.6, { variant: 0 }),
  againstWall(ATRIUM, 'n', 'vendingMachine', -8.5, { variant: 1 }),
  againstWall(ATRIUM, 'n', 'trashBin', -7.7, { size: [0.36, 0.6, 0.36], variant: 0 }),
  ...[-2.6, 2.6].map((x, i) => decor('tallPlant', [x, 0, -13.75], { size: [0.8, 1.9, 0.8], variant: i })),
  againstWall(ATRIUM, 'w', 'planter', -19.0, { size: [3.2, 1.2, 0.6], variant: 2 }),
  againstWall(ATRIUM, 'e', 'planter', -19.0, { size: [3.2, 1.2, 0.6], variant: 2 }),
  ...[[-5.5, -18], [5.5, -18], [0, -26]].map(([x, z], i) => decor('pendantLamp', [x, ROOF_Y - 0.6 - 4, z], { size: [1.4, 8, 1.4], variant: i === 2 ? 0 : 2 })),

  // ── L1: two face-to-face workstations + storage on the west side, a breakout lounge and snacks on
  //    the east side (away from the STRETCH GOAL box and its spot under L2's lip at x ≈ 5).
  ...workstation(-8.0, -24.2, L1, 0, 0, { label: { en: 'FINAL SPRINT · day 47', ko: '마지막 스프린트 · 47일차' } }),
  ...workstation(-8.0, -25.6, L1, 180, 2),
  ...workstation(8.4, -23.6, L1, 180, 1, { monitors: 1 }),
  againstWall(L1R, 'w', 'bookshelf', -24.4, { variant: 0 }),
  againstWall(L1R, 'w', 'bookshelf', -25.35, { variant: 0 }),
  againstWall(L1R, 'w', 'filingCabinet', -23.3, { variant: 1 }),
  wallDecor(L1R, 'w', 'wallClock', -24.9, L1 + 2.45, { size: [0.42, 0.42, 0.06], variant: 0 }),
  decor('rug', [9.3, L1, -28.6], { size: [3.0, 0.012, 2.6], rotY: 90, variant: 1 }),
  decor('sofa', [10.52, L1, -28.6], { size: [2.0, 0.82, 0.9], rotY: -90, variant: 3 }),
  decor('coffeeTable', [9.35, L1, -28.6], { size: [1.1, 0.42, 0.6], rotY: 90, variant: 2 }),
  decor('armchair', [8.1, L1, -27.95], { rotY: 105, variant: 1 }),
  decor('armchair', [8.1, L1, -29.25], { rotY: 75, variant: 1 }),
  decor('floorLamp', [10.65, L1, -27.2], { variant: 1 }),
  againstWall(L1R, 'n', 'vendingMachine', 9.6, { variant: 1 }),
  againstWall(L1R, 'n', 'waterCooler', 8.75, { variant: 0 }),
  againstWall(L1R, 'n', 'trashBin', 8.25, { size: [0.34, 0.56, 0.34], variant: 1 }),

  // ── L2: a duct run under the deck, tool wall + storage at both ends (the ruler's table stays bare).
  decor('ductPipe', [0, DECK_SOFFIT - 0.35, -34.3], { size: [2 * AX, 0.7, 0.5], variant: 0 }),
  againstWall(L2R, 'w', 'workbench', -34.6, { size: [1.8, 0.9, 0.75], variant: 1 }),
  wallDecor(L2R, 'w', 'toolPegboard', -34.6, L2 + 1.55, { size: [1.4, 0.9, 0.06], variant: 0 }),
  againstWall(L2R, 'e', 'shelfUnit', -34.0, { size: [1.4, 1.8, 0.5], variant: 1 }),
  decor('pallet', [9.5, L2, -35.35], { size: [1.2, 0.144, 1.0], variant: 0 }),
  decor('boxStack', [9.5, L2 + 0.144, -35.35], { size: [1.0, 1.0, 0.8], variant: 1 }),
  decor('trolley', [8.4, L2, -33.3], { rotY: -25, variant: 0 }),

  // ── L3: the hot desk with the MVP (its top stays clear around the MVP), a kitchenette and an
  //    agile pod on the west side, the War Room's status screen.
  onTop('monitor', DESK3, -0.6, -0.27, { rotY: 180, variant: 2 }),
  onTop('deskLamp', DESK3, 0.68, -0.22, { rotY: 200, variant: 1 }),
  onTop('paperStack', DESK3, 0.62, 0.2, { rotY: 8, variant: 0 }),
  decor('officeChair', [1.45, L3, -45.75], { rotY: 6, variant: 1 }),
  againstWall(L3R, 'w', 'counter', -45.6, { size: [2.4, 0.92, 0.65], variant: 1 }),
  decor('coffeeMachine', [-10.62, L3 + 0.92, -46.45], { rotY: 90, variant: 1 }),
  againstWall(L3R, 'w', 'fridge', -43.75, { variant: 0 }),
  decor('meetingTable', [-7.0, L3, -44.6], { size: [1.8, 0.75, 1.0], variant: 2 }),
  decor('officeChair', [-7.5, L3, -43.85], { rotY: 168, variant: 2 }),
  decor('officeChair', [-6.45, L3, -43.9], { rotY: 196, variant: 0 }),
  decor('officeChair', [-7.0, L3, -45.4], { rotY: -8, variant: 1 }),
  decor('whiteboardStand', [-5.0, L3, -46.6], { rotY: -30, variant: 0 }),
  decor('pendantLamp', [-7.0, DECK_SOFFIT - 1.1, -44.6], { size: [0.6, 2.2, 0.6], variant: 2 }),
  decor('tvScreen', [8.0, 9.4, WAR.z0 + 0.03], { size: [3.2, 1.6, 0.06], variant: 1, label: { en: 'STATUS: FINE', ko: '상태: 괜찮음' } }),

  // ── Rooftop: the CEO's corner (desk set, rug, chair, a sofa by the west window), a lounge facing
  //    the view over the atrium, the Board's portraits.
  decor('rug', [-9.25, DECK, -44.8], { size: [3.3, 0.012, 2.8], variant: 0 }),
  onTop('monitor', CEO_DESK, -0.68, -0.35, { rotY: 170, variant: 3 }),
  onTop('laptop', CEO_DESK, -0.6, 0.12, { rotY: 200, variant: 0 }),
  onTop('deskLamp', CEO_DESK, 0.82, -0.36, { rotY: 160, variant: 0 }),
  onTop('paperStack', CEO_DESK, 0.75, 0.2, { rotY: -6, variant: 1 }),
  decor('officeChair', [-9.6, DECK, -45.62], { size: [0.72, 1.25, 0.72], rotY: 4, color: '#2b2b30', variant: 0 }),
  decor('floorLamp', [-10.75, DECK, -43.4], { variant: 0 }),
  decor('rug', [-9.3, DECK, -40.0], { size: [3.2, 0.012, 2.8], rotY: 90, variant: 1 }),
  decor('sofa', [-10.52, DECK, -40.0], { size: [2.2, 0.82, 0.9], rotY: 90, variant: 3 }),
  decor('coffeeTable', [-9.35, DECK, -40.0], { size: [1.1, 0.42, 0.6], rotY: 90, variant: 1 }),
  decor('armchair', [-8.0, DECK, -40.0], { rotY: -90, variant: 3 }),
  decor('rug', [-0.8, DECK, -34.1], { size: [5.0, 0.012, 2.7], variant: 2 }),
  decor('sofa', [-0.8, DECK, -34.8], { size: [2.2, 0.82, 0.9], variant: 1 }),
  decor('coffeeTable', [-0.8, DECK, -33.75], { size: [1.1, 0.42, 0.6], variant: 1 }),
  decor('armchair', [-2.85, DECK, -33.95], { rotY: 70, variant: 1 }),
  decor('armchair', [1.25, DECK, -33.95], { rotY: -70, variant: 1 }),
  decor('floorLamp', [-3.3, DECK, -35.1], { variant: 1 }),
  ...[
    { en: 'Chair of the Board', ko: '이사회 의장' },
    { en: 'Board member', ko: '이사' },
    { en: 'Board member (remote)', ko: '이사 (원격)' },
  ].map((label, i) => wallDecor(DECKR, 'n', 'pictureFrame', 2.5 + i * 1.3, DECK + 2.2, { size: [1.0, 1.3, 0.05], variant: i, label })),
);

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
  // on the reception desk's slatted front (it faces the room), under its logo plate
  { type: 'sign', pos: [8.6, 0.3, -2.47], rotY: 180, size: [2.0, 0.36], text: { en: 'RECEPTION', ko: '안내 데스크' }, style: 'label' },
  wallSign(RC, 's', 0, 3.2, [3.2, 0.7], {
    en: 'Last ticket of the backlog. Probably.',
    ko: '백로그의 마지막 티켓입니다. 아마도요.',
  }, 'label'),
  // under the world clocks
  wallSign(RC, 's', -3.6, 4.3, [1.2, 0.28], { en: 'NEW YORK', ko: '뉴욕' }, 'label'),
  wallSign(RC, 's', -1.2, 4.3, [1.2, 0.28], { en: 'LONDON', ko: '런던' }, 'label'),
  wallSign(RC, 's', 1.2, 4.3, [1.2, 0.28], { en: 'SEOUL', ko: '서울' }, 'label'),
  wallSign(RC, 's', 3.6, 4.3, [1.2, 0.28], { en: 'HERE (aligned)', ko: '여기 (정렬됨)' }, 'label'),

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
  // on the work table's modesty panel
  { type: 'sign', pos: [-6, L2 + 0.68, -34.45], rotY: 0, size: [2.2, 0.32], text: { en: 'THE BIG RULER · measures gaps', ko: '큰 자 · 틈을 재는 도구' }, style: 'label' },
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
  // on the desk's modesty panel
  { type: 'sign', pos: [-9.6, DECK + 0.54, -44.15], rotY: 0, size: [2.0, 0.3], text: { en: "CEO'S DUCK · DO NOT ENLARGE", ko: 'CEO의 오리 · 절대 키우지 마시오' }, style: 'label' },
  { type: 'sign', pos: [-1.0, DECK + 2.4, -49.97], rotY: 0, size: [3.2, 1.7], text: {
    en: 'THE BOARD wants 50 000 kg of results by EOD.\n\nScope creep is iterative:\ngrow it, grab it again, grow it more.',
    ko: '이사회는 오늘 안에 성과 50,000kg을 원합니다.\n\n스코프 크립은 점진적입니다:\n키우고, 다시 집고, 더 키우세요.',
  }, style: 'memo' },
  // the Board's backdrop: one big neon over the dais so the finale's 10 m wall isn't a blank field
  // (on the north wall, behind where the grown duck ends up — it frames the duck, never blocks it)
  { type: 'sign', pos: [-1.0, DECK + 6.4, -49.9], rotY: 0, size: [7.2, 1.7], text: { en: '[pink]THE BOARD', ko: '[pink]이사회' }, style: 'neon' },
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
  // warm practical over the L1 workstations
  { type: 'light', pos: [-8.0, L1 + 2.7, -24.9], color: '#ffe2b8', intensity: 6, distance: 7 },

  // furniture & set dressing (visual only)
  ...DECOR,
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
