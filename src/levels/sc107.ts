/**
 * SC-107 — "Compliance" (basement B2: Quarantine Bay + Records).
 *
 * Idea: scope barriers (fields). People walk through them; props can't pass, can't be carried
 * through (they fizz back to where they were picked up), and the placement ray stops at them.
 * Loophole: barriers are finite — if you can SEE past one, you can PUT things past it.
 *
 *   Quarantine Bay  An "OUT OF SCOPE" crate sits inside a field cage (2.4 m walls, open top, 6.5 m
 *                   room). Walk in, grab it, try to walk out → fizz. Look up and out over the cage
 *                   wall at the far wall → the crate lands out there, enormous, on the 400 kg plate.
 *   Records         (twist) The vault's whole front is a floor-to-ceiling barrier — no "over" this
 *                   time. The only other way in is a tiny "Records Requests" hatch in the side wall.
 *                   A filing cabinet doesn't fit through it… it doesn't have to: look through the
 *                   hatch and let go → a 3 m cabinet appears on the vault plate. Walk in, ride the
 *                   NEXT SPRINT elevator.
 *
 * Look (docs/ART_BIBLE.md): a clean island in a dark bunker. The cage stands on a white disc with radial marks under a crown of
 * air ducts and lamps; the barrier paints everything around it blue; the only sun in the basement comes down one light well,
 * passes over the barrier and lands on the release plate. Around it: raw concrete with amber bulkheads, specimen tanks, a white
 * lab corner behind a decontamination portal, a claw that holds one form, four observers with score cards. Records is 1980s
 * beige: rust carpet, walls that are filing cabinets (one of them spells its own index), a sad desk in a cone of warm light,
 * and the vault as a lantern of fluted glass and cold white. The lift waits in a chamber of cobalt tiles.
 *   colliders   furniture boxes, unchanged and hidden (`hide`); decor models on the same bounds draw them (`fit`, landmarks
 *               1070 – 1079 in tools/blender/landmarks/l107.py)
 *   kept clear  the north-west of the bay (the crate grows there), the line over the cage's north barrier, the line through the
 *               hatch and the west wall of the vault behind it, all walkways
 */
import type { ArchDef, ArchShape, DecorDef, DecorKind, ElementDef, LevelDef, SignDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, ArchRoom, archRoom, lettering, run, spotLights, wallTrack } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, exitAt, onFloor, plate, prop, room, wall, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

const NC = { collide: false } as const;

// ───────────────────────────── furniture → decor ─────────────────────────────

/** Hide boxes: they keep colliding exactly as before (gameplay unchanged); a decor model draws them. */
const hide = (parts: SolidDef[]): SolidDef[] => parts.filter((s) => s.collide !== false).map((s) => ({ ...s, visible: false }));

/** Four decimals: the last digits of sin and cos differ between engines, and the bake is matched by a hash of this file's data. */
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

interface Bounds { min: Vec3; max: Vec3 }

/** World AABB of unrotated boxes. */
function bounds(parts: SolidDef[]): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of parts) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], s.pos[i] - s.size[i] / 2);
      max[i] = Math.max(max[i], s.pos[i] + s.size[i] / 2);
    }
  }
  return { min, max };
}

type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> & {
  /** Moves the sides of the box: 3 cm off a wall it touches, foliage that grows taller than its collider. */
  adj?: Partial<Record<'x0' | 'x1' | 'y1' | 'z0' | 'z1', number>>;
};

/** A decor on the bounds of a cluster of boxes, standing on its floor; a quarter turn swaps its width and depth. */
function fit(parts: SolidDef[], kind: DecorKind, o: FitOpts = {}): DecorDef {
  const { adj = {}, ...rest } = o;
  const { min, max } = bounds(parts);
  const x0 = min[0] + (adj.x0 ?? 0), x1 = max[0] + (adj.x1 ?? 0), y1 = max[1] + (adj.y1 ?? 0), z0 = min[2] + (adj.z0 ?? 0), z1 = max[2] + (adj.z1 ?? 0);
  const side = Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1;
  return decor(kind, [(x0 + x1) / 2, min[1], (z0 + z1) / 2], { ...rest, size: side ? [z1 - z0, y1 - min[1], x1 - x0] : [x1 - x0, y1 - min[1], z1 - z0], onFloor: true });
}

/** A long cluster drawn as `n` units side by side along its longer axis. */
function fitRow(parts: SolidDef[], kind: DecorKind, n: number, o: FitOpts & { each?: (i: number) => FitOpts } = {}): DecorDef[] {
  const { each, ...rest } = o;
  const b = bounds(parts);
  const a = b.max[0] - b.min[0] >= b.max[2] - b.min[2] ? 0 : 2;
  const u = (b.max[a] - b.min[a]) / n;
  return Array.from({ length: n }, (_, i) => {
    const min: Vec3 = [...b.min], max: Vec3 = [...b.max];
    min[a] = b.min[a] + u * i + 0.003;
    max[a] = b.min[a] + u * (i + 1) - 0.003;
    return fit([boxFromTo(min, max, 'metal')], kind, { ...rest, ...(each?.(i) ?? {}) });
  });
}

/** A model of tools/blender/landmarks/l107.py; `pos` is the centre of its box. */
const mark = (variant: number, pos: Vec3, size: Vec3, o: Omit<DecorOpts, 'size' | 'variant'> = {}): DecorDef => decor('landmark', pos, { onFloor: false, ...o, size, variant });

/** Base and posts of a shelving(): its outline without the boxes that hang over the ends. */
const frame = (shelf: SolidDef[]): SolidDef[] => shelf.slice(0, 5);

/** A wall sign that hangs on 12 mm cladding: far enough out not to be put back onto the wall behind the sheets. */
function onCladding(s: SignDef): SignDef {
  const n = { 0: [0, 1], 90: [1, 0], 180: [0, -1], '-90': [-1, 0] }[String(s.rotY ?? 0)] ?? [0, 0];
  return { ...s, pos: [r4(s.pos[0] + n[0] * 0.0075), s.pos[1], r4(s.pos[2] + n[1] * 0.0075)] };
}

/** y of the top of a cluster. */
const topOf = (parts: SolidDef[]): number => bounds(parts).max[1];

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

/** Open metal archive shelving against nothing in particular; solid base so nothing slips under. */
function shelving(x0: number, z0: number, x1: number, z1: number, h: number, levels: number, seed: number): SolidDef[] {
  const out: SolidDef[] = [];
  const p = 0.05;
  out.push(boxFromTo([x0, 0, z0], [x1, 0.14, z1], 'metal'));
  for (const [px, pz] of [[x0, z0], [x1 - p, z0], [x0, z1 - p], [x1 - p, z1 - p]] as const) {
    out.push(boxFromTo([px, 0.14, pz], [px + p, h, pz + p], 'metal'));
  }
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  const depth = alongX ? z1 - z0 : x1 - x0;
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 1; i <= levels; i++) {
    const y = 0.14 + ((h - 0.14) * i) / levels;
    out.push(boxFromTo([x0, y - 0.035, z0], [x1, y, z1], 'metal'));
    if (i === levels) break; // keep the top board clear
    // archive boxes on this board
    let s = 0.08 + rnd() * 0.25;
    while (s < len - 0.45) {
      const w = 0.5 + rnd() * 0.35;
      const bh = 0.24 + rnd() * 0.08;
      const d = Math.min(depth - 0.1, 0.36);
      const c = s + w / 2;
      const ctr = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
      out.push(alongX
        ? box([x0 + c, y + bh / 2, ctr], [w, bh, d], 'cardboard')
        : box([ctr, y + bh / 2, z0 + c], [d, bh, w], 'cardboard'));
      s += w + 0.05 + (rnd() < 0.35 ? 0.4 : 0);
    }
  }
  return out;
}

/** Desk (solid pedestal, nothing slips under) with a monitor. `facing` = side the sitter looks at. */
function desk(x: number, z: number, w: number, d: number, facing: 'n' | 's' | 'e' | 'w'): SolidDef[] {
  const alongX = facing === 'n' || facing === 's';
  const sx = alongX ? w : d, sz = alongX ? d : w;
  const out: SolidDef[] = [
    box([x, 0.72, z], [sx, 0.05, sz], 'wood'),
    box([x, 0.35, z], [sx - 0.08, 0.7, sz - 0.08], 'trim'),
  ];
  const back = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[facing];
  const mx = x + back[0] * (d / 2 - 0.15), mz = z + back[1] * (d / 2 - 0.15);
  out.push(box([mx, 0.78, mz], [0.22, 0.06, 0.22], 'metal', NC));
  out.push(box([mx, 1.02, mz], alongX ? [0.62, 0.38, 0.04] : [0.04, 0.38, 0.62], 'trim', NC));
  return out;
}

function plant(x: number, z: number, h = 1.3): SolidDef[] {
  return [
    box([x, 0.22, z], [0.46, 0.44, 0.46], 'trim'),
    box([x, 0.44 + (h - 0.44) / 2, z], [0.62, h - 0.44, 0.62], 'grass', NC),
  ];
}

function waterCooler(x: number, z: number): SolidDef[] {
  return [
    box([x, 0.5, z], [0.36, 1.0, 0.36], 'wall'),
    box([x, 1.22, z], [0.28, 0.44, 0.28], 'glass', NC),
  ];
}

/** Projector post of the barrier: a slim collider, drawn by landmark 1075. */
const emitter = (x: number, z: number, h: number): SolidDef => box([x, h / 2, z], [0.14, h, 0.14], 'metal');

// ───────────────────────────── layout ─────────────────────────────
// Every surface gets a finish below, so the rooms are all plain 'wall': a material that never shows would still be loaded.

/** Quarantine Bay (spawn). Tall so there is plenty of "above the barrier". */
const HA = 6.5;
const A: RoomSpec = {
  x0: -7, z0: -14, x1: 7, z1: 0, height: HA, floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 'n', at: 4.5, width: 1.6, height: 2.6 }],
  windows: [
    { side: 'w', at: -3.5, width: 2.6, height: 0.8, sill: 5.2 },
    { side: 'w', at: -10.5, width: 2.6, height: 0.8, sill: 5.2 },
    { side: 'e', at: -3.5, width: 2.6, height: 0.8, sill: 5.2 },
  ],
};
/** The quarantine cage: 4 × 4 m, 2.4 m barrier walls, open top. */
const CAGE = { x0: -2, z0: -9, x1: 2, z1: -5, h: 2.4 };

/** Records hall, north of the bay. */
const HB = 5;
const B: RoomSpec = {
  x0: -7, z0: -28, x1: 7, z1: -14.2, height: HB, floor: 'wall', ceiling: 'wall', lights: false, omit: ['s'],
  doors: [{ side: 'n', at: -2.5, width: 1.6, height: 2.6 }],
};
/** Records vault in the NW corner of B: real walls W/N/E (to the ceiling), barrier across the front. */
const VAULT = { x0: -7, z0: -28, x1: -1, z1: -22 };
const VAULT_WALL_X = -0.9; // centre line of the vault's east wall (x −1.0 … −0.8)
const HATCH = { at: -25, width: 1.0, sill: 1.2, height: 0.7 };

/** Elevator alcove behind the vault. */
const X: RoomSpec = { x0: -4.1, z0: -31.6, x1: -0.9, z1: -28.2, height: 3.6, floor: 'wall', ceiling: 'wall', lights: false, omit: ['s'] };

const crate = prop('crate', 'crate', 0, -7, { y: 0.12, label: { en: 'OUT OF SCOPE', ko: '범위 밖' } });
const cabinet = prop('cabinet', 'cabinet', 3.0, -19.6);
const spare = prop('records', 'crate', 5.4, -26.9, { rotY: 12, label: { en: 'RECORDS 1998–2003', ko: '기록물 1998–2003' } });

/** Cage barrier walls (fields overlap at the corners, so there is no gap). */
const cageFields: ElementDef[] = [
  { type: 'field', id: 'cage-s', pos: [0, CAGE.h / 2, CAGE.z1], size: [4.12, CAGE.h, 0.12] },
  { type: 'field', id: 'cage-n', pos: [0, CAGE.h / 2, CAGE.z0], size: [4.12, CAGE.h, 0.12] },
  { type: 'field', id: 'cage-w', pos: [CAGE.x0, CAGE.h / 2, -7], size: [0.12, CAGE.h, 3.88] },
  { type: 'field', id: 'cage-e', pos: [CAGE.x1, CAGE.h / 2, -7], size: [0.12, CAGE.h, 3.88] },
];

const hazardRing = (x0: number, z0: number, x1: number, z1: number, m = 0.22, w = 0.12): SolidDef[] => [
  boxFromTo([x0 - m - w, 0, z1 + m], [x1 + m + w, 0.006, z1 + m + w], 'hazard', NC),
  boxFromTo([x0 - m - w, 0, z0 - m - w], [x1 + m + w, 0.006, z0 - m], 'hazard', NC),
  boxFromTo([x0 - m - w, 0, z0 - m], [x0 - m, 0.006, z1 + m], 'hazard', NC),
  boxFromTo([x1 + m, 0, z0 - m], [x1 + m + w, 0.006, z1 + m], 'hazard', NC),
];

/** Bottom of a light well behind a high basement window: the sky, the sun, no view worth mentioning. */
const well = (x: number, z: number): SolidDef => box([x, 5.6, z], [0.02, 1.0, 2.8], 'skyWindow', NC);

