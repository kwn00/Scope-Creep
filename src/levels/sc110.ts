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
 *
 * Look (docs/ART_BIBLE.md): the finale is one garden on five terraces under a white gridshell. The sun stands in the south-south-west, comes
 * in through the great south window and the roof and throws the net of the lattice, the giant mobile and its duck onto the mezzanine,
 * the deck and the wall of the Board. Every brass line in every floor runs to the same point: the lift. Under the deck it is the other way
 * round: board-marked concrete, and pools of light that lead from the ruler over the pit to the wall that is 99 % done, the war room and
 * the daylight that falls down the ramp.
 *   colliders   unchanged; furniture boxes are hidden and drawn by models (`furnish`), the ramp by the escalator (landmark 1102)
 *   the rest    decor without colliders, `visual.arch`, `visual.lights`. Kept clear: both laser lines and the reception floor where the box
 *               grows (x −4…4, z −3…−11), the route to the gate and up the escalator, the view from the eye marker to the ruler's bench and
 *               the shards above L1, the STRETCH GOAL drop by L2's face (x ≈ 5), the bench top, the bridge landing on L3, the line of
 *               sight through the hatch, the dais and 6 m around it up to 13 m above the deck (the duck), its first landing east of the dais
 *   landmarks   tools/blender/landmarks/l110.py; 1100 (mobile), 1101 (roof) and 1102 (escalator) are drawn in the coordinates of this file
 */
import type { ArchDef, DecorDef, DecorKind, ElementDef, Finish, LevelDef, PropDef, SolidDef, SolveStep, Txt, Vec3, VisualDef } from '../types';
import { arch, ArchRoom, archRoom, lettering, run } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, doorInWall, exitAt, floor, onFloor, onTop, plate, prop, ramp, room, wall, wallDecor, wallSign,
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
const PIT_VOID = -126;
const BACKSTOP = 0.35;  // props-only strip on L3's edge (see below)
/** Headroom under the edge beam over the chasm: walkable on a bridge, too low for a jump to carry. */
const CHASM_HEAD = 2.7;

/** Reception (start): a tall lobby whose north wall is glass, so the whole climb is on show. */
const RC_H = 9;
const RC: RoomSpec = {
  x0: -AX, z0: -12, x1: AX, z1: 0, height: RC_H,
  floor: 'wall', ceiling: 'wall', lights: false,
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
/** Ceiling of the room in the shaft (seen only: the colliders go up to the roof). */
const LID = DECK + 4.1;

// ───────────────────────────── props ─────────────────────────────
const crate = prop('crate', 'crate', -1.8, LOW_Z, { scale: 2, rotY: 12, label: { en: 'MISSION CRITICAL', ko: '최우선 과제' } });
const stretch = prop('stretch', 'crate', 5, -26, { y: L1, rotY: -10, label: { en: 'STRETCH GOAL', ko: '스트레치 목표' } });
const mvp = prop('mvp', 'mvp', 1.5, -45.1, { y: L3 + 0.75, rotY: 15, label: 'MVP' });
const mvp2 = prop('mvp2', 'mvp', -0.4, -45.4, { y: L3, rotY: -20, label: 'MVP v2' });
const duck = prop('duck', 'duck', -9.6, -44.7, { y: DECK + 0.75, rotY: -60 });

const BENCH_TOP = L2 + 0.9;
const ruler: PropDef = prop('ruler', 'plank', -6, -35.0, { y: BENCH_TOP, scale: 3, rotY: 0 });
const EYE: Vec3 = [-3, L1 + 1.6, -25];

// ───────────────────────────── palette ─────────────────────────────
// White steel, pale stone, oak and leaves; teal and coral only where something is meant.

const WHITE = 'paint#e9e2d3' as const, OAK = 'oak#e9eef2' as const, BRONZE = 'paint#2b2723' as const, BRASS = 'brass' as const, LINE = 'brass#b89a6c' as const;
const CORD = 'paint#18181a' as const;
const TEAL = '#1f7a74', CORAL = '#e0694f', INK = '#1d2426';
const STONE: Finish = { name: 'limestone', tint: '#edf0ef' };       // walls: ashlar
const PAVING: Finish = { name: 'limestone', tint: '#b9bbb6' };      // floors in the sun
const PAVING_DK: Finish = { name: 'limestone', tint: '#aba89f' };   // reception
const SLATE: Finish = { name: 'limestone', tint: '#a8a59c' };       // under the deck, where the lamps draw pools
const DAIS_STONE: Finish = { name: 'limestone', tint: '#c9cbc8' };
const CONCRETE: Finish = { name: 'boardConcrete', tint: '#ece9e1' };   // terraces and planters in daylight, with the marks of the shuttering
const UNDERCROFT: Finish = { name: 'boardConcrete', tint: '#dfe5e8' }; // the same under the deck, where lamps are warm: cooler, or it reads as timber beside the oak
const RENDER: Finish = { name: 'plaster', tint: '#bdb8aa' };        // the walls high up: a stop below the white steel, so that its shadows show on them
const NIGHT: Finish = { name: 'plaster', tint: '#26343c' };         // war room
const MARBLE: Finish = { name: 'marbleGreen', scale: 1.8, tint: '#dce6e0' };
const BOARDS: Finish = { name: 'oakPlank', turn: 90, tint: '#d3c4ad' };  // slats that people walk along: flat fronts keep the exact light
const RAIL: Finish = { name: 'oakPlank', tint: '#e3d3bb' };
const LODEN: Finish = { name: 'plaster', tint: '#1d3a33' };         // the wall of the last per cent
const DECKING: Finish = { name: 'oakPlank', tint: '#c9c9c4' };

const TREAD: Finish = { name: 'corrugated', tint: '#aeb4b6', scale: 0.34 };   // grooved steps of the escalator
/** Steps of the escalator: 22 over the length and height of its ramp. */
const ESC = { n: 22, run: 8.6 / 22, rise: L1 / 22 };

const NC = { collide: false } as const;

// ───────────────────────────── furniture & set dressing helpers ─────────────────────────────
// Furniture keeps its original box colliders (hidden) and is drawn by decor models fitted to the same boxes.
const DECOR: DecorDef[] = [];

/** Keep a cluster of boxes as (hidden) colliders and draw one model fitted to their bounds. Sizes are given before rotY. */
function furnish(boxes: SolidDef[], kind: DecorKind, rotY = 0, opts: { variant?: number; color?: string; label?: Txt; grow?: Vec3 } = {}): SolidDef[] {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.pos[i] - b.size[i] / 2);
      max[i] = Math.max(max[i], b.pos[i] + b.size[i] / 2);
    }
  }
  const g = opts.grow ?? [0, 0, 0];
  const sx = max[0] - min[0] + g[0], sy = max[1] - min[1] + g[1], sz = max[2] - min[2] + g[2];
  const turned = Math.abs((Math.abs(rotY) % 180) - 90) < 1e-6;
  DECOR.push(decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], {
    size: turned ? [sz, sy, sx] : [sx, sy, sz], rotY, variant: opts.variant, color: opts.color, label: opts.label, onFloor: true,
  }));
  return boxes.map((b) => ({ ...b, visible: false }));
}

/** Every work of art in the building has the same title (and every further caption would be a draw call). */
const UNTITLED: Txt = { en: 'Untitled (Q3 Roadmap)', ko: '무제 (3분기 로드맵)' };
/** The memos that carry a hint are one sheet, taped at its corners: sheets joined to a poster have seams through the words. */
const PAPER = { finish: 'letter', mount: 'tape' } as const;

/** One-off model of this level (tools/blender/landmarks/l110.py). */
const mark = (variant: number, pos: Vec3, size: Vec3, opts: { rotY?: number; color?: string; blocksPlayer?: boolean } = {}): DecorDef =>
  decor('landmark', pos, { variant, size, onFloor: false, ...opts });

/**
 * Hanging garden: a trough with plants on top and a cascade below. `rim` = height of the trough's edge, `fall` = how far it hangs down.
 * `rotY` turns its front (+z); (x, z) is the wall behind it.
 */
function garden(x: number, z: number, rim: number, w: number, fall: number, rotY: number, bloom = false, d = 0.8, color?: string): DecorDef {
  const H = Math.max(1.3, Math.min(fall + 0.62, fall / 0.76));
  const a = (rotY * Math.PI) / 180;
  return mark(bloom ? 1106 : 1105, [x + Math.sin(a) * d / 2, rim + (H - fall) - H / 2, z + Math.cos(a) * d / 2], [w, H, d], { rotY, color });
}

/** Masonry planter (collides, as before) filled with ground cover, ferns and grasses. */
function planter(x: number, z: number, y: number, w: number, d: number, h = 0.6, o: { bloom?: boolean; plants?: number; finish?: Finish } = {}): SolidDef[] {
  const top = y + h;
  DECOR.push(mark(o.bloom ? 1106 : 1105, [x, top + (o.plants ?? 0.7) / 2 - 0.006, z], [w, o.plants ?? 0.7, d]));
  return [box([x, y + h / 2, z], [w, h, d], 'wall', { finish: o.finish ?? CONCRETE })];
}

/** Atrium tree in its planter: trunk collider (hidden), a real tree and what grows at its foot. */
function tree(x: number, z: number, size: Vec3, rotY = 0): SolidDef[] {
  DECOR.push(mark(1108, [x, 0.8 + size[1] / 2, z], size, { rotY }));
  return [
    ...planter(x, z, 0, 1.3, 1.3, 0.8, { plants: 0.62, finish: STONE }),
    box([x, 2.1, z], [0.22, 2.6, 0.22], 'wood', { visible: false }),
  ];
}

/** Workstation: the old metal base + wood top (still colliding, hidden) drawn as a desk. */
function desk(x: number, z: number, y: number, w = 1.6, d = 0.8, rotY = 0, variant = 0): SolidDef[] {
  return furnish([
    box([x, y + 0.36, z], [w - 0.2, 0.72, d - 0.2], 'metal'),
    box([x, y + 0.735, z], [w, 0.03, d], 'wood'),
  ], 'desk', rotY, { variant });
}

/** Chair, screens, lamp and clutter for a desk at (x, z) on floor `y`. rotY 0: the sitter faces −z (chair on the +z side). */
function workstation(x: number, z: number, y: number, rotY: number, v: number, opts: { w?: number; monitors?: 0 | 1 | 2; label?: Txt; chair?: number | false; lamp?: string } = {}): DecorDef[] {
  const W = opts.w ?? 1.6;
  const c = Math.cos((rotY * Math.PI) / 180), s = Math.sin((rotY * Math.PI) / 180);
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const top = y + 0.75;
  const out: DecorDef[] = [];
  const [cx, cz] = at(-0.05, 0.62);
  if (opts.chair !== false) out.push(decor('officeChair', [cx, y, cz], { rotY: rotY + 180 + ((v * 23) % 30) - 15, variant: opts.chair ?? v }));
  const n = opts.monitors ?? 2;
  for (let i = 0; i < n; i++) {
    const [mx, mz] = at(n === 1 ? -0.05 : i === 0 ? -0.36 : 0.26, -0.18);
    out.push(decor('monitor', [mx, top, mz], { rotY: rotY + (n === 2 ? (i === 0 ? 8 : -8) : 0), variant: v + i, label: i === 0 ? opts.label : undefined, onFloor: true }));
  }
  const [lx, lz] = at(W / 2 - 0.16, -0.2);
  out.push(decor('deskLamp', [lx, top, lz], { rotY: rotY - 25, variant: v % 2 ? 0 : v, color: opts.lamp, onFloor: true }));
  const [kx, kz] = at(-W / 2 + 0.3, 0.1);
  out.push(decor('deskClutter', [kx, top, kz], { rotY: rotY + 10, variant: v ? 3 : 1, onFloor: true }));
  return out;
}

