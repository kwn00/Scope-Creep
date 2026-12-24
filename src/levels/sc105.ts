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
 *
 * Look (docs/ART_BIBLE.md): two worlds. A fussy 1950s waiting room in cream, sage and bottle-green tile, whose two carved
 * service windows say at a glance which one is open. Then the records library: green walls, oak, a slatted vault and a
 * brass telescope as big as a car. The telescope, its beam and a red line in the parquet all point at the same thing, the one
 * cold room in the house: the vault with its scale; the sun lies on the way there. The eye chart on the west wall tests who
 * in the company can still read the scope.
 *   colliders   furniture boxes, unchanged and hidden (`hide`); decor fitted to their bounds draws them (`fit`)
 *   the rest    decor without colliders (`blocksPlayer` where one could walk into it), `visual.arch`, `visual.lights`,
 *               kept clear of both windows, the way up the stairs and everything around the chute
 */
import type { ArchDef, ArchShape, BakedLightDef, DecorDef, DecorKind, Face, Finish, LevelDef, SignDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, archRoom, ArchRoom, lettering, pane, run } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, exitAt, onFloor, plate, prop, room, stairs, wall, wallDecor, wallSign,
  type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

// Every surface gets a finish below, so the rooms are all plain 'wall': a material that never shows would still be loaded.

const A: RoomSpec = {
  x0: -5, z0: -8, x1: 5, z1: 0, height: 3.4, floor: 'wall', ceiling: 'wall', lights: false,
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
  x0: -3.6, z0: -10.4, x1: -0.4, z1: -8.2, height: 3.0, omit: ['s'], floor: 'wall', ceiling: 'wall', lights: false,
};
/** "Express lane" booth behind the glass window (empty, closed since forever). */
const X: RoomSpec = {
  x0: -0.2, z0: -10.0, x1: 4.8, z1: -8.2, height: 3.0, omit: ['s', 'w'], floor: 'wall', ceiling: 'wall', lights: false,
};

const HB = 7.4;      // archive hall height
const MZ = 3.6;      // mezzanine floor top
const MZ_T = 0.2;    // mezzanine slab thickness
const B: RoomSpec = {
  x0: 5.2, z0: -13.0, x1: 17.0, z1: 0, height: HB, omit: ['w'], floor: 'wall', ceiling: 'wall', lights: false,
  // NEXT SPRINT doorway on the mezzanine level (an opening with a 3.6 m sill).
  windows: [{ side: 'n', at: 13.7, width: 1.6, height: 2.6, sill: MZ, glass: false }],
};

/** Records vault: under the mezzanine, no door. Its floor is one big scale. */
const V = { x0: 5.2, z0: -13.0, x1: 9.2, z1: -10.4 };
/** Document chute (open slot, narrower than the player) and glass floor panel, both over the vault. */
const CHUTE = { x0: 8.35, z0: -12.6, x1: 8.9, z1: -10.8 };
const GLASSF = { x0: 5.7, z0: -12.5, x1: 7.4, z1: -10.9 };
/** Sheet steel that lines the chute (m). */
const LINER = 0.008;

/** Stairs to the mezzanine: 0.15 m risers (the controller's real autostep limit is ≈0.19 m). */
const STAIR_N = 24;
const STAIR_RUN = 0.26;

const E: RoomSpec = { x0: 12.4, z0: -16.2, x1: 15.0, z1: -13.2, y: MZ, height: 3.4, omit: ['s'], floor: 'wall', ceiling: 'wall', lights: false };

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

/** Thin steel frame ring (non-colliding) around a floor opening. */
function frameRing(h: Rect, y: number, w = 0.06): SolidDef[] {
  const t = (a: Vec3, b: Vec3) => boxFromTo(a, b, 'metal', { collide: false, finish: PAINTED_IRON });
  return [
    t([h.x0 - w, y, h.z0 - w], [h.x1 + w, y + 0.006, h.z0]),
    t([h.x0 - w, y, h.z1], [h.x1 + w, y + 0.006, h.z1 + w]),
    t([h.x0 - w, y, h.z0], [h.x0, y + 0.006, h.z1]),
    t([h.x1, y, h.z0], [h.x1 + w, y + 0.006, h.z1]),
  ];
}

// ───────────────────────────── palette ─────────────────────────────

const CREAM = '#ebe4cf', SAGE = '#7d9477', BOTTLE = '#2f5742', LIBRARY = '#48674d', OXBLOOD = '#6d2a24', GOLD = '#c9a45c';
/** Every painted surface is one material, so that the level stays small. */
const PAINTED_IRON = { name: 'plaster', tint: '#1d2220' } as const;
const OAK = 'oak#c4ac90' as const, OAK_DARK = 'oak#8d775f' as const, BRASS = 'brass' as const, IRON = 'paint#1b211e' as const, PAINT = 'paint#e9dfc4' as const;

/**
 * Lamp canopy over a row of bookcases: lid, cheeks and an apron `out` metres off the wall. The lamp hangs right behind the
 * apron, in front of the books (canopyLamp), so that it lights their backs and not the top of the case.
 */
function canopy(side: 'n' | 's', a: number, b: number, y0: number, y1: number, out: number): SolidDef[] {
  const wood = { collide: false, finish: { name: 'oakPlank', tint: '#a08a72' } } as const;
  const z = (d: number) => (side === 's' ? -d : B.z0 + d);
  return ([
    [[a - 0.04, y1, z(0)], [b + 0.04, y1 + 0.03, z(out + 0.02)]],
    [[a - 0.04, y0, z(0)], [a, y1, z(out)]],
    [[b, y0, z(0)], [b + 0.04, y1, z(out)]],
    [[a - 0.04, y0, z(out)], [b + 0.04, y1, z(out + 0.02)]],
  ] as Array<[Vec3, Vec3]>).map(([p, q]) => boxFromTo([p[0], p[1], Math.min(p[2], q[2])], [q[0], q[1], Math.max(p[2], q[2])], 'wood', wood));
}

/** Middle of the telescope that hangs over the reading table. */
const SCOPE: Vec3 = [11.0, 4.87, -4.0];

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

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
    box([x, 0.72, bz], [0.46, 0.52, 0.06], 'trim'),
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
 * Archive shelving unit: end panels, a back panel and boards, with rows of archive boxes. Long axis along z unless
 * `alongX`. Solid as a whole (a back panel fills it), so nothing slips in.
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
      const bh = Math.min(0.42, (h - 0.1) / boards - 0.12);
      out.push(box(at(-0.12, by + 0.02 + bh / 2, 0), sz(len - 0.6, bh, D - 0.08), 'cardboard'));
    }
  }
  return out;
}

const NC = { collide: false } as const;

/** Hide boxes: they keep colliding exactly as before (gameplay unchanged); a decor model draws them. */
const hide = (boxes: SolidDef[]): SolidDef[] => boxes.map((s) => ({ ...s, visible: false }));

/** Bounds of a set of unrotated boxes. */
function bounds(parts: SolidDef[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of parts) for (let i = 0; i < 3; i++) {
    min[i] = Math.min(min[i], s.pos[i] - s.size[i] / 2);
    max[i] = Math.max(max[i], s.pos[i] + s.size[i] / 2);
  }
  return { min, max };
}

type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> & { grow?: Vec3 };

/** A decor model on the bounds of a cluster of boxes; `rotY` turns it (0 = front +Z), `grow` enlarges it (height upwards). */
function fit(boxes: SolidDef[], kind: DecorKind, opts: FitOpts = {}): DecorDef {
  const { grow = [0, 0, 0], ...rest } = opts;
  const { min, max } = bounds(boxes);
  let sx = max[0] - min[0] + grow[0], sz = max[2] - min[2] + grow[2];
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, max[1] - min[1] + grow[1], sz], onFloor: true });
}

/** `n` models side by side along the longer side of a cluster (shelving); `rotY` picks the front. */
function fitRow(boxes: SolidDef[], kind: DecorKind, variants: number[], opts: FitOpts = {}): DecorDef[] {
  const { min, max } = bounds(boxes);
  const { grow = [0, 0, 0], ...rest } = opts;
  const alongX = max[0] - min[0] >= max[2] - min[2];
  const len = alongX ? max[0] - min[0] : max[2] - min[2], u = len / variants.length;
  return variants.map((variant, i) => {
    const o = (alongX ? min[0] : min[2]) + u * (i + 0.5);
    const pos: Vec3 = alongX ? [o, min[1], (min[2] + max[2]) / 2] : [(min[0] + max[0]) / 2, min[1], o];
    return decor(kind, pos, { ...rest, variant, size: [u, max[1] - min[1] + grow[1], alongX ? max[2] - min[2] : max[0] - min[0]], rotY: rest.rotY ?? (alongX ? 0 : 90), onFloor: true });
  });
}

const BENCH_W = bench(-2.4, -3.6, 2.4, 's'), BENCH_E = bench(2.4, -3.6, 2.4, 's');
const FORMS_TABLE = box([-4.4, 0.35, -5.8], [0.8, 0.7, 0.8], 'wood');
const COOLER = [box([4.55, 0.45, -1.0], [0.4, 0.9, 0.4], 'metal'), box([4.55, 1.12, -1.0], [0.3, 0.44, 0.3], 'glass')];
/** Take-a-number dispenser between the windows. */
const DISPENSER = [box([0.3, 0.6, -7.75], [0.06, 1.2, 0.06], 'metal'), box([0.3, 1.32, -7.75], [0.28, 0.26, 0.2], 'wallAccent')];
const PLANT_SW = plant(-4.5, -0.5), PLANT_NE = plant(4.5, -7.5, 1.5);
const EXPRESS_DESK = box([2.6, 0.4, -9.5], [1.6, 0.8, 0.7], 'wood');
const EXPRESS_CHAIR = box([2.6, 0.5, -9.95], [0.5, 1.0, 0.08], 'trim');
const EXPRESS_PLANT = plant(4.3, -9.6, 0.9);

const STACK_X = [10.2, 12.2, 14.2];
const STACKS = STACK_X.map((x) => shelf(x, -10.6, 4.0, 2.4));
const READING_TABLE = [
  box([10.5, 0.72, -3.6], [2.4, 0.06, 1.1], 'wood'),
  box([9.45, 0.345, -3.6], [0.1, 0.69, 0.9], 'metal'),
  box([11.55, 0.345, -3.6], [0.1, 0.69, 0.9], 'metal'),
];
const READING_CHAIRS = [chair(9.9, -2.75, 's'), chair(11.1, -2.75, 's'), chair(9.9, -4.45, 'n'), chair(11.1, -4.45, 'n')];
const UNFILED_A = [box([7.0, 0.25, -6.2], [0.6, 0.5, 0.45], 'cardboard'), box([7.05, 0.7, -6.2], [0.55, 0.4, 0.42], 'cardboard')];
const UNFILED_B = [box([7.7, 0.25, -6.3], [0.6, 0.5, 0.45], 'cardboard')];
const PLANT_HALL_1 = plant(6.0, -0.6, 1.6), PLANT_HALL_2 = plant(7.4, -0.6, 1.2);
const LADDER = box([14.2, 1.3, -8.45], [0.5, 2.6, 0.06], 'metal', { rot: [-12, 0, 0] });