// ── Quarantine Bay
const PALLET = [box([0, 0.06, -7], [1.1, 0.12, 0.9], 'wood')];
const POSTS = [emitter(CAGE.x0, CAGE.z0, CAGE.h), emitter(CAGE.x1, CAGE.z0, CAGE.h), emitter(CAGE.x0, CAGE.z1, CAGE.h), emitter(CAGE.x1, CAGE.z1, CAGE.h)];
/** Memo board on legs, SW of the cage, facing the spawn. */
const BOARD = [
  box([-3.4, 1.35, -4.3], [1.6, 1.15, 0.06], 'cork'),
  box([-4.12, 0.62, -4.3], [0.05, 1.24, 0.05], 'metal'),
  box([-2.68, 0.62, -4.3], [0.05, 1.24, 0.05], 'metal'),
];
const SHELF_SW = shelving(-7, -4.6, -6.25, -1.2, 2.2, 3, 1);
const SHELF_NW = shelving(-7, -10.6, -6.25, -8.2, 2.2, 3, 2);
const BAY_DESK = desk(6.35, -3.4, 1.6, 0.8, 'e');
const BAY_COOLER = waterCooler(6.65, -5.4);
const DRUM_PALLET = [box([5.6, 0.07, -0.9], [1.2, 0.14, 1.0], 'wood')];
const DRUM_BOXES = [
  box([5.45, 0.44, -0.95], [0.6, 0.6, 0.6], 'cardboard'),
  box([5.95, 0.39, -0.75], [0.5, 0.5, 0.5], 'cardboard'),
  box([5.6, 0.99, -0.85], [0.5, 0.5, 0.5], 'cardboard'),
];
const BIN_NW = plant(-6.55, -13.45);

// ── Records
/** Vault east wall with the Records Requests hatch, and the counter in front of it. */
const VAULT_WALL = wall([VAULT_WALL_X, VAULT.z0], [VAULT_WALL_X, VAULT.z1 + 0.06], {
  height: HB, openings: [{ at: HATCH.at, width: HATCH.width, sill: HATCH.sill, height: HATCH.height, glass: false }],
});
const HATCH_COUNTER = [box([-0.55, 0.525, HATCH.at], [0.5, 1.05, 1.6], 'wood')];
const SHELF_VAULT = shelving(-6.4, -28, -3.6, -27.45, 2.4, 4, 3);
/** Freestanding archive row, and shelving along the east wall. */
const SHELF_ROW = shelving(4.0, -26.8, 4.6, -21.2, 2.2, 3, 4);
const SHELF_EAST = shelving(6.25, -27.6, 7, -23.2, 2.2, 3, 5);
const BENCH = [box([1.6, 0.23, -27.65], [1.8, 0.46, 0.5], 'wood')];
/** The compliance officer's desk in Records (the officer sits on its south side, facing the hall). */
const RECORDS_DESK = desk(1.6, -16.2, 1.6, 0.8, 's');
const PALM = plant(6.5, -14.75, 1.5);
const FERN = plant(-6.5, -14.75, 1.2);
const REC_COOLER = waterCooler(6.65, -18.6);
/** The filing-cabinet run along Records' south wall. */
const FILE_RUN = [box([-4.0, 0.65, -14.55], [4.6, 1.3, 0.62], 'metal')];
/** Waiting area facing the vault: four chairs and a take-a-number kiosk. */
const CHAIRS = [-5.6, -4.8, -4.0, -3.2].map((x) => [
  box([x, 0.23, -18.6], [0.6, 0.46, 0.55], 'carpetDark'),
  box([x, 0.7, -18.35], [0.6, 0.5, 0.08], 'carpetDark'),
]);
const KIOSK = [box([-6.55, 0.6, -20.6], [0.4, 1.2, 0.4], 'metal')];

// ───────────────────────────── palette ─────────────────────────────

const ENAMEL = '#dfe5e6', RAW = '#aab2b4', FORM = '#99a2a3', PALE = '#c6cfd1', BLUE = '#1c56a0', NAVY = '#1d3550', SAFETY = '#e0a01a', GRAPHITE = '#2a3036';
/** Read through the blue of the barrier: a step deeper than elsewhere. */
const DEEP_ORANGE = '#d2720c', DEEP_BLUE = '#123f7d';
const PUTTY = '#b9ab8d', RUST = '#8c4627', UMBER = '#3a2b20', STRAW = '#c9b88f';
const COLD = '#dcecff', WARM = '#ffc98c', AMBER = '#ffb35c';

/** Bodies of the free-standing file cabinets: 28 mm behind the fronts of landmark 1077 on the sides that have drawers. */
const FD = 0.028;
const RANGES = {
  run: { min: [-6.3, -0.01, -14.86 + FD], max: [-1.7, 1.3, -14.24] },
  row: { min: [4.0 + FD, -0.01, -26.8], max: [4.6 - FD, 2.2, -21.2] },
  east: { min: [6.25 + FD, -0.01, -27.6], max: [6.95, 2.2, -23.2] },
} satisfies Record<string, { min: Vec3; max: Vec3 }>;

const solids: SolidDef[] = [
  // ── Quarantine Bay
  ...room(A),
  well(-7.22, -3.5), well(-7.22, -10.5), well(7.22, -3.5),
  ...hide(PALLET), ...hide(POSTS), ...hide(BOARD),
  // structural columns
  ...[-4.6, 4.6].map((x) => box([x, HA / 2, -7], [0.5, HA, 0.5], 'concrete', { finish: { name: 'boardConcrete', tint: RAW } })),
  ...hide(SHELF_SW), ...hide(SHELF_NW), ...hide(BAY_DESK), ...hide(BAY_COOLER),
  ...hide(DRUM_PALLET), ...hide(DRUM_BOXES), ...hide(BIN_NW),
  ...hazardRing(-4.9, -13.7, -2.3, -11.1, 0.12, 0.1),

  // ── Records hall
  ...room(B),
  ...VAULT_WALL.map((s): SolidDef => ({ ...s, finish: { name: 'plaster', tint: UMBER } })),
  ...hide(HATCH_COUNTER), ...hide(SHELF_VAULT), ...hide(SHELF_ROW), ...hide(SHELF_EAST), ...hide(BENCH), ...hide(RECORDS_DESK),
  ...Object.values(RANGES).map((b) => boxFromTo(b.min as Vec3, b.max as Vec3, 'metal', { ...NC, finish: { name: 'plaster', tint: '#a5997c' } })),
  ...hide(PALM), ...hide(FERN), ...hide(REC_COOLER), ...hide(FILE_RUN), ...CHAIRS.flatMap(hide), ...hide(KIOSK),
  box([-4, 0.03, -21.86], [6.0, 0.06, 0.12], 'hazard', NC),
  box([-4, 4.81, -21.8], [6.0, 0.38, 0.1], 'metal', { ...NC, finish: { name: 'plaster', tint: UMBER } }),

  // ── Elevator alcove
  ...room(X),
];

// ───────────────────────────── decor ─────────────────────────────

const DESK_TOP = topOf([BAY_DESK[0]]), REC_TOP = topOf([RECORDS_DESK[0]]), RUN_TOP = topOf(FILE_RUN), HATCH_TOP = topOf(HATCH_COUNTER);

const BAY_DECOR: DecorDef[] = [
  // the machine: crown over the cage, posts of the barrier, plinth, notice, the board behind the neon
  mark(1070, [0, HA - 1.0, -7], [6, 2, 6]),
  ...([[CAGE.x0, CAGE.z0, 0], [CAGE.x0, CAGE.z1, 90], [CAGE.x1, CAGE.z1, 180], [CAGE.x1, CAGE.z0, 270]] as const)
    .map(([x, z, rotY]) => mark(1075, [x, 1.31, z], [0.24, 2.62, 0.24], { rotY })),
  fit(PALLET, 'landmark', { variant: 1076 }),
  mark(1076, [-3.4, 0.975, -4.3], [1.6, 1.95, 0.48]),
  mark(1076, [0, 3.84, -4.967], [2.98, 1.52, 0.05]),
  // the audience, over the way out
  mark(1071, [4.25, 5.2, -14.025], [4.6, 1.72, 0.29]),
  // the claw, on its rail along the east side
  mark(1072, [5.35, HA - 2.0, -7], [12.6, 4.0, 1.4], { rotY: 90 }),
  // where the air leaves
  mark(1076, [-6.94, 5.68, -7.75], [0.7, 0.7, 0.12], { rotY: 90 }),
  mark(1076, [6.94, 5.68, -7.75], [0.7, 0.7, 0.12], { rotY: -90 }),
  mark(1076, [0, 5.84, -0.06], [0.7, 0.7, 0.12], { rotY: 180 }),
  // west: overalls, gas and pumps, specimens
  ...fitRow(frame(SHELF_SW), 'locker', 3, { rotY: 90, adj: { x0: 0.03 }, each: (i) => ({ variant: 5 + i * 6 }) }),
  ...([[-1.188, 0], [-4.612, 180]] as const).map(([z, rotY]) => mark(1076, [-6.62, 1.1, z], [0.7, 2.2, 0.02], { rotY })),
  againstWall(A, 'w', 'gasCylinders', -5.35, { size: [1.0, 1.75, 0.4], variant: 1, blocksPlayer: true }),
  againstWall(A, 'w', 'pump', -6.75, { size: [1.3, 1.15, 0.6], variant: 3, blocksPlayer: true }),
  fit(frame(SHELF_NW), 'landmark', { rotY: 90, variant: 1073 }),
  fit([BIN_NW[0]], 'trashBin', { rotY: 45, variant: 2, color: SAFETY, adj: { y1: 0.2 } }),
  // south-east: one control station. Desk, wall of pictures, switchgear, and what it is all about, in drums
  fit([BAY_DESK[0], BAY_DESK[1]], 'desk', { rotY: -90, variant: 2, color: ENAMEL }),
  decor('monitor', [6.62, DESK_TOP, -3.72], { size: [0.6, 0.45, 0.2], rotY: -82, variant: 1, label: { en: 'INBOX (4,096)\nAll flagged: out of scope', ko: '받은편지함 (4,096)\n전부 표시됨: 범위 밖' } }),
  decor('monitor', [6.62, DESK_TOP, -3.06], { size: [0.6, 0.45, 0.2], rotY: -100, variant: 3 }),
  onFloor('deskLamp', 6.6, -2.72, DESK_TOP, { rotY: -110, variant: 5, color: SAFETY }),
  onFloor('deskClutter', 6.2, -4.0, DESK_TOP, { rotY: -84, variant: 4 }),
  onFloor('paperStack', 6.18, -2.86, DESK_TOP, { rotY: -100, variant: 1 }),
  onFloor('officeChair', 5.5, -3.45, 0, { rotY: 78, variant: 0, blocksPlayer: true }),
  mark(1076, [6.962, 2.24, -3.56], [2.6, 1.4, 0.065], { rotY: -90 }),
  ...[-2.06, -1.15].map((z, i) => againstWall(A, 'e', 'locker', z, { size: [0.9, 2.1, 0.45], variant: 2 + i * 6, color: '#77858d', blocksPlayer: true })),
  fit(DRUM_PALLET, 'pallet', { variant: 2 }),
  decor('oilDrum', [5.6, 0.14, -0.88], { size: [1.1, 0.98, 0.72], variant: 2, onFloor: true }),
  onFloor('handTruck', 4.12, -0.46, 0, { rotY: 164, variant: 1, blocksPlayer: true }),
  fit(BAY_COOLER, 'waterCooler', { rotY: -90, variant: 2, color: BLUE }),
  // the portal between column and wall, the tray it asks for
  mark(1074, [4.932, 1.18, -7], [1.1, 2.36, 0.16], { rotY: 90, blocksPlayer: true }),
  mark(1074, [6.918, 1.18, -7], [1.1, 2.36, 0.16], { rotY: -90, blocksPlayer: true }),
  mark(1074, [5.925, 2.705, -7], [2.146, 0.69, 1.1]),
  ...[5.2, 6.66].map((x) => decor('curtain', [x, 0, -7.63], { size: [0.36, 2.46, 0.1], variant: 4 })),
  onFloor('landmark', 6.7, -6.08, 0, { size: [0.52, 1.1, 0.42], rotY: -90, variant: 1076, blocksPlayer: true }),
  // east, clean side: glove box, wet bench, protective equipment
  againstWall(A, 'e', 'labBench', -8.95, { size: [1.9, 1.5, 0.75], variant: 3, blocksPlayer: true }),
  againstWall(A, 'e', 'labBench', -10.95, { size: [1.9, 1.5, 0.75], variant: 0, color: '#5f9ccb', blocksPlayer: true }),
  wallDecor(A, 'e', 'toolPegboard', -12.75, 1.42, { size: [1.2, 0.9, 0.06], variant: 3 }),
  againstWall(A, 'e', 'bench', -12.75, { size: [1.4, 0.45, 0.42], variant: 4, blocksPlayer: true }),
  onFloor('trashBin', 6.72, -13.72, 0, { variant: 2, color: SAFETY, blocksPlayer: true }),
  // the way out
  wallDecor(A, 'n', 'fireExtinguisher', 5.86, 0.75, { variant: 4 }),
  wallDecor(A, 'n', 'exitSign', 4.5, 3.0, { label: { en: 'RECORDS', ko: '기록실' }, variant: 3 }),
  wallDecor(A, 'n', 'wallClock', 6.38, 1.98, { size: [0.42, 0.42, 0.06], variant: 3 }),
  // south, behind the spawn on the right: the cold store
  decor('coolingUnit', [-1.5, 0, -0.42], { size: [0.8, 2.0, 0.8], rotY: 180, variant: 0, blocksPlayer: true }),
  againstWall(A, 's', 'fridge', -2.36, { variant: 2, blocksPlayer: true }),
  mark(1076, [-2.722, 0.9, -0.38], [0.66, 1.78, 0.02], { rotY: -90 }),
  onFloor('trashBin', -3.12, -0.3, 0, { variant: 4, blocksPlayer: true }),
  wallDecor(A, 's', 'breakerPanel', -6.0, 1.5, { size: [0.9, 1.3, 0.2], variant: 1 }),
  // for emergencies
  wallDecor(A, 's', 'fireExtinguisher', 2.08, 0.86, { size: [0.36, 0.74, 0.2], variant: 2 }),
  // eyes
  wallDecor(A, 'w', 'cctvCamera', -13.72, 4.35, { size: [0.2, 0.22, 0.44], variant: 0 }),
  wallDecor(A, 's', 'cctvCamera', 6.5, 4.2, { size: [0.2, 0.22, 0.44], variant: 0 }),
];

