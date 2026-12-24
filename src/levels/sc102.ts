/**
 * SC-102 — "Raising the Bar". Big props are platforms.
 *
 *   Ground floor  one moving box, a 2.2 m mezzanine, a 1.2 m jump. Enlarge the box to ~1–1.4 m
 *                 against the mezzanine face, hop on it, hop up.
 *   Mezzanine     stand on the badge plate → the supply closet opens (a filing cabinet, a box and a
 *                 story-point die — stacked unscaled they reach only 1.66 m, so enlarging is required).
 *   Twist         the executive balcony is 3.4 m above the mezzanine: no single prop can bridge that
 *                 (≤ 1.5 m to climb onto, ≥ 1.9 m to reach the top). Build a two-step staircase —
 *                 e.g. cabinet ×2.3 against the balcony + a box ×2.4 in front of it — or a stack.
 *                 NEXT SPRINT waits on the balcony.
 *
 * Anti-softlock: invisible 'propsOnly' blockers stand on the mezzanine edge and the balcony edge (from
 * their floor up to the ceiling). The player walks through them; props can neither be placed nor
 * pushed past them. The mezzanine one is a 1.25 m deep slab hanging out over the ground floor, so even
 * a player leaning over the lip (eye inside the slab) can't grab the ground box from above and carry
 * it up. So the ground-floor box can never end up stranded on a ledge (it's always there to climb
 * the mezzanine again after a fall), and closet props can't be lost up on the balcony. Static set dressing is kept ≥ 3.5 m away from both ledge faces
 * so nothing but enlarged props can serve as a step, and nothing static on the mezzanine stands higher
 * than ~0.5 m (knee-high bar, pot-only plants). A taller ledge there is a free first step (or a
 * "save point" to re-grab and re-place the one box from): with the old 1.05 m bar counter, ONE box
 * enlarged to ×4.7 and turned 45° next to it was within a running jump of the balcony.
 *
 * Set dressing: the furniture boxes keep colliding exactly as before but are hidden (`hide`), and a
 * detailed decor model fitted to their bounds draws them (`fit`). All other decor is visual-only and
 * follows the rules above in spirit: nothing that LOOKS like a step stands near either ledge face,
 * the mezzanine floor only gets low pieces (knee-high stools for the knee-high bar, a waste bin in
 * the far corner), the staircase zone in front of the balcony stays bare, and no decor looks like a
 * grabbable prop (no cardboard boxes, no filing cabinets — the closet's cabinet is the real one).
 *
 * Look (docs/ART_BIBLE.md): a converted brick warehouse, three storeys high. The Bar, a striped steel
 * crossbar between two riveted masts, hangs across the whole hall in the plane of the mezzanine edge,
 * where no prop can ever be (props-only guard) and above every head. Its red and cream stripes return on
 * both ledges: each of them was the bar once. Morning sun comes in low from the east-south-east and lies
 * on the box, on the face it has to be put against, and on the staircase zone upstairs.
 */
import type { ArchDef, ArchShape, BakedLightDef, DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, ArchRoom, archRoom, lettering, pane, run, spotLights, wallTrack } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorInWall, exitAt, onFloor, plate, platform, prop, room, wall, wallDecor, wallSign,
  type DecorOpts, type Opening, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

const H = 9.4;            // hall clear height
const MEZ = 2.2;          // mezzanine structure top (its walkable carpet is 2 cm higher: MEZ_F)
const MEZ_F = MEZ + 0.02;
const MEZ_Z = -5;         // mezzanine front edge (it spans z ∈ [-14, -5])
const BAL = 5.6;          // executive balcony structure top (3.4 above the mezzanine)
const BAL_F = BAL + 0.02;
const BAL_Z = -11.4;      // balcony front edge (it spans z ∈ [-14, -11.4])
/** How far the props-only guard over the mezzanine edge reaches out over the ground floor. */
const EDGE_GUARD = 1.2;
/** THE BAR's counter top above the mezzanine floor — knee-high on purpose (see the header). */
const BAR_H = 0.5;
/** Under-counter fridge butted against the bar's east end (bar top spans x ≤ 6.48). */
const FRIDGE_X = 6.48 + 0.3;

// Every surface gets a finish below, so the rooms are all plain 'wall': a material that never shows would still be loaded.
const HALL: RoomSpec = {
  x0: -8, z0: -14, x1: 8, z1: 6, height: H, omit: ['w'], floor: 'wall', ceiling: 'wall', lights: false,
};
/** West wall (built by hand: it has a doorway at mezzanine level into the supply closet). */
const WEST_A: [number, number] = [-8.1, -14.2];
const WEST_B: [number, number] = [-8.1, 6.2];
const CLOSET_DOOR: Opening = { at: -8.25, width: 1.4, height: 2.4, sill: MEZ_F };
const CLOSET: RoomSpec = {
  x0: -11.4, z0: -10, x1: -8.2, z1: -6.5, y: MEZ_F, height: 2.8, omit: ['e'], floor: 'wall', ceiling: 'wall', lights: false,
};
const BADGE: [number, number] = [-6.6, -8.25];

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
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, max[1] - min[1] + grow[1], sz], onFloor: true });
}

/** The same model somewhere else. */
const moved = (d: DecorDef, by: Vec3): DecorDef => ({ ...d, pos: [d.pos[0] + by[0], d.pos[1] + by[1], d.pos[2] + by[2]] });

/** sofa(): a sofa model facing away from its back. */
function sofaLook(x: number, z: number, w: number, back: 'n' | 's', variant: number, color?: string): DecorDef {
  return fit(sofa(x, z, w, back), 'sofa', { rotY: back === 'n' ? 0 : 180, variant, color });
}

/** Potted plant. `solidFoliage: false` ⇒ only the pot collides (the tiered foliage is a ladder). */
function plant(x: number, z: number, s = 1, y = 0, solidFoliage = true): SolidDef[] {
  const leaf = solidFoliage ? undefined : NC;
  return [
    box([x, y + 0.22 * s, z], [0.46 * s, 0.44 * s, 0.46 * s], 'concrete'),
    box([x, y + 0.78 * s, z], [0.62 * s, 0.7 * s, 0.62 * s], 'grass', { rot: [0, 45, 0], ...leaf }),
    box([x, y + 1.12 * s, z], [0.42 * s, 0.46 * s, 0.42 * s], 'grass', { rot: [0, 20, 0], ...leaf }),
  ];
}

/** Sofa (seat height 0.42) with its back toward `back`. */
function sofa(x: number, z: number, w: number, back: 'n' | 's', y = 0): SolidDef[] {
  const sgn = back === 'n' ? -1 : 1;
  const D = 0.85;
  return [
    box([x, y + 0.21, z], [w, 0.42, D], 'carpetDark'),
    box([x, y + 0.66, z + sgn * (D / 2 - 0.1)], [w, 0.5, 0.2], 'carpetDark'),
    box([x - w / 2 + 0.09, y + 0.31, z], [0.18, 0.62, D], 'trim'),
    box([x + w / 2 - 0.09, y + 0.31, z], [0.18, 0.62, D], 'trim'),
  ];
}

/**
 * A 12 cm static slab over a pressure plate. Originally an engine workaround (the player used to stall on a plate's
 * kinematic pad; fixed since). Invisible: the plate element sees it and draws itself as a taller weighbridge whose tread
 * lies on top of the slab (`plateCover` in src/game/elements/plate.ts). Props resting on it still count.
 */
function plateCover(x: number, z: number, sx: number, sz: number, y = 0): SolidDef {
  return box([x, y + 0.06, z], [sx + 0.06, 0.12, sz + 0.06], 'glass', { visible: false });
}

// ───────────────────────────── props ─────────────────────────────

const groundBox = prop('box', 'crate', 2.2, -1.4, { rotY: 8, label: { en: 'STRETCH GOAL', ko: '도전 목표' } });
const cabinet = prop('cabinet', 'cabinet', -10.75, -9.35, { y: MEZ_F, rotY: 90 });
const boxA = prop('boxA', 'crate', -9.3, -9.5, { y: MEZ_F, rotY: -10, label: { en: 'DELIVERABLES', ko: '산출물' } });
const die = prop('die', 'die', -10.7, -7.3, { y: MEZ_F, rotY: 25 });

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

const TABLE_W = box([-3.6, 0.19, 3.65], [1.4, 0.38, 0.9], 'wood');
const TABLE_E = box([4.0, 0.19, 3.8], [1.2, 0.38, 0.8], 'wood');
/** Trophy shelf between the east windows (the trophies themselves were two small boxes on top). */
const TROPHY_SHELF: SolidDef[] = [
  box([7.75, 0.95, 0], [0.5, 1.9, 1.6], 'wood'),
  box([7.7, 2.05, -0.4], [0.16, 0.3, 0.16], 'metal', NC),
  box([7.7, 2.0, 0.35], [0.14, 0.2, 0.14], 'hazard', NC),
];
const COOLER: SolidDef[] = [
  box([-7.75, 0.5, -1.6], [0.36, 1.0, 0.36], 'metal'),
  box([-7.75, 1.22, -1.6], [0.28, 0.44, 0.28], 'glass', NC),
];
/** THE BAR: knee-high on purpose (see the header). */
const BAR: SolidDef[] = [
  box([4.6, MEZ_F + BAR_H / 2 - 0.025, -5.75], [3.6, BAR_H - 0.05, 0.6], 'wallAccent'),
  box([4.6, MEZ_F + BAR_H - 0.025, -5.75], [3.76, 0.05, 0.74], 'wood'),
];
/** Closet wall shelving up to the ceiling (no top surface a prop could get stranded on). */
const SHELVING: SolidDef[] = [
  box([-11.25, MEZ_F + 1.4, -8.25], [0.3, 2.8, 3.2], 'wood'),
  box([-11.1, MEZ_F + 1.95, -8.25], [0.06, 0.04, 3.0], 'metal', NC),
  box([-11.1, MEZ_F + 1.05, -8.25], [0.06, 0.04, 3.0], 'metal', NC),
];
/** Under-counter fridge, exactly as high as the bar. */
const FRIDGE: SolidDef[] = [box([FRIDGE_X, MEZ_F + 0.24, -5.8], [0.6, 0.48, 0.6], 'metal')];

// ───────────────────────────── palette ─────────────────────────────

