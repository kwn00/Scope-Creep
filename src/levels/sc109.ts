/**
 * SC-109 — "Stakeholder Alignment". Precision & resource planning.
 *
 * The quarterly alignment summit in the 9th-floor boardroom. Three stakeholders, three plates with
 * different mass windows, three deliverables of different densities — and every stakeholder has a
 * space that caps how big a deliverable can get there:
 *
 *   FINANCE  a wall safe with 1.3 m of clearance, wants 450–1100 kg. Filling the safe, a cube weighs
 *            box 150·h³ ≤ 315 kg ✗, cabinet 90·h³ ≤ 189 kg ✗, story-point die 500·h³ ≤ 1050 kg ✓
 *            ⇒ only the dense die can make Finance happy.
 *   SALES    a stage-floored bay under a literal glass ceiling (3.0 m of clearance), wants
 *            2700–4500 kg ("THINK BIG"). Filling the bay: box ≤ 3870 kg ✓, cabinet ≤ 2320 kg ✗,
 *            die ≈ 12 900 kg (far too much — it would have to be shrunk, and then Finance has nothing).
 *   LEGAL    an in-tray on a counter, wants 4–12 kg ("keep it small") — the leftover, shrunk.
 *
 * With exactly three deliverables the assignment is forced: die → Finance, box → Sales, and the big
 * filing cabinet must be shrunk to pocket size for Legal (grab it from a couple of metres away, or
 * shrink it against a wall first). The HUD mass readout + plate readouts make every step legible;
 * the spec-sheet memo gives the densities per metre of height. The exit door needs all three plates
 * green at the same time (latching).
 *
 * Cheese closed by geometry: the safe mouth is 1.3 m tall (the player can't get in, nothing can be
 * bigger in there); nothing can get above the glass ceiling (sealed); the table and the counter are
 * solid blocks (nothing gets lost underneath); plates are far apart, so one prop never counts twice;
 * the player never counts on a plate. The room is closed, so no prop can be lost. The Sales plate
 * sits on a 0.35 m stage (it used to keep players off the pad while pads could pin them — fixed in
 * the engine; walking on it is fine now). Plates count only props at rest with their centre over the
 * pad: a deliverable sitting half in the safe mouth / on the counter's rim reads 0 kg on the readout.
 *
 * Look (docs/ART_BIBLE.md): one room, four worlds around the great table. A compass is woven into the navy carpet and
 * repeated by the ribs of the ceiling and the arms of the chandelier; each of its hands points at a stakeholder:
 *   west   FINANCE  an old banking hall: green marble, brass cages, a safe whose door hangs above it like a blade
 *   north  SALES    a glass stage in the sun. All its rays, folded sheet around the mouth, bars of its glass walls, stripes on
 *                   its floor, lie in planes through the axis x = 0, y = 1.62 m: from the middle they close to one sunburst
 *   east   LEGAL    oak, oxblood leather, glazed law books, a bench with drawers marked HERE, HERE and AND HERE
 *   south  YOU      the board's own side: walnut, navy curtains, windows, and a meter for what this meeting has cost
 * The light follows the puzzle: the three plates and their names are the brightest pools of their sides. The sun stands exactly
 * on the axis of the compass; it is the only party in this building that is aligned.
 * The lift lobby shows the result: the four marbles in step, a belt that sweeps up the walls and over the ceiling to the lift.
 *   colliders   furniture boxes, unchanged and hidden (`hide`), drawn by models on their bounds (`fit`)
 *   landmarks   tools/blender/landmarks/l109.py
 */
import type { ArchDef, ArchShape, DecorDef, DecorKind, LevelDef, SignDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, ArchRoom, archRoom, finishRoom, lettering, pane, spotLights } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, exitAt, onFloor, plate, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── spaces ─────────────────────────────
// Every surface gets a finish below, so the rooms are plain 'wall': a material that never shows would still be loaded.
const H = 4.0;

/** The boardroom. */
const R: RoomSpec = {
  x0: -7, z0: -12, x1: 7, z1: 0, height: H, floor: 'wall', ceiling: 'wall', lights: false,
  doors: [
    { side: 'n', at: 0, width: 5.2, height: 3.35 }, // Sales bay mouth
    { side: 'e', at: -2.5, width: 1.4, height: 2.4 }, // exit
  ],
  windows: [
    { side: 'w', at: -6, width: 2.4, height: 1.3, sill: 0.7, glass: false }, // the Finance safe
    { side: 's', at: -4.2, width: 3.0, height: 2.0, sill: 0.9 },
    { side: 's', at: 4.2, width: 3.0, height: 2.0, sill: 0.9 },
  ],
};
const EXIT_DOOR = R.doors![1];

/** Sales bay behind the north wall, under a glass ceiling, with a skylight above it. */
const BAY: RoomSpec = {
  x0: -2.6, z0: -17.2, x1: 2.6, z1: -12.2, height: H, omit: ['s'], floor: 'wall', ceiling: 'skyWindow', lights: false,
  windows: [{ side: 'n', at: 0, width: 4.0, height: 2.3, sill: 0.4 }],
};
/** The bay floor is a 0.35 m stage (above step height; the glass ceiling is measured from it). */
const STAGE = 0.35;
/** 3.0 m of clearance above the stage. */
const GLASS_CEIL = STAGE + 3.0;

/** Exit lobby east of the boardroom. */
const LOBBY: RoomSpec = {
  x0: 7.2, z0: -4.8, x1: 11.6, z1: -0.2, height: 3.4, omit: ['w'], floor: 'wall', ceiling: 'wall', lights: false,
};

/** Finance safe interior; the wall opening is exactly its 2.4 × 1.3 m mouth. */
const SAFE = { x0: -9.2, x1: -7.2, y0: 0.7, y1: 2.0, z0: -7.2, z1: -4.8 };

// ───────────────────────────── props ─────────────────────────────
const TABLE_TOP = 0.75;
const die = prop('die', 'die', -0.9, -6.0, { y: TABLE_TOP, rotY: 20 });
const crate = prop('crate', 'crate', 0.9, -6.0, { y: TABLE_TOP, rotY: -8, label: { en: 'Q4 ROADMAP', ko: '4분기 로드맵' } });
const cabinet = prop('cabinet', 'cabinet', -5.7, -10.9, { rotY: 0 });

// ───────────────────────────── set dressing helpers ─────────────────────────────
const NC = { collide: false } as const;

/** Hide boxes: they keep colliding exactly as before (gameplay unchanged); a decor model draws them. */
const hide = (boxes: SolidDef[]): SolidDef[] => boxes.map((s) => ({ ...s, visible: false }));

type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> & { grow?: Vec3 };

/** A decor model on the bounds of a cluster of boxes, standing on its floor. `grow` widens the box (world axes; height upwards). */
function fit(boxes: SolidDef[], kind: DecorKind, opts: FitOpts = {}): DecorDef {
  const { grow = [0, 0, 0], ...rest } = opts;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) {
    min[i] = Math.min(min[i], b.pos[i] - b.size[i] / 2);
    max[i] = Math.max(max[i], b.pos[i] + b.size[i] / 2);
  }
  let sx = max[0] - min[0] + grow[0], sz = max[2] - min[2] + grow[2];
  const sy = max[1] - min[1] + grow[1];
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, sy, sz], onFloor: true });
}

/** Boardroom chair (seat + back). */
function chair(x: number, z: number, facing: 'n' | 's'): SolidDef[] {
  const back = facing === 'n' ? 0.26 : -0.26;
  return [box([x, 0.23, z], [0.5, 0.46, 0.5], 'wallAccent'), box([x, 0.76, z + back], [0.5, 0.6, 0.06], 'trim')];
}
/** Potted plant (pot + foliage). */
const plant = (x: number, z: number, h: number): SolidDef[] => [
  box([x, 0.22, z], [0.5, 0.44, 0.5], 'concrete'), box([x, 0.44 + h / 2, z], [0.62, h, 0.62], 'grass'),
];

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────
/** Conference table: solid plinth (nothing can get lost underneath) + top. */
const TABLE = [boxFromTo([-2.7, 0, -6.6], [2.7, 0.69, -5.4], 'metal'), boxFromTo([-3.0, 0.69, -6.9], [3.0, TABLE_TOP, -5.1], 'wood')];
const CHAIRS = { sales: chair(-2.3, -4.5, 'n'), you: chair(2.3, -4.5, 'n'), finance: chair(-2.3, -7.5, 's'), legal: chair(2.3, -7.5, 's') };
/** Legal's counter with the in-tray plate on top. */
/** Its leather panels, behind the frames of landmark 1099: on a solid, light is exact. */
const BENCH_BODY = { min: [4.518, 0.11, -8.282], max: [6.482, 0.92, -6.118] } as const;
const LEGAL_BENCH = [boxFromTo([4.5, 0, -8.3], [6.5, 0.94, -6.1], 'trim'), boxFromTo([4.4, 0.94, -8.4], [6.6, 1.0, -6.0], 'wood')];
const CREDENZA = [boxFromTo([6.45, 0, -11.6], [7.0, 0.8, -9.0], 'wood')];
/** Was a wall screen; the glazed law books stand in the wall around it. */
const SCREEN = [box([6.96, 2.0, -10.3], [0.06, 1.1, 1.9], 'trim')];
const COOLER = [box([6.6, 0.5, -0.5], [0.4, 1.0, 0.4], 'metal'), box([6.6, 1.2, -0.5], [0.3, 0.4, 0.3], 'glass')];
const LOBBY_BENCH = [boxFromTo([8.0, 0, -4.7], [9.4, 0.45, -4.25], 'wood')];