const SHELF_M1 = shelf(10.7, -12.62, 2.6, 2.2, true, MZ), SHELF_M2 = shelf(15.9, -12.62, 2.0, 2.2, true, MZ);
const TPS_DESK = box([11.4, MZ + 0.375, -8.4], [1.6, 0.75, 0.8], 'wood');

const COLLIDERS: SolidDef[] = [
  BENCH_W, BENCH_E, [FORMS_TABLE], COOLER, DISPENSER, PLANT_SW, PLANT_NE, [EXPRESS_DESK, EXPRESS_CHAIR], EXPRESS_PLANT,
  ...STACKS, READING_TABLE, ...READING_CHAIRS, UNFILED_A, UNFILED_B, PLANT_HALL_1, PLANT_HALL_2, [LADDER],
  SHELF_M1, SHELF_M2, [TPS_DESK],
].flatMap(hide);

// ───────────────────────────── stairs ─────────────────────────────

const STAIR_Z0 = -7.4 + STAIR_N * STAIR_RUN;
const RISE = MZ / STAIR_N;
const RAIL_X = 15.66;
const nosingY = (z: number): number => RISE + ((STAIR_Z0 - z) / STAIR_RUN) * RISE;
/** Trigonometry differs in the last decimals between JavaScript engines, and the fingerprint of the baked light would notice. */
const exact = (x: number): number => Math.round(x * 1e5) / 1e5;
const RAIL_LEN = exact(Math.hypot((STAIR_N - 1) * STAIR_RUN, (STAIR_N - 1) * RISE));
const RAIL_ZC = STAIR_Z0 - ((STAIR_N - 1) * STAIR_RUN) / 2;
const RAIL_ROT: Vec3 = [exact((Math.atan2(RISE, STAIR_RUN) * 180) / Math.PI), 0, 0];
/** Wainscot along the stair wall: from the panelled corner at the foot up to the one of the gallery, RAKE_H above the noses. */
const RAKE_H = 0.58, RAKE_Z0 = -1.1, RAKE_Z1 = -7.14;
const RAKE_ZC = (RAKE_Z0 + RAKE_Z1) / 2, RAKE_LEN = exact((RAKE_Z0 - RAKE_Z1) * Math.hypot(1, RISE / STAIR_RUN));
const RUNNER = '#7c3129';

/** Treads with an oxblood runner; on the open (west) side black steel rods, a round oak handrail (HALL_ARCH) and two newel posts. */
const STAIR_DRESS: SolidDef[] = [
  ...Array.from({ length: STAIR_N }, (_, i): SolidDef[] => {
    const top = (i + 1) * RISE, z1 = STAIR_Z0 - i * STAIR_RUN;
    const cloth = { collide: false, finish: { name: 'carpetPlush', tint: RUNNER } } as const;
    return [
      boxFromTo([15.86, top, z1 - STAIR_RUN], [16.74, top + 0.008, z1 + 0.012], 'carpet', cloth),
      boxFromTo([15.86, top - RISE + 0.008, z1], [16.74, top, z1 + 0.008], 'carpet', cloth),
    ];
  }).flat(),
  box([RAIL_X, nosingY(RAIL_ZC) + 0.89, RAIL_ZC], [0.036, 0.012, RAIL_LEN], 'metal', { collide: false, rot: RAIL_ROT, finish: PAINTED_IRON }),
  box([RAIL_X, nosingY(RAIL_ZC) + 0.12, RAIL_ZC], [0.03, 0.03, RAIL_LEN], 'metal', { collide: false, rot: RAIL_ROT, finish: PAINTED_IRON }),
  ...Array.from({ length: STAIR_N * 2 - 3 }, (_, k): SolidDef => {
    const i = k + 1, z = STAIR_Z0 - (i + 0.5) * (STAIR_RUN / 2);
    const post = i % 12 === 0, y0 = post ? (Math.floor(i / 2) + 1) * RISE : nosingY(z) + 0.12, y1 = nosingY(z) + 0.885;
    const w = post ? 0.045 : 0.018;
    return boxFromTo([RAIL_X - w / 2, y0, z - w / 2], [RAIL_X + w / 2, y1, z + w / 2], 'metal', { collide: false, finish: PAINTED_IRON });
  }),
  // the wall side: a raking cap over the wainscot (HALL_ARCH paints the wood under it)
  box([16.984, nosingY(RAKE_ZC) + RAKE_H - 0.02, RAKE_ZC], [0.032, 0.05, RAKE_LEN], 'wood', { collide: false, rot: RAIL_ROT, finish: { name: 'oakPlank', tint: '#a37a54' } }),
];

// ───────────────────────────── decor ─────────────────────────────

/**
 * Waiting-room windows: cream linings over the dark automatic ones, and glazing bars in front of the frosted panes (4 across,
 * 2 high). `along` = the wall runs along x.
 */
function sash(along: 'x' | 'z', at: number, width: number, face: number, into: 1 | -1): SolidDef[] {
  const paint = { collide: false, finish: { name: 'plaster', tint: '#e9dfc4' } } as const;
  const y0 = 0.95, y1 = 2.45, a = at - width / 2, b = at + width / 2;
  // d: metres into the wall
  const bx = (s0: number, s1: number, h0: number, h1: number, d0: number, d1: number): SolidDef => {
    const p = face + into * d0, q = face + into * d1, lo = Math.min(p, q), hi = Math.max(p, q);
    return along === 'x' ? boxFromTo([s0, h0, lo], [s1, h1, hi], 'trim', paint) : boxFromTo([lo, h0, s0], [hi, h1, s1], 'trim', paint);
  };
  return [
    bx(a, a + 0.016, y0, y1, -0.006, 0.2), bx(b - 0.016, b, y0, y1, -0.006, 0.2), bx(a + 0.016, b - 0.016, y1 - 0.016, y1, -0.006, 0.2),
    ...[1, 2, 3].map((i) => { const m = a + (width * i) / 4, w = i === 2 ? 0.027 : 0.018; return bx(m - w, m + w, y0 + 0.04, y1 - 0.04, 0.056, 0.077); }),
    bx(a + 0.04, b - 0.04, 1.68, 1.722, 0.0555, 0.077),
  ];
}
const SASHES: SolidDef[] = [...sash('x', -2.6, 2.6, 0, 1), ...sash('x', 2.6, 2.6, 0, 1), ...sash('z', -4, 3.0, -5, -1)];

/** Schoolhouse lamps of the waiting room: [x, z]. */
const WAITING_LAMPS: Vec2[] = [-3.2, 0, 3.2].flatMap((x): Vec2[] => [[x, -2.1], [x, -5.9]]);
const RECEPTION_DECOR: DecorDef[] = [
  // The two service windows: one lit and polished, one shut since 2019.
  decor('landmark', [-2.0, 0, -8], { size: [3.0, 3.2, 0.42], variant: 1051, color: '#d2c7a8' }),
  decor('landmark', [2.6, 0, -8], { size: [2.6, 3.2, 0.42], variant: 1051, color: '#cdc4a9' }),
  onFloor('landmark', 0.3, -7.75, 0, { size: [0.3, 1.45, 0.26], variant: 1053, color: '#c2452f' }),
  wallDecor(A, 'n', 'wallClock', 0.4, 2.62, { size: [0.5, 0.5, 0.07], variant: 4 }),
  // Benches with their backs to the light; somebody has left for lunch, in 1987.
  fit(BENCH_W, 'landmark', { rotY: 180, variant: 1056, grow: [0, 0, 0.05] }),
  fit(BENCH_E, 'landmark', { rotY: 180, variant: 1056, grow: [0, 0, 0.05] }),
  onFloor('paperStack', -1.7, -3.66, 0.44, { size: [0.3, 0.05, 0.24], rotY: 24, variant: 3 }),
  onFloor('coatRack', 4.62, -6.55, 0, { rotY: -60, variant: 4, blocksPlayer: true }),
  ...WAITING_LAMPS.map(([x, z]) => decor('pendantLamp', [x, A.height - 0.35, z], { size: [0.42, 0.7, 0.42], variant: 7, color: '#2f5a45' })),
  // Forms corner.
  fit([FORMS_TABLE], 'counter', { variant: 22, rotY: 90, color: SAGE }),
  againstWall(A, 'w', 'cardCatalog', -7.2, { size: [1.1, 1.25, 0.46], variant: 2, color: '#7f9a7c', blocksPlayer: true }),
  onFloor('deskClutter', -4.74, -7.0, 1.25, { rotY: 80, variant: 3 }),
  onFloor('deskLamp', -4.76, -7.52, 1.25, { rotY: 60, variant: 5, color: '#5f8069' }),
  onFloor('paperStack', -4.76, -7.26, 1.25, { rotY: 95, variant: 4 }),
  againstWall(A, 'w', 'magazineRack', -1.35, { size: [0.62, 1.2, 0.3], variant: 1, blocksPlayer: true }),
  fit(PLANT_SW, 'plant', { variant: 3, grow: [0.1, 0.25, 0.1] }),
  fit(PLANT_NE, 'plant', { variant: 0, grow: [0, -0.1, 0], color: '#4a5d52' }),
  onFloor('trashBin', 4.72, -5.62, 0, { variant: 3, blocksPlayer: true }),
  onFloor('floorLamp', 4.6, -0.35, 0, { size: [0.44, 1.65, 0.44], variant: 0, blocksPlayer: true }),
  // Three radiators under the windows, on from June to August.
  onFloor('landmark', -4.91, -4.0, 0, { size: [1.8, 0.68, 0.16], rotY: 90, variant: 1052, color: '#d8d0b6', blocksPlayer: true }),
  ...[-2.6, 2.6].map((x) => onFloor('landmark', x, -0.09, 0, { size: [1.8, 0.68, 0.16], rotY: 180, variant: 1052, color: '#d8d0b6', blocksPlayer: true })),
  // East wall: everything one needs for a long wait.
  againstWall(A, 'e', 'vendingMachine', -2.15, { variant: 2, blocksPlayer: true }),
  fit(COOLER, 'waterCooler', { rotY: -90, variant: 1 }),
  wallDecor(A, 'e', 'fireExtinguisher', -5.3, 0.72, { rotY: -90, variant: 3 }),
  wallDecor(A, 'w', 'pictureFrame', -6.55, 2.05, { size: [0.62, 0.8, 0.04], variant: 3, label: { en: 'THE FOUNDER, WAITING', ko: '기다리는 창업자' } }),
  wallDecor(A, 'w', 'pictureFrame', -1.35, 2.0, { size: [0.56, 0.72, 0.04], variant: 6, label: { en: 'OUR VALUES: PATIENCE', ko: '우리의 가치: 인내' } }),
  // Wooden blinds inside the reveals, pulled up as far as they still go.
  decor('blinds', [-2.6, 2.094, 0.026], { size: [2.55, 0.67, 0.05], rotY: 180, variant: 1 }),
  decor('blinds', [2.6, 2.144, 0.026], { size: [2.55, 0.57, 0.05], rotY: 180, variant: 1 }),
  decor('blinds', [-5.026, 2.194, -4], { size: [2.95, 0.47, 0.05], rotY: 90, variant: 1 }),
];