const OAK = 'oak#cdb596' as const, OAK_DK = 'oak#a3866a' as const, BLACK = 'paint#1b1e20' as const, BRASS = 'brass#d9a85c' as const, WALNUT = 'walnut' as const;
/** The red of the bar. Nothing else in the level may have it. */
const RED = '#c93a20';
const CREAM = '#efe5cf', INK = '#22282a', BOTTLE = '#2f5548', COGNAC = '#6b4028', OCHRE = '#8f8054';
/** Smoked floors, grey-brown below and darker above: everything a player ever puts on them is brighter than they are. */
const HERRINGBONE = { name: 'herringbone', tint: '#a8967f' } as const;
const PLANK = { name: 'oakPlank', tint: '#bda68a', matte: 1.6 } as const;
const PLANK_DK = { name: 'oakPlank', tint: '#846a52', matte: 1.6 } as const;
/** Riveted plate: the edges one jumps for, the posts, the car of the lift. */
const PLATE = { name: 'rivetSteel', tint: '#dfe5e8' } as const;
/** Sheet metal painted black. */
const BLACK_SHEET = { name: 'plaster', tint: '#1f2427' } as const;
/** Old factory glass: no two panes are quite the same, and none is quite clear. */
const GLASS = [[173, 183, 181], [182, 190, 185], [167, 178, 178], [178, 184, 180], [188, 194, 188]];
/**
 * Colours for the panes of a `glazing` piece, with a sun film that gets denser towards the sill: from the balcony one looks
 * down on bright flat roofs. (The kit picks colour (7i + 5j + ij) mod n for column i, row j; with n = 97 every row gets its own.)
 */
function film(cols: number, rows: number): string[] {
  const hex = (k: number, f: number): string => `#${GLASS[k % GLASS.length].map((c) => Math.round(c * f).toString(16).padStart(2, '0')).join('')}`;
  const out = Array.from({ length: 97 }, (_, i) => hex(i, 0.9));
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out[(i * 7 + j * 5 + i * j) % 97] = hex(i * 3 + j * 2, 0.74 + (0.26 * j) / (rows - 1));
  return out;
}
/** Window bars: dull, so that the sun does not draw a bright line along every ledge. */
const BARS = 'rubber#1f2325' as const;
const WHITE_BRICK = { name: 'brickWhite', tint: '#f4efe6' } as const;

/** y of a box's top face. */
const topOf = (s: SolidDef): number => s.pos[1] + s.size[1] / 2;

/** Panes in the brick: wall, centre along it, width, sill, height. */
const WINDOWS: Array<['e' | 's' | 'w', number, number, number, number]> = [
  ['e', 2.65, 3.6, 1.1, 6.7], ['e', -2.2, 2.8, 1.1, 6.7], ['e', -6.6, 2.8, MEZ_F + 0.95, 4.63], ['e', -10.15, 1.5, MEZ_F + 0.95, 4.63],
  ['w', 2.2, 2.8, 1.1, 6.7], ['s', 0, 8.4, 3.95, 4.25],
];
/** Mortar behind their quoins and flat arches: between two courses one would see the bright edge of the pane. */
const WINDOW_BACKS: SolidDef[] = WINDOWS.flatMap(([side, at, w, sill, h]) => {
  const T = 0.033, E = 0.1;
  return ([[-(w + E) / 2, sill + (h + E) / 2, E, h + E], [(w + E) / 2, sill + (h + E) / 2, E, h + E], [0, sill + h + E / 2, w, E]] as const).map(([d, y, b, t]) => {
    const pos: Vec3 = side === 's' ? [at + d, y, HALL.z1 - T / 2] : [side === 'e' ? HALL.x1 - T / 2 : HALL.x0 + T / 2, y, at + d];
    return box(pos, side === 's' ? [b, t, T] : [T, t, b], 'wall', { ...NC, finish: { name: 'plaster', tint: '#6f6455' } });
  });
});

// ───────────────────────────── landmarks ─────────────────────────────

/** Plane of the masts and of the bar: over the props-only guard of the mezzanine edge. */
const MAST_Z = -4.4;

/** Two riveted masts, the winding gear, the counterweight and the crossbar between them (tools/blender/landmarks/l102.py). */
const THE_BAR_DECOR: DecorDef[] = [
  onFloor('landmark', -7.45, MAST_Z, 0, { size: [0.9, 8.28, 0.86], variant: 1020, blocksPlayer: true }),
  onFloor('landmark', 7.45, MAST_Z - 0.07, 0, { size: [0.9, 8.28, 0.72], variant: 1021, blocksPlayer: true }),
  // axis of the bar 7.10 m above the floor, 15 cm below the top of its box
  decor('landmark', [0, 7.25 - 1.15 / 2, MAST_Z - 0.12], { size: [14.56, 1.15, 0.3], variant: 1022, onFloor: false }),
];

/** Somebody is being promoted: a desk with everything on it, half-way between the two upper floors on the freight hoist. */
const LIFT = { x: -4.6, z: -7.3, y: 5.5, turn: 20 };
const PLATFORM_TOP = LIFT.y + 0.165;
/** Decor on the hoisted platform, in its own coordinates. */
function aboard(kind: DecorKind, u: number, v: number, y: number, opts: DecorOpts = {}): DecorDef {
  const a = (LIFT.turn * Math.PI) / 180;
  return onFloor(kind, LIFT.x + u * Math.cos(a) + v * Math.sin(a), LIFT.z - u * Math.sin(a) + v * Math.cos(a), PLATFORM_TOP + y, { ...opts, rotY: (opts.rotY ?? 0) + LIFT.turn });
}
const PROMOTION_DECOR: DecorDef[] = [
  onFloor('landmark', LIFT.x, LIFT.z, LIFT.y, { size: [2.5, 2.57, 1.7], rotY: LIFT.turn, variant: 1023 }),
  aboard('desk', -0.1, 0.22, 0, { size: [1.5, 0.75, 0.72], variant: 0 }),
  aboard('officeChair', -0.15, -0.42, 0, { rotY: 12, variant: 2, color: COGNAC }),
  aboard('deskLamp', 0.42, 0.18, 0.75, { rotY: 200, variant: 1, color: BOTTLE }),
  aboard('typewriter', -0.2, 0.2, 0.75, { rotY: 180, variant: 0 }),
  aboard('paperStack', -0.62, 0.2, 0.75, { rotY: 12, variant: 1 }),
  aboard('plant', -1.0, 0.5, 0, { size: [0.46, 0.9, 0.46], variant: 0 }),
  aboard('floorLamp', 0.92, 0.12, 0, { size: [0.42, 1.45, 0.42], variant: 0 }),
];

// ───────────────────────────── decor ─────────────────────────────

/**
 * Globe lamps: x, height of the lower edge, z, diameter. A cloud over the bar, one over each lounge; those over the bar hang
 * too high to throw a shadow into the sun on the staircase zone.
 */
const GLOBES: Array<[number, number, number, number]> = [
  [-2.3, 6.55, -6.5, 0.8], [-1.5, 7.2, -8.4, 0.5], [-6.7, 5.7, -9.9, 0.6],
  [3.4, 5.35, -6.1, 0.62], [4.6, 6.5, -6.5, 0.6], [5.9, 6.3, -6.3, 0.5], [6.95, 7.25, -5.9, 0.55], [2.7, 7.0, -7.0, 0.46],
  [-4.4, 4.6, 3.1, 0.8], [-3.1, 5.5, 4.3, 0.6], [-2.6, 4.1, 3.3, 0.42],
  [3.5, 5.2, 4.4, 0.7], [4.7, 4.3, 3.5, 0.5],
];
/** Opal globes on long cords, each at its own height: a shaded ball of glass (l102.py), its light is in `visual.lights`. */
const GLOBE_DECOR: DecorDef[] = GLOBES.map(([x, y, z, d]) => decor('landmark', [x, (y + H) / 2, z], { size: [d, H - y, d], variant: 1028, onFloor: false }));

/**
 * A fern in the corner behind a big plant. The big one collides like a box as high as a chest; whoever jumps onto it and slips off
 * behind it would hang between its edge and the walls for good. The fern stops the player at any height, so nobody gets in there.
 */
const cornerFern = (x: number, z: number, y: number, turn: number): DecorDef => onFloor('plant', x, z, y, { size: [0.4, 0.5, 0.4], rotY: turn, variant: 4, blocksPlayer: true });