/** Vertical window on a side wall, over the whole height of a bay. */
const bay = (side: 'w' | 'e', z: number, w: number, y0: number, y1: number): SolidDef =>
  box([side === 'w' ? -AX + 0.012 : AX - 0.012, (y0 + y1) / 2, z], [0.02, y1 - y0, w], 'skyWindow', NC);

/** Where the ribs of the roof come down. The curtain wall of the deck stands under one of them. */
const RIBS = [-12.32, -17.16, -22.12, -27.08, -32.16, -36.53, -41.02, -45.51, -49.88];
/** Centres of the bays between them, from the reception to the far end. */
const BAY = RIBS.slice(1).map((z, i) => (z + RIBS[i]) / 2);

// ───────────────────────────── solids ─────────────────────────────
const solids: SolidDef[] = [
  // ── Reception
  ...room(RC),
  // four tall windows to the south: the sun crosses the floor to the gate
  ...[-8.3, -4.7, 4.7].map((x) => box([x, 4.05, -0.012], [2.5, 6.9, 0.02], 'skyWindow', NC)),
  // reception desk (east, facing the room), sofa + console table (west): all well clear of the high laser
  ...furnish([
    boxFromTo([7.0, 0, -2.6], [10.2, 1.02, -1.2], 'wallAccent'),
    boxFromTo([6.9, 1.02, -2.7], [10.3, 1.08, -1.1], 'wood'),
  ], 'reception', 180, { variant: 2 }),
  ...furnish([
    boxFromTo([-10.4, 0, -2.4], [-7.4, 0.45, -1.0], 'carpetDark'),
    boxFromTo([-10.4, 0.45, -1.2], [-7.4, 1.0, -1.0], 'carpetDark'),
  ], 'sofa', 180, { variant: 3, color: '#2f6152' }),
  ...furnish([box([-8.9, 0.2, -0.3], [1.0, 0.4, 0.5], 'wood')], 'coffeeTable', 180, { variant: 1 }),
  ...planter(-10.2, -11.2, 0, 1.2, 1.2, 0.6, { plants: 0.5, finish: MARBLE }),
  ...planter(10.2, -11.2, 0, 1.2, 1.2, 0.6, { plants: 0.5, finish: MARBLE }),

  // ── Atrium shell: walls (down into the chasm), the wall above reception, the glass roof (the steel under it is a model)
  boxFromTo([-AX - 0.2, BOTTOM - 0.2, -50.2], [-AX, ROOF_Y, -12.0], 'wall', { finish: RENDER }),
  boxFromTo([AX, BOTTOM - 0.2, -50.2], [AX + 0.2, ROOF_Y, -12.0], 'wall', { finish: RENDER }),
  boxFromTo([-AX - 0.2, BOTTOM - 0.2, -50.2], [AX + 0.2, ROOF_Y, -50.0], 'wall', { finish: RENDER }),
  boxFromTo([-AX - 0.2, RC_H + 0.2, -12.2], [AX + 0.2, ROOF_Y, -12.0], 'wall', { finish: RENDER }),
  boxFromTo([-AX - 0.2, ROOF_Y, -50.2], [AX + 0.2, ROOF_Y + 0.1, -12.0], 'glass'),
  // the great south window
  box([0, 18.2, -12.212], [14.4, 15.4, 0.02], 'skyWindow', NC),
  // side windows: the east wall over the atrium, both sides of the deck
  ...[1, 2, 3].map((i) => bay('e', BAY[i], 3.3, 8.6, 21.2)),
  bay('e', BAY[4], 3.1, 12.9, 21.2),
  ...[4, 5].map((i) => bay('w', BAY[i], 3.1, 12.9, 21.2)),
  // (this one starts higher: the CEO's desk and the duck on it stand in the shade, with a lamp of their own)
  bay('w', BAY[6], 3.1, 15.3, 21.2),
  // the north wall opens on both sides of the Board
  box([-9.45, 19.0, -49.988], [2.4, 6.4, 0.02], 'skyWindow', NC),
  box([6.6, 19.0, -49.988], [1.1, 6.4, 0.02], 'skyWindow', NC),

  // ── Atrium floor (A0) + the "decorative" escalator to L1 (drawn by landmark 1102)
  floor(-AX, -22, AX, -12.2, { material: 'wall' }),
  { ...ramp({ x0: -1.5, x1: 1.5, z0: -22, z1: -13.4, y0: 0, y1: L1, dir: 'n', material: 'metal' }), visible: false },
  // its steps, drawn over the ramp that carries the player
  ...Array.from({ length: ESC.n }, (_, i): SolidDef => boxFromTo([-1.47, i * ESC.rise - 0.26, -13.4 - (i + 1) * ESC.run], [1.47, i * ESC.rise + (i ? 0 : 0.003), -13.4 - i * ESC.run], 'metal', { ...NC, finish: TREAD })),
  ...tree(-6.5, -17, [4.6, 6.6, 4.6], 30),
  ...tree(6.5, -17, [4.2, 5.9, 4.2], 160),
  ...furnish([boxFromTo([-9.6, 0, -13.6], [-7.0, 0.45, -13.0], 'wood')], 'bench', 0, { variant: 0 }),
  ...furnish([boxFromTo([7.0, 0, -13.6], [9.6, 0.45, -13.0], 'wood')], 'bench', 0, { variant: 0 }),

  // ── L1 mezzanine (facade block + floor), railing with a gap for the escalator
  boxFromTo([-AX, 0, -32], [AX, L1 - 0.05, -22], 'wall', { finish: CONCRETE }),
  boxFromTo([-AX, L1 - 0.05, -32], [AX, L1, -22], 'wall', { finish: { py: PAVING, pz: CONCRETE } }),
  boxFromTo([-AX, L1, -22.06], [-1.62, L1 + 1.1, -22.0], 'glass'),
  boxFromTo([1.62, L1, -22.06], [AX, L1 + 1.1, -22.0], 'glass'),
  ...desk(-8.0, -24.2, L1, 1.6, 0.8, 0, 1),
  ...desk(-8.0, -25.6, L1, 1.6, 0.8, 180, 1),
  ...desk(8.4, -23.6, L1, 1.6, 0.8, 180, 1),
  ...planter(-10.2, -27.6, L1, 1.2, 1.2, 0.6, { plants: 0.8 }),
  ...planter(10.2, -23.4, L1, 1.2, 1.2, 0.6, { plants: 0.8, bloom: true }),

  // ── L2 upper walk (2.1 m above L1), hazard edge over the chasm, the ruler's workbench
  boxFromTo([-AX, BOTTOM, CHASM.z1], [AX, L2 - 0.05, CHASM.z1 + 0.4], 'wall', { finish: UNDERCROFT }),
  boxFromTo([-AX, BOTTOM, CHASM.z1 + 0.4], [AX, L2 - 0.05, -32], 'wall', { finish: CONCRETE }),
  boxFromTo([-AX, L2 - 0.05, CHASM.z1], [AX, L2, -32], 'wall', { finish: { py: DECKING, pz: CONCRETE, nz: UNDERCROFT } }),
  boxFromTo([-AX, L2, CHASM.z1], [AX, L2 + 0.008, CHASM.z1 + 0.14], 'hazard', { collide: false }),
  // the ruler's work table (walnut, its modesty panel carries the label); nothing stands on its top
  ...furnish([boxFromTo([-8.1, L2, -35.6], [-3.9, BENCH_TOP, -34.4], 'wood')], 'desk', 180, { variant: 1 }),
  // invisible props-only curtain over L2's front face: nothing can be thrown up onto L2 (where it
  // could end up out of reach) and the ruler can't fall off it. The player walks straight through.
  boxFromTo([-AX, L2, -32.04], [AX, DECK_SOFFIT, -32.0], 'glass', { visible: false, layer: 'propsOnly' }),
  // columns carrying the deck's front edge
  box([-7.5, (L2 + DECK_SOFFIT) / 2, -32.45], [0.5, DECK_SOFFIT - L2, 0.5], 'wall', { finish: CONCRETE }),
  box([7.5, (L2 + DECK_SOFFIT) / 2, -32.45], [0.5, DECK_SOFFIT - L2, 0.5], 'wall', { finish: CONCRETE }),

  // ── The chasm (bottomless): darkness begins where nobody can see it from the edge; columns holding up the deck overhang
  // (the void lies deeper than the black floor one sees: its layers of pale mist stay out of sight, the nosing at the rim stays.
  // How deep also decides which city stands outside, see src/art/exterior.ts)
  boxFromTo([-AX, PIT_VOID - 0.2, CHASM.z0], [AX, PIT_VOID, CHASM.z1], 'void', { collide: false, visible: false }),
  boxFromTo([-AX, -5.6, CHASM.z0], [AX, -5.4, CHASM.z1], 'wall', { collide: false, finish: { name: 'plaster', tint: '#060708' } }),
  box([-10.5, (BOTTOM + DECK_SOFFIT) / 2, -39.4], [0.7, DECK_SOFFIT - BOTTOM, 0.7], 'wall', { finish: UNDERCROFT }),
  box([10.5, (BOTTOM + DECK_SOFFIT) / 2, -39.4], [0.7, DECK_SOFFIT - BOTTOM, 0.7], 'wall', { finish: UNDERCROFT }),
  // the deck's edge beam spans the chasm, 2.7 m over L2/L3: you walk across a bridge under it, but a
  // jump can't carry over 4.5 m with that little headroom (and a launch box under it only lowers the
  // arc; a box behind it can't be jumped from without hitting its face).
  boxFromTo([-AX, L2 + CHASM_HEAD, CHASM.z0], [AX, DECK_SOFFIT, CHASM.z1], 'wall', { finish: UNDERCROFT }),

  // oak screens behind two of the gardens on the deck's edge: without them a sliver of sun gets through to the wall of the gap.
  // (their backs are painted, see SCREENS)
  ...[-3.8, 3.8].map((x) => box([x, 10.92, -32.2], [2.9, 1.56, 0.05], 'wall', { ...NC, finish: BOARDS })),

  // ── L3 north terrace (under the deck)
  boxFromTo([-AX, BOTTOM, -50], [AX, L3 - 0.05, CHASM.z0], 'wall', { finish: UNDERCROFT }),
  boxFromTo([-AX, L3 - 0.05, -50], [AX, L3, CHASM.z0], 'wall', { finish: { py: SLATE, pz: UNDERCROFT } }),
  boxFromTo([-AX, L3, CHASM.z0 - 0.14], [AX, L3 + 0.008, CHASM.z0], 'hazard', { collide: false }),
  // invisible props-only backstop 35 cm in from L3's edge: a bridge's far end rests on that strip,
  // but nothing narrower than the strip can come to rest on L3 itself (it tips back into the chasm
  // and respawns) — so the ruler can never get stranded out of reach on the far side.
  boxFromTo([-AX, L3, CHASM.z0 - BACKSTOP - 0.05], [AX, DECK_SOFFIT, CHASM.z0 - BACKSTOP], 'glass', { visible: false, layer: 'propsOnly' }),
  ...desk(1.5, -45.1, L3, 1.8, 0.9, 180, 1),
  ...planter(-10.2, -42.2, L3, 1.2, 1.2, 0.6, { plants: 0.8 }),

  // War Room: sealed glass closet, a hatch in its south pane, corner posts
  ...wall([WAR.x0, WAR.z1], [WAR.x1, WAR.z1], {
    height: DECK_SOFFIT - L3, y: L3, thickness: 0.06, material: 'glass',
    openings: [{ at: HATCH.at, width: HATCH.width, sill: HATCH.sill, height: HATCH.height }],
  }),
  boxFromTo([WAR.x0 - 0.06, L3, WAR.z0], [WAR.x0, DECK_SOFFIT, WAR.z1], 'glass'),
  box([WAR.x0, (L3 + DECK_SOFFIT) / 2, WAR.z1], [0.14, DECK_SOFFIT - L3, 0.14], 'trim'),
  box([HATCH.at, L3 + HATCH.sill - 0.03, WAR.z1 + 0.08], [HATCH.width + 0.2, 0.06, 0.24], 'trim'),  // hatch shelf

  // rooftop ramp in a sealed glass enclosure, door at its foot
  { ...ramp({ x0: RAMP.x0, x1: RAMP.x1, z0: RAMP.z0, z1: RAMP.z1, y0: L3, y1: DECK, dir: 'w', material: 'wall' }), finish: SLATE },
  boxFromTo([-AX, L3, RAMP_WALL_Z - 0.05], [RAMP_DOOR_X, DECK_SOFFIT, RAMP_WALL_Z], 'glass'),
  // (a downstand along its head: the glass ends in concrete, not in the slats of the ceiling)
  boxFromTo([-AX, DECK_SOFFIT - 0.34, RAMP_WALL_Z - 0.09], [RAMP_DOOR_X, DECK_SOFFIT, RAMP_WALL_Z + 0.04], 'wall', { ...NC, finish: UNDERCROFT }),
  ...wall([RAMP_DOOR_X, -50], [RAMP_DOOR_X, RAMP_WALL_Z], {
    height: DECK_SOFFIT - L3, y: L3, material: 'wall', openings: [RAMP_DOOR],
  }).map((s): SolidDef => ({ ...s, finish: UNDERCROFT })),

  // ── Rooftop deck (timber decking) around the stairwell hole, glass railing on its south edge
  ...[
    boxFromTo([-AX, DECK_SOFFIT, HOLE.z1], [AX, DECK, DECK_EDGE], 'wall'),
    boxFromTo([-AX, DECK_SOFFIT, -50], [HOLE.x0, DECK, HOLE.z1], 'wall'),
    boxFromTo([HOLE.x1, DECK_SOFFIT, -50], [AX, DECK, HOLE.z1], 'wall'),
  ].map((s): SolidDef => ({ ...s, finish: { py: DECKING, ny: UNDERCROFT, pz: CONCRETE, nz: CONCRETE, px: CONCRETE, nx: CONCRETE } })),
  // the Board's dais (raised above step height so nobody wanders onto the plate by accident)
  boxFromTo([DAIS_R.x0, DECK, DAIS_R.z0], [DAIS_R.x1, DAIS, DAIS_R.z1], 'wall', { finish: DAIS_STONE }),
  boxFromTo([-AX, DECK, DECK_EDGE - 0.08], [AX, ROOF_Y, DECK_EDGE], 'glass'),      // curtain wall (scope freeze zone)
  boxFromTo([HOLE.x0, DECK, HOLE.z1], [HOLE.x1 + 0.06, DECK + 1.1, HOLE.z1 + 0.06], 'glass'),     // stairwell railing
  boxFromTo([HOLE.x1, DECK, HOLE.z0], [HOLE.x1 + 0.06, DECK + 1.1, HOLE.z1], 'glass'),
  boxFromTo([HOLE.x0, DECK + 1.1, HOLE.z1 - 0.01], [HOLE.x1 + 0.07, DECK + 1.15, HOLE.z1 + 0.07], 'trim', { ...NC, finish: RAIL }),
  boxFromTo([HOLE.x1 - 0.01, DECK + 1.1, HOLE.z0], [HOLE.x1 + 0.07, DECK + 1.15, HOLE.z1], 'trim', { ...NC, finish: RAIL }),
  // CEO's desk with the duck (walnut executive desk; the sitter's side faces north)
  ...furnish([
    boxFromTo([-10.6, DECK, -45.2], [-8.6, DECK + 0.72, -44.2], 'trim'),
    boxFromTo([-10.7, DECK + 0.72, -45.3], [-8.5, DECK + 0.75, -44.1], 'wood'),
  ], 'desk', 180, { variant: 1 }),
  ...planter(-6.5, -33.0, DECK, 2.4, 0.9, 0.6, { plants: 0.9, bloom: true }),
  ...planter(4.8, -33.0, DECK, 2.4, 0.9, 0.6, { plants: 0.9 }),
  ...planter(-9.8, -36.5, DECK, 1.2, 1.2, 0.6, { plants: 0.5 }),
  // elevator shaft (up to the roof): door in its west wall
  ...wall([SHAFT.x0, SHAFT.z0], [SHAFT.x0, SHAFT.z1], {
    height: ROOF_Y - DECK, y: DECK, material: 'wall', openings: [SHAFT_DOOR],
  }).map((s): SolidDef => ({ ...s, finish: MARBLE })),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z0 - 0.2], [SHAFT.x1, ROOF_Y, SHAFT.z0], 'wall', { finish: MARBLE }),
  boxFromTo([SHAFT.x0 - 0.1, DECK, SHAFT.z1], [SHAFT.x1, ROOF_Y, SHAFT.z1 + 0.2], 'wall', { finish: MARBLE }),
  boxFromTo([SHAFT.x0 + 0.1, LID, SHAFT.z0], [SHAFT.x1, LID + 0.1, SHAFT.z1], 'wall', { ...NC, finish: { name: 'limewash', tint: '#e2c792' } }),
];