const RECORDS_DECOR: DecorDef[] = [
  // walls of files, and the ranges in front of them
  mark(1077, [6.94, HB / 2, -21.1], [13.8, HB, 0.12], { rotY: -90 }),
  mark(1077, [-1.72, HB / 2, -14.26], [10.56, HB, 0.12], { rotY: 180 }),
  fit(FILE_RUN, 'landmark', { rotY: 180, variant: 1077 }),
  fit(frame(SHELF_ROW), 'landmark', { rotY: 90, variant: 1077 }),
  fit(frame(SHELF_EAST), 'landmark', { rotY: -90, variant: 1077, adj: { x1: -0.05 } }),
  // the vault from outside, its counter
  mark(1078, [-0.74, HB / 2, -24.97], [6.06, HB, 0.12], { rotY: 90 }),
  mark(1078, [-0.785, 1.55, HATCH.at], [1.24, 0.94, 0.03], { rotY: 90 }),
  fit(HATCH_COUNTER, 'counter', { rotY: 90, variant: 22, color: '#a89468', adj: { x0: 0.03 }, label: { en: 'COUNTER A', ko: '창구 A' } }),
  onFloor('deskClutter', -0.5, -24.4, HATCH_TOP, { size: [0.36, 0.13, 0.24], rotY: 82, variant: 3 }),
  onFloor('paperStack', -0.5, -25.6, HATCH_TOP, { rotY: 97, variant: 4 }),
  // one sad desk, its in-tray, its lamp
  fit([RECORDS_DESK[0], RECORDS_DESK[1]], 'desk', { variant: 1 }),
  // turned to the public before leaving
  decor('monitor', [1.56, REC_TOP, -16.3], { size: [0.46, 0.42, 0.4], rotY: 128, variant: 20, label: { en: 'BACK IN 5 MIN\n(since 1998)', ko: '5분 후 돌아옴\n(1998년부터)' } }),
  onFloor('deskLamp', 0.98, -16.3, REC_TOP, { rotY: 30, variant: 3, color: '#d0702e' }),
  onFloor('typewriter', 2.14, -16.06, REC_TOP, { rotY: -8, variant: 2, color: '#b59a62' }),
  onFloor('deskClutter', 1.02, -15.97, REC_TOP, { size: [0.34, 0.12, 0.22], rotY: 6, variant: 5 }),
  onFloor('landmark', 2.12, -16.42, REC_TOP, { size: [0.32, 0.06, 0.24], rotY: 172, variant: 1076 }),
  onFloor('officeChair', 1.72, -15.42, 0, { rotY: 168, variant: 1, color: '#7a5a2e', blocksPlayer: true }),
  onFloor('landmark', 0.12, -14.62, 0, { size: [0.6, 4.7, 0.5], rotY: 180, variant: 1079, blocksPlayer: true }),
  onFloor('trashBin', 2.72, -15.35, 0, { variant: 5, blocksPlayer: true }),
  onFloor('coatRack', 3.02, -14.72, 0, { rotY: 150, variant: 0, blocksPlayer: true }),
  againstWall(B, 's', 'printer', -0.95, { rotY: 180, variant: 1, blocksPlayer: true }),
  // on the run of files: things that will be filed soon
  onFloor('paperStack', -5.9, -14.6, RUN_TOP, { rotY: 192, variant: 3 }),
  onFloor('boxStack', -4.75, -14.56, RUN_TOP, { size: [0.8, 0.62, 0.42], rotY: 180, variant: 3 }),
  onFloor('plant', -3.55, -14.6, RUN_TOP, { size: [0.34, 0.5, 0.34], variant: 5 }),
  onFloor('typewriter', -2.35, -14.58, RUN_TOP, { rotY: 186, variant: 1, color: '#8f8a6a' }),
  onFloor('libraryLadder', -5.15, -15.32, 0, { size: [0.72, 3.3, 0.86], rotY: 180, variant: 2, color: '#a4522a', blocksPlayer: true }),
  // waiting for a number
  ...CHAIRS.map((c, i) => fit(c, 'armchair', { rotY: 180, variant: 1, color: ['#a4522a', '#a4522a', '#8a6b2e', '#a4522a'][i] })),
  onFloor('coffeeTable', -4.4, -19.62, 0, { size: [0.95, 0.4, 0.6], variant: 3, color: '#c9b183', blocksPlayer: true }),
  onFloor('paperStack', -4.25, -19.6, 0.4, { size: [0.3, 0.05, 0.22], rotY: 25, variant: 5 }),
  onFloor('plant', -2.45, -18.55, 0, { size: [0.55, 1.05, 0.55], variant: 2, blocksPlayer: true }),
  mark(1076, [-6.55, 0.88, -20.6], [0.4, 1.76, 0.4]),
  ...[-18.42, -21.38].map((z) => decor('curtain', [-6.88, 0, z], { size: [0.6, 3.05, 0.18], rotY: 90, variant: 0, color: '#b0652f' })),
  fit(FERN, 'plant', { variant: 4, adj: { y1: 0.15 } }),
  // east side: water, a palm that has never seen a beach
  fit(REC_COOLER, 'waterCooler', { rotY: -90, variant: 1, color: '#a4522a' }),
  fit(PALM, 'tallPlant', { variant: 3, adj: { y1: 0.75 } }),
  wallDecor(B, 's', 'fireExtinguisher', 5.85, 0.75, { variant: 0 }),
  // north: ministry bench, clock
  fit(BENCH, 'bench', { variant: 3 }),
  onFloor('landmark', -0.32, -27.3, 0, { size: [0.76, 1.95, 0.34], rotY: 78, variant: 1076, blocksPlayer: true }),
  wallDecor(B, 'n', 'wallClock', -0.12, 3.9, { size: [0.5, 0.5, 0.07], variant: 4 }),
  // inside the vault: white files, a climate, two cabinets that made it
  ...fitRow(frame(SHELF_VAULT), 'bookshelf', 3, { color: '#e9eef0', adj: { z0: 0.03 }, each: (i) => ({ variant: 7 + i * 8 }) }),
  decor('coolingUnit', [-1.42, 0, -23.35], { size: [0.8, 1.95, 0.76], rotY: -90, variant: 2, blocksPlayer: true }),
  wallDecor(B, 'n', 'exitSign', -2.5, 3.0, { variant: 3 }),
  wallDecor(B, 'n', 'wallClock', -1.32, 2.2, { size: [0.42, 0.42, 0.06], variant: 3 }),
  // somebody thought of the archive
  mark(1077, [-1.03, 1.62, -27.05], [0.46, 0.492, 0.03], { rotY: -90 }),
];

const LIFT_DECOR: DecorDef[] = [
  onFloor('landmark', -1.14, -28.86, 0, { size: [0.6, 1.1, 0.42], rotY: -90, variant: 1076, blocksPlayer: true }),
  wallDecor(X, 'e', 'pictureFrame', -28.86, 1.78, { size: [0.5, 0.66, 0.04], variant: 6 }),
];

// ───────────────────────────── architecture ─────────────────────────────

const RA = archRoom(A), RB = archRoom(B), RX = archRoom(X);
/** The vault as a room of its own; its south side is the barrier. */
const RV = new ArchRoom([VAULT.x0, 0, VAULT.z0, VAULT.x1, HB, VAULT.z1], [{ side: 'n', at: -2.5, width: 1.6, height: 2.6 }]);

/** Lamps that aim at different things: a track from a to b (x, z), `drop` below the ceiling. */
const aimed = (r: ArchRoom, from: Vec2, to: Vec2, drop: number, aim: Vec3[]) => ({ kind: 'track' as const, box: r.box, from, to, aim, drop });
/** The memos over the release bay, and (lamps 1 and 2) the arrow on the wall under them. */
const releaseTrack = aimed(RA, [-4.95, -11.75], [1.65, -11.75], 0.42, [[-4.3, 5.2, -14], [-4.3, 2.6, -14], [-2.9, 2.6, -14], [-2.9, 5.2, -14], [-0.35, 5.35, -14], [1.05, 5.35, -14]]);
const wayOutTrack = wallTrack(RA, 'n', { from: 3.4, to: 5.6, n: 2, h: 1.6, off: 1.9, drop: 0.44 });
/** Behind the spawn: the poster, the cold store, the sign of the department, the drums. */
const southTrack = aimed(RA, [-5.2, -2.3], [6.2, -2.3], 0.98, [[-4.05, 1.9, 0], [-2.0, 1.1, -0.5], [0.6, 3.2, 0], [5.4, 0.7, -0.8]]);
/** What stands in front of the vault's east wall. */
const RH = new ArchRoom([-0.8, 0, -28, 7, HB, -21.94]);
const hatchTrack = wallTrack(RH, 'w', { from: -26.4, to: -22.6, n: 3, h: 1.65, off: 1.9, drop: 0.3 });
const mapTrack = wallTrack(RB, 'n', { from: 0.3, to: 4.6, n: 2, h: 2.7, off: 2.0, drop: 0.3 });

const polar = (r: number, deg: number): Vec2 => [r4(r * Math.cos((deg * Math.PI) / 180)), r4(r * Math.sin((deg * Math.PI) / 180))];

/** Text on a circle, read from outside, letters with their tops to the centre. */
function round(text: string, r: number, h: number, color: string, from = -90): ArchShape[] {
  const wide = (c: string): number => ({ ' ': 0.55, I: 0.42, M: 1.12, W: 1.2, '-': 0.7 })[c] ?? 0.92;
  const total = [...text].reduce((s, c) => s + wide(c), 0);
  let a = 0;
  return [...text].flatMap((c) => {
    const t = r4(from + ((a + wide(c) / 2) / total) * 360);
    a += wide(c);
    if (c === ' ') return [];
    const [x, y] = polar(r + h / 2, t);
    return [lettering(c, h, color, { align: 'c', x, y, turn: r4(t + 90), weight: 0.2 })];
  });
}
/** Radial hazard marks: a yellow ring with black wedges. */
function wedges(r0: number, r1: number, n: number, lean: number): ArchShape[] {
  return Array.from({ length: n }, (_, i): ArchShape => {
    const a = (i * 360) / n, w = 180 / n;
    return { t: 'poly', color: '#1a1c1e', pts: [polar(r0, a), polar(r0, a + w), polar(r1, a + w + lean), polar(r1, a + lean)] };
  });
}
/** Somebody walking. Feet on y = 0, `h` tall, facing +x. */
function walker(x: number, y: number, h: number, color: string): ArchShape[] {
  const k = h / 1.8, P = (...q: Vec2[]): Vec2[] => q.map(([a, b]) => [x + a * k, y + b * k]);
  return [
    { t: 'circle', x: x + 0.05 * k, y: y + 1.62 * k, r: 0.17 * k, color },
    { t: 'line', color, w: 0.27 * k, pts: P([0.02, 1.3], [-0.02, 0.82]) },
    { t: 'line', color, w: 0.15 * k, r: 0.05, pts: P([0, 0.86], [0.22, 0.48], [0.18, 0.02], [0.32, 0.02]) },
    { t: 'line', color, w: 0.15 * k, r: 0.05, pts: P([-0.02, 0.86], [-0.14, 0.44], [-0.42, 0.12]) },
    { t: 'line', color, w: 0.11 * k, r: 0.05, pts: P([0.05, 1.32], [0.3, 1.02], [0.5, 1.14]) },
    { t: 'line', color, w: 0.11 * k, r: 0.05, pts: P([-0.02, 1.32], [-0.26, 1.04], [-0.3, 0.76]) },
  ];
}
/** A box in outline, `s` wide, standing on y. */
const carton = (x: number, y: number, s: number, color: string, w = 0.04): ArchShape[] => [
  { t: 'line', closed: true, color, w, pts: [[x - s / 2, y + w / 2], [x + s / 2, y + w / 2], [x + s / 2, y + s * 0.8], [x - s / 2, y + s * 0.8]] },
  { t: 'line', color, w, pts: [[x - s / 2, y + s * 0.56], [x + s / 2, y + s * 0.56]] },
];