// ───────────────────────────── the rays of the sunburst ─────────────────────────────
/** Height of the eye: all rays lie in planes through the line x = 0, y = AXIS. */
const AXIS = 1.62;
type Ray = { from: number; to: number; look: 'ivory' | 'gold' | 'coral' };
/** One half of the burst, straight down to straight up (degrees). The same sequence as landmark 1094. */
const RAYS: Ray[] = (() => {
  const seq: Array<[Ray['look'], number]> = [['ivory', 8], ['gold', 3.4], ['ivory', 8], ['coral', 1.6]];
  const out: Ray[] = [];
  for (let a = -52 - 2 * 21, j = 0; a < 90 - 1e-6; j++) {
    const [look, w] = seq[j % 4];
    out.push({ from: Math.max(-89.9, a), to: Math.min(90, a + w), look });
    a += w;
  }
  return out;
})();
const tan = (deg: number): number => Math.tan((deg * Math.PI) / 180);
/** Tenths of a millimetre: sines differ in the last digit between engines, and the bake knows the level by a hash of its numbers. */
const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const GOLD = '#efe2c8', CORAL = '#a8432c';
const paintOf = (r: Ray): { color: string; mat: 'gloss' | 'brass' } => (r.look === 'gold' ? { color: '#d9b06a', mat: 'brass' } : { color: CORAL, mat: 'gloss' });
const inStone = (s: ArchShape): ArchShape => ({ ...s, color: s.color === CORAL ? '#a94c36' : '#c8a05a', mat: 'limestone' });
const loud = RAYS.filter((r) => r.look !== 'ivory');
/** The rays on a floor `h` metres below the axis, as stripes along z from `y0` to `y1` (drawing coordinates, y = north). */
const floorRays = (h: number, reach: number, y0: number, y1: number): ArchShape[] => loud.filter((r) => r.from < -8).flatMap((r) => {
  const a = r4(Math.min(reach, h / tan(-r.from))), b = r4(Math.min(reach, h / tan(Math.max(0.1, -r.to))));
  return b - a < 0.004 ? [] : [-1, 1].map((s): ArchShape => ({ t: 'rect', x: s > 0 ? a : -b, y: y0, w: b - a, h: y1 - y0, ...paintOf(r) }));
});
/** The rays on a wall across the axis: wedges from its centre. */
const wallRays = (R0: number): ArchShape[] => loud.flatMap((r) => [-1, 1].map((s): ArchShape => {
  const p = (a: number): Vec2 => [r4(s * R0 * Math.cos((a * Math.PI) / 180)), r4(AXIS + R0 * Math.sin((a * Math.PI) / 180))];
  return { t: 'poly', pts: [[0, AXIS], p(r.from), p(r.to)], ...paintOf(r) };
}));
/** The rays on a side wall `d` metres from the axis: bands. */
const sideRays = (d: number, len: number): ArchShape[] => loud.filter((r) => r.from > -40 && r.to < 60).map((r): ArchShape => {
  const a = r4(AXIS + d * tan(r.from)), b = r4(AXIS + d * tan(r.to));
  return { t: 'rect', x: -len, y: a, w: 2 * len, h: b - a, ...paintOf(r) };
});

// ───────────────────────────── palette ─────────────────────────────
const WALNUT = 'walnut' as const, OAK = 'oak#a5733f' as const, BRASS = 'brass' as const, BRONZE = 'brass#8a6a42' as const, BLACK = 'paint#17181a' as const;
const NAVY = '#2d3f63', OXBLOOD = '#80372c', BANK = '#1f4a39';
/** Lower edge of the light trough that runs around the room as its cornice; everything on the walls ends below it. */
const CORNICE = 3.4;
const WARM = '#ffe2bb';

// ───────────────────────────── architecture ─────────────────────────────
const AR = archRoom(R), AB = archRoom(BAY), AL = archRoom(LOBBY);
const STAGE_BOX = new ArchRoom([-2.6, STAGE, -17.2, 2.6, GLASS_CEIL, -11.6]);
const RISER = new ArchRoom([-2.6, 0, -11.6, 2.6, STAGE, -8]);
/** The stage behind the lintel, from its floor to the glass ceiling. */
const HOUSE = new ArchRoom([-2.6, STAGE, -17.2, 2.6, GLASS_CEIL, -12.2]);
/** Glass side walls: middle and length. */
const GLAZED = { at: -13.7, w: 2.7, sill: 0.47, h: 2.8 };
const SAFE_BOX = new ArchRoom([SAFE.x0, SAFE.y0, SAFE.z0, SAFE.x1, SAFE.y1, SAFE.z1]);

/** Under the dropped ring of the coffer. */
const DROP = 0.34;
/** A track with a fitting per target: [z, height]. */
const track = (x: number, z0: number, z1: number, wallX: number, aim: Vec2[]): Extract<ArchDef, { kind: 'track' }> =>
  ({ kind: 'track', box: AR.box, from: [x, z0], to: [x, z1], aim: aim.map(([z, y]): Vec3 => [wallX, y, z]), drop: DROP });
// the two windows and the wheel of the safe, the pilasters between them
const bankTrack = track(-5.75, -10.9, -1.1, -7, [[-9.5, 2.4], [-7.82, 1.9], [-6, 2.85], [-4.18, 1.9], [-2.5, 2.4]]);
// books, the name, books, the way out
const lawTrack = track(5.75, -10.9, -2.2, 7, [[-10.5, 2.1], [-9.7, 2.1], [-7.2, 3.0], [-5.05, 2.0], [-4.3, 2.4], [-2.5, 2.9]]);
// curtains, the two mottos, the meter
const boardTrack: Extract<ArchDef, { kind: 'track' }> = {
  kind: 'track', box: AR.box, from: [-6.4, -1.3], to: [6.4, -1.3], drop: DROP,
  aim: ([[-6.0, 1.9], [-4.2, 2.9], [-2.35, 1.8], [0, 1.35], [2.35, 1.8], [4.2, 2.9], [6.0, 1.9]] as Vec2[]).map(([x, y]): Vec3 => [x, y, 0]),
};
// a bar under the lintel of the stage: two on the back wall, two on the walls beside it
const stageTrack: Extract<ArchDef, { kind: 'track' }> = {
  kind: 'track', box: HOUSE.box, from: [-2.58, -12.3], to: [2.58, -12.3], drop: 0.06, aim: [[-2.6, 1.95, -16.1], [-1.3, 1.5, -17.2], [1.3, 1.5, -17.2], [2.6, 1.95, -16.1]],
};

/** Carpet: a disc of navy with a compass; what lies outside belongs to the stakeholders. Drawing coordinates: x east, y north. */
const RC = 4.35;
const pol = (r: number, deg: number): Vec2 => [r4(r * Math.cos((deg * Math.PI) / 180)), r4(r * Math.sin((deg * Math.PI) / 180))];
const WOOL = 'carpetPlush#ffffff' as const;
/** A hand of the compass in two tones. */
const hand = (deg: number, len: number, w: number, light: string, dark: string): ArchShape[] => [
  { t: 'poly', pts: [[0, 0], pol(w, deg + 45), pol(len, deg)], color: light, mat: WOOL },
  { t: 'poly', pts: [[0, 0], pol(len, deg), pol(w, deg - 45)], color: dark, mat: WOOL },
];
/**
 * Border line of a sector: the sector between the corners `a` and `b` of the room, `wall` metres in from the wall, `side`
 * from the diagonals and outside the radius `r` of the carpet.
 */
function sectorBorder(a: Vec2, b: Vec2, wall: number, side: number, r: number): Vec2[] {
  const L = Math.hypot(...a);
  const cross = Math.sign(a[0] * b[1] - a[1] * b[0]);
  const u = (p: Vec2): Vec2 => [p[0] / L, p[1] / L];
  const nA: Vec2 = [-u(a)[1] * cross, u(a)[0] * cross], nB: Vec2 = [u(b)[1] * cross, -u(b)[0] * cross];
  // the wall runs along x or along y
  const k = Math.abs(a[1] - b[1]) < 1e-6 ? 1 : 0;
  const w = a[k] - Math.sign(a[k]) * wall;
  const far = (p: Vec2, n: Vec2): Vec2 => { const t = (w - side * n[k]) / u(p)[k]; return [r4(u(p)[0] * t + n[0] * side), r4(u(p)[1] * t + n[1] * side)]; };
  const near = (p: Vec2, n: Vec2): Vec2 => { const t = Math.sqrt(r * r - side * side); return [u(p)[0] * t + n[0] * side, u(p)[1] * t + n[1] * side]; };
  const qa = near(a, nA), qb = near(b, nB);
  const a1 = Math.atan2(qb[1], qb[0]);
  let a0 = Math.atan2(qa[1], qa[0]);
  while (a0 - a1 > Math.PI) a0 -= 2 * Math.PI;
  while (a1 - a0 > Math.PI) a0 += 2 * Math.PI;
  return [far(a, nA), far(b, nB), ...Array.from({ length: 25 }, (_, i): Vec2 => { const t = a1 + ((a0 - a1) * i) / 24; return [r4(r * Math.cos(t)), r4(r * Math.sin(t))]; })];
}
/** A cross joint at `y` through the marble of Finance, from the border along the wall to the border along the carpet. */
const HALF_SLAB = (y: number): Vec2[] => {
  const diag = -(Math.abs(y) * 7) / 6 - 0.52, ring = -Math.sqrt(Math.max(0, (RC + 0.42) ** 2 - y * y));
  return [[-6.6, y], [r4(Math.min(diag, ring)), y]];
};
const COMPASS: ArchShape[] = [
  ...[45, 135, 225, 315].flatMap((a) => hand(a, 2.75, 0.78, '#8f7f5e', '#66583b')),
  ...hand(180, 3.55, 1.05, '#3f9a74', '#215c47'),
  ...hand(90, 3.55, 1.05, '#cdbb93', '#7a4a3c'),
  ...hand(0, 3.55, 1.05, '#712c22', '#451711'),
  ...hand(270, 3.55, 1.05, '#9db0cc', '#5b7299'),
  { t: 'circle', x: 0, y: 0, r: 3.72, hole: 3.68, color: GOLD, mat: 'brass' },
  ...Array.from({ length: 64 }, (_, i): ArchShape => {
    const a = (i * 360) / 64, big = i % 4 === 0;
    return { t: 'line', pts: [pol(3.72, a), pol(big ? 4.02 : 3.86, a)], w: big ? 0.03 : 0.016, color: GOLD, mat: 'brass' };
  }),
];