/** Ground floor: two lounges by the entrance under a tree and a cloud of globes. Nothing near the mezzanine face. */
const GROUND_DECOR: DecorDef[] = [
  // west lounge: ochre, walnut, kilim
  sofaLook(-3.6, 2.4, 2.4, 'n', 2, OCHRE),
  sofaLook(-3.6, 4.9, 2.4, 's', 2, OCHRE),
  fit([TABLE_W], 'coffeeTable', { variant: 0 }),
  onFloor('deskClutter', -3.85, 3.6, topOf(TABLE_W), { size: [0.4, 0.14, 0.26], rotY: 14, variant: 1 }),
  onFloor('paperStack', -3.1, 3.72, topOf(TABLE_W), { size: [0.3, 0.05, 0.22], rotY: -20, variant: 5 }),
  decor('rug', [-3.6, 0, 3.65], { size: [3.7, 0.012, 3.5], variant: 1, color: '#7f3b2e' }),
  onFloor('floorLamp', -5.2, 3.65, 0, { variant: 1, blocksPlayer: true }),
  // east lounge: cognac, marble, braided rug
  sofaLook(4.0, 2.6, 2.0, 'n', 1, COGNAC),
  sofaLook(4.0, 5.0, 2.0, 's', 1, COGNAC),
  fit([TABLE_E], 'coffeeTable', { variant: 1 }),
  onFloor('deskClutter', 3.7, 3.75, topOf(TABLE_E), { size: [0.36, 0.13, 0.24], rotY: -20, variant: 5 }),
  onFloor('plant', 4.35, 3.85, topOf(TABLE_E), { size: [0.22, 0.3, 0.22], variant: 6 }),
  decor('rug', [4.0, 0, 3.8], { size: [3.3, 0.012, 3.2], variant: 6 }),
  onFloor('floorLamp', 5.45, 3.8, 0, { variant: 0, blocksPlayer: true }),
  onFloor('pouf', 2.35, 4.0, 0, { variant: 0, color: '#5f3b29', blocksPlayer: true }),
  // green: a real tree where the hall is highest, company for it in the corners
  onFloor('tree', -6.45, 4.75, 0, { size: [2.7, 5.5, 2.7], variant: 1 }),
  onFloor('rug', -6.45, 4.75, 0, { size: [0.95, 0.012, 0.95], variant: 6, blocksPlayer: true }),   // keeps people out of the pot
  fit(plant(-7.3, 5.3, 1.2), 'plant', { grow: [0.2, 0.1, 0.2], variant: 3 }),
  fit(plant(7.3, 5.3, 1.2), 'tallPlant', { grow: [0.35, 1.3, 0.35], variant: 0, color: '#2b2d30' }),
  cornerFern(-7.79, 5.79, 0, 0),
  cornerFern(7.79, 5.79, 0, 90),
  // green behind the sofa; without it one could drop into the slot between its back and the wall and not come out again
  onFloor('planter', 4.12, 5.73, 0, { size: [2.24, 0.62, 0.4], rotY: 180, variant: 1, blocksPlayer: true }),
  fit(plant(7.3, 1.0), 'plant', { grow: [0, 0.1, 0], variant: 7 }),
  fit(plant(-7.3, 0.6), 'plant', { grow: [0.1, 0.3, 0.1], variant: 2 }),
  // trophies for every year the bar went up, water for everybody who tried
  // (the case stands a hand's breadth off the wall, clear of the brick quoins of the windows)
  moved(fit(TROPHY_SHELF.slice(0, 1), 'trophyCase', { rotY: -90, variant: 2 }), [-0.055, 0, 0]),
  fit(COOLER, 'waterCooler', { rotY: 90, variant: 1, color: '#e2d3ae' }),
  onFloor('landmark', 7.94, 0, 3.55, { size: [0.7, 4.7, 0.1], rotY: -90, variant: 1024 }),
  // whoever paints the stripes has gone to lunch
  onFloor('paintCans', -5.95, MEZ_Z + 0.42, 0, { size: [0.62, 0.34, 0.42], rotY: 15, variant: 1, color: RED }),
  // the way in
  onFloor('coatRack', 2.3, 5.62, 0, { variant: 1, blocksPlayer: true }),
  againstWall(HALL, 's', 'magazineRack', 5.7, { variant: 1, blocksPlayer: true }),
  onFloor('landmark', 0, 5.935, 0, { size: [3.4, 3.0, 0.12], rotY: 180, variant: 1026, color: '#4b7563' }),
  wallDecor(HALL, 's', 'exitSign', 0, 3.3, { variant: 3 }),
  wallDecor(HALL, 's', 'wallClock', 2.75, 2.75, { size: [0.9, 0.9, 0.07], variant: 3 }),
  wallDecor(HALL, 's', 'fireExtinguisher', -2.15, 0.75, { variant: 3 }),
  decor('banner', [-6.15, 6.35, 5.955], { size: [1.55, 3.7, 0.08], rotY: 180, variant: 8, color: '#3f6072' }),
  decor('banner', [6.15, 6.35, 5.955], { size: [1.55, 3.7, 0.08], rotY: 180, variant: 1, color: '#3f6072' }),
  wallDecor(HALL, 's', 'pictureFrame', -5.0, 2.35, { size: [0.85, 1.15, 0.04], variant: 7 }),
  wallDecor(HALL, 's', 'pictureFrame', -3.9, 2.35, { size: [0.85, 1.15, 0.04], variant: 0 }),
  wallDecor(HALL, 's', 'pictureFrame', 5.2, 2.35, { size: [0.85, 1.15, 0.04], variant: 1 }),
];

/** Mezzanine: the knee-high bar (with knee-high stools), wall pieces only — the floor stays clear for staircases. */
const MEZZANINE_DECOR: DecorDef[] = [
  fit(BAR, 'counter', { rotY: 180, variant: 21, color: '#58a58b' }),
  onFloor('barStool', 3.4, -6.42, MEZ_F, { size: [0.3, 0.3, 0.3], variant: 2 }),
  onFloor('barStool', 4.25, -6.5, MEZ_F, { size: [0.3, 0.3, 0.3], rotY: 30, variant: 2 }),
  onFloor('barStool', 5.1, -6.42, MEZ_F, { size: [0.3, 0.3, 0.3], variant: 2 }),
  onFloor('barStool', 5.95, -6.46, MEZ_F, { size: [0.3, 0.3, 0.3], rotY: -20, variant: 2 }),
  onFloor('coffeeMachine', 3.35, -5.72, MEZ_F + BAR_H, { size: [0.42, 0.62, 0.42], rotY: 180, variant: 2 }),
  onFloor('landmark', 4.62, -5.71, MEZ_F + BAR_H, { size: [1.15, 0.62, 0.42], rotY: 180, variant: 1027 }),
  onFloor('landmark', 5.62, -5.73, MEZ_F + BAR_H, { size: [0.34, 0.36, 0.34], rotY: 168, variant: 1028 }),
  decor('landmark', [7.947, MEZ_F + 1.22, -8.75], { size: [0.78, 1.2, 0.045], rotY: -90, variant: 1029, onFloor: false }),
  onFloor('plant', 6.15, -5.7, MEZ_F + BAR_H, { size: [0.24, 0.34, 0.24], variant: 4 }),
  fit(FRIDGE, 'fridge', { rotY: 180, variant: 1, color: '#e9dfc8' }),
  onFloor('trashBin', 7.55, -6.6, MEZ_F, { variant: 3 }),
  fit(plant(-7.35, -5.6, 0.9, MEZ_F, false), 'plant', { variant: 5 }),
  // closes the gap between the pot and the mast, where one could get caught on the edge
  onFloor('railing', -7.46, MEZ_Z - 0.12, MEZ_F - 0.023, { size: [1.0, 1.02, 0.06], variant: 3, blocksPlayer: true }),
  // a low one: from the ground floor the memo behind it has to stay readable
  fit(plant(1.9, -5.6, 0.9, MEZ_F, false), 'plant', { grow: [-0.16, -0.79, -0.16], variant: 6 }),
  // (nothing on the red brick left of the staircase zone: the EXECUTIVE LEVEL memo beside it is the one thing to read up here)
  wallDecor(HALL, 'w', 'fireExtinguisher', -10.3, MEZ_F + 0.75, { variant: 3 }),
  wallDecor(HALL, 'w', 'wallSconce', -9.27, MEZ_F + 2.66, { size: [0.2, 0.34, 0.16], variant: 2, color: '#2b2f31' }),
  wallDecor(HALL, 'w', 'pictureFrame', -10.75, MEZ_F + 1.75, { size: [0.6, 0.8, 0.04], variant: 5 }),
  wallDecor(HALL, 'e', 'wallClock', -8.75, MEZ_F + 2.2, { size: [0.5, 0.5, 0.07], variant: 3 }),
];

/** Executive balcony: a panelled strip under six canvases, one for every bar since the first (CANVASES below). */
const BALCONY_DECOR: DecorDef[] = [
  fit(plant(-2.6, -13.3, 1.1, BAL_F), 'plant', { variant: 5 }),
  fit(plant(2.6, -13.3, 1.1, BAL_F), 'plant', { variant: 1 }),
  fit(plant(-7.3, -13.3, 1.0, BAL_F), 'tallPlant', { grow: [0.2, 0.7, 0.2], variant: 3 }),
  fit(plant(7.3, -13.3, 1.0, BAL_F), 'tallPlant', { grow: [0.2, 0.7, 0.2], variant: 1 }),
  cornerFern(-7.79, -13.79, BAL_F, 180),
  cornerFern(7.79, -13.79, BAL_F, 270),
  onFloor('sofa', -4.6, -13.45, BAL_F, { size: [2.0, 0.82, 0.9], variant: 2, color: '#2f6050', blocksPlayer: true }),
  onFloor('armchair', 4.0, -13.4, BAL_F, { rotY: 10, variant: 2, color: '#2f6050', blocksPlayer: true }),
  onFloor('armchair', 5.75, -13.4, BAL_F, { rotY: -10, variant: 2, color: '#2f6050', blocksPlayer: true }),
  onFloor('sideTable', 4.88, -13.45, BAL_F, { variant: 0, color: '#1f2528', blocksPlayer: true }),
  onFloor('deskLamp', 4.88, -13.5, BAL_F + 0.5, { size: [0.22, 0.42, 0.3], variant: 1, color: BOTTLE }),
  onFloor('floorLamp', 6.6, -13.7, BAL_F, { variant: 0, blocksPlayer: true }),
  onFloor('floorLamp', -6.1, -13.6, BAL_F, { variant: 0, blocksPlayer: true }),
  // blackened railing left and right of the climbable part
  onFloor('railing', -6.72, BAL_Z - 0.09, BAL_F, { size: [2.5, 1.02, 0.06], variant: 3, blocksPlayer: true }),
  onFloor('railing', 6.72, BAL_Z - 0.09, BAL_F, { size: [2.5, 1.02, 0.06], variant: 3, blocksPlayer: true }),
  wallDecor(HALL, 'w', 'pictureFrame', -12.6, BAL_F + 1.75, { size: [0.9, 1.15, 0.04], variant: 3, label: { en: 'OUR FOUNDER', ko: '창업자' } }),
  wallDecor(HALL, 'n', 'pictureFrame', 6.45, BAL_F + 1.75, { size: [0.7, 0.9, 0.04], variant: 4, label: { en: 'EMPLOYEE OF THE MONTH: A BOX', ko: '이달의 직원: 상자' } }),
];

/**
 * Supply closet: floor-to-ceiling shelving of files in grey, buff and bottle green (l102.py; no boxes and no ornaments: the cabinet,
 * the box and the die are the only things in here that stand out), a tool board, one enamel lamp, and the bars of the next three
 * years on the wall.
 */
const CLOSET_DECOR: DecorDef[] = [
  fit(SHELVING, 'landmark', { rotY: 90, variant: 1025 }),
  decor('landmark', [-9.65, MEZ_F + 2.3, -9.935], { size: [2.5, 0.6, 0.12], variant: 1025, onFloor: false }),
  wallDecor(CLOSET, 's', 'toolPegboard', -10.27, MEZ_F + 1.72, { size: [1.3, 0.9, 0.06], variant: 1 }),
  onFloor('printer', -8.62, -6.88, MEZ_F, { rotY: -90, variant: 1 }),
  wallDecor(CLOSET, 's', 'pictureFrame', -9.26, MEZ_F + 1.74, { size: [0.46, 0.6, 0.04], variant: 6 }),
];

// ───────────────────────────── architecture ─────────────────────────────