/** Behind every skirting: coarser levels of detail may lift its lower edge by some millimetres, and then the wall shows as a line. */
const BEHIND = { name: 'plaster', tint: '#1f2326' } as const;
/** Cladding this thin runs on behind signs and around status lamps without a hole in it. */
const THIN = 0.0098;
/** Cast concrete in formwork sheets of 2.4 × 1.2 m between two heights: joints, and four tie holes in every sheet. */
function formwork(side: 'n' | 'e' | 's' | 'w', s: Vec2, y: Vec2, sheet: Vec2 = [2.4, 1.2]): ArchDef[] {
  const flip = side === 's' || side === 'w' ? -1 : 1;
  const x0 = Math.min(s[0] * flip, s[1] * flip), w = Math.abs(s[1] - s[0]), h = y[1] - y[0];
  const nx = Math.max(1, Math.round(w / sheet[0])), ny = Math.max(1, Math.round(h / sheet[1]));
  const holes: ArchShape[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (const a of [0.2, 0.8]) for (const b of [0.24, 0.76]) {
    const p = { x: r4(x0 + ((i + a) * w) / nx), y: r4(y[0] + ((j + b) * h) / ny) };
    holes.push({ t: 'circle', ...p, r: 0.024, color: '#7d8687' }, { t: 'circle', ...p, r: 0.015, color: '#2b3032' });
  }
  return [
    ...RA.wall(side, { kind: 'field', finish: { name: 'paintedConcrete', tint: FORM }, s, y, size: sheet, gap: 0.012, thick: THIN }),
    ...RA.paint(side, [0, 0], holes, { wear: 0 }),
  ];
}
/** What ran down a wall over the years: thin tongues below (x, y) in the reader's coordinates. */
const drips = (x: number, y: number, color: string, list: Vec2[]): ArchShape[] =>
  list.map(([dx, len], i): ArchShape => { const w = 0.012 + 0.01 * (i % 3); return { t: 'poly', color, pts: [[x + dx - w, y], [x + dx + w, y], [x + dx + w * 0.7, y - len * 0.7], [x + dx, y - len], [x + dx - w * 0.6, y - len * 0.75]] }; });

/** `n` tiles of the east wall in another colour: 15 × 7.5 cm, every second course shifted by half a tile. */
const tile = (course: number, i: number, n: number, tint: string): ArchDef[] => {
  const z = (i + (course % 2 ? 0.5 : 0)) * 0.15, y = course * 0.075;
  return RA.wall('e', { kind: 'field', finish: { name: 'subway', tint }, s: [r4(z), r4(z + n * 0.15)], y: [r4(y), r4(y + 0.075)] });
};
const LAB = { name: 'subway', tint: '#e4eaea' } as const, WRONG_BLUE = '#7fb0cf';
const BAY_ARCH: ArchDef[] = arch(
  RA.skin({ floor: { name: 'polishedConcrete', tint: '#8f9698' }, walls: { name: 'boardConcrete', tint: '#8f989a' }, ceiling: { name: 'boardConcrete', tint: '#6d7577' } }),
  RA.wall('nesw', { kind: 'field', finish: BEHIND, y: [0, 0.135] }),
  // the shell: enamel to the line, cast sheets above it, raw concrete where nobody was going to look
  RA.wall('ws', { kind: 'field', finish: { name: 'plaster', tint: PALE }, y: [0.135, 1.33] }),
  RA.wall('e', { kind: 'field', finish: { name: 'plaster', tint: PALE }, s: [-7.5, 0], y: [0.135, 1.33] }),
  RA.wall('n', { kind: 'field', finish: { name: 'plaster', tint: PALE }, s: [-1.5, 2.2], y: [0.135, 1.33] }, { kind: 'field', finish: { name: 'plaster', tint: PALE }, s: [-7, -5.7], y: [0.135, 1.33] }),
  formwork('w', [-14, 0], [1.4, 4.72]), formwork('s', [-7, 7], [1.4, 4.72]),
  formwork('e', [-7.5, 0], [1.4, 4.72]), formwork('e', [-14, -7.5], [2.46, 4.72]),
  formwork('n', [-7, -5.7], [1.4, 4.72], [1.4, 1.2]), formwork('n', [-1.5, 2.2], [1.4, 4.72], [1.85, 1.2]), formwork('n', [2.2, 7], [2.46, 4.48], [2.4, 1.2]),
  RA.wall('ws', { kind: 'moulding', profile: 'ledge', mat: 'boardConcrete#8f989a', at: 4.72, size: 1.7 }),
  RA.wall('e', { kind: 'moulding', profile: 'ledge', mat: 'boardConcrete#8f989a', at: 4.72, size: 1.7 }),
  RA.wall('n', { kind: 'moulding', profile: 'ledge', mat: 'boardConcrete#8f989a', at: 4.72, size: 1.7, s: [-1.5, 2.0] }, { kind: 'moulding', profile: 'ledge', mat: 'boardConcrete#8f989a', at: 4.72, size: 1.7, s: [-7, -5.7] }),
  RA.wall('nesw', { kind: 'moulding', profile: 'skirtSteel', mat: `paint${GRAPHITE}` }),
  // corbels under the beams
  RA.wall('ew', { kind: 'piers', style: 'flat', mat: `boardConcrete${RAW}`, at: [-1.7, -12.3], w: 0.5, d: 0.12, y: [5.2, 6.24], base: false, capital: false }),
  RA.wall('ew', { kind: 'piers', style: 'flat', mat: `boardConcrete${RAW}`, at: [-1.7, -12.3], w: 0.36, d: 0.09, y: [4.8, 5.2], base: false, capital: false }),
  RA.wall('s', { kind: 'piers', style: 'flat', mat: `boardConcrete${RAW}`, at: [-4.6, 4.6], w: 0.6, d: 0.12, y: [5.4, 6.08], base: false, capital: false }),
  // the clean corner: white tiles to above head height, from the portal to the door; a few that were replaced in a hurry
  RA.wall('e', { kind: 'field', finish: LAB, s: [-13.98, -7.5], y: [0.135, 2.42], edge: `paint${BLUE}` }),
  RA.wall('n', { kind: 'field', finish: LAB, s: [2.2, 7], y: [0.135, 2.42], edge: `paint${BLUE}` }),
  // (course, tile): what splashed behind the wet bench, and tiles from another delivery
  ([[24, -76, 1], [24, -75, 0], [23, -77, 1], [23, -76, 2], [23, -75, 1], [22, -77, 0], [22, -76, 2], [22, -75, 2], [22, -74, 1], [21, -77, 1], [21, -76, 1], [21, -75, 2], [21, -74, 0], [20, -76, 0], [20, -75, 1], [20, -72, 0], [23, -73, 0], [21, -72, 1]] as const)
    .map(([j, i, k]) => tile(j, i, 1, ['#e3e2c6', '#dedaae', '#d6cf94'][k])),
  tile(26, -54, 2, WRONG_BLUE), tile(24, -56, 2, WRONG_BLUE), tile(23, -56, 1, WRONG_BLUE), tile(26, -64, 1, WRONG_BLUE), tile(29, -58, 1, WRONG_BLUE),
  RA.wall('e', { kind: 'moulding', profile: 'cap', mat: `paint${BLUE}`, s: [-13.98, -7.5], at: 2.42 }),
  RA.wall('n', { kind: 'moulding', profile: 'cap', mat: `paint${BLUE}`, s: [2.2, 7], at: 2.42 }),
  // the line round everything else: to here, and no further
  RA.wall('ws', { kind: 'moulding', profile: 'bumper', mat: `paint${BLUE}`, at: 1.32, size: 0.56 }),
  RA.wall('e', { kind: 'moulding', profile: 'bumper', mat: `paint${BLUE}`, at: 1.32, size: 0.56, s: [-7.5, 0] }),
  RA.wall('n', { kind: 'moulding', profile: 'bumper', mat: `paint${BLUE}`, at: 1.32, size: 0.56, s: [-1.5, 2.2] }, { kind: 'moulding', profile: 'bumper', mat: `paint${BLUE}`, at: 1.32, size: 0.56, s: [-7, -5.7] }),
  // structure
  RA.top({ kind: 'beams', mat: `boardConcrete${RAW}`, along: 'z', at: [-4.6, 4.6], w: 0.5, h: 0.42, type: 'concrete' }),
  RA.top({ kind: 'beams', mat: `boardConcrete${RAW}`, along: 'x', at: [-1.7, -7, -12.3], w: 0.36, h: 0.26, type: 'concrete' }),
  RA.add({ kind: 'columns', style: 'bands', mat: `boardConcrete${RAW}`, bands: [{ y: [0, 1.32], mat: `paint${ENAMEL}` }, { y: [1.32, 1.42], mat: `paint${BLUE}` }], base: `paint${GRAPHITE}`, capital: false }),
  // openings: the light wells of the west are frosted, the eastern one lets the sun in
  RA.wall('ew', { kind: 'surround', style: 'steel', mat: `paint${GRAPHITE}`, to: 'windows' }),
  RA.wall('w', { kind: 'glazing', mat: `paint${GRAPHITE}`, cols: 3, rows: 1, frost: [5.2, 6.0], reeded: [5.2, 6.0] }),
  RA.wall('e', { kind: 'glazing', mat: `paint${GRAPHITE}`, cols: 3, rows: 1 }),
  RA.wall('n', { kind: 'surround', style: 'steel', mat: `paint${ENAMEL}`, to: 'doors' }),
  RA.wall('n', { kind: 'niche', at: 4.25, w: 4.24, y: [4.52, 5.88], depth: 0.17, mat: 'paint#a98d62', back: { name: 'plaster', tint: '#6b5236' }, glow: false }),
  // air: three mains from the crown, past the columns and under the beams, into the walls
  ([1, -1] as const).map((k) => [
    run('duct', [[1.32 * k, 6.0, -7], [2.4 * k, 6.0, -7], [3.5 * k, 5.68, -7.75], [4.9 * k, 5.68, -7.75]], { r: 0.22, hang: HA, mat: 'steel' }),
    run('duct', [[4.9 * k, 5.68, -7.75], [6.92 * k, 5.68, -7.75]], { r: 0.22, hang: HA, outlets: 2.02, mat: 'steel' }),
  ]),
  run('duct', [[0, 6.0, -5.68], [0, 5.84, -4.6], [0, 5.84, -0.08]], { r: 0.22, hang: HA, outlets: 5.0, mat: 'steel' }),
  // pipes from the tanks along the west wall, up the corner and over the south wall
  ([BLUE, SAFETY, ENAMEL] as const).map((c, k) => run('pipe', [
    [-6.92, 2.22, -8.75 - k * 0.12], [-6.92, 2.78 + k * 0.12, -8.75 - k * 0.12], [-6.92, 2.78 + k * 0.12, -0.08], [-6.4 - k * 0.12, 2.78 + k * 0.12, -0.08],
    [-6.4 - k * 0.12, 4.98 + k * 0.12, -0.08], [6.94, 4.98 + k * 0.12, -0.08],
  ], { r: 0.042, mat: `paint${c}`, valves: [2.6 + k * 0.5, 13.2 + k * 0.6], band: '#ffffff' })),
  // the control station talks to the crown
  run('tray', [[6.84, 2.12, -0.9], [6.84, 5.62, -0.9], [0.72, 5.62, -0.9], [0.72, 5.62, -4.1]], { size: [0.26, 0.06], hang: HA, cables: ['#2f3a42', BLUE, '#2f3a42', SAFETY, '#2f3a42'], mat: `paint${GRAPHITE}` }),
  // amber lamps on the concrete
  RA.wall('w', { kind: 'wallLight', type: 'bulkhead', at: [-0.75, -7.55, -12.95], h: 3.3, w: 0.3, mat: `paint${GRAPHITE}`, glow: { color: '#ffc27a', flux: 60 } }),
  RA.wall('s', { kind: 'wallLight', type: 'bulkhead', at: [-5.35, 3.3], h: 3.3, w: 0.3, mat: `paint${GRAPHITE}`, glow: { color: '#ffc27a', flux: 60 } }),
  RA.wall('e', { kind: 'wallLight', type: 'bulkhead', at: [-1.25, -5.6], h: 3.3, w: 0.3, mat: `paint${GRAPHITE}`, glow: { color: '#ffc27a', flux: 60 } }),
  // cold light over the benches; a warm one over the desk, one over the plate
  RA.pendants('linear', [[6.35, -8.95], [6.35, -10.95]], { along: 'z', size: 1.7, drop: 3.35, mat: `paint${ENAMEL}`, glow: { color: COLD, flux: 14 } }),
  RA.pendants('cylinder', [[5.98, -3.3]], { size: 0.16, drop: 1.0, mat: `paint${GRAPHITE}`, glow: { color: WARM, flux: 6 } }),
  RA.pendants('cylinder', [[-3.6, -12.3]], { size: 0.13, drop: 0.62, mat: `paint${GRAPHITE}`, glow: { color: '#ffdfae', flux: 6 } }),
  // a gutter down the west side
  RA.add({ kind: 'floorItem', type: 'channel', at: [[-5.55, -6.2, 0.16, 9.4]] }),
  // ── the disc: resin in a steel ring
  RA.paint('floor', [0, -7], [
    { t: 'circle', x: 0, y: 0, r: 4.2, color: '#2f363a' },
    { t: 'circle', x: 0, y: 0, r: 4.06, color: '#c6ced1', mat: 'steel' },
    { t: 'circle', x: 0, y: 0, r: 4.01, color: '#dfe4e5', mat: 'epoxy' },
  ], { wear: 0 }),
  // years of one trolley: in from the portal, round the cage, away again
  RA.paint('floor', [0, -7], [-0.27, 0.27].flatMap((q): ArchShape[] => [
    { t: 'line', color: '#c4cbcd', w: 0.028, r: 1.2, pts: [[3.86, 0.55 + q], [2.75 + q, 0.55 + q], [2.75 + q, -2.35 - q], [1.0, -2.35 - q]] },
    { t: 'line', color: '#ccd3d5', w: 0.022, r: 1.4, pts: [[-3.5, 1.5 + q], [-2.5 - q, 1.5 + q], [-2.5 - q, -1.2]] },
  ]), { wear: 0.42 }),
  RA.paint('floor', [0, -7], [
    { t: 'circle', x: 0, y: 0, r: 3.94, hole: 3.84, color: BLUE },
    { t: 'circle', x: 0, y: 0, r: 3.26, hole: 2.96, color: SAFETY },
    ...wedges(2.96, 3.26, 60, 3),
    ...round('OUT OF SCOPE - PEOPLE MAY CROSS - THINGS MAY NOT - OUT OF SCOPE - PEOPLE MAY CROSS - THINGS MAY NOT - ', 3.40, 0.26, BLUE, -90 - 21),
    // inside: a metre grid, corners
    ...[-1, 0, 1].flatMap((i): ArchShape[] => [{ t: 'rect', x: i - 0.008, y: -1.9, w: 0.016, h: 3.8, color: '#8fb3d4' }, { t: 'rect', x: -1.9, y: i - 0.008, w: 3.8, h: 0.016, color: '#8fb3d4' }]),
    { t: 'line', closed: true, color: BLUE, w: 0.05, pts: [[-1.8, -1.8], [1.8, -1.8], [1.8, 1.8], [-1.8, 1.8]] },
    // on the doorstep: you may, it may not
    ...walker(-0.95, -2.66, 0.46, BLUE),
    { t: 'arrow', x: -0.7, y: -2.46, len: 0.4, w: 0.07, color: BLUE },
    ...carton(0.62, -2.62, 0.36, '#b8321f', 0.042),
    { t: 'line', color: '#b8321f', w: 0.055, pts: [[0.92, -2.6], [1.19, -2.32]] },
    { t: 'line', color: '#b8321f', w: 0.055, pts: [[0.92, -2.32], [1.19, -2.6]] },
  ], { wear: 0.05 }),
  RA.add({ kind: 'floorItem', type: 'drain', at: [[0, -9.5, 0.28, 0.28]] }),
  // the way of the staff: round the disc, through the portal, to the door
  RA.paint('floor', [0, 0], [
    { t: 'line', color: '#3f7fc4', w: 0.09, r: 0.6, dash: [0.5, 0.22], pts: [[2.3, 1.5], [4.95, 3.0], [4.95, 5.0], [5.92, 6.0], [5.92, 11.6], [4.5, 12.7], [4.5, 13.7]] },
    lettering('STAFF', 0.24, '#3f7fc4', { align: 'c', x: 5.4, y: 9.4, turn: 90, weight: 0.2 }),
  ], { wear: 0.2 }),
  // ── the walls speak
  // north-west: one smooth white field up to where the budget ended; above it the memo about that, on what was there before
  RA.wall('n', { kind: 'field', finish: { name: 'plaster', tint: '#d3dbdb' }, s: [-5.7, -1.5], y: [0.14, 4.12] }),
  RA.paint('n', [-3.6, 0], [
    { t: 'rect', x: -2.1, y: 0.14, w: 0.09, h: 3.98, color: BLUE }, { t: 'rect', x: 2.01, y: 0.14, w: 0.09, h: 3.98, color: BLUE }, { t: 'rect', x: -2.1, y: 4.03, w: 4.2, h: 0.09, color: BLUE },
    { t: 'arrow', x: -0.42, y: 3.86, len: 1.36, w: 0.36, turn: -90, color: DEEP_ORANGE },
    lettering('400', 0.56, DEEP_BLUE, { align: 'c', x: 1.08, y: 3.2, style: 'stencil', weight: 0.21 }),
    lettering('KG', 0.42, DEEP_BLUE, { align: 'c', x: 1.08, y: 2.62, style: 'stencil', weight: 0.21 }),
  ], { wear: 0.04 }),
  RA.paint('n', [-5.5, 0], [
    { t: 'rect', x: 0, y: 0.14, w: 0.035, h: 3.86, color: BLUE },
    ...Array.from({ length: 19 }, (_, i): ArchShape => ({ t: 'rect', x: 0, y: r4((i + 1) * 0.2 - 0.0125), w: (i + 1) % 5 ? 0.12 : 0.34, h: 0.025, color: BLUE })),
    ...[1, 2, 3].map((m) => lettering(`${m}.0`, 0.2, BLUE, { x: 0.44, y: m - 0.1, weight: 0.18 })),
  ], { wear: 0.05 }),
  RA.paint('n', [0.35, 1.78], [lettering('107', 1.45, '#cfd6d6', { align: 'c', style: 'stencil', weight: 0.22 })], { wear: 0.12 }),
  RA.paint('s', [0.6, 1.47], [lettering('MAXIMUM SAFE LEVEL OF SCOPE', 0.085, '#e6ebe9', { align: 'c', weight: 0.19 })], { wear: 0.04 }),
  RA.paint('w', [-12.4, 1.47], [lettering('MAXIMUM SAFE LEVEL OF SCOPE', 0.085, '#e6ebe9', { align: 'c', weight: 0.19 })], { wear: 0.04 }),
  // west: advice, on both sides of the column
  RA.paint('w', [-3.4, 3.66], [lettering('IF IT GROWS,', 0.5, '#d9dfde', { align: 'c', style: 'stencil', weight: 0.21 })], { wear: 0.1 }),
  RA.paint('w', [-10.75, 3.66], [lettering('DO NOT NAME IT.', 0.46, '#d9dfde', { align: 'c', style: 'stencil', weight: 0.21 })], { wear: 0.1 }),
  // east, before the portal: instructions
  RA.paint('e', [-5.5, 0], [
    lettering('WASH', 0.3, '#d9dfde', { x: -0.95, y: 2.62, style: 'stencil', weight: 0.21 }),
    ...['1 HANDS', '2 HEAD', '3 HOPE'].map((t, i) => lettering(t, 0.19, '#d9dfde', { x: -0.95, y: 2.3 - i * 0.29, weight: 0.19 })),
  ], { wear: 0.03 }),
  // south: the sign of the department, and a repair of a repair
  RA.paint('s', [0.6, 3.17], [
    { t: 'poly', color: SAFETY, pts: [[0, -1.55], [1.55, 0], [0, 1.55], [-1.55, 0]] },
    { t: 'line', closed: true, color: '#17191b', w: 0.1, pts: [[0, -1.36], [1.36, 0], [0, 1.36], [-1.36, 0]] },
    { t: 'rect', x: -0.62, y: -0.5, w: 0.26, h: 0.26, color: '#17191b' },
    { t: 'line', closed: true, color: '#17191b', w: 0.075, pts: [[-0.62, -0.46], [0.02, -0.46], [0.02, 0.14], [-0.62, 0.14]] },
    { t: 'line', closed: true, color: '#17191b', w: 0.075, pts: [[-0.62, -0.46], [0.52, -0.46], [0.52, 0.62], [-0.62, 0.62]] },
    { t: 'arrow', x: -0.24, y: -0.14, len: 0.66, w: 0.085, turn: 43, color: '#17191b' },
  ], { wear: 0.06 }),
  RA.paint('s', [3.15, 0], [
    { t: 'poly', color: '#a5adac', pts: [[-0.62, 1.93], [-0.2, 1.88], [0.51, 1.95], [0.58, 2.34], [0.55, 2.78], [0.02, 2.83], [-0.57, 2.79], [-0.6, 2.4]] },
    { t: 'poly', color: '#8f9897', pts: [[0.02, 2.3], [0.4, 2.27], [0.44, 2.62], [0.05, 2.66]] },
    lettering('PATCH 1.0.7', 0.075, '#59625f', { align: 'c', y: 2.03, x: 0, style: 'stencil', weight: 0.2 }),
  ], { wear: 0.03 }),
  // where the valves drip
  RA.paint('w', [-6.2, 2.7], drips(0, 0, '#86705c', [[-0.05, 0.62], [0.03, 0.95], [0.1, 0.44], [0.16, 0.7]]), { wear: 0.3 }),
  RA.paint('s', [-4.9, 4.9], drips(0, 0, '#7f8788', [[-0.12, 0.5], [-0.04, 1.05], [0.05, 0.7], [0.12, 0.36]]), { wear: 0.25 }),
  releaseTrack, wayOutTrack, southTrack,
);

/** How to request a form: 3.9 × 2.7 m, origin at its lower left corner. */
const PROCESS: ArchShape[] = (() => {
  const ink = '#4a2a1a', w = 0.045;
  const node = (x: number, y: number, bw: number, bh: number, fill: string, text: string[], c = ink, h = 0.1): ArchShape[] => [
    { t: 'rect', x: x - bw / 2, y: y - bh / 2, w: bw, h: bh, r: 0.07, color: fill },
    ...text.map((s, i): ArchShape => lettering(s, h, c, { align: 'c', x, y: y - h / 2 + ((text.length - 1) / 2 - i) * h * 1.65, weight: 0.19 })),
  ];
  const path = (pts: Vec2[], turn: number): ArchShape[] => {
    const [x, y] = pts[pts.length - 1];
    const [ax, ay] = polar(0.02, turn);
    return [{ t: 'line', color: ink, w, r: 0.14, pts }, { t: 'arrow', x: r4(x - ax), y: r4(y - ay), len: 0.17, w: 0.06, turn, color: ink }];
  };
  return [
    lettering('HOW TO REQUEST A FORM', 0.19, ink, { x: 0, y: 2.62, weight: 0.2 }),
    { t: 'rect', x: 0, y: 2.5, w: 3.9, h: 0.03, color: ink },
    ...node(0.65, 2.0, 1.3, 0.52, '#b5562a', ['FILL IN', 'FORM 107'], '#f2e4c4'),
    ...path([[1.3, 2.0], [2.38, 2.0]], 0),
    ...node(3.2, 2.0, 1.3, 0.52, '#c99a3c', ['ATTACH', 'FORM 107'], ink),
    ...path([[3.2, 1.74], [3.2, 1.42]], -90),
    { t: 'poly', color: '#5f6f58', pts: [[3.2, 1.25], [3.95, 0.72], [3.2, 0.19], [2.45, 0.72]] },
    lettering('IS IT', 0.1, '#f2e4c4', { align: 'c', x: 3.2, y: 0.75, weight: 0.19 }), lettering('A FORM?', 0.1, '#f2e4c4', { align: 'c', x: 3.2, y: 0.59, weight: 0.19 }),
    ...path([[2.45, 0.72], [1.5, 0.72]], 180),
    lettering('YES', 0.085, ink, { align: 'c', x: 2.1, y: 0.8, weight: 0.2 }),
    ...node(0.65, 0.72, 1.3, 0.52, '#7d3a22', ['REQUEST', 'FORM 107'], '#f2e4c4'),
    ...path([[0.65, 0.98], [0.65, 1.55]], 90),
    // the only way out, small
    { t: 'line', color: ink, w: 0.02, dash: [0.06, 0.05], pts: [[3.2, 0.19], [3.2, -0.08], [1.72, -0.08]] },
    lettering('NO', 0.07, ink, { x: 3.28, y: 0.02, weight: 0.2 }),
    lettering('OR USE THE WINDOW ←'.replace('←', ''), 0.075, ink, { x: 0.42, y: -0.115, weight: 0.18 }),
    { t: 'arrow', x: 0.32, y: -0.08, len: 0.3, w: 0.03, turn: 180, color: ink },
  ];
})();

/** A window for a floor that has none. 2.4 × 1.5 m, origin at its lower left corner. */
const VIEW: ArchShape[] = [
  { t: 'rect', x: -0.09, y: -0.09, w: 2.58, h: 1.68, color: '#5a3a22' },
  { t: 'rect', x: 0, y: 0, w: 2.4, h: 1.5, color: '#e6c483' },
  { t: 'rect', x: 0, y: 0.95, w: 2.4, h: 0.55, color: '#dda765' },
  { t: 'rect', x: 0, y: 1.22, w: 2.4, h: 0.28, color: '#c9824a' },
  { t: 'circle', x: 1.62, y: 0.86, r: 0.24, color: '#f4e2b4' },
  { t: 'poly', color: '#a8764a', pts: [[0, 0.62], [0.42, 1.02], [0.72, 0.8], [1.1, 1.14], [1.5, 0.74], [1.86, 0.9], [2.4, 0.6], [2.4, 0.3], [0, 0.3]] },
  { t: 'poly', color: '#6f5a3c', pts: [[0, 0.44], [0.5, 0.6], [1.0, 0.46], [1.6, 0.6], [2.4, 0.42], [2.4, 0.2], [0, 0.2]] },
  { t: 'rect', x: 0, y: 0.17, w: 2.4, h: 0.2, color: '#8f9a7c' },
  { t: 'rect', x: 1.42, y: 0.17, w: 0.42, h: 0.2, color: '#d8c48c' },
  { t: 'poly', color: '#3d3a26', pts: [[0, 0], [2.4, 0], [2.4, 0.16], [1.7, 0.2], [0.9, 0.12], [0, 0.22]] },
  ...[0.16, 0.34, 0.55, 2.2].map((x, i): ArchShape => ({ t: 'poly', color: '#33321f', pts: [[x - 0.09, 0.1], [x + 0.09, 0.1], [x, 0.62 + (i % 2) * 0.14]] })),
  { t: 'rect', x: 1.17, y: 0, w: 0.06, h: 1.5, color: '#5a3a22' },
  { t: 'rect', x: 0, y: 0.98, w: 2.4, h: 0.05, color: '#5a3a22' },
  lettering('WINDOW (PENDING APPROVAL)', 0.075, '#4a2a1a', { align: 'c', x: 1.2, y: -0.26, weight: 0.18 }),
];

/** Walls that are filing cabinets: 0.46 × 0.322 m drawers. Fronts are flat panels (exact light); landmark 1077 adds cards, pulls and the open ones. */
const DRAWERS = { y: [0.07, 4.9] as Vec2, size: [0.46, 0.322] as Vec2 };
const drawerWall = (side: 'e' | 's', s: Vec2): ArchDef[] =>
  RB.wall(side, { kind: 'field', finish: { name: 'plaster', tint: PUTTY }, s, ...DRAWERS, gap: 0.01, thick: 0.012, tints: ['#b9ab8d', '#b2a486', '#c0b294', '#ada083', '#b9ab8d', '#bdae8c'] });
/** Drawers on one long side of a range: `room` is the air in front of it (longer than the range), `side` its wall that is the range, `s` where it is. */
const rangeFronts = (room: ArchRoom, side: 'e' | 's' | 'w', s: Vec2): ArchDef[] => [
  ...room.wall(side, { kind: 'field', finish: { name: 'plaster', tint: PUTTY }, s, y: [0.05, room.h - 0.02], size: DRAWERS.size, gap: 0.01, thick: 0.012, tints: ['#b9ab8d', '#b2a486', '#c0b294', '#ada083', '#b9ab8d', '#bdae8c'] }),
  ...room.wall(side, { kind: 'field', finish: { name: 'plaster', tint: '#2a211a' }, s, y: [0, 0.05] }),
];
/** The widest wall spells its own index: cells of a 5 × 7 letter grid, reader's left to right, bottom up. */
const MISC: ArchShape[] = (() => {
  const rows = [['10001', '11011', '10101', '10101', '10001', '10001', '10001'], ['111', '010', '010', '010', '010', '010', '111'], ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], ['01111', '10000', '10000', '10000', '10000', '10000', '01111']];
  const nx = 30, ny = 15, pw = 13.8 / nx, ph = (DRAWERS.y[1] - DRAWERS.y[0]) / ny, e = 0.0085;
  const reds = ['#8c4627', '#974d2c', '#823f22', '#8c4627', '#9c5530'];
  let i0 = 3;
  return rows.flatMap((r) => {
    const cells = r.flatMap((line, j) => [...line].flatMap((b, q): ArchShape[] => (b === '0' ? [] : [{
      t: 'rect', x: r4(-28 + (i0 + q) * pw + e), y: r4(DRAWERS.y[0] + (ny - 2 - j) * ph + e), w: r4(pw - 2 * e), h: r4(ph - 2 * e), color: reds[(i0 * 3 + q * 7 + j * 5) % reds.length],
    }])));
    i0 += r[0].length + 2;
    return cells;
  });
})();