/** Oxblood on the four sides of the bench. */
const BENCH_SIDES: ArchDef[] = (() => {
  const [x0, y0, z0] = BENCH_BODY.min, [x1, y1, z1] = BENCH_BODY.max;
  const leather = (w: number): ArchShape => ({ t: 'rect', x: -w / 2, y: 0, w, h: y1 - y0, color: '#7a3227', mat: 'leather' });
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, dx = x1 - x0, dz = z1 - z0;
  return arch(
    new ArchRoom([x0 - 1, y0, z0, x0, y1, z1]).paint('e', [mz, 0], [leather(dz)], { wear: 0 }), new ArchRoom([x1, y0, z0, x1 + 1, y1, z1]).paint('w', [mz, 0], [leather(dz)], { wear: 0 }),
    new ArchRoom([x0, y0, z0 - 1, x1, y1, z0]).paint('s', [mx, 0], [leather(dx)], { wear: 0 }), new ArchRoom([x0, y0, z1, x1, y1, z1 + 1]).paint('n', [mx, 0], [leather(dx)], { wear: 0 }),
  );
})();
const YOURS = sectorBorder([7, -6], [-7, -6], 0.66, 0.38, RC + 0.40);

const BOARDROOM_ARCH: ArchDef[] = arch(
  AR.skin({
    floor: { name: 'carpetPlush', tint: NAVY }, ceiling: { name: 'limewash', tint: '#e6dcc8' },
    n: { name: 'plaster', tint: '#d6c7a8' }, s: { name: 'plaster', tint: '#33456a' }, w: 'marbleGreen', e: { name: 'leatherPanel', tint: OXBLOOD },
  }),

  // ── floor: four worlds that meet on the diagonals
  AR.paint('floor', [0, -6], [
    { t: 'poly', pts: [[-7, 6], [7, 6], [0, 0]], color: '#d8cdb6', mat: 'limestone' },
    ...floorRays(AXIS, 7, 3, 6).map(inStone),
    { t: 'poly', pts: [[-7, -6], [-7, 6], [0, 0]], color: '#b9bdab', mat: 'marbleWhite' },
    { t: 'line', pts: sectorBorder([-7, -6], [-7, 6], 0.34, 0.34, RC + 0.36), w: 0.11, closed: true, color: '#ffffff', mat: 'marbleGreen' },
    // the slabs are 1.2 × 2.4 m from the origin of the world: halved by a joint, with a stone on every crossing
    ...[-10.8, -8.4, -3.6, -1.2].map((z): ArchShape => ({ t: 'line', pts: HALF_SLAB(-z - 6), w: 0.006, color: '#8f9384', mat: 'marbleWhite' })),
    ...[-6, -4.8].flatMap((x) => [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k): Vec2 => [x, k * 1.2]))
      .filter(([x, y]) => Math.hypot(x, y) > RC + 0.56 && Math.abs(y) < (-x * 6) / 7 - 0.62)
      .map(([x, y]): ArchShape => ({ t: 'rect', x: x - 0.09, y: y - 0.09, w: 0.18, h: 0.18, turn: 45, color: '#ffffff', mat: 'marbleGreen' })),
    { t: 'poly', pts: [[7, 6], [7, -6], [0, 0]], color: '#a87650', mat: 'herringbone' },
    { t: 'line', pts: sectorBorder([7, 6], [7, -6], 0.34, 0.34, RC + 0.36), w: 0.07, closed: true, color: '#3d2717', mat: 'herringbone' },
    // the board's own border, woven: two blues and gold lines
    ...([[0.30, '#3b5a8c'], [0.19, '#1b2d4d']] as Array<[number, string]>).map(([w, color]): ArchShape => ({ t: 'line', pts: YOURS, w, closed: true, color, mat: WOOL })),
    { t: 'line', pts: YOURS, w: 0.03, closed: true, color: '#8f7f5e', mat: WOOL },
    { t: 'line', pts: sectorBorder([7, -6], [-7, -6], 0.90, 0.62, RC + 0.64), w: 0.03, closed: true, color: '#8f7f5e', mat: WOOL },
    ...[[-7, 6], [7, 6], [7, -6], [-7, -6]].map((p): ArchShape => ({ t: 'line', pts: [[0, 0], p as Vec2], w: 0.05, color: GOLD, mat: 'brass' })),
  ], { wear: 0 }),
  AR.paint('floor', [0, -6], [{ t: 'circle', x: 0, y: 0, r: RC, color: '#263858', mat: WOOL }], { wear: 0 }),
  AR.paint('floor', [0, -6], [{ t: 'circle', x: 0, y: 0, r: RC + 0.03, hole: RC - 0.03, color: GOLD, mat: 'brass' }, ...COMPASS], { wear: 0 }),
  AR.paint('floor', [0, -6], [
    lettering('SALES', 0.19, '#d9c391', { align: 'c', y: 4.07, weight: 0.18, track: 0.3 }),
    lettering('FINANCE', 0.19, '#d9c391', { align: 'c', x: -4.07, turn: 90, weight: 0.18, track: 0.3 }),
    lettering('LEGAL', 0.19, '#d9c391', { align: 'c', x: 4.07, turn: -90, weight: 0.18, track: 0.3 }),
    lettering('YOU', 0.19, '#d9c391', { align: 'c', y: -4.27, weight: 0.18, track: 0.3 }),
  ], { wear: 0 }),

  // ── ceiling: round coffer, dark ring around it
  AR.top({ kind: 'coffers', mat: 'felt#5d4c3b', shape: 'round', grid: [1, 1], rib: 1.05, depth: 0.3, steps: 3, field: { name: 'plaster', tint: '#e9dfcd' }, bead: BRONZE, glow: { type: 'cove', color: WARM, flux: 8 } }),
  // above the cornice the walls are pale, so that its light is white and not green, red and blue
  AR.wall('sew', { kind: 'field', finish: { name: 'plaster', tint: '#cfc4b0' }, y: [CORNICE + 0.03, 3.74] }),
  // the cornice is a trough of light for the veneer around the coffer (landmark 1097); it ends on the corbels of the safe
  ...([['w', [-12, -7.74]], ['w', [-4.26, 0]], ['s', [-7, 7]], ['e', [-12, 0]]] as Array<['w' | 's' | 'e', Vec2]>)
    .map(([side, s]) => AR.wall(side, { kind: 'cove', mat: WALNUT, y: [CORNICE, CORNICE + 0.09], out: 0.13, s, glow: { color: WARM, flux: 4.5, look: 5 } })),

  // ── west: the banking hall
  // (not across the two back offices: the edges of its slabs would cross the recesses)
  // (every edge of a slab ends behind a pilaster or a post of the cages)
  ...([[[-12, -11.32], [0.18, CORNICE]], [[-11.32, -11], [0.18, CORNICE]], [[-11, -7.82], [0.18, 1.01]], [[-11, -7.82], [2.45, CORNICE]], [[-7.82, -4.18], [0.18, CORNICE]],
    [[-4.18, -1], [0.18, 1.01]], [[-4.18, -1], [2.45, CORNICE]], [[-1, -0.68], [0.18, CORNICE]], [[-0.68, 0], [0.18, CORNICE]]] as Array<[Vec2, Vec2]>)
    .map(([s, y]) => AR.wall('w', { kind: 'field', finish: 'marbleGreen', size: [1.2, 1.17], book: true, joint: BRONZE, s, y })),
  AR.wall('w', { kind: 'moulding', profile: 'skirtTall', mat: 'marbleDark' }),
  ...[-9.5, -2.5].map((at, i) => AR.wall('w', { kind: 'niche', at, w: 2.94, y: [1.02, 2.44], depth: 0.15, back: { name: 'feltPanel', tint: '#24443a' }, mat: WALNUT, glass: i === 1, glow: { color: WARM, flux: i ? 1.2 : 1.4, look: 3 } })),
  AR.wall('w', { kind: 'piers', style: 'fluted', mat: 'marble#cfcabb', at: [-11.32, -7.82, -4.18, -0.68], y: [0, CORNICE], w: 0.24, d: 0.03, base: 'marble#2a2c2b', capital: BRONZE }),

  // ── north: the front of the stage (the rays on the wall are landmark 1094)
  RISER.paint('n', [0, 0], wallRays(9), { wear: 0 }),
  RISER.add({ kind: 'strip', on: 'n', w: 0.03, lines: [[-2.55, 0.315, 2.55, 0.315]], glow: { color: '#fff1da', flux: 5, look: 6 } }),

  // ── east: the law library
  // flat leather on the wall itself, so that its light is sharp and clean; oak below, between and around the door
  AR.wall('e', { kind: 'panelling', mat: OAK, style: 'raised', bead: BRONZE, y: [0, 1.2], pitch: 0.86, s: [-8.77, -5.75], cap: OAK }),
  AR.wall('e', { kind: 'panelling', mat: OAK, style: 'raised', bead: BRONZE, y: [0, 1.2], pitch: 0.7, s: [-1.42, 0], cap: OAK }),
  AR.wall('e', { kind: 'panelling', mat: OAK, style: 'raised', bead: BRONZE, y: [0, 0.88], pitch: 0.8, s: [-12, -8.95], cap: OAK }),
  AR.wall('e', { kind: 'moulding', profile: 'line', mat: BRASS, at: 1.215, s: [-8.77, -5.75] }),
  // a board for notices: paper does not hang on upholstery
  AR.wall('e', { kind: 'field', finish: { name: 'plywood', tint: '#b07c4a' }, size: [1.78, 1.18], thick: 0.013, edge: BRONZE, s: [-8.09, -6.31], y: [1.27, 2.45] }),
  ...BENCH_SIDES,
  AR.wall('e', { kind: 'niche', at: -10.36, w: 2.5, y: [0.92, CORNICE - 0.02], depth: 0.165, back: { name: 'plaster', tint: '#2a1712' }, mat: OAK, glow: { color: WARM, flux: 6, look: 4 } }),
  AR.wall('e', { kind: 'niche', at: -4.66, w: 1.72, y: [0.14, CORNICE - 0.02], depth: 0.165, back: { name: 'plaster', tint: '#2a1712' }, mat: OAK, glow: { color: WARM, flux: 6, look: 4 } }),
  AR.wall('e', { kind: 'piers', style: 'fluted', mat: OAK, at: [-11.83, -8.88, -5.64, -3.66], y: [0, CORNICE], w: 0.22, d: 0.03, base: OAK, capital: OAK }),
  AR.wall('e', { kind: 'piers', style: 'flat', mat: OAK, at: [-3.415, -1.565], y: [0, CORNICE], w: 0.3, d: 0.018, base: OAK, capital: OAK }),
  AR.wall('e', { kind: 'moulding', profile: 'skirtTall', mat: OAK }),
  AR.wall('e', { kind: 'surround', style: 'bronze', to: 'doors' }),

  // ── south: the board
  AR.wall('s', { kind: 'panelling', mat: WALNUT, style: 'raised', y: [0, CORNICE + 0.02], rows: [0.82, 2.0, 0.55], pitch: 0.95, bead: BRONZE }),
  AR.wall('s', { kind: 'surround', style: 'bronze', to: 'windows' }, { kind: 'glazing', mat: BLACK, cols: 3, rows: 1, transom: 2.35 }),
  AR.wall('s', { kind: 'moulding', profile: 'skirtTall', mat: WALNUT }),

  bankTrack, lawTrack, boardTrack,
);