const RH = archRoom(HALL), RK = archRoom(CLOSET);
/** The two ledges as walls of their own: a box in front of each face, the face is its north side. */
const FACE_1 = new ArchRoom([-8, 0, MEZ_Z, 8, MEZ, 6]);
const FACE_2 = new ArchRoom([-8, MEZ_F, BAL_Z, 8, BAL, MEZ_Z]);
/** Rooms as seen from the floors of the mezzanine and of the balcony. */
const RM = new ArchRoom([-8, MEZ_F, -14, 8, H, MEZ_Z - 0.3]);
const RB = new ArchRoom([-8, BAL_F, -14, 8, H, BAL_Z - 0.3]);

/** Outer face of the plates on the flanks of the lift, flush with its portal. */
const CAR_X = 0.9325;
/** Face of the panel in front of its mirror. */
const CAR_BACK = -13.677;

/** A spot at `from` that looks at `to`. */
function aimed(from: Vec3, to: Vec3, intensity: number, angle: number, o: Partial<BakedLightDef> = {}): BakedLightDef {
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const l = Math.hypot(...d);
  return { kind: 'spot', pos: from, dir: [d[0] / l, d[1] / l, d[2] / l], color: '#ffe9cf', intensity, angle, penumbra: 0.7, profile: 'spot', beam: 0, ...o };
}

/** Height scale beside the place for the first step: true metres from the floor, and what a jump is worth. */
const rule = (x: number): ArchShape[] => [
  { t: 'rect', x: x - 0.02, y: 0.12, w: 0.04, h: 1.8, color: INK },
  ...Array.from({ length: 18 }, (_, i) => i + 2).map((i): ArchShape => ({ t: 'rect', x, y: i * 0.1 - 0.0125, w: i % 5 === 0 ? 0.2 : 0.09, h: 0.025, color: INK })),
  ...[0.5, 1, 1.5].map((y): ArchShape => lettering(y.toFixed(1), 0.19, INK, { x: x + 0.24, y: y - 0.095, weight: 0.19 })),
  { t: 'arrow', x: x - 0.3, y: 1.2, len: 0.25, w: 0.06, color: RED },
  lettering('YOUR', 0.09, RED, { x: x - 0.33, y: 1.215, align: 'r', weight: 0.2 }),
  lettering('JUMP', 0.09, RED, { x: x - 0.33, y: 1.085, align: 'r', weight: 0.2 }),
];

// ── six canvases on the wall of the balcony: what the bar was, one for each time it was raised
interface Canvas { x: number; year: string; note: string; color: string; bar: number }
const CANVASES: Canvas[] = [
  { x: -4.65, year: '1987', note: 'THE BAR', color: '#875d2c', bar: 0.62 },
  { x: -3.3, year: '1994', note: 'RAISED', color: '#80472d', bar: 0.92 },
  { x: -1.95, year: '2003', note: 'RAISED AGAIN', color: '#713230', bar: 1.18 },
  { x: 1.95, year: '2011', note: 'NOW WITH KPIS', color: '#5a344a', bar: 1.42 },
  { x: 3.3, year: '2016', note: 'WHO ASKED', color: '#2d5a63', bar: 1.64 },
  { x: 4.65, year: '2024', note: 'SEE CEILING', color: '#24404e', bar: 2.27 },
];
const CANVAS_W = 0.98, CANVAS_H = 2.42, CANVAS_Y = 1.13, CANVAS_FRONT = -13.955;
/** Felt on stretchers between two black battens. The front stands far enough off the wall not to count as part of it. */
const CANVAS_SOLIDS: SolidDef[] = CANVASES.flatMap(({ x, color }) => [
  box([x, BAL_F + CANVAS_Y + CANVAS_H / 2, (CANVAS_FRONT - 14) / 2], [CANVAS_W, CANVAS_H, CANVAS_FRONT + 14], 'wall', { ...NC, finish: { name: 'carpetPlush', tint: color, scale: 0.5 } }),
  ...[-0.018, CANVAS_H + 0.018].map((y) => box([x, BAL_F + CANVAS_Y + y, -13.965], [CANVAS_W + 0.07, 0.036, 0.07], 'wall', { ...NC, finish: BLACK_SHEET })),
]);
/** Tailored back panels of the two sofas that turn their backs to the hall: [x, width, face of the panel (z), colour]. */
const SOFA_BACKS: Array<[number, number, number, string]> = [[-3.6, 2.06, 1.963, '#6f6540'], [4.0, 1.72, 2.163, '#53321f']];
const SOFA_BACK_SOLIDS: SolidDef[] = SOFA_BACKS.map(([x, w, z, tint]) => box([x, 0.475, z + 0.01], [w, 0.5, 0.02], 'wall', { ...NC, finish: { name: 'carpetPlush', tint, scale: 0.5 } }));
/** What is printed on a canvas; x, y from its lower left corner. */
function print({ x, year, note, bar }: Canvas): ArchShape[] {
  const x0 = x - CANVAS_W / 2, y0 = CANVAS_Y, top = bar > 2 ? 1.86 : 2.08;
  const n = 7, w = CANVAS_W / n;
  const link = (dx: number, dy: number): ArchShape => {
    const r = 0.052, cx = x + dx, cy = y0 + 0.36 + dy;
    return { t: 'line', pts: [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]], closed: true, w: 0.02, r: 0.03, color: CREAM };
  };
  return [
    // levelling staff along the left edge
    ...Array.from({ length: 21 }, (_, i): ArchShape => ({ t: 'rect', x: x0, y: y0 + 0.15 + i * 0.1 - 0.006, w: i % 5 === 0 ? 0.13 : 0.07, h: 0.012, color: CREAM })),
    lettering(year, 0.215, CREAM, { x, y: y0 + top, align: 'c', weight: 0.21 }),
    lettering(note, 0.062, CREAM, { x, y: y0 + top - 0.12, align: 'c', weight: 0.18, track: 0.3 }),
    link(-0.026, 0.026), link(0.026, -0.026),
    lettering('BEST SEEN FROM BELOW', 0.044, CREAM, { x, y: y0 + 0.17, align: 'c', weight: 0.17, track: 0.24 }),
    // the bar itself, across the whole width
    { t: 'rect', x: x0, y: y0 + bar - 0.045, w: CANVAS_W, h: 0.09, color: CREAM },
    ...[0, 2, 4, 6].map((i): ArchShape => ({ t: 'rect', x: x0 + i * w, y: y0 + bar - 0.045, w, h: 0.09, color: RED })),
  ];
}

/** The stripes of the bar along the edge of a ledge: fields of 1 m between x0 and x1, red at both ends. */
const ledgeStripes = (x0: number, x1: number, y: number, h: number): ArchShape[] => {
  const n = 2 * Math.floor((x1 - x0) / 2) + 1, w = (x1 - x0) / n;
  return Array.from({ length: (n + 1) / 2 }, (_, i): ArchShape => ({ t: 'rect', x: x0 + 2 * i * w, y, w, h, color: RED }));
};
/** … and a hand's breadth of them on top of it, where one lands: the edge is there before the jump is. */
const lip = (floor: number, edge: number): ArchDef[] => new ArchRoom([-8, floor, edge - 0.3, 8, floor + 2, edge]).paint('floor', [0, 0], [
  { t: 'rect', x: -8, y: -edge, w: 16, h: 0.075, color: CREAM },
  ...ledgeStripes(-8, 8, -edge, 0.075),
], { wear: 0 });
/** Where the stairs were before the budget: every tread left its shape in the whitewash. */
const STAIR_SCAR = Array.from({ length: 12 }, (_, i) => {
  const top = 0.183 * (i + 1), z = 0.55 - 0.36 * i;
  return RH.wall('w', { kind: 'field', finish: { name: 'brick', tint: '#e8cdbc' }, s: [z - 0.36, z], y: [Math.max(0.12, top - 0.52), top] });
});

/** What is left around them: the painter's line along the treads, the plugs of the handrail, and a date. */
const STAIR_PAINT = [
  RH.paint('w', [0, 0], [{
    t: 'line', w: 0.03, color: '#d8c493',
    pts: [[-0.55, 0.12], ...Array.from({ length: 12 }, (_, i) => [[-0.55 + 0.36 * i, 0.183 * (i + 1)], [-0.19 + 0.36 * i, 0.183 * (i + 1)]] as [number, number][]).flat(), [3.77, 1.68]],
  }], { mode: 'surface', wear: 0.3 }),
  RH.paint('w', [0, 0], [
    { t: 'line', w: 0.022, color: '#a79f90', pts: [[-0.37, 1.08], [3.59, 3.09]], dash: [0.5, 0.09] },
    ...Array.from({ length: 6 }, (_, i): ArchShape[] => [0, 0.075].map((d): ArchShape => ({ t: 'circle', x: -0.2 + 0.72 * i, y: 1.1 + 0.366 * i - d, r: 0.016, color: '#6f6a60' }))).flat(),
    lettering('STAIRS, 1954 TO Q3', 0.115, INK, { x: 1.98, y: 1.86, turn: 27, weight: 0.18 }),
  ], { mode: 'surface', wear: 0 }),
];

const ghostTrack = wallTrack(RH, 'w', { from: -3.7, to: 0.4, n: 3, h: 5.3, off: 2.3, drop: 1.15 });
/** One lamp for every canvas, south of the roof light. */
const canvasTracks = [-3.3, 3.3].map((x) => wallTrack(RH, 'n', { from: x - 2.025, to: x + 2.025, n: 3, h: 8.0, off: 2.05, drop: 0.1 }));
/** Down the red brick from close by: the light has to graze it, or the joints disappear. */
const brickTrack = wallTrack(new ArchRoom([-8, MEZ_F, BAL_Z, 8, H, MEZ_Z]), 'n', { from: -7.6, to: 7.6, n: 7, h: 0.95, off: 0.95, drop: 0.32 });

/**
 * Sixty years of lime on the long walls: a thick coat, broken off along the bricks at corners, sills and edges. So the worn bricks
 * stand in groups with calm wall between them. One field of it, from / to along the wall (reader's coordinates) and above the floor;
 * its border steps by courses, up to `deep` bricks inwards.
 */
