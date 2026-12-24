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
 *
 * Look (docs/ART_BIBLE.md): three moods. The lobby is a checkpoint staged as a theatre: a travertine foyer in the last sun, a
 * proscenium with bulbs and box office on the visitor gate, behind it a dark stage with lanterns on the luggage and on the star
 * where the visitor is the badge; the red carpet runs into a painted corridor in forced perspective. The server hall is a
 * black-blue cathedral: steel frames with pointed arches carry the cable trays, stars and network diagrams are painted on the
 * vault, a rose window has the firewall laser in its hub, every rack has a patron saint, a side aisle its votive niches; an organ
 * of coolant pipes, one slit of sunset. The height check is a bank vault: round portal and open leaf around the exit, deposit
 * boxes, a load-bearing mainframe, a clerestory that throws the last sun over the top laser. The sun stands in the west, 12° high.
 *   colliders   boxes, unchanged and hidden (`hide`); decor models on the same bounds draw them (`fit`, landmarks 1060 – 1069)
 *   kept clear  the laser lines, the throw of the cabinet (x 4 … 8.5, z -20 … -11), the air over the mainframe, all walkways
 */
import type { ArchDef, ArchShape, DecorDef, DecorKind, LevelDef, SignDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, ArchRoom, archRoom, finishRoom, heightScale, lettering, pane, run } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, exitAt, onFloor, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────
// Every surface gets a finish below, so the rooms are all plain 'wall': a material that never shows would still be loaded.

/** Lobby: foyer (south of the visitor gate) and stage (north of it). */
const L: RoomSpec = {
  x0: -6, z0: -10, x1: 6, z1: 0, height: 3.8, floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 'n', at: 3.0, width: 1.6, height: 2.6 }],
  windows: [
    { side: 's', at: -3.0, width: 4.4, height: 2.3, sill: 0.5, glass: true },
    { side: 's', at: 3.0, width: 4.4, height: 2.3, sill: 0.5, glass: true },
    { side: 'w', at: -3.0, width: 3.6, height: 2.3, sill: 0.5, glass: true },
  ],
};
const HS = 6.0;
/** Server hall. */
const S: RoomSpec = {
  x0: -6, z0: -24, x1: 10, z1: -10.2, height: HS, omit: ['s'], floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 'e', at: -21, width: 1.6, height: 2.6 }],
  windows: [{ side: 'n', at: 2.0, width: 9.0, height: 1.5, sill: 3.9, glass: true }],
};
const HV = 7.0;
/** Vault (height check). */
const V: RoomSpec = {
  x0: 10.2, z0: -24, x1: 20, z1: -14, height: HV, omit: ['w'], floor: 'wall', ceiling: 'wall', lights: false,
  doors: [{ side: 'n', at: 15.0, width: 1.6, height: 2.6 }],
  windows: [{ side: 's', at: 15.0, width: 6.0, height: 2.0, sill: 3.2, glass: true }],
};
/** Lift chamber behind the vault door. */
const E: RoomSpec = { x0: 13.4, z0: -27.4, x1: 16.6, z1: -24.2, height: 3.6, omit: ['s'], floor: 'wall', ceiling: 'wall', lights: false };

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

/** A decor model on the bounds of a cluster of boxes, standing on its floor; a quarter turn swaps its width and depth. */
function fit(boxes: SolidDef[], kind: DecorKind, opts: FitOpts = {}): DecorDef {
  const { grow = [0, 0, 0], ...rest } = opts;
  const { min, max } = bounds(boxes);
  let sx = max[0] - min[0] + grow[0], sz = max[2] - min[2] + grow[2];
  const sy = max[1] - min[1] + grow[1];
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, sy, sz], onFloor: true });
}

/** A long box drawn as `n` units side by side along x. */
function fitRow(s: SolidDef, kind: DecorKind, n: number, variants: number[], opts: FitOpts = {}): DecorDef[] {
  const u = s.size[0] / n;
  return Array.from({ length: n }, (_, i) => decor(kind, [s.pos[0] - s.size[0] / 2 + u * (i + 0.5), s.pos[1] - s.size[1] / 2, s.pos[2]],
    { ...opts, variant: variants[i % variants.length], size: [u - 0.006, s.size[1], s.size[2]], onFloor: true }));
}

/** Potted plant: pot and foliage as boxes. */
function plant(x: number, z: number, h = 1.3): SolidDef[] {
  return [box([x, 0.25, z], [0.5, 0.5, 0.5], 'trim'), box([x, 0.5 + (h - 0.5) / 2, z], [0.62, h - 0.5, 0.62], 'grass')];
}

/**
 * Non-colliding hazard-bordered mounting plate on an x-facing wall behind a beam emitter/receiver.
 * `x` = wall surface, `dir` = +1 if the room is on the +x side of that surface, −1 otherwise.
 */
function mount(x: number, y: number, z: number, dir: 1 | -1): SolidDef[] {
  const s = 0.34;
  return [
    box([x + dir * 0.006, y, z], [0.012, s, s], 'hazard', NC),
    box([x + dir * 0.01, y, z], [0.012, s - 0.1, s - 0.1], 'metal', NC),
  ];
}

/** Post that carries a beam housing. */
function post(x: number, z: number, h: number, y = 0): SolidDef {
  return box([x, y + h / 2, z], [0.12, h, 0.12], 'metal');
}

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

/** Visitor gate: a walk-through "metal detector" arch (2.3 m) with the counter laser inside, knee-high barriers either side. */
const GATE: SolidDef[] = [
  post(-0.8, -3.3, 2.3), post(0.8, -3.3, 2.3),
  box([0, 2.36, -3.3], [1.74, 0.14, 0.16], 'metal'),
  boxFromTo([-6.0, 1.0, -3.36], [-0.86, 1.04, -3.24], 'metal'),
  boxFromTo([0.86, 1.0, -3.36], [6.0, 1.04, -3.24], 'metal'),
];
const BARRIER: SolidDef[] = [
  boxFromTo([-6.0, 0, -3.33], [-0.86, 1.0, -3.27], 'glass'),
  boxFromTo([0.86, 0, -3.33], [6.0, 1.0, -3.27], 'glass'),
];
/** Bag scanner: conveyor, emitter posts, X-ray tunnel. */
const SCANNER: SolidDef[] = [
  boxFromTo([-5.2, 0, -6.5], [-1.6, 0.8, -5.7], 'metal'),
  post(-5.15, -6.1, 0.65, 0.8), post(-1.65, -6.1, 0.65, 0.8),
  boxFromTo([-2.95, 0.8, -6.56], [-2.05, 1.65, -6.5], 'wallAccent'),
  boxFromTo([-2.95, 0.8, -5.7], [-2.05, 1.65, -5.64], 'wallAccent'),
  boxFromTo([-2.95, 1.65, -6.56], [-2.05, 1.75, -5.64], 'wallAccent'),
];
/** Stand of the X-ray monitor and the monitor. */
const STAND = box([MON_X, 0.6, -5.15], [0.08, 1.2, 0.08], 'metal', { finish: { name: 'blackSteel', tint: '#9a8a78' } });
const XRAY_TV = box([MON_X, 1.45, -5.15], [0.62, 0.42, 0.06], 'trim');
const SOFA: SolidDef[] = [boxFromTo([-5.2, 0, -1.3], [-2.0, 0.42, -0.5], 'wallAccent'), boxFromTo([-5.2, 0.42, -0.62], [-2.0, 0.95, -0.42], 'wallAccent')];
const COFFEE = boxFromTo([-4.2, 0, -2.4], [-3.0, 0.38, -1.8], 'wood');
/** Security desk: one solid counter (the mug rests on its flat top at 1.1 m). */
const DESK: SolidDef[] = [boxFromTo([2.2, 0, -6.1], [5.6, 1.05, -5.3], 'wallAccent'), boxFromTo([2.15, 1.05, -6.15], [5.65, 1.1, -5.25], 'wood')];
const CCTV: SolidDef[] = [box([3.2, 1.3, -6.0], [0.6, 0.38, 0.05], 'trim'), box([3.95, 1.3, -6.0], [0.6, 0.38, 0.05], 'trim')];
/** Badge lane in front of the staff door: posts + rails up to the wall. */
const LANE: SolidDef[] = [
  post(2.0, -9.2, 1.4), post(4.0, -9.2, 1.4),
  boxFromTo([1.97, 0, -10.0], [2.03, 1.0, -9.26], 'metal'),
  boxFromTo([3.97, 0, -10.0], [4.03, 1.0, -9.26], 'metal'),
];
const PLANTS_L = [plant(-5.5, -9.4, 1.5), plant(5.5, -0.5, 1.4), plant(-1.6, -0.5)];

/**
 * Overhead cable tray (colliding) above every rack row. Its underside leaves 1.3 m of headroom over
 * the 2.2 m rack tops, so nobody can stand on a rack: without it, a scale-1 cabinet parked by the
 * cooling units was a step stool (cabinet → cooling unit → rack top), and a hop on a rack under the
 * firewall line blocked the 4.5 m beam with no enlarging at all (probed). As wide as the rack, so you
 * can't perch on a rack's edge beside it either; its own top (3.56 m) is out of reach of any
 * scale-1 stack in this room.
 */
const TRAY_Y = 3.5;
const ROWS = [-4.4, -1.8, 0.8];
const RACK_Z: Vec2 = [-22.0, -12.6];
const RACK_H = 2.2;
/** Server rack rows (long axis z), cable tray above. */
const RACKS: SolidDef[] = ROWS.flatMap((x) => [
  box([x, RACK_H / 2, (RACK_Z[0] + RACK_Z[1]) / 2], [0.9, RACK_H, RACK_Z[1] - RACK_Z[0]], 'metal'),
  box([x, TRAY_Y + 0.03, (RACK_Z[0] + RACK_Z[1]) / 2], [0.9, 0.06, RACK_Z[1] - RACK_Z[0] + 0.2], 'metal'),
]);
/** Cooling units: 1.1 m (at 2.0 m a scale-1 cabinet parked on one was a step up onto the cable trays); UPS cabinets. */
const COOLING = boxFromTo([-5.9, 0, -23.9], [-2.6, 1.1, -23.0], 'metal');
const UPS = boxFromTo([6.2, 0, -23.9], [9.9, 0.9, -23.2], 'metal');

/** Height check: the mainframe, waiting bench and plants. */
const MAINFRAME = boxFromTo([MF.x0, 0, MF.z0], [MF.x1, MF.top, MF.z1], 'metal');
const BENCH = boxFromTo([10.6, 0, -23.6], [12.6, 0.45, -23.0], 'wood');
const PLANTS_V = [plant(19.4, -23.4, 1.6), plant(19.4, -14.6, 1.6)];

// ───────────────────────────── palette ─────────────────────────────

/** Theatre joinery is mahogany: the same grain, redder and darker. Thin beads are gilt paint: narrow polished brass breaks into dashes. */
const WALNUT = 'walnut' as const, MAHOGANY = 'walnut#a8705a' as const, BRASS = 'brass' as const, GILT = 'paint#8f6a3c' as const, BLACK = 'paint#15171b' as const;
const OXBLOOD = '#5d1a22', BANK = '#4b5f55', WINE = '#8a1826', CREAM = '#ecdcb8', STAR = '#c08a35', LASER = '#c8261a';
const WARM = '#ffdcae', AMBER = '#ffc684', COLD = '#cfe2ff', BLUE = '#3f7dff', ALTAR = '#ff9440';

/** Middles (z) of the two windows over TRUST: the open one and the shut one. */
const CLEAR_Z = [-20.97, -17.93] as const;

/** Models of this level only (tools/blender/landmarks/l106.py). */
const mark = (variant: number, pos: Vec3, size: Vec3, opts: DecorOpts = {}): DecorDef => decor('landmark', pos, { variant, size, onFloor: true, ...opts });

// ───────────────────────────── decor ─────────────────────────────

