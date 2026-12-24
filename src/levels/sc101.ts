/**
 * SC-101 — "Onboarding". First ticket of the campaign: learn to pick things up and put them down,
 * then learn the one rule of the building — a thing keeps the size it LOOKS, so letting go of it
 * far away makes it big (and heavy).
 *
 *   Reception    pick up the welcome kit, put it on the sign-in plate          → door 1 (latch)
 *   Open-plan    a 19 kg moving box vs. a 400 kg plate: look far away, let go   → door 2 (latch)
 *   CEO office   twist: the CEO's 0.6 kg mug vs. a 500 kg coaster. The office is too small to look
 *                far enough in one go (~×5) — walk out into the open-plan office and drop it through
 *                the doorway → door 3 (latch) → NEXT SPRINT. (Re-grabbing the ×5 mug from close up
 *                and enlarging it again also works inside the office; that's the same rule used
 *                twice, so it's an accepted alternative. So is shrinking the giant Q3 box and
 *                carrying it in.)
 *
 * Every progress door latches, so nothing can be undone into a softlock. Nothing can be lost: no pits,
 * no high shelves, every room is sealed and nothing scales below a findable size.
 *
 * Look (docs/ART_BIBLE.md): warm mid-century. One low sun from the west crosses reception onto the sign-in plate and
 * lays bars over the open-plan office; the far end of the office glows; the CEO's office is dark walnut with one golden
 * pool of light on the coaster; the lift lobby is green zellige and brass.
 *   colliders   furniture boxes, unchanged and hidden (`hide`); a decor model fitted to their bounds draws them (`fit`)
 *   the rest    decor without colliders (`blocksPlayer` where one could walk into it), `visual.arch`, `visual.lights`,
 *               all kept clear of the plates, the aisle to the CEO's window and the crate's drop line onto the loading bay
 */
import type { ArchDef, ArchShape, DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Txt, Vec2, Vec3, VisualDef } from '../types';
import { arch, type ArchRoom, archRoom, lettering, pane, run, spotLights, wallTrack } from './arch';
import {
  againstWall, box, decor, doorFor, exitAt, onFloor, plate, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── rooms ─────────────────────────────
// Every surface gets a finish below, so the rooms are all plain 'wall': a material that never shows would still be loaded.

/** Reception: small, bright, tiled. Shares its north wall with the open-plan office. */
const A: RoomSpec = {
  x0: -3, z0: 0.2, x1: 7, z1: 7.6, height: 3.4, omit: ['n'], floor: 'wall', ceiling: 'wall', lights: false,
};
/** Open-plan office ("the bullpen"): long north–south room, the sightline that matters. */
const B: RoomSpec = {
  x0: -7, z0: -22, x1: 7, z1: 0, height: 4.2, floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 's', at: -1, width: 1.4, height: 2.4 }, { side: 'n', at: 0, width: 1.4, height: 2.4 }],
};
/** CEO office: plush, wood-panelled, and (deliberately) not deep enough. */
const C: RoomSpec = {
  x0: -5, z0: -31, x1: 5, z1: -22.2, height: 3.6, omit: ['s'], floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 'w', at: -24.4, width: 1.4, height: 2.4 }],
};
/** Elevator lobby. */
const D: RoomSpec = { x0: -11, z0: -30.4, x1: -5.2, z1: -23.2, height: 3.6, omit: ['e'], floor: 'wall', ceiling: 'wall', lights: false };

// ───────────────────────────── set dressing helpers ─────────────────────────────

const NC = { collide: false } as const;

/** Hide boxes: they keep colliding exactly as before (gameplay unchanged); a decor model draws them. */
const hide = (boxes: SolidDef[]): SolidDef[] => boxes.map((s) => ({ ...s, visible: false }));

/** World AABB of boxes (Y rotation aware). */
function bounds(boxes: SolidDef[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of boxes) {
    const a = ((s.rot?.[1] ?? 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a));
    const h: Vec3 = [(s.size[0] * c + s.size[2] * n) / 2, s.size[1] / 2, (s.size[0] * n + s.size[2] * c) / 2];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], s.pos[i] - h[i]);
      max[i] = Math.max(max[i], s.pos[i] + h[i]);
    }
  }
  return { min, max };
}

type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> & { grow?: Vec3 };

/**
 * A decor model fitted to the bounds of a cluster of boxes (standing on its floor). `rotY` turns the
 * model (0 = front +Z); a quarter turn swaps the x/z extents (DecorDef.size is measured before rotY).
 * `grow` enlarges the box (world axes; height grows upwards).
 */
function fit(boxes: SolidDef[], kind: DecorKind, opts: FitOpts = {}): DecorDef {
  const { grow = [0, 0, 0], ...rest } = opts;
  const { min, max } = bounds(boxes);
  let sx = max[0] - min[0] + grow[0], sz = max[2] - min[2] + grow[2];
  const sy = max[1] - min[1] + grow[1];
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, sy, sz], onFloor: true });
}

/** Yaw that turns a decor's front (+Z) toward `face`. */
const FACE = { n: 180, s: 0, e: 90, w: -90 } as const;

/** Office desk (width along x), optional monitor on its `mon` edge. */
function desk(x: number, z: number, mon: 'n' | 's' | null = 'n', w = 1.6, d = 0.8): SolidDef[] {
  const out = [
    box([x, 0.74, z], [w, 0.04, d], 'wood'),
    box([x - w / 2 + 0.04, 0.36, z], [0.04, 0.72, d - 0.08], 'metal'),
    box([x + w / 2 - 0.04, 0.36, z], [0.04, 0.72, d - 0.08], 'metal'),
  ];
  if (mon) {
    const mz = z + (mon === 'n' ? -1 : 1) * (d / 2 - 0.16);
    out.push(box([x, 0.98, mz], [0.58, 0.44, 0.03], 'trim'));
  }
  return out;
}

/** Office chair facing `face`. */
function chair(x: number, z: number, face: 'n' | 's' | 'e' | 'w'): SolidDef[] {
  const ns = face === 'n' || face === 's';
  const off = face === 'n' || face === 'w' ? 0.22 : -0.22;
  return [
    box([x, 0.46, z], [0.48, 0.07, 0.48], 'trim'),
    ns ? box([x, 0.8, z + off], [0.46, 0.52, 0.06], 'trim') : box([x + off, 0.8, z], [0.06, 0.52, 0.46], 'trim'),
    box([x, 0.22, z], [0.08, 0.44, 0.08], 'metal', NC),
  ];
}

/** Cubicle partition between two points on a line (axis-aligned), 1.3 m high. */
function partition(a: [number, number], b: [number, number], h = 1.3): SolidDef[] {
  const alongX = Math.abs(a[1] - b[1]) < 1e-6;
  const len = alongX ? Math.abs(b[0] - a[0]) : Math.abs(b[1] - a[1]);
  const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
  return [
    box([cx, h / 2, cz], alongX ? [len, h, 0.06] : [0.06, h, len], 'wallAccent'),
    box([cx, h + 0.015, cz], alongX ? [len, 0.03, 0.09] : [0.09, 0.03, len], 'trim', NC),
  ];
}

/** Potted plant. */
function plant(x: number, z: number, s = 1): SolidDef[] {
  return [
    box([x, 0.22 * s, z], [0.46 * s, 0.44 * s, 0.46 * s], 'concrete'),
    box([x, 0.78 * s, z], [0.62 * s, 0.7 * s, 0.62 * s], 'grass', { rot: [0, 45, 0] }),
    box([x, 1.12 * s, z], [0.42 * s, 0.46 * s, 0.42 * s], 'grass', { rot: [0, 20, 0] }),
  ];
}

/** Sofa with its back to `back`. */
function sofa(x: number, z: number, w: number, back: 'n' | 's' | 'e' | 'w'): SolidDef[] {
  const ns = back === 'n' || back === 's';
  const sgn = back === 'n' || back === 'w' ? -1 : 1;
  const D = 0.85;
  const seat: Vec3 = ns ? [w, 0.42, D] : [D, 0.42, w];
  const backS: Vec3 = ns ? [w, 0.5, 0.2] : [0.2, 0.5, w];
  const backP: Vec3 = ns ? [x, 0.66, z + sgn * (D / 2 - 0.1)] : [x + sgn * (D / 2 - 0.1), 0.66, z];
  const armS: Vec3 = ns ? [0.18, 0.62, D] : [D, 0.62, 0.18];
  const a1: Vec3 = ns ? [x - w / 2 + 0.09, 0.31, z] : [x, 0.31, z - w / 2 + 0.09];
  const a2: Vec3 = ns ? [x + w / 2 - 0.09, 0.31, z] : [x, 0.31, z + w / 2 - 0.09];
  return [box([x, 0.21, z], seat, 'carpetDark'), box(backP, backS, 'carpetDark'), box(a1, armS, 'trim'), box(a2, armS, 'trim')];
}

/**
 * A 12 cm static slab over a pressure plate. Originally an engine workaround (the player used to stall on a plate's
 * kinematic pad; fixed since). Invisible: the plate element sees it and draws itself as a taller weighbridge whose tread
 * lies on top of the slab (`plateCover` in src/game/elements/plate.ts). Props resting on it still count.
 */
function plateCover(x: number, z: number, sx: number, sz: number): SolidDef {
  return box([x, 0.06, z], [sx + 0.06, 0.12, sz + 0.06], 'glass', { visible: false });
}