function limeField(x0: number, x1: number, y0: number, y1: number, seed: number, deep = 7): Vec2[] {
  let q = seed * 7919;
  const pick = (n: number): number => { q = (q * 16807) % 2147483647; return q % n; };
  const COURSE = 0.076, HEADER = 0.12;
  /** Steps along one side: [from, to, depth]. The first and the last are long enough for the depth of their neighbours. */
  const side = (a: number, b: number, unit: number): Array<[number, number, number]> => {
    const out: Array<[number, number, number]> = [];
    for (let t = a, d = -1; t < b - 1e-6;) {
      const w = unit * (t === a ? deep + 1 : 1 + pick(5));
      const next = b - t - w < unit * (deep + 1) ? b : t + w;
      // big bites with small steps in them
      let e = Math.round(deep * (0.42 + 0.3 * Math.sin(t * 1.9 + seed) + 0.16 * Math.sin(t * 5.3 + 2 * seed))) + pick(3) - 1;
      e = Math.max(0, Math.min(deep, e === d ? e + 1 : e));
      out.push([t, next, e]);
      t = next; d = e;
    }
    return out;
  };
  const low = side(x0, x1, HEADER), right = side(y0, y1, COURSE), top = side(x0, x1, HEADER), left = side(y0, y1, COURSE);
  const end = (l: Array<[number, number, number]>): number => l[l.length - 1][2];
  const xl = (e: number): number => x0 + e * HEADER, xr = (e: number): number => x1 - e * HEADER;
  const yl = (e: number): number => y0 + e * COURSE, yt = (e: number): number => y1 - e * COURSE;
  return [
    [xl(left[0][2]), yl(low[0][2])],
    ...low.slice(1).flatMap(([a, , e], i): Vec2[] => [[a, yl(low[i][2])], [a, yl(e)]]),
    [xr(right[0][2]), yl(end(low))],
    ...right.slice(1).flatMap(([a, , e], i): Vec2[] => [[xr(right[i][2]), a], [xr(e), a]]),
    [xr(end(right)), yt(end(top))],
    ...top.slice(1).reverse().flatMap(([a, , e], i): Vec2[] => [[a, yt(e)], [a, yt(top[top.length - 2 - i][2])]]),
    [xl(end(left)), yt(top[0][2])],
    ...left.slice(1).reverse().flatMap(([a, , e], i): Vec2[] => [[xl(e), a], [xl(left[left.length - 2 - i][2]), a]]),
  ];
}
/** The broken edge first, then the coats: where two of them overlap there is no seam. */
const lime = (on: 's' | 'w', fields: Vec2[][]): ArchDef[] => RH.paint(on, [0, 0], [
  fields.map((pts): ArchShape => ({ t: 'line', pts, closed: true, w: 0.035, color: '#b3a591', mat: 'limewash#ffffff' })),
  fields.map((pts): ArchShape => ({ t: 'poly', pts, color: '#ebe2d2', mat: 'limewash#ffffff' })),
], { wear: 0.3 });
const LIME_COAT = [
  // behind the olive tree, behind the lettering, over the store
  lime('w', [limeField(-5.95, -3.95, 1.3, 9.2, 3, 4), limeField(-0.2, 4.0, 2.75, 9.25, 5), limeField(4.75, 13.8, 5.75, 9.25, 7)]),
  // left and right of the window over the way in, and under it
  lime('s', [limeField(-7.8, -4.5, 1.3, 9.2, 11), limeField(4.5, 7.8, 1.3, 9.2, 13), limeField(-5.2, 5.2, 1.35, 3.72, 17)]),
];