// ───────────────────────────── set dressing (visual only) ─────────────────────────────
const L1R = { x0: -AX, z0: -32, x1: AX, z1: -22, y: L1 };
const L2R = { x0: -AX, z0: CHASM.z1, x1: AX, z1: -32, y: L2 };
const L3R = { x0: -AX, z0: -50, x1: AX, z1: CHASM.z0, y: L3 };
const DECKR = { x0: -AX, z0: -50, x1: AX, z1: DECK_EDGE, y: DECK };
/** Table tops (world-aligned boxes) for `onTop`. */
const DESK3 = { pos: [1.5, L3 + 0.375, -45.1] as Vec3, size: [1.8, 0.75, 0.9] as Vec3 };
const CEO_DESK = { pos: [-9.6, DECK + 0.375, -44.7] as Vec3, size: [2.2, 0.75, 1.2] as Vec3 };

DECOR.push(
  // ── What hangs over everything: the roof, the mobile, the garden wall, green edges on every terrace.
  // (roof and mobile come in two halves each: the depth of the box tells the model which one)
  mark(1101, [0, 24.45, -22.25], [22, 6.4, 20.4]),
  mark(1101, [0, 24.45, -41.1], [22, 6.4, 18.1]),
  mark(1100, [0, 18.3, -24.4], [16, 19.4, 14.4]),
  mark(1100, [0, 18.3, -24.4], [16, 19.4, 14.5]),
  mark(1102, [0, 2.745, -17.735], [3.3, 5.49, 9.66]),
  // west wall, four storeys
  garden(-AX, BAY[0], 11.4, 4.0, 3.2, 90),
  garden(-AX, BAY[1], 9.2, 4.2, 3.6, 90, true),
  garden(-AX, BAY[2], 12.8, 4.2, 4.1, 90),
  garden(-AX, BAY[3], 11.3, 4.2, 2.9, 90),
  garden(-AX, BAY[0], 18.0, 4.0, 4.0, 90, true),
  garden(-AX, BAY[1], 15.6, 4.2, 3.9, 90),
  garden(-AX, BAY[2], 19.4, 4.2, 3.7, 90),
  garden(-AX, BAY[3], 16.8, 4.2, 3.4, 90, true),
  // low ones on both sides of the ground floor: they fill the windows of the reception
  garden(-AX, BAY[0], 6.5, 4.0, 2.4, 90),
  garden(AX, BAY[0], 6.9, 4.0, 2.7, -90, true),
  garden(AX, BAY[1], 7.7, 4.2, 3.1, -90),
  // on the ledge over the gate, for whoever turns round upstairs
  garden(0, -12.2, 9.55, 3.4, 1.5, 180),
  // over the edge of the mezzanine and of the deck
  ...[-8.75, -4.15, 4.15, 8.86].map((x, i) => garden(x, -22, L1 - 0.02, i === 3 ? 4.1 : 4.4, i === 0 ? 1.0 : 1.35, 0, i === 3, 0.62)),
  ...[-8.8, -4.4, 0, 4.4, 8.8].map((x, i) => garden(x, -32, DECK + 0.03, 4.3, [2.3, 1.5, 1.25, 2.5, 2.2][i], 0, i === 1, 0.7)),
  // banners, four storeys tall, on both sides of the south window
  mark(1107, [-9.12, 17.6, -12.272], [2.3, 13.2, 0.14], { rotY: 180, color: '#2b7d77' }),
  mark(1107, [9.12, 17.6, -12.277], [2.3, 13.2, 0.15], { rotY: 180, color: '#cc5f45' }),

  // ── Reception: the desk with 110 keys behind it, other people's baggage, the waiting corner, palms at the glass.
  mark(1103, [8.6, 2.42, -0.081], [3.3, 1.9, 0.16], { rotY: 180 }),
  mark(1104, [5.55, 0.925, -1.55], [0.62, 1.85, 1.1], { rotY: 127, blocksPlayer: true }),
  onFloor('deskLamp', 7.35, -2.45, 1.08, { rotY: 200, variant: 4 }),
  onFloor('plant', 9.95, -2.42, 1.08, { size: [0.34, 0.5, 0.34], variant: 1 }),
  decor('rug', [0, 0, -1.3], { size: [5.2, 0.012, 2.4], variant: 7 }),
  decor('rug', [-8.9, 0, -2.6], { size: [3.8, 0.012, 3.0], variant: 4, color: '#24463c' }),
  onFloor('coffeeTable', -8.9, -3.15, 0, { size: [1.3, 0.4, 0.65], variant: 1, blocksPlayer: true }),
  onFloor('deskClutter', -8.7, -3.15, 0.4, { rotY: 20, variant: 1 }),
  onFloor('armchair', -6.6, -2.9, 0, { rotY: -100, variant: 0, color: '#b4523c', blocksPlayer: true }),
  onFloor('armchair', -10.0, -4.6, 0, { rotY: 160, variant: 0, color: '#b4523c', blocksPlayer: true }),
  // velvet on both sides of the three windows
  ...[-8.3, -4.7, 4.7].flatMap((x) => [-1, 1].map((q) => mark(1107, [x + q * 1.36, 4.0, -0.1], [0.66, 8.0, 0.16], { rotY: 180, color: '#2f6b55' }))),
  wallDecor(RC, 'w', 'wallSconce', -3.2, 3.05, { size: [1.1, 0.14, 0.24], variant: 5 }),
  onFloor('floorLamp', -10.62, -0.55, 0, { variant: 0 }),
  onFloor('infoTotem', -2.65, -11.45, 0, { size: [0.7, 2.0, 0.3], rotY: 14, variant: 1, blocksPlayer: true }),
  ...[-10.2, 10.2].map((x, i) => onFloor('tallPlant', x, -11.2, 0, { size: [1.8, 3.6, 1.8], variant: 3, rotY: 75 * i })),
  // world clocks (all showing the same time: the offices are aligned)
  ...[-2.1, -0.7, 0.7, 2.1].map((x) => wallDecor(RC, 's', 'wallClock', x, 4.9, { size: [0.8, 0.8, 0.07], variant: 1 })),
  wallDecor(RC, 'e', 'pictureFrame', -9.9, 3.0, { size: [2.0, 1.3, 0.05], variant: 2, label: UNTITLED }),
  onFloor('sculpture', 9.9, -5.2, 0, { size: [0.95, 2.3, 0.95], variant: 0, label: UNTITLED, rotY: -60, blocksPlayer: true }),

  // ── Atrium floor
  onFloor('tallPlant', 10.1, -20.9, 0, { size: [1.3, 2.7, 1.3], variant: 0 }),
  onFloor('sculpture', -9.6, -16.6, 0, { size: [1.0, 2.6, 1.0], variant: 4, label: UNTITLED, rotY: 60, blocksPlayer: true }),

  // ── L1: two face-to-face workstations in a winter garden, a lounge in the sun.
  ...workstation(-8.0, -24.2, L1, 0, 0, { label: { en: 'FINAL SPRINT · day 47', ko: '마지막 스프린트 · 47일차' }, lamp: CORAL, chair: 3 }),
  ...workstation(-8.0, -25.6, L1, 180, 2, { lamp: TEAL, chair: false, monitors: 1 }),      // this position is being filled
  ...workstation(8.4, -23.6, L1, 180, 1, { monitors: 1, chair: 3 }),
  againstWall(L1R, 'w', 'bookshelf', -24.4, { size: [1.2, 1.32, 0.34], variant: 1 }),
  againstWall(L1R, 'w', 'filingCabinet', -23.2, { variant: 1, color: '#d6a449' }),
  decor('rug', [9.2, L1, -28.6], { size: [3.4, 0.012, 3.0], rotY: 90, variant: 0 }),
  onFloor('sofa', 10.5, -28.6, L1, { size: [2.2, 0.82, 0.9], rotY: -90, variant: 1, color: '#a8583f', blocksPlayer: true }),
  onFloor('coffeeTable', 9.2, -28.6, L1, { size: [1.1, 0.32, 0.6], rotY: 90, variant: 2 }),
  onFloor('armchair', 8.0, -27.9, L1, { rotY: 105, variant: 0, color: '#d6a449' }),
  onFloor('armchair', 8.0, -29.3, L1, { rotY: 75, variant: 0, color: '#d6a449' }),
  onFloor('floorLamp', 10.55, -27.15, L1, { variant: 1 }),
  onFloor('tallPlant', 10.3, -30.6, L1, { size: [1.3, 2.7, 1.3], variant: 0 }),
  againstWall(L1R, 'n', 'waterCooler', -8.6, { variant: 3 }),

  // ── L2: the workshop under the deck: tool wall and storage at both ends (the ruler's table stays bare).
  againstWall(L2R, 'w', 'meetingTable', -34.4, { size: [2.3, 0.9, 0.8], variant: 3 }),
  onFloor('paperStack', -10.5, -34.0, L2 + 0.9, { size: [0.5, 0.16, 0.4], rotY: 80, variant: 5 }),
  wallDecor(L2R, 'w', 'pictureFrame', -34.4, L2 + 1.85, { size: [2.0, 1.3, 0.04], variant: 7 }),
  onFloor('workLight', -10.3, -32.85, L2, { rotY: 125, variant: 2, blocksPlayer: true }),
  againstWall(L2R, 'e', 'boxStack', -33.7, { size: [1.5, 1.6, 0.7], variant: 3 }),
  onFloor('ladder', 7.9, -32.95, L2, { size: [0.6, 2.1, 0.9], rotY: 80, variant: 1 }),

  // ── L3: the hot desk with the MVP (its top stays clear around the MVP), a coffee bar on the west side, the War Room.
  onTop('monitor', DESK3, -0.6, -0.27, { rotY: 180, variant: 2 }),
  onTop('deskLamp', DESK3, 0.68, -0.22, { rotY: 200, variant: 4 }),
  onTop('paperStack', DESK3, 0.62, 0.2, { rotY: 8, variant: 2 }),
  onFloor('officeChair', 1.45, -45.75, L3, { rotY: 6, variant: 3 }),
  againstWall(L3R, 'w', 'counter', -44.4, { size: [2.6, 0.95, 0.65], variant: 2, blocksPlayer: true }),
  onFloor('coffeeMachine', -10.62, -45.2, L3 + 0.95, { rotY: 90, variant: 3 }),
  ...[-45.1, -44.4, -43.7].map((z, i) => onFloor('barStool', -9.75, z, L3, { rotY: -80 + 12 * i, variant: 0 })),
  // the table for the daily stand-up: no chairs
  onFloor('meetingTable', -6.6, -44.6, L3, { size: [2.0, 0.75, 1.1], variant: 0, blocksPlayer: true }),
  decor('rug', [-6.6, L3, -44.6], { size: [3.6, 0.012, 3.6], variant: 3, color: '#8fa69a' }),
  wallDecor(L3R, 'w', 'pictureFrame', -44.4, L3 + 2.35, { size: [2.4, 1.5, 0.05], variant: 8 }),
  onFloor('paperStack', -6.9, -44.5, L3 + 0.75, { rotY: 15, variant: 5 }),
  wallDecor(L3R, 'e', 'pictureFrame', -42.1, L3 + 2.1, { size: [1.9, 1.9, 0.05], variant: 1 }),
  mark(1109, [WAR.x1 - 0.02, L3 + 1.75, -47.0], [4.2, 2.4, 0.03], { rotY: -90 }),
  decor('tvScreen', [8.35, L3 + 3.0, WAR.z0 + 0.05], { size: [4.4, 2.2, 0.08], variant: 1, onFloor: false, label: { en: 'STATUS: FINE', ko: '상태: 괜찮음' } }),

  // ── Rooftop: the CEO's corner, an olive tree, a lounge facing the view over the atrium, the Board's portraits.
  decor('rug', [-9.25, DECK, -44.9], { size: [3.3, 0.012, 2.8], variant: 4, color: '#7c2f28' }),
  onTop('monitor', CEO_DESK, -0.68, -0.35, { rotY: 170, variant: 3 }),
  onTop('deskLamp', CEO_DESK, 0.82, -0.36, { rotY: 160, variant: 1 }),
  // where a window was
  wallDecor(DECKR, 'w', 'pictureFrame', BAY[6], DECK + 1.95, { size: [1.9, 1.2, 0.05], variant: 4 }),
  garden(-AX, -48.75, 16.2, 2.1, 2.6, 90, true),
  onTop('paperStack', CEO_DESK, 0.75, 0.2, { rotY: -6, variant: 2 }),
  onFloor('officeChair', -9.6, -45.75, DECK, { size: [0.7, 1.16, 0.7], rotY: 4, variant: 3 }),
  garden(AX, BAY[5], 18.4, 3.6, 3.6, -90, true),
  onFloor('plant', -10.45, -42.5, DECK, { size: [0.8, 1.35, 0.8], variant: 3 }),
  onFloor('tree', -9.8, -36.5, DECK + 0.6, { size: [2.6, 4.4, 2.6], variant: 5 }),
  decor('rug', [-9.2, DECK, -40.3], { size: [3.4, 0.012, 2.9], rotY: 90, variant: 3, color: '#a99c86' }),
  onFloor('sofa', -10.45, -40.3, DECK, { size: [2.2, 0.82, 0.9], rotY: 90, variant: 3, color: '#2f6152', blocksPlayer: true }),
  onFloor('coffeeTable', -9.2, -40.3, DECK, { size: [1.1, 0.42, 0.6], rotY: 90, variant: 1, blocksPlayer: true }),
  decor('rug', [-0.8, DECK, -34.1], { size: [5.0, 0.012, 2.7], variant: 2, color: '#b7b09f' }),
  onFloor('sofa', -0.8, -34.8, DECK, { size: [2.2, 0.82, 0.9], variant: 3, color: '#1f4f57', blocksPlayer: true }),
  onFloor('coffeeTable', -0.8, -33.7, DECK, { size: [1.1, 0.42, 0.6], variant: 1, blocksPlayer: true }),
  onFloor('armchair', -2.9, -33.8, DECK, { rotY: 70, variant: 0, color: '#b05a42' }),
  onFloor('armchair', 1.3, -33.8, DECK, { rotY: -70, variant: 0, color: '#b05a42' }),
  onFloor('tallPlant', 9.9, -33.3, DECK, { size: [1.5, 3.0, 1.5], variant: 0, blocksPlayer: true }),
  // the Board never shows its face twice
  ...[1.65, 2.775, 3.9].map((x, i) => wallDecor(DECKR, 'n', 'pictureFrame', x, DECK + 2.2, { size: [0.9, 1.2, 0.05], variant: [3, 1, 5][i] })),
);