/** Express lane, seen through the glass: the clerk has been replaced. */
const EXPRESS_DECOR: DecorDef[] = [
  fit([EXPRESS_DESK], 'desk', { variant: 1 }),
  // (his feet are in the floor behind the desk: the window is low)
  onFloor('mannequin', 2.72, -9.82, -0.46, { size: [0.5, 1.78, 0.32], rotY: 6, variant: 2 }),
  decor('monitor', [2.1, 0.8, -9.42], { rotY: 10, variant: 21, label: { en: 'BE RIGHT BACK', ko: '곧 돌아옵니다' }, onFloor: true }),
  onFloor('deskLamp', 3.2, -9.62, 0.8, { rotY: -20, variant: 1, color: '#2f6b4c' }),
  onFloor('deskClutter', 2.66, -9.3, 0.8, { rotY: 4, variant: 3 }),
  fit(EXPRESS_PLANT, 'plant', { variant: 4 }),
  onFloor('boxStack', 0.55, -9.6, 0, { size: [0.8, 1.5, 0.6], variant: 3 }),
];

/** Schoolhouse lamps of the hall and the gallery: [x, z, height of the lower edge, width]. */
const HALL_LAMPS: Array<[number, number, number, number]> = [[7.3, -1.9, 4.3, 0.64], [14.4, -1.9, 4.3, 0.64], [10.6, -9.9, 6.0, 0.5], [14.6, -9.0, 6.0, 0.5]];
/** Bays of the iron stacks from the back wall to the hall: which filling (landmark 1054) and which way round. */
const STACK_BAYS: Array<Array<[number, 90 | -90]>> = [[[3, 90], [4, -90], [5, 90], [0, 90]], [[5, -90], [3, 90], [4, 90], [1, 90]], [[4, 90], [5, 90], [3, -90], [2, 90]]];
const HALL_DECOR: DecorDef[] = [
  // The Long View hangs over the reading table and looks at the vault scale.
  ...[1050, 1058].map((variant) => decor('landmark', [SCOPE[0], SCOPE[1] - 1.56, SCOPE[2]], { size: [3.75, 3.96, 4.9], rotY: 208.2, variant, color: '#1f8a80' })),
  // An eye test for the whole company, large enough to be read from the gallery.
  decor('landmark', [5.245, 3.46, -1.42], { size: [1.4, 2.5, 0.06], rotY: 90, variant: 1059 }),
  ...HALL_LAMPS.map(([x, z, y, w]) => decor('pendantLamp', [x, (y + HB) / 2, z], { size: [w, HB - y, w], variant: 7, color: '#2f5a45' })),
  // Reading room.
  fit(READING_TABLE, 'meetingTable', { variant: 1 }),
  onFloor('landmark', 9.9, -2.75, 0, { size: [0.5, 0.96, 0.54], rotY: 186, variant: 1057 }),
  onFloor('landmark', 11.1, -2.75, 0, { size: [0.5, 0.96, 0.54], rotY: 172, variant: 1057 }),
  onFloor('landmark', 9.9, -4.45, 0, { size: [0.5, 0.96, 0.54], rotY: -5, variant: 1057 }),
  onFloor('landmark', 11.1, -4.45, 0, { size: [0.5, 0.96, 0.54], rotY: 14, variant: 1057 }),
  onFloor('deskLamp', 9.95, -3.6, 0.75, { size: [0.3, 0.46, 0.3], rotY: 0, variant: 1, color: '#1f7a50' }),
  onFloor('deskLamp', 11.05, -3.6, 0.75, { size: [0.3, 0.46, 0.3], rotY: 180, variant: 1, color: '#1f7a50' }),
  onFloor('paperStack', 10.5, -3.34, 0.75, { rotY: -8, variant: 2 }),
  onFloor('paperStack', 11.35, -3.9, 0.75, { rotY: 25, variant: 5 }),
  onFloor('typewriter', 10.48, -3.86, 0.75, { rotY: 184, variant: 0 }),
  onFloor('deskClutter', 9.62, -3.3, 0.75, { size: [0.36, 0.14, 0.24], rotY: 20, variant: 3 }),
  // South wall: three cases of bound minutes and the ladder that reaches the interesting ones.
  ...[8.9, 10.9, 12.9].map((x, i) => decor('bookshelf', [x, 0, -0.19], { size: [2.0, 3.1, 0.36], rotY: 180, variant: [1, 5, 9][i], blocksPlayer: true })),
  onFloor('libraryLadder', 8.2, -0.68, 0, { size: [0.52, 3.0, 0.62], rotY: 180, variant: 1, blocksPlayer: true }),
  // The house colours over the foot of the stairs.
  wallDecor(B, 's', 'banner', 15.95, 4.98, { size: [1.1, 2.6, 0.04], variant: 1, color: '#7c2f28' }),
  // lamps in the dark corner beside the door and at the foot of the stairs
  wallDecor(B, 's', 'wallSconce', 6.75, 2.2, { size: [0.17, 0.36, 0.15], variant: 0 }),
  wallDecor(B, 'w', 'wallSconce', -0.95, 2.2, { size: [0.17, 0.36, 0.15], variant: 0 }),
  onFloor('globe', 5.8, -1.97, 0, { size: [0.7, 1.05, 0.7], variant: 0, blocksPlayer: true }),
  // West wall, north of the door: card index and books up to the vault.
  onFloor('cardCatalog', 5.46, -6.35, 0, { size: [1.7, 1.25, 0.5], rotY: 90, variant: 1, blocksPlayer: true }),
  onFloor('deskLamp', 5.44, -5.72, 1.25, { rotY: 70, variant: 1, color: '#1f7a50' }),
  onFloor('deskClutter', 5.46, -6.3, 1.25, { rotY: 84, variant: 1 }),
  onFloor('paperStack', 5.46, -6.85, 1.25, { rotY: 95, variant: 2 }),
  ...[-8.15, -9.45].map((z, i) => decor('bookshelf', [5.39, 0, z], { size: [1.3, 3.0, 0.36], rotY: 90, variant: [13, 17][i], blocksPlayer: true })),
  onFloor('infoTotem', 5.42, -2.62, 0, { size: [0.6, 1.85, 0.28], rotY: 90, variant: 1, color: '#22382c', label: { en: 'READING ROOM', ko: '열람실' }, blocksPlayer: true }),
  // Under the stairs every step has its shelf.
  ...[2.72, 2.16, 1.58, 1.0].map((h, i) => decor('bookshelf', [15.43, 0, -6.72 + i], { size: [0.98, h, 0.32], rotY: -90, variant: [37, 41, 45, 49][i], blocksPlayer: true })),
  // Waiting to be filed, since the merger: the truck, and the truck after the budget cuts. (No boxes here: boxes are what one takes.)
  fit(UNFILED_A, 'trolley', { variant: 3, rotY: 90, color: '#7c3129' }),
  fit(UNFILED_B, 'trolley', { variant: 3, rotY: 90, color: '#7c3129', grow: [0, 0.06, 0] }),   // its tray is level with the collider
  fit(PLANT_HALL_1, 'tallPlant', { variant: 3, grow: [0.3, 0.7, 0.3] }),
  fit(PLANT_HALL_2, 'plant', { variant: 3, grow: [0.1, 0.2, 0.1] }),
  // The stacks, under iron columns that carry the gallery.
  ...STACK_BAYS.flatMap((row, i) => row.map(([fill, rotY], j) => onFloor('landmark', STACK_X[i], -12.1 + j, 0, { size: [1, 2.4 + fill / 100, 0.55], rotY, variant: 1054, color: '#5c6b54' }))),
  ...[9.52, 12.52, 15.42].map((x) => decor('column', [x, 0, -7.58], { size: [0.26, MZ - MZ_T - 0.26, 0.26], variant: 0, color: '#33503f', blocksPlayer: true })),
  onFloor('libraryLadder', 14.2, -8.32, 0, { size: [0.5, 2.6, 0.56], rotY: 0, variant: 1, blocksPlayer: true }),
  ...[-12.45, -11.99, -11.53, -11.07].map((z, i) => againstWall(B, 'e', 'filingCabinet', z, { variant: 2 + (i % 2), color: '#5d7462', blocksPlayer: true })),
  againstWall(B, 'e', 'printer', -9.6, { size: [0.7, 1.15, 0.62], variant: 1, blocksPlayer: true }),
  againstWall(B, 'e', 'filingCabinet', -10.45, { variant: 1, color: '#8a5a3a', blocksPlayer: true }),
  onFloor('deskLamp', 16.66, -12.42, 1.32, { size: [0.3, 0.46, 0.3], rotY: -70, variant: 1, color: '#1f7a50' }),
  wallDecor(B, 'e', 'pictureFrame', -11.7, 2.18, { size: [1.15, 0.8, 0.04], variant: 7, label: { en: 'FLOOR PLAN, PROBABLY', ko: '아마도 평면도' } }),
  // Newel posts of the stairs.
  onFloor('landmark', RAIL_X, STAIR_Z0 + 0.05, 0, { size: [0.12, 1.2, 0.12], variant: 1056 }),
  onFloor('landmark', RAIL_X, -7.21, MZ, { size: [0.12, 1.2, 0.12], variant: 1056 }),
  // Up the stairs the founder comes closer.
  wallDecor(B, 'e', 'pictureFrame', -0.55, 1.75, { size: [0.3, 0.4, 0.04], variant: 3, label: { en: 'THE FOUNDER', ko: '창업자' } }),
  wallDecor(B, 'e', 'pictureFrame', -1.98, 2.3, { size: [0.52, 0.7, 0.04], variant: 3, label: { en: 'THE FOUNDER, CLOSER', ko: '가까워진 창업자' } }),
  wallDecor(B, 'e', 'pictureFrame', -3.78, 3.27, { size: [1.02, 1.36, 0.04], variant: 3, label: { en: 'THE FOUNDER, TOO CLOSE', ko: '너무 가까운 창업자' } }),
];

