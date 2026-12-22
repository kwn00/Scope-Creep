/**
 * SC-106 "Security Theater" — lasers. A beam's door wants it either BLOCKED or CLEAR, and beams see
 * everything in their path: props, you, and whatever you are carrying.
 *
 *   Lobby        The staff door wants ALL of: the badge laser BLOCKED (stand in it — you are the
 *                badge) and the bag-scanner laser CLEAR (an unattended "bag" sits in it: pick it up
 *                and look away). A visitor-counter beam at the entry gate beeps as you walk in.
 *   Server hall  The "firewall" laser runs 4.5 m up — out of reach even jumping off a prop you can
 *                climb (≈1.25 m), so "stand on the cabinet and hop" doesn't cut it. Enlarge the filing
 *                cabinet until it stands taller than the beam (≈4.6×) and drop it under the line —
 *                or just hold it up there: a carried prop blocks the beam too, and the door latches.
 *                The rack rows run under the beam, so cable trays above them (TRAY_Y) leave no
 *                headroom to stand on a rack, and the cooling units are low: otherwise a scale-1
 *                cabinet was a step stool onto the racks and one hop up there blocked the beam.
 *   Height check The exit wants the TOP laser blocked AND the BOTTOM laser clear. The obvious move
 *                from the server hall (a giant cabinet in the beams) blocks both. You need something
 *                high that doesn't touch the floor: put a box on top of the mainframe (the bottom
 *                laser ends at its face), hold a box up in the top beam (held props count), climb
 *                the mainframe yourself (so do you), or hop through the plane off a box parked
 *                beside it (feet above the bottom beam, head in the top one: "never touch the floor").
 *
 * Every progress door latches, there are no pits, and every prop surface stays within reach of the
 * floor, so nothing can be lost.
 */