/** Bookshelf against a west wall (x = back face), 2 m wide along z, facing east. */
function bookshelf(xBack: number, z: number): SolidDef[] {
  const d = 0.42, w = 2.0, h = 2.1;
  const cx = xBack + d / 2;
  const out: SolidDef[] = [
    box([xBack + 0.02, h / 2, z], [0.04, h, w], 'wood'),
    box([cx, h / 2, z - w / 2 + 0.025], [d, h, 0.05], 'wood'),
    box([cx, h / 2, z + w / 2 - 0.025], [d, h, 0.05], 'wood'),
    box([cx, h + 0.02, z], [d, 0.04, w], 'wood'),
  ];
  const mats = ['wallAccent', 'cardboard', 'trim', 'cork'] as const;
  for (let i = 0; i < 3; i++) {
    const y = 0.3 + i * 0.6;
    out.push(box([cx, y, z], [d, 0.04, w - 0.1], 'wood'));
    // Two runs of books per shelf (decorative, no collision).
    const len1 = 0.5 + i * 0.12, len2 = 0.7 - i * 0.1;
    out.push(box([cx + 0.02, y + 0.17, z - w / 2 + 0.12 + len1 / 2], [d - 0.12, 0.3, len1], mats[i], NC));
    out.push(box([cx + 0.02, y + 0.15, z + w / 2 - 0.2 - len2 / 2], [d - 0.12, 0.26, len2], mats[(i + 2) % 4], NC));
  }
  return out;
}

// ───────────────────────────── furniture looks (decor over the hidden boxes) ─────────────────────────────

/** desk(): worktop + legs → a desk model, the monitor box → a monitor standing where it was. */
function deskLook(x: number, z: number, opts: { variant?: number; label?: Txt } = {}): DecorDef[] {
  const b = desk(x, z, 'n');
  const top = b[0].pos[1] + b[0].size[1] / 2;
  const m = b[3];
  return [
    fit(b.slice(0, 3), 'desk', { variant: opts.variant }),
    decor('monitor', [m.pos[0], top, m.pos[2]], { size: [0.6, 0.45, 0.2], variant: opts.variant, label: opts.label }),
  ];
}

/** chair(): an office chair on the same spot, its seat turned toward `face` (+ a small twist). */
function chairLook(x: number, z: number, face: 'n' | 's' | 'e' | 'w', variant = 0, twist = 0, size: Vec3 = [0.62, 1.06, 0.62]): DecorDef {
  return onFloor('officeChair', x, z, 0, { size, rotY: FACE[face] + twist, variant });
}

/** sofa(): a sofa model facing away from its back. */
function sofaLook(x: number, z: number, w: number, back: 'n' | 's' | 'e' | 'w', opts: { variant?: number; color?: string } = {}): DecorDef {
  const front = ({ n: 's', s: 'n', e: 'w', w: 'e' } as const)[back];
  return fit(sofa(x, z, w, back), 'sofa', { rotY: FACE[front], ...opts });
}

/** y of a box's top face. */
const topOf = (s: SolidDef): number => s.pos[1] + s.size[1] / 2;

// ───────────────────────────── key props & points ─────────────────────────────

const kit = prop('kit', 'mvp', 4.95, 3.3, { y: 1.05, rotY: -90, label: { en: 'WELCOME KIT', ko: '웰컴 키트' } });
const crate = prop('crate', 'crate', -2.6, -5.4, { rotY: 12, label: { en: 'Q3 SCOPE', ko: '3분기 범위' } });
const mug = prop('mug', 'mug', 3.45, -27.35, { y: 0.77, rotY: -60 });

const P1: [number, number] = [1.3, 1.7];     // sign-in plate (reception)
const P2: [number, number] = [5.5, -10.6];   // 400 kg plate (open-plan) — against the east wall: a backstop
const P3: [number, number] = [0, -29.75];    // 500 kg "coaster" (CEO office) — against the north wall: a backstop

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

/** Reception counter (N–S) with a light-wood top: the welcome kit sits on it. */
const RECEPTION_COUNTER: SolidDef[] = [
  box([4.95, 0.5, 3.3], [0.7, 1.0, 3.2], 'wallAccent'),
  box([4.95, 1.025, 3.3], [0.86, 0.05, 3.36], 'wood'),
];
/** Receptionist's desk behind it: worktop + four legs, and a monitor. */
const RECEPTION_DESK: SolidDef[] = [
  box([6.3, 0.74, 3.3], [1.2, 0.04, 2.0], 'wood'),
  box([5.76, 0.36, 2.36], [0.05, 0.72, 0.05], 'metal'),
  box([6.84, 0.36, 2.36], [0.05, 0.72, 0.05], 'metal'),
  box([5.76, 0.36, 4.24], [0.05, 0.72, 0.05], 'metal'),
  box([6.84, 0.36, 4.24], [0.05, 0.72, 0.05], 'metal'),
];
const RECEPTION_MONITOR = box([6.3, 0.98, 3.75], [0.58, 0.44, 0.03], 'trim');
const SOFA_R = sofa(-1.6, 5.6, 2.2, 'w');
const COFFEE_R = box([-0.4, 0.2, 5.6], [0.8, 0.4, 1.4], 'wood');
const KITCHEN_COUNTER: SolidDef[] = [
  box([6.6, 0.45, -3.2], [0.8, 0.9, 3.0], 'wallAccent'),
  box([6.6, 0.92, -3.2], [0.84, 0.04, 3.04], 'wood'),
];
const COOLER: SolidDef[] = [
  box([6.55, 0.5, -5.3], [0.36, 1.0, 0.36], 'metal'),
  box([6.55, 1.22, -5.3], [0.28, 0.44, 0.28], 'glass', NC),
];
const COLUMNS: SolidDef[] = [
  box([-2.6, 2.1, -8.0], [0.5, 4.2, 0.5], 'wall'),
  box([-2.6, 2.1, -16.4], [0.5, 4.2, 0.5], 'wall'),
  box([2.6, 2.1, -16.4], [0.5, 4.2, 0.5], 'wall'),
  box([2.6, 2.1, -6.6], [0.5, 4.2, 0.5], 'wall'),
];
/** Freestanding whiteboard by the moving box (the forced-perspective memo hangs on it). */
const WHITEBOARD_STAND: SolidDef[] = [
  box([-5.1, 1.42, -3.12], [1.8, 1.15, 0.05], 'whiteboard'),
  box([-5.1, 0.83, -3.08], [1.8, 0.04, 0.1], 'metal', NC),
  box([-5.95, 0.7, -3.12], [0.05, 1.4, 0.05], 'metal'),
  box([-4.25, 0.7, -3.12], [0.05, 1.4, 0.05], 'metal'),
  box([-5.95, 0.02, -3.12], [0.06, 0.04, 0.6], 'metal', NC),
  box([-4.25, 0.02, -3.12], [0.06, 0.04, 0.6], 'metal', NC),
];
/** CEO's executive desk: worktop, two end panels, modesty panel; plus a monitor. */
const CEO_DESK: SolidDef[] = [
  box([3.3, 0.74, -26.6], [1.1, 0.06, 3.0], 'wood'),
  box([3.3, 0.37, -27.98], [1.0, 0.74, 0.18], 'wood'),
  box([3.3, 0.37, -25.22], [1.0, 0.74, 0.18], 'wood'),
  box([2.79, 0.45, -26.6], [0.04, 0.55, 2.6], 'wood'),
];
const CEO_MONITOR = box([3.7, 0.98, -27.3], [0.03, 0.44, 0.62], 'trim');
const SOFA_C = sofa(2.4, -22.65, 2.4, 's');
const COFFEE_C = box([2.4, 0.2, -23.75], [1.3, 0.4, 0.65], 'wood');
const SHELF_C = bookshelf(-5.0, -28.9);

// ───────────────────────────── palette ─────────────────────────────

const WALNUT = 'walnut' as const, OAK = 'oak#d2a878' as const, BLACK = 'paint#17181a' as const, BRASS = 'brass#d9a85c' as const, BRONZE = 'brass#a57f52' as const;
const SAND = '#dfcaa8', CREAM = '#eadfc9', PETROL = '#1d4f52', CORAL = '#e0694f', OCHRE = '#dca03a', TEAL = '#1f7a74', BOTTLE = '#21392f';

// ───────────────────────────── decor ─────────────────────────────

/**
 * A fern in the corner behind a big plant. The big one collides like a box as high as a chest; whoever jumps onto it and slips off
 * behind it would hang between its edge and the walls for good. The fern stops the player at any height, so nobody gets in there.
 */
const cornerFern = (x: number, z: number, turn = 0): DecorDef => onFloor('plant', x, z, 0, { size: [0.4, 0.5, 0.4], rotY: turn, variant: 4, blocksPlayer: true });