// parts of the hall and the cells of their egg-crate ceiling: every tube fills two cells, every lamp sits in one
const hallParts = [RB.part(-7, -22, 7, -14.2), RB.part(-0.8, -28, 7, -22)];
const CELL = 14 / 23;
const tube = (x: number, z: number): [number, number, number, number] => [r4(x), r4(z + 0.03), r4(x), r4(z + 1.17)];
/** The field of the carpet: an L around the vault, 0.7 m off the furniture along the walls. */
const FIELD = { x0: -6.2, x1: 6.0, xv: 0.2, z0: -27.1, z1: -21.3, z2: -15.3 };
/** The rug under the desk: the drawing of the carpet stops at its edges. */
const RUG = { x0: 0.35, x1: 2.95, z0: -17.0, z1: -14.95 };
const FIELD_LINES: ArchShape[] = (() => {
  const seam = (a: Vec2, b: Vec2): ArchShape => ({ t: 'line', color: '#6a4133', mat: 'carpetPlush#ffffff', w: 0.018, pts: [[a[0], -a[1]], [b[0], -b[1]]] });
  const out: ArchShape[] = [];
  for (let x = FIELD.x1 - 1.2; x > FIELD.x0; x = r4(x - 1.2)) out.push(seam([x, x > RUG.x0 && x < RUG.x1 ? RUG.z0 : FIELD.z2], [x, x > FIELD.xv ? FIELD.z0 : FIELD.z1]));
  for (let z = r4(FIELD.z2 - 1.2); z > FIELD.z0; z = r4(z - 1.2)) {
    const x0 = z < FIELD.z1 ? FIELD.xv : FIELD.x0;
    if (z > RUG.z0) out.push(seam([x0, z], [RUG.x0, z]), seam([RUG.x1, z], [FIELD.x1, z]));
    else out.push(seam([x0, z], [FIELD.x1, z]));
  }
  const edge: Vec2[] = [[RUG.x1, FIELD.z2], [FIELD.x1, FIELD.z2], [FIELD.x1, FIELD.z0], [FIELD.xv, FIELD.z0], [FIELD.xv, FIELD.z1], [FIELD.x0, FIELD.z1], [FIELD.x0, FIELD.z2], [RUG.x0, FIELD.z2]];
  return [...out, { t: 'line', color: '#c99a56', w: 0.045, pts: edge.map(([x, z]): Vec2 => [x, -z]) }];
})();
/** Big index on the end of a range, in the two tones of the walls. `x` is the middle of the face. */
const rangeEnd = (b: { min: Vec3; max: Vec3 }, end: 'n' | 's', letter: string): ArchDef[] => {
  const w = b.max[0] - b.min[0], x = r4((b.min[0] + b.max[0]) / 2), z = end === 's' ? b.max[2] : b.min[2];
  const air = end === 's' ? new ArchRoom([b.min[0], 0, z, b.max[0], b.max[1], z + 1]) : new ArchRoom([b.min[0], 0, z - 1, b.max[0], b.max[1], z]);
  return air.paint(end === 's' ? 'n' : 's', [x, 0], [
    { t: 'rect', x: -w / 2, y: 0.05, w, h: 1.05, color: RUST }, { t: 'rect', x: -w / 2, y: 1.1, w, h: b.max[1] - 1.1, color: STRAW }, { t: 'rect', x: -w / 2, y: 1.1, w, h: 0.035, color: UMBER },
    lettering('107', 0.13, RUST, { align: 'c', x: 0, y: 1.99, weight: 0.2 }), lettering(letter, 0.36, RUST, { align: 'c', x: 0, y: 1.58, weight: 0.22 }),
  ], { wear: 0.02 });
};
const RECORDS_ARCH: ArchDef[] = arch(
  // one calm rust field in a dark border; a thin grid of 1.2 m in it, to judge distances by
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#54362c' }, rects: [[-7, -22, 7, -14.2], [-1, -28, 7, -22]] }),
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#7f5142' }, rects: [[FIELD.x0, FIELD.z1, FIELD.x1, FIELD.z2], [FIELD.xv, FIELD.z0, FIELD.x1, FIELD.z1]] }),
  RB.paint('floor', [0, 0], FIELD_LINES, { wear: 0 }),
  RB.skin({ ceiling: { name: 'smoothCeiling', tint: '#bdb092' } }),
  // two-tone walls, the dado as high as the counter
  RB.wall('nesw', { kind: 'field', finish: BEHIND, y: [0, 0.19] }),
  drawerWall('e', [-28, -14.2]), drawerWall('s', [-7, 3.56]),
  RB.paint('e', [0, 0], MISC, { wear: 0 }),
  rangeFronts(new ArchRoom([-6.5, 0, -15.4, -1.5, 1.3, RANGES.run.min[2]]), 's', [-6.3, -1.7]),
  rangeFronts(new ArchRoom([3.4, 0, -27, RANGES.row.min[0], 2.2, -21]), 'e', [-26.8, -21.2]), rangeFronts(new ArchRoom([RANGES.row.max[0], 0, -27, 5.2, 2.2, -21]), 'w', [-26.8, -21.2]),
  rangeFronts(new ArchRoom([5.6, 0, -27.8, RANGES.east.min[0], 2.2, -23]), 'e', [-27.6, -23.2]),
  rangeEnd(RANGES.row, 's', 'A'), rangeEnd(RANGES.row, 'n', 'A'), rangeEnd(RANGES.east, 's', 'B'),
  RB.wall('w', { kind: 'field', finish: { name: 'plaster', tint: STRAW }, s: [-22, -14.2] }, { kind: 'field', finish: { name: 'plaster', tint: RUST }, s: [-22, -14.2], y: [0.19, 1.1] }),
  RB.wall('n', { kind: 'field', finish: { name: 'plaster', tint: STRAW }, s: [-0.8, 7] }, { kind: 'field', finish: { name: 'plaster', tint: RUST }, s: [-0.8, 7], y: [0.19, 1.1] }),
  RB.wall('s', { kind: 'field', finish: { name: 'plaster', tint: STRAW }, s: [3.57, 7] }, { kind: 'field', finish: { name: 'plaster', tint: RUST }, s: [5.3, 7], y: [0.19, 1.1] }),
  RB.wall('w', { kind: 'moulding', profile: 'bumper', mat: `paint${UMBER}`, s: [-22, -14.2], at: 1.06 }, { kind: 'moulding', profile: 'skirtTall', mat: `paint${UMBER}`, s: [-22, -14.2] }),
  RB.wall('n', { kind: 'moulding', profile: 'bumper', mat: `paint${UMBER}`, s: [-0.8, 7], at: 1.06 }, { kind: 'moulding', profile: 'skirtTall', mat: `paint${UMBER}`, s: [-0.8, 7] }),
  RB.wall('s', { kind: 'surround', style: 'timber', mat: `paint${UMBER}`, to: 'doors' }),
  // the vault from outside, up to the belt course: enamel sheets a metre wide around the hatch
  RH.wall('w', { kind: 'field', finish: { name: 'plaster', tint: '#cdbf9c' }, y: [1.18, 2.49], size: [1.01, 1.31], gap: 0.008, thick: 0.012 }),
  RH.wall('w', { kind: 'field', finish: BEHIND, y: [0, 0.135] }, { kind: 'field', finish: { name: 'plaster', tint: RUST }, y: [0.135, 1.08], size: [1.01, 0.98], gap: 0.008, thick: 0.012 }),
  RH.wall('w', { kind: 'moulding', profile: 'bumper', mat: `paint${UMBER}`, at: 1.08, size: 0.62 }, { kind: 'moulding', profile: 'skirtSteel', mat: `paint${UMBER}` }),
  // a dark band that the grid of the ceiling dies into
  RB.wall('w', { kind: 'field', finish: { name: 'plaster', tint: UMBER }, s: [-22, -14.2], y: [4.44, HB] }),
  RB.wall('n', { kind: 'field', finish: { name: 'plaster', tint: UMBER }, s: [-0.8, 7], y: [4.44, HB] }),
  RB.wall('s', { kind: 'field', finish: { name: 'plaster', tint: UMBER }, s: [3.57, 7], y: [4.44, HB] }),
  // pale egg-crate ceiling with rows of tubes above it, all of them on but two; none over the desk, which has its own light
  hallParts.map((p) => p.top({ kind: 'cells', mat: 'paint#d2c6a4', cell: 0.6, depth: 0.12, drop: 0.12, back: false })),
  RB.add({ kind: 'strip', on: 'ceiling', w: 0.14, lines: [
    ...[2, 8, 14, 20].flatMap((k) => [-21.4, -19].map((z) => tube(-7 + (k + 0.5) * CELL, z))), ...[1.9, 5.5].flatMap((x) => [-26.2, -23.8].map((z) => tube(x, z))),
  ], glow: { color: '#fff0c8', flux: 26 } }, { kind: 'strip', on: 'ceiling', w: 0.14, lines: [tube(-7 + 8.5 * CELL, -16.6), tube(-7 + 20.5 * CELL, -16.6)], glow: { color: '#fff0c8', flux: 0.3, look: 0.35 } }),
  RB.pendants('cylinder', [[r4(-7 + 16.5 * CELL), -19.3], [5.5, -26.5]], { size: 0.12, drop: 0.36, mat: `paint${UMBER}`, glow: { color: '#ffe8c8', flux: 3 } }),
  RB.pendants('dome', [[1.6, -16.05]], { size: 1.35, drop: 2.35, mat: 'paint#b5562a', glow: { color: '#ffc27c', flux: 95 } }),
  // under the desk: the only rug the budget allowed
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#8a744c' }, rects: [[RUG.x0, RUG.z0, RUG.x1, RUG.z1]], edge: `paint${UMBER}`, edgeW: 0.03 }),
  RB.paint('n', [0.15, 1.5], PROCESS, { wear: 0.02 }),
  RB.paint('w', [-18.7, 1.42], VIEW, { wear: 0 }),
  // the queue
  RB.paint('floor', [0, 0], [
    { t: 'line', color: '#d9b26a', w: 0.07, pts: [[1.1, 24.0], [1.1, 26.0]] },
    lettering('WAIT HERE', 0.16, '#d9b26a', { align: 'c', x: 1.34, y: 25.0, turn: -90, weight: 0.2 }),
  ], { wear: 0.25 }),
  // one long washer for the index on the east wall: lamps in a row would cut its letters into arches
  RB.pendants('linear', [[4.9, -21.5]], { along: 'z', size: 10.4, drop: 0.38, mat: `paint${UMBER}`, glow: { color: '#ffe2b4', flux: 1.2, look: 2.4 } }),
  mapTrack, hatchTrack,
);

