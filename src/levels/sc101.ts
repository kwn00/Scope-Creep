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
 */
import type { LevelDef, SolidDef, SolveStep, Vec3 } from '../types';
import { box, doorFor, exitAt, plate, prop, room, wallSign, type RoomSpec } from './builders';

// ───────────────────────────── rooms ─────────────────────────────

/** Reception: small, bright, tiled. Shares its north wall with the open-plan office. */
const A: RoomSpec = {
  x0: -3, z0: 0.2, x1: 7, z1: 7.6, height: 3.4, omit: ['n'], floor: 'tile',
  wallBySide: { e: 'wallAccent' }, lights: 3.4,
};
/** Open-plan office ("the bullpen"): long north–south room, the sightline that matters. */
const B: RoomSpec = {
  x0: -7, z0: -22, x1: 7, z1: 0, height: 4.2, lights: 4.4,
  doors: [{ side: 's', at: -1, width: 1.4, height: 2.4 }, { side: 'n', at: 0, width: 1.4, height: 2.4 }],
};
/** CEO office: plush, wood-panelled, and (deliberately) not deep enough. */
const C: RoomSpec = {
  x0: -5, z0: -31, x1: 5, z1: -22.2, height: 3.6, omit: ['s'], floor: 'carpetDark',
  wallBySide: { n: 'wood' }, lights: 4.4,
  doors: [{ side: 'w', at: -24.4, width: 1.4, height: 2.4 }],
};
/** Elevator lobby. */
const D: RoomSpec = { x0: -11, z0: -30.4, x1: -5.2, z1: -23.2, height: 3.6, omit: ['e'], floor: 'tile', wallBySide: { w: 'wallAccent' } };

// ───────────────────────────── set dressing helpers ─────────────────────────────

const NC = { collide: false } as const;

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
 * Fake window on a wall's inner face: a sky panel (parallax city view) with a metal frame + mullion.
 * `side` = which wall of room r; `at` = centre along the wall; sill/height in metres above the floor.
 */
function windowOn(r: RoomSpec, side: 'n' | 's' | 'e' | 'w', at: number, width: number, sill: number, height: number, y0 = 0): SolidDef[] {
  const inward = side === 'n' || side === 'w' ? 1 : -1;
  const face = side === 'n' ? r.z0 : side === 's' ? r.z1 : side === 'w' ? r.x0 : r.x1;
  const alongX = side === 'n' || side === 's';
  const cy = y0 + sill + height / 2;
  const P = (along: number, off: number, y: number): Vec3 => (alongX ? [along, y, face + inward * off] : [face + inward * off, y, along]);
  const S = (len: number, h: number, th: number): Vec3 => (alongX ? [len, h, th] : [th, h, len]);
  return [
    box(P(at, 0.012, cy), S(width, height, 0.02), 'skyWindow', NC),
    box(P(at, 0.03, y0 + sill - 0.04), S(width + 0.16, 0.08, 0.06), 'metal', NC),
    box(P(at, 0.03, y0 + sill + height + 0.04), S(width + 0.16, 0.08, 0.06), 'metal', NC),
    box(P(at - width / 2 - 0.04, 0.03, cy), S(0.08, height, 0.06), 'metal', NC),
    box(P(at + width / 2 + 0.04, 0.03, cy), S(0.08, height, 0.06), 'metal', NC),
  ];
}

/**
 * A 12 cm static glass top over a pressure plate. Originally an engine workaround (the player used to
 * stall on a plate's kinematic pad; fixed in the engine since — pads are fixed bodies at rest); kept
 * because it reads fine. Props resting on the cover still count (the plate accepts a prop bottom up
 * to 9 cm above its pad), and the plate's rim glow and readout stay visible through the glass.
 */