const RECEPTION_DECOR: DecorDef[] = [
  // Walnut tambour desk with a travertine leaf that carries the house mark. Only its front half is high: it stands
  // 17 cm behind the front of its collider so that the kit rests on the ledge and not in the air behind it.
  decor('reception', [5.12, 0, 3.3], { size: [3.36, 1.05, 0.86], rotY: -90, variant: 0 }),
  onFloor('plant', 4.93, 1.97, 1.05, { size: [0.26, 0.4, 0.26], variant: 1 }),
  onFloor('paperStack', 4.9, 4.5, 1.05, { rotY: -80, variant: 1 }),
  // Receptionist's desk and the usual drift of paper.
  fit(RECEPTION_DESK, 'desk', { variant: 1 }),
  decor('monitor', [RECEPTION_MONITOR.pos[0], topOf(RECEPTION_DESK[0]), RECEPTION_MONITOR.pos[2]], { size: [0.6, 0.45, 0.2], variant: 3 }),
  onFloor('deskLamp', 6.72, 2.62, topOf(RECEPTION_DESK[0]), { rotY: 200, variant: 4 }),
  onFloor('deskClutter', 5.98, 2.75, topOf(RECEPTION_DESK[0]), { rotY: 8, variant: 5 }),
  onFloor('paperStack', 6.62, 3.35, topOf(RECEPTION_DESK[0]), { rotY: 12 }),
  chairLook(6.3, 4.75, 'n', 3, 8),
  againstWall(A, 'e', 'cardCatalog', 1.0, { size: [1.1, 1.2, 0.45], variant: 1, blocksPlayer: true }),
  onFloor('typewriter', 6.74, 0.82, 1.2, { rotY: -98, variant: 1, color: CORAL }),
  onFloor('coatRack', 6.62, 1.92, 0, { rotY: -70, variant: 0, blocksPlayer: true }),
  onFloor('trashBin', 5.7, 5.05, 0, { variant: 3 }),
  // Waiting area in front of the window: coral sofa, oak table, cut-out rug, tapestry behind the lamp.
  sofaLook(-1.6, 5.6, 2.2, 'w', { variant: 0, color: '#c4553a' }),
  fit([COFFEE_R], 'coffeeTable', { rotY: 90, variant: 0 }),
  decor('rug', [-0.75, 0, 5.6], { size: [3.4, 0.012, 2.9], rotY: 90, variant: 0, color: '#d9c7a3' }),
  onFloor('floorLamp', -1.45, 7.2, 0, { variant: 0 }),
  onFloor('pouf', 0.75, 6.5, 0, { variant: 0, color: '#b9793a', blocksPlayer: true }),
  onFloor('sideTable', -2.35, 4.15, 0, { variant: 0 }),
  onFloor('deskClutter', -2.35, 4.15, 0.5, { size: [0.3, 0.14, 0.24], rotY: 60, variant: 1 }),
  onFloor('tallPlant', -2.4, 1.0, 0, { size: [1.15, 2.5, 1.15], variant: 0, color: '#e9e0d0' }),
  onFloor('plant', -2.4, 7.0, 0, { size: [0.95, 1.45, 0.95], variant: 3 }),
  onFloor('tallPlant', 6.35, 6.9, 0, { size: [0.95, 2.1, 0.95], variant: 3 }),
  cornerFern(-2.79, 0.41),
  cornerFern(6.79, 7.39, 90),
  againstWall(A, 's', 'magazineRack', 2.2, { variant: 2 }),
  // Walls.
  wallDecor(A, 'n', 'wallClock', 2.65, 2.6, { size: [0.42, 0.42, 0.06], variant: 1 }),
  wallDecor(A, 'n', 'fireExtinguisher', 0.12, 0.75, { variant: 3 }),
];

/** Work places of the open plan: four people, four characters. */
const OPEN_PLAN_DECOR: DecorDef[] = [
  // West cubicles: petrol fabric with a glass top strip.
  fit(partition([-4.0, -20.5], [-4.0, -7.5]), 'cubicleWall', { variant: 1, color: '#2c6d70' }),
  fit(partition([-7, -16.8], [-4.0, -16.8]), 'cubicleWall', { variant: 0, color: '#c9785a' }),
  fit(partition([-7, -12.2], [-4.0, -12.2]), 'cubicleWall', { variant: 0, color: '#2c6d70' }),
  // the one with deadlines
  ...deskLook(-5.5, -20.6, { variant: 0 }),
  onFloor('deskLamp', -4.92, -20.82, 0.76, { rotY: -20, variant: 0, color: CORAL }),
  onFloor('deskClutter', -6.0, -20.5, 0.76, { rotY: 6, variant: 0 }),
  onFloor('paperStack', -6.62, -20.75, 0, { size: [0.4, 0.46, 0.34], rotY: 9 }),
  chairLook(-5.5, -19.6, 'n', 0, -12),
  againstWall(B, 'w', 'filingCabinet', -18.6, { size: [0.92, 1.05, 0.55], variant: 1, color: '#c9a24a', blocksPlayer: true }),
  onFloor('plant', -6.66, -18.42, 1.05, { size: [0.42, 0.6, 0.42], variant: 0 }),
  // the one who read about plants
  ...deskLook(-5.5, -16.0, { variant: 2 }),
  onFloor('laptop', -5.0, -15.95, 0.76, { rotY: -14, variant: 1 }),
  onFloor('paperStack', -6.05, -15.9, 0.76, { rotY: 20 }),
  onFloor('plant', -4.86, -16.25, 0.76, { size: [0.22, 0.3, 0.22], variant: 6 }),
  chairLook(-5.5, -15.0, 'n', 2, 10),
  againstWall(B, 'w', 'bookshelf', -13.35, { size: [1.5, 1.2, 0.34], variant: 2, blocksPlayer: true }),
  onFloor('plant', -6.8, -12.92, 1.2, { size: [0.36, 0.5, 0.36], variant: 4 }),
  onFloor('plant', -6.8, -13.8, 1.2, { size: [0.3, 0.42, 0.3], variant: 7 }),
  onFloor('tallPlant', -6.4, -16.2, 0, { size: [0.8, 1.7, 0.8], variant: 1 }),
  // the one with two screens
  ...deskLook(-5.5, -11.4, { variant: 0 }),
  decor('monitor', [-4.9, 0.76, -11.6], { size: [0.6, 0.45, 0.2], rotY: -12, variant: 1 }),
  onFloor('deskClutter', -6.0, -11.3, 0.76, { rotY: -4, variant: 4 }),
  onFloor('deskLamp', -6.14, -11.66, 0.76, { rotY: 28, variant: 4, color: OCHRE }),
  againstWall(B, 'w', 'bookshelf', -9.65, { size: [1.35, 0.92, 0.34], variant: 2, blocksPlayer: true }),
  onFloor('plant', -6.8, -9.2, 0.92, { size: [0.34, 0.46, 0.34], variant: 5 }),
  onFloor('paperStack', -6.8, -9.95, 0.92, { rotY: 84, variant: 4 }),
  wallDecor(B, 'w', 'pictureFrame', -10.72, 0.86, { size: [0.36, 0.48, 0.03], variant: 6 }),
  onFloor('trashBin', -6.62, -11.1, 0, { variant: 1 }),
  chairLook(-5.5, -10.4, 'n', 1, 6),
  onFloor('tallPlant', -6.35, -8.3, 0, { size: [1.0, 2.1, 1.0], variant: 1 }),
  // The aisle side of the long partition: green, a bench under three small pictures (below the glass), green again.
  onFloor('planter', -3.75, -9.9, 0, { size: [2.3, 0.72, 0.38], rotY: 90, variant: 0, blocksPlayer: true }),
  onFloor('planter', -3.75, -18.1, 0, { size: [2.3, 0.72, 0.38], rotY: 90, variant: 2, blocksPlayer: true }),
  onFloor('bench', -3.73, -14.05, 0, { size: [1.9, 0.43, 0.42], rotY: 90, variant: 0, blocksPlayer: true }),
  ...[-14.72, -14.05, -13.38].map((z, i) => decor('pictureFrame', [-3.945, 0.73, z], { size: [0.36, 0.36, 0.03], rotY: 90, variant: [1, 8, 2][i] })),
  // East desk pod behind its partition: printer and shelving against the north wall.
  fit(partition([3.4, -19.75], [6.9, -19.75]), 'cubicleWall', { variant: 1, color: '#c9785a' }),
  ...deskLook(4.25, -19.2, { variant: 2 }),
  onFloor('laptop', 4.82, -19.12, 0.76, { rotY: -10, variant: 0 }),
  onFloor('deskLamp', 3.68, -19.45, 0.76, { rotY: 25, variant: 4 }),
  chairLook(4.25, -18.3, 'n', 3, -6),
  ...deskLook(5.95, -19.2, { variant: 0 }),
  onFloor('deskClutter', 6.42, -19.15, 0.76, { rotY: -8, variant: 2 }),
  onFloor('paperStack', 5.42, -19.05, 0.76, { rotY: -15, variant: 1 }),
  chairLook(5.95, -18.3, 'n', 0, 14),
  onFloor('trashBin', 3.25, -18.9, 0, { variant: 4 }),
  againstWall(B, 'n', 'printer', 4.3, { variant: 0, blocksPlayer: true }),
  againstWall(B, 'n', 'bookshelf', 5.95, { size: [1.6, 2.1, 0.34], variant: 6, blocksPlayer: true }),
  // The far end: two big plants frame the way to the CEO.
  onFloor('tallPlant', -2.6, -21.3, 0, { size: [1.15, 2.7, 1.15], variant: 0, color: '#2b2d30' }),
  onFloor('tallPlant', 2.6, -21.3, 0, { size: [1.15, 2.7, 1.15], variant: 0, color: '#2b2d30' }),
  // Informal meetings, formally scheduled: under the big number.
  decor('rug', [5.25, 0, -15.0], { size: [3.1, 0.012, 3.1], variant: 3, color: '#d5bf95' }),
  onFloor('coffeeTable', 5.25, -14.95, 0, { size: [0.95, 0.4, 0.95], variant: 3, color: CREAM, blocksPlayer: true }),
  onFloor('paperStack', 5.3, -14.9, 0.4, { size: [0.3, 0.05, 0.22], rotY: 30, variant: 5 }),
  onFloor('pouf', 4.35, -14.2, 0, { size: [0.62, 0.44, 0.62], variant: 2, color: '#c65a41', blocksPlayer: true }),
  onFloor('pouf', 6.2, -13.75, 0, { size: [0.62, 0.44, 0.62], variant: 2, color: '#d6a449', blocksPlayer: true }),
  onFloor('pouf', 4.6, -15.9, 0, { variant: 3, color: TEAL, blocksPlayer: true }),
  onFloor('tallPlant', 6.4, -15.4, 0, { size: [1.05, 2.2, 1.05], variant: 3 }),
  // Kitchenette (south-east): petrol cabinets, zellige, terrazzo underfoot.
  fit(KITCHEN_COUNTER, 'counter', { rotY: -90, variant: 1, color: '#27585a' }),
  onFloor('coffeeMachine', 6.74, -2.15, topOf(KITCHEN_COUNTER[1]), { rotY: -90, variant: 0 }),
  onFloor('plant', 6.8, -4.45, topOf(KITCHEN_COUNTER[1]), { size: [0.24, 0.34, 0.24], variant: 4 }),
  fit(COOLER, 'waterCooler', { rotY: -90, variant: 0, color: CORAL }),
  onFloor('plant', 6.4, -0.7, 0, { size: [0.85, 1.35, 0.85], variant: 3 }),
  onFloor('plant', 6.85, -0.15, 0, { size: [0.28, 0.36, 0.28], variant: 4, blocksPlayer: true }),
  againstWall(B, 's', 'vendingMachine', 4.35, { variant: 1, blocksPlayer: true }),
  onFloor('trashBin', 5.2, -0.3, 0, { variant: 4 }),
  // Green over the partitions, hung from the beam.
  ...[-10.4, -13.4, -19.0].map((z, i) => decor('hangingPlant', [-2.6, 3.26, z], { size: [0.62, 1.2, 0.62], variant: [0, 1, 0][i], rotY: 40 * i })),
  // Two booths for calls that could have been a memo.
  onFloor('phoneBooth', 1.25, -0.6, 0, { rotY: 180, variant: 0, color: '#d9694c', blocksPlayer: true }),
  onFloor('phoneBooth', 2.45, -0.6, 0, { rotY: 180, variant: 0, color: '#2c6d70', blocksPlayer: true }),
  // Structure & walls.
  fit(WHITEBOARD_STAND, 'whiteboardStand', { variant: 0 }),
  wallDecor(B, 'e', 'pictureFrame', -1.0, 2.25, { size: [0.95, 1.25, 0.04], variant: 1 }),
  wallDecor(B, 's', 'exitSign', -1, 2.95, { variant: 1 }),
  wallDecor(B, 's', 'fireExtinguisher', -2.35, 0.75, { variant: 3 }),
  wallDecor(B, 'n', 'wallClock', 4.3, 2.35, { size: [0.42, 0.42, 0.06], variant: 1 }),
  // The "loading bay" gets a pallet (well clear of the plate and its hazard border).
  onFloor('pallet', 6.3, -7.75, 0, { size: [1.0, 0.144, 1.2], variant: 1 }),
];