/** `COLD_GREY`: the sheet behind the plate stands in the key light, and what is drawn on it has to be read through the hatch. */
const COLD_WHITE = { name: 'smoothCeiling', tint: '#c9d3d7' } as const, COLD_GREY = { name: 'smoothCeiling', tint: '#aebac0' } as const, STEEL_BASE = '#46555e';
/** Base of the cold store: dark sheets with cold-air slots, a ledge, a blue line under it. */
function coldBase(side: 'n' | 'e' | 'w', s: Vec2, sheet: number): ArchDef[] {
  const flip = side === 'w' ? -1 : 1, x0 = Math.min(s[0] * flip, s[1] * flip), w = Math.abs(s[1] - s[0]), n = Math.max(1, Math.round(w / sheet));
  return [
    ...RV.wall(side, { kind: 'field', finish: { name: 'plaster', tint: STEEL_BASE }, s, y: [0.14, 0.98], size: [sheet, 0.9], gap: 0.012, thick: THIN }),
    ...RV.paint(side, [0, 0], Array.from({ length: n }, (_, i) => [0, 1, 2, 3].map((q): ArchShape => ({ t: 'rect', x: r4(x0 + (i + 0.5) * (w / n) - 0.28), y: 0.3 + q * 0.055, w: 0.56, h: 0.022, r: 0.011, color: '#141a1e' }))).flat(), { wear: 0 }),
    ...RV.wall(side, { kind: 'moulding', profile: 'ledge', mat: 'steel#c3ccd1', s, at: 0.985, size: 1 }),
  ];
}
const VAULT_ARCH: ArchDef[] = arch(
  RV.skin({ floor: { name: 'epoxy', tint: '#9fb0b9' }, ceiling: { name: 'smoothCeiling', tint: '#a9b7be' } }),
  RV.wall('new', { kind: 'field', finish: BEHIND, y: [0, 0.14] }),
  coldBase('n', [-7, -1], 1.5), coldBase('e', [-28, -22], 1.5), coldBase('w', [-28, -26.5], 1.5), coldBase('w', [-23.5, -22], 1.5),
  RV.wall('n', { kind: 'field', finish: COLD_WHITE, y: [1.015, HB], size: [3, 1.33], gap: 0.012, thick: THIN }),
  RV.wall('e', { kind: 'field', finish: COLD_WHITE, y: [1.015, HB], size: [1.5, 1.33], gap: 0.012, thick: THIN }),
  RV.wall('w', { kind: 'field', finish: COLD_WHITE, s: [-28, -26.5], y: [1.015, HB], size: [1.5, 1.33], gap: 0.012, thick: THIN }, { kind: 'field', finish: COLD_WHITE, s: [-23.5, -22], y: [1.015, HB], size: [1.5, 1.33], gap: 0.012, thick: THIN }),
  // one sheet without a joint behind the plate, to measure against
  RV.wall('w', { kind: 'field', finish: COLD_GREY, s: [-26.5, -23.5], y: [0.14, 3.34], size: [3, 3.2], gap: 0.012, thick: THIN }, { kind: 'field', finish: COLD_GREY, s: [-26.5, -23.5], y: [3.34, HB], size: [3, 1.66], gap: 0.012, thick: THIN }),
  RV.wall('new', { kind: 'moulding', profile: 'skirtSteel', mat: `paint${GRAPHITE}` }),
  RV.add({ kind: 'strip', on: 'n', w: 0.018, lines: [[-6.98, 0.95, -3.4, 0.95], [-1.6, 0.95, -1.02, 0.95]], glow: { color: '#5fb0ff', flux: 1.6, look: 3 } },
    { kind: 'strip', on: 'e', w: 0.018, lines: [[-27.98, 0.95, -22.05, 0.95]], glow: { color: '#5fb0ff', flux: 1.6, look: 3 } },
    { kind: 'strip', on: 'w', w: 0.018, lines: [[-27.98, 0.95, -26.52, 0.95], [-23.48, 0.95, -22.05, 0.95]], glow: { color: '#5fb0ff', flux: 1.6, look: 3 } }),
  RV.wall('n', { kind: 'surround', style: 'steel', mat: `paint${ENAMEL}`, to: 'doors' }),
  RV.add({ kind: 'strip', on: 'ceiling', w: 0.16, lines: [-5.7, -4.7].map((x): [number, number, number, number] => [x, -27.6, x, -22.5]), glow: { color: '#e2eeff', flux: 9 } },
    { kind: 'strip', on: 'ceiling', w: 0.16, lines: [-3.7, -2.7, -1.7].map((x): [number, number, number, number] => [x, -27.6, x, -22.5]), glow: { color: '#d6e9ff', flux: 0.8, look: 0.5 } }),
  RV.pendants('cylinder', [[-5.2, -25]], { size: 0.18, drop: 0.5, mat: `paint${GRAPHITE}`, glow: { color: '#eaf4ff', flux: 8 } }),
  // the hose of the climate, up into the ceiling
  run('duct', [[-1.42, 1.9, -23.3], [-1.42, 4.98, -23.3]], { r: 0.09, mat: 'steel' }),
  // a metre grid, and the outline of a large record
  RV.paint('floor', [-4, -25], [-2, -1, 0, 1, 2].flatMap((i): ArchShape[] => [{ t: 'rect', x: i - 0.008, y: -2.95, w: 0.016, h: 5.9, color: '#6f97ba' }, { t: 'rect', x: -2.95, y: i - 0.008, w: 5.9, h: 0.016, color: '#6f97ba' }]), { wear: 0 }),
  RV.paint('n', [-5.5, 0], [
    lettering('NOTHING IS EVER LOST HERE.', 0.145, BLUE, { align: 'c', y: 3.16, weight: 0.19 }),
    lettering('IT IS MERELY UNFINDABLE.', 0.09, BLUE, { align: 'c', y: 2.92, weight: 0.17 }),
  ], { wear: 0 }),
  RV.paint('w', [-25, 0], [
    { t: 'line', closed: true, color: BLUE, w: 0.05, dash: [0.16, 0.1], pts: [[-0.55, 0.2], [0.55, 0.2], [0.55, 3.08], [-0.55, 3.08]] },
    ...[0.92, 1.64, 2.36].map((y): ArchShape => ({ t: 'line', color: BLUE, w: 0.022, dash: [0.12, 0.1], pts: [[-0.55, y], [0.55, y]] })),
    { t: 'line', color: BLUE, w: 0.02, pts: [[0.85, 0.2], [0.85, 3.08]] }, { t: 'line', color: BLUE, w: 0.02, pts: [[0.76, 3.08], [0.94, 3.08]] }, { t: 'line', color: BLUE, w: 0.02, pts: [[0.76, 0.2], [0.94, 0.2]] },
    lettering('3.0 M', 0.15, BLUE, { align: 'c', x: 1.06, y: 1.64, turn: -90, weight: 0.19 }),
  ], { wear: 0 }),
);

