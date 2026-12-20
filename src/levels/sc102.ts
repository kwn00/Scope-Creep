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
 * follows the rules above in spirit: nothing that LOOKS like a step stands near either ledge face
 * (only flat rugs and wall-mounted pieces there), the mezzanine floor only gets low pieces (a rug,
 * knee-high stools for the knee-high bar, a waste bin in the far corner), the staircase zone in front
 * of the balcony stays bare, and no decor looks like a grabbable prop (no cardboard boxes, no filing
 * cabinets — the closet's cabinet is the real one).
 */
import type { DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Vec3 } from '../types';
import {
  box, boxFromTo, decor, doorInWall, exitAt, onFloor, plate, platform, prop, room, wall, wallDecor, wallSign,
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

const HALL: RoomSpec = {
  x0: -8, z0: -14, x1: 8, z1: 6, height: H, omit: ['w'], floor: 'wood',
  wallBySide: { n: 'wallAccent' }, lights: 4,
};
/** West wall (built by hand: it has a doorway at mezzanine level into the supply closet). */
const WEST_A: [number, number] = [-8.1, -14.2];
const WEST_B: [number, number] = [-8.1, 6.2];
const CLOSET_DOOR: Opening = { at: -8.25, width: 1.4, height: 2.4, sill: MEZ_F };
const CLOSET: RoomSpec = {
  x0: -11.4, z0: -10, x1: -8.2, z1: -6.5, y: MEZ_F, height: 2.8, omit: ['e'], floor: 'concrete', wall: 'wall', lights: 2.2,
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

/**
 * A decor model fitted to the bounds of a cluster of boxes (standing on its floor). `rotY` turns the
 * model (0 = front +Z); a quarter turn swaps the x/z extents (DecorDef.size is measured before rotY).
 */
function fit(boxes: SolidDef[], kind: DecorKind, opts: Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> = {}): DecorDef {
  const { min, max } = bounds(boxes);
  let sx = max[0] - min[0], sz = max[2] - min[2];
  if (Math.abs(Math.round((opts.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...opts, size: [sx, max[1] - min[1], sz], onFloor: true });
}

/** sofa(): a sofa model facing away from its back. */
function sofaLook(x: number, z: number, w: number, back: 'n' | 's', variant: number): DecorDef {
  return fit(sofa(x, z, w, back), 'sofa', { rotY: back === 'n' ? 0 : 180, variant });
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

/** Tall fake window on an E/W wall's inner face at x = face, facing `inward` (+1 east-facing / −1). */
function tallWindow(face: number, inward: 1 | -1, z: number, w: number, y0: number, h: number): SolidDef[] {
  const cy = y0 + h / 2;
  const fx = (off: number) => face + inward * off;
  const out: SolidDef[] = [
    box([fx(0.012), cy, z], [0.02, h, w], 'skyWindow', NC),
    box([fx(0.03), y0 - 0.05, z], [0.07, 0.1, w + 0.2], 'metal', NC),
    box([fx(0.03), y0 + h + 0.05, z], [0.07, 0.1, w + 0.2], 'metal', NC),
    box([fx(0.03), cy, z - w / 2 - 0.05], [0.07, h, 0.1], 'metal', NC),
    box([fx(0.03), cy, z + w / 2 + 0.05], [0.07, h, 0.1], 'metal', NC),
  ];
  for (let yy = y0 + 1.6; yy < y0 + h - 0.4; yy += 1.6) out.push(box([fx(0.03), yy, z], [0.05, 0.05, w], 'metal', NC));
  return out;
}

/**
 * A 12 cm static glass top over a pressure plate. Originally an engine workaround (the player used to
 * stall on a plate's kinematic pad; fixed in the engine since — pads are fixed bodies at rest); kept
 * because it reads fine. Props resting on the cover still count (the plate accepts a prop bottom up
 * to 9 cm above its pad), and the plate's rim glow and readout stay visible through the glass.
 */
function plateCover(x: number, z: number, sx: number, sz: number, y = 0): SolidDef {
  return box([x, y + 0.06, z], [sx + 0.06, 0.12, sz + 0.06], 'glass');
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
/** A rug decal box hidden in favour of a woven rug model. */
const hiddenDecal = (pos: Vec3, size: Vec3, material: 'wallAccent' | 'carpetDark'): SolidDef => box(pos, size, material, { collide: false, visible: false });

// ───────────────────────────── decor ─────────────────────────────

/** Ground floor: two lounges by the entrance, framed art, a clock over the doors. No decor near the mezzanine face. */
const GROUND_DECOR: DecorDef[] = [
  sofaLook(-3.6, 2.4, 2.4, 'n', 0),
  sofaLook(-3.6, 4.9, 2.4, 's', 0),
  fit([TABLE_W], 'coffeeTable', { variant: 0 }),
  decor('rug', [-3.6, 0, 3.65], { size: [3.6, 0.008, 3.6], variant: 0 }),
  onFloor('floorLamp', -5.2, 3.65, 0, { variant: 1 }),
  decor('pendantLamp', [-3.6, 6.75, 3.65], { size: [0.7, 5.3, 0.7], variant: 2 }),
  sofaLook(4.0, 2.6, 2.0, 'n', 1),
  sofaLook(4.0, 5.0, 2.0, 's', 1),
  fit([TABLE_E], 'coffeeTable', { variant: 1 }),
  decor('rug', [4.0, 0, 3.8], { size: [3.2, 0.008, 3.4], variant: 3 }),
  onFloor('floorLamp', 5.45, 3.8, 0, { variant: 0 }),
  decor('pendantLamp', [4.0, 6.75, 3.8], { size: [0.6, 5.3, 0.6], variant: 1 }),
  // Entrance mat in front of the mezzanine (flat: 6 mm; a calm one, the box is the star here).
  decor('rug', [0, 0, 0.4], { size: [4.4, 0.006, 3.0], variant: 2 }),
  fit(TROPHY_SHELF.slice(0, 1), 'bookshelf', { rotY: -90, variant: 0 }),
  fit(COOLER, 'waterCooler', { rotY: 90 }),
  fit(plant(-7.3, 5.3, 1.2), 'tallPlant', { variant: 0 }),
  fit(plant(7.3, 5.3, 1.2), 'tallPlant', { variant: 1 }),
  fit(plant(7.3, 1.0), 'plant', { variant: 0 }),
  fit(plant(-7.3, 0.6), 'plant', { variant: 2 }),
  wallDecor(HALL, 's', 'wallClock', 0, 3.4, { size: [0.6, 0.6, 0.07] }),
  wallDecor(HALL, 's', 'exitSign', 0, 2.8),
  wallDecor(HALL, 's', 'pictureFrame', -4.6, 2.4, { size: [1.2, 0.85, 0.04], variant: 1 }),
  wallDecor(HALL, 's', 'pictureFrame', 4.6, 2.4, { size: [1.2, 0.85, 0.04], variant: 0 }),
  wallDecor(HALL, 'w', 'pictureFrame', -0.45, 2.35, { size: [0.7, 0.9, 0.04], variant: 2 }),
  wallDecor(HALL, 'e', 'pictureFrame', 4.75, 2.55, { size: [0.7, 0.9, 0.04], variant: 3 }),
  wallDecor(HALL, 'e', 'blinds', 2.6, 7.0, { size: [2.4, 1.6, 0.07], variant: 2 }),
  wallDecor(HALL, 'e', 'blinds', -2.6, 7.0, { size: [2.4, 1.6, 0.07], variant: 2 }),
  wallDecor(HALL, 'w', 'blinds', 2.6, 7.0, { size: [2.4, 1.6, 0.07], variant: 2 }),
];

/** Mezzanine: the knee-high bar (with knee-high stools), wall pieces only — the floor stays clear for staircases. */
const MEZZANINE_DECOR: DecorDef[] = [
  fit(BAR, 'counter', { variant: 2 }),
  onFloor('barStool', 3.55, -6.42, MEZ_F, { size: [0.3, 0.3, 0.3], variant: 0 }),
  onFloor('barStool', 4.6, -6.42, MEZ_F, { size: [0.3, 0.3, 0.3], variant: 1 }),
  onFloor('barStool', 5.65, -6.42, MEZ_F, { size: [0.3, 0.3, 0.3], variant: 0 }),
  onFloor('trashBin', 7.55, -6.6, MEZ_F, { variant: 1 }),
  // A rug for the bar's "lounge" (flat; east of the staircase zone).
  decor('rug', [4.6, MEZ_F, -7.55], { size: [3.4, 0.006, 1.6], variant: 1 }),
  fit(plant(-7.35, -5.6, 0.9, MEZ_F, false), 'plant', { variant: 1 }),
  fit(plant(1.9, -5.6, 0.9, MEZ_F, false), 'plant', { variant: 0 }),
  // On the balcony face, well left of the staircase zone (and of the EXECUTIVE LEVEL memo).
  decor('tvScreen', [-3.9, MEZ_F + 1.6, BAL_Z + 0.035], { size: [1.4, 0.82, 0.06], label: { en: 'Q4 OKR: GO UP', ko: '4분기 OKR: 위로' } }),
  wallDecor(HALL, 'w', 'fireExtinguisher', -10.3, MEZ_F + 0.75),
  wallDecor(HALL, 'w', 'pictureFrame', -10.6, MEZ_F + 1.75, { size: [0.6, 0.8, 0.04], variant: 1 }),
  wallDecor(HALL, 'e', 'wallClock', -6.9, MEZ_F + 2.4, { size: [0.42, 0.42, 0.06] }),
  wallDecor(HALL, 'e', 'blinds', -9.0, MEZ_F + 0.8 + 5.6 - 0.7, { size: [2.0, 1.4, 0.07], variant: 2 }),
];

/** Executive balcony: a small C-suite lounge, portraits, plants. */
const BALCONY_DECOR: DecorDef[] = [
  fit(plant(-2.6, -13.3, 1.1, BAL_F), 'tallPlant', { variant: 0 }),
  fit(plant(2.6, -13.3, 1.1, BAL_F), 'tallPlant', { variant: 1 }),
  fit(plant(-7.3, -13.3, 1.0, BAL_F), 'plant', { variant: 2 }),
  fit(plant(7.3, -13.3, 1.0, BAL_F), 'plant', { variant: 0 }),
  onFloor('sofa', -4.9, -13.5, BAL_F, { size: [2.0, 0.82, 0.9], variant: 3 }),
  onFloor('armchair', 4.3, -13.45, BAL_F, { rotY: 8, variant: 3 }),
  onFloor('armchair', 5.9, -13.45, BAL_F, { rotY: -8, variant: 3 }),
  onFloor('floorLamp', 6.6, -13.7, BAL_F, { variant: 0 }),
  wallDecor(HALL, 'n', 'pictureFrame', -4.9, BAL_F + 1.75, { size: [0.8, 1.0, 0.04], variant: 1, label: { en: 'OUR FOUNDER', ko: '창업자' } }),
  wallDecor(HALL, 'n', 'pictureFrame', 4.9, BAL_F + 1.75, { size: [0.8, 1.0, 0.04], variant: 4, label: { en: 'EMPLOYEE OF THE MONTH: A BOX', ko: '이달의 직원: 상자' } }),
  wallDecor(HALL, 'n', 'wallClock', -1.9, BAL_F + 2.4),
];

/**
 * Supply closet: floor-to-ceiling shelving of binders (binders, not boxes: the only boxes in here are the
 * grabbable ones), a pegboard, a bare pendant bulb, the obligatory broken printer.
 */
const CLOSET_DECOR: DecorDef[] = [
  fit(SHELVING, 'bookshelf', { rotY: 90, variant: 3 }),
  wallDecor(CLOSET, 'n', 'toolPegboard', -9.6, MEZ_F + 1.55, { size: [1.0, 0.75, 0.06] }),
  decor('pendantLamp', [-9.8, MEZ_F + 2.8 - 0.35, -8.25], { size: [0.3, 0.7, 0.3], variant: 1 }),
  wallDecor(CLOSET, 's', 'fireExtinguisher', -9.4, MEZ_F + 0.75),
  onFloor('printer', -8.62, -6.88, MEZ_F, { rotY: -90 }),
];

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
    // West-wall baseboards (the hand-built wall has no room trims).
    box([-7.99, 0.05, -4], [0.02, 0.1, 19.9], 'trim', NC),

    // ── Mezzanine ──
    // The face of each ledge is ONE box (no horizontal seams): the character controller used to treat
    // a seam on a vertical face as ground at the jump apex (double jump; fixed in the engine since,
    // kept as defence in depth). The carpet deck starts 0.3 m behind the edge for the same reason;
    // the edge strip is a hazard-striped nosing.
    platform(-8, -14, 8, MEZ_Z, MEZ, { material: 'wallAccent' }),
    boxFromTo([-8, MEZ, -14], [8, MEZ_F, MEZ_Z - 0.3], 'carpet'),
    box([0, MEZ + 0.004, MEZ_Z - 0.15], [16, 0.008, 0.3], 'hazard', NC),
    box([0, MEZ - 0.13, MEZ_Z + 0.02], [16, 0.26, 0.04], 'wood', NC),
    box([-7.99, MEZ_F + 0.05, -9.65], [0.02, 0.1, 8.7], 'trim', NC),
    // Props may not cross the mezzanine edge (player walks through) — see header. The slab is
    // 1.25 m deep, reaching out over the ground floor: a player standing on the very lip (the capsule
    // can overhang ~0.2 m) or hopping on the step box has their EYE inside it, so they can't reach
    // down past it and haul the ground box up onto the mezzanine (which could strand it there).
    boxFromTo([-8, MEZ, MEZ_Z - 0.05], [8, H, MEZ_Z + EDGE_GUARD], 'glass', { layer: 'propsOnly', visible: false }),

    // ── Executive balcony ──
    platform(-8, -14, 8, BAL_Z, BAL, { bottom: MEZ_F, material: 'wallAccent' }),
    boxFromTo([-8, BAL, -14], [8, BAL_F, BAL_Z - 0.3], 'wood'),
    box([0, BAL + 0.004, BAL_Z - 0.15], [16, 0.008, 0.3], 'hazard', NC),
    box([0, BAL - 0.13, BAL_Z + 0.02], [16, 0.26, 0.04], 'wood', NC),
    box([0, (BAL + H) / 2, BAL_Z], [16, H - BAL, 0.1], 'glass', { layer: 'propsOnly', visible: false }),
    // Pilasters framing the balcony (flush with its face, full height: no ledges to climb).
    box([-5.2, (MEZ_F + H) / 2, BAL_Z + 0.06], [0.5, H - MEZ_F, 0.12], 'wall'),
    box([5.2, (MEZ_F + H) / 2, BAL_Z + 0.06], [0.5, H - MEZ_F, 0.12], 'wall'),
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
    hiddenDecal([-3.6, 0.004, 3.65], [3.6, 0.008, 3.6], 'wallAccent'),
    ...hide(sofa(4.0, 2.6, 2.0, 'n')),
    ...hide(sofa(4.0, 5.0, 2.0, 's')),
    ...hide([TABLE_E]),
    hiddenDecal([4.0, 0.004, 3.8], [3.2, 0.008, 3.4], 'carpetDark'),
    box([0, 0.003, 0.4], [4.4, 0.006, 3.0], 'carpetDark', { collide: false, visible: false }),
    // Trophy shelf between the east windows; water cooler on the west wall.
    ...hide(TROPHY_SHELF),
    ...hide(COOLER),
    ...hide(plant(-7.3, 5.3, 1.2)),
    ...hide(plant(7.3, 5.3, 1.2)),
    ...hide(plant(7.3, 1.0)),
    ...hide(plant(-7.3, 0.6)),
    ...tallWindow(8, -1, 2.6, 2.4, 1.0, 6.8),
    ...tallWindow(8, -1, -2.6, 2.4, 1.0, 6.8),
    ...tallWindow(-8, 1, 2.6, 2.4, 1.0, 6.8),
    // Entrance doors (decorative, behind the spawn).
    box([0, 1.2, 5.985], [2.4, 2.4, 0.03], 'glass', NC),
    box([0, 2.45, 5.97], [2.6, 0.1, 0.06], 'metal', NC),
    box([0, 1.2, 5.97], [0.06, 2.4, 0.06], 'metal', NC),
    box([-1.25, 1.2, 5.97], [0.08, 2.5, 0.06], 'metal', NC),
    box([1.25, 1.2, 5.97], [0.08, 2.5, 0.06], 'metal', NC),

    // ── Mezzanine lounge: "THE BAR" along the front edge — knee-high ("Raised annually (by 1 cm)").
    //    Nothing static up here may stand taller than ~0.5 m: the old 1.05 m counter (and a stepped
    //    cabinet / tiered plant) was a free first step, and from it ONE box ×4.7 turned 45° reached a
    //    running jump of the balcony, skipping the two-prop staircase. A raised (1.65 m) bar or a
    //    tall fridge is no better: one box as a step gets you up there, and from that ledge the same
    //    box can be re-grabbed and re-placed as the high step. Plants here collide only as 0.4 m pots.
    ...hide(BAR),
    box([FRIDGE_X, MEZ_F + 0.24, -5.8], [0.6, 0.48, 0.6], 'metal'),
    box([FRIDGE_X, MEZ_F + 0.24, -6.103], [0.48, 0.36, 0.006], 'lightPanel', NC),
    box([FRIDGE_X, MEZ_F + 0.24, -6.115], [0.54, 0.42, 0.02], 'glass', NC),
    box([FRIDGE_X, MEZ_F + 0.24, -6.108], [0.48, 0.02, 0.012], 'metal', NC),
    ...hide(plant(-7.35, -5.6, 0.9, MEZ_F, false)),
    ...hide(plant(1.9, -5.6, 0.9, MEZ_F, false)),
    ...tallWindow(8, -1, -9.0, 2.0, MEZ_F + 0.8, 5.6),
    // Hanging rods for the bar's neon.
    box([3.7, (MEZ_F + 2.61 + H) / 2, -5.42], [0.02, H - MEZ_F - 2.61, 0.02], 'metal', NC),
    box([5.5, (MEZ_F + 2.61 + H) / 2, -5.42], [0.02, H - MEZ_F - 2.61, 0.02], 'metal', NC),
  ],
  props: [groundBox, cabinet, boxA, die],
  elements: [
    // ── Ground floor ──
    { type: 'sign', pos: [0, 1.25, MEZ_Z + 0.045], rotY: 0, size: [3.4, 1.4], text: {
      en: 'RAISE THE BAR\nThen stand on it.',
      ko: '기준을 높이세요\n그리고 그 위에 올라서세요.',
    }, style: 'poster' },
    { type: 'sign', pos: [-4.4, 1.3, MEZ_Z + 0.045], rotY: 0, size: [1.7, 1.3], text: {
      en: 'MEZZANINE ACCESS\nStairs: cancelled (budget)\nLedge: 2.2 m\nYour jump: ≈ 1.2 m\nThe box: 0.5 m\nDo the maths.',
      ko: '중층 출입 안내\n계단: 예산 문제로 취소\n중층 높이: 2.2m\n점프: 약 1.2m\n상자: 0.5m\n계산은 알아서.',
    }, style: 'memo' },
    { type: 'sign', pos: [4.6, 1.3, MEZ_Z + 0.045], rotY: 0, size: [1.6, 0.95], text: {
      en: '[teal]MEZZANINE\nNo deliveries.\nProps stay on their floor.\n— Facilities',
      ko: '[teal]중층 안내\n택배 반입 금지.\n물건은 각자 층에 둡니다.\n— 시설관리팀',
    }, style: 'memo' },
    wallSign(HALL, 'e', 0.0, 2.2, [1.2, 1.7], { en: 'CAREER LADDER\nNow with fewer rungs.', ko: '커리어 사다리\n이제 칸 수가 더 적어졌습니다.' }, 'poster'),
    { type: 'hint', pos: [0, 1, 3.4], size: [6, 2, 3], text: {
      en: 'Big boxes are platforms. You can jump about 1.2 m.',
      ko: '큰 상자는 발판이 됩니다. 점프는 1.2m 정도예요.',
    } },
    { type: 'light', pos: [-3.6, 3.2, 3.6], color: '#ffe2bd', intensity: 7, distance: 11 },
    // Warm pool under the east lounge's pendant (mirrors the west one).
    { type: 'light', pos: [4.0, 3.2, 3.8], color: '#ffe2bd', intensity: 6, distance: 10 },
    ...GROUND_DECOR,

    // ── Mezzanine ──
    plate('pBadge', 'badge', BADGE[0], BADGE[1], 60, { y: MEZ_F, size: [1.4, 1.4], acceptsPlayer: true }),
    doorInWall(WEST_A, WEST_B, CLOSET_DOOR, { id: 'closet', requires: ['badge'], latch: true, y: MEZ_F }),
    { type: 'sign', pos: [-7.98, MEZ + 1.75, -6.3], rotY: 90, size: [1.5, 1.0], text: {
      en: 'SUPPLY CLOSET\nBadge reader broken.\nPlease stand\non the plate.',
      ko: '비품실\n출입 리더기 고장.\n발판 위에\n서 주세요.',
    }, style: 'memo' },
    { type: 'sign', pos: [-7.98, MEZ + 2.85, -8.25], rotY: 90, size: [1.3, 0.3], text: { en: 'SUPPLIES', ko: '비품실' }, style: 'label' },
    { type: 'sign', pos: [4.6, MEZ_F + 2.3, -5.4], rotY: 0, size: [2.2, 0.62], text: { en: '[amber]THE BAR', ko: '[amber]THE BAR' }, style: 'neon' },
    { type: 'sign', pos: [4.6, MEZ_F + 1.8, -5.4], rotY: 0, size: [2.0, 0.32], text: { en: 'Raised annually (by 1 cm).', ko: '매년 1cm씩 높아집니다.' }, style: 'label' },
    { type: 'sign', pos: [2.9, MEZ + 1.65, BAL_Z + 0.025], rotY: 0, size: [2.2, 1.4], text: {
      en: 'EXECUTIVE LEVEL\n3.4 m up.\nOne box won’t do.\nBuild a staircase\nout of deliverables.',
      ko: '임원층\n3.4m 위.\n상자 하나로는 부족합니다.\n산출물로 계단을\n쌓아 올리세요.',
    }, style: 'memo' },
    { type: 'sign', pos: [0, BAL - 0.75, BAL_Z + 0.03], rotY: 0, size: [3.2, 0.7], text: { en: '[teal]C-SUITE', ko: '[teal]임원실' }, style: 'neon' },
    { type: 'hint', pos: [0, MEZ + 1, -6.2], size: [16, 2, 2.2], text: {
      en: 'Promoted to middle management! The balcony is 3.4 m up — you’ll need more than one box.',
      ko: '중간 관리자로 승진! 발코니는 3.4m 위예요. 상자 하나로는 안 됩니다.',
    } },
    { type: 'light', pos: [3.0, MEZ + 3.0, -7.4], color: '#ffd7a8', intensity: 7, distance: 10 },
    { type: 'light', pos: [-9.8, MEZ + 2.3, -8.25], color: '#fff3e0', intensity: 4, distance: 6 },
    ...MEZZANINE_DECOR,
    ...CLOSET_DECOR,

    // ── Balcony ──
    exitAt(0, -12.9, 's', BAL_F),
    { type: 'light', pos: [0, BAL_F + 3.0, -12.0], color: '#cfe6ff', intensity: 8, distance: 10 },
    ...BALCONY_DECOR,
  ],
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