// ───────────────────────────── architecture ─────────────────────────────

const AT = new ArchRoom([-AX, 0, -50, AX, ROOF_Y, -12.2]);                 // all of the atrium, for its walls
const R0 = archRoom(RC);
const A0 = new ArchRoom([-AX, 0, -22, AX, ROOF_Y, -12.2]);                 // ground floor; its north wall is the mezzanine
const A1 = new ArchRoom([-AX, L1, -32, AX, ROOF_Y, -22]);
const A2 = new ArchRoom([-AX, L2, CHASM.z1, AX, DECK_SOFFIT, -32]);
const SCREENS = new ArchRoom([-AX, L2, CHASM.z1, AX, DECK_SOFFIT, -32.225]);        // backs of the oak screens at the deck's edge
const PIT = new ArchRoom([-AX, -5.4, CHASM.z0, AX, L2 + CHASM_HEAD, CHASM.z1]);
const A3 = new ArchRoom([-AX, L3, -50, AX, DECK_SOFFIT, CHASM.z0]);
/** Wall beside the ramp, from the terrace up to the deck. */
const RP = new ArchRoom([-AX, L3, -50, RAMP_DOOR_X - 0.1, ROOF_Y, RAMP.z1]);
const RISE = (DECK - L3) / (RAMP.x1 - RAMP.x0);
const WR = new ArchRoom([WAR.x0, L3, WAR.z0, WAR.x1, DECK_SOFFIT, WAR.z1]);
const DK = new ArchRoom([-AX, DECK, -50, AX, ROOF_Y, DECK_EDGE - 0.08]);
const TOWER_W = new ArchRoom([-AX, DECK, SHAFT.z0 - 0.2, SHAFT.x0 - 0.1, ROOF_Y, SHAFT.z1 + 0.2]);   // west face of the lift shaft
const TOWER_S = new ArchRoom([SHAFT.x0 - 0.1, DECK, SHAFT.z1 + 0.2, AX, ROOF_Y, DECK_EDGE - 0.08]);  // its south face

/** The room around the lift, under a ceiling of its own. */
const LANTERN = new ArchRoom([SHAFT.x0 + 0.1, DECK, SHAFT.z0, AX, LID, SHAFT.z1]);