const MEZZ_DECOR: DecorDef[] = [
  ...fitRow(SHELF_M1, 'bookshelf', [21, 25], { grow: [0, 0.6, 0] }),
  ...fitRow(SHELF_M2, 'bookshelf', [29, 33], { grow: [0, 0.6, 0] }),
  // The registrar's desk, with a view over everything.
  fit([TPS_DESK], 'desk', { variant: 1, rotY: 180 }),
  onFloor('officeChair', 11.45, -9.0, MZ, { rotY: 8, variant: 2, blocksPlayer: true }),
  decor('monitor', [11.75, MZ + 0.75, -8.25], { rotY: 172, variant: 20, label: { en: 'TPS REPORT v38', ko: 'TPS 보고서 v38' }, onFloor: true }),
  onFloor('deskLamp', 10.8, -8.25, MZ + 0.75, { rotY: 190, variant: 1, color: '#1f7a50' }),
  onFloor('deskClutter', 11.2, -8.5, MZ + 0.75, { rotY: 186, variant: 3 }),
  onFloor('trashBin', 10.32, -8.3, MZ, { variant: 3, blocksPlayer: true }),
  // Two opal lamps say which door matters.
  ...[12.64, 14.76].map((x) => wallDecor(B, 'n', 'wallSconce', x, MZ + 2.2, { size: [0.17, 0.36, 0.15], variant: 0 })),
  wallDecor(B, 'n', 'pictureFrame', 6.3, MZ + 2.14, { size: [0.95, 0.68, 0.04], variant: 7, label: { en: 'DOCUMENT CHUTE, SECTION A TO A', ko: '서류 투입구 단면도' } }),
  // Lookout.
  onFloor('mannequin', 7.35, -7.98, MZ, { size: [0.5, 1.78, 0.36], rotY: 14, variant: 2, blocksPlayer: true }),
  onFloor('tallPlant', 9.0, -7.95, MZ, { size: [0.7, 1.7, 0.7], variant: 1 }),
  // Under the east windows.
  onFloor('cardCatalog', 16.76, -10.35, MZ, { size: [1.5, 0.68, 0.44], rotY: -90, variant: 1, blocksPlayer: true }),
  onFloor('cardCatalog', 16.76, -11.95, MZ, { size: [1.5, 0.68, 0.44], rotY: -90, variant: 1, blocksPlayer: true }),
  onFloor('plant', 16.76, -11.2, MZ + 0.68, { size: [0.4, 0.55, 0.4], variant: 4 }),
  onFloor('globe', 16.76, -12.35, MZ + 0.68, { size: [0.34, 0.5, 0.34], variant: 1 }),
  onFloor('paperStack', 16.74, -10.1, MZ + 0.68, { rotY: -80, variant: 2 }),
  // The reading corner keeps to the parapet: large boxes that miss the chute come to rest further north.
  onFloor('floorLamp', 5.55, -9.5, MZ, { variant: 1, blocksPlayer: true }),
  onFloor('sideTable', 5.5, -9.0, MZ, { variant: 0, blocksPlayer: true }),
  onFloor('paperStack', 5.5, -9.0, MZ + 0.5, { size: [0.28, 0.08, 0.2], rotY: 30, variant: 2 }),
  onFloor('armchair', 5.9, -8.17, MZ, { rotY: 118, variant: 0, color: OXBLOOD, blocksPlayer: true }),
];

const LOBBY_DECOR: DecorDef[] = [
  decor('pendantLamp', [13.7, MZ + 3.14, -14.1], { size: [0.36, 0.52, 0.36], variant: 7, color: '#2f5a45' }),
  // A to M (the wider half) and N to Z, on both walls
  decor('landmark', [12.415, MZ, -13.98], { size: [1.46, 2.6, 0.03], rotY: 90, variant: 1055 }),
  decor('landmark', [12.415, MZ, -15.43], { size: [1.44, 2.6, 0.03], rotY: 90, variant: 1055 }),
  decor('landmark', [14.985, MZ, -15.42], { size: [1.46, 2.6, 0.03], rotY: -90, variant: 1055 }),
  decor('landmark', [14.985, MZ, -13.97], { size: [1.44, 2.6, 0.03], rotY: -90, variant: 1055 }),
];

const VAULT_DECOR: DecorDef[] = [
  decor('landmark', [7.2, 0.02, V.z0 + 0.015], { size: [3.96, 3.1, 0.03], variant: 1054 }),
];

// ───────────────────────────── props ─────────────────────────────

const form = prop('form', 'crate', -4.4, -5.8, { y: 0.7, label: { en: 'FORM 27-B', ko: '서식 27-B' } });
const formCopy = prop('form2', 'crate', -4.3, -2.2, { rotY: 20, label: { en: 'FORM 27-B (COPY)', ko: '서식 27-B (사본)' } });
const tps19 = prop('tps19', 'crate', 14.2, -9.4, { y: MZ, rotY: 8, label: { en: 'TPS 2019', ko: 'TPS 보고서 2019' } });
const tps20 = prop('tps20', 'crate', 14.85, -10.2, { y: MZ, rotY: -12, label: { en: 'TPS 2020', ko: 'TPS 보고서 2020' } });
const tps21 = prop('tps21', 'crate', 14.3, -11.0, { y: MZ, rotY: 30, label: { en: 'TPS 2021', ko: 'TPS 보고서 2021' } });
const cabinet = prop('cabinet', 'cabinet', 12.55, -12.3, { y: MZ, rotY: 0 });

// ───────────────────────────── architecture ─────────────────────────────

const EAST_WINDOWS = [-1.3, -3.9, -6.5, -9.1, -11.7], SOUTH_WINDOWS = [8.3, 10.9, 13.5], WEST_WINDOWS = [-9.1, -11.7];

/** Reveals and everything else that no cladding reaches. */
const lined = (tint: string) => (s: SolidDef): SolidDef => (s.material === 'wall' && !s.finish ? { ...s, finish: { name: 'plaster', tint } } : s);
/** The low walls under the two service windows end in green marble: a pale sill would outshine the display behind it. */
const counterTop = (s: SolidDef): SolidDef => (Math.abs(s.pos[2] + 8.1) < 0.02 && Math.abs(s.size[1] - 0.55) < 0.01 ? { ...s, finish: { pz: { name: 'plaster', tint: CREAM }, nz: { name: 'plaster', tint: CREAM }, py: 'marbleGreen' } } : s);
const allFaces = (f: Finish): Record<Face, Finish> => ({ px: f, nx: f, py: f, ny: f, pz: f, nz: f });
/** Thin boards inside walls and ceilings (see `solids`). */
const BEHIND: SolidDef[] = ([
  [[-5, A.height + 0.02, -8], [5, A.height + 0.06, 0]],
  [[5.2, HB + 0.02, -13], [17, HB + 0.06, 0]],
  [[17.02, 0, -13], [17.06, HB, 0]],
  [[5.2, 0, 0.02], [17, HB, 0.06]],
  [[5.12, A.height + 0.1, -13], [5.16, HB, 0]],
  [[5.2, 0, -13.18], [12.86, HB, -13.14]],
  [[14.54, 0, -13.18], [17, HB, -13.14]],
  [[12.86, MZ + 2.66, -13.18], [14.54, HB, -13.14]],
] as Array<[Vec3, Vec3]>).map(([a, b]) => boxFromTo(a, b, 'wall', { collide: false, finish: { name: 'plaster', tint: LIBRARY } }));
/**
 * Oak rails: the second line of the cornice covers the first centimetres of the wall, where light from the cove seeps through;
 * the picture rail covers the joint between the two storeys of the west wall. Boards, 3.6 cm deep: the kit paints everything that
 * stands closer to the wall in the colour of the wall.
 */
const RAILS: SolidDef[] = ([
  [[5.2, 6.62, -0.036], [17, 6.67, 0]],
  [[16.964, 6.62, -12.1], [17, 6.67, -0.036]],
  [[5.2, 6.62, -12.964], [5.236, 6.67, -0.036]],
  [[5.2, 6.62, -13], [9.36, 6.67, -12.964]],
  [[5.19, 3.36, -7.38], [5.246, 3.42, -0.036]],
  [[5.19, 3.36, -0.036], [7.84, 3.42, 0]],
  [[13.96, 3.36, -0.036], [17, 3.42, 0]],
] as Array<[Vec3, Vec3]>).map(([a, b]) => boxFromTo(a, b, 'trim', { collide: false, finish: { name: 'oakPlank', tint: '#a08a72' } }));
/** Behind the crossings of the plaster beams in the waiting room: otherwise lit ceiling sparkles through hair cracks there. */
const CROSSINGS: SolidDef[] = [0, 1, 2, 3].flatMap((i) => [0, 1, 2].map((j): SolidDef => box([-4.83 + i * 3.22, 3.275, -7.61 + j * 3.72], [0.3, 0.02, 0.3], 'trim', { collide: false, finish: { name: 'plaster', tint: CREAM } })));
const steel = (s: SolidDef): SolidDef => (s.material === 'metal' ? { ...s, finish: { name: 'rivetSteel', tint: '#aeb8bf' } } : s);

const RA = archRoom(A), RI = archRoom(I), RX = archRoom(X), RB = archRoom(B), RE = archRoom(E);
/** The ground floor under the gallery, the vault, the gallery itself and the face of its parapet (its `n` side). */
const RU = new ArchRoom([5.2, 0, -13, 17, MZ - MZ_T, -7.4]);
const RV = new ArchRoom([V.x0, 0, V.z0, V.x1, MZ - MZ_T, V.z1]);
/** In front of the glass of the vault. */
const RF = new ArchRoom([5.3, 0, V.z1 + 0.12, 9.1, MZ - MZ_T, -7.4]);
const RM = new ArchRoom([5.2, MZ, -13, 17, HB, -7.4]);
const RG = new ArchRoom([5.2, MZ - MZ_T, -7.4, 15.6, MZ + 1.05, -1]);