import type { DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Vec3 } from '../types';
import {
  againstWall, box, boxFromTo, decor, doorFor, dress, exitAt, onFloor, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────

const L: RoomSpec = {
  x0: -6, z0: -10, x1: 6, z1: 0, height: 3.8, floor: 'carpetDark', wallBySide: { n: 'wallAccent' },
  doors: [{ side: 'n', at: 3.0, width: 1.6, height: 2.6 }],
  windows: [
    { side: 's', at: -3.0, width: 4.4, height: 2.3, sill: 0.5, glass: true },
    { side: 's', at: 3.0, width: 4.4, height: 2.3, sill: 0.5, glass: true },
    { side: 'w', at: -3.0, width: 3.6, height: 2.3, sill: 0.5, glass: true },
  ],
};
const HS = 6.0;
const S: RoomSpec = {
  x0: -6, z0: -24, x1: 10, z1: -10.2, height: HS, omit: ['s'], floor: 'tile', wall: 'wall',
  wallBySide: { w: 'wallAccent' },
  doors: [{ side: 'e', at: -21, width: 1.6, height: 2.6 }],
  windows: [{ side: 'n', at: 2.0, width: 9.0, height: 1.5, sill: 3.9, glass: true }],
  lights: 3.6,
};
const HV = 7.0;
const V: RoomSpec = {
  x0: 10.2, z0: -24, x1: 20, z1: -14, height: HV, omit: ['w'], floor: 'carpetDark', wallBySide: { e: 'wallAccent' },
  doors: [{ side: 'n', at: 15.0, width: 1.6, height: 2.6 }],
  windows: [{ side: 's', at: 15.0, width: 6.0, height: 2.0, sill: 3.2, glass: true }],
};
const E: RoomSpec = { x0: 13.4, z0: -27.4, x1: 16.6, z1: -24.2, height: 3.6, omit: ['s'], floor: 'carpetDark', wallBySide: { n: 'wallAccent' } };

/** Height check beam plane (z) and the mainframe that the bottom laser ends on. */
const ZH = -18.0;
const MF = { x0: 16.6, z0: -19.6, x1: 20.0, z1: -16.4, top: 2.2 };
const HI_Y = 3.3;
const LO_Y = 0.6;
/** Firewall laser in the server hall. */
const ZF = -17.0;
/**
 * 4.5 m: a jump tops out ≈1.25 m (head ≈ feet + 2.97), so even from a climbable 1.25 m prop the head
 * reaches ≈4.2 m. At 3.6 m the scale-1 cabinet + one hop solved it with no forced perspective at all.
 */
const FW_Y = 4.5;
/** Wall-mounted beam ends sit this far proud of the wall so their housings and lenses show. */
const EMIT = 0.06;
/** X-ray monitor stand x (west end of the conveyor, so it never hides the bag). */
const MON_X = -4.78;

// ───────────────────────────── set dressing helpers ─────────────────────────────
// Furniture boxes keep colliding exactly as before but are hidden; detailed decor models (fitted to the
// same bounds) draw them. Everything else is visual only (decor never collides).

type DressOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'>;
type Dressed = { solids: SolidDef[]; decor: DecorDef[] };

/** Bounds of a set of unrotated boxes. */
function bounds(parts: SolidDef[]): { pos: Vec3; size: Vec3 } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of parts) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], s.pos[i] - s.size[i] / 2);
    hi[i] = Math.max(hi[i], s.pos[i] + s.size[i] / 2);
  }
  return { pos: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** Hide a multi-box furniture cluster (it still collides) and draw ONE decor model fitted to its bounds. */
function dressAll(parts: SolidDef[], kind: DecorKind, opts: DressOpts = {}): Dressed {
  const b = bounds(parts);
  return { solids: parts.map((s) => ({ ...s, visible: false })), decor: [decor(kind, b.pos, { ...opts, size: b.size, onFloor: false })] };
}

/** Hide a long box (equipment run) and draw it as `n` decor units side by side along its long axis. */
function dressRow(s: SolidDef, kind: DecorKind, n: number, opts: DressOpts & { variants?: number[]; along?: 'x' | 'z' } = {}): Dressed {
  const alongX = opts.along ? opts.along === 'x' : s.size[0] >= s.size[2];
  const len = alongX ? s.size[0] : s.size[2];
  const u = len / n;
  const out: DecorDef[] = [];
  for (let i = 0; i < n; i++) {
    const o = -len / 2 + u * (i + 0.5);
    const pos: Vec3 = alongX ? [s.pos[0] + o, s.pos[1], s.pos[2]] : [s.pos[0], s.pos[1], s.pos[2] + o];
    const size: Vec3 = alongX ? [u, s.size[1], s.size[2]] : [u, s.size[1], s.size[0]];
    const variant = opts.variants ? opts.variants[i % opts.variants.length] : opts.variant;
    const { along: _along, variants: _variants, ...rest } = opts;
    out.push(decor(kind, pos, { ...rest, variant, size, rotY: opts.rotY ?? (alongX ? 0 : 90), onFloor: false }));
  }
  return { solids: [{ ...s, visible: false }], decor: out };
}

function dressOne(s: SolidDef, kind: DecorKind, opts: DressOpts = {}): Dressed {
  const r = dress(s, kind, opts);
  return { solids: [r.solid], decor: [r.decor] };
}

function merge(...d: Dressed[]): Dressed {
  return { solids: d.flatMap((x) => x.solids), decor: d.flatMap((x) => x.decor) };
}

function plant(x: number, z: number, h = 1.3): SolidDef[] {
  return [box([x, 0.25, z], [0.5, 0.5, 0.5], 'trim'), box([x, 0.5 + (h - 0.5) / 2, z], [0.62, h - 0.5, 0.62], 'grass')];
}

/**
 * Overhead cable tray (colliding) above every rack row. Its underside leaves 1.3 m of headroom over
 * the 2.2 m rack tops, so nobody can stand on a rack: without it, a scale-1 cabinet parked by the
 * cooling units was a step stool (cabinet → cooling unit → rack top), and a hop on a rack under the
 * firewall line blocked the 4.5 m beam with no enlarging at all (probed). As wide as the rack, so you
 * can't perch on a rack's edge beside it either; its own top (3.56 m) is out of reach of any
 * scale-1 stack in this room.
 */
const TRAY_Y = 3.5;

/**
 * Server rack row (long axis z), cable tray above. The row is one colliding box (hidden) drawn as two
 * back-to-back columns of rack cabinets, so both aisles face blinking equipment fronts.
 */
const RACKS_PER_SIDE = 12;
function rackRow(x: number, z0: number, z1: number, h = 2.2, seed = 0): Dressed {
  const len = z1 - z0, cz = (z0 + z1) / 2;
  const out: SolidDef[] = [box([x, h / 2, cz], [0.9, h, len], 'metal', { visible: false })];
  const racks: DecorDef[] = [];
  const u = len / RACKS_PER_SIDE;
  for (const side of [-1, 1]) {
    for (let i = 0; i < RACKS_PER_SIDE; i++) {
      const v = (seed * 5 + i * 3 + (side > 0 ? 1 : 0) * 7) % 6;
      racks.push(decor('serverRack', [x + side * 0.225, h / 2, z0 + u * (i + 0.5)], { size: [u - 0.004, h, 0.45], rotY: side * 90, variant: v, onFloor: false }));
    }
  }
  out.push(box([x, TRAY_Y + 0.03, cz], [0.9, 0.06, len + 0.2], 'metal'));      // cable tray
  out.push(box([x, TRAY_Y + 0.08, cz], [0.6, 0.04, len], 'trim', { collide: false })); // cables
  for (const zz of [z0 + 0.6, cz, z1 - 0.6]) {
    for (const side of [-1, 1]) {
      out.push(box([x + side * 0.42, (TRAY_Y + 0.06 + HS) / 2, zz], [0.03, HS - TRAY_Y - 0.06, 0.03], 'metal', { collide: false }));
    }
  }
  return { solids: out, decor: racks };
}

/**
 * Non-colliding hazard-bordered mounting plate on an x-facing wall behind a beam emitter/receiver.
 * `x` = wall surface, `dir` = +1 if the room is on the +x side of that surface, −1 otherwise.
 */
function mount(x: number, y: number, z: number, dir: 1 | -1): SolidDef[] {
  const s = 0.34;
  return [
    box([x + dir * 0.006, y, z], [0.012, s, s], 'hazard', { collide: false }),
    box([x + dir * 0.01, y, z], [0.012, s - 0.1, s - 0.1], 'metal', { collide: false }),
  ];
}

/** Chrome post (beam housings sit on these). */
function post(x: number, z: number, h: number, y = 0): SolidDef {
  return box([x, y + h / 2, z], [0.12, h, 0.12], 'metal');
}

// ───────────────────────────── dressed furniture ─────────────────────────────

/** Lobby: waiting sofa + coffee table, security desk and its CCTV screens, X-ray screen, plants. */
const LOBBY = merge(
  dressAll([boxFromTo([-5.2, 0, -1.3], [-2.0, 0.42, -0.5], 'wallAccent'), boxFromTo([-5.2, 0.42, -0.62], [-2.0, 0.95, -0.42], 'wallAccent')], 'sofa', { rotY: 180, variant: 1, color: '#2e5d6b' }),
  dressOne(boxFromTo([-4.2, 0, -2.4], [-3.0, 0.38, -1.8], 'wood'), 'coffeeTable', { variant: 1 }),
  // security desk: one solid counter (the mug rests on its flat top at 1.1 m)
  dressAll([boxFromTo([2.2, 0, -6.1], [5.6, 1.05, -5.3], 'wallAccent'), boxFromTo([2.15, 1.05, -6.15], [5.65, 1.1, -5.25], 'wood')], 'counter', { variant: 0, color: '#26354a' }),
  // CCTV monitors: the thin colliders stay, a full monitor (screen at the same plane) draws each
  { solids: [box([3.2, 1.3, -6.0], [0.6, 0.38, 0.05], 'trim', { visible: false }), box([3.95, 1.3, -6.0], [0.6, 0.38, 0.05], 'trim', { visible: false })], decor: [
    decor('monitor', [3.2, 1.1, -6.0], { size: [0.6, 0.45, 0.22], rotY: 4, variant: 0, label: { en: 'CAM 1 · LOBBY', ko: 'CAM 1 · 로비' }, onFloor: true }),
    decor('monitor', [3.95, 1.1, -6.0], { size: [0.6, 0.45, 0.22], rotY: -4, variant: 0, label: { en: 'CAM 2 · LASERS', ko: 'CAM 2 · 레이저' }, onFloor: true }),
  ] },
  dressOne(box([MON_X, 1.45, -5.15], [0.62, 0.42, 0.06], 'trim'), 'tvScreen', { variant: 2, label: { en: 'THREAT LEVEL: VIBES', ko: '위협 수준: 분위기' } }),
  dressAll(plant(-5.5, -9.4, 1.5), 'tallPlant', { variant: 0 }),
  dressAll(plant(5.5, -0.5, 1.4), 'tallPlant', { variant: 1 }),
  dressAll(plant(-1.6, -0.5), 'plant', { variant: 2 }),
);

/** Server hall: rack rows (back-to-back cabinets), cooling units, UPS. */
const SERVER = merge(
  rackRow(-4.4, -22.0, -12.6, 2.2, 0),
  rackRow(-1.8, -22.0, -12.6, 2.2, 1),
  rackRow(0.8, -22.0, -12.6, 2.2, 2),
  // cooling units: 1.1 m (at 2.0 m a scale-1 cabinet parked on one was a step up onto the cable trays)
  dressRow(boxFromTo([-5.9, 0, -23.9], [-2.6, 1.1, -23.0], 'metal'), 'locker', 2, { color: '#c3c9cf', variants: [0, 2] }),
  dressRow(boxFromTo([6.2, 0, -23.9], [9.9, 0.9, -23.2], 'metal'), 'locker', 2, { color: '#3b424b', variants: [0, 2] }), // UPS cabinets
);

/** Height check: the mainframe is a bank of four deep cabinets; waiting bench and plants. */
const VESTIBULE = merge(
  dressRow(boxFromTo([MF.x0, 0, MF.z0], [MF.x1, MF.top, MF.z1], 'metal'), 'serverRack', 4, { along: 'z', rotY: -90, variants: [1, 0, 3, 5] }),
  dressOne(boxFromTo([10.6, 0, -23.6], [12.6, 0.45, -23.0], 'wood'), 'bench', { variant: 0 }),
  dressAll(plant(19.4, -23.4, 1.6), 'tallPlant', { variant: 2 }),
  dressAll(plant(19.4, -14.6, 1.6), 'tallPlant', { variant: 0 }),
);

/** Pure set dressing (no colliders anywhere). */
const SET: DecorDef[] = [
  // ── Lobby
  decor('rug', [-3.6, 0, -1.45], { size: [3.8, 0.012, 2.3], variant: 2 }),
  onFloor('floorLamp', -5.62, -0.42, 0, { variant: 0 }),
  wallDecor(L, 's', 'blinds', -3.0, 2.48, { size: [4.5, 0.64, 0.07], variant: 1 }),
  wallDecor(L, 's', 'blinds', 3.0, 2.48, { size: [4.5, 0.64, 0.07], variant: 1 }),
  wallDecor(L, 'w', 'blinds', -3.0, 2.48, { size: [3.7, 0.64, 0.07], variant: 1 }),
  wallDecor(L, 'e', 'wallClock', -5.0, 2.75, { size: [0.44, 0.44, 0.06] }),
  wallDecor(L, 'n', 'exitSign', 3.0, 3.28, { size: [0.44, 0.22, 0.06] }),
  wallDecor(L, 'n', 'fireExtinguisher', 1.45, 0.72),
  againstWall(L, 'e', 'vendingMachine', -1.65, { variant: 0 }),
  againstWall(L, 'n', 'shelfUnit', -4.0, { size: [1.2, 1.8, 0.45], variant: 1 }),
  onFloor('officeChair', 3.65, -4.85, 0, { rotY: 168, variant: 1 }),
  decor('deskLamp', [5.3, 1.1, -5.95], { rotY: 210, variant: 0, onFloor: true }),
  decor('paperStack', [2.6, 1.1, -5.55], { rotY: -6, variant: 1, onFloor: true }),
  onFloor('trashBin', 1.95, -5.35, 0, { variant: 1 }),
  // ── Server hall
  decor('ductPipe', [-3.1, HS - 0.36, -17.1], { size: [0.5, 0.72, 13.0], variant: 0 }),
  decor('ductPipe', [-0.5, HS - 0.36, -17.1], { size: [0.5, 0.72, 13.0], variant: 0 }),
  againstWall(S, 'n', 'workbench', 3.6, { variant: 1 }),
  wallDecor(S, 'n', 'toolPegboard', 3.6, 1.6),
  decor('pallet', [5.45, 0, -23.25], { variant: 0 }),
  decor('boxStack', [5.45, 0.144, -23.25], { size: [1.0, 0.85, 0.8], variant: 2, onFloor: true }),
  onFloor('trolley', 2.1, -22.4, 0, { rotY: 35, variant: 0 }),
  wallDecor(S, 'e', 'fireExtinguisher', -22.3, 0.72),
  wallDecor(S, 's', 'fireExtinguisher', 1.7, 0.72),
  wallDecor(S, 's', 'wallClock', 5.6, 2.9, { size: [0.46, 0.46, 0.06], variant: 1 }),
  // ── Height check
  wallDecor(V, 'n', 'exitSign', 15.0, 3.25, { size: [0.44, 0.22, 0.06] }),
  wallDecor(V, 'n', 'wallClock', 12.4, 3.0, { size: [0.44, 0.44, 0.06] }),
  againstWall(V, 's', 'armchair', 11.3, { variant: 3 }),
  againstWall(V, 's', 'armchair', 12.35, { variant: 3 }),
  wallDecor(V, 's', 'pictureFrame', 14.6, 1.75, { size: [0.5, 0.66, 0.04], variant: 1, label: { en: 'TALLEST EMPLOYEE 2023', ko: '2023 최장신 직원' } }),
  wallDecor(V, 's', 'pictureFrame', 15.4, 1.75, { size: [0.5, 0.66, 0.04], variant: 2, label: { en: 'TALLEST EMPLOYEE 2024', ko: '2024 최장신 직원' } }),
  // ── NEXT SPRINT: plants either side of the lift
  onFloor('plant', 13.75, -26.95, 0, { size: [0.45, 0.95, 0.45], variant: 4 }),
  onFloor('plant', 16.25, -26.95, 0, { size: [0.45, 0.95, 0.45], variant: 5 }),
];

/** "You must be this tall": a height chart on the east wall beside the mainframe (visual only). */
const CHART_Z = -15.6;
const CHART: SolidDef[] = [
  box([19.99, 2.05, CHART_Z], [0.02, 4.1, 0.16], 'whiteboard', { collide: false }),
  ...[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((y) => box([19.975, y, CHART_Z + (y % 1 === 0 ? 0.06 : 0.03)], [0.02, 0.018, y % 1 === 0 ? 0.26 : 0.18], 'trim', { collide: false })),
  box([19.97, HI_Y, CHART_Z + 0.1], [0.02, 0.03, 0.42], 'hazard', { collide: false }),
];

// ───────────────────────────── props ─────────────────────────────

const bag = prop('bag', 'crate', -4.0, -6.1, { y: 0.8, rotY: 10, label: { en: 'UNATTENDED BAG', ko: '주인 없는 가방' } });
const mug = prop('mug', 'mug', 4.6, -5.6, { y: 1.1 });
const cabinetS = prop('cabinet', 'cabinet', 7.0, -13.0, { rotY: 0 });
const cabinetV = prop('tapes', 'cabinet', 13.6, ZH, { rotY: 0 });
/** Spare on the bench: a box parked out of reach on the mainframe never leaves the room short. */
const spare = prop('spare', 'crate', 11.3, -23.3, { y: 0.45, rotY: -15, label: { en: 'SPARE TAPES', ko: '예비 테이프' } });

// ───────────────────────────── level ─────────────────────────────

export const level: LevelDef = {
  id: 'sc-106',
  order: 6,
  ticket: 'SC-106',
  title: { en: 'Security Theater', ko: '보여주기식 보안' },
  objective: {
    en: 'Get past three laser checkpoints. Each door wants its lasers BLOCKED or CLEAR — and lasers see you too.',
    ko: '레이저 검문소 세 곳을 통과하세요. 문마다 레이저가 막혀야 하는지 비어야 하는지 정해져 있어요. 레이저는 당신도 감지해요.',
  },
  spawn: { pos: [0, 0, -1.4], yaw: 0 },
  killY: -10,
  lighting: 'evening',
  parSeconds: 100,
  solids: [
    // ── Lobby
    ...room(L),
    box([-3.0, 1.65, 0.36], [4.8, 2.6, 0.06], 'skyWindow', { collide: false }),
    box([3.0, 1.65, 0.36], [4.8, 2.6, 0.06], 'skyWindow', { collide: false }),
    box([-6.36, 1.65, -3.0], [0.06, 2.6, 4.0], 'skyWindow', { collide: false }),
    // visitor gate: two chrome posts and glass barriers either side (security theater: knee-high)
    // visitor gate: a walk-through "metal detector" arch (2.3 m) with the counter laser inside
    post(-0.8, -3.3, 2.3), post(0.8, -3.3, 2.3),
    box([0, 2.36, -3.3], [1.74, 0.14, 0.16], 'metal'),
    boxFromTo([-6.0, 0, -3.33], [-0.86, 1.0, -3.27], 'glass'),
    boxFromTo([0.86, 0, -3.33], [6.0, 1.0, -3.27], 'glass'),
    boxFromTo([-6.0, 1.0, -3.36], [-0.86, 1.04, -3.24], 'metal'),
    boxFromTo([0.86, 1.0, -3.36], [6.0, 1.04, -3.24], 'metal'),
    // bag scanner: conveyor, emitter posts, X-ray tunnel, monitor
    boxFromTo([-5.2, 0, -6.5], [-1.6, 0.8, -5.7], 'metal'),
    boxFromTo([-5.2, 0.8, -6.48], [-1.6, 0.82, -5.72], 'trim', { collide: false }),
    post(-5.15, -6.1, 0.65, 0.8), post(-1.65, -6.1, 0.65, 0.8),
    boxFromTo([-2.95, 0.8, -6.56], [-2.05, 1.65, -6.5], 'wallAccent'),
    boxFromTo([-2.95, 0.8, -5.7], [-2.05, 1.65, -5.64], 'wallAccent'),
    boxFromTo([-2.95, 1.65, -6.56], [-2.05, 1.75, -5.64], 'wallAccent'),
    // X-ray monitor on a stand at the west end (clear of the bag, so it reads from the front)
    box([MON_X, 0.6, -5.15], [0.08, 1.2, 0.08], 'metal'),
    box([MON_X, 1.225, -5.15], [0.16, 0.05, 0.05], 'metal', { collide: false }), // its mounting head
    // security desk with monitors (mug on it), X-ray screen, waiting sofa, coffee table, plants: hidden
    // boxes drawn by decor (LOBBY)
    ...LOBBY.solids,
    // badge lane in front of the staff door: posts + rails up to the wall
    post(2.0, -9.2, 1.4), post(4.0, -9.2, 1.4),
    boxFromTo([1.97, 0, -10.0], [2.03, 1.0, -9.26], 'metal'),
    boxFromTo([3.97, 0, -10.0], [4.03, 1.0, -9.26], 'metal'),
    // ── Server hall
    ...room(S),
    boxFromTo([6.2, 0, -10.2], [10.2, HS, -10.0], 'wall'),
    boxFromTo([-6.2, L.height, -10.21], [6.2, HS, -10.0], 'wall'),
    // the height check is a metre taller than the server hall: close the strip above their common wall
    boxFromTo([10.0, HS + 0.2, S.z0 - 0.2], [10.2, HV + 0.2, V.z1 + 0.2], 'wall', { collide: false }),
    box([2.0, 4.65, -24.38], [9.6, 1.9, 0.06], 'skyWindow', { collide: false }),
    // rack rows (+ cable trays), cooling units, UPS cabinets (SERVER)
    ...SERVER.solids,
    ...mount(-6.0, FW_Y, ZF, 1), ...mount(10.0, FW_Y, ZF, -1),
    // ── Height check (vestibule)
    ...room(V),
    box([15.0, 4.2, -13.62], [6.4, 2.4, 0.06], 'skyWindow', { collide: false }),
    // MAINFRAME, waiting bench, plants (VESTIBULE)
    ...VESTIBULE.solids,
    ...CHART,
    ...mount(10.2, HI_Y, ZH, 1), ...mount(20.0, HI_Y, ZH, -1),
    ...mount(10.2, LO_Y, ZH, 1), ...mount(MF.x0, LO_Y, ZH, -1),
    // ── NEXT SPRINT
    ...room(E),
  ],
  props: [bag, mug, cabinetS, cabinetV, spare],
  elements: [
    // Lobby
    { type: 'beam', id: 'visitor', from: [-0.74, 1.0, -3.3], to: [0.74, 1.0, -3.3], signal: 'visitor', activeWhen: 'blocked' },
    { type: 'beam', id: 'scanner', from: [-5.09, 1.05, -6.1], to: [-1.71, 1.05, -6.1], signal: 'scanClear', activeWhen: 'clear' },
    { type: 'beam', id: 'badge', from: [2.06, 1.1, -9.2], to: [3.94, 1.1, -9.2], signal: 'badge', activeWhen: 'blocked' },
    doorFor(L, L.doors![0], { id: 'dStaff', requires: ['badge', 'scanClear'], mode: 'all', latch: true }),
    // Server hall
    { type: 'beam', id: 'firewall', from: [-6.0 + EMIT, FW_Y, ZF], to: [10.0 - EMIT, FW_Y, ZF], signal: 'firewall', activeWhen: 'blocked' },
    doorFor(S, S.doors![0], { id: 'dFirewall', requires: ['firewall'], latch: true }),
    // Height check
    { type: 'beam', id: 'hi', from: [10.2 + EMIT, HI_Y, ZH], to: [20.0 - EMIT, HI_Y, ZH], signal: 'hiBlocked', activeWhen: 'blocked' },
    { type: 'beam', id: 'lo', from: [10.2 + EMIT, LO_Y, ZH], to: [MF.x0 - EMIT, LO_Y, ZH], signal: 'loClear', activeWhen: 'clear' },
    doorFor(V, V.doors![0], { id: 'dHeight', requires: ['hiBlocked', 'loClear'], mode: 'all', latch: true }),
    exitAt(15.0, -26.3, 's'),

    // ── Signs: lobby
    wallSign(L, 'n', -1.2, 2.85, [3.0, 0.75], { en: '[cyan]SECURITY', ko: '[cyan]보안 검색대' }, 'neon'),
    wallSign(L, 'n', 5.0, 1.55, [1.3, 1.25], {
      en: 'STAFF DOOR\nNeeds BOTH:\n· badge laser BLOCKED\n  (stand in it — you\n  are the badge)\n· bag scanner CLEAR',
      ko: '직원 출입문\n두 조건 모두 필요:\n· 배지 레이저 막기\n  (빔 안에 서세요.\n  당신이 곧 배지예요)\n· 수하물 스캐너 비우기',
    }, 'memo'),
    { type: 'sign', pos: [MON_X, 1.73, -5.11], rotY: 0, size: [0.62, 0.14], style: 'label', text: { en: 'X-RAY', ko: '엑스레이' } },
    { type: 'sign', pos: [-3.45, 0.42, -5.68], rotY: 0, size: [1.0, 0.28], style: 'label', text: { en: 'BAG SCANNER', ko: '수하물 스캐너' } },
    { type: 'sign', pos: [-2.5, 1.2, -5.63], rotY: 0, size: [0.8, 0.5], style: 'memo', text: {
      en: 'Unattended bag.\nPlease attend to it.',
      ko: '주인 없는 가방.\n챙겨 주세요.',
    } },
    { type: 'sign', pos: [0, 2.36, -3.215], rotY: 0, size: [1.5, 0.13], style: 'label', text: { en: 'VISITOR COUNTER', ko: '방문객 계수기' } },
    wallSign(L, 'w', -7.2, 2.0, [1.6, 2.0], {
      en: 'SECURITY THEATER\nNow showing: lasers',
      ko: '보여주기식 보안\n절찬 상영 중: 레이저',
    }, 'poster'),
    wallSign(L, 'e', -3.0, 1.7, [1.2, 1.0], {
      en: 'Our lasers detect\npeople, boxes, and\nboxes held by people.\n— Security',
      ko: '레이저는 사람도,\n상자도, 사람이 든\n상자도 감지합니다.\n— 보안팀',
    }, 'memo'),
    { type: 'hint', pos: [0, 1, -1.8], size: [10, 2, 2.6], text: {
      en: 'Each laser door says whether its beam must be BLOCKED or CLEAR. Anything in the beam counts — including you.',
      ko: '레이저 문마다 빔이 막혀야 하는지, 비어야 하는지 적혀 있어요. 빔 위의 모든 것이 감지돼요. 당신까지도.',
    } },

    // ── Signs: server hall
    // above the 4.5 m firewall emitter (which sits at this sign's centre line)
    wallSign(S, 'w', -17.0, 5.42, [3.6, 0.78], { en: '[blue]SERVER ROOM', ko: '[blue]서버실' }, 'neon'),
    wallSign(S, 'e', -18.8, 1.7, [1.5, 1.3], {
      en: 'FIREWALL\nDoor opens while the\nlaser is BLOCKED.\nIt is 4.5 m up.\nLadders were cut\nfrom the budget.',
      ko: '방화벽\n레이저가 막혀 있으면\n문이 열립니다.\n높이는 4.5m.\n사다리 예산은\n삭감됐어요.',
    }, 'memo'),
    wallSign(S, 's', 8.6, 1.7, [1.1, 0.9], {
      en: 'IT says the firewall\nis “physically\nimplemented”.',
      ko: 'IT팀 왈: 방화벽은\n“물리적으로\n구현”했답니다.',
    }, 'memo'),
    wallSign(S, 'e', -21.0, 3.2, [1.6, 0.36], { en: 'HEIGHT CHECK →', ko: '신장 검사 →' }, 'label'),

    // ── Signs: height check
    wallSign(V, 'n', 12.4, 2.1, [2.2, 0.55], { en: 'HEIGHT CHECK', ko: '신장 검사' }, 'label'),
    wallSign(V, 'n', 18.0, 1.7, [2.0, 1.5], {
      en: 'EXIT REQUIRES BOTH:\nTOP laser: BLOCKED\nBOTTOM laser: CLEAR\nAuthorized staff are very\ntall and never touch the floor.',
      ko: '출구 조건 (둘 다):\n위 레이저: 막힘\n아래 레이저: 비어 있음\n인가된 직원은\n키가 아주 크고\n발이 바닥에 닿지 않습니다.',
    }, 'memo'),
    { type: 'sign', pos: [10.22, HI_Y + 0.42, ZH], rotY: 90, size: [1.4, 0.32], style: 'label', text: { en: 'TOP: BLOCK ME', ko: '위: 막아 주세요' } },
    { type: 'sign', pos: [10.22, LO_Y + 0.42, ZH], rotY: 90, size: [1.4, 0.32], style: 'label', text: { en: 'BOTTOM: KEEP CLEAR', ko: '아래: 비워 두세요' } },
    // repeated at the far (receiver) end, so it reads straight ahead as you walk in
    { type: 'sign', pos: [19.98, HI_Y + 0.42, ZH], rotY: -90, size: [1.4, 0.32], style: 'label', text: { en: 'TOP: BLOCK ME', ko: '위: 막아 주세요' } },
    { type: 'sign', pos: [MF.x0 - 0.02, 1.38, (MF.z0 + MF.z1) / 2], rotY: -90, size: [1.6, 0.52], style: 'label', text: { en: 'MAINFRAME', ko: '메인프레임' } },
    { type: 'sign', pos: [19.98, 1.6, -21.2], rotY: -90, size: [1.2, 0.8], style: 'memo', text: {
      en: 'Please do NOT store\nboxes on top of\nthe mainframe.',
      ko: '메인프레임 위에\n상자를 올려두지\n마세요. 제발.',
    } },

    { type: 'sign', pos: [(MF.x0 + MF.x1) / 2, 1.5, MF.z1 + 0.012], rotY: 0, size: [1.7, 0.36], style: 'label', text: { en: 'MAINFRAME · LOAD-BEARING', ko: '메인프레임 · 하중 지지용' } },
    // confiscated-items shelf by the scanner
    wallSign(L, 'n', -4.0, 2.12, [1.3, 0.3], { en: 'CONFISCATED ITEMS', ko: '압수 물품' }, 'label'),
    wallSign(L, 'n', -2.75, 1.45, [0.78, 0.62], {
      en: 'Confiscated today:\n· 1 stapler\n· liquids > 100 ml\n· ambition',
      ko: '오늘의 압수품:\n· 스테이플러 1개\n· 100ml 넘는 액체\n· 야망',
    }, 'memo'),

    // ── Height chart labels
    ...[1, 2, 3, 4].map((m) => ({ type: 'sign' as const, pos: [19.97, m + 0.11, CHART_Z - 0.12] as Vec3, rotY: -90, size: [0.3, 0.14] as [number, number], style: 'label' as const, text: { en: `${m} m`, ko: `${m}m` } })),
    { type: 'sign', pos: [19.97, HI_Y + 0.02, CHART_Z - 0.55], rotY: -90, size: [0.62, 0.36], style: 'memo', text: {
      en: 'Authorized\nstaff height', ko: '인가된\n직원 키',
    } },

    // ── Set dressing (visual only)
    ...LOBBY.decor, ...SERVER.decor, ...VESTIBULE.decor, ...SET,

    // ── Lights (evening: warm lamps, cool server glow)
    { type: 'light', pos: [3.6, 2.6, -5.0], color: '#ffd2a1', intensity: 7, distance: 8 },
    { type: 'light', pos: [-3.2, 3.0, -6.5], color: '#ffe3c4', intensity: 6, distance: 9 },
    { type: 'light', pos: [-1.8, 4.6, -17.0], color: '#9cc8ff', intensity: 10, distance: 13 },
    { type: 'light', pos: [6.0, 4.6, -18.0], color: '#cfe0ff', intensity: 8, distance: 12 },
    { type: 'light', pos: [15.0, 5.2, -19.0], color: '#ffd6b8', intensity: 10, distance: 12 },
    { type: 'light', pos: [15.0, 3.0, -25.8], color: '#d7f3ff', intensity: 6, distance: 6 },
  ],
};

// ───────────────────────────── solution ─────────────────────────────

const lookFar: Vec3 = [-5.0, 0.3, -8.2];

export const solution: SolveStep[] = [
  { op: 'expect', signal: 'scanClear', value: false },
  { op: 'shot', name: '01-arrival' },
  // ── Lobby: through the visitor gate, try the staff door (badge yes, scanner no).
  { op: 'walkTo', to: [0, -4.4] },
  { op: 'walkTo', to: [3.0, -7.4], tol: 0.12 },
  { op: 'look', yaw: 0, pitch: -4 },
  { op: 'shot', name: '02-badge-lane' },
  { op: 'walkTo', to: [3.0, -9.15], tol: 0.12 },
  { op: 'wait', steps: 6 },
  { op: 'expect', signal: 'badge', value: true },
  { op: 'expect', signal: 'scanClear', value: false },
  // Remove the bag from the scanner.
  { op: 'walkTo', to: [3.0, -8.0] },
  { op: 'walkTo', to: [-4.0, -7.1], tol: 0.1 },
  { op: 'lookAt', target: bag.pos },
  { op: 'grab', expect: 'bag' },
  { op: 'look', yaw: 20, pitch: -15 },
  { op: 'wait', steps: 4 },
  { op: 'expect', signal: 'scanClear', value: true },
  { op: 'shot', name: '03-bag-held-scanner-clear' },
  { op: 'lookAt', target: lookFar },
  { op: 'drop' },
  { op: 'wait', steps: 30 },
  { op: 'expect', signal: 'scanClear', value: true },
  // Stand in the badge laser: the door opens.
  { op: 'walkTo', to: [3.0, -8.0] },
  { op: 'walkTo', to: [3.0, -9.15], tol: 0.12 },
  { op: 'wait', steps: 50 },
  { op: 'shot', name: '04-staff-door-open' },
  // ── Server hall: the firewall is 4.5 m up. Enlarge the cabinet into it.
  { op: 'walkTo', to: [3.0, -11.2] },
  { op: 'look', yaw: 18, pitch: 14 },
  { op: 'shot', name: '05-server-hall' },
  { op: 'expect', signal: 'firewall', value: false },
  { op: 'walkTo', to: [6.3, -13.0], tol: 0.1 },
  { op: 'lookAt', target: cabinetS.pos },
  { op: 'grab', expect: 'cabinet' },
  { op: 'shot', name: '06-cabinet-held-near' },
  { op: 'rotate', steps: -6 },
  { op: 'walkTo', to: [6.3, -11.0], tol: 0.1 },
  { op: 'lookAt', target: [6.3, 2.6, ZF] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 4.8 },
  // Held props count: the carried cabinet already cuts the beam (the door latches before the drop).
  { op: 'expect', signal: 'firewall', value: true },
  { op: 'shot', name: '07-cabinet-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'firewall', value: true },
  { op: 'walkTo', to: [2.4, -11.4] },
  { op: 'lookAt', target: [4.2, 3.9, ZF] },
  { op: 'shot', name: '08-firewall-blocked' },
  // ── To the height check.
  { op: 'walkTo', to: [8.9, -14.0] },
  { op: 'walkTo', to: [8.9, -21.0] },
  { op: 'walkTo', to: [11.4, -21.0] },
  { op: 'lookAt', target: [16.0, 1.4, ZH] },
  { op: 'shot', name: '09-height-check' },
  { op: 'expect', signal: 'loClear', value: false },
  { op: 'expect', signal: 'hiBlocked', value: false },
  // Pick the cabinet out of the bottom laser…
  { op: 'walkTo', to: [13.6, -20.2], tol: 0.1 },
  { op: 'lookAt', target: cabinetV.pos },
  { op: 'grab', expect: 'tapes' },
  // …and put it up on the mainframe: aim above it at the far wall, let gravity do the rest.
  { op: 'walkTo', to: [15.0, -20.4], tol: 0.1 },
  { op: 'lookAt', target: [19.9, 4.4, ZH] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 1.3 },
  { op: 'shot', name: '10-cabinet-over-mainframe' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'hiBlocked', value: true },
  { op: 'expect', signal: 'loClear', value: true },
  { op: 'lookAt', target: [18.3, 2.6, ZH] },
  { op: 'shot', name: '11-height-check-passed' },
  // ── NEXT SPRINT
  { op: 'walkTo', to: [15.0, -23.0] },
  { op: 'walkTo', to: [15.0, -25.0] },
  { op: 'walkTo', to: [15.0, -26.3] },
];