/** The one point every brass line runs to: the lift. */
const LIFT = [9.2, -44] as const;
type Seg = [number, number, number, number];
/** The part of a line that lies within x0, z0, x1, z1. */
function within([x0, z0, x1, z1]: Seg, [ax, az, bx, bz]: Seg): Seg[] {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [az, bz - az, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return []; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 - t0 < 1e-6 ? [] : [[ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1]];
}
/** Brass lines toward the lift, and cross lines that get closer together, within x0, z0, x1, z1. */
function toTheLift(area: Seg, step = 3.4, across = true): Seg[] {
  const [x0, z0, x1, z1] = area;
  const D = z1 - LIFT[1], d = z0 - LIFT[1];
  // the fan is spaced on the line z = 0 of the level, so that it runs on from floor to floor
  const out: Seg[] = [];
  for (let u = -108.8; u <= 109; u += step) out.push(...within(area, [LIFT[0] + (u * D) / 44, z1, LIFT[0] + (u * d) / 44, z0]));
  for (let q = 44; across && q > 1.2; q *= 0.84) {
    const z = LIFT[1] + q;
    if (z < z1 - 0.15 && z > z0 + 0.15) out.push([x0, z, x1, z]);
  }
  return out;
}
/** Beside the lift the same lines are rays. */
const rays = (area: Seg, degrees: number[]): Seg[] =>
  degrees.flatMap((a) => within(area, [LIFT[0], LIFT[1], LIFT[0] - 30 * Math.cos((a * Math.PI) / 180), LIFT[1] + 30 * Math.sin((a * Math.PI) / 180)]));

/** Joints and tie holes of the formwork, painted, on a north wall: x0 … x1 (world), y0 … y1 (above the floor of the box). */
function formwork(R: ArchRoom, [x0, x1]: [number, number], [y0, y1]: [number, number], w = 2.2, h = 1.05): ArchDef[] {
  const color = '#74787a', nx = Math.round((x1 - x0) / w), ny = Math.max(1, Math.round((y1 - y0) / h));
  const W = (x1 - x0) / nx, H = (y1 - y0) / ny;
  const shapes: Parameters<ArchRoom['paint']>[2] = [];
  for (let i = 1; i < nx; i++) shapes.push({ t: 'rect', x: x0 + i * W - 0.007, y: y0, w: 0.014, h: y1 - y0, color });
  for (let j = 1; j < ny; j++) shapes.push({ t: 'rect', x: x0, y: y0 + j * H - 0.007, w: x1 - x0, h: 0.014, color });
  return R.paint('n', [0, 0], shapes, { wear: 0 });
}
/** Concrete cast in panels one can reach: real joints, two tie holes to a panel. */
function shuttered(R: ArchRoom, side: 'n' | 's', s: [number, number], y: [number, number], size: [number, number] = [2.2, 1.05], finish = UNDERCROFT): ArchDef[] {
  const nx = Math.round((s[1] - s[0]) / size[0]), ny = Math.max(1, Math.round((y[1] - y[0]) / size[1]));
  const W = (s[1] - s[0]) / nx, H = (y[1] - y[0]) / ny, x0 = side === 'n' ? s[0] : -s[1];
  const holes = [[0.036, '#a2a6a6'], [0.024, '#45484a']] as const;
  return [
    ...R.wall(side, { kind: 'field', finish, s, y }, { kind: 'field', finish, size, thick: 0.018, gap: 0.014, s, y }),
    ...R.paint(side, [0, 0], holes.flatMap(([r, color]) => Array.from({ length: nx * ny * 2 }, (_, k) => ({
      t: 'circle' as const, x: x0 + (Math.floor(k / 2 / ny) + (k % 2 ? 0.8 : 0.2)) * W, y: y[0] + ((Math.floor(k / 2) % ny) + 0.5) * H, r, color,
    }))), { wear: 0 }),
  ];
}

const RUNNER = 0.85;    // half width of the marble that runs to the gate
const RECEPTION_ARCH: ArchDef[] = arch(
  R0.skin({ floor: PAVING_DK, walls: STONE, n: STONE, ceiling: { name: 'plaster', tint: '#5e4a35' } }),
  // green marble on the axis: behind the clocks, around the gate and on the floor between them
  // (slabs of 18 mm stop at signs, thinner ones would cover them: hence the flush coat underneath)
  R0.wall('s', { kind: 'field', finish: MARBLE, s: [-3.0, 3.0], y: [0, 8.2] }, { kind: 'field', finish: MARBLE, size: [1.5, 2.25], book: true, thick: 0.018, gap: 0.01, s: [-3.0, 3.0], y: [0.14, 8.2] }),
  R0.wall('n', { kind: 'field', finish: MARBLE, s: [-1.5, 1.5] }, { kind: 'field', finish: MARBLE, size: [1.5, 2.25], book: true, thick: 0.018, gap: 0.01, s: [-1.5, 1.5], y: [0, 8.9] }),
  R0.wall('ew', { kind: 'piers', style: 'flat', mat: OAK, at: [-0.35, -5.3, -8.35, -11.65], w: 0.62, d: 0.03, y: [0, 8.4], base: BRONZE, capital: BRASS }),
  R0.wall('s', { kind: 'piers', style: 'flat', mat: OAK, at: [-10.65, -6.5, -3.24, 3.24, 6.4, 10.65], w: 0.44, d: 0.03, y: [0, 8.4], base: BRONZE, capital: BRASS }),
  R0.wall('sew', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#1c3a31' }),
  R0.wall('s', { kind: 'cove', mat: 'oak#d8d2c6', up: false, drop: 0.55, out: 0.26, glow: { color: '#ffdcae', flux: 30 } }),
  R0.wall('ew', { kind: 'cove', mat: 'oak#d8d2c6', drop: 0.95, out: 0.24, glow: { color: '#ffdcae', flux: 30 } }),
  R0.wall('n', { kind: 'surround', style: 'bronze', to: 'doors' }),
  R0.wall('ns', { kind: 'surround', style: 'steel', mat: BRONZE, to: 'windows' }),
  R0.wall('n', { kind: 'glazing', mat: BRONZE, cols: 3, rows: 3 }),
  R0.wall('s', { kind: 'glazing', mat: BRONZE, cols: 2, rows: 5 }),
  R0.wall('ew', { kind: 'wallLight', type: 'updown', at: [-6.8], h: 3.3, mat: BRASS, glow: { color: '#ffd8a4', flux: 50 } }),
  // the ceiling runs to the gate: oak slats with lines of light
  R0.top({ kind: 'ceilingSlats', mat: OAK, along: 'z', pitch: 0.42, width: 0.1, depth: 0.22, drop: 0.05, back: 'plaster#52402c' }),
  // the lines hang a finger below the slats, in the gaps between them (52 slats, so one gap lies on the axis): seen from the door, slats would cut them to dashes
  R0.add({ kind: 'strip', on: 'ceiling', w: 0.08, h: 0.288, mat: 'paint#202020', lines: [-3, -2, -1, 0, 1, 2, 3].map((i): Seg => [(i * 7 * 22) / 52, -11.95, (i * 7 * 22) / 52, -0.35]), glow: { color: '#ffe0b4', flux: 5 } }),
  // two crowns of rings, over the desk and over the sofa
  ...[[8.6, -2.6], [-8.7, -3.2]].map(([x, z]) => [
    R0.pendants('ring', [[x, z]], { cord: CORD, size: 2.5, drop: 4.5, mat: BRASS, glow: { flux: 105, color: '#ffe0b4' } }),
    R0.pendants('ring', [[x, z]], { cord: CORD, size: 1.7, drop: 3.7, mat: BRASS, glow: { flux: 68, color: '#ffe0b4' } }),
    R0.pendants('ring', [[x, z]], { cord: CORD, size: 0.95, drop: 3.0, mat: BRASS, glow: { flux: 36, color: '#ffe0b4' } }),
  ]),
  R0.add({ kind: 'floor', finish: MARBLE, border: [0.45, 0.42], edge: BRASS }),
  R0.add({ kind: 'floor', finish: MARBLE, rects: [[-RUNNER, -11.13, RUNNER, -2.52]], edge: BRASS }),
  ...[-1, 1].map((q) => R0.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.024, lines: toTheLift(q < 0 ? [-10.12, -11.12, -RUNNER, -0.88] : [RUNNER, -11.12, 10.12, -0.88]) })),
);