const RECEPTION_ARCH: ArchDef[] = arch(
  RA.skin({ floor: { name: 'checker', tint: '#2a3b32', matte: 1.3 }, walls: { name: 'plaster', tint: CREAM }, n: { name: 'glazedBrick', tint: BOTTLE }, ceiling: { name: 'plaster', tint: '#f1ead6' } }),
  // sage boarding under a rail that runs into the window sills
  RA.dado('esw', { h: 0.98, finish: { name: 'beadboard', tint: SAGE }, rail: 'dadoRail', railMat: OAK }),
  RA.wall('nesw', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2a3a31' }),
  RA.wall('n', { kind: 'moulding', profile: 'line', mat: PAINT, at: 2.41 }),
  RA.wall('n', { kind: 'field', finish: { name: 'plaster', tint: CREAM }, y: [2.96, 3.4] }, { kind: 'moulding', profile: 'pictureRail', mat: PAINT, at: 2.93 }),
  RA.wall('n', { kind: 'cove', mat: PAINT, up: false, drop: 0.17, out: 0.24, glow: { color: '#ffe6c2', flux: 2.4 } }),
  RA.wall('sw', { kind: 'surround', style: 'civic', mat: PAINT, to: 'windows' }, { kind: 'glazing', mat: PAINT, cols: 4, rows: 2, reeded: [0.95, 1.69] }),
  RA.wall('n', { kind: 'surround', style: 'steel', mat: PAINT, to: 'windows', w: 0.03 }),
  RA.wall('e', { kind: 'surround', style: 'civic', mat: PAINT, to: 'doors' }),
  RA.wall('esw', { kind: 'moulding', profile: 'pictureRail', mat: PAINT, at: 2.98 }),
  RA.wall('esw', { kind: 'moulding', profile: 'cornice', mat: PAINT }),
  // plaster beams, a lamp in every field (RECEPTION_DECOR)
  // (dark above them: light from the cove would sparkle through the hair cracks between the ribs)
  RA.part(-5, -7.76, 5, 0).add({ kind: 'floor', on: 'ceiling', finish: { name: 'plaster', tint: '#4a4d40' } }),
  RA.part(-5, -7.78, 5, 0).top({ kind: 'coffers', mat: PAINT, grid: [3, 2], rib: 0.34, depth: 0.16, steps: 1, field: { name: 'plaster', tint: '#dae4d8' } }),
  // hides the sockets that the automatic detail would put over the rail
  RA.wall('e', { kind: 'field', finish: { name: 'plaster', tint: CREAM }, s: [-7.9, -5.0], y: [1.06, 2.95], thick: 0.003 }),
  RA.wall('s', { kind: 'wallLight', type: 'picture', at: [0], h: 2.7, w: 0.9, mat: BRASS, glow: { color: '#ffe2bc', flux: 5 } }),
  // painted by somebody who had the time
  RA.paint('e', [-1.535, 2.68], [lettering('YOUR TIME IS BEING TAKEN', 0.122, BOTTLE, { align: 'c', weight: 0.16, track: 0.22 })], { wear: 0.05 }),
  RA.paint('w', [-6.8, 2.68], [lettering('DEPARTMENT OF FORMS', 0.115, BOTTLE, { align: 'c', weight: 0.16, track: 0.22 })], { wear: 0.05 }),
  // the line
  RA.paint('floor', [-2.0, -6.0], [
    { t: 'rect', x: -1.55, y: -0.17, w: 3.1, h: 0.44, color: '#26382e' },
    { t: 'rect', x: -1.55, y: 0.19, w: 3.1, h: 0.05, color: '#e0ac2f' },
    lettering('QUEUE BEHIND THE LINE OF SIGHT', 0.15, '#e0ac2f', { align: 'c', y: -0.06, weight: 0.17 }),
  ], { wear: 0 }),
);

const BOOTH_ARCH: ArchDef[] = arch(
  RI.skin({ floor: { name: 'checker', tint: '#2a3b32', matte: 1.3 }, walls: { name: 'glazedBrick', tint: '#ece8d8' }, ceiling: { name: 'plaster', tint: '#f1ead6' } }),
  RI.wall('new', { kind: 'field', finish: { name: 'glazedBrick', tint: '#4f7a62' }, y: [0, 0.98] }, { kind: 'moulding', profile: 'cornice', mat: PAINT }),
  RI.add({ kind: 'strip', on: 'ceiling', w: 0.2, lines: [[-3.2, -9.3, -0.8, -9.3]], glow: { color: '#fff3dc', flux: 20 } }),
  RX.skin({ floor: { name: 'checker', tint: '#2a3b32', matte: 1.3 }, walls: { name: 'beadboard', tint: SAGE }, ceiling: { name: 'plaster', tint: '#d9d1ba' } }),
  RX.wall('new', { kind: 'moulding', profile: 'pictureRail', mat: PAINT, at: 2.2 }),
);

/** An eye in the parquet around the reading table (its pupil), and the line of sight from there to the vault. */
const EYE_AT: Vec2 = [10.5, -3.6];
const almond = (a: number, b: number, n = 48): Vec2[] => {
  const R = (a * a + b * b) / (2 * b), t0 = Math.asin(a / R);
  const up = Array.from({ length: n + 1 }, (_, i): Vec2 => { const t = -t0 + (2 * t0 * i) / n; return [exact(R * Math.sin(t)), exact(R * Math.cos(t) - (R - b))]; });
  return [...up, ...up.slice(1, -1).reverse().map(([x, y]): Vec2 => [x, -y])];
};
const EYE: ArchShape[] = [
  { t: 'line', pts: almond(4.3, 2.35), w: 0.2, closed: true, color: '#ffffff', mat: 'marbleGreen' },
  { t: 'line', pts: almond(4.18, 2.23), w: 0.05, closed: true, color: GOLD },
  // the corners of the eye run out into points
  ...[-1, 1].flatMap((k): ArchShape[] => [
    { t: 'poly', pts: [[k * 4.22, 0.17], [k * 4.66, 0], [k * 4.22, -0.17]], color: '#ffffff', mat: 'marbleGreen' },
    { t: 'poly', pts: [[k * 4.13, 0.052], [k * 4.27, 0], [k * 4.13, -0.052]], color: GOLD },
  ]),
  { t: 'circle', x: 0, y: 0, r: 1.95, hole: 1.72, color: '#ffffff', mat: 'marbleGreen' },
  { t: 'circle', x: 0, y: 0, r: 1.72, hole: 1.665, color: GOLD },
  // from the iris to the scale
  { t: 'line', pts: [[-0.96, 1.96], [-3.18, 6.5]], w: 0.08, dash: [0.42, 0.2], color: '#b8402c' },
];

/** Lamp of a canopy: a strip under its lid at depth `z`, a hand's breadth in front of the books. */
const canopyLamp = (line: [number, number, number, number], y1: number, flux: number): ArchDef[] => new ArchRoom([Math.min(line[0], line[2]) - 0.1, y1 - 0.4, Math.min(line[1], line[3]) - 0.1, Math.max(line[0], line[2]) + 0.1, y1, Math.max(line[1], line[3]) + 0.1])
  .add({ kind: 'strip', on: 'ceiling', w: 0.045, lines: [line], mat: IRON, glow: { color: '#ffe2bc', flux, look: 4 } });

/** A line along the raking wainscot of the stairs, `h` above the noses of the steps, between two z. */
const rake = (h: number, a: number, b: number): Vec2[] => [[a, nosingY(a) + h], [b, nosingY(b) + h]];
/** Between two raking lines. */
const raked = (h0: number, h1: number, a: number, b: number): Vec2[] => [...rake(h0, a, b), ...rake(h1, b, a)];
const PIERS_E = [-2.6, -5.2];

const HALL_ARCH: ArchDef[] = arch(
  RB.skin({ floor: { name: 'herringbone', tint: '#d8b790' }, walls: { name: 'plaster', tint: LIBRARY }, ceiling: { name: 'plaster', tint: '#e0d3b0' } }),
  RB.top({ kind: 'ceilingSlats', mat: OAK, along: 'z', pitch: 0.3, width: 0.06, depth: 0.11, drop: 0.02, vault: 0.5, back: 'paint#d9cba6' }),
  RB.wall('s', { kind: 'panelling', mat: OAK, style: 'raised', y: [0, 3.1], rows: [1, 2.2, 0.8], pitch: 0.96, cap: OAK }, { kind: 'moulding', profile: 'skirtTall', mat: OAK_DARK }),
  // the way up: a raking wainscot, panels between the pilasters, a brass handrail
  RB.paint('e', [0, 0], [
    { t: 'poly', pts: raked(-0.4, RAKE_H, RAKE_Z0, RAKE_Z1), color: '#d9bd98', mat: 'woodPanel' },
    ...([[-1.2, -2.38], [-2.82, -3.86], [-3.94, -4.98], [-5.42, -6.2], [-6.28, -7.06]] as Vec2[]).flatMap(([p, q]): ArchShape[] => [
      { t: 'poly', pts: raked(0.1, RAKE_H - 0.13, p, q), color: '#f2dcbb', mat: 'woodPanel' },
      { t: 'line', pts: raked(0.1, RAKE_H - 0.13, p, q), w: 0.016, closed: true, color: '#3a2a1c' },
      { t: 'line', pts: raked(0.13, RAKE_H - 0.16, p - 0.03, q + 0.03), w: 0.007, closed: true, color: GOLD },
    ]),
  ], { wear: 0 }),
  run('pipe', [[16.935, nosingY(-1.2) + 0.94, -1.2], [16.935, nosingY(-7.0) + 0.94, -7.0], [16.935, nosingY(-7.0) + 0.94, -7.3]], { r: 0.021, mat: 'brass#9a7a48' }),
  [-1.5, -3.34, -4.4, -6.1, -7.1].map((z) => run('pipe', [[16.998, nosingY(z) + 0.86, z], [16.935, nosingY(z) + 0.86, z], [16.935, nosingY(z) + 0.93, z]], { r: 0.008, mat: 'brass#9a7a48' })),
  // and an oak one on the open side, from newel to newel
  run('pipe', [[RAIL_X, nosingY(STAIR_Z0 + 0.05) + 0.92, STAIR_Z0 + 0.05], [RAIL_X, nosingY(-7.15) + 0.92, -7.15]], { r: 0.0295, mat: 'oak#c49a68' }),
  RB.wall('w', { kind: 'panelling', mat: OAK, style: 'raised', s: [-10.1, 0], y: [0, 3.1], rows: [1, 2.2, 0.8], pitch: 0.96, cap: OAK }, { kind: 'moulding', profile: 'skirtTall', mat: OAK_DARK, s: [-10.1, 0] }),
  RB.wall('e', { kind: 'panelling', mat: OAK, style: 'raised', y: [0, 3.1], s: [-1.1, 0], rows: [1, 2.2, 0.8], pitch: 0.96, cap: OAK }),
  RB.wall('nesw', { kind: 'surround', style: 'timber', mat: OAK_DARK, to: 'windows' }, { kind: 'glazing', mat: IRON, cols: 3, rows: 4, bar: 0.046 }),
  RB.wall('w', { kind: 'surround', style: 'timber', mat: OAK_DARK, to: 'doors' }),
  RB.wall('e', { kind: 'piers', mat: OAK, style: 'fluted', at: [-0.3], w: 0.34, y: [3.16, 6.666], capital: OAK, base: OAK }),
  // on the stairs they stand on the raking cap; over the bookcases on the lid of the canopy
  PIERS_E.map((z) => RB.wall('e', { kind: 'piers', mat: OAK, style: 'fluted', at: [z], w: 0.34, d: 0.036, y: [nosingY(z + 0.186) + RAKE_H - 0.02, 6.666], capital: OAK, base: OAK })),
  RB.wall('s', { kind: 'piers', mat: OAK, style: 'fluted', at: [7.0, 14.8], w: 0.34, y: [3.16, 6.666], capital: OAK, base: OAK }),
  RB.wall('s', { kind: 'piers', mat: OAK, style: 'fluted', at: [9.6, 12.2], w: 0.34, y: [3.53, 6.666], capital: OAK, base: OAK }),
  RB.wall('w', { kind: 'piers', mat: OAK, style: 'fluted', at: [-0.3, -7.2], w: 0.34, y: [3.16, 6.666], capital: OAK, base: OAK }),
  RB.wall('nesw', { kind: 'field', finish: { name: 'plaster', tint: '#d9cba6' }, y: [6.72, 7.4] }),
  // light behind the cornice makes the vault the lamp of the room; the bookcases have their own under a canopy
  RB.wall('ew', { kind: 'cove', mat: OAK, y: [6.67, 7.4], out: 0.17, glow: { color: '#ffe8c8', flux: 15 } }),
  RB.wall('ns', { kind: 'cove', mat: OAK, y: [6.67, 7.4], out: 0.17, glow: { color: '#ffe8c8', flux: 12 } }),
  RB.wall('s', { kind: 'field', finish: { name: 'plaster', tint: '#d9cba6' }, s: [7.9, 13.9], y: [3.1, 3.5] }), canopyLamp([7.98, -0.475, 13.82, -0.475], 3.5, 11),
  // hides the sockets that the automatic detail would put over the lid
  RB.wall('s', { kind: 'field', finish: { name: 'plaster', tint: LIBRARY }, s: [7.9, 13.9], y: [3.53, 4.15], thick: 0.003 }),
  RU.wall('w', { kind: 'field', finish: { name: 'plaster', tint: '#d9cba6' }, s: [-10.1, -7.4], y: [3.02, 3.4] }), canopyLamp([5.675, -10.02, 5.675, -7.8], MZ - MZ_T, 14),
  // a lamp for every founder on the way up
  ([[-0.55, 2.12], [-1.98, 2.8], [-3.78, 4.1]] as const).map(([z, h], i) => RB.wall('e', { kind: 'wallLight', type: 'picture', at: [z], h, w: [0.26, 0.42, 0.8][i], mat: BRASS, glow: { color: '#ffe2bc', flux: [1.6, 2, 3][i] } })),
  RB.wall('w', { kind: 'wallLight', type: 'picture', at: [-1.42], h: 6.16, w: 0.9, mat: BRASS, glow: { color: '#ffe8c8', flux: 14 } }),
  RB.paint('floor', EYE_AT, [EYE], { wear: 0 }),
  // the face of the gallery
  RG.wall('n', { kind: 'field', finish: { name: 'oakPlank', tint: '#a08a72' }, y: [0, 0.2] }, { kind: 'moulding', profile: 'bullnose', mat: OAK, at: 0.18 }, { kind: 'moulding', profile: 'line', mat: 'paint#c9a45c', at: 0.3 }, { kind: 'moulding', profile: 'line', mat: 'paint#c9a45c', at: 1.12 }),
  // in two halves: from the door the telescope hangs in front of the eye between them, not in front of a word
  // a dark edge below right: the gold must also read where the sun lies on the wood (a coat of its own, so that nothing can put it on top)
  RG.paint('n', [10.9, 0.57], [
    lettering('WHAT YOU CAN SEE', 0.32, '#1c110a', { x: -0.726, y: -0.014, align: 'r', weight: 0.17, track: 0.24 }),
    lettering('YOU CAN FILE', 0.32, '#1c110a', { x: 0.754, y: -0.014, align: 'l', weight: 0.17, track: 0.24 }),
  ], { wear: 0.05 }),
  RG.paint('n', [10.9, 0.57], [
    lettering('WHAT YOU CAN SEE', 0.32, '#e2bd72', { x: -0.74, align: 'r', weight: 0.17, track: 0.24 }),
    lettering('YOU CAN FILE', 0.32, '#e2bd72', { x: 0.74, align: 'l', weight: 0.17, track: 0.24 }),
    { t: 'line', pts: almond(0.47, 0.19, 24).map(([x, y]): Vec2 => [x, y + 0.16]), w: 0.034, closed: true, color: '#e2bd72' },
    { t: 'circle', x: 0, y: 0.16, r: 0.125, hole: 0.09, color: '#e2bd72' }, { t: 'circle', x: 0, y: 0.16, r: 0.05, color: '#e2bd72' },
  ], { wear: 0.02 }),
  // under it: dark oak beams, enamel shades between the stacks
  RU.add({ kind: 'floor', on: 'ceiling', finish: { name: 'oakPlank', tint: '#f0d2ab' } }),
  // girder on the columns, a joist on every column, strapped with iron; in front of the vault they run the other way and leave its name free
  RU.part(5.2, -7.74, 17, -7.42, MZ - MZ_T).top({ kind: 'beams', mat: OAK_DARK, along: 'x', at: [-7.58], w: 0.28, h: 0.26, type: 'timber' }),
  RU.part(9.4, -13, 17, -7.72, MZ - MZ_T).top({ kind: 'beams', mat: OAK_DARK, along: 'z', at: [9.52, 10.52, 11.52, 12.52, 13.49, 14.45, 15.42, 16.4], w: 0.14, h: 0.18, type: 'timber', brackets: IRON }),
  RU.part(5.76, -10.1, 9.45, -7.72, MZ - MZ_T).top({ kind: 'beams', mat: OAK_DARK, along: 'x', at: [-8.35, -9.25], w: 0.14, h: 0.16, type: 'timber', brackets: IRON }),
  RU.part(9.4, -13, 17, -7.4, MZ - MZ_T).pendants('dome', [11.2, 13.2, 15.9].flatMap((x): Vec2[] => [[x, -9.2], [x, -11.8]]), { size: 0.44, drop: 0.7, mat: 'paint#2f5a45', glow: { color: '#ffe6c8', flux: 36 } }),
  // at the end of the aisle, under glass: nothing
  RU.wall('n', { kind: 'niche', at: 11.2, w: 0.96, y: [1.28, 2.06], back: { name: 'plaster', tint: '#7d3a30' }, mat: OAK_DARK, frame: BRASS, glass: true, glow: { color: '#ffe2bc', flux: 9 } }),
  RU.wall('n', { kind: 'panelling', mat: OAK, style: 'raised', s: [9.4, 10.66], y: [0, 3.36], rows: [1, 2.4], pitch: 1.1 }, { kind: 'panelling', mat: OAK, style: 'raised', s: [11.74, 17], y: [0, 3.36], rows: [1, 2.4], pitch: 1.05 }),
  RU.wall('n', { kind: 'panelling', mat: OAK, style: 'raised', s: [10.66, 11.74], y: [0, 1.02], rows: [1], pitch: 1.1, cap: false }, { kind: 'panelling', mat: OAK, style: 'raised', s: [10.66, 11.74], y: [2.12, 3.36], rows: [1], pitch: 1.1, cap: false }),
  RU.wall('n', { kind: 'field', finish: { name: 'woodPanel', tint: '#e8c9a4' }, s: [10.66, 11.74], y: [1.02, 1.24] }),
  RU.wall('e', { kind: 'panelling', mat: OAK, style: 'raised', y: [0, 3.36], rows: [1, 2.4], pitch: 1.05 }),
);

const VAULT_ARCH: ArchDef[] = arch(
  RV.skin({ walls: { name: 'rivetSteel', tint: '#eef3f7' }, ceiling: { name: 'plaster', tint: '#dfe6ea' } }),
  // the glass wall: black mullions and an etched band at chest height say that there is one
  RF.wall('n', { kind: 'glazing', mat: 'paint#2b3235', cols: 3, rows: 1, bar: 0.046, frost: [1.02, 1.09] }),
  // the wall of boxes gets the light; under the chute there is little, or the box that lands there burns out
  ...([[[5.35, -12.82, 9.05, -12.82], 20], [[5.35, -10.6, 9.05, -10.6], 3.5], [[7.87, -12.5, 7.87, -10.95], 0.5]] as Array<[[number, number, number, number], number]>)
    .map(([line, flux]) => RV.add({ kind: 'strip', on: 'ceiling', w: 0.1, lines: [line], glow: { color: '#e2eeff', flux, look: 5 } })),
);

const MEZZ_ARCH: ArchDef[] = arch(
  RM.wall('ew', { kind: 'panelling', mat: OAK, style: 'raised', y: [0, RAKE_H], rows: [1], pitch: 0.96, cap: OAK }, { kind: 'moulding', profile: 'skirtTall', mat: OAK_DARK }),
  RM.wall('n', { kind: 'panelling', mat: OAK, style: 'raised', s: [5.2, 9.4], y: [0, RAKE_H], rows: [1], pitch: 0.96, cap: OAK }, { kind: 'moulding', profile: 'skirtTall', mat: OAK_DARK }),
  // portal of the lift: oak from bookcase to bookcase, a fascia with the name over it
  RM.wall('n', { kind: 'panelling', mat: OAK, style: 'raised', s: [11.9, 15.0], y: [0, 2.79], rows: [1, 2.4], pitch: 0.96, cap: false }),
  RM.wall('n', { kind: 'field', finish: { name: 'oakPlank', tint: '#a08a72' }, s: [12.04, 14.86], y: [2.79, 3.07] }, { kind: 'moulding', profile: 'line', mat: 'paint#c9a45c', at: 2.79, s: [12.04, 14.86] }),
  RM.wall('e', { kind: 'piers', mat: OAK, style: 'fluted', at: [-7.8, -10.4], w: 0.34, y: [RAKE_H + 0.02, 3.066], capital: OAK, base: OAK }),
  RM.wall('w', { kind: 'piers', mat: OAK, style: 'fluted', at: [-10.4], w: 0.34, y: [RAKE_H + 0.02, 3.066], capital: OAK, base: OAK }),
  RM.wall('n', { kind: 'surround', style: 'bronze', to: 'all' }),
  RM.wall('n', { kind: 'wallLight', type: 'picture', at: [8.46], h: 2.55, w: 1.1, mat: BRASS, glow: { color: '#ffe6c8', flux: 3 } }),
  canopyLamp([9.48, -12.245, 11.92, -12.245], MZ + 3.04, 13), canopyLamp([14.98, -12.245, 16.82, -12.245], MZ + 3.04, 13),
  // oxblood runner from the stairs to the chute and to the lift
  RM.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: RUNNER }, rects: [[9.15, -11.05, 15.55, -9.7], [13.0, -12.95, 14.4, -11.05]], edge: 'paint#c9a45c', edgeW: 0.035 }),
);