const LOBBY_DECOR: DecorDef[] = [
  // The theatre: front with box office and footlights, luggage stage, badge lane, three bars of stage lanterns.
  mark(1060, [0, 0, -3.3], [12, 3.8, 0.92]),
  mark(1060, [0, 0, -3.3], [3.1, 3.12, 0.76]),
  mark(1060, [4.14, 0, -3.3], [2.0, 2.95, 0.62]),
  mark(1061, [-3.4, 0, -6.1], [3.6, 2.2, 0.94]),
  mark(1069, [3.0, 0, -9.54], [2.2, 1.56, 0.92]),
  mark(1068, [-3.4, 3.8 - 0.29, -4.55], [4, 0.58, 0.5], { rotY: 180, onFloor: false }),
  mark(1068, [3.6, 3.8 - 0.29, -4.45], [4, 0.58, 0.5], { rotY: 180, onFloor: false }),
  mark(1068, [0.6, 3.8 - 0.29, -7.35], [4.6, 0.58, 0.5], { rotY: 180, onFloor: false }),
  // From the fly loft: the cloud, in two pieces.
  mark(1068, [-2.7, 3.8 - 0.29, -6.2], [3.0, 0.58, 0.1], { onFloor: false }),
  mark(1068, [2.5, 3.8 - 0.29, -6.2], [2.3, 0.58, 0.1], { onFloor: false }),
  // Velvet: swags under the header, legs beside the painted corridor, drapes at the windows.
  ...[-3.46, 3.46].map((x) => mark(1068, [x, 3.0, -2.98], [4.0, 0.62, 0.14], { onFloor: false })),   // two-sided: the stage sees them from behind
  decor('curtain', [-1.92, 0, -9.88], { size: [1.0, 3.62, 0.2], variant: 2, blocksPlayer: true }),
  decor('curtain', [1.66, 0, -9.88], { size: [0.72, 3.62, 0.2], variant: 3, blocksPlayer: true }),
  decor('curtain', [-5.5, 0, -0.12], { size: [0.8, 3.1, 0.18], variant: 3, rotY: 180, blocksPlayer: true }),
  decor('curtain', [-0.72, 0, -0.12], { size: [0.8, 3.1, 0.18], variant: 2, rotY: 180, blocksPlayer: true }),
  decor('curtain', [0.72, 0, -0.12], { size: [0.8, 3.1, 0.18], variant: 3, rotY: 180, blocksPlayer: true }),
  decor('curtain', [5.34, 0, -0.12], { size: [1.0, 3.1, 0.18], variant: 2, rotY: 180 }),
  // the east window is veiled: whoever comes from the box office sees it at a flat angle
  ...[1.49, 2.94, 4.39].map((x) => decor('curtain', [x, 0, -0.1], { size: [1.46, 3.06, 0.12], variant: 1, rotY: 180 })),
  // Foyer: the front row in the last sun, marble table, posts and rope towards the gate.
  fit(SOFA, 'landmark', { rotY: 180, variant: 1069, color: '#560e1a' }),
  fit([COFFEE], 'coffeeTable', { variant: 1 }),
  onFloor('magazineRack', -5.65, -2.25, 0, { size: [0.55, 1.1, 0.28], rotY: 90, variant: 1, blocksPlayer: true }),
  onFloor('deskClutter', -3.75, -2.1, 0.38, { size: [0.36, 0.13, 0.24], rotY: 14, variant: 3 }),
  onFloor('stanchion', -1.42, -2.55, 0, { size: [1.0, 1.0, 0.3], rotY: 90, variant: 0, blocksPlayer: true }),
  onFloor('stanchion', 1.42, -2.55, 0, { size: [1.0, 1.0, 0.3], rotY: 90, variant: 0, blocksPlayer: true }),
  againstWall(L, 'e', 'bench', -1.95, { size: [1.5, 0.45, 0.45], variant: 1, color: '#9a2430', blocksPlayer: true }),
  fit(PLANTS_L[1], 'tallPlant', { variant: 2, color: '#2a2320', grow: [0.2, 0.75, 0.2] }),
  fit(PLANTS_L[2], 'plant', { variant: 3, color: '#2a2320', grow: [0.1, 0.2, 0.1] }),
  wallDecor(L, 's', 'pictureFrame', 0, 1.85, { size: [0.5, 0.68, 0.04], variant: 3, label: { en: 'THE DIRECTOR (OF SECURITY)', ko: '연출 겸 보안 책임자' } }),
  wallDecor(L, 's', 'wallSconce', 0, 2.75, { size: [0.2, 0.4, 0.16], variant: 3 }),
  wallDecor(L, 'e', 'wallSconce', -0.95, 2.35, { size: [0.2, 0.4, 0.16], variant: 3 }),
  wallDecor(L, 'e', 'wallSconce', -2.95, 2.35, { size: [0.2, 0.4, 0.16], variant: 3 }),
  // Stage left: security desk with the guard's chair, monitors, a phone that never rings.
  fit(DESK, 'counter', { variant: 20 }),
  mark(1067, [3.2, 1.1, -6.0], [0.6, 0.45, 0.22], { rotY: 4, label: { en: 'LOBBY', ko: '로비' } }),
  mark(1067, [3.95, 1.1, -6.0], [0.61, 0.45, 0.22], { rotY: -4, label: { en: 'LASERS', ko: '레이저' } }),
  onFloor('deskLamp', 5.32, -5.82, 1.1, { rotY: 200, variant: 1, color: '#1f6a4c' }),
  onFloor('paperStack', 2.55, -5.6, 1.1, { rotY: -8, variant: 2 }),
  onFloor('officeChair', 3.65, -4.78, 0, { rotY: 168, variant: 3 }),
  onFloor('trashBin', 1.92, -5.45, 0, { variant: 3 }),
  onFloor('filmLight', 5.35, -7.35, 0, { size: [0.8, 2.15, 0.8], rotY: -118, variant: 1, color: '#7a1f26', blocksPlayer: true }),
  // past productions, on the wall behind the desk
  // (each in the middle of a field of the panelling)
  ...([['THE BADGE, 2019', '배지, 2019', 8, -4.06], ['TWELVE ANGRY SCANNERS', '12인의 성난 스캐너', 1, -4.967], ['WAITING FOR ACCESS', '권한을 기다리며', 0, -5.874]] as const).map(([en, ko, variant, z]) =>
    wallDecor(L, 'e', 'pictureFrame', z, 1.66, { size: [0.58, 0.78, 0.04], variant, label: { en, ko } })),
  againstWall(L, 'e', 'podium', -8.6, { size: [0.6, 1.15, 0.5], variant: 0, blocksPlayer: true }),
  // Pin rail of the fly loft, out of reach on the west wall.
  mark(1068, [-6 + 0.062, 3.09, -5.78], [1.3, 1.42, 0.12], { rotY: 90, onFloor: false }),
  // Stage right: monitor on its stand, cloakroom with everything that was taken away, a palm that has seen it all.
  decor('tvScreen', XRAY_TV.pos, { size: XRAY_TV.size, variant: 2, label: { en: 'THREAT LEVEL: VIBES', ko: '위협 수준: 분위기' } }),
  againstWall(L, 'n', 'locker', -4.2, { size: [1.5, 1.8, 0.5], variant: 1, color: '#235049', blocksPlayer: true }),
  onFloor('boxStack', -4.2, -9.74, 1.8, { size: [1.1, 0.5, 0.44], variant: 3 }),
  onFloor('coatRack', -5.55, -8.25, 0, { rotY: 60, variant: 4, blocksPlayer: true }),
  fit(PLANTS_L[0], 'plant', { variant: 3, color: '#2a2320', grow: [0.1, 0.35, 0.1] }),
  wallDecor(L, 'n', 'exitSign', 3.0, 3.12, { size: [0.44, 0.22, 0.06], variant: 2 }),
  wallDecor(L, 'n', 'fireExtinguisher', 4.42, 0.72, { variant: 3 }),
  decor('cctvCamera', [5.86, 3.05, -9.8], { size: [0.2, 0.24, 0.4], rotY: -50, variant: 3 }),
];

/**
 * Racks back to back, both aisles face blinking fronts; the back of the first row is a plain wall of panels (solids). Six models that
 * differ by a centimetre in size, never two of a kind side by side.
 */
const RACK_DECOR: DecorDef[] = ROWS.flatMap((x, r) => (r ? [-1, 1] : [1]).flatMap((side) => {
  const n = 9, u = (RACK_Z[1] - RACK_Z[0]) / n;
  return Array.from({ length: n }, (_, i) => {
    const t = (r * 2 + i * 5 + (side > 0 ? 3 : 0)) % 6, d = t > 2 ? 0.46 : 0.45;
    return decor('landmark', [x + (side * d) / 2, 0, RACK_Z[0] + u * (i + 0.5)], { variant: 1063, size: [1.02 + 0.01 * (t % 3), RACK_H, d], rotY: side * 90, onFloor: true });
  });
}));

/** The hall is a ship of four steel frames; the laser runs in the middle of a bay, between the frames beside the rose window. */
const FRAMES = [-12.5, -15.5, -18.5, -21.5];
const BAYS: Vec2[] = [S.z1, ...FRAMES, S.z0].slice(1).map((z, i) => [z, [S.z1, ...FRAMES][i]]);
/** Middle of the full bays: niches, pendants. */
const BAY_MID = [-14.0, -17.0, -20.0];