const ATRIUM_ARCH: ArchDef[] = arch(
  // side walls: ashlar up to the deck, white above, concrete where the ground opens
  AT.wall('ew', { kind: 'field', finish: STONE, y: [0, 11.98] }),
  AT.wall('ew', { kind: 'moulding', profile: 'line', mat: WHITE, at: 11.9, size: 2.4 }),
  // the ribs of the roof run down to the ground and get thinner on the way, in cast bronze shoes
  // (the war room and the lift shaft stand in front of the last ones on the east side)
  AT.wall('w', { kind: 'piers', style: 'flat', mat: WHITE, at: RIBS.slice(1, 8), w: 0.66, d: 0.03, y: [0, 21.6], base: false, capital: false }, { kind: 'piers', style: 'flat', mat: WHITE, at: RIBS.slice(1, 8), w: 0.42, d: 0.12, y: [14.9, 21.6], base: BRONZE, capital: false }),
  AT.wall('e', { kind: 'piers', style: 'flat', mat: WHITE, at: RIBS.slice(1, 6), w: 0.66, d: 0.03, y: [0, 21.6], base: false, capital: false }, { kind: 'piers', style: 'flat', mat: WHITE, at: RIBS.slice(1, 6), w: 0.42, d: 0.12, y: [14.9, 21.6], base: BRONZE, capital: false }),
  AT.wall('ew', { kind: 'piers', style: 'flat', mat: WHITE, at: RIBS.slice(1, 4), w: 0.42, d: 0.12, y: [7.4, 14.9], base: BRONZE, capital: false }),
  AT.wall('w', { kind: 'wallLight', type: 'updown', at: RIBS.slice(5, 8), h: 14.5, mat: BRONZE, glow: { color: '#ffd8a4', flux: 13 } }),
  AT.wall('e', { kind: 'wallLight', type: 'updown', at: RIBS.slice(5, 6), h: 14.5, mat: BRONZE, glow: { color: '#ffd8a4', flux: 13 } }),
  AT.wall('esw', { kind: 'surround', style: 'steel', mat: WHITE, to: 'windows' }),
  AT.wall('ew', { kind: 'glazing', mat: WHITE, cols: 2, rows: 3, bar: 0.07 }),
  AT.wall('n', { kind: 'surround', style: 'steel', mat: WHITE, to: 'windows' }, { kind: 'glazing', mat: WHITE, cols: 2, rows: 4, bar: 0.07 }),
  AT.wall('s', { kind: 'glazing', mat: WHITE, cols: 6, rows: 4, bar: 0.1, at: 0 }, { kind: 'moulding', profile: 'cornice', mat: WHITE, at: 9.12 }),
  // ground floor: a green band around it, and a slab of marble for whoever is meant to look up
  A0.skin({ floor: PAVING }),
  A0.add({ kind: 'floor', finish: MARBLE, border: [0.45, 0.42], edge: BRASS }),
  A0.add({ kind: 'floor', finish: MARBLE, rects: [[-1.5, -13.14, 1.5, -12.22]], edge: BRASS }),
  ...[-1, 1].map((q) => A0.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.026, lines: toTheLift(q < 0 ? [-10.12, -21.12, -1.7, -13.08] : [1.7, -21.12, 10.12, -13.08]) })),
  A0.paint('floor', [0, -12.62], [lettering('STAND HERE. LOOK UP.', 0.14, '#e9d9ae', { align: 'c', weight: 0.2 })], { wear: 0 }),
  A0.wall('n', { kind: 'field', finish: BOARDS, size: [0.2, 0], gap: 0.062, thick: 0.028, s: [-10.9, 10.9], y: [0.1, 3.5] }),
  A0.wall('n', { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }),
  A0.wall('n', { kind: 'cove', mat: WHITE, up: false, drop: ROOF_Y - L1 + 0.96, out: 0.12, glow: { color: '#ffd8a4', flux: 42 } }),
  A0.add({ kind: 'strip', on: 'floor', w: 0.04, lines: [[-10.7, -21.78, 10.7, -21.78]], mat: BRONZE, glow: { color: '#ffd8a4', flux: 2.6 } }),
  A0.wall('ew', { kind: 'wallLight', type: 'updown', at: [BAY[0], BAY[1]], h: 3.1, mat: BRONZE, glow: { color: '#ffd8a4', flux: 320 } }),
  // light along the foot of the ashlar
  A0.add({ kind: 'strip', on: 'floor', w: 0.04, lines: [[-10.79, -21.6, -10.79, -12.6], [10.79, -21.6, 10.79, -12.6]], mat: BRONZE, glow: { color: '#ffd8a4', flux: 3.5 } }),
  // mezzanine
  A1.add({ kind: 'floor', finish: MARBLE, border: [0.45, 0.42], edge: BRASS }),
  A1.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.026, lines: toTheLift([-10.12, -31.12, 10.12, -22.88]) }),
  A1.add({ kind: 'strip', on: 'n', lines: [[-10.9, 1.96, 10.9, 1.96]], w: 0.05, mat: BRONZE, glow: { color: '#ffd8a4', flux: 9 } }),
  shuttered(A1, 'n', [-AX, AX], [0, 2.1], [2.2, 1.05], CONCRETE),
  // how far out of reach, exactly
  A1.paint('n', [1.0, 0], [
    { t: 'rect', x: -0.03, y: 0.06, w: 0.06, h: 1.8, color: INK }, { t: 'rect', x: -0.2, y: 0.06, w: 0.4, h: 0.06, color: INK }, { t: 'rect', x: -0.2, y: 1.8, w: 0.4, h: 0.06, color: INK },
    lettering('2.1 M', 0.46, INK, { align: 'l', x: 0.32, y: 0.98, weight: 0.2 }), lettering('REQUIRES STRETCHING', 0.105, INK, { align: 'l', x: 0.33, y: 0.72, weight: 0.18 }),
  ], { wear: 0 }),
  // workshop: oak boards under the deck, a place on the beam for the one tool that is out
  A2.top({ kind: 'ceilingSlats', mat: OAK, along: 'x', pitch: 0.32, width: 0.25, depth: 0.03, drop: 0.05, back: 'plaster#43321f', glow: { every: 5, color: '#ffe0b4', flux: 8 } }),
  // what this company does, in two pictures, on the backs of the screens
  ...([[3.8, 'BEFORE', 0.17], [-3.8, 'AFTER', 0.86]] as const).map(([x, t, w]) => SCREENS.paint('s', [x, 0], [
    { t: 'rect', x: -w / 2, y: 3.96, w, h: w, color: '#efe6d2' }, { t: 'rect', x: -w / 2, y: 3.96 + w * 0.46, w, h: w * 0.08, color: '#d9a02b' },
    lettering(t, 0.16, '#efe6d2', { align: 'c', y: 3.68, weight: 0.18 }),
  ], { wear: 0 })),
  A2.add({ kind: 'corners', mat: 'paint#858a8b', h: 1.3, at: [-7.75, -7.25, 7.25, 7.75].flatMap((x): [number, number][] => [[x, -32.7], [x, -32.2]]) }),
  A2.pendants('dome', [[-6, -34.6]], { cord: CORD, size: 1.15, drop: 2.45, mat: `paint${CORAL}` as `paint#${string}`, glow: { flux: 150, color: '#ffd9a6' } }),
  A2.pendants('dome', [[1.2, -34.6], [7.6, -34.6]], { cord: CORD, size: 0.8, drop: 2.2, mat: 'paint#1d2426', glow: { flux: 100, color: '#ffd9a6' } }),
  // the floor: the brass fan goes on, marble along the front, and beside the gap the scale one needs here
  A2.add({ kind: 'floor', finish: MARBLE, rects: [[-10.98, -32.46, 10.98, -32.04]], edge: BRASS }),
  A2.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.026, lines: toTheLift([-10.9, -34.95, 10.9, -32.55]) }),
  A2.paint('floor', [0, -35.86], [
    ...Array.from({ length: 45 }, (_, i) => ({ t: 'rect' as const, x: -11 + i * 0.5 - (i % 2 ? 0.009 : 0.014), y: i % 2 ? -0.17 : -0.27, w: i % 2 ? 0.018 : 0.028, h: i % 2 ? 0.17 : 0.27, color: INK })),
    ...Array.from({ length: 23 }, (_, i) => lettering(`${i}`, 0.19, INK, { align: i ? (i > 21 ? 'r' : 'c') : 'l', x: i ? (i > 21 ? 10.94 : i - 11) : -10.94, y: -0.52, weight: 0.18 })),
    lettering('METRES (ESTIMATED)', 0.085, INK, { align: 'c', y: -0.7, weight: 0.17 }),
  ], { wear: 0.05 }),
  run('duct', [[-10.9, 11.05, -33.35], [10.9, 11.05, -33.35]], { r: 0.2, hang: DECK_SOFFIT, outlets: 7.3, mat: WHITE }),
  shuttered(A2, 'n', [-AX, AX], [CHASM_HEAD, DECK_SOFFIT - L2], [2.75, 1.2]),
  A2.paint('n', [-1.9, 3.45], [
    { t: 'rect', x: -2.55, y: 0, w: 5.1, h: 0.56, color: '#d9a02b' },
    ...Array.from({ length: 26 }, (_, i) => ({ t: 'rect' as const, x: -2.5 + i * 0.2 - 0.012, y: 0.56 - (i % 5 ? 0.14 : 0.27), w: 0.024, h: i % 5 ? 0.14 : 0.27, color: INK })),
    lettering('RETURN AFTER BRIDGING', 0.17, INK, { align: 'c', y: -0.36, weight: 0.18 }),
  ], { wear: 0 }),
  // the gap: darker with every cast down to black, words for whoever looks over the edge, and the depth, in metres or in millions
  ...Array.from({ length: 11 }, (_, i) => {
    const k = Math.min(1, ((i + 0.6) / 11) ** 1.35), c = [223, 229, 232].map((v) => Math.round(Math.max(5, v * k)).toString(16).padStart(2, '0')).join('');
    return PIT.wall('nsew', { kind: 'field', finish: { name: 'boardConcrete', tint: `#${c}` }, y: [i * 0.84, (i + 1) * 0.84] });
  }),
  PIT.wall('ew', { kind: 'field', finish: UNDERCROFT, y: [9.24, 11.95] }),
  formwork(PIT, [-AX, AX], [6.4, 11.9], 2.75, 1.1),
  PIT.paint('n', [-3.05, 5.4 + 3.3], [lettering('MIND THE BUDGET', 1.15, '#e2a72c', { align: 'c', weight: 0.2 })], { wear: 0 }),
  PIT.paint('n', [6.6, 5.4 + 3.3], [lettering('GAP', 1.15, CORAL, { align: 'c', weight: 0.2 })], { wear: 0 }),
  ...[2, 0, -2, -4].map((y, i) => [-9.9, -1.2, 8.6].slice(i ? 0 : 1).map((x) =>
    PIT.paint('n', [x, 5.4 + y], [{ t: 'rect', x: 0, y: -0.05, w: 1.5, h: 0.07, color: '#efe6d2' }, lettering(`-${4 + i * 2} M`, 0.56, '#efe6d2', { align: 'l', y: 0.14, weight: 0.2 })], { wear: 0 }))),
  PIT.wall('n', { kind: 'wallLight', type: 'bulkhead', at: [-5.4, 5.2], h: 0.9, w: 0.4, mat: BRONZE, glow: { color: '#ff4a2c', flux: 7 } }),
  A3.skin({ ceiling: UNDERCROFT }),
  // terrace under the deck: lines to the lift, one wall that shines, and what the way here has cost
  A3.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.026, lines: rays([-AX, -47.45, WAR.x0 - 0.1, CHASM.z0 - 0.2], [-34, -24, -15, -7, 0, 7, 15, 24, 34]) }),
  A3.part(-AX, -47.5, WAR.x0 - 0.1, CHASM.z0).top({ kind: 'ceilingSlats', mat: OAK, along: 'x', pitch: 0.32, width: 0.25, depth: 0.03, drop: 0.05, back: 'plaster#43321f', glow: { every: 10, color: '#ffe6c4', flux: 8, look: 2.6 } }),
  ...[[-7.4, 2.35], [-6.6, 2.65], [-5.8, 2.5]].map(([x, drop]) => A3.pendants('cylinder', [[x, -44.6]], { cord: CORD, size: 0.15, drop, mat: BRASS, glow: { flux: 14, color: '#ffd9a6' } })),
  A3.pendants('cylinder', [[1.5, -44.7]], { cord: CORD, size: 0.2, drop: 2.3, mat: BRASS, glow: { flux: 40, color: '#ffd9a6' } }),
  shuttered(A3, 's', [-AX, AX], [CHASM_HEAD, DECK_SOFFIT - L3], [2.75, 1.2]),
  A3.paint('s', [-1.4, 3.42], [lettering('SUNK COSTS: 4.5 M', 0.92, INK, { align: 'c', weight: 0.2 })], { wear: 0 }),
  A3.wall('n', { kind: 'field', finish: LODEN, s: [-0.38, WAR.x0 - 0.06] }),
  A3.wall('n', { kind: 'cove', mat: BRONZE, up: false, drop: 0.35, out: 0.12, s: [-0.3, 4.4], glow: { color: '#fff1de', flux: 48 } }),
  A3.add({ kind: 'strip', on: 'n', lines: [[0.24, 2.21, 3.80, 2.21]], w: 0.42, mat: BRONZE, glow: { color: '#3fd8c0', flux: 8, look: 1.2 } }),
  A3.paint('n', [2.05, 1.9], [
    { t: 'line', pts: [[-1.92, 0], [1.92, 0], [1.92, 0.62], [-1.92, 0.62]], w: 0.05, closed: true, color: '#efe6d2' },
    lettering('99 % DONE', 0.62, '#efe6d2', { align: 'c', y: 0.87, weight: 0.2 }), lettering('SINCE SPRINT 12', 0.19, '#efe6d2', { align: 'c', y: -0.38, weight: 0.18 }),
  ], { wear: 0 }),
  // the ramp: marble and a brass rail climb with it, and so does the scale
  RP.wall('n', { kind: 'field', finish: UNDERCROFT, y: [0, 5.38] }),
  RP.paint('n', [0, 0], [
    { t: 'poly', pts: [[-0.6, 0], [-0.6, 0.9], [RAMP.x1, 0.9], [RAMP.x0, 6.3], [RAMP.x0, 5.3], [RAMP.x1, -0.1]], color: '#b9c4bd', mat: 'marbleGreen' },
    { t: 'line', pts: [[-0.6, 0.91], [RAMP.x1, 0.91], [RAMP.x0, 6.31]], w: 0.03, color: '#d8bd84', mat: 'brass' },
    ...([[-2.25, 0.3, '1×'], [-3.35, 0.4, '2×'], [-4.7, 0.5, '4×'], [-6.35, 0.6, '8×']] as const).map(([x, h, t]) =>
      lettering(t, h, '#e6c57f', { align: 'c', x, y: (RAMP.x1 - x) * RISE + 1.24, weight: 0.2 })),
  ], { wear: 0 }),
  run('pipe', [[-1.62, L3 + 0.95, -49.93], [-9.4, L3 + 0.95 + 7.78 * RISE, -49.93]], { n: 1, r: 0.021, mat: 'paint#8f6f3e' }),
  // war room
  WR.wall('ne', { kind: 'field', finish: NIGHT }),
  WR.top({ kind: 'cells', mat: 'paint#141a1e', cell: 0.6, depth: 0.12, drop: 0.3, back: 'paint#0d1114' }),
  WR.add({ kind: 'strip', on: 'n', lines: [[4.8, 0.16, 10.9, 0.16]], w: 0.05, glow: { color: '#ff5a3c', flux: 5 } }),
  WR.add({ kind: 'strip', on: 'e', lines: [[-49.9, 0.16, -44.2, 0.16]], w: 0.05, glow: { color: '#ff5a3c', flux: 5 } }),
);