const BAY_ARCH: ArchDef[] = arch(
  AB.skin({ walls: { name: 'plaster', tint: '#c9bb9e' } }),
  STAGE_BOX.add({ kind: 'floor', finish: { name: 'limestone', tint: '#ddd2bb' } }),
  STAGE_BOX.paint('floor', [0, -14.4], floorRays(AXIS - STAGE, 2.6, -4, 4).map(inStone), { wear: 0 }),
  AB.paint('e', [-14.7, 0], sideRays(2.6, 3), { wear: 0 }),
  AB.paint('w', [-14.7, 0], sideRays(2.6, 3), { wear: 0 }),
  AB.paint('n', [0, 0], wallRays(6), { wear: 0 }),
  HOUSE.wall('new', { kind: 'moulding', profile: 'skirtTall', mat: 'gloss#2a2523' }, { kind: 'moulding', profile: 'line', mat: BRONZE, at: GLASS_CEIL - STAGE - 0.05, size: 3 }),
  AB.wall('n', { kind: 'surround', style: 'bronze', to: 'windows' }),
  stageTrack,
);

const SAFE_ARCH: ArchDef[] = arch(
  SAFE_BOX.add({ kind: 'strip', on: 'ceiling', w: 0.03, lines: [[-7.32, -7.1, -7.32, -4.9]], glow: { color: '#ffecd2', flux: 20, look: 6 } }),
  SAFE_BOX.add({ kind: 'strip', on: 'ceiling', w: 0.03, lines: [[-9.1, -7.1, -9.1, -4.9]], glow: { color: '#ffecd2', flux: 5, look: 4 } }),
);

/** Four marbles in step, at last: a belt around the walls, a path to the lift, and a frame that both run into. */
const BANDS = ['#ffffff', '#9a5444', '#e0d5bd', '#6079a3'] as const;
const BELT = 0.86, BAND = 0.19, GAP = 0.014;
/** Where the belt turns up: just before the front of the lift. */
const TURN = 8.80, LOBBY_H = LOBBY.height;
const belt = (i: number): Vec2 => [r4(BELT + (3 - i) * BAND), r4(BELT + (4 - i) * BAND - GAP)];
const stone = (i: number): { color: string; mat: 'marbleWhite' | 'marbleGreen' } => ({ color: BANDS[i], mat: i ? 'marbleWhite' : 'marbleGreen' });
/** A band along a wall that turns up to the ceiling. `k` = 1: x to the reader's right (north), -1: to the left (south). */
const sweep = (k: 1 | -1): ArchShape[] => {
  const L = (x0: number, y0: number, x1: number, y1: number, look: { color: string; mat: 'marbleWhite' | 'marbleGreen' | 'brass' }): ArchShape =>
    ({ t: 'poly', pts: ([[7.2, y0], [x1, y0], [x1, LOBBY_H], [x0, LOBBY_H], [x0, y1], [7.2, y1]] as Vec2[]).map(([x, y]): Vec2 => [r4(k * x), r4(y)]), ...look });
  return [
    L(TURN - GAP, BELT - GAP, TURN + 4 * BAND, BELT + 4 * BAND, { color: GOLD, mat: 'brass' }),
    ...BANDS.map((_, i) => { const [y0, y1] = belt(i), x0 = TURN + i * BAND; return L(x0, y0, x0 + BAND - GAP, y1, stone(i)); }),
  ];
};
const EDGE = { color: '#fff0dc', flux: 13, look: 6 };
const NIGHT = '#313e57';
/** Between the door and the belt the ceiling hangs lower: three round coffers, the small sisters of the one next door. */
const PORCH = new ArchRoom([LOBBY.x0, 0, LOBBY.z0, 8.70, 3.24, LOBBY.z1]);
/** Fluted above the belt; plain around the door, where there are words. */
const FLUTES = { name: 'flutedPlaster', tint: '#3d4d6c', scale: 2 } as const;
const LOBBY_ARCH: ArchDef[] = arch(
  AL.skin({ floor: { name: 'limestone', tint: '#a89b84' }, walls: FLUTES, w: { name: 'limewash', tint: NIGHT }, ceiling: { name: 'limewash', tint: '#35435d' } }),
  AL.part(LOBBY.x0, LOBBY.z0, 8.70, LOBBY.z1).top({ kind: 'coffers', mat: WALNUT, shape: 'round', grid: [1, 3], rib: 0.2, depth: 0.16, steps: 2, field: { name: 'plaster', tint: '#dcc394' }, bead: BRASS, glow: { type: 'cove', color: WARM, flux: 1.9, look: 4 } }),
  AL.paint('floor', [8.7, -2.5], [
    { t: 'rect', x: -1.5, y: -0.9, w: 4.6, h: 1.8, color: GOLD, mat: 'brass' },
    ...BANDS.map((_, i): ArchShape => ({ t: 'rect', x: -1.5, y: 0.88 - i * 0.44 - 0.42, w: 4.6, h: 0.4, ...stone(i) })),
  ], { wear: 0 }),
  AL.wall('nesw', { kind: 'panelling', mat: WALNUT, style: 'raised', y: [0, BELT - GAP], pitch: 0.86, bead: BRONZE, cap: false }),
  AL.paint('n', [0, 0], sweep(1), { wear: 0 }),
  AL.paint('s', [0, 0], sweep(-1), { wear: 0 }),
  AL.paint('ceiling', [0, 0], [
    { t: 'rect', x: TURN - GAP, y: -4.8, w: 4 * BAND + GAP, h: 4.6, color: GOLD, mat: 'brass' },
    ...BANDS.map((_, i): ArchShape => ({ t: 'rect', x: r4(TURN + i * BAND), y: -4.8, w: BAND - GAP, h: 4.6, ...stone(i) })),
  ], { wear: 0 }),
  AL.paint('w', [-2.5, 0], [
    { t: 'rect', x: -2.3, y: BELT - GAP, w: 4.6, h: 4 * BAND + GAP, color: GOLD, mat: 'brass' },
    ...BANDS.map((_, i): ArchShape => ({ t: 'rect', x: -2.3, y: belt(i)[0], w: 4.6, h: r4(BAND - GAP), ...stone(i) })),
    lettering('MINUTES WILL FOLLOW', 0.13, '#e9d9b4', { align: 'c', y: 2.92, weight: 0.17, track: 0.34 }),
  ], { wear: 0 }),
  AL.wall('nesw', { kind: 'moulding', profile: 'skirtTall', mat: 'marbleDark' }),
  AL.wall('es', { kind: 'surround', style: 'bronze', to: 'windows' }),
  AL.wall('w', { kind: 'surround', style: 'bronze', to: 'doors' }),
  PORCH.wall('nsw', { kind: 'moulding', profile: 'corniceSmall', mat: WALNUT }),
  AL.wall('e', { kind: 'moulding', profile: 'corniceSmall', mat: WALNUT }),
  AL.wall('ns', { kind: 'moulding', profile: 'corniceSmall', mat: WALNUT, s: [TURN + 4 * BAND + 0.1, 11.6] }),
  // the last line of the minutes is underlined
  AL.add({ kind: 'strip', on: 'w', w: 0.016, mat: BRASS, lines: [[-3.42, 2.8, -1.58, 2.8]], glow: { color: '#ffc27e', flux: 1.6, look: 1.3 } }),
  // two lines of light along the edges of the frame
  ...([[TURN - 0.06, BELT + 4 * BAND + 0.03], [TURN + 4 * BAND + 0.045, BELT - GAP]] as Vec2[]).flatMap(([x, y]) => [
    AL.add({ kind: 'strip', on: 'n', w: 0.034, mat: BRONZE, lines: [[x, y, x, LOBBY_H]], glow: EDGE }),
    AL.add({ kind: 'strip', on: 's', w: 0.034, mat: BRONZE, lines: [[x, y, x, LOBBY_H]], glow: EDGE }),
    AL.add({ kind: 'strip', on: 'ceiling', w: 0.034, mat: BRONZE, lines: [[x, -4.8, x, -0.2]], glow: EDGE }),
  ]),
);