const LOBBY_ARCH: ArchDef[] = arch(
  RE.skin({ floor: { name: 'herringbone', tint: '#d8b790' }, walls: { name: 'plaster', tint: LIBRARY }, n: 'marbleGreen', ceiling: { name: 'plaster', tint: '#d2c09a' } }),
  RE.wall('esw', { kind: 'field', finish: { name: 'plaster', tint: '#d9cba6' }, y: [2.88, 3.4] }),
  RE.wall('ew', { kind: 'cove', mat: OAK, up: true, drop: 0.5, out: 0.12, glow: { color: '#ffe2bc', flux: 3 } }),
  RE.wall('s', { kind: 'panelling', mat: OAK, style: 'raised', y: [0, 2.9], rows: [1, 2.4], pitch: 0.5, cap: OAK }),
  RE.wall('nesw', { kind: 'moulding', profile: 'corniceSmall', mat: OAK }),
  RE.add({ kind: 'inlay', pattern: 'medallion', mat: BRASS, mat2: 'marbleGreen', mat3: 'marble#d9cdb4', at: [13.7, -14.1], size: 0.7 }),
);

/** A soft lamp from the ceiling onto shelves or steps. */
const wash = (pos: Vec3, dir: Vec3, intensity: number, angle: number, profile: 'scallop' | 'flood' = 'scallop'): BakedLightDef => ({ kind: 'spot', pos, dir, color: '#ffecd6', intensity, angle, penumbra: 0.8, profile, beam: 0 });