const CEO_DECOR: DecorDef[] = [
  // Walnut executive desk (sitter on the east side), banker's lamp, papers — the mug stays alone.
  fit(CEO_DESK, 'desk', { rotY: 90, variant: 1 }),
  decor('monitor', [CEO_MONITOR.pos[0], topOf(CEO_DESK[0]), CEO_MONITOR.pos[2]], { size: [0.62, 0.44, 0.2], rotY: 90, variant: 0 }),
  onFloor('deskLamp', 3.3, -25.5, topOf(CEO_DESK[0]), { rotY: 120, variant: 1, color: '#1f6a4c' }),
  onFloor('paperStack', 3.18, -26.15, topOf(CEO_DESK[0]), { rotY: 75, variant: 2 }),
  onFloor('globe', 4.45, -28.75, 0, { variant: 0, blocksPlayer: true }),
  chairLook(4.4, -26.6, 'w', 2, 0, [0.7, 1.16, 0.7]),
  // The portrait hangs in front of a stile of the panelling, which stands 18 mm off the wall: 25 mm of air behind the frame.
  decor('pictureFrame', [C.x1 - 0.05, 1.95, -26.6], { size: [0.95, 1.2, 0.05], rotY: -90, variant: 3, label: { en: 'CEO OF THE MONTH', ko: '이달의 CEO' } }),
  decor('wallSconce', [C.x1 - 0.1235, 2.72, -26.6], { size: [0.6, 0.12, 0.245], rotY: -90, variant: 5 }),
  // Lounge corner, rug, trophies for nothing in particular, a reading nook by the lobby door.
  decor('rug', [0.35, 0, -25.4], { size: [4.6, 0.012, 3.0], variant: 2, color: '#93897a' }),
  sofaLook(2.4, -22.65, 2.4, 's', { variant: 0, color: '#8f4a2f' }),
  fit([COFFEE_C], 'coffeeTable', { variant: 0 }),
  onFloor('deskClutter', 2.2, -23.75, 0.4, { size: [0.4, 0.14, 0.26], rotY: 14, variant: 1 }),
  fit(SHELF_C, 'trophyCase', { rotY: 90, variant: 0, color: '#6e2f25' }),
  onFloor('tallPlant', -4.4, -30.35, 0, { size: [1.05, 2.3, 1.05], variant: 0, color: '#2b2d30' }),
  onFloor('tallPlant', 4.4, -30.35, 0, { size: [1.05, 2.3, 1.05], variant: 2, color: '#2b2d30' }),
  onFloor('plant', 4.4, -22.75, 0, { size: [0.85, 1.4, 0.85], variant: 2 }),
  onFloor('armchair', -4.2, -22.72, 0, { rotY: 200, variant: 0, color: '#c98f35', blocksPlayer: true }),
  onFloor('floorLamp', -3.35, -22.52, 0, { variant: 0 }),
  onFloor('sculpture', -4.38, -25.85, 0, { size: [0.7, 1.75, 0.7], rotY: 60, variant: 0, blocksPlayer: true }),
  // Heavy curtains on both sides of the view.
  decor('curtain', [-3.62, 0, -30.86], { size: [1.05, 3.24, 0.22], variant: 0, color: '#c98a45' }),
  decor('curtain', [3.62, 0, -30.86], { size: [1.05, 3.24, 0.22], variant: 0, color: '#c98a45' }),
];

const LOBBY_DECOR: DecorDef[] = [
  onFloor('tallPlant', -6.0, -29.8, 0, { size: [1.0, 2.3, 1.0], variant: 3 }),
  onFloor('plant', -6.0, -23.8, 0, { size: [0.85, 1.4, 0.85], variant: 3 }),
  cornerFern(-5.41, -23.41, 90),
  cornerFern(-5.41, -30.19),
  againstWall(D, 'n', 'bench', -8.0, { size: [1.4, 0.45, 0.48], variant: 1, color: '#b9502f', blocksPlayer: true }),
  onFloor('trashBin', -9.15, -30.1, 0, { variant: 3 }),
  wallDecor(D, 'n', 'fireExtinguisher', -10.4, 0.75, { variant: 3 }),
  wallDecor(D, 's', 'pictureFrame', -6.6, 1.95, { size: [0.7, 0.95, 0.04], variant: 0 }),
  onFloor('infoTotem', -5.38, -26.0, 0, { size: [0.6, 1.9, 0.28], rotY: -90, variant: 1, color: BOTTLE, blocksPlayer: true }),
  wallDecor(D, 'n', 'wallSconce', -8.75, 2.0, { variant: 0 }),
  wallDecor(D, 'n', 'wallSconce', -6.75, 2.0, { variant: 0 }),
];

// ───────────────────────────── architecture ─────────────────────────────

const RA = archRoom(A), RB = archRoom(B), RC = archRoom(C), RD = archRoom(D);
const tapestryTrack = wallTrack(RA, 's', { from: -1.9, to: 1.9, n: 3, h: 1.7, off: 1.3, drop: 0.2 });
const signTrack = wallTrack(RA, 'n', { from: 0.6, to: 4.4, n: 3, h: 1.3, off: 1.25, drop: 0.2 });
const wayTrack = wallTrack(RB, 'n', { from: -3.0, to: 3.0, n: 4, h: 1.5, off: 1.5, drop: 0.5 });
const bayTrack = wallTrack(RB, 'e', { from: -12.4, to: -8.8, n: 3, h: 1.9, off: 1.7, drop: 0.1 });

/** Beside the beam, onto the aisle side of the long partition. */
const partitionTrack = { kind: 'track' as const, box: RB.box, from: [-2.2, -19.3] as [number, number], to: [-2.2, -8.7] as [number, number], drop: 0.52, mat: BLACK,
  aim: [-9.9, -12.7, -15.4, -18.1].map((z): Vec3 => [-3.95, 0.7, z]) };