/** The portraits hang on marble that the fins stop at. */
const PORTRAITS = { s: [0.9, 4.65], y: [1.35, 3.05] } as const;
const DECK_ARCH: ArchDef[] = arch(
  // the screen of the Board: fins that shrink toward one point, like everything here that wants to look important
  ...[0, 1, 2, 3].flatMap((i) => {
    const w = 6.9 - i * 1.25, top = 13.4 - i * 1.7, depth = 0.05 + 0.02 * (3 - i);
    const fins = (x: number, y: [number, number]): ArchDef[] => DK.wall('n', { kind: 'slats', mat: OAK, pitch: 0.2, width: 0.1, depth, s: [x, x + 1.25], y, back: 'plaster#5e4730' });
    const right = -1.0 + w - 1.25;
    return [fins(-1.0 - w, [0.1, top]), ...(right > PORTRAITS.s[1] - 0.1 ? [fins(right, [0.1, top])] : [fins(right, [0.1, PORTRAITS.y[0]]), fins(right, [PORTRAITS.y[1], top])])];
  }),
  DK.wall('n', { kind: 'field', finish: MARBLE, s: [...PORTRAITS.s], y: [...PORTRAITS.y], edge: 'paint#a8864e' }),
  DK.wall('n', { kind: 'field', finish: MARBLE, s: [-2.9, 0.9], y: [0, 8.4] }, { kind: 'field', finish: MARBLE, size: [0.95, 2.1], book: true, thick: 0.018, gap: 0.01, s: [-2.9, 0.9], y: [0.1, 8.4] }),
  // captions in gold leaf: a printed one is a draw call each
  DK.paint('n', [2.775, 1.42], [lettering('BOARD MEMBERS, REMOTE', 0.075, '#d9bd84', { align: 'c', weight: 0.18 })], { wear: 0 }),
  DK.paint('w', [BAY[6], 1.14], [lettering('WINDOW, PHASE 2', 0.085, '#6b5a3c', { align: 'c', weight: 0.18 })], { wear: 0 }),
  // where the ramp comes up
  DK.wall('n', { kind: 'field', finish: STONE, s: [-AX, -7.92], y: [0, 3.72] }, { kind: 'moulding', profile: 'line', mat: BRASS, s: [-AX, -7.92], at: 3.72 }),
  DK.wall('nw', { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }),
  DK.add({ kind: 'inlay', pattern: 'lines', mat: LINE, w: 0.024, lines: toTheLift([-AX, -39.2, AX, -32.2], 5.1) }),
  DK.wall('s', { kind: 'glazing', mat: WHITE, cols: 5, rows: 1, bar: 0.1 }),
  // light under the edge of the dais
  DK.add({ kind: 'strip', on: 'floor', w: 0.045, lines: [[-4.53, -39.47, 4.53, -39.47], [-4.53, -48.5, -4.53, -39.47], [4.53, -48.5, 4.53, -39.47]], mat: BRONZE, glow: { color: '#ffdca8', flux: 3.4 } }),
  // the lift: a lantern of oak and light up to the roof
  TOWER_W.wall('e', { kind: 'slats', mat: OAK, pitch: 0.3, width: 0.17, depth: 0.09, y: [3.4, 15.6], back: 'plaster#7a5c3a', glow: { every: 3, color: '#ffc77a', flux: 6, look: 8 }, edge: BRASS }),
  TOWER_S.wall('n', { kind: 'slats', mat: OAK, pitch: 0.3, width: 0.17, depth: 0.09, y: [3.4, 15.6], back: 'plaster#7a5c3a', glow: { every: 3, color: '#ffc77a', flux: 6, look: 8 }, edge: BRASS }),
  TOWER_W.wall('e', { kind: 'surround', style: 'bronze', to: 'doors' }),
  TOWER_W.wall('e', { kind: 'moulding', profile: 'cap', mat: BRONZE, at: 3.3, size: 1.5 }, { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }),
  TOWER_S.wall('n', { kind: 'moulding', profile: 'cap', mat: BRONZE, at: 3.3, size: 1.5 }, { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }),
  // and inside it the lightest, warmest room of the building
  LANTERN.wall('nsew', { kind: 'field', finish: { name: 'plaster', tint: '#94805f' } }),
  LANTERN.wall('nsew', { kind: 'slats', mat: OAK, pitch: 0.3, width: 0.17, depth: 0.03, y: [0.12, 3.45], back: 'plaster#4a3a28', glow: { every: 3, color: '#ffbf6e', flux: 6, look: 3.6 }, edge: BRASS }),
  LANTERN.wall('nsew', { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }, { kind: 'cove', mat: BRONZE, y: [3.5, 3.59], out: 0.12, glow: { color: '#ffdcae', flux: 6 } }),
  DK.add({ kind: 'corners', mat: BRONZE, h: 3.3, leg: 0.05, at: [[SHAFT.x0 - 0.1, SHAFT.z1 + 0.2], [SHAFT.x0 - 0.1, SHAFT.z0 - 0.2]] }),
);