const SERVER_DECOR: DecorDef[] = [
  ...RACK_DECOR,
  // Frames with pointed arches that carry the cable trays, a net of ribs on the ceiling between them.
  ...FRAMES.map((z) => mark(1064, [2, 4.676, z], [15.96, 2.64, 0.3], { onFloor: false })),
  ...BAYS.map(([z0, z1]) => mark(1062, [2, 5.918, (z0 + z1) / 2], [15.94, 0.16, z1 - z0], { onFloor: false })),
  // Steel arches on the ends of the rows.
  ...ROWS.flatMap((x) => [mark(1062, [x, 0.01, RACK_Z[1] + 0.031], [0.88, 2.16, 0.02]), mark(1062, [x, 0.01, RACK_Z[0] - 0.031], [0.88, 2.16, 0.02], { rotY: 180 })]),
  // Side aisle: dead drives and candles in the niches.
  ...BAY_MID.map((z, i) => mark(1066, [-6 - 0.062, 1.02, z], [0.54 + 0.01 * i, 0.6, 0.1], { rotY: 90 })),
  // Rose window with the firewall laser in its hub; a small one catches the beam at the other end.
  mark(1062, [-6 + 0.062, FW_Y, ZF], [2.84, 2.84, 0.12], { rotY: 90, onFloor: false }),
  mark(1062, [10 - 0.052, FW_Y, ZF], [1.3, 1.3, 0.1], { rotY: -90, color: '#ff5a3c', onFloor: false }),
  // Lancets of the same glass: tall ones in the open hall, short ones over the pipes beside the rose.
  mark(1062, [5.1, 0.12, -10.2 - 0.018], [1.3, 4.84, 0.03], { rotY: 180 }),
  mark(1062, [10 - 0.018, 0.12, -11.32], [1.3, 4.84, 0.03], { rotY: -90 }),
  ...[7.4, 9.05].map((x) => mark(1062, [x, 0.96, -24 + 0.018], [1.3, 4.0, 0.03])),
  ...[-14.0, -11.4].map((z) => mark(1062, [-6 + 0.018, 2.92, z], [1.1, 2.1, 0.03], { rotY: 90 })),
  // every aisle ends in a window of its own, and those are amber: somebody left the light on
  mark(1062, [-0.5, 0.12, -24 + 0.018], [1.5, 3.5, 0.03], { color: ALTAR }),
  ...[-3.1, -0.5].map((x) => mark(1062, [x, 0.12, -10.2 - 0.018], [1.1, 3.4, 0.03], { rotY: 180, color: ALTAR })),
  // where a rule hangs there is no window, only its blind arch
  mark(1062, [7.1, 0.12, -10.2 - 0.012], [2.2, 4.84, 0.02], { rotY: 180 }),
  mark(1062, [9.05, 0.12, -10.2 - 0.012], [1.4, 4.84, 0.02], { rotY: 180 }),
  mark(1062, [10 - 0.012, 0.12, -14.0], [1.9, 4.84, 0.02], { rotY: -90 }),
  // Organ of coolant pipes on the cooling units.
  mark(1063, [-4.25, 1.1, -23.66], [3.3, 4.68, 0.5], { blocksPlayer: true }),
  ...fitRow(COOLING, 'coolingUnit', 3, [0]),
  ...fitRow(UPS, 'locker', 4, [2, 2], { color: '#2c3644' }),
  // Operator's place under the window.
  againstWall(S, 'n', 'desk', 3.1, { size: [2.6, 0.75, 0.85], variant: 1, blocksPlayer: true }),
  onFloor('monitor', 2.35, -23.7, 0.75, { size: [0.62, 0.46, 0.22], rotY: 14, variant: 2 }),
  onFloor('monitor', 3.1, -23.78, 0.75, { size: [0.62, 0.46, 0.22], variant: 4, label: { en: 'ALL SYSTEMS NOMINAL-ISH', ko: '전 시스템 대체로 정상' } }),
  onFloor('monitor', 3.85, -23.7, 0.75, { size: [0.62, 0.46, 0.22], rotY: -14, variant: 4, label: { en: 'OPEN TICKETS: 9,999+', ko: '미해결 티켓: 9,999+' } }),
  onFloor('paperStack', 4.05, -23.4, 0.75, { rotY: -12, variant: 3 }),
  onFloor('laptop', 2.2, -23.35, 0.75, { rotY: 16, variant: 1 }),
  onFloor('officeChair', 3.0, -22.75, 0, { rotY: 200, variant: 3, blocksPlayer: true }),
  wallDecor(S, 'n', 'tvScreen', 3.1, 2.45, { size: [2.5, 1.42, 0.08], variant: 7 }),
  onFloor('trolley', 5.28, -23.42, 0, { rotY: 86, variant: 0, blocksPlayer: true }),
  wallDecor(S, 'e', 'fireExtinguisher', -22.45, 0.72, { variant: 4 }),
  wallDecor(S, 's', 'fireExtinguisher', 1.75, 0.72, { variant: 4 }),
  wallDecor(S, 's', 'exitSign', 3.0, 3.05, { size: [0.44, 0.22, 0.06], variant: 3 }),
];

const VAULT_DECOR: DecorDef[] = [
  // The way out: round portal with the leaf swung open beside it.
  mark(1064, [15.0, 0, -24 + 0.034], [4.2, 3.76, 0.06]),
  mark(1065, [11.72, 0, -24 + 0.28], [3.4, 3.24, 0.55], { blocksPlayer: true }),
  mark(1067, [(MF.x0 + MF.x1) / 2, 0, (MF.z0 + MF.z1) / 2], [3.2, MF.top, 3.4], { rotY: -90 }),
  // Safe-deposit boxes: south and west wall in steel.
  mark(1066, [11.9, 0.1, -14 - 0.018], [2.4, 2.41, 0.03], { rotY: 180, color: '#59636d' }),
  mark(1066, [18.4, 0.1, -14 - 0.018], [2.4, 2.4, 0.03], { rotY: 180, color: '#8b939b' }),
  mark(1066, [10.2 + 0.018, 0.1, -15.45], [2.4, 2.41, 0.03], { rotY: 90, color: '#59636d' }),
  fit([BENCH], 'bench', { variant: 4, color: '#5b666f' }),
  fit(PLANTS_V[0], 'plant', { variant: 2, color: '#23272c' }),
  // People wait here to be measured, under those who measured up. East of the middle: what is thrown at the lasers comes to rest further west.
  onFloor('rug', 16.05, -15.05, 0, { size: [2.7, 0.012, 1.8], variant: 2, color: '#4a141c' }),
  againstWall(V, 's', 'armchair', 15.45, { variant: 2, color: '#6e2c25', blocksPlayer: true, gap: 0.12 }),
  againstWall(V, 's', 'armchair', 16.65, { variant: 2, color: '#6e2c25', rotY: 172, blocksPlayer: true, gap: 0.14 }),
  againstWall(V, 's', 'sideTable', 16.05, { variant: 2, gap: 0.16 }),
  onFloor('deskLamp', 16.05, -14.38, 0.5, { rotY: 180, variant: 1, color: '#1f6a4c' }),
  wallDecor(V, 's', 'pictureFrame', 15.6, 1.75, { size: [0.62, 0.82, 0.04], variant: 1, label: { en: 'TALLEST EMPLOYEE 2023', ko: '2023 최장신 직원' } }),
  wallDecor(V, 's', 'pictureFrame', 16.5, 1.75, { size: [0.62, 0.82, 0.04], variant: 2, label: { en: 'TALLEST EMPLOYEE 2024', ko: '2024 최장신 직원' } }),
  wallDecor(V, 'n', 'wallClock', 18.24, 3.3, { size: [0.5, 0.5, 0.07], variant: 5 }),
];

const LIFT_DECOR: DecorDef[] = [
  mark(1066, [13.4 + 0.018, 0.1, -25.8], [3.0, 2.4, 0.03], { rotY: 90, color: '#d8c69a' }),
  mark(1066, [16.6 - 0.018, 0.1, -25.8], [3.0, 2.4, 0.03], { rotY: -90, color: '#d8c69a' }),
  // velvet closes the gaps beside the cab
  ...[13.76, 16.24].map((x) => decor('curtain', [x, 0, -25.42], { size: [0.7, 3.3, 0.16], variant: 0, blocksPlayer: true })),
];

// ───────────────────────────── architecture ─────────────────────────────

const RL = archRoom(L), RS = archRoom(S), RV = archRoom(V), RE = archRoom(E);
/** Foyer and stage are one room for the walls, two for floor and ceiling; the theatre front stands between them. */
const FOYER = RL.part(-6, -3.02, 6, 0), STAGE = RL.part(-6, -10, 6, -3.58);
const FZ = -3.3;

/**
 * Painted backdrop on the north wall: a corridor of arches in forced perspective, drawn for an eye at 1.6 m on the axis of
 * the gate. The red carpet of the lobby runs up to the wall and goes on in the picture.
 */
function backdrop(): ArchShape[] {
  const VY = 1.6, HALF = 1.62, TOP = 2.74, N = 5, Q = 0.7;
  const wall = ['#0f3036', '#1a474b', '#2f6d69', '#739c86', '#c9bb87'], shade = ['#0b252b', '#13393d', '#255b58', '#5f8672', '#b3a270'];
  const line = ['#c39a54', '#b99a62', '#b8a679', '#d5c491', '#efdda6'];
  const s = (k: number): number => Q ** k;
  const base = (k: number): number => VY * (1 - s(k)) + 0.012 * s(k);
  const half = (k: number): number => 1.26 * s(k), spring = (k: number): number => VY - 0.24 * s(k);
  const arc = (k: number, a: number, b: number, n = 72): Vec2[] => Array.from({ length: n + 1 }, (_, i) => {
    const t = ((a + ((b - a) * i) / n) * Math.PI) / 180;
    return [half(k) * Math.cos(t), spring(k) + half(k) * Math.sin(t)];
  });
  const out: ArchShape[] = [];
  // floor from arch to arch: tiles that shrink, and the carpet
  for (let k = 0; k < N; k++) {
    const y0 = base(k), y1 = base(k + 1), w = half(k);
    out.push({ t: 'rect', x: -w, y: y0, w: 2 * w, h: y1 - y0, color: shade[Math.min(k + 1, 4)] });
    for (let c = -3; c < 3; c++) {
      if ((c + k) % 2 === 0) continue;
      const u = 1.26 / 3;
      out.push({ t: 'poly', pts: [[c * u * s(k), y0], [(c + 1) * u * s(k), y0], [(c + 1) * u * s(k + 1), y1], [c * u * s(k + 1), y1]], color: line[k] });
    }
    out.push({ t: 'poly', pts: [[-0.62 * s(k), y0], [0.62 * s(k), y0], [0.62 * s(k + 1), y1], [-0.62 * s(k + 1), y1]], color: ['#7d1622', '#8d2127', '#a23a30', '#bf6a45', '#dba064'][k] });
  }
  // the light at the end, somebody waiting in it
  out.push({ t: 'poly', pts: [[-half(N - 1), base(N)], ...arc(N - 1, 180, 0).map((p): Vec2 => [p[0], p[1]]), [half(N - 1), base(N)]], color: '#f4cf8e' });
  // walls of the corridor, one after the other
  for (let k = N - 1; k >= 0; k--) {
    const inner: Vec2[] = [[-half(k), base(k)], ...arc(k, 180, 0), [half(k), base(k)]];
    const outer: Vec2[] = k === 0 ? [[HALF, base(0)], [HALF, TOP], [-HALF, TOP], [-HALF, base(0)]]
      : [[half(k - 1), base(k)], ...arc(k - 1, 0, 180), [-half(k - 1), base(k)]];
    out.push({ t: 'poly', pts: [...inner, ...outer], color: wall[k] });
    // lit from the left: the right flank is darker
    const ri: Vec2[] = [...arc(k, 90, 0, 36), [half(k), base(k)]];
    const ro: Vec2[] = k === 0 ? [[HALF, base(0)], [HALF, TOP], [0, TOP]] : [[half(k - 1), base(k)], ...arc(k - 1, 0, 90, 36)];
    out.push({ t: 'poly', pts: [...ri, ...ro], color: shade[k] });
    out.push({ t: 'line', pts: inner, w: 0.05 * s(k), color: line[k] });
    out.push({ t: 'rect', x: -0.055 * s(k), y: spring(k) + half(k) - 0.045 * s(k), w: 0.11 * s(k), h: 0.17 * s(k), color: line[k] });
  }
  // somebody waits in the light: coat, hat, briefcase, long shadow
  const f = base(3) + 0.03, q = s(3), ink = '#231418';
  const man = (pts: Vec2[], color = ink): ArchShape => ({ t: 'poly', color, pts: pts.map(([x, y]): Vec2 => [x * q + 0.03, y * q + f]) });
  out.push(
    { t: 'poly', pts: [[-0.02, f], [0.09, f], [0.34, base(2) + 0.02], [0.14, base(2) + 0.02]], color: '#6d3a34' },
    man([[-0.17, 0], [-0.02, 0], [-0.02, 0.07], [-0.03, 0.62], [-0.12, 0.62], [-0.12, 0.07], [-0.17, 0.045]]),
    man([[0.02, 0], [0.17, 0], [0.17, 0.045], [0.12, 0.07], [0.12, 0.62], [0.03, 0.62], [0.02, 0.07]]),
    man([[-0.2, 0.3], [0.2, 0.3], [0.155, 0.72], [0.2, 0.98], [0.15, 1.1], [0.05, 1.14], [-0.05, 1.14], [-0.15, 1.1], [-0.2, 0.98], [-0.155, 0.72]]),
    man([[-0.19, 1.03], [-0.14, 0.99], [-0.2, 0.5], [-0.255, 0.5]]), man([[0.19, 1.03], [0.14, 0.99], [0.22, 0.47], [0.275, 0.49]]),
    man([[0.13, 0.2], [0.42, 0.2], [0.42, 0.42], [0.31, 0.42], [0.31, 0.47], [0.24, 0.47], [0.24, 0.42], [0.13, 0.42]], '#3a1f1c'),
    { t: 'circle', x: 0.03, y: f + 1.25 * q, r: 0.105 * q, color: ink },
    man([[-0.21, 1.31], [0.21, 1.31], [0.2, 1.345], [0.115, 1.355], [0.1, 1.47], [0.03, 1.455], [-0.04, 1.475], [-0.105, 1.45], [-0.115, 1.355], [-0.2, 1.345]]),
  );
  // seams of the canvas flat
  for (const x of [-0.54, 0.66]) out.push({ t: 'rect', x: x - 0.004, y: base(0), w: 0.005, h: TOP - base(0), color: '#143a3e' });
  return out;
}