type Coffers = Extract<ArchDef, { kind: 'coffers' }>;
/**
 * Coffers with a board planted on every rib. Behind the edge of an opening lies the trough of its hidden light, 10 cm wide and
 * open below: from far off one looks up into it, past the lamp. The boards close it up to the back of the bead.
 */
function coffer(room: ArchRoom, o: Omit<Coffers, 'kind' | 'box'> & { rib: number; depth: number }): ArchDef[] {
  const [x0, , z0, x1, , z1] = room.box;
  const [nx, nz] = o.grid;
  const mids = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + o.rib / 2 + ((b - a - o.rib) * i) / n);
  const board = { kind: 'beams' as const, mat: o.mat, w: o.rib - 0.05, h: 0.012 };
  return room.top(
    { kind: 'coffers', ...o },
    { ...board, along: 'x', at: mids(z0, z1, nz), drop: o.depth - 0.002 },
    { ...board, along: 'z', at: mids(x0, x1, nx), drop: o.depth + 0.002 },
  );
}

/** The path to the sign-in plate: four corners (x, -z), brass along the edges and across, each step 0.78 of the one before. */
const WELCOME: ArchShape[] = ((): ArchShape[] => {
  const near = [[2.05, -7.08], [4.25, -7.08]] as const, far = [[0.62, -2.62], [1.98, -2.62]] as const;
  const at = (k: number, t: number): Vec2 => [near[k][0] + (far[k][0] - near[k][0]) * t, near[k][1] + (far[k][1] - near[k][1]) * t];
  const n = 7, q = 0.78, cuts = Array.from({ length: n + 1 }, (_, i) => (1 - q ** i) / (1 - q ** n));
  const brass = { color: '#ffffff', mat: BRASS };
  return [
    { t: 'poly', color: '#7d9384', mat: 'terrazzo', pts: [at(0, 0), at(1, 0), at(1, 1), at(0, 1)] },
    ...[0, 1].map((k): ArchShape => ({ t: 'line', w: 0.024, pts: [at(k, 0), at(k, 1)], ...brass })),
    ...cuts.map((t): ArchShape => ({ t: 'line', w: 0.016, pts: [at(0, t), at(1, t)], ...brass })),
  ];
})();

const RECEPTION_ARCH: ArchDef[] = arch(
  RA.skin({ floor: { name: 'terrazzo', tint: '#cdc5b6' }, walls: { name: 'limewash', tint: SAND }, ceiling: { name: 'smoothCeiling', tint: '#fbf6ee' } }),
  // walnut wraps the corner behind the desk; light falls down it from a slot
  RA.wall('n', { kind: 'slats', mat: WALNUT, pitch: 0.08, width: 0.05, s: [0.36, 7], back: 'felt#1b1512' }),
  RA.wall('e', { kind: 'slats', mat: WALNUT, pitch: 0.08, width: 0.05, s: [0.2, 5.4], back: 'felt#1b1512', edge: BRASS }),
  RA.wall('n', { kind: 'cove', mat: 'paint#e8dcc7', up: false, drop: 0.18, out: 0.2, s: [0.36, 7], glow: { color: '#ffdcae', flux: 13 } }),
  RA.wall('e', { kind: 'cove', mat: 'paint#e8dcc7', up: false, drop: 0.18, out: 0.2, s: [0.2, 5.4], glow: { color: '#ffdcae', flux: 13 } }),
  RA.wall('nesw', { kind: 'moulding', profile: 'skirtRound', mat: WALNUT }),
  RA.wall('n', { kind: 'surround', style: 'timber', mat: WALNUT, to: 'doors' }),
  RA.wall('w', { kind: 'surround', style: 'timber', mat: WALNUT, to: 'windows' }, { kind: 'glazing', mat: WALNUT, cols: 4, rows: 1, transom: 2.2 }),
  // tapestry of felt over the waiting area
  RA.wall('s', { kind: 'tiles', pattern: 'arc', colors: ['#b5532f', OCHRE, '#1f6f66', '#e8d9bd', '#7b2f27', '#d9b48a'], size: 0.42, s: [-1.75, 1.7], y: [0.95, 2.75], thick: 0.024, seed: 5 }),
  RA.wall('s', { kind: 'moulding', profile: 'line', mat: BRASS, s: [-1.8, 1.75], at: 0.86 }),
  // over the waiting side a tray with light behind its edge; the slot over the slats stays free
  coffer(RA.part(-3, 0.42, 3.45, 7.6), { mat: 'paint#efe4d2', grid: [1, 1], rib: 0.55, depth: 0.16, steps: 1, field: { name: 'smoothCeiling', tint: '#f3e6cf' }, bead: BRASS, glow: { type: 'cove', color: '#ffdcae', flux: 10 } }),
  // oak raft over the desk with the ring in front of it
  RA.part(3.5, 0.45, 6.75, 5.4).top({ kind: 'ceilingSlats', mat: OAK, along: 'z', pitch: 0.12, width: 0.032, depth: 0.09, drop: 0.04, back: 'paint#2a221c' }),
  RA.pendants('ring', [[4.95, 3.3]], { size: 1.9, drop: 0.82, mat: BRASS, glow: { flux: 95, color: '#ffe0b4' } }),
  RA.pendants('cluster', [[-0.5, 5.6]], { size: 0.34, drop: 1.25, n: 5, mat: BRASS, glow: { flux: 14, color: '#ffd9a6' } }),
  // floor: a dark border, and a path of green stone from the lift you came out of to the plate. It narrows on the way and its
  // steps get shorter: the plate looks further off than it is, the first lie of the house
  RA.add({ kind: 'floor', finish: { name: 'terrazzo', tint: '#5d7a6b' }, border: [0.32, 0.2], edge: BRASS }),
  RA.paint('floor', [0, 0], WELCOME, { wear: 0 }),
  tapestryTrack, signTrack,
);