const pointRing = (n: number, r: number, y: number, intensity: number): NonNullable<VisualDef['lights']> =>
  Array.from({ length: n }, (_, i) => {
    const [x, z] = pol(r, ((i + 0.5) * 360) / n);
    return { kind: 'point' as const, pos: [x, y, -6 + z] as Vec3, color: '#ffe6c4', intensity, radius: 0.18 };
  });

type Lamp = NonNullable<VisualDef['lights']>[number];
/** The cones of a track, each with its own candela, half angle and photometry; no visible beams. */
const lamps = (t: Extract<ArchDef, { kind: 'track' }>, set: Array<[number, number, Lamp['profile']] | null>): Lamp[] =>
  spotLights(t, { color: '#ffe6c4' }).flatMap((l, i) => { const s = set[i]; return s ? [{ ...l, intensity: s[0], angle: s[1], profile: s[2], beam: 0 }] : []; });
/**
 * The fittings of a track taken together as a wall washer: a band of light under the ceiling, `size` long. Notes hang on these walls;
 * light on paper is stored per corner from few samples, and many tight cones that pass it by would leave some corners without any.
 */
const wash = (pos: Vec3, at: Vec3, length: number, intensity: number): Lamp =>
  ({ kind: 'rect', pos, dir: [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]], right: pos[0] === at[0] ? [1, 0, 0] : [0, 0, 1], size: [length, 0.08], color: '#ffe6c4', intensity });
/** Even light from `pos` to `at`. */
const flood = (pos: Vec3, at: Vec3, intensity: number, angle = 16): Lamp =>
  ({ kind: 'spot', pos, dir: [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]], color: '#ffeed6', intensity, angle, penumbra: 0.9, profile: 'flood', beam: 0, radius: 0.2 });