function plateCover(x: number, z: number, sx: number, sz: number): SolidDef {
  return box([x, 0.06, z], [sx + 0.06, 0.12, sz + 0.06], 'glass');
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

// ───────────────────────────── key props & points ─────────────────────────────

const kit = prop('kit', 'mvp', 4.95, 3.3, { y: 1.05, rotY: -90, label: { en: 'WELCOME KIT', ko: '웰컴 키트' } });
const crate = prop('crate', 'crate', -2.6, -5.4, { rotY: 12, label: { en: 'Q3 SCOPE', ko: '3분기 범위' } });
const mug = prop('mug', 'mug', 3.45, -27.35, { y: 0.77, rotY: -60 });

const P1: [number, number] = [1.3, 1.7];     // sign-in plate (reception)
const P2: [number, number] = [5.5, -10.6];   // 400 kg plate (open-plan) — against the east wall: a backstop
const P3: [number, number] = [0, -29.75];    // 500 kg "coaster" (CEO office) — against the north wall: a backstop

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
    box([4.95, 0.5, 3.3], [0.7, 1.0, 3.2], 'wallAccent'),
    box([4.95, 1.025, 3.3], [0.86, 0.05, 3.36], 'wood'),
    box([6.3, 0.74, 3.3], [1.2, 0.04, 2.0], 'wood'),
    box([5.76, 0.36, 2.36], [0.05, 0.72, 0.05], 'metal'),
    box([6.84, 0.36, 2.36], [0.05, 0.72, 0.05], 'metal'),
    box([5.76, 0.36, 4.24], [0.05, 0.72, 0.05], 'metal'),
    box([6.84, 0.36, 4.24], [0.05, 0.72, 0.05], 'metal'),
    box([6.3, 0.98, 3.75], [0.58, 0.44, 0.03], 'trim'),
    ...chair(6.3, 4.75, 'n'),
    // Waiting area: sofa, coffee table, plants.
    ...sofa(-1.6, 5.6, 2.2, 'w'),
    box([-0.4, 0.2, 5.6], [0.8, 0.4, 1.4], 'wood'),
    ...plant(-2.4, 7.0),
    ...plant(-2.4, 1.0, 1.15),
    ...plant(6.4, 6.9),
    // Rug under the waiting area (decal).
    box([-1.0, 0.004, 5.6], [2.8, 0.008, 2.4], 'wallAccent', NC),
    ...windowOn(A, 'w', 4.4, 2.2, 0.8, 1.8),

    // ── Open-plan office ───────────────────────────────────────
    // West cubicle rows; a clear central aisle x ∈ [-2.3, 2.3] runs all the way to the CEO's door —
    // that aisle is the long sightline the twist needs.
    ...partition([-4.0, -20.5], [-4.0, -7.5]),
    ...partition([-7, -16.8], [-4.0, -16.8]),
    ...partition([-7, -12.2], [-4.0, -12.2]),
    ...desk(-5.5, -20.6, 'n'),
    ...desk(-5.5, -16.0, 'n'),
    ...desk(-5.5, -11.4, 'n'),
    ...chair(-5.5, -19.6, 'n'),
    ...chair(-5.5, -15.0, 'n'),
    ...chair(-5.5, -10.4, 'n'),
    // East: two desk pods, kept well clear of the 400 kg plate.
    ...partition([3.4, -19.75], [6.9, -19.75]),
    ...desk(4.25, -19.2, 'n'),
    ...desk(5.95, -19.2, 'n'),
    ...chair(4.25, -18.3, 'n'),
    ...chair(5.95, -18.3, 'n'),
    ...plant(6.4, -15.4, 1.1),
    // Kitchenette corner (south-east): counter, water cooler, plant.
    box([6.6, 0.45, -3.2], [0.8, 0.9, 3.0], 'wallAccent'),
    box([6.6, 0.92, -3.2], [0.84, 0.04, 3.04], 'wood'),
    box([6.55, 0.5, -5.3], [0.36, 1.0, 0.36], 'metal'),
    box([6.55, 1.22, -5.3], [0.28, 0.44, 0.28], 'glass', NC),
    ...plant(6.4, -0.7),
    ...plant(-2.6, -21.3, 0.9),
    ...plant(2.6, -21.3, 0.9),
    // Columns.
    box([-2.6, 2.1, -8.0], [0.5, 4.2, 0.5], 'wall'),
    box([-2.6, 2.1, -16.4], [0.5, 4.2, 0.5], 'wall'),
    box([2.6, 2.1, -16.4], [0.5, 4.2, 0.5], 'wall'),
    box([2.6, 2.1, -6.6], [0.5, 4.2, 0.5], 'wall'),
    // Freestanding whiteboard by the moving box (the forced-perspective memo hangs on it).
    box([-5.1, 1.42, -3.12], [1.8, 1.15, 0.05], 'whiteboard'),
    box([-5.1, 0.83, -3.08], [1.8, 0.04, 0.1], 'metal', NC),
    box([-5.95, 0.7, -3.12], [0.05, 1.4, 0.05], 'metal'),
    box([-4.25, 0.7, -3.12], [0.05, 1.4, 0.05], 'metal'),
    box([-5.95, 0.02, -3.12], [0.06, 0.04, 0.6], 'metal', NC),
    box([-4.25, 0.02, -3.12], [0.06, 0.04, 0.6], 'metal', NC),
    // Whiteboard on the west wall.
    box([-6.985, 1.6, -1.6], [0.03, 1.2, 2.4], 'whiteboard'),
    box([-6.95, 0.98, -1.6], [0.08, 0.04, 2.4], 'metal', NC),
    ...windowOn(B, 'e', -5.4, 3.0, 0.9, 2.2),
    ...windowOn(B, 'e', -14.6, 2.0, 1.2, 1.9),
    ...windowOn(B, 'w', -5.7, 2.0, 1.4, 2.0),
    // Floor runner along the aisle (decal).
    box([0, 0.004, -11.0], [2.4, 0.008, 21.6], 'carpetDark', NC),

    // ── CEO office ─────────────────────────────────────────────
    // The coaster sits against the north wall under the big window (a tall backstop: aim anywhere
    // at the window above it and the mug settles on it). The executive desk is off to the east.
    box([3.3, 0.74, -26.6], [1.1, 0.06, 3.0], 'wood'),
    box([3.3, 0.37, -27.98], [1.0, 0.74, 0.18], 'wood'),
    box([3.3, 0.37, -25.22], [1.0, 0.74, 0.18], 'wood'),
    box([2.79, 0.45, -26.6], [0.04, 0.55, 2.6], 'wood'),
    box([3.7, 0.98, -27.3], [0.03, 0.44, 0.62], 'trim'),
    ...chair(4.4, -26.6, 'w'),
    // Hazard-striped "coaster" border on the floor around the plate.
    box([P3[0], 0.004, P3[1] + 1.32], [2.76, 0.008, 0.12], 'hazard', NC),
    box([P3[0] - 1.32, 0.004, P3[1]], [0.12, 0.008, 2.52], 'hazard', NC),
    box([P3[0] + 1.32, 0.004, P3[1]], [0.12, 0.008, 2.52], 'hazard', NC),
    // Plush rug, sofa, bookshelf, plants.
    box([0.6, 0.004, -25.3], [6.0, 0.008, 3.6], 'wallAccent', NC),
    ...sofa(2.4, -22.65, 2.4, 's'),
    box([2.4, 0.2, -23.75], [1.3, 0.4, 0.65], 'wood'),
    ...bookshelf(-5.0, -28.9),
    ...plant(-4.4, -30.4, 1.2),
    ...plant(4.4, -30.4, 1.2),
    ...plant(4.4, -22.75, 1.0),
    ...windowOn(C, 'n', 0, 6.0, 0.7, 2.4),

    // Loading-bay floor markings around the 400 kg plate (open-plan office).
    box([P2[0] - 1.66, 0.004, P2[1]], [0.12, 0.008, 3.44], 'hazard', NC),
    box([P2[0] - 0.08, 0.004, P2[1] + 1.66], [3.04, 0.008, 0.12], 'hazard', NC),
    box([P2[0] - 0.08, 0.004, P2[1] - 1.66], [3.04, 0.008, 0.12], 'hazard', NC),

    // ── Elevator lobby ─────────────────────────────────────────
    ...plant(-6.0, -29.8),
    ...plant(-6.0, -23.8),
    ...windowOn(D, 's', -8.6, 2.4, 0.9, 1.8),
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
    { type: 'sign', pos: [4.58, 0.68, 3.3], rotY: -90, size: [0.9, 0.24], text: { en: 'RECEPTION', ko: '안내 데스크' }, style: 'label' },
    wallSign(A, 'n', P1[0], 1.3, [1.5, 0.42], { en: '↓ SIGN IN HERE', ko: '↓ 여기서 출입 등록' }, 'arrow'),
    wallSign(A, 'e', 6.2, 1.8, [0.9, 1.25], { en: 'SYNERGY\nWe don’t know what it means either.', ko: '시너지\n저희도 무슨 뜻인지 모릅니다.' }, 'poster'),
    { type: 'hint', pos: [3.0, 1, 6.2], size: [4, 2, 2.4], text: { en: 'Click (or E) to pick things up. Click again to let go.', ko: '클릭(또는 E)으로 물건을 집고, 한 번 더 클릭하면 내려놓습니다.' } },
    { type: 'light', pos: [2.6, 2.4, 3.6], color: '#ffe2bd', intensity: 5, distance: 9 },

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
    wallSign(B, 'e', -2.0, 2.35, [1.0, 1.4], { en: 'VISION\nEvery task looks small from far away.', ko: '비전\n모든 업무는 멀리서 보면 작아 보입니다.' }, 'poster'),
    wallSign(B, 'w', -14.6, 2.3, [1.0, 1.4], { en: 'AGILITY\nWe pivot. Mostly in circles.', ko: '애자일\n우리는 피벗합니다. 주로 제자리에서 빙글빙글.' }, 'poster'),
    wallSign(B, 'e', P2[1], 3.75, [2.4, 0.34], { en: 'LOADING BAY · 400 kg', ko: '하역 구역 · 400kg' }, 'label'),
    wallSign(B, 'n', -2.2, 1.6, [1.4, 0.95], {
      en: 'MEMO\nPlease do not enlarge\nthe CEO’s mug again.\n— Facilities',
      ko: '공지\nCEO 머그컵 좀\n그만 키워 주세요.\n— 시설관리팀',
    }, 'memo'),
    { type: 'sign', pos: [0, 2.95, -21.98], rotY: 0, size: [1.7, 0.26], text: { en: 'OFFICE OF THE CEO', ko: 'CEO 집무실' }, style: 'label' },
    { type: 'hint', pos: [-1, 1, -2.0], size: [3.0, 2, 3.0], text: { en: 'The plate wants 400 kg. The box weighs 19. Looking far away is free.', ko: '발판은 400kg을 원하고, 상자는 19kg이에요. 멀리 보는 건 공짜고요.' } },
    { type: 'light', pos: [0, 3.7, -6.0], color: '#fff0dc', intensity: 8, distance: 13 },
    { type: 'light', pos: [0, 3.7, -17.0], color: '#fff0dc', intensity: 8, distance: 13 },

    // ── CEO office ──
    plate('p3', 'coffee', P3[0], P3[1], 500, { size: [2.4, 2.4] }),
    doorFor(C, C.doors![0], { id: 'd3', requires: ['coffee'], latch: true }),
    { type: 'sign', pos: [2.77, 0.5, -26.6], rotY: -90, size: [1.7, 0.19], text: { en: 'CHIEF EXECUTIVE OFFICER', ko: '최고경영자' }, style: 'label' },
    wallSign(C, 'n', P3[0], 3.38, [2.6, 0.3], { en: 'CEO’S COASTER · 500 kg', ko: 'CEO 전용 코스터 · 500kg' }, 'label'),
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

    // ── Elevator lobby ──
    exitAt(-10.0, -26.6, 'e'),
    wallSign(D, 'n', -7.6, 1.7, [1.5, 0.95], {
      en: 'Onboarding complete!\nYour laptop arrives\nin 6–8 weeks.',
      ko: '온보딩 완료!\n노트북은 6~8주 뒤에\n도착합니다.',
    }, 'memo'),
    { type: 'light', pos: [-8.2, 3.1, -26.6], color: '#cfe6ff', intensity: 6, distance: 9 },
  ],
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