const SHELL_ARCH: ArchDef[] = arch(
  RH.skin({ floor: HERRINGBONE, walls: WHITE_BRICK, ceiling: { name: 'beadboard', tint: '#cfcabd' } }),
  LIME_COAT,
  // windows: red brick heads and quoins, black steel bars
  RH.wall('ews', { kind: 'surround', style: 'brick', to: 'windows' }),
  RH.wall('w', { kind: 'glazing', mat: BARS, cols: 4, rows: 8, bar: 0.045, tints: film(4, 8) }),
  ([[2.65, 5, 8], [-2.2, 4, 8], [-6.6, 4, 6], [-10.15, 2, 6]] as const).map(([at, cols, rows]) => RH.wall('e', { kind: 'glazing', mat: BARS, at, cols, rows, bar: 0.045, tints: film(cols, rows) })),
  RH.wall('s', { kind: 'glazing', mat: BARS, cols: 11, rows: 5, bar: 0.05, tints: film(11, 5) }),
  RH.wall('es', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2a2f31' }),
  RH.wall('w', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2a2f31' }),
  // machine green to the height of the sills, as in every workshop of the time
  RH.wall('esw', { kind: 'field', finish: { name: 'brickWhite', tint: '#75998a' }, y: [0, 1.04] }, { kind: 'moulding', profile: 'line', mat: BLACK, at: 1.03 }),
  // posts under the trusses
  RH.wall('w', { kind: 'piers', style: 'steelH', mat: BLACK, at: [4.75], w: 0.24, d: 0.03 }),
  RH.wall('e', { kind: 'piers', style: 'steelH', mat: BLACK, at: [4.75, -8.75], w: 0.24, d: 0.03 }),
  RH.wall('w', { kind: 'piers', style: 'steelH', mat: BLACK, at: [-9.6], y: [2.3, 8.3], w: 0.24, d: 0.03 }),
  // roof
  RH.top({ kind: 'trusses', type: 'queen', mat: 'oak#94795f', span: 'x', at: [4.75, 0, -4.4, -8.8], h: 1.0, drop: 0.1, size: 0.19, steel: BLACK }),
  RH.top({ kind: 'beams', mat: 'oak#ac9072', along: 'z', every: 1.6, w: 0.11, h: 0.18 }),
  RH.part(-5.3, -8.8, -4.0, -4.4).top({ kind: 'beams', mat: 'paint#33393c', along: 'z', at: [LIFT.x], w: 0.16, h: 0.22, drop: 1.1, type: 'steelI' }),
  // the beam the two posts of the balcony carry
  RH.top({ kind: 'beams', mat: 'paint#33393c', along: 'x', at: [BAL_Z + 0.06], w: 0.24, h: 0.3, type: 'steelI' }),
  run('duct', [[-6.35, 7.9, 5.95], [-6.35, 7.9, -13.95]], { r: 0.25, hang: H, outlets: 3.7, mat: 'steel' }),
  run('pipe', [[7.86, 8.12, 5.95], [7.86, 8.12, -13.95]], { n: 2, r: 0.045, mats: ['paint#33594b', 'paint#b9b2a2'], band: '#efe5cf' }),
  // festoon lights across the hall
  run('festoon', [[7.7, 7.55, 5.6], [-7.2, 7.5, 0.0], [7.2, 7.5, -4.2]], { bulbs: 0.7, sag: 0.8, glow: { flux: 1.8 } }),
  run('festoon', [[-7.2, 7.75, -4.7], [5.1, 7.6, -11.2]], { bulbs: 0.7, sag: 0.9, glow: { flux: 1.8 } }),
  run('festoon', [[7.2, 7.75, -4.7], [-5.1, 7.6, -11.2]], { bulbs: 0.7, sag: 0.9, glow: { flux: 1.8 } }),
  // west wall: what the building was, and what it is now
  STAIR_SCAR, STAIR_PAINT,
  SOFA_BACKS.map(([x, w, z]) => new ArchRoom([x - w / 2, 0, MEZ_Z, x + w / 2, H, z]).paint('s', [0, 0], [lettering('NOT A STEP', 0.115, CREAM, { x: -x, y: 0.42, align: 'c', weight: 0.2, track: 0.3 })], { wear: 0 })),
  RH.paint('w', [-1.78, 0], [
    lettering('PARALLAX + PARTNERS', 0.24, INK, { align: 'c', y: 6.72, weight: 0.17, track: 0.3 }),
    lettering('STANDARDS', 0.63, INK, { align: 'c', y: 5.75, weight: 0.2 }),
    lettering('RAISED', 1.0, RED, { align: 'c', y: 4.42, weight: 0.22 }),
    lettering('WHILE YOU WAIT', 0.4, INK, { align: 'c', y: 3.72, weight: 0.18 }),
  ], { wear: 0.3 }),
  // the run-up: the old goods track from the door to the ledge, smoked boards between two rails, a mark every two metres
  RH.add({ kind: 'floor', finish: { ...PLANK_DK, tint: '#6f5a47', turn: 90 }, rects: [[-0.62, MEZ_Z, 0.62, 4.62]] }),
  RH.paint('floor', [0, 0], [-1, 1].flatMap((k): ArchShape[] => [
    { t: 'rect', x: k * 0.62 - 0.052, y: -4.62, w: 0.104, h: 9.62, color: '#15181a' },
    { t: 'rect', x: k * 0.62 - 0.03, y: -4.62, w: 0.06, h: 9.62, color: '#80878b', mat: 'metal' },
  ]), { wear: 0 }),
  RH.paint('floor', [0, 0], [2, 4, 6, 8].flatMap((m): ArchShape[] => [
    { t: 'rect', x: -0.5, y: 5 - m - 0.03, w: 1.0, h: 0.06, color: CREAM },
    lettering(`${m} M`, 0.34, CREAM, { align: 'c', x: 0, y: 5 - m + 0.14, weight: 0.19 }),
  ]), { wear: 0 }),
  RH.add({ kind: 'floorItem', type: 'mat', at: [[0, 5.2, 2.6, 1.1]] }),
  ghostTrack, canvasTracks, brickTrack,
);

const LEDGE_ARCH: ArchDef[] = arch(
  // first ledge: ribbed oak, one plain bay with the height painted on it, the old bar along the edge
  FACE_1.wall('n', { kind: 'field', finish: { name: 'plaster', tint: CREAM } }),
  ...([[-8, 2.86], [4.5, 8]] as const).map(([a, b]) => FACE_1.wall('n', { kind: 'field', finish: { name: 'plaster', tint: '#3a2b20' }, s: [a, b], y: [0.05, 1.925] })),
  FACE_1.wall('n', { kind: 'slats', mat: OAK, pitch: 0.105, width: 0.066, depth: 0.028, s: [-8, 2.86], y: [0.16, 1.9], back: 'oak#6b4c33' }),
  FACE_1.wall('n', { kind: 'slats', mat: OAK, pitch: 0.105, width: 0.066, depth: 0.028, s: [4.5, 8], y: [0.16, 1.9], back: 'oak#6b4c33' }),
  FACE_1.wall('n', { kind: 'piers', style: 'flat', mat: OAK_DK, at: [2.9, 4.46], y: [0, 1.93], w: 0.1, d: 0.03, base: false, capital: false }),
  FACE_1.wall('n', { kind: 'moulding', profile: 'skirtSteel', mat: BLACK }),
  FACE_1.wall('n', { kind: 'moulding', profile: 'line', mat: BLACK, at: 1.905 }),
  FACE_1.paint('n', [0, 0], [...ledgeStripes(-8, 8, 1.93, 0.27), ...rule(3.68)], { wear: 0 }),
  lip(MEZ + 0.008, MEZ_Z),
  // second ledge: old red brick under a steel edge
  FACE_2.wall('n', { kind: 'field', finish: { name: 'brick', tint: '#ffeee2' } }),
  // where stairs went up once, bricked up with whatever was left on the pallet
  FACE_2.wall('n', { kind: 'field', finish: { name: 'brick', tint: '#c7a99b', scale: 0.86 }, s: [-7.4, -6.05], y: [0, 2.3] }),
  FACE_2.wall('n', { kind: 'field', finish: { name: 'plaster', tint: '#6d675f' }, s: [-7.62, -5.83], y: [2.3, 2.5] }),
  FACE_2.paint('n', [-6.725, 0], [lettering('STAIR B', 0.25, CREAM, { align: 'c', y: 1.5, weight: 0.19, style: 'stencil' })], { mode: 'surface', wear: 0.3 }),
  FACE_2.paint('n', [-6.725, 0], [lettering('PENDING SINCE 1954', 0.083, CREAM, { align: 'c', y: 1.31, weight: 0.18 })], { mode: 'surface', wear: 0 }),
  FACE_2.wall('n', { kind: 'field', finish: { name: 'plaster', tint: CREAM }, y: [3.1, 3.38] }),
  FACE_2.wall('n', { kind: 'moulding', profile: 'skirtSteel', mat: BLACK }),
  FACE_2.paint('n', [0, 0], ledgeStripes(-8, 8, 3.1, 0.28), { wear: 0 }),
  lip(BAL + 0.008, BAL_Z),
  // hidden light under the steel edge, grazing the brick
  new ArchRoom([-8, MEZ_F, BAL_Z, 8, BAL - 0.3, MEZ_Z]).wall('n', { kind: 'cove', mat: BLACK, up: false, drop: 0.12, out: 0.12, glow: { color: '#ffdfb4', flux: 26 } }),
  // what the two posts are for (and lettering from edge to edge keeps the automatic guard rails off their corners)
  new ArchRoom([-8, MEZ_F, BAL_Z + 0.12, 8, H, MEZ_Z]).paint('n', [0, 0], [
    lettering('LOAD-BEARING', 0.05, CREAM, { x: -5.2, y: 1.056, align: 'c', weight: 0.19 }),
    lettering('ALSO BEARING', 0.05, CREAM, { x: 5.2, y: 1.056, align: 'c', weight: 0.19 }),
    ...[-5.2, 5.2].flatMap((x): ArchShape[] => [1.0, 1.148].map((y): ArchShape => ({ t: 'rect', x: x - 0.25, y, w: 0.5, h: 0.014, color: CREAM }))),
  ], { wear: 0 }),
  new ArchRoom([-8, BAL_F, -14, 8, H, BAL_Z]).paint('s', [0, 0], [-5.2, 5.2].flatMap((x): ArchShape[] => [
    lettering('OTHER SIDE', 0.05, CREAM, { x: -x, y: 1.056, align: 'c', weight: 0.19 }),
    ...[1.0, 1.148].map((y): ArchShape => ({ t: 'rect', x: -x - 0.25, y, w: 0.5, h: 0.014, color: CREAM })),
  ]), { wear: 0 }),
  // how far it is, for those who still think one box will do
  FACE_2.paint('n', [3.52, 0], [
    { t: 'line', pts: [[0, 0.25], [0, 2.75]], w: 0.045, color: CREAM },
    { t: 'poly', pts: [[-0.13, 2.68], [0.13, 2.68], [0, 2.92]], color: CREAM },
    { t: 'poly', pts: [[-0.13, 0.36], [0, 0.12], [0.13, 0.36]], color: CREAM },
    { t: 'text', text: '3.4 M', h: 0.3, x: 0.21, y: 1.2, color: CREAM, weight: 0.2 },
  ], { mode: 'surface', wear: 0.1 }),
);

const UPSTAIRS_ARCH: ArchDef[] = arch(
  // coffee corner: tiles underfoot, zellige under the window
  RM.add({ kind: 'floor', finish: { name: 'checker', tint: BOTTLE, scale: 0.75 }, rects: [[2.5, -7.3, 8, MEZ_Z - 0.3]], edge: BRASS }),
  RM.wall('e', { kind: 'field', finish: { name: 'zellige', tint: '#2f6b58' }, s: [-8.55, -4.9], y: [0.12, 0.9] }, { kind: 'moulding', profile: 'ledge', mat: OAK, s: [-8.55, -4.9], at: 0.9 }),
  // the same marks as downstairs: how far it is to the next ledge
  RM.paint('floor', [0, 0], [2, 4].flatMap((m): ArchShape[] => [
    { t: 'rect', x: -2.6, y: 11.4 - m - 0.03, w: 4.4, h: 0.06, color: CREAM },
    lettering(`${m} M`, 0.34, CREAM, { align: 'l', x: -2.6, y: 11.4 - m + 0.13, weight: 0.19 }),
  ]), { wear: 0 }),
  // the store: a green door in a steel frame, big enough letters to be read from the landing
  RM.wall('w', { kind: 'field', finish: { name: 'plaster', tint: BOTTLE }, s: [-9.49, -5.35], y: [0, 3.3] }),
  RM.wall('w', { kind: 'field', finish: { name: 'zellige', tint: '#2f6b58' }, s: [-9.49, -5.35], y: [0, 1.05] }, { kind: 'moulding', profile: 'line', mat: BLACK, s: [-9.49, -5.35], at: 1.04 }, { kind: 'moulding', profile: 'line', mat: BLACK, s: [-9.49, -5.35], at: 3.28 }),
  RM.paint('w', [0, 0], [
    { t: 'poly', color: CREAM, pts: [[5.5, 2.68], [7.0, 2.68], [7.0, 2.58], [7.38, 2.895], [7.0, 3.21], [7.0, 3.11], [5.5, 3.11]] },
    lettering('STEP ON IT', 0.19, BOTTLE, { x: 6.27, y: 2.8, align: 'c', weight: 0.21 }),
  ], { wear: 0 }),
  RM.wall('w', { kind: 'surround', style: 'steel', mat: BLACK, to: 'doors', w: 0.095 }),
  RM.wall('ew', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2a2f31' }),
  // the car of the lift stands free: riveted plate with a brass edge, and the letter of the floor
  ...([['e', -13.04], ['w', 13.04]] as const).flatMap(([side, x]) => {
    const flank = new ArchRoom(side === 'e' ? [-8, BAL_F, -14, -CAR_X, H, -11.7] : [CAR_X, BAL_F, -14, 8, H, -11.7]);
    return [
      flank.wall(side, { kind: 'field', finish: PLATE, s: [-13.98, -12.1], y: [0, 3.22], edge: BRASS }),
      flank.paint(side, [0, 0], [
        lettering('C', 1.05, CREAM, { x, y: 1.5, align: 'c', weight: 0.2 }),
        lettering('AS IN CEILING', 0.1, CREAM, { x, y: 1.24, align: 'c', weight: 0.18, track: 0.26 }),
      ], { wear: 0 }),
    ];
  }),
  // a pale panel on its back wall: from the ground floor the open door has to be a light, not a hole
  new ArchRoom([-0.79, BAL_F, CAR_BACK, 0.79, BAL_F + 2.6, -12.1]).paint('n', [0, 0], [
    { t: 'poly', color: '#1f7a74', pts: [[-0.1, 1.36], [0.1, 1.36], [0.1, 1.72], [0.27, 1.72], [0, 2.03], [-0.27, 1.72], [-0.1, 1.72]] },
    lettering('GOING UP', 0.105, INK, { x: 0, y: 1.17, align: 'c', weight: 0.2, track: 0.26 }),
  ], { wear: 0 }),
  new ArchRoom([-8, BAL_F, CANVAS_FRONT, 8, H, BAL_Z]).paint('n', [0, 0], CANVASES.map(print), { wear: 0 }),
  // executive level: walnut wainscot and a red carpet
  RB.wall('n', { kind: 'panelling', mat: WALNUT, style: 'raised', y: [0, 1.05], pitch: 0.9, bead: 'paint#7a5c34', cap: WALNUT }),
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#571f24' }, rects: [[-1.0, -12.0, 1.0, BAL_Z - 0.3]], edge: 'paint#241c1c' }),
);

const CLOSET_ARCH: ArchDef[] = arch(
  RK.skin({ floor: { name: 'checker', tint: BOTTLE, scale: 0.75 }, walls: { name: 'plaster', tint: '#eadfc8' }, ceiling: { name: 'beadboard', tint: '#dfd5c0' } }),
  RK.top({ kind: 'beams', mat: 'oak#ac9072', along: 'x', every: 0.8, w: 0.07, h: 0.12 }),
  RK.wall('nse', { kind: 'field', finish: { name: 'beadboard', tint: '#3d6655' }, y: [0, 1.35] }, { kind: 'moulding', profile: 'dadoRail', mat: 'paint#2b4a3d', at: 1.34 }, { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2b4a3d' }),
  RK.wall('e', { kind: 'surround', style: 'steel', mat: BLACK, to: 'doors', w: 0.095 }),
  RK.pendants('dome', [[-9.75, -8.3]], { size: 0.5, drop: 0.62, mat: 'gloss#33594b', glow: { flux: 95, color: '#ffdfb0' } }),
);

const VISUAL: VisualDef = {
  zones: [
    { min: [-8, 0, -14], max: [8, H, 6] },
    { min: [CLOSET.x0, MEZ_F, CLOSET.z0], max: [CLOSET.x1, MEZ_F + CLOSET.height, CLOSET.z1] },
  ],
  // east-south-east: over the trophies onto the box and the face behind it, over the bar onto the staircase zone
  sun: { azimuth: 66, elevation: 34, intensity: 7.5, color: '#ffeacb' },
  sky: 1.6,
  exposure: 1.26,
  volumetric: 0.5,
  grade: { contrast: 0.8, vignette: 0.5, adapt: 0.55, warmth: 0.04, dust: 1 },
  arch: arch(SHELL_ARCH, LEDGE_ARCH, UPSTAIRS_ARCH, CLOSET_ARCH),
  lights: [
    ...spotLights(ghostTrack, { intensity: 46, angle: 26 }),
    ...canvasTracks.flatMap((t) => spotLights(t, { intensity: 36, angle: 21, profile: 'scallop' })),
    ...spotLights(brickTrack, { intensity: 120, angle: 24 }),
    // globes: the light starts a hand below the glass
    ...GLOBES.map(([x, y, z, d]): BakedLightDef => ({ kind: 'point', pos: [x, y - 0.3, z], color: '#ffd9a8', intensity: 1.2 + 1.6 * d, radius: 0.12 })),
    // the only thing to pick up down here
    aimed([3.1, 8.1, 1.9], [2.2, 0.35, -1.4], 70, 8),
    // Every lamp from here on hangs a good step away from the trusses: closer, its spill burns a spot into the timber, and
    // the roof answers with clouds of soot.
    // the signs on the first ledge
    ...[-4.4, 0, 5.75].map((x) => aimed([x * 0.8, 7.7, 1.0], [x, 1.1, MEZ_Z], 70, 11)),
    // staircase zone upstairs
    aimed([-0.9, 7.7, -7.7], [-1.0, MEZ_F + 0.6, BAL_Z + 0.6], 130, 30),
    aimed([-0.6, 7.7, -5.7], [-1.7, MEZ_F, -8.4], 100, 34, { profile: 'flood' }),
    // the front of the bar
    aimed([4.6, 7.7, -9.9], [4.6, MEZ_F + 0.3, -6.1], 125, 18),
    // the plate and the door of the store
    aimed([-5.6, 7.7, -9.7], [-6.6, MEZ_F, BADGE[1]], 220, 15),
    aimed([-4.6, 8.1, -6.4], [-8, MEZ_F + 2.3, -6.5], 60, 18),
    // the desk on its way up, the way in, the lift
    aimed([-2.2, 7.8, -5.6], [LIFT.x, LIFT.y + 0.7, LIFT.z], 90, 20),
    aimed([0, 7.7, 1.1], [0, 1.9, 6], 80, 14),
    ...[-1.7, 1.7].map((x) => aimed([x, 8.6, -9.9], [x * 0.35, BAL_F + 1.2, -12.2], 34, 24)),
    // … into its open door, and a pool on the carpet before it: the end of the climb is the brightest place
    aimed([0, 8.2, -9.9], [0, BAL_F + 1.3, -13.6], 85, 13, { beam: 0.4 }),
    aimed([0, 9.0, -11.0], [0, BAL_F, -11.95], 44, 17),
    // the bar itself
    ...[-5.2, -1.8, 1.8, 5.2].map((x) => aimed([x, 8.2, -1.7], [x, 7.05, MAST_Z], 44, 32, { radius: 0.45 })),
    // winding gear and counterweight at the feet of the masts, trophies
    aimed([-5.0, 7.7, -1.4], [-7.4, 1.0, MAST_Z], 200, 13),
    aimed([5.3, 7.7, -1.4], [7.4, 0.9, MAST_Z], 200, 13),
    // (the trophies from far away and low, or the top of their case would keep the light to itself)
    aimed([-1.2, 6.6, 0.7], [7.85, 0.95, 0], 430, 5.5),
    // what the floor would throw up to the roof if it were not so dark: one wide soft field, far below, so that the webs of
    // the trusses draw no shadows on the boards
    { kind: 'rect', pos: [0, 5.3, -1.6], dir: [0, 1, 0], right: [1, 0, 0], size: [9, 12], color: '#f3f1ec', intensity: 0.55 },
    // closet: the props in a pool of light
    { kind: 'spot', pos: [-9.7, MEZ_F + 2.62, -8.6], dir: [-0.15, -1, -0.25], color: '#ffdcae', intensity: 40, angle: 40, penumbra: 0.8, profile: 'spot', beam: 0.3 },
    { kind: 'spot', pos: [-9.75, MEZ_F + 1.95, -8.3], dir: [0, 1, 0], color: '#ffe6c4', intensity: 11, angle: 80, penumbra: 0.9, profile: 'flood', beam: 0 },
  ],
};

// ───────────────────────────── level ─────────────────────────────

export const level: LevelDef = {
  id: 'sc-102',
  order: 2,
  ticket: 'SC-102',
  title: { en: 'Raising the Bar', ko: '기준 상향' },
  objective: {
    en: 'Climb to the executive balcony and take the NEXT SPRINT elevator. Big boxes make good stairs.',
    ko: '임원층 발코니까지 올라가 NEXT SPRINT 엘리베이터를 타세요. 큰 상자는 훌륭한 계단이 됩니다.',
  },
  spawn: { pos: [0, 0, 4.6], yaw: 0 },
  lighting: 'office',
  parSeconds: 150,
  solids: [
    ...room(HALL),
    ...wall(WEST_A, WEST_B, { height: H, openings: [CLOSET_DOOR] }),

    // ── Mezzanine ──
    // The face of each ledge is ONE box (no horizontal seams): the character controller used to treat
    // a seam on a vertical face as ground at the jump apex (double jump; fixed in the engine since,
    // kept as defence in depth). The deck starts 0.3 m behind the edge for the same reason;
    // the edge strip is a steel nosing.
    platform(-8, -14, 8, MEZ_Z, MEZ, { material: 'wall' }),
    boxFromTo([-8, MEZ, -14], [8, MEZ_F, MEZ_Z - 0.3], 'wall', { finish: { py: PLANK_DK } }),
    box([0, MEZ + 0.004, MEZ_Z - 0.15], [16, 0.008, 0.3], 'wall', { ...NC, finish: PLATE }),
    // Props may not cross the mezzanine edge (player walks through) — see header. The slab is
    // 1.25 m deep, reaching out over the ground floor: a player standing on the very lip (the capsule
    // can overhang ~0.2 m) or hopping on the step box has their EYE inside it, so they can't reach
    // down past it and haul the ground box up onto the mezzanine (which could strand it there).
    boxFromTo([-8, MEZ, MEZ_Z - 0.05], [8, H, MEZ_Z + EDGE_GUARD], 'glass', { layer: 'propsOnly', visible: false }),

    // ── Executive balcony ──
    platform(-8, -14, 8, BAL_Z, BAL, { bottom: MEZ_F, material: 'wall' }),
    boxFromTo([-8, BAL, -14], [8, BAL_F, BAL_Z - 0.3], 'wall', { finish: { py: PLANK } }),
    box([0, BAL + 0.004, BAL_Z - 0.15], [16, 0.008, 0.3], 'wall', { ...NC, finish: PLATE }),
    // a lid on the light under the edge, for those who look down from here
    box([0, BAL - 0.29, BAL_Z + 0.063], [16, 0.008, 0.126], 'wall', { ...NC, finish: BLACK_SHEET }),
    // splice plates where the posts meet their beam
    ...[-5.2, 5.2].map((x) => box([x, H - 0.17, BAL_Z + 0.19], [0.74, 0.24, 0.016], 'wall', { ...NC, finish: BLACK_SHEET })),
    // flanks of the lift, from the wall to its portal
    ...[-1, 1].map((k) => box([k * (CAR_X - 0.005), BAL_F + 1.61, -13.04], [0.01, 3.22, 1.88], 'wall', { ...NC, finish: PLATE })),
    box([0, BAL_F + 1.58, CAR_BACK - 0.006], [1.18, 1.06, 0.012], 'wall', { ...NC, finish: { name: 'plaster', tint: '#efe6d4' } }),
    ...CANVAS_SOLIDS,
    box([0, (BAL + H) / 2, BAL_Z], [16, H - BAL, 0.1], 'glass', { layer: 'propsOnly', visible: false }),
    // Pilasters framing the balcony (flush with its face, full height: no ledges to climb).
    box([-5.2, (MEZ_F + H) / 2, BAL_Z + 0.06], [0.5, H - MEZ_F, 0.12], 'wall', { finish: 'rivetSteel' }),
    box([5.2, (MEZ_F + H) / 2, BAL_Z + 0.06], [0.5, H - MEZ_F, 0.12], 'wall', { finish: 'rivetSteel' }),
    ...hide(plant(-2.6, -13.3, 1.1, BAL_F)),
    ...hide(plant(2.6, -13.3, 1.1, BAL_F)),
    ...hide(plant(-7.3, -13.3, 1.0, BAL_F)),
    ...hide(plant(7.3, -13.3, 1.0, BAL_F)),

    plateCover(BADGE[0], BADGE[1], 1.4, 1.4, MEZ_F),

    // ── Supply closet (behind the west wall at mezzanine level) ──
    ...room(CLOSET),
    // Wall shelving up to the ceiling (no top surface a prop could get stranded on).
    ...hide(SHELVING),

    // ── Ground floor lounge (everything ≥ 3.5 m from the mezzanine face, nothing tall) ──
    ...hide(sofa(-3.6, 2.4, 2.4, 'n')),
    ...hide(sofa(-3.6, 4.9, 2.4, 's')),
    ...hide([TABLE_W]),
    ...SOFA_BACK_SOLIDS,
    ...hide(sofa(4.0, 2.6, 2.0, 'n')),
    ...hide(sofa(4.0, 5.0, 2.0, 's')),
    ...hide([TABLE_E]),
    // Trophy shelf between the east windows; water cooler on the west wall.
    ...hide(TROPHY_SHELF),
    ...hide(COOLER),
    ...hide(plant(-7.3, 5.3, 1.2)),
    ...hide(plant(7.3, 5.3, 1.2)),
    ...hide(plant(7.3, 1.0)),
    ...hide(plant(-7.3, 0.6)),

    // ── Windows (look only: panes on the inner face of the brick) ──
    ...WINDOWS.map(([side, at, width, sill, height]) => pane(HALL, side, at, width, sill, height)),
    ...WINDOW_BACKS,
    // Roof light over the lift: the top of the climb is the brightest place of the hall.
    box([0, H - 0.012, -12.75], [9.2, 0.02, 1.3], 'skyWindow', NC),

    // ── Mezzanine lounge: "THE BAR" along the front edge — knee-high ("Raised annually (by 1 cm)").
    //    Nothing static up here may stand taller than ~0.5 m: the old 1.05 m counter (and a stepped
    //    cabinet / tiered plant) was a free first step, and from it ONE box ×4.7 turned 45° reached a
    //    running jump of the balcony, skipping the two-prop staircase. A raised (1.65 m) bar or a
    //    tall fridge is no better: one box as a step gets you up there, and from that ledge the same
    //    box can be re-grabbed and re-placed as the high step. Plants here collide only as 0.4 m pots.
    ...hide(BAR),
    ...hide(FRIDGE),
    // back plate between the two faces of the bar's neon (the one towards the hall in its middle, the other over a line of text)
    box([4.6, MEZ_F + 2.13, -5.43], [2.3, 0.98, 0.016], 'wall', { ...NC, finish: BLACK_SHEET }),
    // tiled back of the bar (and of the fridge) towards the hall
    box([4.9, MEZ_F + 0.243, -5.345], [4.36, 0.486, 0.02], 'wall', { ...NC, finish: { name: 'zellige', tint: '#2f6b58' } }),
    ...hide(plant(-7.35, -5.6, 0.9, MEZ_F, false)),
    ...hide(plant(1.9, -5.6, 0.9, MEZ_F, false)),
    // Hanging rods for the bar's neon (up to the truss).
    box([3.7, (MEZ_F + 2.61 + H) / 2, -5.42], [0.02, H - MEZ_F - 2.61, 0.02], 'wall', { ...NC, finish: BLACK_SHEET }),
    box([5.5, (MEZ_F + 2.61 + H) / 2, -5.42], [0.02, H - MEZ_F - 2.61, 0.02], 'wall', { ...NC, finish: BLACK_SHEET }),
  ],
  props: [groundBox, cabinet, boxA, die],
  elements: [
    // ── Ground floor ──
    { type: 'sign', pos: [0, 1.06, MEZ_Z + 0.045], rotY: 0, size: [3.3, 1.4], text: {
      en: 'RAISE THE BAR\nThen stand on it.',
      ko: '기준을 높이세요\n그리고 그 위에 올라서세요.',
    }, style: 'poster', finish: 'oak' },
    { type: 'sign', pos: [-4.4, 1.06, MEZ_Z + 0.045], rotY: 0, size: [1.7, 1.3], text: {
      en: 'MEZZANINE ACCESS\nStairs: cancelled (budget)\nLedge: 2.2 m\nYour jump: ≈ 1.2 m\nThe box: 0.5 m\nDo the maths.',
      ko: '중층 출입 안내\n계단: 예산 문제로 취소\n중층 높이: 2.2m\n점프: 약 1.2m\n상자: 0.5m\n계산은 알아서.',
    }, style: 'memo' },
    { type: 'sign', pos: [5.75, 1.06, MEZ_Z + 0.045], rotY: 0, size: [1.6, 0.95], text: {
      en: '[teal]MEZZANINE\nNo deliveries.\nProps stay on their floor.\n— Facilities',
      ko: '[teal]중층 안내\n택배 반입 금지.\n물건은 각자 층에 둡니다.\n— 시설관리팀',
    }, style: 'memo' },
    wallSign(HALL, 'e', 0.0, 2.72, [0.95, 1.35], { en: 'CAREER LADDER\nNow with fewer rungs.', ko: '커리어 사다리\n이제 칸 수가 더 적어졌습니다.' }, 'poster'),
    { type: 'hint', pos: [0, 1, 3.4], size: [6, 2, 3], text: {
      en: 'Big boxes are platforms. You can jump about 1.2 m.',
      ko: '큰 상자는 발판이 됩니다. 점프는 1.2m 정도예요.',
    } },
    { type: 'light', pos: [-3.6, 3.2, 3.6], color: '#ffe2bd', intensity: 7, distance: 11 },
    // Warm pool under the east lounge's globes (mirrors the west one).
    { type: 'light', pos: [4.0, 3.2, 3.8], color: '#ffe2bd', intensity: 6, distance: 10 },
    ...THE_BAR_DECOR,
    ...PROMOTION_DECOR,
    ...GLOBE_DECOR,
    ...GROUND_DECOR,

    // ── Mezzanine ──
    plate('pBadge', 'badge', BADGE[0], BADGE[1], 60, { y: MEZ_F, size: [1.4, 1.4], acceptsPlayer: true }),
    doorInWall(WEST_A, WEST_B, CLOSET_DOOR, { id: 'closet', requires: ['badge'], latch: true, y: MEZ_F }),
    { type: 'sign', pos: [-7.98, MEZ + 2.0, -6.3], rotY: 90, size: [1.5, 1.0], text: {
      en: 'SUPPLY CLOSET\nBadge reader broken.\nPlease stand\non the plate.',
      ko: '비품실\n출입 리더기 고장.\n발판 위에\n서 주세요.',
    }, style: 'memo' },
    { type: 'sign', pos: [-7.98, MEZ + 2.95, -8.25], rotY: 90, size: [1.5, 0.34], text: { en: 'SUPPLIES', ko: '비품실' }, style: 'label', finish: 'enamel' },
    { type: 'sign', pos: [4.6, MEZ_F + 2.13, -5.4], rotY: 0, size: [2.2, 0.62], text: { en: '[amber]THE BAR', ko: '[amber]THE BAR' }, style: 'neon' },
    { type: 'sign', pos: [4.6, MEZ_F + 0.25, -5.332], rotY: 0, size: [2.5, 0.26], text: { en: 'LOW BAR. HIGH STANDARDS.', ko: '바는 낮게, 기준은 높게.' }, style: 'label', finish: 'brass', mount: 'screws', tint: '#c9a46c' },
    // … and for those who sit at it or look down from the balcony
    { type: 'sign', pos: [4.6, MEZ_F + 2.3, -5.46], rotY: 180, size: [2.2, 0.62], text: { en: '[amber]THE BAR', ko: '[amber]THE BAR' }, style: 'neon' },
    { type: 'sign', pos: [4.6, MEZ_F + 1.8, -5.46], rotY: 180, size: [2.0, 0.32], text: { en: 'Please mind your knees.', ko: '무릎을 조심하세요.' }, style: 'label', finish: 'painted', tint: '#d8ccb0' },
    { type: 'sign', pos: [1.95, MEZ + 1.5, BAL_Z + 0.025], rotY: 0, size: [2.2, 1.4], text: {
      en: 'EXECUTIVE LEVEL\n3.4 m up.\nOne box won’t do.\nBuild a staircase\nout of deliverables.',
      ko: '임원층\n3.4m 위.\n상자 하나로는 부족합니다.\n산출물로 계단을\n쌓아 올리세요.',
    }, style: 'memo', finish: 'letter', mount: 'tape' },
    { type: 'sign', pos: [0, BAL - 0.72, BAL_Z + 0.03], rotY: 0, size: [2.2, 0.42], text: { en: 'C-SUITE', ko: '임원실' }, style: 'label', finish: 'enamel', mount: 'screws' },
    { type: 'hint', pos: [0, MEZ + 1, -6.2], size: [16, 2, 2.2], text: {
      en: 'Promoted to middle management! The balcony is 3.4 m up — you’ll need more than one box.',
      ko: '중간 관리자로 승진! 발코니는 3.4m 위예요. 상자 하나로는 안 됩니다.',
    } },
    { type: 'light', pos: [3.0, MEZ + 3.0, -7.4], color: '#ffd7a8', intensity: 7, distance: 10 },
    { type: 'light', pos: [-9.8, MEZ + 2.3, -8.25], color: '#ffe2b8', intensity: 4, distance: 6 },
    ...MEZZANINE_DECOR,
    ...CLOSET_DECOR,

    // ── Balcony ──
    exitAt(0, -12.9, 's', BAL_F),
    { type: 'light', pos: [0, BAL_F + 3.0, -12.0], color: '#ffe9cc', intensity: 8, distance: 10 },
    ...BALCONY_DECOR,
  ],
  visual: VISUAL,
};

// ───────────────────────────── solution ─────────────────────────────

/** Where the ground box goes: against the mezzanine face. */
const STEP1: Vec3 = [2.2, 0.6, MEZ_Z + 0.1];

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-arrival' },
  // Ground floor: enlarge the box against the mezzanine face (~1.2 m tall), hop up.
  { op: 'walkTo', to: [2.2, -0.2], tol: 0.1 },
  { op: 'lookAt', target: groundBox.pos },
  { op: 'grab', expect: 'box' },
  { op: 'shot', name: '02-box-held-near' },
  { op: 'lookAt', target: STEP1 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 1.9 },
  { op: 'expect', heldScaleMax: 2.8 },
  { op: 'shot', name: '03-box-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 45 },
  { op: 'shot', name: '04-step-one' },
  { op: 'walkTo', to: [2.2, -3.9], jump: true, tol: 0.25 },
  { op: 'walkTo', to: [2.2, -6.2], jump: true, tol: 0.3 },
  // Mezzanine: badge in, open the supply closet.
  { op: 'expect', signal: 'badge', value: false },
  { op: 'walkTo', to: [BADGE[0], BADGE[1]], tol: 0.2 },
  { op: 'wait', steps: 10 },
  { op: 'expect', signal: 'badge', value: true },
  { op: 'wait', steps: 50 },
  { op: 'shot', name: '05-closet-open' },
  // Cabinet → the tall step against the balcony face (aim level, so it lands at full size).
  { op: 'walkTo', to: [-9.0, -8.7], tol: 0.1 },
  { op: 'lookAt', target: cabinet.pos },
  { op: 'grab', expect: 'cabinet' },
  { op: 'walkTo', to: [-6.0, -8.0], tol: 0.15 },
  { op: 'walkTo', to: [-1.2, -5.6], tol: 0.08 },
  { op: 'lookAt', target: [-1.2, MEZ + 1.25, BAL_Z + 0.1] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.1 },
  { op: 'expect', heldScaleMax: 2.45 },
  { op: 'shot', name: '06-cabinet-held' },
  { op: 'drop' },
  { op: 'wait', steps: 45 },
  // A box → the low step in front of it.
  { op: 'walkTo', to: [-6.0, -8.0] },
  { op: 'walkTo', to: [-8.9, -9.1], tol: 0.1 },
  { op: 'lookAt', target: boxA.pos },
  { op: 'grab', expect: 'boxA' },
  { op: 'walkTo', to: [-6.0, -8.0], tol: 0.15 },
  { op: 'walkTo', to: [-1.2, -5.5], tol: 0.08 },
  { op: 'lookAt', target: [-1.2, MEZ + 0.6, -9.6] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.0 },
  { op: 'expect', heldScaleMax: 2.7 },
  { op: 'shot', name: '07-box-held' },
  { op: 'drop' },
  { op: 'wait', steps: 45 },
  { op: 'shot', name: '08-staircase' },
  // Climb: box → cabinet → balcony.
  { op: 'walkTo', to: [-1.2, -9.4], jump: true, tol: 0.25 },
  { op: 'walkTo', to: [-1.2, -10.7], jump: true, tol: 0.25 },
  { op: 'walkTo', to: [-1.2, -12.0], jump: true, tol: 0.3 },
  { op: 'lookAt', target: [1.5, 0.5, 2.0] },
  { op: 'shot', name: '09-balcony-view' },
  { op: 'walkTo', to: [0, -12.9] },
];