const star = (r: number, r2: number): Vec2[] => Array.from({ length: 10 }, (_, i) => {
  const a = Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r2 : r;
  return [q * Math.cos(a), q * Math.sin(a)];
});

const LOBBY_ARCH: ArchDef[] = arch(
  RL.skin({ floor: { name: 'oakPlank', tint: '#6b4a3a', turn: 90 }, walls: { name: 'limewash', tint: '#d9c7a8' }, n: { name: 'plaster', tint: '#2a1014' }, ceiling: { name: 'smoothCeiling', tint: '#15161a' } }),
  // foyer: book-matched marble up to a gilt line, warm stone underfoot, gilded coffers
  RL.wall('e', { kind: 'field', finish: { name: 'marbleWhite', tint: '#e6dccd' }, size: [1.18, 1.51], book: true, joint: 'paint#7d6641', s: [-3.54, 0], y: [0, 3.02] }),
  RL.wall('w', { kind: 'field', finish: { name: 'marbleWhite', tint: '#e6dccd' }, size: [1.26, 1.51], book: true, joint: 'paint#7d6641', s: [-5.04, 0], y: [0, 3.02] }),
  RL.wall('s', { kind: 'field', finish: { name: 'marbleWhite', tint: '#e6dccd' }, size: [1.2, 1.51], book: true, joint: 'paint#7d6641', y: [0, 3.02] }),
  FOYER.add({ kind: 'floor', finish: { name: 'limestone', tint: '#a8926f' } }),
  RL.add({ kind: 'inlay', pattern: 'lines', mat: 'marbleDark', w: 0.16, lines: [[-5.84, -2.92, 5.84, -2.92], [-5.84, -0.24, 5.84, -0.24], [-5.76, -2.84, -5.76, -0.32], [5.76, -2.84, 5.76, -0.32]] }),
  // the carpet of the visitors, and the one that ends under the badge laser
  RL.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#7a1522' }, rects: [[-0.62, -9.98, 0.62, -0.02], [0.62, -9.98, 3.94, -8.3]], edge: BRASS, edgeW: 0.022 }),
  FOYER.top({ kind: 'coffers', mat: WALNUT, grid: [5, 1], rib: 0.34, depth: 0.26, steps: 2, field: { name: 'limewash', tint: '#b3a58c' }, bead: GILT }),
  // stage: walnut to the shoulder, oxblood above, everything over it black
  RL.wall('w', { kind: 'field', finish: { name: 'plaster', tint: OXBLOOD }, s: [-10, -5.06], y: [2.4, 3.8] }, { kind: 'panelling', mat: MAHOGANY, style: 'raised', s: [-10, -5.06], y: [0, 2.42], rows: [1, 2.2], pitch: 0.98, bead: GILT, cap: MAHOGANY }),
  RL.wall('e', { kind: 'field', finish: { name: 'plaster', tint: OXBLOOD }, s: [-10, -3.56], y: [2.4, 3.8] }, { kind: 'panelling', mat: MAHOGANY, style: 'raised', s: [-10, -3.56], y: [0, 2.42], rows: [1, 2.2], pitch: 0.98, bead: GILT, cap: MAHOGANY }),
  RL.wall('n', { kind: 'field', finish: { name: 'plaster', tint: OXBLOOD }, s: [-6, -2.1], y: [2.4, 3.8] }, { kind: 'panelling', mat: MAHOGANY, style: 'raised', s: [-6, -2.1], y: [0, 2.42], rows: [1, 2.2], pitch: 0.98, bead: GILT, cap: MAHOGANY }),
  RL.wall('n', { kind: 'field', finish: { name: 'plaster', tint: OXBLOOD }, s: [1.85, 6], y: [2.4, 3.8] }, { kind: 'panelling', mat: MAHOGANY, style: 'raised', s: [1.85, 6], y: [0, 2.42], rows: [1, 2.2], pitch: 0.98, bead: GILT, cap: MAHOGANY }),
  RL.wall('esw', { kind: 'moulding', profile: 'skirtTall', mat: 'marbleDark', s: [-6, 6] }),
  RL.wall('ew', { kind: 'moulding', profile: 'corniceSmall', mat: 'paint#2a1512', s: [-10, -3.6] }),
  RL.wall('esw', { kind: 'moulding', profile: 'line', mat: GILT, at: 3.02, s: [-3.0, 0] }),
  RL.wall('sw', { kind: 'surround', style: 'bronze', to: 'windows' }, { kind: 'glazing', mat: 'paint#1d1512', cols: 4, rows: 1, transom: 2.2 }),
  RL.wall('n', { kind: 'surround', style: 'bronze', to: 'doors' }),
  RL.paint('n', [0, 0], backdrop(), { wear: 0.02 }),
  // stage floor: a star where the visitor stands in the laser, tape where the guard likes to see people
  RL.paint('floor', [3.0, -9.18], [{ t: 'circle', x: 0, y: 0, r: 0.5, hole: 0.465, color: STAR }, { t: 'poly', pts: star(0.41, 0.165), color: STAR }], { wear: 0.04 }),
  RL.paint('floor', [-3.9, -7.25], [{ t: 'rect', x: -0.42, y: -0.035, w: 0.84, h: 0.07, turn: 45, color: '#e8dfc8' }, { t: 'rect', x: -0.42, y: -0.035, w: 0.84, h: 0.07, turn: -45, color: '#e8dfc8' }, lettering('SUSPECT', 0.13, '#e8dfc8', { align: 'c', y: -0.62, style: 'stencil' })], { wear: 0.1 }),
  // fly loft: gridiron, ropes from the clouds to the pin rail (the borders of black cloth are solids)
  STAGE.top({ kind: 'cells', mat: 'paint#24272b', cell: 0.62, depth: 0.07, drop: 0.04, blade: 0.022, back: 'paint#15161a' }),
  ...[[-3.51, -6.02], [-1.89, -5.84], [1.88, -5.66], [3.12, -5.48]].map(([x, z], i) => run('conduit', [[x, 3.66 - 0.02 * i, -6.25], [x - 0.3, 3.66 - 0.02 * i, z], [-5.88, 3.66 - 0.02 * i, z]], { r: 0.011, mat: 'rubber#c2a673' })),
);

/** Half outline of a pointed arch round x: straight to `ys`, then two arcs that meet at `h`. */
function lancet(x: number, w: number, y0: number, ys: number, h: number, q: 1 | -1, m = 8): Vec2[] {
  const r = w * 1.4, end = Math.acos(1 - 0.5 / 1.4);
  return [[x + (q * w) / 2, y0], ...Array.from({ length: m + 1 }, (_, i): Vec2 => {
    const t = (i / m) * end;
    return [x + q * (w / 2 - r + r * Math.cos(t)), ys + ((h - ys) * Math.sin(t)) / Math.sin(end)];
  })];
}
/** The same arch as a dark ground on the wall (paint would cover the paper of a memo: leave those out). `flip`: walls read from the south or the west. */
const blind = (x: number, w: number, flip = 1, h = 4.95, y0 = 0.12): ArchShape =>
  ({ t: 'poly', color: '#0e1626', pts: [...lancet(x, w, y0, h - w * 0.95, h, 1).map(([a, y]): Vec2 => [a * flip, y]), ...lancet(x, w, y0, h - w * 0.95, h, -1).reverse().map(([a, y]): Vec2 => [a * flip, y])] });

/** Number of a rack row in Roman numerals, in the arch at its end. */
function rowEnd(x: number, n: number): ArchDef[] {
  const R = new ArchRoom([x - 0.45, 0, RACK_Z[1] + 0.02, x + 0.45, 3.5, -11]);
  const c = '#c9def8', half = 0.055 + (n - 1) * 0.055;
  return arch(
    R.paint('n', [x, 1.0], [
      ...Array.from({ length: n }, (_, i): ArchShape => ({ t: 'rect', x: (i - (n - 1) / 2) * 0.11 - 0.02, y: 0, w: 0.04, h: 0.34, color: c })),
      { t: 'rect', x: -half, y: 0.325, w: 2 * half, h: 0.022, color: c }, { t: 'rect', x: -half, y: -0.007, w: 2 * half, h: 0.022, color: c },
      lettering('AISLE', 0.06, c, { align: 'c', y: -0.16, weight: 0.17, track: 0.4 }),
    ], { wear: 0 }),
  );
}

/** Painted sky of the hall: gold and pale stars, and between them the diagrams of a network that nobody has documented. */
function starry(): ArchShape[] {
  let seed = 106;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const spark = (x: number, z: number, r: number, color: string): ArchShape =>
    ({ t: 'poly', color, pts: Array.from({ length: 8 }, (_, i): Vec2 => { const a = (i * Math.PI) / 4, q = i % 2 ? r * 0.3 : r; return [x + q * Math.cos(a), z + q * Math.sin(a)]; }) });
  const out: ArchShape[] = [];
  // one diagram a bay: nodes on right angles and diagonals, like tracks on a board
  const plans: Vec2[][] = [
    [[-2.6, 0.6], [-1.5, 0.6], [-0.9, 0], [0.4, 0], [1.0, -0.6], [2.4, -0.6]], [[-0.9, 0], [-0.9, -0.8], [-2.0, -0.8]], [[1.0, -0.6], [1.0, 0.7], [2.1, 0.7]],
  ];
  for (const [i, z] of [-11.35, -14, -17, -20, -22.75].entries()) {
    const cx = 5.6, f = i % 2 ? -1 : 1, g = i % 3 ? 1 : -1;
    for (const p of plans) {
      const pts = p.map(([a, b]): Vec2 => [cx + a * f * 1.05, z + b * g * 0.95]);
      out.push({ t: 'line', pts, w: 0.016, color: '#7fa2e2' });
      for (const q of [pts[0], pts[pts.length - 1]]) out.push({ t: 'circle', x: q[0], y: q[1], r: 0.075, hole: 0.048, color: '#f0d896' });
    }
  }
  for (let i = 0; i < 230; i++) {
    const x = -5.7 + 15.4 * rnd(), z = -23.8 + 13.4 * rnd(), big = rnd();
    out.push(spark(x, z, big > 0.88 ? 0.19 : big > 0.55 ? 0.12 : 0.075, big > 0.4 ? '#f0d896' : '#c4d6fa'));
  }
  return out;
}

/** Glass of the slit window: the sunset, in panes. */
const SUNSET = ['#ff9a4a', '#ffd9a0', '#d8452e', '#ffb765', '#8f2440', '#ffe6c4', '#f0703a', '#5a2a5e', '#ffc98a', '#c23a3a', '#ffdcae'];