const COBALT = { name: 'subway', tint: '#1f5a9c' } as const;
const LIFT_ARCH: ArchDef[] = arch(
  RX.skin({ floor: { name: 'epoxy', tint: '#aebcc3' }, walls: { name: 'smoothCeiling', tint: '#dde6ea' }, ceiling: { name: 'smoothCeiling', tint: '#dfe7ea' } }),
  RX.wall('nesw', { kind: 'field', finish: BEHIND, y: [0, 0.135] }),
  RX.wall('new', { kind: 'field', finish: COBALT, y: [0.135, 2.72] }, { kind: 'moulding', profile: 'cap', mat: `paint${ENAMEL}`, at: 2.72 }, { kind: 'moulding', profile: 'skirtSteel', mat: `paint${GRAPHITE}` }),
  RX.wall('s', { kind: 'field', finish: COBALT, y: [0.135, 2.72] }, { kind: 'surround', style: 'steel', mat: `paint${ENAMEL}`, to: 'doors' }),
  RX.top({ kind: 'coffers', mat: 'paint#d3dcdf', shape: 'round', grid: [1, 1], rib: 0.55, depth: 0.24, steps: 2, field: { name: 'smoothCeiling', tint: '#dfe7ea' }, glow: { type: 'cove', color: COLD, flux: 2.4 } }),
  // the edge of the dropped plane against the walls
  RX.wall('nesw', { kind: 'moulding', profile: 'corniceSmall', mat: 'paint#d3dcdf', at: 3.284 }),
  // final inspection: a frame of light before the lift, a stamp on whoever got this far
  RX.add({ kind: 'strip', on: 'w', w: 0.07, lines: [[-29.52, 0.16, -29.52, 2.7]], glow: { color: '#eaf4ff', flux: 12 } }, { kind: 'strip', on: 'e', w: 0.07, lines: [[-29.52, 0.16, -29.52, 2.7]], glow: { color: '#eaf4ff', flux: 12 } }),
  RX.paint('w', [-28.86, 1.43], [
    { t: 'line', closed: true, color: '#e6ecee', w: 0.045, r: 0.05, pts: [[-0.36, -1.18], [0.2, -1.2], [0.36, 1.18], [-0.2, 1.2]] },
    lettering('APPROVED', 0.31, '#e6ecee', { align: 'c', x: 0.155, y: 0, turn: 86, style: 'stencil', weight: 0.21 }),
  ], { wear: 0.2 }),
  RX.paint('floor', [-2.5, -29.1], [
    { t: 'circle', x: 0, y: 0, r: 0.82, hole: 0.75, color: BLUE }, { t: 'circle', x: 0, y: 0, r: 0.70, hole: 0.58, color: SAFETY }, ...wedges(0.58, 0.70, 30, 6),
    lettering('IN', 0.22, BLUE, { align: 'c', x: 0, y: 0.05, weight: 0.21 }), lettering('SCOPE', 0.22, BLUE, { align: 'c', x: 0, y: -0.27, weight: 0.21 }),
  ], { wear: 0.03 }),
);