const VISUAL: VisualDef = {
  zones: [
    { min: [-AX, 0, -12], max: [AX, RC_H, 0] },
    { min: [-AX, 0, -32], max: [AX, ROOF_Y, -12.2] },
    { min: [-AX, L2, CHASM.z1], max: [AX, DECK_SOFFIT, -32] },
    { min: [-AX, L3, -47.5], max: [AX, DECK_SOFFIT, CHASM.z0] },
    { min: [WAR.x0, L3, WAR.z0], max: [WAR.x1, DECK_SOFFIT, WAR.z1] },
    { min: [-AX, L3, -50], max: [RAMP_DOOR_X, DECK, RAMP_WALL_Z] },
    { min: [-AX, DECK, -50], max: [AX, ROOF_Y, -32.1] },
    { min: [SHAFT.x0 + 0.1, DECK, SHAFT.z0], max: [AX, LID, SHAFT.z1], probe: [8.2, DECK + 1.7, -44] },
  ],
  sun: { azimuth: -35, elevation: 36, intensity: 5.6, color: '#fff3e2' },
  sky: 1.0,
  exposure: 1.3,
  volumetric: 0.25,
  // the pit has no bottom. (Its dark lies on all of the level, and thins out by e with every `height`: one metre, or the reception stands in it)
  grade: { adapt: 0.85, warmth: 0.04, haze: { density: 0.1, falloff: 0.08 }, mist: { floor: -5.4, height: 1.0, density: 3, color: '#07090b' } },
  arch: arch(RECEPTION_ARCH, ATRIUM_ARCH, DECK_ARCH),
  lights: [
    // the beam behind you on the terrace
    ...[-5.6, -1.4, 2.8].map((x) => ({ kind: 'spot' as const, pos: [x, 11.5, -43.2] as Vec3, dir: [0, -0.36, 1] as Vec3, color: '#fff1de', intensity: 75, angle: 34, penumbra: 0.9, profile: 'flood' as const, beam: 0 })),
    { kind: 'spot', pos: [5.4, 10.4, -41.9], dir: [0, -2.2, -2.0], color: '#fff0d8', intensity: 16, angle: 20, penumbra: 0.7, profile: 'flood', beam: 0 },
    // what is printed: soft spots on the memos, so that they keep their yellow in the shade
    { kind: 'spot', pos: [-9.3, 6.4, -5.2], dir: [-1.7, -4.4, 2.0], color: '#ffe6c8', intensity: 14, angle: 17, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [-3.0, 8.3, -29.4], dir: [0, -2.6, -2.6], color: '#fff0d8', intensity: 20, angle: 24, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [5.6, 4.3, -19.4], dir: [0, -2.1, -2.6], color: '#fff0d8', intensity: 16, angle: 24, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [-1.0, 17.6, -46.4], dir: [0, -3.2, -3.6], color: '#fff0d8', intensity: 30, angle: 21, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [0.9, 11.4, -48.8], dir: [-1.3, -1.5, 0], color: '#ffe6c8', intensity: 40, angle: 27, penumbra: 0.6, profile: 'flood', beam: 0 },
    // the desk and its keys, one lamp over every clock, the gate
    ...[-2.1, -0.7, 0.7, 2.1].map((x) => ({ kind: 'spot' as const, pos: [x, 8.5, -1.15] as Vec3, dir: [0, -1, 0.34] as Vec3, color: '#ffe2b8', intensity: 140, angle: 20, profile: 'scallop' as const, beam: 0 })),
    { kind: 'spot', pos: [8.6, 8.4, -3.6], dir: [0, -1, 0.55], color: '#ffd8a6', intensity: 190, angle: 24, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [0, 8.4, -8.6], dir: [0, -1, -0.62], color: '#ffe0b8', intensity: 320, angle: 22, profile: 'flood', beam: 0 },
    // the palms on both sides of the gate from below, the poster
    ...[-1, 1].map((q) => ({ kind: 'spot' as const, pos: [q * 9.3, 0.62, -10.4] as Vec3, dir: [q * 0.3, 1, -0.28] as Vec3, color: '#ffe2b8', intensity: 48, angle: 36, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    { kind: 'spot', pos: [-8.6, 8.3, -8.9], dir: [-2.4, -3.6, -1.1], color: '#ffe6c8', intensity: 90, angle: 24, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [8.6, 7.6, -8.8], dir: [2.4, -4.6, -1.1], color: '#ffe6c8', intensity: 90, angle: 18, penumbra: 0.7, profile: 'flood', beam: 0 },
    // the garden behind the glass: two shafts of daylight through the roof onto the floor on both sides of the gate, and the ashlar from below
    ...[-9.6, -0.2].map((x) => ({ kind: 'spot' as const, pos: [x, 25.8, -13.0] as Vec3, dir: [5.4, -25.8, -4.4] as Vec3, color: '#fff0d8', intensity: 2400, angle: 11, penumbra: 0.6, profile: 'gobo' as const, beam: 0.6 })),
    ...[-1, 1].map((q) => ({ kind: 'rect' as const, pos: [q * 10.74, 0.35, -17.1] as Vec3, dir: [q * 0.22, 1, 0] as Vec3, right: [0, 0, 1] as Vec3, size: [8.6, 0.06] as [number, number], color: '#ffe2b8', intensity: 34 })),
    // the crowns from below, past the trunks: pale bark burns out in front of a lamp
    { kind: 'spot', pos: [-8.5, 0.3, -15.0], dir: [0.22, 1, -0.26], color: '#ffe2b8', intensity: 520, angle: 25, penumbra: 0.8, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [8.5, 0.3, -15.0], dir: [-0.22, 1, -0.26], color: '#ffe2b8', intensity: 520, angle: 25, penumbra: 0.8, profile: 'flood', beam: 0 },
    // under the escalator
    { kind: 'spot', pos: [0, 0.3, -20.3], dir: [0, 1, 0.25], color: '#ffe2b8', intensity: 45, angle: 58, penumbra: 0.9, profile: 'flood', beam: 0 },
    { kind: 'rect', pos: [0, 1.95, -19.35], dir: [0, -0.886, -0.463], right: [1, 0, 0], size: [2.4, 3.4], color: '#ffd8a4', intensity: 5 },
    // workshop: pool on the ruler's table, the tools behind it
    { kind: 'spot', pos: [-6, 11.5, -33.2], dir: [0, -1, -0.45], color: '#ffd8a6', intensity: 260, angle: 26, profile: 'spot', beam: 0.6 },
    { kind: 'spot', pos: [-8.6, 11.4, -34.4], dir: [-0.62, -1, 0], color: '#ffd8a6', intensity: 90, angle: 24, profile: 'flood', beam: 0 },
    // the gap: a worklight on both sides, below the words
    { kind: 'point', pos: [-9.4, -0.8, -38.2], color: '#ffb35c', intensity: 34 },
    { kind: 'point', pos: [9.4, -0.8, -38.2], color: '#ffb35c', intensity: 34 },
    // the MVP on its desk
    { kind: 'spot', pos: [1.5, 11.5, -43.6], dir: [0, -1, -0.34], color: '#ffe0b8', intensity: 400, angle: 22, profile: 'spot', beam: 0.6 },
    // the coffee bar and its picture
    { kind: 'spot', pos: [-8.6, 11.4, -44.4], dir: [-0.95, -1, 0], color: '#ffdcae', intensity: 100, angle: 30, profile: 'flood', beam: 0 },
    // under the rail of the ramp
    { kind: 'rect', pos: [-5.5, L3 + 0.93 + 4.0 * RISE, -49.92], dir: [0, -1, -0.35], right: [1, -RISE, 0], size: [9.2, 0.03], color: '#ffd8a4', intensity: 100 },
    // war room: screens and one red lamp
    { kind: 'rect', pos: [8.35, 9.6, -49.8], dir: [0, -0.2, 1], size: [4.2, 2.0], color: '#7fc4dc', intensity: 9 },
    { kind: 'spot', pos: [8.6, 11.3, -47.0], dir: [0.9, -1, 0], color: '#ffe6c8', intensity: 130, angle: 32, profile: 'scallop', beam: 0 },
    { kind: 'spot', pos: [7.8, 11.3, -47.2], dir: [0, -1, 0], color: '#ff6a4a', intensity: 90, angle: 40, profile: 'flood', beam: 0.8 },
    // over the threshold of the lift
    { kind: 'point', pos: [8.2, 15.3, -44], color: '#ffe6c8', intensity: 5, radius: 0.2 },
    // the window that is a picture (the duck has the lamp on its desk: any spot on it burns its yellow to cream)
    { kind: 'spot', pos: [-9.2, 16.4, BAY[6]], dir: [-1.8, -2.5, 0], color: '#ffe6c8', intensity: 26, angle: 24, profile: 'flood', beam: 0 },
  ],
};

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
  { ...wallSign(RC, 'w', -3.2, 2.0, [2.2, 1.5], {
    en: '[red]SECURITY THEATER\nThe gate opens while the LOW laser\nis CLEAR and the HIGH laser is BROKEN.\n(The high one is for very tall intruders.)',
    ko: '[red]보안 연극\n낮은 레이저는 비어 있고\n높은 레이저는 끊겨 있으면 게이트가 열립니다.\n(높은 건 아주 키 큰 침입자용이래요.)',
  }, 'memo'), ...PAPER, tint: '#e2cf84' },
  // (north of the high laser's emitter at z −7.5, so the laser doesn't come out of the poster)
  { ...wallSign(RC, 'w', -10.0, 4.7, [2.4, 3.2], { en: 'VISION\nLook up. Way up.', ko: '비전\n위를 보세요. 훨씬 더 위를.' }, 'poster'), finish: 'oak' },
  wallSign(RC, 'e', -2.85, 3.9, [4.4, 0.86], { en: '[coral]PARALLAX & PARTNERS', ko: '[coral]패럴랙스 앤 파트너스' }, 'neon'),
  // on the reception desk's slatted front (it faces the room), under its logo plate
  { type: 'sign', pos: [8.6, 0.3, -2.715], rotY: 180, size: [1.6, 0.26], text: { en: 'RECEPTION', ko: '안내 데스크' }, style: 'label', finish: 'brass', tint: '#c9a46c' },
  { ...wallSign(RC, 's', 0, 3.1, [3.2, 0.7], {
    en: 'Last ticket of the backlog. Probably.',
    ko: '백로그의 마지막 티켓입니다. 아마도요.',
  }, 'label'), finish: 'enamel', tint: '#efe6d2' },
  // under the world clocks
  ...[{ en: 'NEW YORK', ko: '뉴욕' }, { en: 'LONDON', ko: '런던' }, { en: 'SEOUL', ko: '서울' }, { en: 'HERE (aligned)', ko: '여기 (정렬됨)' }].map((text, i) =>
    ({ ...wallSign(RC, 's', -2.1 + i * 1.4, 4.24, [1.12, 0.24], text, 'label'), finish: 'enamel' as const, tint: '#efe6d2' })),

  // ── signs: atrium & L1
  // (as long as the gap that one sees from the spawn, between the trunk of the tree and the marble beside the gate)
  { type: 'sign', pos: [-5.63, 2.9, -21.98], rotY: 0, size: [5.25, 0.94], text: { en: '[teal]THE FINAL SPRINT', ko: '[teal]마지막 스프린트' }, style: 'neon' },
  { type: 'sign', pos: [5.6, 2.2, -21.98], rotY: 0, size: [2.2, 1.1], text: {
    en: 'ESCALATOR STATUS:\ndecorative.\nWalk up anyway.',
    ko: '에스컬레이터 상태:\n장식용.\n그래도 걸어 올라가세요.',
  }, style: 'memo', ...PAPER },
  { type: 'sign', pos: [5.0, L1 + 1.15, -31.98], rotY: 0, size: [2.0, 0.9], text: {
    en: 'STRETCH GOALS are, by definition,\njust out of reach.',
    ko: '스트레치 목표는 원래\n손이 살짝 안 닿는 법입니다.',
  }, style: 'memo', ...PAPER },
  { type: 'sign', pos: [-3.0, L1 + 1.2, -31.98], rotY: 0, size: [2.4, 1.15], text: {
    en: 'The bridge budget\narrived in pieces.\nStand on the eye. Squint a little.',
    ko: '다리 예산이 조각조각 도착했어요.\n눈 표시 위에 서서 잘 보세요.',
  }, style: 'memo', ...PAPER },
  { type: 'sign', pos: [-AX + 0.03, L1 + 2.0, BAY[3]], rotY: 90, size: [2.3, 3.0], text: {
    en: 'DREAM BIGGER\nNo, bigger than that.',
    ko: '더 크게 꿈꾸세요\n아니, 그것보다 더.',
  }, style: 'poster', finish: 'oak' },

  // ── signs: L2 / L3
  // on the work table's modesty panel
  { type: 'sign', pos: [-6, L2 + 0.68, -34.45], rotY: 0, size: [2.2, 0.32], finish: 'brass', tint: '#c9a46c', text: { en: 'THE BIG RULER · measures gaps', ko: '큰 자 · 틈을 재는 도구' }, style: 'label' },
  { type: 'sign', pos: [8.2, L3 + 3.2, WAR.z1 + 0.04], rotY: 0, size: [2.2, 0.45], text: { en: 'WAR ROOM', ko: '워룸' }, style: 'label' },
  { type: 'sign', pos: [5.46, L3 + 1.6, WAR.z1 + 0.04], rotY: 0, size: [1.36, 1.15], text: {
    en: 'Downsized to a closet in Q3.\nDeliveries through the hatch.\n300 kg minimum.\nSign-off opens the rooftop.',
    ko: '3분기에 창고로 축소됨.\n납품은 창구로.\n최소 300kg.\n승인이 나면 옥상이 열립니다.',
  }, style: 'memo', ...PAPER },
  { type: 'sign', pos: [RAMP_DOOR_X + 0.12, L3 + 3.3, -48.8], rotY: 90, size: [1.8, 0.55], finish: 'enamel', tint: '#efe6d2', text: { en: '↑ ROOFTOP', ko: '↑ 옥상' }, style: 'arrow' },

  // ── signs: rooftop
  { type: 'sign', pos: [-9.15, DECK + 2.6, -49.97], rotY: 0, size: [1.6, 1.5], text: {
    en: '[cyan]SCOPE FREEZE ZONE\nNothing new comes up here.\nNothing leaves.',
    ko: '[cyan]스코프 동결 구역\n새로 들어오는 것 없음.\n나가는 것도 없음.',
  }, style: 'memo' },
  // on the desk's modesty panel
  { type: 'sign', pos: [-9.6, DECK + 0.54, -44.15], rotY: 0, size: [1.7, 0.24], finish: 'enamel', tint: '#efe6d2', text: { en: "CEO'S DUCK · DO NOT ENLARGE", ko: 'CEO의 오리 · 절대 키우지 마시오' }, style: 'label' },
  { type: 'sign', pos: [-1.0, DECK + 2.4, -49.97], rotY: 0, size: [3.2, 1.7], text: {
    en: 'THE BOARD wants 50 000 kg of results by EOD.\n\nScope creep is iterative:\ngrow it, grab it again, grow it more.',
    ko: '이사회는 오늘 안에 성과 50,000kg을 원합니다.\n\n스코프 크립은 점진적입니다:\n키우고, 다시 집고, 더 키우세요.',
  }, style: 'memo', ...PAPER },
  // the Board's backdrop: one big neon over the dais so the finale's 10 m wall isn't a blank field
  // (on the north wall, behind where the grown duck ends up — it frames the duck, never blocks it)
  { type: 'sign', pos: [-1.0, DECK + 6.4, -49.9], rotY: 0, size: [7.2, 1.7], text: { en: '[pink]THE BOARD', ko: '[pink]이사회' }, style: 'neon', finish: 'open' },
  { type: 'sign', pos: [SHAFT.x0 - 0.3, DECK + 5.2, -44], rotY: -90, size: [4.4, 1.1], text: { en: '[amber]NEXT SPRINT', ko: '[amber]NEXT SPRINT' }, style: 'neon' },
  { type: 'sign', pos: [(SHAFT.x0 + SHAFT.x1) / 2, DECK + 7.5, SHAFT.z1 + 0.43], rotY: 0, size: [3.4, 0.9], text: { en: '[amber]NEXT SPRINT ↑', ko: '[amber]NEXT SPRINT ↑' }, style: 'neon' },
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
  { type: 'light', pos: [0, 7.0, -5], color: '#ffe8cc', intensity: 46, distance: 16 },
  { type: 'light', pos: [-6, L2 + 2.4, -34.4], color: '#ffd9a8', intensity: 8, distance: 9 },
  { type: 'light', pos: [-2, DECK_SOFFIT - 0.9, -45.0], color: '#fff1de', intensity: 18, distance: 14 },
  { type: 'light', pos: [7.8, DECK_SOFFIT - 1.2, -47], color: '#8fd0e6', intensity: 7, distance: 8 },
  // warm practical over the L1 workstations
  { type: 'light', pos: [-8.0, L1 + 2.7, -24.9], color: '#ffe2b8', intensity: 5, distance: 7 },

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
  lighting: 'office',     // the city of this preset lies below us: open sky in every window and over the roof (`atrium` stands between towers)
  parSeconds: 300,
  solids,
  props: [crate, stretch, mvp, mvp2, duck],
  elements,
  visual: VISUAL,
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