const SERVER_ARCH: ArchDef[] = arch(
  RS.skin({ floor: { name: 'raisedFloor', tint: '#3a4554' }, walls: { name: 'feltPanel', tint: '#1b2842' }, ceiling: { name: 'smoothCeiling', tint: '#17233f' } }),
  RS.paint('ceiling', [0, 0], starry(), { wear: 0.05 }),
  RS.paint('s', [0, 0], [blind(7.1, 2.1, -1)], { wear: 0.02 }),
  RS.wall('nesw', { kind: 'moulding', profile: 'skirtSteel', mat: 'metal#5b6675' }),
  RS.wall('se', { kind: 'cove', mat: 'paint#1a2230', drop: 0.62, out: 0.11, up: true, glow: { color: '#9db9f5', flux: 18, look: 1.2 } }),
  RS.wall('n', { kind: 'surround', style: 'steel', mat: BLACK, to: 'windows' }, { kind: 'glazing', mat: BLACK, cols: 12, rows: 3, tints: SUNSET }),
  RS.wall('e', { kind: 'surround', style: 'steel', mat: BLACK, to: 'doors', w: 0.085 }),
  RS.wall('s', { kind: 'surround', style: 'steel', mat: BLACK, to: 'doors', w: 0.085 }),
  // where the wall of the lobby ends and the one above it begins: a rail with two conduits, down to the signs of the door
  RS.wall('s', { kind: 'moulding', profile: 'line', mat: 'metal#5b6675', at: 3.79, s: [-6, 4.4] }),
  run('conduit', [[-5.9, 3.84, -10.25], [4.3, 3.84, -10.25], [4.3, 5.36, -10.25]], { n: 2, r: 0.018, mat: 'metal#8794a8' }),
  run('conduit', [[3.0, 3.84, -10.25], [3.0, 3.18, -10.25]], { r: 0.014, mat: 'metal#8794a8' }),
  // coolant along the west wall to the organ
  run('pipe', [[-5.88, 2.72, -10.5], [-5.88, 2.72, -22.95]], { n: 2, r: 0.045, pitch: 0.13, mats: ['paint#2c5c9c', 'metal#8794a8'], valves: [3.1, 9.4], band: '#d8e4f4' }),
  // trays on the rack rows with their looms, one main tray across to the vault
  ...ROWS.map((x) => run('tray', [[x, TRAY_Y + 0.01, RACK_Z[0] - 0.1], [x, TRAY_Y + 0.01, RACK_Z[1] + 0.1]], { size: [0.86, 0.06], cables: ['#2446c8', '#1b2f7a', '#3f6bd8', '#6f8fe0', '#2446c8'], mat: 'metal#7f8da4' })),
  run('tray', [[-5.4, 5.05, -22.75], [9.7, 5.05, -22.75]], { size: [0.4, 0.07], hang: HS, cables: ['#2446c8', '#1b2f7a', '#3f6bd8', '#c8261a'], mat: 'metal#7f8da4' }),
  RS.pendants('cylinder', [[7.0, -12.95]], { size: 0.26, drop: 0.5, mat: BLACK, glow: { color: COLD, flux: 1, look: 6 } }),
  RS.pendants('linear', [-3.1, -0.5].flatMap((x): Vec2[] => BAY_MID.map((z): Vec2 => [x, z])), { along: 'z', size: 2.1, drop: 2.62, mat: BLACK, glow: { color: '#bcd8ff', flux: 15, look: 1.6 } }),
  // seams of light in the raised floor
  RS.add({ kind: 'strip', on: 'floor', w: 0.024, lines: [...[-5.8, -3.8, -2.4, -1.2, 0.2, 1.42].map((x): [number, number, number, number] => [x, -22.4, x, -12.2]), [1.42, -12.2, 1.42, -10.4], [9.3, -20.0, 9.3, -11.6]], glow: { color: '#4f8dff', flux: 0.8, look: 1.9 } }),
  // the shadow the law casts: where the beam runs, painted on the floor
  RS.paint('floor', [5.6, ZF], [{ t: 'rect', x: -4.1, y: -0.03, w: 8.4, h: 0.06, color: LASER }, lettering('FIREWALL', 0.42, '#7f93b4', { align: 'c', y: -0.66, weight: 0.17, track: 0.3 }), lettering('LINE OF NO DISCUSSION', 0.1, '#7f93b4', { align: 'c', y: -0.88 })], { wear: 0.06 }),
  // how high is high
  RS.paint('e', [-19.96, 0], [
    ...heightScale({ from: 0, to: 5, color: '#c3d5f0', h: 0.2, w: 0.36 }).filter((q) => q.t !== 'text' || q.text !== '4.5'),
    // the mark stands on both sides: from the door the frame in front of it covers one of them, from the aisles the racks the other
    { t: 'rect', x: -0.05, y: FW_Y - 0.04, w: 0.42, h: 0.08, color: '#ff4a34' },
    lettering('4.5', 0.32, '#ff5a40', { x: 0.44, y: FW_Y - 0.16, weight: 0.2, width: 0.8 }), lettering('4.5', 0.32, '#ff5a40', { x: -0.1, y: FW_Y - 0.16, weight: 0.2, width: 0.8, align: 'r' }),
  ], { wear: 0.03 }),
  // side aisle: votive niches in painted arches, arrows to the organ
  RS.wall('w', ...BAY_MID.map((z) => ({ kind: 'niche' as const, at: z, w: 0.62, y: [1.0, 1.7] as Vec2, depth: 0.13, mat: 'paint#7a5a34' as const, back: { name: 'limewash' as const, tint: '#b98f58' }, frame: 'paint#a37a42' as const, glow: { color: '#ffb765', flux: 4.5, look: 1.4 } }))),
  ...BAY_MID.map((z) => RS.paint('w', [z, 0], [
    ...[1.04, 0.9].map((w, i): ArchShape => ({ t: 'line', w: i ? 0.012 : 0.03, color: '#b9954f', pts: [...lancet(0, w, 0.62, 1.9, i ? 2.5 : 2.6, 1, 14), ...lancet(0, w, 0.62, 1.9, i ? 2.5 : 2.6, -1, 14).reverse()] })),
    { t: 'rect', x: -0.52, y: 0.6, w: 1.04, h: 0.03, color: '#b9954f' }, ...[-0.12, 0, 0.12].map((x): ArchShape => ({ t: 'circle', x, y: x ? 2.16 : 2.28, r: 0.045, hole: x ? 0.024 : 0, color: '#b9954f' })),
  ], { wear: 0.04 })),
  ...[-12.2, -15.5, -18.5].map((z) => RS.paint('floor', [-5.36, z], [{ t: 'arrow', x: 0, y: -0.3, len: 0.62, w: 0.1, turn: 90, color: '#8fa6cc' }], { wear: 0.12 })),
  RS.paint('floor', [-5.36, -13.0], [lettering('SIDE CHAPEL', 0.12, '#8fa6cc', { align: 'c', style: 'stencil', track: 0.3 })], { wear: 0.1 }),
  // policy
  RS.paint('s', [7.1, 2.35], [{ t: 'circle', x: 0, y: 0, r: 1.02, hole: 0.86, color: LASER }, ...[-0.24, 0.24].map((x): ArchShape => ({ t: 'rect', x: x - 0.045, y: -0.72, w: 0.09, h: 1.44, color: '#c9d6ea' })), ...[-0.5, -0.25, 0, 0.25, 0.5].map((y): ArchShape => ({ t: 'rect', x: -0.24, y: y - 0.035, w: 0.48, h: 0.07, color: '#c9d6ea' })), { t: 'rect', x: -0.9, y: -0.08, w: 1.8, h: 0.16, turn: -45, color: LASER }], { wear: 0.06 }),
  rowEnd(ROWS[0], 1), rowEnd(ROWS[1], 2), rowEnd(ROWS[2], 3),
);
/** Next to the scale: an authorised member of staff, very tall, not touching the floor. */
function authorised(): ArchShape[] {
  const c = '#b9954f', RISE = '#ff5a40', y0 = 0.86;
  return [
    { t: 'circle', x: 0, y: 3.32, r: 0.13, color: c },
    { t: 'rect', x: -0.2, y: 2.12, w: 0.4, h: 1.02, r: 0.12, color: c },
    { t: 'rect', x: -0.31, y: 2.0, w: 0.085, h: 1.1, r: 0.04, color: c }, { t: 'rect', x: 0.225, y: 2.0, w: 0.085, h: 1.1, r: 0.04, color: c },
    { t: 'rect', x: -0.17, y: y0, w: 0.145, h: 1.42, r: 0.05, color: c }, { t: 'rect', x: 0.025, y: y0, w: 0.145, h: 1.42, r: 0.05, color: c },
    // the message is the gap: a line where the floor would be, two arrows that lift him off it
    { t: 'line', pts: [[-0.34, 0.42], [0.34, 0.42]], w: 0.045, dash: [0.1, 0.055], color: RISE },
    ...[-0.365, 0.33].map((x): ArchShape => ({ t: 'rect', x, y: 0.34, w: 0.035, h: 0.16, color: RISE })),
    ...[-0.16, 0.16].map((x): ArchShape => ({ t: 'arrow', x, y: 0.47, len: 0.35, w: 0.055, turn: 90, color: RISE })),
  ];
}

/** Roof beams of the vault, with the lasers in the middle of a bay. */
const VBEAMS = [-22.35, -19.45, -16.55] as const;
const VAULT_ARCH: ArchDef[] = arch(
  RV.skin({ floor: { name: 'marbleDark', tint: '#7a7571', scale: 1.7 }, walls: { name: 'rivetSteel', tint: '#c3cad2' }, ceiling: { name: 'rivetSteel', tint: '#98a2ab' } }),
  RV.add({ kind: 'inlay', pattern: 'perspective', mat: BRASS, at: [15, -24], size: 4.6, w: 0.022 }),
  RV.wall('nesw', { kind: 'moulding', profile: 'skirtSteel', mat: 'metal#69737e' }),
  RV.wall('nesw', { kind: 'field', finish: { name: 'plaster', tint: BANK }, y: [2.86, HV] }),
  // one grid: three beams, piers under both ends of each (the word TRUST fills the bays of the west wall)
  RV.wall('e', { kind: 'piers', style: 'steelH', mat: 'paint#2a332f', at: [...VBEAMS], w: 0.18, d: 0.08, y: [2.9, HV - 0.5] }),
  RV.wall('w', { kind: 'piers', style: 'steelH', mat: 'paint#2a332f', at: [VBEAMS[0], VBEAMS[2]], w: 0.18, d: 0.08, y: [2.9, HV - 0.5] }),
  RV.wall('nesw', { kind: 'moulding', profile: 'line', mat: GILT, at: 2.87 }),
  RV.paint('n', [0, 2.6], [{ t: 'rect', x: 10.2, y: 0, w: 9.8, h: 0.26, color: OXBLOOD }], { wear: 0.05 }),
  RV.paint('s', [0, 2.6], [{ t: 'rect', x: -20, y: 0, w: 9.8, h: 0.26, color: OXBLOOD }], { wear: 0.05 }),
  RV.paint('w', [0, 2.6], [{ t: 'rect', x: 14, y: 0, w: 10, h: 0.26, color: OXBLOOD }], { wear: 0.05 }),
  RV.paint('e', [0, 2.6], [{ t: 'rect', x: -24, y: 0, w: 10, h: 0.26, color: OXBLOOD }], { wear: 0.05 }),
  // what the bank promises, and the small print
  RV.paint('w', [-19.45, 4.7], [lettering('TRUST', 1.2, '#a08248', { align: 'c', weight: 0.2, track: 0.2 })], { wear: 0.1 }),
  RV.wall('nes', { kind: 'cove', mat: 'paint#2b3139', drop: 1.15, out: 0.12, up: true, glow: { color: '#ffeede', flux: 13, look: 1.4 } }),
  RV.top({ kind: 'beams', mat: 'paint#262c34', along: 'x', at: [...VBEAMS], w: 0.3, h: 0.5, type: 'steelI' }),
  RV.add({ kind: 'strip', on: 'ceiling', w: 0.1, lines: [-20.9, -18.0, -15.2].map((z): [number, number, number, number] => [11.2, z, 19.0, z]), glow: { color: AMBER, flux: 5, look: 4 } }),
  RV.wall('s', { kind: 'surround', style: 'steel', mat: 'paint#22272d', to: 'windows' }, { kind: 'glazing', mat: 'paint#22272d', cols: 6, rows: 2, tints: ['#d98a52', '#c9794a', '#e0a066'] }),
  // clerestory above the roof of the server hall: the only window of the vault that the sun looks straight into
  RV.wall('w', { kind: 'surround', style: 'steel', mat: 'paint#22272d', to: 'windows' }, { kind: 'glazing', mat: 'paint#22272d', cols: 1, rows: 1, tints: ['#ffb765'] }),
  // west side of the wall towards the server hall, and the exit in the round portal. Cladding ends 8 cm from a door: a narrower casing leaves
  // a stripe of bare white wall
  RV.wall('wn', { kind: 'surround', style: 'steel', mat: 'paint#22272d', to: 'doors', w: 0.085 }),
  RV.paint('e', [-15.3, 0], [...heightScale({ from: 0, to: 4, color: '#e2d3ae', h: 0.24, w: 0.4 }), { t: 'rect', x: -1.08, y: HI_Y - 0.03, w: 2.03, h: 0.06, color: LASER }], { wear: 0 }),
  RV.paint('e', [-15.95, 0], authorised(), { wear: 0 }),
);