const VISUAL: VisualDef = {
  zones: [R, BAY, LOBBY].map((r) => ({ min: [r.x0, 0, r.z0] as Vec3, max: [r.x1, r.height, r.z1] as Vec3 })),
  // due south, on the axis of the room: through the board's windows onto the carpet, through the roof of the stage onto its back
  // wall. (The glass walls beside the stage stand parallel to it: a pane that faced the sun would cut a hole into every shadow
  // in front of it, the wall of Sales included.)
  sun: { azimuth: 0, elevation: 40, intensity: 5.5, color: '#fff3e2' },
  sky: 0.75,
  exposure: 1.3,
  volumetric: 0.55,
  grade: { contrast: 0.96, adapt: 0.7, dust: 1 },
  arch: arch(BAY_ARCH, BOARDROOM_ARCH, SAFE_ARCH, LOBBY_ARCH),
  lights: [
    // the chandelier
    ...pointRing(8, 1.36, 2.76, 11),
    ...pointRing(4, 1.36, 3.62, 20),
    // the veneer over Sales: its wall has no cornice (the rays run up to the ceiling), the light comes up from the stage as if its floor threw it back
    { kind: 'rect', pos: [0, 3.15, -11.2], dir: [0, 1, 0.1], right: [1, 0, 0], size: [13.2, 0.1], color: '#ffdcae', intensity: 18 },
    // each side: its plate and its name come first, everything else stays a stop below
    ...lamps(bankTrack, [[44, 26, 'flood'], [40, 24, 'scallop'], [18, 40, 'flood'], [40, 24, 'scallop'], [44, 26, 'flood']]),
    wash([5.75, 3.5, -2.5], [7, 2.3, -2.5], 1.3, 75),
    wash([5.75, 3.5, -9.95], [7, 1.7, -9.95], 1.7, 165), wash([5.75, 3.5, -7.2], [7, 1.7, -7.2], 2.6, 34), wash([5.75, 3.5, -4.66], [7, 1.7, -4.66], 1.7, 170),
    ...lamps(boardTrack, [[34, 24, 'flood'], [8, 26, 'flood'], null, null, null, [8, 26, 'flood'], [34, 24, 'flood']]),
    wash([0, 3.5, -1.3], [0, 1.5, 0], 2.4, 42), ...[-2.75, 2.75].map((x) => wash([x, 3.5, -1.3], [x, 1.5, 0], 1.0, 120)),
    ...lamps(stageTrack, [[34, 26, 'scallop'], [40, 24, 'par'], [40, 24, 'par'], [34, 26, 'scallop']]).map((l, i) => ({ ...l, color: '#fff2dc', beam: i % 3 ? 0.6 : 0 })),
    // an even wash over the folded rays, and soft light for the two notices beside them
    ...[-4.6, 4.6].map((x) => ({ kind: 'rect' as const, pos: [x, 3.6, -11.1] as Vec3, dir: [0, -0.75, -0.66] as Vec3, right: [1, 0, 0] as Vec3, size: [3.2, 0.12] as Vec2, color: '#ffeacb', intensity: 17 })),
    // the shelves of the back offices, behind the bars
    ...[-3.55, -2.5, -1.45].map((z) => ({ kind: 'point' as const, pos: [-6.72, 1.42, z] as Vec3, color: WARM, intensity: 0.7 })),
    // names and notices get their light from the front: raking light turns every crease of the paper into a stain. It is strong and
    // the paper is toned instead: light per corner is sampled sparsely, and a weak lamp among many leaves dark corners
    flood([3.3, 3.5, -8.1], [4.45, 1.95, -12], 26), flood([-3.6, 3.5, -8.1], [-4.85, 1.95, -12], 26), flood([3.4, 3.55, -7.2], [7, 2.2, -7.2], 26, 25),
    flood([-3.8, 3.55, -6], [-6.95, 2.34, -6], 19, 22), flood([-4.0, 3.5, -9.5], [-6.94, 1.82, -9.5], 30, 24),
    flood([0, 3.6, -3.4], [0, 2.75, 0], 13, 28), flood([0, 3.6, -3.4], [0, 1.4, 0], 62, 16), flood([-4.2, 3.55, -2.9], [-4.2, 3.17, 0], 12, 30), flood([4.2, 3.55, -2.9], [4.2, 3.17, 0], 12, 30),
    // the plate of Finance: the sill and the tread are bright, the back of the safe stays dark behind the white die
    { kind: 'spot', pos: [-7.35, 1.97, -6], dir: [-0.75, -1, 0], color: '#ffecd2', intensity: 62, angle: 42, penumbra: 0.6, profile: 'flood', beam: 0 },
    // the filing cabinet waits in a pool of its own
    { kind: 'spot', pos: [-4.6, 3.6, -9.2], dir: [-1.1, -3.0, -1.7], color: '#ffeacb', intensity: 40, angle: 20, penumbra: 0.7, profile: 'spot', beam: 0 },
    // the in-tray: a reading light over the bench
    { kind: 'spot', pos: [5.1, 3.5, -7.4], dir: [0.12, -1, -0.04], color: '#ffe8c8', intensity: 62, angle: 30, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    // a little more air on the dark side
    ...[[4.1, -9.6], [4.1, -4.4]].map(([x, z]) => ({ kind: 'point' as const, pos: [x, 2.7, z] as Vec3, color: '#ffe6c4', intensity: 3.2, radius: 0.25 })),
    // the line of light under the rim of the table
    ...[-2.2, -1.1, 0, 1.1, 2.2].flatMap((x) => [-0.7, 0.7].map((z) => ({ kind: 'point' as const, pos: [x, 0.62, -6 + z] as Vec3, color: WARM, intensity: 0.42 }))),
    // the lift: a pool on its threshold, a lamp for the picture and one for the note
    { kind: 'spot', pos: [9.2, 3.34, -2.5], dir: [0.06, -1, 0], color: '#ffeacb', intensity: 60, angle: 32, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    // the bays beside it, from the lamps in them
    ...[-4.52, -0.48].map((z) => ({ kind: 'point' as const, pos: [10.55, 2.36, z] as Vec3, color: '#ffe2b8', intensity: 3.4, radius: 0.12 })),
    flood([8.1, 3.2, -3.1], [8.0, 2.45, -4.8], 18, 27), flood([8.1, 3.2, -1.9], [7.95, 2.4, -0.2], 9, 28),
  ],
};

// ───────────────────────────── decor ─────────────────────────────
const landmark = (variant: number, pos: Vec3, size: Vec3, rotY = 0, more: DecorOpts = {}): DecorDef => decor('landmark', pos, { size, rotY, variant, onFloor: false, ...more });

/** Conference microphone on the great table with its foot at x, z (from the middle of the table), turned to `yaw`. */
const microphone = (x: number, z: number, yaw: number): DecorDef => {
  const a = (yaw * Math.PI) / 180;
  return onFloor('landmark', x + 0.09 * Math.sin(a), -6 + z + 0.09 * Math.cos(a), TABLE_TOP, { size: [0.12, 0.39, 0.3], rotY: yaw, variant: 1098 });
};

/** The gong of the sales team; its plaque hangs 3.4 cm in front of the middle, 0.31 m above the floor. */
const GONG = { x: 6.02, z: -11.68, turn: -12 };
const GONG_PLATE: Vec3 = [r4(GONG.x + 0.034 * Math.sin((GONG.turn * Math.PI) / 180)), 0.31, r4(GONG.z + 0.034 * Math.cos((GONG.turn * Math.PI) / 180))];

const DECOR: DecorDef[] = [
  // ── landmarks
  landmark(1090, [0, H - 0.56, -6], [3.9, 1.12, 3.9]),
  landmark(1097, [0, H - 0.12, -6], [9.8, 0.24, 9.8]),
  landmark(1097, [0, 3.7 - 0.025, -6], [14, 0.05, 12]),
  landmark(1091, [-6.92, 1.85, -6.0], [3.4, 3.7, 0.16], 90),
  landmark(1092, [-7.03, 1.67, -9.5], [3.1, 3.34, 0.24], 90),
  landmark(1093, [-7.03, 1.67, -2.5], [3.1, 3.34, 0.24], 90),
  landmark(1094, [0, 1.85, -11.98], [14, 3.7, 0.04]),
  landmark(1095, [0, 1.55, -17.24], [4.0, 2.3, 0.06]),
  ...[-1, 1].map((s) => landmark(1095, [s * 2.576, GLAZED.sill + GLAZED.h / 2, GLAZED.at], [GLAZED.w + 0.06, GLAZED.h, 0.04], -90 * s)),
  landmark(1096, [7.067, 2.15, -10.36], [2.46, 2.44, 0.19], -90),
  landmark(1096, [7.067, 1.76, -4.66], [1.68, 3.22, 0.19], -90),
  landmark(1099, [6.95, 3.13, -7.2], [2.6, 0.52, 0.1], -90),
  landmark(1099, [6.97, 2.955, -2.5], [1.56, 0.87, 0.06], -90),
  landmark(1098, [0, 1.5, -0.03], [2.6, 1.3, 0.03], 180),

  // ── the great table, and four people who brought their own chairs
  fit(TABLE, 'landmark', { variant: 1098 }),
  onFloor('officeChair', -2.3, -7.5, 0, { size: [0.7, 1.16, 0.7], rotY: -6, variant: 2, color: '#1f5a44' }),
  onFloor('officeChair', 2.3, -7.5, 0, { size: [0.7, 1.16, 0.7], rotY: 14, variant: 2, color: OXBLOOD }),
  onFloor('officeChair', -2.3, -4.5, 0, { size: [0.66, 1.06, 0.66], rotY: 188, variant: 3, color: '#d2563b' }),
  onFloor('officeChair', 2.3, -4.5, 0, { size: [0.64, 1.02, 0.64], rotY: 168, variant: 0 }),
  // Finance: a machine of 1987 and what it printed
  onFloor('laptop', -2.3, -6.5, TABLE_TOP, { rotY: 174, variant: 3 }),
  onFloor('paperStack', -1.72, -6.5, TABLE_TOP, { rotY: 194, variant: 3 }),
  // Legal: files tied with red tape, a lamp to read the small print
  onFloor('paperStack', 2.3, -6.5, TABLE_TOP, { rotY: 186, variant: 2 }),
  onFloor('deskLamp', 1.72, -6.52, TABLE_TOP, { rotY: 205, variant: 1, color: '#7a2a20' }),
  // Sales: stickers and a sign that says who decides
  onFloor('laptop', -2.3, -5.5, TABLE_TOP, { rotY: 6, variant: 1 }),
  onFloor('deskClutter', -1.66, -5.48, TABLE_TOP, { rotY: -8, variant: 1 }),
  // you: notes from everybody
  onFloor('deskClutter', 2.25, -5.5, TABLE_TOP, { rotY: 10, variant: 0 }),
  onFloor('paperStack', 1.66, -5.46, TABLE_TOP, { rotY: -12, variant: 0 }),

  microphone(-1.8, 0.3, -20), microphone(1.8, 0.3, 20), microphone(-1.8, -0.3, -160), microphone(1.8, -0.3, 160),

  // ── Finance
  againstWall(R, 'w', 'bench', -2.5, { size: [1.9, 0.45, 0.46], variant: 1, color: BANK, gap: 0.05, blocksPlayer: true }),
  onFloor('tallPlant', -6.5, -0.6, 0, { size: [1.0, 2.2, 1.0], variant: 1 }),
  onFloor('tallPlant', -6.5, -11.5, 0, { size: [0.95, 2.45, 0.95], variant: 0, color: '#2b2d30' }),
  againstWall(R, 'w', 'trashBin', -1.05, { variant: 3 }),
  againstWall(R, 'w', 'magazineRack', -3.85, { variant: 1, gap: 0.05, blocksPlayer: true }),

  // ── Sales
  onFloor('filmLight', -3.0, -11.48, 0, { size: [0.85, 2.3, 0.85], rotY: 150, variant: 1, color: '#33302c', blocksPlayer: true }),

  landmark(1095, [GONG.x, 0.75, GONG.z], [0.78, 1.5, 0.42], GONG.turn, { blocksPlayer: true }),

  // ── Legal
  fit(LEGAL_BENCH, 'landmark', { rotY: -90, variant: 1099, color: OXBLOOD }),
  onFloor('deskLamp', 6.22, -6.3, 1.0, { rotY: -120, variant: 1, color: '#1f6a4c' }),
  onFloor('paperStack', 4.78, -6.3, 1.0, { rotY: -96, variant: 2 }),
  onFloor('deskClutter', 5.5, -6.28, 1.0, { rotY: -84, variant: 3 }),
  fit(CREDENZA, 'counter', { rotY: -90, variant: 2 }),
  onFloor('coffeeMachine', 6.72, -11.05, 0.8, { rotY: -90, variant: 2 }),
  onFloor('typewriter', 6.72, -10.2, 0.8, { rotY: -84, variant: 0 }),
  onFloor('paperStack', 6.72, -9.5, 0.8, { rotY: -100, variant: 1 }),
  onFloor('plant', 6.55, -5.0, 0, { size: [0.85, 1.35, 0.85], variant: 4, color: '#3a2018' }),
  onFloor('libraryLadder', 6.62, -4.06, 0, { size: [0.5, 2.7, 0.74], rotY: -90, variant: 0, blocksPlayer: true }),
  decor('exitSign', [6.952, 2.95, -2.5], { variant: 2, rotY: -90, onFloor: false }),
  wallDecor(R, 'e', 'fireExtinguisher', -1.565, 0.75, { variant: 3 }),
  ...[-3.415, -1.565].map((z) => wallDecor(R, 'e', 'wallSconce', z, 2.3, { size: [0.17, 0.34, 0.15], variant: 0 })),
  fit(COOLER, 'waterCooler', { rotY: -90, variant: 1, color: '#26344e' }),

  // ── the board's side: cases under the windows, heavy curtains, two lamps for the meter
  ...[-4.0, 4.2].map((x, i) => againstWall(R, 's', 'bookshelf', x, { size: [2.5, 0.84, 0.36], variant: i ? 5 : 1, blocksPlayer: true })),
  onFloor('globe', -4.9, -0.2, 0.84, { size: [0.34, 0.42, 0.34], variant: 1 }),
  onFloor('plant', -3.4, -0.2, 0.84, { size: [0.4, 0.5, 0.4], variant: 1 }),
  onFloor('plant', 3.4, -0.2, 0.84, { size: [0.36, 0.55, 0.36], variant: 2 }),
  onFloor('paperStack', 4.95, -0.2, 0.84, { rotY: 192, variant: 4 }),
  ...[-6.05, -2.38, 2.38, 6.05].map((x, i) => decor('curtain', [x, 0, -0.12], { size: [0.62, 3.36, 0.18], rotY: 180, variant: 0, color: i % 2 ? '#34486c' : '#2f4263' })),
  ...[-1.62, 1.62].map((x) => wallDecor(R, 's', 'wallSconce', x, 1.75, { size: [0.18, 0.4, 0.14], variant: 1 })),
  // the chair in the sun, for people who dial in from the same room
  // (a way of 0.8 m stays open to the corner behind it: nothing that rolls there may be lost)
  onFloor('armchair', -4.85, -1.5, 0, { rotY: 142, variant: 0, color: '#2b4266', blocksPlayer: true }),
  onFloor('sideTable', -4.35, -0.8, 0, { variant: 0, blocksPlayer: true }),
  onFloor('laptop', -4.35, -0.8, 0.5, { rotY: 150, variant: 0 }),

  // ── lift lobby
  landmark(1094, [10.55, 1.698, -2.5], [1.91, 3.39, 1.78], -90),
  fit(LOBBY_BENCH, 'bench', { variant: 1, color: '#7d3327' }),
  onFloor('tallPlant', 11.12, -4.3, 0, { size: [0.85, 2.1, 0.85], variant: 3, color: '#2b2d30' }),
  onFloor('plant', 11.15, -0.65, 0, { size: [0.75, 1.2, 0.75], variant: 1, color: '#2b2d30' }),
  onFloor('trashBin', 7.55, -4.5, 0, { variant: 3 }),
  ...[-4.1, -0.9].map((z) => wallDecor(LOBBY, 'w', 'wallSconce', z, 2.3, { size: [0.2, 0.36, 0.15], variant: 3 })),
  // one more in each of the bays beside the lift
  ...(['n', 's'] as const).map((side) => wallDecor(LOBBY, side, 'wallSconce', 10.55, 2.3, { size: [0.2, 0.36, 0.15], variant: 3 })),
  wallDecor(LOBBY, 'n', 'pictureFrame', 7.98, 2.47, { size: [1.12, 1.42, 0.05], variant: 5, label: { en: 'Equally unhappy', ko: '공평하게 불만족' } }),
];

// ───────────────────────────── level ─────────────────────────────
const FIN_PLATE: Vec3 = [-8.2, SAFE.y0, -6.0];
const SALES_PLATE: Vec3 = [0, STAGE, -14.7];
const LEGAL_PLATE: Vec3 = [5.5, 1.0, -7.6];

const METAL = { name: 'rivetSteel' as const };
const solids: SolidDef[] = [
  // the walls, with their reveals: brass-coloured lining in the mouth of the stage, steel in the mouth of the safe
  ...finishRoom(
    finishRoom(room(R), new ArchRoom([-2.6, 0, -12.2, 2.6, 3.35, -12]), { walls: { name: 'plaster', tint: '#b98f4a' }, ceiling: { name: 'plaster', tint: '#b98f4a' } }),
    new ArchRoom([-7.2, 0.7, -7.2, -7, 2.0, -4.8]), { walls: METAL, ceiling: METAL, floor: METAL },
  ),
  ...room(BAY),
  ...room(LOBBY),

  // ── Finance safe, built into the west wall
  ...[
    boxFromTo([SAFE.x0 - 0.2, 0, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y0, SAFE.z1 + 0.2], 'metal'),             // floor block
    boxFromTo([SAFE.x0 - 0.2, SAFE.y1, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y1 + 0.25, SAFE.z1 + 0.2], 'metal'), // ceiling
    boxFromTo([SAFE.x0 - 0.2, SAFE.y0, SAFE.z0 - 0.2], [SAFE.x0, SAFE.y1, SAFE.z1 + 0.2], 'metal'),      // back
    boxFromTo([SAFE.x0, SAFE.y0, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y1, SAFE.z0], 'metal'),                  // side
    boxFromTo([SAFE.x0, SAFE.y0, SAFE.z1], [SAFE.x1, SAFE.y1, SAFE.z1 + 0.2], 'metal'),                  // side
  ].map((s): SolidDef => ({ ...s, finish: METAL })),
  // its mouth: the plates run on to the brass frame, over the lining that every opening in a wall gets (blue-grey sheet)
  ...[
    boxFromTo([-7.2, SAFE.y0, SAFE.z0], [-7.0, SAFE.y1, SAFE.z0 + 0.016], 'metal'), boxFromTo([-7.2, SAFE.y0, SAFE.z1 - 0.016], [-7.0, SAFE.y1, SAFE.z1], 'metal'),
    boxFromTo([-7.2, SAFE.y1 - 0.016, SAFE.z0], [-7.0, SAFE.y1, SAFE.z1], 'metal'),
  ].map((s): SolidDef => ({ ...s, ...NC, finish: METAL })),

  // ── Sales bay: the stage (with an apron for the plate's readout), the glass ceiling, its bars (they follow the rays) and
  //    the city behind the back window
  { ...boxFromTo([-2.6, 0, -17.2], [2.6, STAGE, -11.6], 'wood'), finish: { name: 'plaster', tint: '#ddd2bb' } },
  boxFromTo([-2.6, GLASS_CEIL, -17.2], [2.6, GLASS_CEIL + 0.04, -12.2], 'glass'),
  ...[-1.62, -0.6, 0.6, 1.62].map((x): SolidDef => box([x, GLASS_CEIL + 0.08, -14.7], [0.07, 0.08, 5.0], 'metal', { ...NC, finish: { name: 'plaster', tint: '#3a3029' } })),
  ...[-13.9, -15.5].map((z): SolidDef => box([0, GLASS_CEIL + 0.08, z], [5.2, 0.07, 0.07], 'metal', { ...NC, finish: { name: 'plaster', tint: '#3a3029' } })),
  boxFromTo([-2.2, 0.3, -17.43], [2.2, 2.8, -17.41], 'skyWindow', NC),
  pane(BAY, 'w', GLAZED.at, GLAZED.w, GLAZED.sill, GLAZED.h),
  pane(BAY, 'e', GLAZED.at, GLAZED.w, GLAZED.sill, GLAZED.h),

  // ── Boardroom: the city outside the south windows
  boxFromTo([-5.9, 0.7, 0.21], [-2.5, 3.1, 0.23], 'skyWindow', NC),
  boxFromTo([2.5, 0.7, 0.21], [5.9, 3.1, 0.23], 'skyWindow', NC),

  // ── furniture colliders
  ...hide(TABLE),
  ...hide(CHAIRS.sales), ...hide(CHAIRS.you), ...hide(CHAIRS.finance), ...hide(CHAIRS.legal),
  ...hide(LEGAL_BENCH),
  // (in two parts: a sign settles on the solid behind it, and the labels of the drawers belong on the drawers)
  ...[[BENCH_BODY.min[2], -7.56], [-6.84, BENCH_BODY.max[2]]].map(([z0, z1]): SolidDef => (
    { ...boxFromTo([BENCH_BODY.min[0], BENCH_BODY.min[1], z0], [BENCH_BODY.max[0], BENCH_BODY.max[1], z1], 'wall'), ...NC, finish: { name: 'plaster', tint: '#4a1d17' } })),
  ...hide(CREDENZA), ...hide(SCREEN),
  ...hide(COOLER),
  ...hide(plant(-6.5, -0.6, 1.3)),
  ...hide(plant(6.55, -5.0, 1.0)),
  ...hide(plant(-6.5, -11.5, 1.6)),
  ...hide(LOBBY_BENCH),

  // ── lift lobby: tall windows left and right of the lift, one to the sun
  pane(LOBBY, 'e', -0.98, 0.9, 0.35, 2.05),
  pane(LOBBY, 'e', -4.02, 0.9, 0.35, 2.05),
];

export const level: LevelDef = {
  id: 'sc-109',
  order: 9,
  ticket: 'SC-109',
  title: { en: 'Stakeholder Alignment', ko: '이해관계자 정렬' },
  objective: {
    en: 'Make Finance, Sales and Legal happy at the same time. Three deliverables, three plates.',
    ko: '재무·영업·법무팀을 동시에 만족시키세요. 산출물 셋, 발판 셋.',
  },
  spawn: { pos: [0, 0, -1.3], yaw: 0 },
  killY: -10,
  lighting: 'office',
  parSeconds: 150,
  solids,
  props: [die, crate, cabinet],
  elements: [
    // plates + the door they open together
    plate('p-fin', 'fin', FIN_PLATE[0], FIN_PLATE[2], 450, { y: FIN_PLATE[1], size: [1.6, 1.6], maxMass: 1100 }),
    plate('p-sales', 'sales', SALES_PLATE[0], SALES_PLATE[2], 2700, { y: SALES_PLATE[1], size: [4.8, 4.6], maxMass: 4500 }),
    plate('p-legal', 'legal', LEGAL_PLATE[0], LEGAL_PLATE[2], 4, { y: LEGAL_PLATE[1], size: [1.4, 1.4], maxMass: 12 }),
    doorFor(R, EXIT_DOOR, { id: 'd-exit', requires: ['fin', 'sales', 'legal'], mode: 'all', latch: true }),
    exitAt(10.5, -2.5, 'w'),

    // stakeholder labels & demands
    { type: 'sign', pos: [-6.956, 2.345, -6.0], rotY: 90, size: [2.3, 0.4], text: { en: 'FINANCE', ko: '재무팀' }, style: 'label', finish: 'enamel', tint: '#d9cfb7' },
    { type: 'sign', pos: [-6.935, 1.82, -9.5], rotY: 90, size: [1.36, 1.04], text: {
      en: '[teal]FINANCE\n"We want SOLID numbers.\n450–1100 kg.\nAnd it goes in the safe."',
      ko: '[teal]재무팀\n"숫자는 묵직해야죠.\n450~1100kg.\n그리고 금고에 넣어 주세요."',
    }, style: 'memo', finish: 'letter', tint: '#c2b483' },
    { type: 'sign', pos: [0, 3.525, -11.945], rotY: 0, size: [1.5, 0.3], text: { en: '[amber]SALES', ko: '[amber]영업팀' }, style: 'neon', finish: 'smoked' },
    { type: 'sign', pos: [-4.85, 1.95, -11.955], rotY: 0, size: [1.52, 1.9], text: {
      en: '[coral]THINK BIG!\nSales wants 2700–4500 kg in the bay.\n(Mind the glass ceiling.)',
      ko: '[coral]크게 생각하라!\n영업팀은 2700~4500kg을 원합니다.\n(유리천장 주의)',
    }, style: 'poster', finish: 'brass' },
    { type: 'sign', pos: [-2.58, 1.9, -16.13], rotY: 90, size: [1.6, 1.0], text: {
      en: '[coral]Q4 PIPELINE\n↑ up and to the right ↑', ko: '[coral]4분기 파이프라인\n↑ 우상향 ↑',
    }, style: 'poster', finish: 'black' },
    { type: 'sign', pos: [2.58, 1.9, -16.13], rotY: -90, size: [1.5, 0.4], text: { en: 'Corner office (pending)', ko: '코너 오피스 (검토 중)' }, style: 'label', finish: 'enamel' },
    { type: 'sign', pos: [6.96, 2.66, -7.2], rotY: -90, size: [1.8, 0.37], text: { en: 'LEGAL', ko: '법무팀' }, style: 'label', finish: 'enamel', tint: '#d9cfb7' },
    // Right under the LEGAL plaque, above the in-tray counter.
    { type: 'sign', pos: [6.96, 1.86, -7.2], rotY: -90, size: [1.4, 0.98], text: {
      en: 'LEGAL\n"Keep it small.\n4–12 kg. Smaller.\nInitial here, here,\nand here."',
      ko: '법무팀\n"작게 해 주세요.\n4~12kg. 더 작게요.\n여기, 여기, 그리고\n여기에 서명하세요."',
    }, style: 'memo', finish: 'legal', tint: '#c4b87c' },

    // the brief + the spec sheet
    { type: 'sign', pos: [4.45, 1.95, -11.955], rotY: 0, size: [2.1, 1.53], text: {
      en: 'DELIVERABLE SPEC SHEET\nMass when 1 m tall:\nmoving box ........ 150 kg\nfiling cabinet ...... 90 kg\nstory-point die .. 500 kg\nTwice as tall = 8× the mass.',
      ko: '산출물 사양서\n높이 1m일 때 무게:\n이삿짐 박스 ......... 150kg\n서류 캐비닛 ........... 90kg\n스토리 포인트 주사위 .. 500kg\n키가 2배면 무게는 8배.',
    }, style: 'memo', finish: 'letter', tint: '#f7e6a6' },
    { ...wallSign(R, 's', 0, 2.76, [2.6, 0.66], {
      en: 'SC-109\nThree stakeholders. Three deliverables. Everyone happy AT THE SAME TIME.',
      ko: 'SC-109\n이해관계자 셋, 산출물 셋. 모두가 동시에 만족해야 합니다.',
    }, 'ticket'), pos: [0, 2.76, -0.04] },
    { ...wallSign(R, 's', -4.2, 3.17, [2.5, 0.32], {
      en: 'Alignment: when everyone is equally unhappy.',
      ko: '정렬: 모두가 똑같이 불만족한 상태.',
    }, 'label'), pos: [-4.2, 3.17, -0.04], finish: 'enamel', tint: '#1f3358' },
    { ...wallSign(R, 's', 4.2, 3.17, [2.5, 0.32], {
      en: 'Per my last email…',
      ko: '지난번 메일에서 말씀드렸듯이…',
    }, 'label'), pos: [4.2, 3.17, -0.04], finish: 'enamel', tint: '#1f3358' },
    { ...wallSign(R, 'e', -0.95, 2.0, [1.0, 0.55], { en: '[green]→ NEXT SPRINT', ko: '[green]→ NEXT SPRINT' }, 'arrow'), pos: [6.96, 2.0, -0.98] },
    { type: 'sign', pos: [7.98, 2.4, -0.24], rotY: 180, size: [1.36, 0.98], text: {
      en: 'Alignment achieved.\nNobody got what they asked for,\nso everyone got what they needed.',
      ko: '정렬 완료.\n아무도 원한 걸 받진 못했지만,\n모두 필요한 걸 받았습니다.',
    }, style: 'memo', finish: 'letter', tint: '#f7e6a6' },

    // small print
    ...[[0.772, 'HERE', '여기'], [0.546, 'HERE', '여기'], [0.32, 'AND HERE', '그리고 여기']].map(([y, en, ko]): SignDef =>
      ({ type: 'sign', pos: [4.497, y as number, -7.2], rotY: -90, size: [0.42, 0.092], text: { en: en as string, ko: ko as string }, style: 'label', finish: 'plastic', tint: '#2a1a12' })),
    { type: 'sign', pos: GONG_PLATE, rotY: GONG.turn, size: [0.54, 0.2], text: { en: 'RING WHEN ALIGNED\nLAST RUNG: 1987\nBY ACCIDENT', ko: '정렬되면 치세요\n마지막 타종: 1987년\n실수였음' }, style: 'label', finish: 'plastic', tint: '#2a1a12' },
    { type: 'sign', pos: [-7.044, 1.086, -2.4], rotY: 96, size: [0.24, 0.1], text: { en: 'BACK IN\nFIVE QUARTERS', ko: '5분기 후에\n돌아옵니다' }, style: 'label', finish: 'plastic', tint: '#3a2a1c' },
    { type: 'sign', pos: [-6.967, 0.475, -6.0], rotY: 90, size: [0.9, 0.08], text: { en: 'MIND THE BLADE', ko: '칼날 조심' }, style: 'label', finish: 'plastic', tint: '#1c1f22' },
    { type: 'sign', pos: [9.648, 3.262, -2.5], rotY: -90, size: [1.7, 0.18], text: { en: 'ALIGNED AT LAST', ko: '드디어 정렬' }, style: 'label', finish: 'painted', tint: '#f0e2c2' },

    // first-time hint
    {
      type: 'hint', pos: [0, 1, -2.4], size: [6, 2, 3],
      text: {
        en: 'Each space caps how big a deliverable can get. Density decides how heavy that is.',
        ko: '공간마다 키울 수 있는 크기가 정해져 있어요. 그 크기에서 얼마나 무거운지는 밀도가 정합니다.',
      },
    },

    // runtime lights for the fallback without a bake (≤ 6)
    { type: 'light', pos: [0, 3.0, -6.0], color: '#ffd6a0', intensity: 5, distance: 6 },
    { type: 'light', pos: [0, 2.9, -14.6], color: '#fff2dc', intensity: 6, distance: 8 },
    { type: 'light', pos: [9.0, 2.7, -2.5], color: '#ffe6c4', intensity: 5, distance: 7 },

    // furniture & set dressing (visual only)
    ...DECOR,
  ],
  visual: VISUAL,
};

// ───────────────────────────── solution ─────────────────────────────
const SAFE_AIM: Vec3 = [-8.15, 1.4, -6.0];
const BAY_AIM: Vec3 = [0, STAGE + 1.5, -15.1];
const LEGAL_AIM: Vec3 = [5.5, 1.15, -7.6];

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-arrival' },
  { op: 'expect', signal: 'fin', value: false },
  { op: 'expect', signal: 'sales', value: false },
  { op: 'expect', signal: 'legal', value: false },

  // ── The box goes to Sales: it fills the bay under the glass ceiling (~2.8 m, ~3400 kg).
  { op: 'walkTo', to: [0.9, -4.75], tol: 0.1 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'look', yaw: -90, pitch: 0 },
  { op: 'walkTo', to: [0.9, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [0.2, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [0.2, -7.2], tol: 0.1 },
  { op: 'lookAt', target: BAY_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 5.2 },
  { op: 'shot', name: '02-box-fills-sales-bay' },
  { op: 'drop' },
  { op: 'wait', steps: 80 },
  { op: 'expect', signal: 'sales', value: true },

  // ── The die goes to Finance: only the dense die gets past 450 kg in 1.3 m of clearance.
  { op: 'walkTo', to: [0.2, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-0.9, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-0.9, -4.75], tol: 0.1 },
  { op: 'lookAt', target: die.pos },
  { op: 'grab', expect: 'die' },
  { op: 'shot', name: '03-die-held-near' },
  { op: 'walkTo', to: [1.3, -4.4], tol: 0.1 },
  { op: 'lookAt', target: SAFE_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 6.2 },
  { op: 'shot', name: '04-die-fills-the-safe' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'fin', value: true },
  { op: 'expect', signal: 'sales', value: true },

  // ── The filing cabinet goes to Legal: grabbed from ~2 m away it comes out pocket-sized.
  { op: 'walkTo', to: [1.3, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-4.0, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-4.0, -9.6], tol: 0.08 },
  { op: 'lookAt', target: [-5.7, 0.6, -10.9] },
  { op: 'grab', expect: 'cabinet' },
  { op: 'look', yaw: -60, pitch: 0 },
  { op: 'walkTo', to: [-3.4, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.4, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [4.1, -7.6], tol: 0.08 },
  { op: 'lookAt', target: LEGAL_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 0.36 },
  { op: 'expect', heldScaleMax: 0.5 },
  { op: 'shot', name: '05-cabinet-pocket-sized' },
  { op: 'drop' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'legal', value: true },
  { op: 'expect', signal: 'fin', value: true },
  { op: 'expect', signal: 'sales', value: true },

  // ── Out through the (latched) door to the NEXT SPRINT elevator.
  { op: 'walkTo', to: [3.6, -3.2], tol: 0.25 },
  { op: 'lookAt', target: [7.0, 1.5, -2.5] },
  { op: 'wait', steps: 30 },
  { op: 'shot', name: '06-aligned-door-open' },
  { op: 'walkTo', to: [6.3, -2.5], tol: 0.2 },
  { op: 'walkTo', to: [8.2, -2.5], tol: 0.25 },
  { op: 'walkTo', to: [10.5, -2.5], tol: 0.3 },
];