const VISUAL: VisualDef = {
  zones: [
    { min: [A.x0, 0, A.z0], max: [A.x1, HA, A.z1], probe: [3.2, 1.8, -10.6] },
    { min: [B.x0, 0, B.z0], max: [B.x1, HB, B.z1], probe: [1.6, 1.8, -20.5] },
    { min: [VAULT.x0, 0, VAULT.z0], max: [VAULT.x1, HB, VAULT.z1] },
    { min: [X.x0, 0, X.z0], max: [X.x1, X.height, X.z1] },
  ],
  // down the eastern light well, over the north side of the barrier, onto the release plate
  sun: { azimuth: 50, elevation: 22, intensity: 22, color: '#ffdfae' },
  sky: 1.2,
  exposure: 1.15,
  volumetric: 1.05,
  grade: { contrast: 0.9, adapt: 0.35 },
  arch: arch(BAY_ARCH, RECORDS_ARCH, VAULT_ARCH, LIFT_ARCH),
  lights: [
    // ── the crown: twelve lamps in the ring, the operating lamps in the middle
    ...Array.from({ length: 12 }, (_, i) => {
      const [x, z] = polar(2.6, (i + 0.5) * 30);
      return { kind: 'spot' as const, pos: [x, 4.56, r4(z - 7)] as Vec3, dir: [r4(x * -0.046), -1, r4(z * -0.046)] as Vec3, color: '#e3efff', intensity: 20, angle: 58, penumbra: 0.7, profile: 'flood' as const, radius: 0.22, beam: 0 };
    }),
    { kind: 'spot', pos: [0, 5.0, -7], dir: [0, -1, 0], color: '#e8f2ff', intensity: 210, angle: 16, penumbra: 0.4, profile: 'spot', radius: 0.3, beam: 0.2 },
    // what goes up: the shadows of its arms on the ceiling, a little cold light on the walls
    { kind: 'point', pos: [0, 5.12, -7], color: '#d8e8ff', intensity: 30, radius: 0.25 },
    // amber pools under the bulkheads
    ...([[-6.7, -0.75, 1], [-6.7, -7.55, 1], [-6.7, -12.95, 1], [6.7, -1.25, -1], [6.7, -5.6, -1]] as const).map(([x, z, k]) => ({
      kind: 'spot' as const, pos: [x, 3.14, z] as Vec3, dir: [0.34 * k, -1, 0] as Vec3, color: '#ffc27a', intensity: 45, angle: 58, penumbra: 0.9, profile: 'spot' as const, beam: 0.15,
    })),
    ...([-5.35, 3.3] as const).map((x) => ({ kind: 'spot' as const, pos: [x, 3.14, -0.3] as Vec3, dir: [0, -1, -0.34] as Vec3, color: '#ffc27a', intensity: 45, angle: 58, penumbra: 0.9, profile: 'spot' as const, beam: 0.15 })),
    // the claw
    { kind: 'spot', pos: [2.9, 4.5, -8.6], dir: [1, -0.05, -0.62], color: '#eef4ff', intensity: 40, angle: 26, penumbra: 0.8, profile: 'flood', beam: 0 },
    // ── specimens, from the lids
    ...[-10.2, -9.4, -8.6].map((z, i) => ({ kind: 'point' as const, pos: [-6.6, 1.82, z] as Vec3, color: ['#a9ecff', '#a9ddff', '#c8ffda'][i], intensity: 4.6, radius: 0.12 })),
    { kind: 'rect', pos: [-6.2, 1.25, -9.4], dir: [1, -0.15, 0], right: [0, 0, 1], size: [2.1, 1.3], color: '#6fcfe8', intensity: 1.2 },
    // ── the observers and what falls out of their window
    { kind: 'rect', pos: [4.25, 5.82, -14.05], dir: [0, -1, 0], size: [4.0, 0.05], color: '#ffc582', intensity: 26 },
    { kind: 'spot', pos: [4.25, 5.3, -13.8], dir: [0, -0.55, 1], color: '#ffb566', intensity: 26, angle: 62, penumbra: 0.9, profile: 'flood', beam: 0 },
    // ── release bay, notices, desk
    ...spotLights(releaseTrack, { intensity: 11, angle: 24, color: '#fff3e0', profile: 'flood' }).map((l, i) => (i === 1 || i === 2 ? { ...l, intensity: 60, angle: 30, beam: 0 } : l)),
    ...spotLights(southTrack, { intensity: 58, angle: 24, color: '#fff0dc' }),
    ...spotLights(wayOutTrack, { intensity: 22, angle: 26, color: '#eef4ff', profile: 'scallop' }),
    { kind: 'spot', pos: [-3.6, 5.85, -12.3], dir: [0, -1, -0.01], color: '#ffdfae', intensity: 400, angle: 20, penumbra: 0.5, profile: 'spot', beam: 0.12 },
    { kind: 'spot', pos: [-2.6, 4.2, -0.9], dir: [-0.8, -2.8, -3.4], color: '#f4f4ff', intensity: 46, angle: 15, penumbra: 0.8, profile: 'flood', beam: 0 },
    // from the south, cold: the face of the crown, the portal, the posts
    { kind: 'spot', pos: [0.2, 5.6, -0.5], dir: [0, -0.1, -1], color: '#dfeaff', intensity: 26, angle: 44, penumbra: 0.9, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [5.9, 5.3, -3.2], dir: [0, -2.4, -3.3], color: '#e6efff', intensity: 34, angle: 24, penumbra: 0.8, profile: 'flood', beam: 0 },
    // the control station
    { kind: 'spot', pos: [5.98, 5.45, -3.3], dir: [0.03, -1, 0], color: '#ffdcae', intensity: 120, angle: 30, penumbra: 0.7, profile: 'spot', beam: 0.25 },
    { kind: 'rect', pos: [6.86, 2.24, -3.56], dir: [-1, -0.1, 0], right: [0, 0, 1], size: [2.5, 1.3], color: '#ffb25e', intensity: 0.5 },
    { kind: 'spot', pos: [5.35, 2.7, -10.2], dir: [0, 1, 0], color: '#bfe0ff', intensity: 3, angle: 50, penumbra: 0.8, profile: 'flood', beam: 0 },
    // ── records: the cone
    { kind: 'spot', pos: [1.6, 2.62, -16.05], dir: [0, -1, 0], color: '#ffc27c', intensity: 24, angle: 42, penumbra: 0.45, profile: 'spot', beam: 1.4 },
    { kind: 'spot', pos: [1.6, 2.9, -16.4], dir: [0, 0.5, 1], color: '#ffc27c', intensity: 14, angle: 64, penumbra: 0.9, profile: 'flood', beam: 0 },
    // cold light through the fluted glass and out of the vault
    { kind: 'rect', pos: [-0.62, 3.75, -24.97], dir: [1, -0.25, 0], right: [0, 0, 1], size: [5.8, 2.0], color: '#cfe4f7', intensity: 1.3 },
    { kind: 'rect', pos: [-4, 2.5, -21.9], dir: [0, -0.1, 1], size: [5.8, 4.6], color: '#9cc4ff', intensity: 0.45 },
    { kind: 'spot', pos: [-0.35, 2.55, -25], dir: [0.12, -1, 0], color: '#fff0d8', intensity: 6, angle: 40, penumbra: 0.7, profile: 'spot', beam: 0 },
    { kind: 'rect', pos: [4.98, 4.6, -21.5], dir: [2.0, -1.6, 0], right: [0, 0, 1], size: [10.4, 0.08], color: '#ffe2b4', intensity: 40 },
    ...spotLights(mapTrack, { intensity: 38, angle: 36, color: '#ffe6c0' }).map((l) => ({ ...l, beam: 0.3 })),
    ...spotLights(hatchTrack, { intensity: 26, angle: 24, color: '#ffeccc' }).map((l) => ({ ...l, beam: 0.3 })),
    { kind: 'spot', pos: [r4(-7 + 16.5 * CELL), 4.61, -19.3], dir: [0, -1, -0.07], color: '#ffe8c8', intensity: 46, angle: 16, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    { kind: 'spot', pos: [5.5, 4.61, -26.5], dir: [-0.02, -1, -0.09], color: '#ffe8c8', intensity: 46, angle: 20, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    { kind: 'spot', pos: [-4.7, 4.6, -16.4], dir: [-1, -1.05, 0], color: '#ffe6c0', intensity: 34, angle: 28, penumbra: 0.8, profile: 'spot', beam: 0 },
    { kind: 'spot', pos: [-4.4, 4.6, -18.9], dir: [0, -1, 0], color: '#ffe6c0', intensity: 34, angle: 32, penumbra: 0.9, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [-5.6, 4.6, -19.9], dir: [-0.55, -1, 0], color: '#ffe0b0', intensity: 40, angle: 26, penumbra: 0.7, profile: 'spot', beam: 0 },
    // the lift chamber
    { kind: 'spot', pos: [-2.5, 3.2, -29.1], dir: [0, -1, 0], color: '#e4efff', intensity: 11, angle: 44, penumbra: 0.8, profile: 'flood', beam: 0 },
    // the vault: one cold key on the plate
    { kind: 'spot', pos: [-5.2, 4.42, -25], dir: [0, -1, 0], color: '#f2f7ff', intensity: 270, angle: 29, penumbra: 0.35, profile: 'spot', beam: 0.35 },
  ],
};

// ───────────────────────────── level ─────────────────────────────

export const level: LevelDef = {
  id: 'sc-107',
  order: 7,
  ticket: 'SC-107',
  title: { en: 'Compliance', ko: '컴플라이언스' },
  objective: {
    en: 'Get the out-of-scope items past the scope barriers, then take the NEXT SPRINT elevator.',
    ko: '범위 밖 물건들을 스코프 장벽 너머로 보내고 NEXT SPRINT 엘리베이터를 타세요.',
  },
  spawn: { pos: [0, 0, -1.2], yaw: 0 },
  lighting: 'basement',
  parSeconds: 70,
  solids,
  props: [crate, cabinet, spare],
  elements: [
    ...cageFields,
    { type: 'field', id: 'vault-front', pos: [(VAULT.x0 + VAULT.x1) / 2, HB / 2, VAULT.z1], size: [VAULT.x1 - VAULT.x0, HB, 0.12] },
    plate('p1', 'released', -3.6, -12.4, 400, { size: [2.6, 2.6] }),
    doorFor(A, A.doors![0], { id: 'd1', requires: ['released'], latch: true }),
    plate('p2', 'filed', -5.2, -25, 500, { size: [3.0, 3.0] }),
    doorFor(B, B.doors![0], { id: 'd2', requires: ['filed'], latch: true }),
    exitAt(-2.5, -30.55, 's'),

    // ── signage: Quarantine Bay
    { type: 'sign', pos: [0, 3.38, -4.94], rotY: 0, size: [2.9, 0.52], text: { en: '[cyan]QUARANTINE', ko: '[cyan]격리 구역' }, style: 'neon', finish: 'open' },
    {
      type: 'sign', pos: [-3.4, 1.35, -4.262], rotY: 0, size: [1.44, 1.0], style: 'memo', finish: 'letter', mount: 'magnet',
      text: {
        en: 'QUARANTINE NOTICE\nItem SC-107 is out of scope.\nStaff may enter the barrier.\nItems may not leave it.\n— Compliance',
        ko: '격리 안내\nSC-107 항목은 범위 밖입니다.\n직원은 장벽을 통과해도 됩니다.\n물건은 나갈 수 없습니다.\n— 컴플라이언스팀',
      },
    },
    // Hung high above the release plate: you read it (and aim at it) over the cage's north barrier.
    // High enough (≥ 4.3 m) that a sightline from the middle of the cage clears the 2.4 m barrier.
    { ...wallSign(A, 'n', -3.6, 5.24, [2.8, 1.8], {
      en: 'BUDGET MEMO\nBarrier height: 2.4 m.\nFinance would not approve\nthe rest. Anything above\nis not our department.',
      ko: '예산 메모\n장벽 높이: 2.4m.\n나머지는 재무팀이\n승인해 주지 않았어요.\n그 위는 우리 소관 아님.',
    }), finish: 'letter', mount: 'tape' },
    { ...wallSign(A, 'n', 0.35, 5.35, [2.7, 1.14], {
      en: 'REMINDER\nOut of scope means out of reach.\nNot out of sight.',
      ko: '알림\n범위 밖이란 손이 안 닿는다는 뜻.\n안 보인다는 뜻은 아닙니다.',
    }), finish: 'letter', mount: 'tape' },
    wallSign(A, 'n', -3.6, 2.1, [1.6, 0.36], { en: 'RELEASED ITEMS', ko: '반출 승인 구역' }, 'label'),
    onCladding(wallSign(A, 's', -4.24, 2.12, [2.2, 1.1], {
      en: 'Please do not feed\nthe scope creep.',
      ko: '스코프 크립에게\n먹이를 주지 마세요.',
    }, 'poster')),
    { ...wallSign(A, 'e', -9.95, 2.12, [1.5, 0.3], { en: 'DE-SCOPING STATION', ko: '디스코핑 스테이션' }, 'label'), finish: 'enamel' },
    { ...wallSign(A, 'e', -12.75, 2.1, [1.75, 0.28], { en: 'PPE · HARD HATS · DENIAL', ko: '보호구 · 안전모 · 부정' }, 'label'), finish: 'enamel' },
    onCladding({ ...wallSign(A, 's', 2.08, 1.79, [1.24, 0.36], { en: 'IN CASE OF SCOPE CREEP:\nBREAK GLASS. SAY NO.', ko: '스코프 크립 발생 시:\n유리를 깨고 거절하세요.' }, 'label'), finish: 'enamel', tint: '#a3271c' }),
    // one header for the row of overalls
    { type: 'sign', pos: [-6.244, 2.112, -2.9], rotY: 90, size: [3.34, 0.15], text: { en: 'QUARANTINE WEAR  ·  ONE SIZE FITS NOBODY', ko: '격리복  ·  모두에게 안 맞는 프리사이즈' }, style: 'label', finish: 'plastic', tint: SAFETY },
    { type: 'hint', pos: [0, 1, -2.2], size: [5, 2, 2.6], text: { en: 'Blue barriers stop things, not people.', ko: '파란 장벽은 물건만 막아요. 사람은 통과합니다.' } },
    { type: 'light', pos: [0, 4.4, -7], color: '#d6eaff', intensity: 10, distance: 13 },
    { type: 'light', pos: [-3.4, 4.6, -11.6], color: '#fff0dc', intensity: 5, distance: 9 },
    ...BAY_DECOR,

    // ── signage: Records
    { type: 'sign', pos: [-4, 4.24, -21.78], rotY: 0, size: [4.2, 0.62], text: { en: '[cyan]RECORDS VAULT · AUTHORIZED ITEMS ONLY', ko: '[cyan]기록 보관실 · 승인된 물품만' }, style: 'neon' },
    { type: 'sign', pos: [-0.7725, 2.24, HATCH.at], rotY: 90, size: [1.3, 0.3], text: { en: 'RECORDS REQUESTS', ko: '기록 열람 신청' }, style: 'label', finish: 'enamel' },
    {
      type: 'sign', pos: [-0.7725, 1.92, HATCH.at + 1.45], rotY: 90, size: [1.24, 1.05], style: 'memo', finish: 'letter', tint: '#eadb9c',
      text: {
        en: 'Requests via the\nwindow only.\nDocuments only.\nMax size: A4.\n(No exceptions.)',
        ko: '신청은 창구로만.\n서류만 받습니다.\n최대 크기: A4.\n(예외 없음.)',
      },
    },
    { type: 'sign', pos: [5.35, 4.15, -27.97], rotY: 0, size: [2.3, 0.52], text: { en: '[amber]NOW SERVING  107', ko: '[amber]현재 처리 번호  107' }, style: 'neon' },
    wallSign(B, 'w', -16.4, 2.2, [2.0, 1.3], {
      en: '[coral]AUDIT SEASON\nSmile. Everything you move\nis being reviewed.',
      ko: '[coral]감사 기간\n웃으세요. 당신이 옮기는\n모든 것이 검토됩니다.',
    }, 'memo'),
    { type: 'sign', pos: [-6.55, 1.63, -20.625], rotY: 0, size: [0.34, 0.2], text: { en: 'TAKE A NUMBER', ko: '번호표' }, style: 'label', finish: 'enamel' },
    { type: 'sign', pos: [6.845, 1.95, -16.6], rotY: -90, size: [1.7, 1.2], text: {
      en: 'COMPLIANCE IS\nEVERYONE’S JOB\n(mostly yours)',
      ko: '컴플라이언스는\n모두의 일입니다\n(주로 당신 일)',
    }, style: 'poster' },
    // plaque on the front (hall side) of the compliance desk
    { type: 'sign', pos: [1.6, 0.55, -16.61], rotY: 180, size: [1.25, 0.16], text: { en: 'COMPLIANCE OFFICER — AT LUNCH', ko: '컴플라이언스 담당 — 점심 식사 중' }, style: 'label', finish: 'brass', tint: '#b8a06a' },
    { type: 'sign', pos: [-6.9725, 3.78, -25], rotY: 90, size: [2.4, 0.42], text: { en: 'APPROVED · FILED · FORGOTTEN', ko: '승인 · 보관 · 잊힘' }, style: 'label' },
    { type: 'sign', pos: [-1.0275, 1.95, -26.42], rotY: -90, size: [0.62, 0.42], text: { en: 'KEEP COLD.\nDO NOT THAW\nOLD DECISIONS.', ko: '냉장 보관.\n지난 결정을\n해동하지 마시오.' }, style: 'label', finish: 'enamel' },
    { type: 'light', pos: [2.2, 3.6, -20.5], color: '#ffe3b8', intensity: 6, distance: 12 },
    { type: 'light', pos: [-4.6, 4.1, -25], color: '#dbeaff', intensity: 7, distance: 8 },
    { type: 'light', pos: [-2.5, 3.0, -29.4], color: '#d6e8ff', intensity: 4, distance: 6 },
    ...RECORDS_DECOR,
    ...LIFT_DECOR,
  ],
  visual: VISUAL,
};

const P1_CENTRE: Vec3 = [-3.6, 0, -12.4];

export const solution: SolveStep[] = [
  { op: 'expect', signal: 'released', value: false },
  { op: 'shot', name: '01-arrival' },
  // Walk into the cage (people pass the barrier) and pick up the crate.
  { op: 'walkTo', to: [0, -5.9], tol: 0.08 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'shot', name: '02-crate-in-cage' },
  // Try to carry it out: the barrier fizzes it back onto its pallet.
  { op: 'walkTo', to: [0, -3.9] },
  { op: 'wait', steps: 20 },
  { op: 'lookAt', target: crate.pos },
  { op: 'shot', name: '03-fizzed-back' },
  // Back in; grabbing again proves the crate is home and not held.
  { op: 'walkTo', to: [0, -5.9], tol: 0.08 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  // Look up and out over the north barrier at the wall above the plate.
  { op: 'lookAt', target: [P1_CENTRE[0], 4.6, -14] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 3.2 },
  { op: 'shot', name: '04-over-the-barrier' },
  { op: 'drop' },
  { op: 'wait', steps: 90 },
  { op: 'expect', signal: 'released', value: true },
  { op: 'shot', name: '05-released' },
  // Through the bay door into Records.
  { op: 'walkTo', to: [3.6, -12.6] },
  { op: 'walkTo', to: [4.5, -13.6] },
  { op: 'walkTo', to: [4.5, -15.6] },
  { op: 'look', yaw: 35, pitch: -4 },
  { op: 'shot', name: '06-records-hall' },
  { op: 'expect', signal: 'filed', value: false },
  // Pick up the filing cabinet from a controlled distance.
  { op: 'walkTo', to: [3.0, -18.25], tol: 0.08 },
  { op: 'lookAt', target: cabinet.pos },
  { op: 'grab', expect: 'cabinet' },
  // Carry it to the Records Requests window and look through it into the vault.
  { op: 'walkTo', to: [0.32, -25.0], tol: 0.08 },
  { op: 'lookAt', target: [-7, 2.3, -25] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.2 },
  { op: 'shot', name: '07-through-the-hatch' },
  { op: 'drop' },
  { op: 'wait', steps: 90 },
  { op: 'expect', signal: 'filed', value: true },
  { op: 'shot', name: '08-filed' },
  // Walk through the vault barrier (empty-handed is fine) to the elevator.
  { op: 'walkTo', to: [0.4, -21.2] },
  { op: 'walkTo', to: [-2.5, -21.0] },
  { op: 'walkTo', to: [-2.5, -24.2] },
  { op: 'look', yaw: -10, pitch: 2 },
  { op: 'shot', name: '09-inside-vault' },
  { op: 'walkTo', to: [-2.5, -26.8] },
  { op: 'walkTo', to: [-2.5, -28.9] },
  { op: 'walkTo', to: [-2.5, -30.5] },
];