/** From the objective of the telescope to the middle of the vault scale. */
const RAY: Vec3 = [-0.423, -0.446, -0.789];

const VISUAL: VisualDef = {
  // the three probes stand off the round numbers: at the default points one
  // wild red texel at the edge of a cube face tinted every reflection in the hall (tier low)
  zones: [
    ...[A, I, X].map((r) => ({ min: [r.x0, 0, r.z0] as Vec3, max: [r.x1, r.height, r.z1] as Vec3 })),
    { min: [5.2, 0, -13], max: [17, HB, 0], probe: [11.137, 3.223, -6.471] },
    { min: [9.4, 0, -13], max: [17, MZ - MZ_T, -7.4] },
    { min: [V.x0, 0, V.z0], max: [V.x1, MZ - MZ_T, V.z1] },
    { min: [5.2, MZ, -13], max: [17, HB, -7.4], probe: [11.137, 5.523, -10.171] },
    { min: [E.x0, MZ, E.z0], max: [E.x1, MZ + E.height, E.z1], probe: [13.737, 5.323, -14.671] },
  ],
  // from the south-east: the tall windows lay their grids on the way to the vault, on the lettering and the boxes of the
  // gallery; in the waiting room the sun crosses the floor between the benches
  sun: { azimuth: 40, elevation: 23, intensity: 7.5, color: '#ffeccf' },
  sky: 2,
  exposure: 1.9,
  volumetric: 0.65,
  grade: { contrast: 0.8, saturation: 0.94, warmth: -0.08, adapt: 0.85, vignette: 0.5, dust: 1 },
  arch: arch(RECEPTION_ARCH, BOOTH_ARCH, HALL_ARCH, VAULT_ARCH, MEZZ_ARCH, LOBBY_ARCH),
  lights: [
    // what the big lens sees
    { kind: 'spot', pos: [SCOPE[0] + RAY[0] * 2.75, SCOPE[1] + RAY[1] * 2.75, SCOPE[2] + RAY[2] * 2.75], dir: RAY, color: '#ffd999', intensity: 190, angle: 6.5, penumbra: 0.3, profile: 'spot', beam: 4.6 },
    // the lamps of the hall throw more light than glass of their size would, all around: the vault of the ceiling lives on it
    ...HALL_LAMPS.map(([x, z, y], i) => ({ kind: 'point' as const, pos: [x, y - 0.05, z] as Vec3, color: '#ffe0b8', intensity: [12.5, 15, 14, 14][i] })),
    // the same for the waiting room: its cream walls turn khaki in the corners without them
    ...WAITING_LAMPS.map(([x, z]) => ({ kind: 'point' as const, pos: [x, 2.6, z] as Vec3, color: '#fff0da', intensity: 1.4 })),
    // the open window, the note on the glass of the vault
    { kind: 'spot', pos: [-2, 3.1, -6.2], dir: [0, -0.72, -1.75], color: '#ffe6c4', intensity: 16, angle: 30, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [6.1, 3.2, -8.9], dir: [0, -1.4, -1.35], color: '#ffe6c4', intensity: 2.5, angle: 24, penumbra: 0.7, profile: 'flood', beam: 0 },
    // the clerk who does not mind waiting
    { kind: 'spot', pos: [2.9, 2.9, -9.0], dir: [-0.05, -1, -0.32], color: '#ffd8a0', intensity: 40, angle: 36, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    // the instrument itself, the way to the lift, the floor in front of the vault, the lift lobby
    { kind: 'spot', pos: [7.4, 6.6, -1.2], dir: [0.72, -0.33, -0.56], color: '#ffe2b8', intensity: 115, angle: 26, penumbra: 0.7, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [13.7, 7.0, -10.6], dir: [0, -1, -0.45], color: '#ffe0b0', intensity: 60, angle: 26, penumbra: 0.6, profile: 'spot', beam: 0.4 },
    ...[6.3, 8.4].map((x) => ({ kind: 'spot' as const, pos: [x, 3.22, -8.7] as Vec3, dir: [0, -1, -0.1] as Vec3, color: '#ffe2bc', intensity: 20, angle: 48, penumbra: 0.9, profile: 'flood' as const, beam: 0 })),
    { kind: 'spot', pos: [13.7, 6.85, -14.0], dir: [0, -1, 0], color: '#ffe6c8', intensity: 12, angle: 52, penumbra: 0.9, profile: 'flood', beam: 0 },
    // the backs of the books: in front of every case, or the walnut swallows the hall
    ...[8.4, 9.4, 10.4, 11.4, 12.4, 13.4].map((x) => wash([x, 3.04, -1.3], [0, -1, 0.8], 19, 42)),
    ...[-6.72, -5.72, -4.72, -3.72].map((z) => wash([14.6, 2.9, z], [0.7, -1, 0], 18, 44)),
    ...[-8.15, -9.45].map((z) => wash([6.6, 2.9, z], [-0.75, -1, 0], 11, 40)),
    ...[10.05, 11.35, 15.4, 16.4].map((x) => wash([x, 6.36, -11.4], [0, -1, -0.7], 14, 42)),
    // the names of the stacks
    ...STACK_X.map((x) => wash([x, 3.0, -7.35], [0, -1, -0.9], 9, 40)),
    // the way up
    wash([15.2, 6.4, -2.6], [0.5, -1, -0.1], 46, 40, 'flood'), wash([15.2, 6.4, -5.4], [0.5, -1, -0.1], 42, 40, 'flood'),
    // the two memos of the waiting room, and the lamp of the lift lobby (its glass alone is too weak for the ceiling)
    wash([-4.25, 3.05, -6.8], [0, -1, -0.95], 4, 26, 'flood'), wash([4.42, 3.05, -6.8], [0, -1, -0.95], 3.5, 26, 'flood'),
    { kind: 'point', pos: [13.7, MZ + 2.84, -14.1], color: '#ffe6c8', intensity: 7 },
  ],
};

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
    ...room(A).map(lined(CREAM)).map(counterTop), ...SASHES,
    // outside views behind the glazed windows
    box([-2.6, 1.7, 0.32], [3.0, 1.9, 0.06], 'skyWindow', NC),
    box([2.6, 1.7, 0.32], [3.0, 1.9, 0.06], 'skyWindow', NC),
    box([-5.32, 1.7, -4], [0.06, 1.9, 3.4], 'skyWindow', NC),
    // ── Intake (sealed, behind the open window) + Express booth (behind glass)
    ...room(I).map(lined(CREAM)),
    ...room(X).map(lined(CREAM)),
    // ── Archive hall: shared A/B wall above reception and beside the vault
    lined(LIBRARY)(boxFromTo([5.0, 0, -13.2], [5.2, HB, -8.2], 'wall')),
    lined(LIBRARY)(boxFromTo([5.0, A.height, -8.2], [5.21, HB, 0.2], 'wall')),
    ...room(B).map(lined(LIBRARY)),
    // tall windows under the vault: five to the east, three to the south, two to the west of the gallery
    ...EAST_WINDOWS.map((z) => pane(B, 'e', z, 1.4, 4.3, 2.25)),
    ...SOUTH_WINDOWS.map((x) => pane(B, 's', x, 1.4, 4.3, 2.25)),
    ...WEST_WINDOWS.map((z) => pane(B, 'w', z, 1.4, 4.3, 2.25)),
    // Vault walls (metal) + full-height glass front
    ...wall([V.x1 + 0.1, V.z0], [V.x1 + 0.1, V.z1 + 0.2], { height: MZ - MZ_T, material: 'metal' }).map(steel),
    ...wall([V.x0, V.z1 + 0.1], [V.x1 + 0.2, V.z1 + 0.1], {
      height: MZ - MZ_T, material: 'metal',
      openings: [{ at: (V.x0 + V.x1) / 2, width: V.x1 - V.x0 - 0.2, sill: 0, height: MZ - MZ_T, glass: true }],
    }).map(steel),
    boxFromTo([V.x0, 0, V.z0], [V.x1, 0.004, V.z1], 'concrete', { collide: false }), // vault floor finish
    // steel header over the glass: carries the name
    boxFromTo([V.x0, 2.86, V.z1 + 0.2], [V.x1 + 0.2, MZ - MZ_T, V.z1 + 0.27], 'metal', { collide: false, finish: { name: 'rivetSteel', tint: '#aeb8bf' } }),
    // Mezzanine: slab with the chute slot and a glass panel, parapet, stairs
    ...slabWithHoles({ x0: 5.2, z0: -13.0, x1: 17.0, z1: -7.4 }, [CHUTE, GLASSF], MZ, MZ_T, 'wood').map((s): SolidDef => ({ ...s, finish: { name: 'oakPlank', tint: '#cfa67c' } })),
    boxFromTo([GLASSF.x0, MZ - 0.06, GLASSF.z0], [GLASSF.x1, MZ, GLASSF.z1], 'glass'),
    ...frameRing(GLASSF, MZ, 0.08),
    boxFromTo([(GLASSF.x0 + GLASSF.x1) / 2 - 0.03, MZ - 0.05, GLASSF.z0], [(GLASSF.x0 + GLASSF.x1) / 2 + 0.03, MZ + 0.004, GLASSF.z1], 'metal', { collide: false, finish: PAINTED_IRON }),
    boxFromTo([GLASSF.x0, MZ - 0.05, -11.73], [GLASSF.x1, MZ + 0.004, -11.67], 'metal', { collide: false, finish: PAINTED_IRON }),
    ...hazardRing(CHUTE, MZ),
    // a steel throat, clear of the wood of the slab
    ...([[CHUTE.x0, CHUTE.z0, CHUTE.x0 + LINER, CHUTE.z1], [CHUTE.x1 - LINER, CHUTE.z0, CHUTE.x1, CHUTE.z1], [CHUTE.x0 + LINER, CHUTE.z0, CHUTE.x1 - LINER, CHUTE.z0 + LINER], [CHUTE.x0 + LINER, CHUTE.z1 - LINER, CHUTE.x1 - LINER, CHUTE.z1]] as const)
      .map(([x0, z0, x1, z1]) => boxFromTo([x0, MZ - MZ_T - 0.012, z0], [x1, MZ + 0.003, z1], 'metal', { collide: false })),
    // canopies over the bookcases
    ...canopy('s', 7.9, 13.9, 3.1, 3.5, 0.56), ...canopy('n', 9.4, 12.0, MZ + 2.8, MZ + 3.04, 0.84), ...canopy('n', 14.9, 16.9, MZ + 2.8, MZ + 3.04, 0.84),
    boxFromTo([5.74, 3.0, -10.1], [5.76, MZ - MZ_T, -7.72], 'wood', { collide: false, finish: { name: 'oakPlank', tint: '#a08a72' } }),
    // parapet; towards the hall it is dull and darker: the sun lies on YOU CAN FILE, and the gold has to stay the brighter one
    boxFromTo([5.2, MZ, -7.55], [15.6, MZ + 1.05, -7.4], 'wall', { finish: { ...allFaces({ name: 'woodPanel', tint: '#ecd2ae' }), pz: { name: 'woodPanel', tint: '#b3977a', matte: 1.8 } } }),
    boxFromTo([5.2, MZ + 1.05, -7.59], [15.6, MZ + 1.1, -7.36], 'wood', { finish: { name: 'oakPlank', tint: '#a37a54' } }), // parapet cap
    ...stairs({ x: 16.3, z: -7.4 + STAIR_N * STAIR_RUN, dir: 'n', width: 1.4, rise: MZ, steps: STAIR_N, run: STAIR_RUN })
      .map((s): SolidDef => ({ ...s, finish: { px: 'oakPlank', nx: { name: 'woodPanel', tint: '#e0c49e' }, py: { name: 'oakPlank', tint: '#a37a54' }, ny: 'oakPlank', pz: { name: 'oakPlank', tint: '#a37a54' }, nz: { name: 'woodPanel', tint: '#e0c49e' } } })),
    ...STAIR_DRESS,
    // dark boards inside walls and ceilings: hair cracks between claddings would show the sky otherwise
    ...BEHIND, ...RAILS, ...CROSSINGS,
    // Furniture: colliders only
    ...COLLIDERS,
    // ── NEXT SPRINT room on the mezzanine level
    ...room(E).map(lined(LIBRARY)),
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
    { type: 'sign', pos: [-2.0, 2.59, -7.955], rotY: 0, size: [1.7, 0.29], style: 'label', finish: 'enamel', tint: '#24503a', text: { en: 'INTAKE', ko: '서류 접수' } },
    { type: 'sign', pos: [2.6, 2.59, -7.955], rotY: 0, size: [1.7, 0.29], style: 'label', finish: 'enamel', tint: '#4a4f48', text: { en: 'EXPRESS LANE', ko: '빠른 창구' } },
    { type: 'sign', pos: [2.96, 0.92, -8.04], rotY: 0, size: [0.9, 0.42], style: 'memo', text: { en: '[coral]CLOSED\nsince 2019', ko: '[coral]마감\n2019년부터' } },
    { type: 'sign', pos: [0.4, 1.95, -7.97], rotY: 0, size: [1.2, 0.36], style: 'neon', finish: 'smoked', text: { en: '[red]NOW SERVING 000', ko: '[red]호출 번호 000' } },
    wallSign(A, 'n', -4.25, 1.72, [1.2, 1.2], {
      en: 'INTAKE POLICY\nSubmit forms through the window.\nDo not climb through the window.\nWe have tried.',
      ko: '접수 안내\n서류는 창구로 제출하세요.\n창구로 기어 들어오지 마세요.\n저희가 해 봤어요.',
    }),
    { ...wallSign(A, 'n', 4.42, 1.95, [1.0, 0.92], {
      en: 'Glass is see-through,\nnot reach-through.\n— Facilities',
      ko: '유리는 보이기만 해요.\n통과는 안 돼요.\n— 시설팀',
    }, 'memo'), finish: 'legal' },
    wallSign(A, 's', 0, 2.05, [2.1, 0.95], {
      en: 'IF YOU CAN SEE IT\nyou can put it there',
      ko: '보이는 곳이라면\n어디든 둘 수 있습니다',
    }, 'poster'),
    { ...wallSign(A, 'e', -6.3, 2.2, [1.2, 0.48], { en: '→ ARCHIVE', ko: '→ 문서 보관실' }, 'arrow'), finish: 'enamel' },
    { type: 'sign', pos: [-2.0, 1.12, -10.38], rotY: 0, size: [1.1, 0.55], style: 'poster', text: { en: 'INTAKE\nYour form matters to us', ko: '접수처\n고객님의 서류는 소중합니다' } },
    { type: 'hint', pos: [0, 1, -2.5], size: [8, 2, 4], text: {
      en: 'Hold a box and look through the open window. Wherever you can see, you can put it.',
      ko: '상자를 들고 열린 창구 너머를 보세요. 보이는 곳이면 어디든 놓을 수 있어요.',
    } },

    // Signs — archive
    { type: 'sign', pos: [V.x0 + 2.0, 3.14, V.z1 + 0.285], rotY: 0, size: [3.0, 0.42], style: 'neon', finish: 'open', tint: '#a9dcff', text: { en: 'RECORDS VAULT', ko: '기록 보관 금고' } },
    { type: 'sign', pos: [V.x0 + 0.76, 1.75, V.z1 + 0.13], rotY: 0, size: [1.0, 0.9], style: 'memo', finish: 'sticky', tint: '#e6cb6a', mount: 'tape', text: {
      en: 'No door.\nDeposits via the\nDOCUMENT CHUTE\n(upstairs).',
      ko: '문 없음.\n보관할 서류는\n2층 서류 투입구로.',
    } },
    { type: 'sign', pos: [5.24, 4.72, -4.0], rotY: 90, size: [2.2, 0.45], style: 'label', finish: 'enamel', tint: '#e4d9bb', text: { en: 'ARCHIVE', ko: '문서 보관실' } },
    // 3 cm off the wall: the panelling runs on behind it
    { type: 'sign', pos: [15.0, 1.95, -0.028], rotY: 180, size: [1.0, 0.95], style: 'arrow', finish: 'enamel', text: { en: '↑ 2F\nDocument chute\nNEXT SPRINT', ko: '↑ 2층\n서류 투입구\nNEXT SPRINT' } },
    ...([['I', 'FILED', '분류 완료'], ['II', 'MISFILED', '분류 착오'], ['III', 'PENDING', '보류 중']] as const).flatMap(([no, en, ko], i): SignDef[] => [
      { type: 'sign', pos: [STACK_X[i], 1.86, -8.598], rotY: 0, size: [0.42, 0.3], style: 'label', finish: 'painted', tint: '#dcb96e', text: { en: no, ko: no } },
      { type: 'sign', pos: [STACK_X[i], 1.62, -8.598], rotY: 0, size: [0.44, 0.13], style: 'label', finish: 'painted', tint: '#dcb96e', text: { en, ko } },
    ]),
    { type: 'sign', pos: [11.2, 1.13, -12.972], rotY: 0, size: [0.62, 0.15], style: 'label', finish: 'enamel', tint: '#e4d9bb', text: { en: 'THE ORIGINAL\nout on loan since 1974', ko: '원본\n1974년부터 대출 중' } },
    { type: 'sign', pos: [16.972, 1.62, -10.45], rotY: -90, size: [0.5, 0.13], style: 'label', finish: 'enamel', tint: '#e4d9bb', text: { en: 'LOST RECORDS', ko: '분실 기록' } },
    // mezzanine
    { type: 'sign', pos: [(CHUTE.x0 + CHUTE.x1) / 2, MZ + 1.2, -12.98], rotY: 0, size: [1.1, 0.5], style: 'arrow', finish: 'enamel', text: { en: '↓ DOCUMENT CHUTE', ko: '↓ 서류 투입구' } },
    { type: 'sign', pos: [6.3, MZ + 1.2, -12.98], rotY: 0, size: [1.0, 0.7], style: 'memo', text: {
      en: 'Glass floor.\nNot a chute.\nStop filing on it.',
      ko: '유리 바닥.\n투입구 아님.\n여기에 서류 두지 마세요.',
    } },
    { ...wallSign(B, 'n', 8.46, MZ + 1.95, [1.4, 0.8], {
      en: 'The chute is 55 cm wide.\nYour box doesn’t have to be.\nIt only has to be SEEN.',
      ko: '투입구 폭은 55cm.\n상자까지 작을 필요는 없어요.\n보이기만 하면 됩니다.',
    }, 'memo'), finish: 'legal' },
    { ...wallSign(B, 'n', 13.7, MZ + 2.955, [1.5, 0.2], { en: 'NEXT SPRINT →', ko: 'NEXT SPRINT →' }, 'label'), finish: 'enamel', tint: '#e4d9bb' },

    // Set dressing (visual only)
    ...RECEPTION_DECOR, ...EXPRESS_DECOR, ...HALL_DECOR, ...VAULT_DECOR, ...MEZZ_DECOR, ...LOBBY_DECOR,

    // Lights
    { type: 'light', pos: [0, 2.8, -4.5], color: '#ffe8cc', intensity: 6, distance: 11 },
    { type: 'light', pos: [-2.0, 2.6, -9.3], color: '#f4f8ff', intensity: 6, distance: 6 },
    { type: 'light', pos: [7.2, 2.9, -11.7], color: '#e4f0ff', intensity: 4, distance: 7 },
    { type: 'light', pos: [10.5, 2.5, -3.6], color: '#ffd9a8', intensity: 7, distance: 10 },   // reading lamps
    { type: 'light', pos: [10.5, MZ + 2.6, -10.2], color: '#ffe7c4', intensity: 6, distance: 10 },
    { type: 'light', pos: [13.7, MZ + 2.6, -14.6], color: '#ffe2bd', intensity: 5, distance: 6 },
  ],
  visual: VISUAL,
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