const LIFT_ARCH: ArchDef[] = arch(
  RE.skin({ floor: { name: 'marbleDark', tint: '#b9b2aa', scale: 0.75 }, walls: { name: 'leatherPanel', tint: '#6e2430' }, ceiling: { name: 'limewash', tint: '#e2c792' } }),
  RE.wall('ew', { kind: 'moulding', profile: 'line', mat: GILT, at: 2.53 }),
  RE.wall('new', { kind: 'moulding', profile: 'corniceDeco', mat: BRASS }, { kind: 'moulding', profile: 'skirtTall', mat: 'marbleDark' }),
  RE.top({ kind: 'coffers', mat: 'paint#4a1a20', shape: 'round', grid: [1, 1], rib: 0.42, depth: 0.24, steps: 2, field: { name: 'limewash', tint: '#e2c792' }, bead: BRASS, glow: { type: 'cove', color: WARM, flux: 4 } }),
  RE.add({ kind: 'inlay', pattern: 'border', mat: BRASS, size: 0.28, w: 0.03 }),
);

type Lamp = NonNullable<VisualDef['lights']>[number];
const unit = (x: number, y: number, z: number): Vec3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** A lamp at `a` aimed at `b`. */
const spot = (a: Vec3, b: Vec3, intensity: number, angle: number, color: string, o: Partial<Lamp> = {}): Lamp =>
  ({ kind: 'spot', pos: a, dir: unit(b[0] - a[0], b[1] - a[1], b[2] - a[2]), intensity, angle, color, penumbra: 0.6, profile: 'par', beam: 0, ...o });
/** Soft light without a visible source: what a dark room needs so that its walls do not end in black. */
const fill = (at: Vec3, size: Vec2, color: string, intensity: number): Lamp => ({ kind: 'rect', pos: at, dir: [0, -1, 0], size, color, intensity });

/** A track under a ceiling whose fittings and lamps are the same thing: aim, candela, half angle, colour. */
type Aimed = [aim: Vec3, cd: number, angle: number, color: string, more?: Partial<Lamp>];
function rig(R: ArchRoom, from: Vec2, to: Vec2, lamps: Aimed[]): { track: ArchDef; lights: Lamp[] } {
  const track = { kind: 'track' as const, box: R.box, from, to, aim: lamps.map((l) => l[0]), mat: BLACK };
  const y = R.box[4] - 0.17;
  return { track, lights: lamps.map(([aim, cd, angle, color, more], i) => {
    const k = (i + 0.5) / lamps.length;
    const p: Vec3 = [from[0] + (to[0] - from[0]) * k, y, from[1] + (to[1] - from[1]) * k];
    const d = unit(aim[0] - p[0], aim[1] - p[1], aim[2] - p[2]);
    return spot([p[0] + d[0] * 0.09, p[1] + d[1] * 0.09, p[2] + d[2] * 0.09], aim, cd, angle, color, more);
  }) };
}
/** Server hall: one line of spots on the east side, for the way out, the scale and the rules. */
const HALL_RIG = rig(RS, [8.7, -21.8], [8.7, -13.4], [
  [[9.9, 1.6, -21.0], 240, 20, WARM], [[9.9, 2.8, -19.5], 70, 22, COLD], [[9.98, 1.75, -14.0], 70, 17, '#eef4ff'],
]);
/** Vault: gold on the round door from both sides, the leaf, the conditions; the machine and what stands around it. */
const DOOR_RIG = rig(RV, [11.0, -20.4], [19.0, -20.4], [
  [[11.7, 1.7, -23.6], 430, 20, '#ffe8c8', { profile: 'spot' }], [[14.3, 1.9, -24], 250, 20, AMBER, { beam: 0.5, profile: 'spot' }],
  [[15.7, 1.9, -24], 250, 20, AMBER, { beam: 0.5, profile: 'spot' }], [[18.24, 1.85, -24], 18, 18, '#fff4e6'],
]);
const FLOOR_RIG = rig(RV, [11.4, -15.7], [18.8, -15.7], [
  [[11.9, 1.3, -14.0], 60, 25, '#fff0dc'], [[13.6, 0.4, -18.0], 330, 13, '#fff0d8', { beam: 0.7, profile: 'spot' }],
  [[16.6, 1.3, -18.0], 420, 22, '#ffeed8', { profile: 'spot' }], [[16.1, 1.0, -14.0], 90, 25, WARM], [[19.98, 2.4, -15.7], 80, 34, '#fff0dc', { profile: 'flood', penumbra: 0.95 }],
]);

const VISUAL: VisualDef = {
  // where a reflection is taken from matters: in the open floor of the hall, not over a rack; near the round door in the vault.
  // The boxes reach 30 cm into the outer walls and floors, because a zone only counts in full 16 cm inside its box.
  zones: ([
    [[-6.3, -0.3, -10], [6.3, 4.1, 0.3], [0, 1.9, -5.4]],
    [[-6.3, -0.3, -24.3], [10, 6.3, -10.2], [5.4, 2.4, -15.6]],
    [[10.04, -0.3, -24.16], [20.3, 7.3, -13.7], [14.4, 2.2, -19.4]],
    [[13.1, -0.3, -27.7], [16.9, 3.9, -24.36], [15, 1.9, -24.9]],
  ] as Array<[Vec3, Vec3, Vec3]>).map(([min, max, probe]) => ({ min, max, probe })),
  // west, a little north, nearly down: the length of the foyer, through the slit window onto the way out, into the vault
  sun: { azimuth: -104, elevation: 12, intensity: 16, color: '#ffb072' },
  sky: 1.2,
  exposure: 2.0,
  volumetric: 0.22,
  grade: { contrast: 0.88, dust: 0.5, mist: { floor: 0, height: 0.15, density: 0.32, color: '#dfe8ff' } },
  arch: arch(LOBBY_ARCH, SERVER_ARCH, VAULT_ARCH, LIFT_ARCH, HALL_RIG.track, DOOR_RIG.track, FLOOR_RIG.track),
  lights: [
    // ── stage: every lamp starts in a lantern of the three bars
    spot([-4.26, 3.33, -4.66], [-4.0, 0.9, -6.1], 105, 23, '#fff0dc', { beam: 0.7 }),
    spot([-2.54, 3.33, -4.66], [-2.5, 1.0, -5.9], 26, 26, AMBER, { beam: 0.4 }),
    spot([-5.12, 3.33, -4.66], [-6, 1.0, -7.4], 230, 27, '#ffe6cc', { penumbra: 0.95 }),
    spot([-1.68, 3.33, -4.66], [-0.2, 0.2, -6.6], 70, 34, WARM, { profile: 'flood' }),
    spot([3.6, 3.33, -4.56], [3.8, 1.0, -5.7], 90, 30, WARM, { beam: 0.35 }),
    spot([1.88, 3.33, -4.56], [1.6, 0.2, -6.8], 70, 34, WARM, { profile: 'flood' }),
    spot([5.32, 3.33, -4.56], [6, 1.0, -6.8], 230, 27, '#ffe6cc', { penumbra: 0.95 }),
    spot([2.62, 3.33, -7.54], [3.0, 0, -9.05], 190, 17, '#fff0d8', { beam: 1.1, profile: 'spot', penumbra: 0.3 }),
    ...[[-1.42, -1.0], [-0.41, 0], [0.6, 1.0]].map(([x, b]) => spot([x, 3.33, -7.54], [b, 1.5, -10], 24, 30, '#ffe6c4', { profile: 'flood' })),
    spot([1.61, 3.33, -7.54], [5.0, 1.5, -10], 34, 24, '#ffeedd'),
    spot([-1.42, 3.33, -7.6], [-4.3, 1.4, -10], 42, 26, '#ffe6cc'),
    fill([0, 3.2, -6.8], [10, 5], '#ffd9b4', 0.55),
    // the loft: a little light from below on grid and ropes, and one from behind on the lanterns, so that their yokes stand out
    { kind: 'rect', pos: [0, 2.9, -6.8], dir: [0, 1, 0], size: [10, 5.4], right: [1, 0, 0], color: '#ffe6d0', intensity: 0.35 },
    ...[[-3.4, -5.2, -4.5], [3.6, -5.2, -4.5], [0.6, -8.3, -7.4]].map(([x, z, to]) => spot([x, 3.3, z], [x, 3.46, to], 5, 66, '#ffe2c4', { profile: 'flood' })),
    // the pin rail
    spot([-4.7, 3.36, -5.75], [-6, 3.0, -5.78], 9, 38, '#ffe6cc', { profile: 'flood' }),
    // on the clouds
    ...[[-2.7, -5.75, 2.8], [2.5, -5.75, 2.1]].map(([x, z, w]): Lamp => ({ kind: 'rect', pos: [x, 3.24, z], dir: unit(0, 0.45, -1), size: [w, 0.06], right: [1, 0, 0], color: '#ffe6c8', intensity: 12 })),
    { kind: 'rect', pos: [0, 3.24, -7.0], dir: unit(0, 0.4, 1), size: [8, 0.05], right: [1, 0, 0], color: '#ffd9b4', intensity: 12 },
    // footlights
    { kind: 'rect', pos: [-3.3, 0.16, -3.5], dir: unit(0, 0.35, -1), size: [3.9, 0.08], right: [1, 0, 0], color: '#ffb866', intensity: 14 },
    { kind: 'rect', pos: [3.3, 0.16, -3.5], dir: unit(0, 0.35, -1), size: [3.9, 0.08], right: [1, 0, 0], color: '#ffb866', intensity: 14 },
    // under the marquee, in front of and behind the theatre front
    { kind: 'rect', pos: [0, 2.26, -3.3], dir: [0, -1, 0], size: [1.3, 0.45], color: '#ffcf96', intensity: 8 },
    { kind: 'rect', pos: [0, 2.72, -2.9], dir: unit(0, -0.25, 1), size: [2.7, 0.5], color: '#ffd7a6', intensity: 4 },
    { kind: 'rect', pos: [0, 2.72, -4.1], dir: unit(0, 0, 1), size: [2.7, 0.5], color: '#ffcf96', intensity: 1.2 },
    // ── server hall: blue from the rose and under the organ, a cold breath from everywhere
    { kind: 'rect', pos: [-5.42, FW_Y, ZF], dir: unit(1, -0.35, 0), size: [2.2, 2.2], right: [0, 0, 1], color: BLUE, intensity: 11 },
    { kind: 'rect', pos: [-4.25, 1.95, -23.25], dir: unit(0, 0.9, -0.5), size: [3.1, 0.12], color: '#7fa8ff', intensity: 60 },
    spot([-4.25, 4.7, -21.9], [-4.25, 3.3, -23.7], 34, 52, '#ffe6cf', { profile: 'flood', penumbra: 0.9 }),
    // … from the lancets
    ...([[[5.1, 2.9, -10.32], -1], [[7.4, 3.2, -23.9], 1], [[9.05, 3.2, -23.9], 1]] as Array<[Vec3, number]>)
      .map(([pos, q]): Lamp => ({ kind: 'rect', pos, dir: [0, 0, q], size: [1.0, 2.6], right: [1, 0, 0], color: BLUE, intensity: 5 })),
    ...([[[-0.5, 2.1, -23.9], 1], [[-3.1, 2.0, -10.32], -1], [[-0.5, 2.0, -10.32], -1]] as Array<[Vec3, number]>)
      .map(([pos, q]): Lamp => ({ kind: 'rect', pos, dir: [0, 0, q], size: [1.0, 2.4], right: [1, 0, 0], color: '#ffb070', intensity: 5 })),
    spot([-0.5, 3.45, -23.8], [-0.5, 0, -22.3], 300, 15, '#ffb070', { profile: 'blinds', penumbra: 0.3 }),
    { kind: 'rect', pos: [9.88, 2.9, -11.32], dir: [-1, 0, 0], size: [1.0, 2.6], right: [0, 0, 1], color: BLUE, intensity: 5 },
    // … and their glass on the floor, in bars: blue, with a stone of amber
    ...([[[5.1, 5.2, -10.45], [5.1, 0, -12.3]], [[9.7, 5.2, -11.32], [7.9, 0, -11.5]], [[7.4, 5.3, -23.75], [7.3, 0, -21.4]]] as Array<[Vec3, Vec3]>).flatMap(([a, b]) => [
      spot(a, b, 420, 14, '#4f86ff', { profile: 'blinds', penumbra: 0.3 }), spot(a, [b[0] + 0.15, 0, b[2] + 0.1], 150, 5, '#ff9a3c', { profile: 'flood', penumbra: 0.5 }),
    ]),
    // the way out: the only warm floor in the hall (so the lancet beside the door throws no blue)
    spot([8.6, 5.6, -20.2], [9.1, 0, -21.0], 560, 13, AMBER, { profile: 'spot', penumbra: 0.7 }),
    // … of the slit window: rose and amber in front of the desk
    spot([1.2, 5.0, -23.7], [1.9, 0, -20.6], 380, 12, '#ff8a4e', { profile: 'blinds', penumbra: 0.4 }), spot([4.6, 5.0, -23.7], [5.3, 0, -20.2], 380, 12, '#ff6d62', { profile: 'blinds', penumbra: 0.4 }),
    // the vault: light on the capitals of the frames that goes up to the painted sky
    ...[[1.75, 0.35], [9.45, -0.35]].map(([x, d]): Lamp => ({ kind: 'rect', pos: [x, 4.55, -17.1], dir: unit(d, 1, 0), size: [0.3, 12.4], right: [1, 0, 0], color: '#a9bce6', intensity: 9 })),
    { kind: 'rect', pos: [-2.1, 3.75, -17.1], dir: [0, 1, 0], size: [7.4, 11], right: [1, 0, 0], color: '#a9bce6', intensity: 1.1 },
    { kind: 'rect', pos: [5.6, 4.7, -17.1], dir: [0, 1, 0], size: [6, 12], right: [1, 0, 0], color: '#a9bce6', intensity: 0.8 },
    // … and over the slit window the sunset gets there first: the sky of the hall goes from amber to night
    { kind: 'rect', pos: [2.0, 5.3, -23.55], dir: unit(0, 0.8, 0.6), size: [9, 0.4], right: [1, 0, 0], color: '#ff8a4a', intensity: 6 },
    // end plates of the rack rows, the far end of the side aisle
    ...ROWS.map((x) => spot([x, 5.3, -10.9], [x, 1.2, -12.58], 55, 20, COLD, { profile: 'flood' })),
    spot([-5.4, 4.6, -21.0], [-5.4, 0, -22.3], 90, 17, '#ffc98e', { penumbra: 0.7 }),
    // candlelight around the niches, on the painted arches and the floor in front of them
    ...BAY_MID.flatMap((z) => [spot([-4.98, 3.3, z], [-6, 1.5, z], 20, 27, '#ffc07a', { profile: 'flood', penumbra: 0.9 }), spot([-5.6, 2.3, z], [-5.35, 0, z], 16, 30, '#ffb765', { profile: 'flood', penumbra: 0.9 })]),
    spot([3.1, 5.6, -21.2], [3.1, 1.0, -23.6], 90, 22, COLD),
    spot([7.0, 5.42, -12.95], [7.0, 0, -13.0], 300, 13.5, '#e4edff', { beam: 1, profile: 'spot', penumbra: 0.35 }),
    spot([7.0, 5.4, -13.6], [7.1, 2.4, -10.2], 110, 26, COLD),
    fill([2.0, 5.3, -17.1], [14, 12], '#a9bce6', 0.95),
    ...HALL_RIG.lights,
    // the top of the scale, from its own bay: the frames would throw their shadow on it
    spot([8.7, 5.72, -19.9], [9.99, 4.25, -19.98], 48, 36, '#fff2e4', { profile: 'flood', penumbra: 0.95 }),
    // hidden light round every coffer, onto its field (the cove of the kit leaves a slit to the sky at its edge)
    ...Array.from({ length: 5 }, (_, i) => -4.664 + 2.332 * i).flatMap((x): Lamp[] => [
      ...[-1, 1].map((q): Lamp => ({ kind: 'rect', pos: [x, 3.62, -1.51 + q * 1.1], dir: unit(0, 1, -0.5 * q), size: [1.8, 0.05], right: [1, 0, 0], color: '#ffdcb2', intensity: 9 })),
      ...[-1, 1].map((q): Lamp => ({ kind: 'rect', pos: [x + q * 0.92, 3.62, -1.51], dir: unit(-0.5 * q, 1, 0), size: [2.1, 0.05], right: [0, 0, 1], color: '#ffdcb2', intensity: 9 })),
      { kind: 'rect', pos: [x, 3.52, -1.51], dir: [0, 1, 0], size: [1.3, 1.3], right: [1, 0, 0], color: '#ffdcb2', intensity: 0.7 },
    ]),
    // the rule in the foyer
    spot([4.2, 3.5, -1.95], [5.98, 1.55, -1.95], 12, 26, '#fff0dc', { profile: 'flood' }),
    // ── vault and lift
    // beside and in front of the cab, not over it: from there it would only draw streaks on its sides
    ...[13.78, 16.22].map((x) => fill([x, 3.3, -24.9], [0.5, 1.0], '#fff0dc', 6)), fill([15.0, 3.3, -24.5], [2.6, 0.4], '#fff0dc', 4),
    fill([15.1, 6.3, -19.0], [8, 8], '#cfdcf0', 1.3),
    ...DOOR_RIG.lights, ...FLOOR_RIG.lights,
    // an even breath of light on the word on the west wall
    { kind: 'rect', pos: [12.1, 4.8, -19.3], dir: [-1, 0, 0], size: [6.5, 2.2], right: [0, 0, 1], color: '#fff0dc', intensity: 0.42 },
  ],
};