const BAY = PETROL;
const OPEN_PLAN_ARCH: ArchDef[] = arch(
  RB.skin({ floor: { name: 'carpetPatch', tint: '#35686b' }, walls: { name: 'plaster', tint: '#e2d6c0' }, n: { name: 'plaster', tint: PETROL }, ceiling: { name: 'paintedConcrete', tint: '#dcd4c4' } }),
  // west: windows between concrete piers, felt under the sills
  RB.wall('w', { kind: 'field', finish: { name: 'feltPanel', tint: '#2c5f63' }, s: [-21.9, -3.0], y: [0.1, 1.27] }, { kind: 'moulding', profile: 'ledge', mat: OAK, s: [-21.9, -3.0], at: 1.27 }),
  RB.wall('w', { kind: 'surround', style: 'steel', mat: BLACK, to: 'windows' }, { kind: 'glazing', mat: BLACK, cols: 3, rows: 2 }),
  RB.wall('e', { kind: 'surround', style: 'steel', mat: BLACK, to: 'windows' }, { kind: 'glazing', mat: BLACK, cols: 3, rows: 2 }),
  RB.wall('nesw', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#22282b' }),
  // the far end: a walnut portal in a wash of light
  RB.wall('n', { kind: 'slats', mat: WALNUT, pitch: 0.1, width: 0.056, s: [-3.3, 3.3], y: [0, 3.62], back: 'felt#1b1512', edge: BRASS }),
  RB.wall('n', { kind: 'cove', mat: 'paint#dcd4c4', up: false, drop: 0.58, out: 0.24, s: [-3.4, 3.4], glow: { color: '#ffd8a4', flux: 26 } }),
  RB.wall('n', { kind: 'surround', style: 'bronze', to: 'doors' }),
  RB.wall('s', { kind: 'surround', style: 'timber', mat: OAK, to: 'doors' }),
  // structure: two concrete beams down the room, everything else hangs between them
  RB.top({ kind: 'beams', mat: 'paintedConcrete#d3cab8', along: 'z', at: [-2.6, 2.6], w: 0.42, h: 0.34, type: 'concrete' }),
  RB.add({ kind: 'columns', style: 'slats', mat: OAK, h: 2.5, base: BLACK, capital: BLACK }),
  RB.part(-6.95, -21.6, -2.85, -3.4).top({ kind: 'baffles', along: 'x', shape: 'wave', colors: [CORAL, '#d9c9a8', TEAL, '#d9c9a8', TEAL], pitch: 0.62, h: 0.3, len: 3.9, drop: 0.12 }),
  RB.part(2.85, -21.6, 6.95, -12.9).top({ kind: 'baffles', along: 'x', shape: 'wave', colors: [TEAL, '#d9c9a8', CORAL, '#d9c9a8', TEAL], pitch: 0.62, h: 0.3, len: 3.9, drop: 0.12 }),
  run('duct', [[-1.85, 3.86, -21.7], [-1.85, 3.86, -0.3]], { r: 0.17, hang: 4.2, outlets: 3.6, mat: 'steel' }),
  run('tray', [[1.85, 3.92, -21.7], [1.85, 3.92, -0.3]], { size: [0.3, 0.06], hang: 4.2, cables: ['#1f7a74', '#e0694f', '#2a2d30', '#2a2d30'], mat: BLACK }),
  RB.pendants('linear', [-2.7, -6.1, -9.5, -12.9, -16.3, -19.7].map((z): [number, number] => [0, z]), { along: 'z', size: 2.6, drop: 0.72, mat: BLACK, glow: { color: '#ffeed6', flux: 17 } }),
  // two calm fields in the patchwork: brick red under the cubicles, night green round the loading bay
  RB.add({ kind: 'floor', finish: { name: 'carpetPatch', tint: '#7a4436' }, rects: [[-6.95, -21.9, -4.05, -7.5]] }),
  RB.add({ kind: 'floor', finish: { name: 'carpetPatch', tint: '#24484f' }, rects: [[2.7, -13.2, 6.95, -7.0]] }),
  // the way: a sand-coloured runner with brass lines every two metres and two lines of light
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#9c8157' }, rects: [[-1.2, -21.9, 1.2, -0.1]], edge: BRASS, edgeW: 0.02 }),
  RB.add({ kind: 'inlay', pattern: 'lines', mat: BRASS, w: 0.022, lines: Array.from({ length: 10 }, (_, i): [number, number, number, number] => [-1.18, -2 - i * 2, 1.18, -2 - i * 2]) }),
  // three times the same words: from the door they look alike, because each is as much bigger as it is further away
  [4, 7.6, 11.6].map((d) => RB.anamorph([-0.4, 1.62, -0.7], [0, 0, -0.7 - d],
    [lettering('SAME SIZE', 0.031 * d, '#4d3a20', { align: 'c', width: 0.72, weight: 0.16 })], { on: ['floor'], wear: 0.05 })),
  RB.add({ kind: 'strip', on: 'floor', w: 0.028, lines: [[-1.27, -21.8, -1.27, -0.2], [1.27, -21.8, 1.27, -0.2]], glow: { color: '#ffdca8', flux: 0.7, look: 3 } }),
  // kitchenette: terrazzo underfoot, glazed tiles behind the counter, three globes
  RB.add({ kind: 'floor', finish: { name: 'terrazzo', tint: '#d9cdb8' }, rects: [[4.7, -6.0, 7, 0]], edge: BRASS }),
  RB.wall('e', { kind: 'field', finish: { name: 'zellige', tint: '#2f7d6b' }, s: [-5.9, -0.0], y: [0.1, 1.27] }, { kind: 'moulding', profile: 'ledge', mat: OAK, s: [-6.0, 0], at: 1.27 }),
  RB.pendants('globe', [[6.1, -2.2], [6.1, -3.2], [6.1, -4.2]], { size: 0.26, drop: 1.75, mat: BRASS, glow: { flux: 17, color: '#ffd9a6' } }),
  // one lamp too big for the table under it
  RB.pendants('dome', [[5.25, -14.95]], { size: 1.25, drop: 1.55, mat: 'paint#c9553c', glow: { flux: 60, color: '#ffdcae' } }),
  // the loading bay says what it wants
  RB.paint('e', [-10.6, 0], [
    { t: 'rect', x: -2.1, y: 0, w: 4.2, h: 3.5, color: BAY },
    lettering('400', 1.15, CREAM, { align: 'c', y: 2.05, weight: 0.2 }),
    lettering('KG', 0.42, CORAL, { align: 'c', y: 1.48, weight: 0.2 }),
    { t: 'arrow', x: 0, y: 1.0, len: 0.8, w: 0.5, turn: -90, color: CORAL },
  ], { wear: 0.03 }),
  // the number of the floor
  RB.paint('e', [-19.4, 0], [lettering('101', 1.95, CORAL, { align: 'c', y: 1.62, weight: 0.24 })], { wear: 0.03 }),
  // a painted sunrise beside the way in
  RB.paint('s', [-4.6, 0], ([[2.7, 2.15, '#7b2f27'], [2.05, 1.55, OCHRE], [1.45, 1.0, CREAM], [0.9, 0, TEAL]] as const)
    .map(([r, hole, color]) => ({ t: 'circle' as const, x: 0, y: 0, r, hole, arc: [0, 180] as [number, number], color })), { wear: 0 }),
  // a lamp over each desk of the west row: from the aisle they hang above the partition like a second line of windows
  RB.pendants('linear', [[-5.5, -10.9], [-5.5, -15.5], [-5.5, -20.0]], { along: 'x', size: 1.7, drop: 1.62, mat: 'paint#c9553c', glow: { color: '#ffe3bd', flux: 26 } }),
  wayTrack, bayTrack, partitionTrack,
);

const CEO_ARCH: ArchDef[] = arch(
  RC.skin({ floor: { name: 'carpetPlush', tint: '#29503f' }, walls: { name: 'limewash', tint: '#5d7d69' }, ceiling: { name: 'limewash', tint: '#e8d8b4' } }),
  RC.wall('nesw', { kind: 'panelling', mat: WALNUT, style: 'raised', y: [0, 2.42], rows: [1, 2.5], pitch: 0.92, bead: BRASS, cap: WALNUT }),
  RC.wall('nesw', { kind: 'moulding', profile: 'corniceSmall', mat: WALNUT, at: 3.12 }),
  RC.wall('n', { kind: 'surround', style: 'bronze', to: 'windows' }, { kind: 'glazing', mat: BLACK, cols: 6, rows: 1, transom: 2.35 }),
  RC.wall('sw', { kind: 'surround', style: 'bronze', to: 'doors' }),
  coffer(RC, { mat: WALNUT, grid: [3, 3], rib: 0.42, depth: 0.3, steps: 2, field: { name: 'limewash', tint: '#e8d8b4' }, bead: BRASS, glow: { type: 'cove', color: '#ffdcae', flux: 4 } }),
  RC.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#b98f4a' }, border: [0.55, 0.07] }),
);

const LOBBY_ARCH: ArchDef[] = arch(
  RD.skin({ floor: { name: 'terrazzo', tint: '#cdc5b6' }, walls: { name: 'plaster', tint: '#e9dcc0' }, ceiling: { name: 'smoothCeiling', tint: '#e8dcc7' } }),
  RD.wall('nesw', { kind: 'field', finish: { name: 'zellige', tint: '#e4d9bd' }, y: [1.35, 2.32] }, { kind: 'field', finish: { name: 'zellige', tint: '#2f6b58' }, y: [0.1, 1.35] }),
  RD.wall('nesw', { kind: 'moulding', profile: 'line', mat: BRASS, at: 1.34 }, { kind: 'moulding', profile: 'cap', mat: BRASS, at: 2.32 }, { kind: 'moulding', profile: 'skirtTall', mat: 'marbleGreen' }),
  RD.wall('nesw', { kind: 'moulding', profile: 'corniceDeco', mat: 'paint#e8dcc7' }),
  RD.wall('e', { kind: 'surround', style: 'deco', mat: BRONZE, to: 'doors' }),
  // reeded glass as high as the green tiles: the city begins above them
  RD.wall('sw', { kind: 'surround', style: 'bronze', mat: BRONZE, to: 'windows' }, { kind: 'glazing', mat: BRONZE, cols: 2, rows: 3, reeded: [0.55, 1.35] }),
  RD.top({ kind: 'coffers', mat: 'paint#e8dcc7', shape: 'round', grid: [1, 1], rib: 0.8, depth: 0.3, steps: 2, field: { name: 'smoothCeiling', tint: '#f0e4cc' }, bead: BRASS, glow: { type: 'cove', color: '#ffd7a0', flux: 4 } }),
  RD.add({ kind: 'inlay', pattern: 'medallion', mat: BRASS, mat2: 'marbleGreen', mat3: 'marbleDark', at: [-7.55, -26.6], size: 1.25 }),
);

const VISUAL: VisualDef = {
  zones: [A, B, C, D].map((r) => ({ min: [r.x0, 0, r.z0] as Vec3, max: [r.x1, r.height, r.z1] as Vec3 })),
  // from the west, low: over the sofa onto the sign-in plate, over the partitions into the aisle, past the lift
  sun: { azimuth: -80, elevation: 26, intensity: 8, color: '#ffe6c2' },
  sky: 1.4,
  exposure: 1.3,
  volumetric: 0.42,
  grade: { contrast: 0.8, vignette: 0.5, adapt: 0.7, dust: 1, haze: { density: 0.6 } },
  arch: arch(RECEPTION_ARCH, OPEN_PLAN_ARCH, CEO_ARCH, LOBBY_ARCH),
  lights: [
    ...spotLights(tapestryTrack, { intensity: 14, angle: 30 }),
    ...spotLights(signTrack, { intensity: 8, angle: 32 }),
    ...spotLights(wayTrack, { intensity: 60, angle: 24, profile: 'scallop' }),
    ...spotLights(bayTrack, { intensity: 20, angle: 30 }),
    ...spotLights(partitionTrack, { intensity: 210, angle: 30, profile: 'spot', color: '#ffdcae' }),
    // the golden pool on the CEO's coaster
    { kind: 'spot', pos: [0, 3.22, -29.1], dir: [0, -1, -0.16], color: '#ffd08c', intensity: 300, angle: 26, penumbra: 0.5, profile: 'spot', beam: 1 },
    // the mug on the desk, the portrait, the trophies
    { kind: 'spot', pos: [2.6, 3.22, -26.6], dir: [0.28, -1, -0.2], color: '#ffd8a6', intensity: 90, angle: 30, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    { kind: 'spot', pos: [3.7, 3.22, -26.6], dir: [0.95, -1, 0], color: '#ffe0b8', intensity: 40, angle: 24, profile: 'spot', beam: 0 },
    { kind: 'spot', pos: [-3.4, 3.22, -28.9], dir: [-0.75, -1, 0], color: '#ffe0b8', intensity: 60, angle: 32, profile: 'scallop', beam: 0 },
    // the plate on the front of the desk, the one over the coaster
    { kind: 'spot', pos: [0.9, 3.22, -26.6], dir: [0.55, -0.8, 0], color: '#ffe0b8', intensity: 60, angle: 15, penumbra: 0.8, profile: 'spot', beam: 0 },
    { kind: 'spot', pos: [0, 3.2, -28.9], dir: [0, -0.07, -1], color: '#ffe6c8', intensity: 16, angle: 24, penumbra: 0.8, profile: 'spot', beam: 0 },
    // the rug in front of the desk, the sculpture
    { kind: 'spot', pos: [0.2, 3.22, -25.6], dir: [0, -1, 0], color: '#ffe0b8', intensity: 24, angle: 40, penumbra: 0.9, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [-3.25, 3.22, -25.3], dir: [-0.55, -1, -0.25], color: '#ffe0b8', intensity: 60, angle: 22, profile: 'spot', beam: 0.3 },
    // the lift
    { kind: 'spot', pos: [-7.9, 3.25, -26.6], dir: [-0.55, -1, 0], color: '#ffe2b8', intensity: 30, angle: 30, profile: 'spot', beam: 0.5 },
  ],
};

// ───────────────────────────── level ─────────────────────────────

export const level: LevelDef = {
  id: 'sc-101',
  order: 1,
  ticket: 'SC-101',
  title: { en: 'Onboarding', ko: '온보딩' },
  objective: {
    en: 'Finish onboarding: get through reception, the open-plan office and the CEO’s office to the NEXT SPRINT elevator.',
    ko: '온보딩을 마치세요: 리셉션과 오픈 오피스, CEO실을 지나 NEXT SPRINT 엘리베이터까지 가면 됩니다.',
  },
  spawn: { pos: [3.0, 0, 6.6], yaw: 10 },
  lighting: 'office',
  parSeconds: 120,
  solids: [
    ...room(A),
    ...room(B),
    ...room(C),
    ...room(D),
    plateCover(P1[0], P1[1], 1.6, 1.6),
    plateCover(P2[0], P2[1], 3.0, 3.0),
    plateCover(P3[0], P3[1], 2.4, 2.4),

    // ── Reception ──────────────────────────────────────────────
    // Counter (N–S) with a light-wood top; receptionist nook behind it.
    ...hide(RECEPTION_COUNTER),
    ...hide(RECEPTION_DESK),
    ...hide([RECEPTION_MONITOR]),
    ...hide(chair(6.3, 4.75, 'n')),
    // Waiting area: sofa, coffee table, plants.
    ...hide(SOFA_R),
    ...hide([COFFEE_R]),
    ...hide(plant(-2.4, 7.0)),
    ...hide(plant(-2.4, 1.0, 1.15)),
    ...hide(plant(6.4, 6.9)),
    pane(A, 'w', 4.2, 5.2, 0.42, 2.42),

    // ── Open-plan office ───────────────────────────────────────
    // West cubicle rows; a clear central aisle x ∈ [-2.3, 2.3] runs all the way to the CEO's door —
    // that aisle is the long sightline the twist needs.
    ...hide(partition([-4.0, -20.5], [-4.0, -7.5])),
    ...hide(partition([-7, -16.8], [-4.0, -16.8])),
    ...hide(partition([-7, -12.2], [-4.0, -12.2])),
    ...hide(desk(-5.5, -20.6, 'n')),
    ...hide(desk(-5.5, -16.0, 'n')),
    ...hide(desk(-5.5, -11.4, 'n')),
    ...hide(chair(-5.5, -19.6, 'n')),
    ...hide(chair(-5.5, -15.0, 'n')),
    ...hide(chair(-5.5, -10.4, 'n')),
    // East: two desk pods, kept well clear of the 400 kg plate.
    ...hide(partition([3.4, -19.75], [6.9, -19.75])),
    ...hide(desk(4.25, -19.2, 'n')),
    ...hide(desk(5.95, -19.2, 'n')),
    ...hide(chair(4.25, -18.3, 'n')),
    ...hide(chair(5.95, -18.3, 'n')),
    ...hide(plant(6.4, -15.4, 1.1)),
    // Kitchenette corner (south-east): counter, water cooler, plant.
    ...hide(KITCHEN_COUNTER),
    ...hide(COOLER),
    ...hide(plant(6.4, -0.7)),
    ...hide(plant(-2.6, -21.3, 0.9)),
    ...hide(plant(2.6, -21.3, 0.9)),
    // Columns.
    ...COLUMNS.map((c): SolidDef => ({ ...c, finish: { name: 'paintedConcrete', tint: '#d3cab8' } })),
    // Freestanding whiteboard by the moving box (the forced-perspective memo hangs on it).
    ...hide(WHITEBOARD_STAND),
    // Whiteboard on the west wall.
    box([-6.985, 1.6, -1.6], [0.03, 1.2, 2.4], 'whiteboard'),
    box([-6.95, 0.98, -1.6], [0.08, 0.04, 2.4], 'metal', NC),
    pane(B, 'e', -3.6, 3.0, 1.35, 2.35),
    pane(B, 'e', -15.1, 3.2, 1.35, 2.35),
    ...[-5.0, -9.4, -13.8, -18.2].map((z) => pane(B, 'w', z, 3.2, 1.35, 2.35)),

    // ── CEO office ─────────────────────────────────────────────
    // The coaster sits against the north wall under the big window (a tall backstop: aim anywhere
    // at the window above it and the mug settles on it). The executive desk is off to the east.
    ...hide(CEO_DESK),
    ...hide([CEO_MONITOR]),
    ...hide(chair(4.4, -26.6, 'w')),
    // Hazard-striped "coaster" border on the floor around the plate.
    box([P3[0], 0.004, P3[1] + 1.32], [2.76, 0.008, 0.12], 'hazard', NC),
    box([P3[0] - 1.32, 0.004, P3[1]], [0.12, 0.008, 2.52], 'hazard', NC),
    box([P3[0] + 1.32, 0.004, P3[1]], [0.12, 0.008, 2.52], 'hazard', NC),
    // Sofa, bookshelf, plants.
    ...hide(SOFA_C),
    ...hide([COFFEE_C]),
    ...hide(SHELF_C),
    ...hide(plant(-4.4, -30.4, 1.2)),
    ...hide(plant(4.4, -30.4, 1.2)),
    ...hide(plant(4.4, -22.75, 1.0)),
    pane(C, 'n', 0, 6.0, 0.5, 2.36),

    // Loading-bay floor markings around the 400 kg plate (open-plan office).
    box([P2[0] - 1.66, 0.004, P2[1]], [0.12, 0.008, 3.44], 'hazard', NC),
    box([P2[0] - 0.08, 0.004, P2[1] + 1.66], [3.04, 0.008, 0.12], 'hazard', NC),
    box([P2[0] - 0.08, 0.004, P2[1] - 1.66], [3.04, 0.008, 0.12], 'hazard', NC),

    // ── Elevator lobby ─────────────────────────────────────────
    ...hide(plant(-6.0, -29.8)),
    ...hide(plant(-6.0, -23.8)),
    pane(D, 's', -8.6, 2.2, 0.55, 2.4),
    pane(D, 'w', -29.05, 1.2, 0.55, 2.4),
    pane(D, 'w', -24.35, 1.2, 0.55, 2.4),
  ],
  props: [kit, crate, mug],
  elements: [
    // ── Reception ──
    // 0.5 kg, shown as "1 kg": the readout rounds to whole kg, so with a 1 kg threshold a kit shrunk to
    // ×0.46–0.57 read "1 / 1 kg" and stayed red. Now the plate is green exactly when it reads ≥ 1.
    plate('p1', 'signedIn', P1[0], P1[1], 0.5, { size: [1.6, 1.6] }),
    doorFor(B, B.doors![0], { id: 'd1', requires: ['signedIn'], latch: true }),
    { type: 'sign', pos: [6.98, 2.35, 3.3], rotY: -90, size: [3.0, 0.62], text: { en: '[teal]PARALLAX & PARTNERS', ko: '[teal]패럴랙스 앤 파트너스' }, style: 'neon' },
    wallSign(A, 'n', 3.9, 1.7, [1.3, 1.0], {
      en: 'WELCOME, CONTRACTOR!\n1. Click the welcome kit\nto pick it up.\n2. Click again to put it\ndown on the plate.',
      ko: '환영합니다, 외주님!\n1. 웰컴 키트를 클릭해서\n집어 드세요.\n2. 한 번 더 클릭해서\n발판 위에 내려놓으세요.',
    }, 'memo'),
    { type: 'sign', pos: [4.67, 0.8, 4.42], rotY: -90, size: [0.72, 0.17], text: { en: 'RECEPTION', ko: '안내 데스크' }, style: 'label', finish: 'brass' },
    wallSign(A, 'n', P1[0], 1.3, [1.5, 0.42], { en: '↓ SIGN IN HERE', ko: '↓ 여기서 출입 등록' }, 'arrow'),
    wallSign(A, 'e', 6.25, 1.85, [0.9, 1.25], { en: 'SYNERGY\nWe don’t know what it means either.', ko: '시너지\n저희도 무슨 뜻인지 모릅니다.' }, 'poster'),
    { type: 'hint', pos: [3.0, 1, 6.2], size: [4, 2, 2.4], text: { en: 'Click (or E) to pick things up. Click again to let go.', ko: '클릭(또는 E)으로 물건을 집고, 한 번 더 클릭하면 내려놓습니다.' } },
    { type: 'light', pos: [2.6, 2.4, 3.6], color: '#ffe2bd', intensity: 5, distance: 9 },
    ...RECEPTION_DECOR,

    // ── Open-plan office ──
    plate('p2', 'heavy', P2[0], P2[1], 400, { size: [3.0, 3.0] }),
    doorFor(B, B.doors![1], { id: 'd2', requires: ['heavy'], latch: true }),
    { type: 'sign', pos: [-5.1, 1.42, -3.07], rotY: 0, size: [1.6, 1.0], text: {
      en: 'FORCED PERSPECTIVE 101\nThings keep the size\nthey LOOK.\nPick it up, look far away,\nthen let go. Far = BIG.',
      ko: '원근법 입문\n물건은 ‘보이는’ 크기를\n그대로 유지합니다.\n집어 들고 먼 곳을 본 다음\n놓으세요. 멀리 = 크게.',
    }, style: 'memo' },
    // On the west-wall whiteboard (its face is at x = -6.97, so the memo hangs just in front of it).
    { type: 'sign', pos: [-6.955, 1.62, -1.6], rotY: 90, size: [2.2, 0.95], text: {
      en: '[coral]Q3 GOALS\n• bigger  • heavier\n• 400 kg on the plate by Friday',
      ko: '[coral]3분기 목표\n• 더 크게  • 더 무겁게\n• 금요일까지 발판에 400kg',
    }, style: 'memo' },
    wallSign(B, 'e', -7.25, 2.4, [1.0, 1.4], { en: 'VISION\nEvery task looks small from far away.', ko: '비전\n모든 업무는 멀리서 보면 작아 보입니다.' }, 'poster'),
    wallSign(B, 'w', -11.6, 2.5, [1.0, 1.4], { en: 'AGILITY\nWe pivot. Mostly in circles.', ko: '애자일\n우리는 피벗합니다. 주로 제자리에서 빙글빙글.' }, 'poster'),
    wallSign(B, 'e', P2[1], 3.75, [2.4, 0.34], { en: 'LOADING BAY · 400 kg', ko: '하역 구역 · 400kg' }, 'label'),
    wallSign(B, 'n', -2.0, 1.7, [1.4, 0.95], {
      en: 'MEMO\nPlease do not enlarge\nthe CEO’s mug again.\n— Facilities',
      ko: '공지\nCEO 머그컵 좀\n그만 키워 주세요.\n— 시설관리팀',
    }, 'memo'),
    { type: 'sign', pos: [0, 3.05, -21.96], rotY: 0, size: [1.9, 0.29], text: { en: 'OFFICE OF THE CEO', ko: 'CEO 집무실' }, style: 'label', finish: 'brass' },
    { type: 'hint', pos: [-1, 1, -2.0], size: [3.0, 2, 3.0], text: { en: 'The plate wants 400 kg. The box weighs 19. Looking far away is free.', ko: '발판은 400kg을 원하고, 상자는 19kg이에요. 멀리 보는 건 공짜고요.' } },
    { type: 'light', pos: [0, 3.7, -6.0], color: '#fff0dc', intensity: 8, distance: 13 },
    { type: 'light', pos: [0, 3.7, -17.0], color: '#fff0dc', intensity: 8, distance: 13 },
    ...OPEN_PLAN_DECOR,

    // ── CEO office ──
    plate('p3', 'coffee', P3[0], P3[1], 500, { size: [2.4, 2.4] }),
    doorFor(C, C.doors![0], { id: 'd3', requires: ['coffee'], latch: true }),
    { type: 'sign', pos: [2.77, 0.5, -26.6], rotY: -90, size: [1.7, 0.19], text: { en: 'CHIEF EXECUTIVE OFFICER', ko: '최고경영자' }, style: 'label', finish: 'plastic', tint: '#16191b' },
    { ...wallSign(C, 'n', P3[0], 3.05, [2.3, 0.24], { en: 'CEO’S COASTER · 500 kg', ko: 'CEO 전용 코스터 · 500kg' }, 'label'), finish: 'enamel', tint: '#1c4436' },
    wallSign(C, 'e', -24.0, 1.7, [1.5, 1.0], {
      en: 'Small mug.\nBig ambitions.\nThe further you stand,\nthe bigger it lands.',
      ko: '작은 머그,\n큰 야망.\n멀리 설수록\n크게 놓입니다.',
    }, 'memo'),
    { type: 'sign', pos: [2.4, 1.75, -22.22], rotY: 180, size: [1.8, 1.0], text: {
      en: '[amber]Not enough room?\nThe open-plan office\nis right behind you.',
      ko: '[amber]공간이 부족한가요?\n바로 뒤에\n오픈 오피스가 있습니다.',
    }, style: 'memo' },
    wallSign(C, 'w', -26.6, 2.0, [1.1, 1.5], { en: 'LEADERSHIP\nThinking big since the last reorg.', ko: '리더십\n지난 조직 개편 이후로 쭉 크게 생각 중.' }, 'poster'),
    { type: 'light', pos: [1.2, 3.0, -26.4], color: '#ffd7a8', intensity: 6, distance: 10 },
    // Warm practical over the reading nook (armchair + floor lamp by the lobby door).
    { type: 'light', pos: [-3.7, 1.9, -22.9], color: '#ffc98f', intensity: 3, distance: 5 },
    ...CEO_DECOR,

    // ── Elevator lobby ──
    exitAt(-10.0, -26.6, 'e'),
    wallSign(D, 'n', -7.6, 1.7, [1.5, 0.95], {
      en: 'Onboarding complete!\nYour laptop arrives\nin 6–8 weeks.',
      ko: '온보딩 완료!\n노트북은 6~8주 뒤에\n도착합니다.',
    }, 'memo'),
    { type: 'light', pos: [-8.2, 3.1, -26.6], color: '#cfe6ff', intensity: 6, distance: 9 },
    ...LOBBY_DECOR,
  ],
  visual: VISUAL,
};

// ───────────────────────────── solution ─────────────────────────────

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-reception-arrival' },
  { op: 'expect', signal: 'signedIn', value: false },
  // Reception: the welcome kit onto the sign-in plate.
  { op: 'walkTo', to: [3.85, 3.3], tol: 0.1 },
  { op: 'lookAt', target: kit.pos },
  { op: 'grab', expect: 'kit' },
  { op: 'shot', name: '02-kit-held' },
  { op: 'lookAt', target: [P1[0], 0.2, P1[1]] },
  { op: 'wait', steps: 2 },
  { op: 'drop' },
  { op: 'wait', steps: 40 },
  { op: 'expect', signal: 'signedIn', value: true },
  { op: 'wait', steps: 45 },
  { op: 'shot', name: '03-signed-in' },
  // Open-plan: the 19 kg box, enlarged onto the 400 kg plate.
  { op: 'walkTo', to: [-0.6, 3.6] },
  { op: 'walkTo', to: [-1, 0.9] },
  { op: 'walkTo', to: [-1, -1.2] },
  { op: 'walkTo', to: [-2.6, -4.2], tol: 0.1 },
  { op: 'expect', signal: 'heavy', value: false },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'shot', name: '04-box-held-near' },
  // Aim at the wall just above the plate: the box grows until it touches the wall, right over the plate.
  { op: 'lookAt', target: [7.0, 2.05, P2[1] - 0.8] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 3.0 },
  { op: 'shot', name: '05-box-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'heavy', value: true },
  { op: 'shot', name: '06-box-on-plate' },
  // CEO office: grab the mug at the desk…
  { op: 'walkTo', to: [-0.6, -18] },
  { op: 'walkTo', to: [0, -21.4] },
  { op: 'walkTo', to: [0, -23.2] },
  { op: 'shot', name: '07-ceo-office' },
  { op: 'walkTo', to: [2.15, -27.0], tol: 0.1 },
  { op: 'lookAt', target: mug.pos },
  { op: 'grab', expect: 'mug' },
  { op: 'walkTo', to: [0.6, -26.0], tol: 0.15 },
  { op: 'lookAt', target: [P3[0], 1.2, -30.9] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 4.0 },
  { op: 'shot', name: '08-mug-held-near' },
  // …the office is too small: back out into the open-plan office and drop it through the doorway.
  { op: 'walkTo', to: [0, -23.0] },
  { op: 'walkTo', to: [0, -21.0] },
  { op: 'walkTo', to: [0, -8.5], tol: 0.15 },
  // Aim at the window above the coaster: the mug grows until it touches the wall — on the coaster.
  { op: 'lookAt', target: [P3[0], 1.4, -30.9] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 9.7 },
  { op: 'shot', name: '09-mug-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 70 },
  { op: 'expect', signal: 'coffee', value: true },
  { op: 'shot', name: '10-giant-mug' },
  { op: 'walkTo', to: [0, -21.2] },
  { op: 'walkTo', to: [0, -23.4] },
  { op: 'lookAt', target: [0, 1.4, -29.8] },
  { op: 'shot', name: '11-giant-mug-close' },
  { op: 'walkTo', to: [-3.2, -24.4] },
  { op: 'walkTo', to: [-6.4, -24.4] },
  { op: 'walkTo', to: [-7.6, -26.6] },
  { op: 'shot', name: '12-elevator-lobby' },
  { op: 'walkTo', to: [-9.9, -26.6] },
];