// ───────────────────────────── props ─────────────────────────────

const bag = prop('bag', 'crate', -4.0, -6.1, { y: 0.8, rotY: 10, label: { en: 'UNATTENDED BAG', ko: '주인 없는 가방' } });
const mug = prop('mug', 'mug', 4.6, -5.6, { y: 1.1 });
const cabinetS = prop('cabinet', 'cabinet', 7.0, -13.0, { rotY: 0 });
const cabinetV = prop('tapes', 'cabinet', 13.6, ZH, { rotY: 0 });
/** Spare on the bench: a box parked out of reach on the mainframe never leaves the room short. */
const spare = prop('spare', 'crate', 11.3, -23.3, { y: 0.45, rotY: -15, label: { en: 'SPARE TAPES', ko: '예비 테이프' } });

// ───────────────────────────── level ─────────────────────────────

/**
 * Rounds every number to 0.01 mm. The arches come from powers and arc cosines, whose last bits differ between browsers, and the baked
 * light is only used when the hash of the definition is the one it was baked for.
 */
const tidy = <T,>(v: T): T => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : Array.isArray(v) ? v.map(tidy)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, tidy(q)])) : v) as T;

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
    box([-3.0, 1.65, 0.36], [4.8, 2.6, 0.06], 'skyWindow', NC),
    box([3.0, 1.65, 0.36], [4.8, 2.6, 0.06], 'skyWindow', NC),
    box([-6.36, 1.65, -3.0], [0.06, 2.6, 4.0], 'skyWindow', NC),
    // ledge outside the west wall: closes the foot of the wall for the low sun
    boxFromTo([-7.0, -1.2, S.z0 - 0.2], [-6.2, 1.2, -5.1], 'wall', NC),
    ...hide(GATE), ...BARRIER,
    ...hide(SCANNER),
    STAND, box([MON_X, 1.228, -5.15], [0.6, 0.024, 0.1], 'metal', { ...NC, finish: { name: 'blackSteel', tint: '#9a8a78' } }),   // the shelf on it …
    box([MON_X, 0.012, -5.15], [0.4, 0.024, 0.3], 'metal', { ...NC, finish: { name: 'blackSteel', tint: '#9a8a78' } }), // … and foot
    ...hide([XRAY_TV, ...SOFA, COFFEE, ...DESK, ...CCTV, ...LANE, ...PLANTS_L.flat()]),
    // borders of black cloth in the loft; the green marble of the desk is one run over its five fields
    ...[-5.32, -6.85, -8.45, -9.45].map((z) => box([0, 3.63, z], [11.995, 0.34, 0.03], 'wall', { ...NC, finish: { name: 'flutedPlaster', tint: '#231517' } })),
    ...[0, 1, 2, 3, 4].map((i) => box([3.9 + (i - 2) * 0.68, 0.591, -5.31], [0.578, 0.85, 0.021], 'wall', { ...NC, finish: { name: 'marbleGreen' } })),
    // ── Server hall
    ...room(S),
    boxFromTo([6.2, 0, -10.2], [10.2, HS, -10.0], 'wall'),
    boxFromTo([-6.2, L.height, -10.21], [6.2, HS, -10.0], 'wall'),
    // the height check is a metre taller than the server hall: close the strip above their common wall
    boxFromTo([10.0, HS + 0.2, S.z0 - 0.2], [10.2, HV + 0.2, V.z1 + 0.2], 'wall', NC),
    box([2.0, 4.65, -24.38], [9.6, 1.9, 0.06], 'skyWindow', NC),
    ...hide([...RACKS, COOLING, UPS]),
    // back of the first rack row, plates that close the ends of all three
    box([ROWS[0] - 0.225, RACK_H / 2, (RACK_Z[0] + RACK_Z[1]) / 2], [0.45, RACK_H, RACK_Z[1] - RACK_Z[0]], 'metal', { ...NC, finish: { name: 'perforated', tint: '#39434f' } }),
    ...ROWS.flatMap((x) => [1, -1].map((q) =>
      box([x, RACK_H / 2, (q > 0 ? RACK_Z[1] : RACK_Z[0]) + q * 0.01], [0.9, RACK_H, 0.02], 'metal', { ...NC, finish: { name: 'corrugated', tint: '#4a5b80' } }))),
    // ── Height check
    // (the reveal of the exit is seen through the round portal, right under its lamps: steel, not white wall)
    ...finishRoom(room(V), new ArchRoom([14.2, 0, -24.2, 15.8, 2.6, -24]), { walls: 'blackSteel', ceiling: 'blackSteel' }),
    box([15.0, 4.2, -13.62], [6.4, 2.4, 0.06], 'skyWindow', NC),
    // Clerestory over TRUST: one slit as wide as the bay between two beams, without bars (after 10 m the edge of the sun is a hand wide: bars and
    // small panes turn into a row of beads). Its light lies as one gold band over the top laser; the other window is shut, for security.
    pane(V, 'w', CLEAR_Z[0], 2.3, 6.27, 0.42),   // (lower than 40 cm it would get no casing)
    boxFromTo([10.2, 6.21, CLEAR_Z[1] - 1.21], [10.236, 6.75, CLEAR_Z[1] + 1.21], 'metal', { ...NC, finish: { name: 'plaster', tint: '#22272d' } }),
    boxFromTo([10.236, 6.27, CLEAR_Z[1] - 1.15], [10.256, 6.69, CLEAR_Z[1] + 1.15], 'metal', { ...NC, finish: { name: 'corrugated', tint: '#7c8781', turn: 90 } }),
    // gussets where the beams meet the piers
    ...VBEAMS.flatMap((z) => [10.2 + 0.05, 20 - 0.05].map((x) => box([x, 6.42, z], [0.1, 0.42, 0.4], 'metal', { ...NC, finish: { name: 'rivetSteel', tint: '#5d6b64' } }))),
    ...hide([MAINFRAME, BENCH, ...PLANTS_V.flat()]),
    ...mount(10.2, HI_Y, ZH, 1), ...mount(20.0, HI_Y, ZH, -1),
    ...mount(10.2, LO_Y, ZH, 1),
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
    { ...wallSign(L, 'n', 0, 3.2, [2.9, 0.56], { en: '[cyan]SECURITY', ko: '[cyan]보안 검색대' }, 'neon'), finish: 'open', tint: '#2f8b83' },
    wallSign(L, 'n', 5.2, 1.6, [1.3, 1.25], {
      en: 'STAFF DOOR\nNeeds BOTH:\n· badge laser BLOCKED\n  (stand in it — you\n  are the badge)\n· bag scanner CLEAR',
      ko: '직원 출입문\n두 조건 모두 필요:\n· 배지 레이저 막기\n  (빔 안에 서세요.\n  당신이 곧 배지예요)\n· 수하물 스캐너 비우기',
    }, 'memo'),
    { type: 'sign', pos: [MON_X, 1.17, -5.1], rotY: 0, size: [0.34, 0.09], style: 'label', finish: 'brass', tint: '#c9a46c', text: { en: 'X-RAY', ko: '엑스레이' } },
    { type: 'sign', pos: [-3.4, 0.42, -5.67], rotY: 0, size: [1.0, 0.24], style: 'label', finish: 'brass', tint: '#c9a46c', text: { en: 'BAG SCANNER', ko: '수하물 스캐너' } },
    { type: 'sign', pos: [-2.5, 1.2, -5.63], rotY: 0, size: [0.8, 0.5], style: 'memo', text: {
      en: 'Unattended bag.\nPlease attend to it.',
      ko: '주인 없는 가방.\n챙겨 주세요.',
    } },
    { type: 'sign', pos: [0, 2.37, -2.978], rotY: 0, size: [1.3, 0.1], style: 'label', finish: 'brass', tint: '#c9a46c', text: { en: 'VISITOR COUNTER', ko: '방문객 계수기' } },
    // the marquee and the box office in both languages
    { type: 'sign', pos: [0, 2.545, -2.98], rotY: 0, size: [2.5, 0.105], style: 'label', finish: 'painted', tint: '#160a05', text: { en: 'NOW SHOWING: YOU · ONE ACT, NO REFUNDS', ko: '보여주기식 보안 · 주연: 당신 · 단막극, 환불 불가' } },
    { type: 'sign', pos: [4.14, 0.64, -3.198], rotY: 0, size: [0.47, 0.13], style: 'label', finish: 'painted', tint: '#7a1420', text: { en: 'BADGES · REFUNDS\nREGRETS', ko: '배지 · 환불\n후회' } },
    ...([[1, 'BACK IN', '돌아오기까지'], [-1, 'STILL BACK IN', '아직도 남은 기간']] as const).flatMap(([q, en, ko]): SignDef[] => [
      { type: 'sign', pos: [3.77, 1.69, -3.3 + q * 0.0395], rotY: q > 0 ? 0 : 180, size: [0.4, 0.075], style: 'label', finish: 'painted', tint: '#2a1a12', text: { en, ko } },
      { type: 'sign', pos: [3.77, 1.565, -3.3 + q * 0.0395], rotY: q > 0 ? 0 : 180, size: [0.3, 0.27], style: 'label', finish: 'painted', tint: '#7a1420', text: { en: '5', ko: '5' } },
      { type: 'sign', pos: [3.77, 1.44, -3.3 + q * 0.0395], rotY: q > 0 ? 0 : 180, size: [0.42, 0.075], style: 'label', finish: 'painted', tint: '#2a1a12', text: { en: 'FISCAL YEARS', ko: '회계연도' } },
    ]),
    wallSign(L, 'w', -7.4, 2.1, [1.6, 2.0], {
      en: 'SECURITY THEATER\nNow showing: lasers',
      ko: '보여주기식 보안\n절찬 상영 중: 레이저',
    }, 'poster'),
    { ...wallSign(L, 'e', -1.95, 1.62, [1.2, 1.0], {
      en: 'Our lasers detect\npeople, boxes, and\nboxes held by people.\n— Security',
      ko: '레이저는 사람도,\n상자도, 사람이 든\n상자도 감지합니다.\n— 보안팀',
    }, 'memo'), finish: 'letter' },
    { ...wallSign(L, 'n', 3.0, 3.42, [1.34, 0.28], { en: '[amber]APPLAUSE', ko: '[amber]박수' }, 'neon'), finish: 'smoked', tint: '#b8772c' },
    { type: 'hint', pos: [0, 1, -1.8], size: [10, 2, 2.6], text: {
      en: 'Each laser door says whether its beam must be BLOCKED or CLEAR. Anything in the beam counts — including you.',
      ko: '레이저 문마다 빔이 막혀야 하는지, 비어야 하는지 적혀 있어요. 빔 위의 모든 것이 감지돼요. 당신까지도.',
    } },

    // ── Signs: server hall
    { ...wallSign(S, 'w', -20.0, 4.12, [2.8, 0.5], { en: '[blue]SERVER ROOM', ko: '[blue]서버실' }, 'neon'), finish: 'open', tint: '#3d66ad' },
    { ...wallSign(S, 'e', -14.0, 1.75, [1.5, 1.3], {
      en: 'FIREWALL\nDoor opens while the\nlaser is BLOCKED.\nIt is 4.5 m up.\nLadders were cut\nfrom the budget.',
      ko: '방화벽\n레이저가 막혀 있으면\n문이 열립니다.\n높이는 4.5m.\n사다리 예산은\n삭감됐어요.',
    }, 'memo'), finish: 'letter' },
    wallSign(S, 's', 9.05, 1.7, [1.1, 0.9], {
      en: 'IT says the firewall\nis “physically\nimplemented”.',
      ko: 'IT팀 왈: 방화벽은\n“물리적으로\n구현”했답니다.',
    }, 'memo'),
    // … the side aisle
    ...([[-15.5, 'LIGHT A CANDLE\nFOR UPTIME', '가동률을 위해\n촛불을 켜 주세요'], [-18.5, 'NO PRAYERS DURING\nMAINTENANCE', '점검 중에는\n기도 금지']] as const).map(([z, en, ko]): SignDef =>
      ({ type: 'sign', pos: [-6 + 0.012, 1.55, z], rotY: 90, size: [1.3, 0.36], style: 'label', finish: 'painted', tint: '#ecc98a', text: { en, ko } })),
    { type: 'sign', pos: [ROWS[0] - 0.462, 1.5, -17.3], rotY: -90, size: [4.8, 0.36], style: 'label', finish: 'painted', tint: '#c4d6f4', text: { en: 'SILENCE. BACKUP IN PROGRESS SINCE 2019.', ko: '정숙. 2019년부터 백업 중입니다.' } },
    { ...wallSign(S, 'e', -21.0, 3.2, [1.6, 0.36], { en: 'HEIGHT CHECK →', ko: '신장 검사 →' }, 'label'), finish: 'enamel' },

    // ── Signs: height check
    wallSign(V, 'n', 15.0, 4.25, [2.2, 0.55], { en: 'HEIGHT CHECK', ko: '신장 검사' }, 'label'),
    { ...wallSign(V, 'n', 18.24, 1.85, [1.84, 1.38], {
      en: 'EXIT REQUIRES BOTH:\nTOP laser: BLOCKED\nBOTTOM laser: CLEAR\nAuthorized staff are very\ntall and never touch the floor.',
      ko: '출구 조건 (둘 다):\n위 레이저: 막힘\n아래 레이저: 비어 있음\n인가된 직원은\n키가 아주 크고\n발이 바닥에 닿지 않습니다.',
    }, 'memo'), finish: 'letter' },
    { type: 'sign', pos: [10.22, HI_Y + 0.42, ZH], rotY: 90, size: [1.4, 0.32], style: 'label', finish: 'enamel', text: { en: 'TOP: BLOCK ME', ko: '위: 막아 주세요' } },
    { type: 'sign', pos: [10.22, LO_Y + 0.42, ZH], rotY: 90, size: [1.4, 0.32], style: 'label', finish: 'enamel', text: { en: 'BOTTOM: KEEP CLEAR', ko: '아래: 비워 두세요' } },
    // repeated at the far (receiver) end, so it reads straight ahead as you walk in
    { type: 'sign', pos: [19.98, HI_Y + 0.42, ZH], rotY: -90, size: [1.4, 0.32], style: 'label', finish: 'enamel', text: { en: 'TOP: BLOCK ME', ko: '위: 막아 주세요' } },
    { type: 'sign', pos: [MF.x0 - 0.012, 1.4, (MF.z0 + MF.z1) / 2], rotY: -90, size: [1.3, 0.34], style: 'label', finish: 'steel', text: { en: 'MAINFRAME', ko: '메인프레임' } },
    { type: 'sign', pos: [19.98, 1.6, -21.4], rotY: -90, size: [1.2, 0.8], style: 'memo', text: {
      en: 'Please do NOT store\nboxes on top of\nthe mainframe.',
      ko: '메인프레임 위에\n상자를 올려두지\n마세요. 제발.',
    } },
    { type: 'sign', pos: [(MF.x0 + MF.x1) / 2, 1.48, MF.z1 + 0.012], rotY: 0, size: [1.7, 0.36], style: 'label', finish: 'steel', text: { en: 'MAINFRAME · LOAD-BEARING', ko: '메인프레임 · 하중 지지용' } },
    // what the bank promises, and the small print
    { type: 'sign', pos: [10.2 + 0.012, 4.33, -19.45], rotY: 90, size: [5.2, 0.26], style: 'label', finish: 'painted', tint: '#c79c55', text: { en: 'BUT VERIFY. THEN VERIFY THE VERIFICATION.', ko: '신뢰하되 검증하라. 그리고 그 검증을 검증하라.' } },
    { type: 'sign', pos: [11.75, 4.75, -24 + 0.012], rotY: 0, size: [2.7, 0.6], style: 'label', finish: 'painted', tint: '#c79c55', text: { en: 'NOTHING OF VALUE\nIS KEPT ON THE PREMISES', ko: '이 건물에는\n귀중품이 전혀 없습니다' } },
    // everything that was taken away, in the cloakroom beside the stage
    { ...wallSign(L, 'n', -4.2, 2.62, [1.4, 0.3], { en: 'CONFISCATED ITEMS', ko: '압수 물품' }, 'label'), finish: 'enamel', tint: '#ecdcb8' },
    wallSign(L, 'n', -2.82, 1.5, [0.78, 0.62], {
      en: 'Confiscated today:\n· 1 stapler\n· liquids > 100 ml\n· ambition',
      ko: '오늘의 압수품:\n· 스테이플러 1개\n· 100ml 넘는 액체\n· 야망',
    }, 'memo'),
    { type: 'sign', pos: [19.98, HI_Y + 0.52, -15.9], rotY: -90, size: [1.0, 0.34], style: 'label', finish: 'enamel', text: { en: 'AUTHORIZED\nSTAFF HEIGHT', ko: '인가된 직원\n표준 신장' } },

    // ── Set dressing (visual only)
    ...LOBBY_DECOR, ...SERVER_DECOR, ...VAULT_DECOR, ...LIFT_DECOR,
  ],
  visual: tidy(VISUAL),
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
