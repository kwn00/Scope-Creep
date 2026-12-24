/**
 * SC-103 — "Downsizing" (Shipping & Receiving, 2nd floor).
 *
 * Idea: the reverse of SC-101. A huge prop held close to you becomes small when you let go.
 *
 *   Records closet (spawn)  A 4-tonne filing cabinet ("Legacy Archive") plugs the only doorway.
 *                           It can't be pushed — but anything can be picked up. Look at your feet (or
 *                           a near wall) and let go: it becomes a normal / tiny cabinet. (It can't be
 *                           "thrown" through the doorway at full size — it doesn't fit through — so the
 *                           only way out is to set it down smaller somewhere in the narrow closet.)
 *   Shipping hall           Twist: a "Goldilocks" freight scale wants 110–180 kg — no more, no less.
 *                           The only thing to ship is an MVP that has scope-crept to 5.4 t. Held
 *                           over the scale it stays too heavy (it's still huge on screen), so:
 *                           shrink it against a wall (too light now, ~50 kg), pick it up again and
 *                           step back/forward while watching the HUD kg until it reads 110–180, then
 *                           drop it on the scale. Too heavy → too light → just right. The freight
 *                           door latches open → NEXT SPRINT.
 *
 * Cheese closed: nothing small enough to sum into the window ships with the level (every prop must
 * be resized); the window starts at 110 kg, the player's push limit, so a shrunken MVP can't simply be
 * shoved onto the scale; the scale ignores the player; the door is latched so the MVP can't be "borrowed";
 * nothing tall enough to strand a prop out of reach (all furniture tops ≤ 2.3 m); furniture collides
 * as single blocks so shelves can't be used as ladders.
 *
 * Look (docs/ART_BIBLE.md): 1974, and everything gets smaller towards the scale. The closet is dark, brown and lined with card
 * drawers that shrink with height; one lamp. Its doorway frames the mouth of the Downsizer in full sun. In the hall four
 * rooflights of one design in four sizes, XXL to M, throw four patches of sun along the way from the MVP to the scale; the
 * bays painted under them, the stripes on the walls, the parcel carousel and the machine's own stages shrink the same way. The
 * scale stands on a pale mat in its own pool of light, a painted lane leads from it to the freight door.
 * Mustard, orange and brown on the walls, white brick to the shoulder; all steel is petrol, the cool counterweight that lets the
 * coral MVP stand out.
 *   colliders   the old furniture blocks, unchanged and hidden; models fitted to them draw them
 *   the rest    decor without colliders, `visual.arch`, `visual.lights`; the MVP's way, the west wall under the memo and the
 *               scale stay clear
 */
import type { ArchDef, ArchShape, DecorDef, DecorKind, Finish, LevelDef, SignDef, SolidDef, SolveStep, Vec2, Vec3, VisualDef } from '../types';
import { arch, archRoom, lettering, run, spotLights } from './arch';
import {
  againstWall, box, decor, doorFor, exitAt, onFloor, onTop, plate, prop, room, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

// ───────────────────────────── layout ─────────────────────────────
// Every surface gets a finish below, so the rooms are all plain 'wall'.

/** Records closet (spawn). Its north wall is the shipping hall's south wall. */
const A: RoomSpec = { x0: -2.2, z0: -4.6, x1: 2.2, z1: 1.6, height: 4.0, omit: ['n'], floor: 'wall', ceiling: 'wall', lights: false };

/** Shipping & Receiving hall. */
const B: RoomSpec = {
  x0: -8, z0: -16, x1: 8, z1: -4.8, height: 4.8, floor: 'wall', ceiling: 'wall', lights: false,
  doors: [
    { side: 's', at: 0, width: 1.2, height: 2.3 },        // from the closet (plugged by the archive)
    { side: 'e', at: -10.4, width: 1.8, height: 2.8 },    // freight door → elevator alcove
  ],
  windows: [
    { side: 'n', at: -4.6, width: 3.2, height: 1.5, sill: 2.7 },
    { side: 'n', at: 0.6, width: 3.2, height: 1.5, sill: 2.7 },
    { side: 'n', at: 5.4, width: 3.2, height: 1.5, sill: 2.7 },
  ],
};

/** Freight elevator alcove behind the latched door. */
const E: RoomSpec = { x0: 8.2, z0: -11.6, x1: 10.6, z1: -9.2, height: 3.6, omit: ['w'], floor: 'wall', ceiling: 'wall', lights: false };

const PLATE_POS: Vec3 = [5.4, 0, -13.4];

// ───────────────────────────── palette ─────────────────────────────

const BROWN = '#4a2413', DEEP = '#2c1a10', ORANGE = '#b84a12', MUSTARD = '#d4a446', CREAM = '#eadab4', AVOCADO = '#70733c', INK = '#33190d';
/** What is steel is petrol: the one cool colour of the hall. Mustard, orange and brown need it, and the coral MVP stands out against it. */
const PETROL = '#1f4a4c', DECK = '#dfe3dc';
const DARKSTEEL = 'paint#2c1a10' as const;

/** x, z of the closet's lamp; its rim hangs at 2.5 m, the bulb 8 cm higher. */
const LAMP: Vec2 = [0.98, -1.0];

// ───────────────────────────── colliders and the models that draw them ─────────────────────────────

const NC = { collide: false } as const;
/** Invisible collision block (furniture collides as one simple box: no ladders, no snags). */
const block = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): SolidDef =>
  box([(x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], 'metal', { visible: false });

/** Tiny deterministic PRNG for box sizes. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Every decor (visual-only furniture) of the level, collected while the solids are built. */
const DECOR: DecorDef[] = [];
type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide' | 'rotY'>;

/**
 * A decor model fitted to the box `pos`/`size` (world extents), its front turned to `rotY`
 * (0 faces +Z / south; ±90 swap the box's x and z extents into the model's frame).
 */
function fit(kind: DecorKind, pos: Vec3, size: Vec3, rotY = 0, opts: FitOpts = {}): DecorDef {
  const side = Math.abs(Math.round(rotY / 90)) % 2 === 1;
  return decor(kind, pos, { ...opts, size: side ? [size[2], size[1], size[0]] : size, rotY, onFloor: false });
}

/** Furniture box → detailed model: the box keeps colliding (hidden), the decor draws it. */
function dressed(s: SolidDef, kind: DecorKind, rotY = 0, opts: FitOpts = {}): SolidDef {
  DECOR.push(fit(kind, s.pos, s.size, rotY, opts));
  return { ...s, visible: false };
}

/** Shelving over [x0,x1]×[z0,z1], as tall as its top shelf; collides as one block (shelves can't be used as ladders). */
function shelving(x0: number, z0: number, x1: number, z1: number, levels: number[], rotY: number, variant: number, color?: string): SolidDef {
  return dressed(block(x0, z0, x1, z1, levels[levels.length - 1] + 0.04), 'shelfUnit', rotY, { variant, color });
}

/** Potted plant: the colliders stay pot + two foliage blocks (all solid, so nothing can hide inside it). */
function plant(x: number, z: number, h: number, look: DecorOpts): SolidDef[] {
  DECOR.push(decor('tallPlant', [x, 0, z], look));
  return [
    box([x, 0.22, z], [0.42, 0.44, 0.42], 'trim', { visible: false }),
    box([x, 0.44 + h * 0.3, z], [0.62, h * 0.6, 0.62], 'grass', { visible: false }),
    box([x + 0.05, 0.44 + h * 0.75, z - 0.04], [0.42, h * 0.4, 0.42], 'grass', { visible: false }),
  ];
}

/** A wooden pallet stacked with parcels (collides as one block, same height as ever). */
function pallet(x: number, z: number, seed: number, variant: number, rotY: number, color?: string): SolidDef {
  const r = rng(seed);
  let y = 0.14;
  for (let i = 0; i < 2; i++) {
    y += 0.35 + r() * 0.2;
    r(); // (the old box jitter draws: keep the sequence so the block height never changes)
    r();
  }
  DECOR.push(onFloor('pallet', x, z, 0, { size: [1.2, 0.14, 1.2], variant: seed % 2 }));
  DECOR.push(onFloor('boxStack', x, z, 0.14, { size: [1.06, y - 0.14, 1.02], variant, rotY, color }));
  // what its cap says, for the first corner one looks back from
  if (variant === 6) DECOR.push(onFloor('landmark', x, z, y - 0.002, { size: [1.0, 0.02, 0.96], variant: 1039, rotY }));
  return block(x - 0.6, z - 0.6, x + 0.6, z + 0.6, y);
}

/** The Downsizer: its body fills the free-standing block that screens the hall from the closet's doorway. */
const MACHINE = block(-2.4, -8.6, 2.4, -8.15, 2.3);
DECOR.push(decor('landmark', [0, 0, -8.375], { size: [4.8, 2.3, 0.45], variant: 1030, color: AVOCADO, onFloor: true }));
DECOR.push(decor('landmark', [0, 0, -8.375], { size: [4.8, 2.3, 0.45], variant: 1037, color: AVOCADO, onFloor: true }));
/** Its name ends before the duct, seen from the closet's door. */
DECOR.push(decor('landmark', [-0.22, 2.3, -8.285], { size: [4.2, 0.65, 0.1], variant: 1035, onFloor: true }));

/** The mail cart beside the machine (x, z). Its canvas: four panels in two tones, as solids for the sake of a clean light map. */
const CART: Vec2 = [2.98, -8.4];
const canvas = (): SolidDef[] => ([[0.17, 0.46, '#a8481a'], [0.46, 1.125, '#dccb9c']] as const).flatMap(([y0, y1, tint]) => [-1, 1].flatMap((s) => [
  box([CART[0], (y0 + y1) / 2, CART[1] + s * 0.298], [0.71, y1 - y0, 0.014], 'cork', { ...NC, finish: { name: 'plaster', tint } }),
  box([CART[0] + s * 0.348, (y0 + y1) / 2, CART[1]], [0.014, y1 - y0, 0.582], 'cork', { ...NC, finish: { name: 'plaster', tint } }),
]));

/** Shipping desk (its block is below): sitter on the hall side, facing the south wall. */
const DESK = { pos: [6.5, 0.38, -6.0] as Vec3, size: [2.2, 0.76, 0.8] as Vec3 };

// ───────────────────────────── rooflights ─────────────────────────────

/** x0, z0, x1, z1 of the openings. The four in the row are one design in four sizes; the long one lights the machine. */
type Rect = [number, number, number, number];
const XXL: Rect = [-7.75, -9.56, -4.67, -6.48], XL: Rect = [-3.67, -10.12, -1.15, -7.6], L: Rect = [-0.33, -10.68, 1.63, -8.72], M: Rect = [2.3, -10.96, 3.98, -9.28];
const STRIP: Rect = [-4.0, -6.48, 1.4, -5.08];
const ROOFLIGHTS: Rect[] = [XXL, XL, L, M, STRIP];
const KERB: Finish = { name: 'plaster', tint: '#ecdcb6' }, BAR: Finish = { name: 'plaster', tint: DEEP };

/** Glass, a deep kerb that catches the sun, glazing bars nx × nz. */
function rooflight([x0, z0, x1, z1]: Rect, nx: number, nz: number, bar: number): SolidDef[] {
  const t = 0.08, h = 0.3, top = B.height, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  const kerb = (pos: Vec3, size: Vec3): SolidDef => box(pos, size, 'wall', { ...NC, finish: KERB });
  const rod = (pos: Vec3, size: Vec3): SolidDef => box(pos, size, 'wall', { ...NC, finish: BAR });
  return [
    box([cx, top - 0.012, cz], [w, 0.02, d], 'skyWindow', NC),
    kerb([x0 - t / 2, top - h / 2, cz], [t, h, d + 2 * t]),
    kerb([x1 + t / 2, top - h / 2, cz], [t, h, d + 2 * t]),
    kerb([cx, top - h / 2, z0 - t / 2], [w, h, t]),
    kerb([cx, top - h / 2, z1 + t / 2], [w, h, t]),
    ...Array.from({ length: nx - 1 }, (_, i) => rod([x0 + (w * (i + 1)) / nx, top - 0.022 - bar * 0.7, cz], [bar, bar * 1.4, d])),
    ...Array.from({ length: nz - 1 }, (_, i) => rod([cx, top - 0.022 - bar * 0.7, z0 + (d * (i + 1)) / nz], [w, bar * 1.4, bar])),
  ];
}

/** The hall's ceiling without the rooflights and their kerbs, as rectangles whose edges lie on the ribs of the deck. */
function deckParts(pitch: number): Rect[] {
  const out: Rect[] = [];
  let open: Rect[] = [];
  const n = Math.round((B.z1 - B.z0) / pitch), k = 0.08;
  for (let i = 0; i < n; i++) {
    const za = B.z0 + i * pitch, zb = za + pitch;
    const cuts = ROOFLIGHTS.filter((r) => r[1] - k < zb - 1e-6 && r[3] + k > za + 1e-6).sort((p, q) => p[0] - q[0]);
    const spans: Vec2[] = [];
    let x = B.x0;
    for (const c of cuts) { if (c[0] - k - x > 0.1) spans.push([x, c[0] - k]); x = Math.max(x, c[2] + k); }
    if (B.x1 - x > 0.1) spans.push([x, B.x1]);
    const next: Rect[] = [];
    for (const [a, b] of spans) {
      const old = open.find((o) => Math.abs(o[0] - a) < 1e-6 && Math.abs(o[2] - b) < 1e-6);
      if (old) { old[3] = zb; next.push(old); } else { const r: Rect = [a, za, b, zb]; out.push(r); next.push(r); }
    }
    open = next;
  }
  // a hair of overlap: no pinholes to the sky between the parts
  return out.map(([a, z0, b, z1]): Rect => [a, z0, b, Math.min(z1 + 0.006, B.z1)]);
}

/** Framed cork board on a wall of the hall. 31 mm: from 3 cm on the paint on the wall stops at it. */
function board(side: 'n' | 's' | 'w', at: number, y: number, w: number, h: number): SolidDef[] {
  const t = 0.031, f = 0.05;
  const put = (ds: number, dy: number, sw: number, sh: number, d: number, look: Partial<SolidDef>): SolidDef => {
    const s = at + ds;
    const pos: Vec3 = side === 'w' ? [B.x0 + d / 2, y + dy, s] : [s, y + dy, side === 'n' ? B.z0 + d / 2 : B.z1 - d / 2];
    return { ...box(pos, side === 'w' ? [d, sh, sw] : [sw, sh, d], 'cork', NC), ...look };
  };
  const wood: Partial<SolidDef> = { material: 'wall', finish: { name: 'plaster', tint: BROWN } };
  return [
    put(0, 0, w, h, t, {}),
    put(0, h / 2 + f / 2, w + 2 * f, f, 0.034, wood), put(0, -h / 2 - f / 2, w + 2 * f, f, 0.034, wood),
    put(-w / 2 - f / 2, 0, f, h, 0.034, wood), put(w / 2 + f / 2, 0, f, h, 0.034, wood),
  ];
}

/** A sheet pinned to such a board. */
const onBoard = (side: 'n' | 's' | 'w', at: number, y: number): Pick<SignDef, 'type' | 'pos' | 'rotY'> => ({
  type: 'sign', rotY: { n: 0, s: 180, w: 90 }[side], pos: side === 'w' ? [B.x0 + 0.045, y, at] : [at, y, side === 'n' ? B.z0 + 0.045 : B.z1 - 0.045],
});

// ───────────────────────────── props ─────────────────────────────

/** 4.2 t of legacy paperwork, wedged against the closet's only doorway. */
const archive = prop('archive', 'cabinet', 0, A.z0 + 0.3 * 3.6 + 0.02, { scale: 3.6 });
/** The MVP, after "a little" scope creep: 3 m cube, 5.4 t. Must ship at 110–180 kg (×2.73–3.22). */
const mvp = prop('mvp', 'mvp', -4.6, -11.9, { scale: 10, rotY: 12 });

// ───────────────────────────── solids ─────────────────────────────

const PILASTER: Finish = { name: 'plaster', tint: PETROL };

const solids: SolidDef[] = [
  ...room(A),
  ...room(B),
  ...room(E),

  // Sky behind the north windows.
  ...[-4.6, 0.6, 5.4].map((x) => box([x, 3.45, B.z0 - 0.75], [3.8, 2.2, 0.1], 'skyWindow', NC)),
  // A dark backing outside the shell, so that nothing bright lies behind the hair cracks where finishes meet in T-junctions: under
  // the floor, over the ceiling north of the rooflights, behind the north wall. (Their sizes, and the height of the canvas' lower band,
  // also decide what lies side by side in the light map. With these no wall has a sky-lit neighbour there that tints its edge blue.)
  box([0, -0.25, (B.z0 + B.z1) / 2], [16.2, 0.04, 11.3], 'wall', { ...NC, finish: { name: 'plaster', tint: DEEP } }),
  box([0, 5.06, -13.75], [16.2, 0.04, 4.7], 'wall', { ...NC, finish: { name: 'plaster', tint: DEEP } }),
  ...([[0, 1.32, 16.4, 2.64], [0, 4.52, 16.4, 0.56], [-7.13, 3.44, 1.74, 1.6], [-2, 3.44, 1.9, 1.6], [3, 3.44, 1.5, 1.6], [7.6, 3.44, 1.1, 1.6]] as const)
    .map(([x, y, w, h]) => box([x, y, B.z0 - 0.225], [w, h, 0.04], 'wall', { ...NC, finish: { name: 'plaster', tint: DEEP } })),
  // Pilasters between the windows. What is drawn stands 2 mm off the wall and the floor: touching them, they would cut floor, ceiling
  // and wall into pieces, and the haze shows as a row of dots in the hair cracks between those.
  ...[-2.0, 3.0].flatMap((x) => [
    box([x, 2.4, B.z0 + 0.15], [0.5, 4.8, 0.3], 'wall', { visible: false }),
    box([x, 2.401, B.z0 + 0.151], [0.5, 4.798, 0.298], 'wall', { ...NC, finish: PILASTER }),
  ]),
  // even divisions: the thin bar in the middle of every sky window falls behind one of these
  ...rooflight(XXL, 4, 4, 0.07),
  ...rooflight(XL, 4, 4, 0.058),
  ...rooflight(L, 4, 4, 0.048),
  ...rooflight(M, 4, 4, 0.04),
  ...rooflight(STRIP, 4, 2, 0.055),

  // ── Closet: shelving along the west wall, boxes and paint along the east wall.
  shelving(-2.2, -3.1, -1.75, -0.6, [0.12, 0.75, 1.4, 2.05], 90, 1),
  dressed(box([1.75, 0.3, -1.2], [0.7, 0.6, 0.6], 'cardboard'), 'boxStack', -90, { variant: 3 }),
  dressed(box([1.8, 0.85, -1.25], [0.55, 0.5, 0.5], 'cardboard'), 'boxStack', -84, { variant: 9 }),
  dressed(box([1.7, 0.25, -0.45], [0.6, 0.5, 0.5], 'cardboard'), 'paperStack', -95, { variant: 2 }),
  dressed(box([1.85, 0.18, -2.3], [0.4, 0.36, 0.4], 'hazard'), 'paintCans', -90, { variant: 1 }),

  // ── Shipping hall.
  MACHINE,
  ...canvas(),
  // Shelving along the north wall (west half).
  shelving(-7.6, -16, -5.3, -15.4, [0.12, 0.8, 1.5, 2.2], 0, 0, '#b84a12'),
  shelving(-4.2, -16, -2.5, -15.4, [0.12, 0.8, 1.5, 2.2], 0, 2, '#b84a12'),
  // Pallets of parcels (south-west).
  pallet(-6.6, -6.2, 21, 6, 3, '#b84a12'),
  pallet(-4.9, -6.0, 22, 4, -4),
  // Shipping desk (south-east) + vending machine.
  block(5.4, -6.4, 7.6, -5.6, 0.76),
  dressed(box([7.575, 0.95, -7.55], [0.85, 1.9, 0.9], 'wallAccent'), 'vendingMachine', -90, { variant: 2, color: '#b84a12' }),
  // Platform trolley parked by the scale (handle towards the hall).
  block(2.3, -15.55, 2.9, -14.2, 0.6),
  // Roller conveyor (east wall, north of the door). On it, a metre from the scale, stands something that cannot be mistaken for a parcel.
  dressed(block(7.15, -16, 8.0, -12.2, 0.88), 'conveyor', -90, { variant: 0 }),
  box([7.4, 1.05, -14.9], [0.55, 0.45, 0.5], 'cardboard', { visible: false }),
  // The scale's readout console (drawn by the plate element on its spawn-facing side, i.e. south,
  // 1.52 m from the centre) has no collider of its own: block it so the player can't stand inside it
  // and a prop can't be put down through it.
  block(PLATE_POS[0] - 0.33, PLATE_POS[2] + 1.52 - 0.13, PLATE_POS[0] + 0.33, PLATE_POS[2] + 1.52 + 0.13, 0.46),
  // Notice boards: paper hangs on cork, not on paint.
  ...board('n', PLATE_POS[0], 1.79, 1.9, 1.3),
  ...board('w', -9.6, 1.8, 1.7, 1.3),
  ...board('s', 2.75, 1.62, 1.5, 1.05),
  // Plants.
  ...plant(-7.5, -5.3, 1.3, { size: [0.95, 2.2, 0.95], variant: 1, color: '#b84a12', rotY: 40 }),
  ...plant(7.5, -8.6, 1.1, { size: [0.8, 1.7, 0.8], variant: 3, color: '#e9dcc0', rotY: 110 }),
  ...plant(-0.9, -15.5, 1.0, { size: [0.9, 1.75, 0.9], variant: 0, color: '#d39b2e', rotY: 200 }),
  // The closet's door sill, of the closet's own timber (a hair over a centimetre: from there on no steel strip is laid on it;
  // it ends in line with the skirting: further out it would cut the floor along the whole wall).
  box([0, 0.00505, -4.7], [1.2, 0.0101, 0.24], 'wall', { ...NC, finish: { name: 'oakPlank', tint: '#8a5f3c' } }),
  // Elevator alcove: hazard sill at the freight door.
  box([8.1, 0.005, -10.4], [0.5, 0.006, 1.8], 'hazard', NC), // (2 mm off the floor, like the pilasters)
];

// ───────────────────────────── decor (visual only) ─────────────────────────────
// Floor-standing pieces only stand against walls, off every route the solution (or a carried MVP) takes.

/** Desk-local (lx, lz) → world, for a desk turned 180° (its front, +Z local, faces north). */
const onDesk = (kind: DecorKind, lx: number, lz: number, opts: Omit<DecorOpts, 'onFloor'> = {}): DecorDef =>
  onTop(kind, DESK, -lx, -lz, { ...opts, rotY: 180 + (opts.rotY ?? 0) });

DECOR.push(
  // ── Closet: card drawers on three walls, archive boxes up to the ceiling.
  // (the models are 3 cm deep; a few drawers above 2.45 m stand open, hence the deeper box)
  decor('landmark', [0, 0, A.z0 + 0.0805], { size: [4.4, 4.0, 0.16], variant: 1034, onFloor: true }),
  decor('landmark', [-1.05, 0, A.z1 - 0.0805], { size: [2.3, 4.0, 0.16], rotY: 180, variant: 1033, onFloor: true }),
  decor('landmark', [1.15, 0, A.z1 - 0.0805], { size: [2.1, 4.0, 0.16], rotY: 180, variant: 1033, onFloor: true }),
  decor('landmark', [A.x1 - 0.0805, 0, -2.95], { size: [3.3, 4.0, 0.16], rotY: -90, variant: 1033, onFloor: true }),
  decor('landmark', [A.x1 - 0.0805, 0, 0.15], { size: [2.9, 4.0, 0.16], rotY: -90, variant: 1033, onFloor: true }),
  // its lamp: a clear bulb under an enamel shade
  decor('landmark', [LAMP[0], A.height - 0.75, LAMP[1]], { size: [0.46, 1.5, 0.46], variant: 1039, color: '#6f7a35', onFloor: false }),
  // open shelves in the corners: a filing cabinet here would look like the one thing one is asked to pick up
  againstWall(A, 's', 'bookshelf', -1.66, { size: [0.94, 1.32, 0.36], variant: 7, color: '#2f6a6c', gap: 0.04, blocksPlayer: true }),
  againstWall(A, 's', 'bookshelf', 1.66, { size: [0.94, 1.32, 0.36], variant: 15, color: '#2f6a6c', gap: 0.04, blocksPlayer: true }),
  decor('boxStack', [-1.78, 1.32, 1.37], { size: [0.6, 0.62, 0.34], rotY: 178, variant: 3, onFloor: true }),
  decor('boxStack', [1.86, 1.32, 1.37], { size: [0.5, 0.34, 0.34], rotY: 183, variant: 9, onFloor: true }),
  decor('boxStack', [-1.97, 2.09, -2.55], { size: [0.95, 1.25, 0.4], rotY: 91, variant: 3, onFloor: true }),
  decor('boxStack', [-1.97, 2.09, -1.6], { size: [0.8, 0.85, 0.4], rotY: 88, variant: 9, onFloor: true }),
  decor('boxStack', [-1.96, 2.09, -0.92], { size: [0.55, 1.5, 0.4], rotY: 90, variant: 3, onFloor: true }),
  decor('rug', [0, 0, -0.75], { size: [3.0, 0.012, 1.3], rotY: 90, variant: 1, color: '#7a2f20' }),
  ...[-1.72, 1.72].map((x) => decor('wallSconce', [x, 2.6, A.z0 + 0.1], { size: [0.17, 0.3, 0.14], variant: 2, color: '#6f7a35' })),
  wallDecor(A, 'w', 'wallSconce', -0.25, 2.56, { size: [0.17, 0.3, 0.14], variant: 2, color: '#6f7a35' }),
  wallDecor(A, 'e', 'wallClock', -0.75, 2.62, { size: [0.36, 0.36, 0.06], variant: 1 }),
  wallDecor(A, 'w', 'ventGrille', -2.24, 3.58, { size: [0.52, 0.3, 0.04], variant: 3 }),
  againstWall(A, 'w', 'coatRack', 0.4, { size: [0.5, 1.75, 0.5], variant: 4, blocksPlayer: true }),

  // ── Shipping desk: dispatch, 1974.
  fit('desk', DESK.pos, DESK.size, 180, { variant: 1 }),
  onDesk('landmark', -0.3, -0.14, { size: [0.52, 0.46, 0.38], rotY: 8, variant: 1039, color: '#d8c9a4' }),   // TRACKING #MVP-001
  onDesk('typewriter', 0.42, 0.02, { rotY: -6, variant: 2, color: '#b84a12' }),
  onDesk('landmark', 0.42, 0.02, { size: [0.36, 0.22, 0.36], rotY: -6, variant: 1039 }),                       // the page in it
  onDesk('deskLamp', 0.9, -0.2, { rotY: -30, variant: 4, color: '#d39b2e' }),
  onDesk('paperStack', -0.82, 0.06, { rotY: 10, variant: 3 }),
  onDesk('deskClutter', -0.42, 0.2, { size: [0.4, 0.15, 0.26], rotY: -4, variant: 5 }),
  decor('officeChair', [6.35, 0, -6.75], { rotY: -14, variant: 3, color: '#b84a12' }),
  decor('landmark', [6.3, 0, -6.65], { size: [3.0, 0.02, 2.2], variant: 1038, color: '#c9b182', onFloor: true }),
  againstWall(B, 's', 'printer', 4.35, { variant: 1 }),
  againstWall(B, 's', 'waterCooler', 5.0, { variant: 1, color: '#d39b2e' }),
  onFloor('trashBin', 7.72, -6.72, 0, { size: [0.34, 0.56, 0.34], variant: 3 }),

  // ── Goods.
  onFloor('landmark', CART[0], CART[1], 0, { size: [0.8, 1.15, 0.7], variant: 1036, blocksPlayer: true }),
  againstWall(B, 'n', 'parcelCage', 0.45, { size: [0.8, 1.7, 0.7], variant: 1, blocksPlayer: true, gap: 0.05 }),
  againstWall(B, 'n', 'parcelCage', 1.4, { size: [0.8, 1.7, 0.7], rotY: 4, variant: 0, blocksPlayer: true, gap: 0.07 }),
  againstWall(B, 's', 'handTruck', -3.25, { size: [0.5, 1.25, 0.45], variant: 2, blocksPlayer: true }),
  wallDecor(B, 's', 'fireExtinguisher', -1.42, 0.5, { variant: 0 }),
  fit('trolley', [2.6, 0.55, -14.875], [0.6, 1.1, 1.35], 180, { variant: 0 }),

  // the size checker on the conveyor: its case fills the block at (7.4, 1.05, -14.9), bars bridge the rollers to the far rail
  fit('landmark', [7.56, 1.0125, -14.9], [0.88, 0.525, 0.5], -90, { variant: 1036, color: AVOCADO }),

  // ── Up there: the carousel, and the chute that brings its parcels down to the conveyor.
  decor('landmark', [-0.5, B.height - 0.29, -13.1], { size: [14.4, 0.58, 3.3], variant: 1031, onFloor: false }),
  decor('landmark', [7.6, 0.8, -15.58], { size: [0.8, 3.6, 0.8], variant: 1032, onFloor: true }),

  // ── Walls.
  wallDecor(B, 's', 'wallClock', 3.0, 3.5, { size: [0.6, 0.6, 0.08], variant: 3 }),
  wallDecor(B, 'e', 'exitSign', -10.4, 3.12, { variant: 2 }),
  wallDecor(B, 'e', 'fireExtinguisher', -9.2, 0.5, { variant: 0 }),
  wallDecor(B, 'w', 'toolPegboard', -6.95, 0.92, { size: [1.2, 0.8, 0.04], variant: 3 }),
  wallDecor(B, 's', 'pictureFrame', -2.45, 1.05, {
    size: [0.5, 0.62, 0.04], variant: 6, label: { en: 'Employee of the month: Pallet #2', ko: '이달의 사원: 2번 팔레트' },
  }),
);

// ───────────────────────────── architecture ─────────────────────────────

const RA = archRoom(A), RB = archRoom(B), RE = archRoom(E);

const CLOSET_ARCH: ArchDef[] = arch(
  RA.skin({ floor: { name: 'oakPlank', tint: '#b58f66' }, walls: { name: 'wallpaper', tint: '#b07a3c' }, ceiling: { name: 'plaster', tint: '#94714e' } }),
  RA.wall('w', { kind: 'field', finish: { name: 'wallpaper', tint: '#b07a3c' }, y: [2.42, 3.96] }),
  RA.top({ kind: 'beams', type: 'timber', mat: 'walnut#a98a6c', along: 'x', at: [-4.2, -3.4, -2.6, -1.8, -1.0, -0.2, 0.6, 1.4], w: 0.1, h: 0.2 }),
  RA.wall('w', { kind: 'panelling', mat: 'walnut', style: 'flat', y: [0, 2.42], rows: [1, 1.4], pitch: 0.72, cap: 'walnut' }),
  RA.wall('w', { kind: 'moulding', profile: 'skirtTall', mat: 'walnut' }, { kind: 'moulding', profile: 'corniceSmall', mat: 'walnut' }),
  RA.wall('n', { kind: 'surround', style: 'timber', mat: 'walnut', to: 'doors' }),
  run('pipe', [[1.98, 3.72, 1.5], [1.98, 3.72, -4.55]], { n: 2, r: 0.045, mats: ['paint#8a4a24', 'paint#6f7a35'], hang: 4.0, valves: [2.2] }),
);

/** Three stripes on one wall as tapering bands: height of the lowest edge and width at both ends (reader's left and right). */
const taper = (xa: number, ya: number, wa: number, xb: number, yb: number, wb: number, colors: string[] = [BROWN, CREAM, ORANGE]): ArchShape[] =>
  colors.map((color, i): ArchShape => ({ t: 'poly', color, pts: [[xa, ya + i * wa], [xb, yb + i * wb], [xb, yb + (i + 1) * wb], [xa, ya + (i + 1) * wa]] }));
/** Height and width of a stripe where the band is narrow: at the closet's door, at the freight door, in the corner between them. */
const BAND_Y = 1.88, BAND_W = 0.15;
/** … and where it is a metre: in the corner behind the MVP; it starts on the brown course. In the corner between the south and the west wall. */
const WIDE_Y = 1.5, WIDE_W = 1.064, WEST_Y = 1.8, WEST_W = 0.32;
/** Glazed brick comes in courses of 7.5 cm: 19 white ones and a brown one. */
const WHITE_H = 1.425, DADO_H = 1.5;
/** The same stripes at that width from xa to xb, climbing over a door in concentric turns (`r`: radius inside the band). */
const climb = (xa: number, xb: number, door: { x: number; half: number; top: number }, r: number): ArchShape[] =>
  [BROWN, CREAM, ORANGE].map((color, i): ArchShape => {
    const m = (i + 0.5) * BAND_W, b = 3 * BAND_W, X = door.half + 0.17, T = door.top + 0.17;
    const turn = (cx: number, cy: number, q: number, a0: number, a1: number): Vec2[] => Array.from({ length: 13 }, (_, k) => {
      const a = ((a0 + ((a1 - a0) * k) / 12) * Math.PI) / 180;
      return [cx + q * Math.cos(a), cy + q * Math.sin(a)];
    });
    return {
      t: 'line', color, w: BAND_W + 0.002, pts: [
        [xa, BAND_Y + m],
        ...turn(door.x - X - r - b, BAND_Y + r + b, r + b - m, -90, 0), ...turn(door.x - X + r, T - r, r + m, 180, 90),
        ...turn(door.x + X - r, T - r, r + m, 90, 0), ...turn(door.x + X + r + b, BAND_Y + r + b, r + b - m, 180, 270),
        [xb, BAND_Y + m],
      ],
    };
  });

/** Floor paint, cut along the tiles (15 cm, joints on multiples of that): no two of them wear quite the same. */
const TILE = 0.15;
const paintNoise = (i: number, j: number, k: number): number => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
/** Part of a convex polygon with a·x + b·y ≤ c. */
const cutBy = (p: Vec2[], a: number, b: number, c: number): Vec2[] => p.flatMap((q, i): Vec2[] => {
  const r = p[(i + 1) % p.length], u = a * q[0] + b * q[1] - c, v = a * r[0] + b * r[1] - c;
  const m: Vec2 = [q[0] + ((r[0] - q[0]) * u) / (u - v || 1), q[1] + ((r[1] - q[1]) * u) / (u - v || 1)];
  return u <= 0 ? (v <= 0 ? [q] : [q, m]) : v <= 0 ? [m] : [];
});
const onTiles = (polys: Vec2[][], tones: string[]): ArchShape[] => {
  const by = new Map<string, ArchShape[]>(tones.map((t) => [t, []]));
  for (const p of polys) {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    for (let i = Math.floor(Math.min(...xs) / TILE); i * TILE < Math.max(...xs); i++) for (let j = Math.floor(Math.min(...ys) / TILE); j * TILE < Math.max(...ys); j++) {
      const q = cutBy(cutBy(cutBy(cutBy(p, -1, 0, -i * TILE), 1, 0, (i + 1) * TILE), 0, -1, -j * TILE), 0, 1, (j + 1) * TILE);
      const area = q.reduce((n, a, k) => n + a[0] * q[(k + 1) % q.length][1] - q[(k + 1) % q.length][0] * a[1], 0) / 2;
      if (q.length > 2 && Math.abs(area) > 2e-5) by.get(tones[Math.floor(paintNoise(i, j, 0) * tones.length)])!.push({ t: 'poly', color: '', pts: q });
    }
  }
  return [...by].flatMap(([color, list]) => list.map((x) => ({ ...x, color })));
};
const WORN = [CREAM, '#e6d8b6', '#e0d0ab'];
/** Band of width w along the edge of a rounded rectangle, as convex pieces. */
const frameBand = (x0: number, y0: number, x1: number, y1: number, r: number, w: number): Vec2[][] => {
  const ring = (q: number): Vec2[] => ([[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180], [x1 - r, y0 + r, 270]] as const).flatMap(([cx, cy, a]) =>
    Array.from({ length: 9 }, (_, k): Vec2 => { const t = ((a + (90 * k) / 8) * Math.PI) / 180; return [cx + q * Math.cos(t), cy + q * Math.sin(t)]; }));
  const o = ring(r + w / 2), i = ring(r - w / 2);
  return o.map((p, k) => [p, o[(k + 1) % o.length], i[(k + 1) % o.length], i[k]]);
};
const slab4 = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Slanting bars inside a rectangle. */
const hatch = (x0: number, y0: number, x1: number, y1: number, bar: number, pitch: number): Vec2[][] => {
  const out: Vec2[][] = [];
  for (let c = x0 + y0 - pitch; c < x1 + y1; c += pitch) {
    const p = cutBy(cutBy(slab4(x0, y0, x1, y1), -1, -1, -c), 1, 1, c + bar * Math.SQRT2);
    if (p.length > 2) out.push(p);
  }
  return out;
};

/** Painted bay on the floor: rounded square of side s round (x, z), its size in front of it. */
const bay = (x: number, z: number, s: number, name: string, h: number): ArchShape[] => {
  const e = s / 2, w = 0.03 * s + 0.012;
  return [
    ...onTiles(frameBand(x - e, -z - e, x + e, -z + e, 0.12 * s, w), WORN),
    lettering(name, h, CREAM, { x: x - e + 0.06 * s, y: -z - e - h * 1.35, weight: 0.22 }),
  ];
};
/** A word on the floor whose letters shrink from h0 to h1; its middle at x. */
const shrinking = (word: string, x: number, y: number, h0: number, h1: number): ArchShape[] => {
  const n = word.length, hs = [...word].map((_, i) => h0 * (h1 / h0) ** (i / (n - 1)));
  const adv = hs.map((h, i) => h * (word[i] === ' ' ? 0.42 : word[i] === 'I' ? 0.42 : word[i] === 'M' ? 1.02 : 0.86));
  let q = x - adv.reduce((p, c) => p + c, 0) / 2;
  return [...word].flatMap((c, i): ArchShape[] => { const at = q; q += adv[i]; return c === ' ' ? [] : [lettering(c, hs[i], CREAM, { x: at, y, weight: 0.22 })]; });
};
const arrow = (x: number, z: number, len: number, w: number): ArchShape => ({ t: 'arrow', color: CREAM, x, y: -z, len, w });

/** Parcels riding on the stripes of the east wall, in the colours of the stripes: smaller and smaller towards the scale. */
const parade = (): ArchShape[] => {
  const y = BAND_Y + 3 * BAND_W;
  let b = -4.98;
  return [0.92, 0.645, 0.45, 0.315, 0.22].flatMap((w): ArchShape[] => {
    const h = w * 0.8, a = b - w, dx = -w * 0.27, dy = w * 0.17, t0 = a + w * 0.4, t1 = a + w * 0.56, top = y + h;
    b = a + dx - w * 0.1;
    return [
      { t: 'poly', color: CREAM, pts: [[a, y], [a + w, y], [a + w, top], [a, top]] },
      { t: 'poly', color: BROWN, pts: [[a + dx, y + dy], [a, y], [a, top], [a + dx, top + dy]] },
      { t: 'poly', color: ORANGE, pts: [[a, top], [a + w, top], [a + w + dx, top + dy], [a + dx, top + dy]] },
      { t: 'poly', color: BROWN, pts: [[t0, top - h * 0.34], [t1, top - h * 0.34], [t1, top + 0.001], [t0, top + 0.001]] },
      { t: 'poly', color: BROWN, pts: [[t0, top], [t1, top], [t1 + dx, top + dy], [t0 + dx, top + dy]] },
    ];
  });
};

/** Height marks: the size a parcel has when it reaches the line. */
const sizeChart = (color: string, rows: Array<[number, string, string?]>): ArchShape[] => rows.flatMap(([y, name, c]): ArchShape[] => [
  { t: 'rect', x: -0.02, y: y - 0.012, w: 0.46, h: 0.024, color: c ?? color },
  lettering(name, 0.1 + y * 0.055, c ?? color, { x: 0.02, y: y + 0.035, weight: 0.2 }),
]);

/** Yellow and brown bars round the plate: a square frame of half width `h`, `w` wide. */
const hazardFrame = (x: number, y: number, h: number, w: number): ArchShape[] => {
  const sides = [[x - h, y - h, x + h, y - h + w], [x - h, y + h - w, x + h, y + h], [x - h, y - h + w, x - h + w, y + h - w], [x + h - w, y - h + w, x + h, y + h - w]] as const;
  return [
    ...sides.map(([a, b, c, d]): ArchShape => ({ t: 'poly', color: '#dfa62c', pts: slab4(a, b, c, d) })),
    ...sides.flatMap(([a, b, c, d]) => hatch(a, b, c, d, 0.085, 0.24)).map((pts): ArchShape => ({ t: 'poly', color: DEEP, pts })),
  ];
};

/** Over the scale: one fitting for the memo, two for the plate and its mat. Over the way out: one each for the lane and the door. */
const track = { kind: 'track' as const, box: RB.box, from: [4.3, -11.0] as Vec2, to: [6.5, -11.0] as Vec2, aim: [[5.4, 1.7, -16], [4.7, 0, -13.1], [6.1, 0, -13.1]] as Vec3[], drop: 0.42, mat: DARKSTEEL };
const wayOut = { kind: 'track' as const, box: RB.box, from: [5.5, -9.3] as Vec2, to: [7.1, -9.3] as Vec2, aim: [[5.1, 0, -10.4], [7.2, 0, -10.4]] as Vec3[], drop: 0.42, mat: DARKSTEEL };

/** The pale mat under the scale (x0, z0, x1, z1) and the lane from the hall to the freight door (z of its lines). */
const MAT: Rect = [3.76, -15.06, 7.04, -11.48], LANE: Vec2 = [-11.34, -9.46];
const floorPlan = (): ArchShape[] => {
  const [mx0, mz0, mx1, mz1] = MAT, door = B.doors![1].at;
  return [
    // the way: XXL, XL, L, each as big as the sun patch that falls into it, and the scale on its mat
    ...bay(-4.6, -11.9, 3.95, 'XXL', 0.62), ...bay(-0.25, -12.15, 2.75, 'XL', 0.43), ...bay(2.72, -12.75, 1.75, 'L', 0.28),
    arrow(-2.42, -11.9, 0.62, 0.1), arrow(1.24, -12.4, 0.42, 0.07),
    { t: 'rect', color: '#dcc794', mat: 'epoxy', x: mx0, y: -mz1, w: mx1 - mx0, h: mz1 - mz0, r: 0.3 },
    ...frameBand(mx0 + 0.05, -mz1 + 0.05, mx1 - 0.05, -mz0 - 0.05, 0.25, 0.04).map((pts): ArchShape => ({ t: 'poly', color: ORANGE, pts })),
    ...hazardFrame(PLATE_POS[0], -PLATE_POS[2], 1.51, 0.12),
    lettering('M', 0.23, BROWN, { x: mx0 + 0.22, y: -mz1 + 0.115, weight: 0.24 }),
    // the way out: a lane to the freight door, nothing in front of it
    ...onTiles(LANE.map((z) => slab4(3.4, -z - 0.04, 6.62, -z + 0.04)), WORN),
    ...onTiles([slab4(3.4, -LANE[1] + 0.04, 3.52, -LANE[0] - 0.04)], WORN),
    lettering('NOTHING OVER M', 0.15, CREAM, { x: 3.87, y: -door, turn: -90, align: 'c', weight: 0.2 }),
    lettering('BEYOND THIS LINE', 0.128, CREAM, { x: 3.64, y: -door, turn: -90, align: 'c', weight: 0.2 }),
    lettering('OUT', 0.36, CREAM, { x: 4.78, y: -door, turn: -90, align: 'c', weight: 0.22 }), arrow(5.36, door, 0.86, 0.13),
    ...onTiles([...hatch(6.62, -door - 0.9, 7.84, -door - 0.42, 0.075, 0.24), ...hatch(6.62, -door + 0.42, 7.84, -door + 0.9, 0.075, 0.24)], WORN),
    ...onTiles(frameBand(6.62, -door - 0.92, 7.86, -door + 0.92, 0.05, 0.07), WORN),
    lettering('KEEP', 0.19, CREAM, { x: 7.3, y: -door, turn: -90, align: 'c', weight: 0.21 }), lettering('CLEAR', 0.19, CREAM, { x: 7.02, y: -door, turn: -90, align: 'c', weight: 0.21 }),
    // in front of the intake
    ...onTiles([slab4(-1.35, 7.56, 1.35, 7.62)], WORN), ...shrinking('MIND YOUR SIZE', 0, 7.18, 0.27, 0.11),
    // the mail cart has a place, too
    ...onTiles(frameBand(2.5, 7.93, 3.46, 8.87, 0.06, 0.045), WORN),
  ];
};
/** Fifty years of pallet trucks: two rows of tiles from the first bay to the scale have gone dark, more so where they turn. */
const ruts = (tone: 0 | 1): Rect[] => [-12.3, -11.4].flatMap((z, k): Rect[] => Array.from({ length: 11 }, (_, i): Rect => [-6.45 + i * 0.9, z, Math.min(-6.45 + (i + 1) * 0.9, 3.45), z + 0.3])
  .filter((_, i) => (paintNoise(i, k, 9) < 0.45 ? 1 : 0) === tone));

const HALL_ARCH: ArchDef[] = arch(
  RB.skin({ floor: { name: 'quarry', tint: '#e6c9a2' }, walls: { name: 'plaster', tint: MUSTARD }, ceiling: { name: 'plaster', tint: DECK } }),
  // white glazed brick to the shoulder, a brown course on top
  RB.wall('nesw', { kind: 'field', finish: { name: 'glazedBrick', tint: '#e9e2d0' }, y: [0, WHITE_H] }, { kind: 'field', finish: { name: 'glazedBrick', tint: '#5a2c16' }, y: [WHITE_H, DADO_H] }),
  RB.wall('nesw', { kind: 'moulding', profile: 'skirtTall', mat: 'gloss#3a1d10' }),
  // ── the stripes: a hand wide at the closet's door, a metre each in the corner behind the MVP, a hand again at the scale
  RB.paint('s', [0, 0], [...climb(-8, 1.75, { x: 0, half: 0.6, top: 2.3 }, 0.06), ...taper(1.75, BAND_Y, BAND_W, 8, WEST_Y, WEST_W)], { wear: 0.02 }),
  RB.paint('w', [0, 0], taper(4.8, WEST_Y, WEST_W, 16, WIDE_Y, WIDE_W), { wear: 0.02 }),
  // (petrol for the brown one on the north wall: it lies behind the MVP and ties the pilasters together)
  RB.paint('n', [0, 0], taper(-8, WIDE_Y, WIDE_W, 8, BAND_Y, BAND_W, [PETROL, CREAM, ORANGE]), { wear: 0.02 }),
  RB.paint('e', [0, 0], [...climb(-16, -4.8, { x: -10.4, half: 0.9, top: 2.8 }, 0.25), ...parade()], { wear: 0.02 }),
  // sizes along the west wall, growing the way the stripes do
  RB.paint('w', [0, 0], [['XS', 5.35], ['S', 6.35], ['M', 7.25], ['L', 8.15], ['XL', 11.25], ['XXL', 14.2]].map(([t, x]) => {
    const u = ((x as number) - 4.8) / 11.2, w = WEST_W + (WIDE_W - WEST_W) * u, y = WEST_Y + (WIDE_Y - WEST_Y) * u + w;
    return lettering(t as string, w * 0.6, BROWN, { x: x as number, y: y + w * 0.2, align: 'c', weight: 0.24 });
  }), { wear: 0.02 }),
  // what a parcel measures when it stands here
  RB.paint('w', [-11.75, 0], [{ t: 'rect', x: -0.03, y: 0.12, w: 0.03, h: 1.24, color: INK }, ...sizeChart(INK, [[0.3, 'XS 0.3'], [0.6, 'S 0.6'], [0.9, 'M 0.9', '#b8431a'], [1.18, 'L 1.2']])], { wear: 0.02 }),
  // the number of the floor
  RB.paint('s', [-6.35, 0], [lettering('103', 1.45, BROWN, { align: 'c', y: 3.0, weight: 0.25 })], { wear: 0.03 }),
  RB.paint('s', [5.9, 0], [lettering('DISPATCH', 0.42, BROWN, { align: 'c', y: 2.75, weight: 0.24 })], { wear: 0.03 }),
  // ── openings
  RB.wall('se', { kind: 'surround', style: 'steel', mat: DARKSTEEL, to: 'doors', w: 0.08 }),
  RB.wall('n', { kind: 'surround', style: 'steel', mat: DARKSTEEL, to: 'windows', w: 0.06 }, { kind: 'glazing', mat: DARKSTEEL, cols: 4, rows: 2, bar: 0.045 }),
  // ── ceiling: ribbed deck round the rooflights, girders between them
  deckParts(0.28).map(([x0, z0, x1, z1]) => RB.part(x0, z0, x1, z1).top({ kind: 'deck', mat: `paint${DECK}`, along: 'x', pitch: 0.28, depth: 0.05 })),
  RB.part(-8, -11.27, 8, -4.8).top({ kind: 'beams', type: 'steelI', mat: `paint${PETROL}`, along: 'z', at: [-4.19, 1.97, 5.2], w: 0.14, h: 0.3, drop: 0.05 }),
  RB.top({ kind: 'beams', type: 'steelI', mat: `paint${PETROL}`, along: 'x', at: [-11.27], w: 0.16, h: 0.34, drop: 0.05 }),
  // the machine breathes through a cream duct with the stripes round it
  run('duct', [[2.2, 2.32, -8.42], [2.2, 4.78, -8.42]], { r: 0.13, mat: 'paint#e6d6ae' }),
  ([['#4a2413', 2.98], ['#b84a12', 3.13]] as const).map(([c, y]) => run('duct', [[2.2, y, -8.42], [2.2, y + 0.15, -8.42]], { r: 0.1335, mat: `paint${c}` })),
  RB.wall('nesw', { kind: 'moulding', profile: 'angle', mat: DARKSTEEL, size: 1.6, at: 4.7 }),
  // painted angles on the pilasters
  RB.add({ kind: 'corners', mat: DARKSTEEL, h: 1.5, at: [[-2.25, -15.7], [-1.75, -15.7], [2.75, -15.7], [3.25, -15.7]] }),
  RB.add({ kind: 'floorItem', type: 'drain', at: [[-1.2, -14.3, 0.3, 0.3], [5.7, -8.3, 0.3, 0.3]] }),
  // ── floor
  RB.add({ kind: 'floor', finish: { name: 'quarry', tint: '#bda488' }, rects: ruts(0) }, { kind: 'floor', finish: { name: 'quarry', tint: '#cfb698' }, rects: ruts(1) }),
  RB.paint('floor', [0, 0], floorPlan(), { wear: 0.04 }),
  // ── lamps
  RB.wall('w', { kind: 'wallLight', type: 'batten', at: [-6.4, -9.2, -12, -14.8], h: 4.05, w: 1.5, mat: 'paint#e6d8b6', glow: { color: '#fff0d6', flux: 32 } }),
  RB.wall('n', { kind: 'wallLight', type: 'batten', at: [-4.6, 0.6, 5.4], h: 4.47, w: 1.5, mat: 'paint#e6d8b6', glow: { color: '#fff0d6', flux: 34 } }),
  // caged lamps over the shelves and the cages, and one over the closet's door
  RB.wall('s', { kind: 'wallLight', type: 'bulkhead', at: [0], h: 3.7, mat: DARKSTEEL, glow: { color: '#ffd9a0', flux: 7 } }),
  RB.wall('n', { kind: 'wallLight', type: 'bulkhead', at: [-4.75, 0.92], h: 2.46, mat: DARKSTEEL, glow: { color: '#ffd9a0', flux: 18 } }),
  // a line of light between the desk and the way out
  RB.pendants('linear', [[5.3, -8.35]], { along: 'x', size: 2.8, drop: 0.5, mat: DARKSTEEL, glow: { color: '#ffe9c8', flux: 15 } }),
  RB.pendants('dome', [[6.45, -6.1]], { size: 0.62, drop: 2.55, mat: 'gloss#b84a12', glow: { color: '#ffd6a2', flux: 24 } }),
  track, wayOut,
);

/** White as the bricks of the hall, petrol above them, light without a colour of its own: through the window of the freight door shines the way out. */
const ALCOVE_ARCH: ArchDef[] = arch(
  RE.skin({ floor: { name: 'quarry', tint: '#8f7a70' }, walls: { name: 'plaster', tint: PETROL }, ceiling: { name: 'plaster', tint: DEEP } }),
  RE.wall('nes', { kind: 'field', finish: { name: 'glazedBrick', tint: '#e9e2d0' }, y: [0, 2.7] }, { kind: 'field', finish: { name: 'glazedBrick', tint: '#2a5f62' }, y: [2.7, 3.6] }),
  RE.wall('ns', { kind: 'cove', mat: `paint${PETROL}`, up: false, drop: 0.12, out: 0.14, glow: { color: '#fff2e0', flux: 26 } }),
);

/** Sines differ in the last digit between the browser that bakes and the one that tests; the light is filed under a digest of the numbers. */
const tidy = <T>(v: T): T => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5
  : Array.isArray(v) ? v.map(tidy)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) : v) as T;

const VISUAL: VisualDef = {
  zones: [A, B, E].map((r) => ({ min: [r.x0, 0, r.z0] as Vec3, max: [r.x1, r.height, r.z1] as Vec3 })),
  // high from the south-west: through the long rooflight onto the machine's mouth, through the four onto the way to the scale
  sun: { azimuth: -35, elevation: 50, intensity: 2.7, color: '#ffe8c6' },
  sky: 3.2,
  exposure: 2.6,
  // little haze: it stands between the closet's door and the MVP
  volumetric: 0.15,
  grade: { contrast: 0.75, saturation: 0.98, vignette: 0.4, adapt: 0.5, dust: 1 },
  arch: tidy(arch(CLOSET_ARCH, HALL_ARCH, ALCOVE_ARCH)),
  lights: [
    // the closet's lamp: the bulb inside its shade, a cone down onto the cabinet's feet
    { kind: 'point', pos: [LAMP[0], 2.575, LAMP[1]], color: '#ffe3c4', intensity: 30, radius: 0.04 },
    { kind: 'spot', pos: [LAMP[0], 2.49, LAMP[1]], dir: [-0.05, -1, -0.02], color: '#ffe0bc', intensity: 16, angle: 60, penumbra: 0.7, profile: 'flood', beam: 1.2, radius: 0.04 },
    // what escapes through the vents of its shade, for the joists
    { kind: 'point', pos: [LAMP[0], 3.05, LAMP[1]], color: '#ffc58c', intensity: 3.6, radius: 0.05 },
    // two caged lamps beside the doorway: they outline the cabinet
    ...[-1.72, 1.72].map((x) => ({ kind: 'spot' as const, pos: [x, 2.42, A.z0 + 0.2] as Vec3, dir: [0, -1, 0.12] as Vec3, color: '#ffc98c', intensity: 7, angle: 70, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    // daylight that leaks out from behind the cabinet and grazes the drawers on both sides of the door
    ...[-1, 1].map((s) => ({ kind: 'rect' as const, pos: [s * 0.86, 1.2, A.z0 + 0.3] as Vec3, dir: [s, 0, 0] as Vec3, size: [2.2, 0.05] as Vec2, right: [0, 1, 0] as Vec3, color: '#cfe0ff', intensity: 150 })),
    // a third one over the coats
    { kind: 'spot', pos: [A.x0 + 0.2, 2.38, -0.25], dir: [0.1, -1, 0.12], color: '#ffc98c', intensity: 9, angle: 68, penumbra: 0.8, profile: 'flood', beam: 0 },
    { kind: 'spot', pos: [0.7, 3.5, -1.9], dir: [1.46, -1.75, -0.62], color: '#ffe0b8', intensity: 14, angle: 24, penumbra: 0.7, profile: 'spot', beam: 0 },
    // the machine's name
    ...[-1.7, -0.2, 1.2].map((x) => ({ kind: 'spot' as const, pos: [x, 4.42, -6.9] as Vec3, dir: [0, -1.55, -1.4] as Vec3, color: '#ffe2b4', intensity: 12, angle: 34, penumbra: 0.7, profile: 'flood' as const, beam: 0 })),
    // what a hundred bulbs do to the floor in front of the machine
    ...[-1.7, 0, 1.6].map((x) => ({ kind: 'spot' as const, pos: [x, 2.75, -7.9] as Vec3, dir: [0, -1, 0.95] as Vec3, color: '#ffcf8c', intensity: 15, angle: 66, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    { kind: 'spot', pos: [0, 4.0, -6.1], dir: [0, -1, 0.28], color: '#ffcf8c', intensity: 42, angle: 34, penumbra: 0.8, profile: 'flood', beam: 0 },
    // the shelves under the windows, the plant and the parcel cages
    ...([[-6.45, 52], [-3.35, 52], [-0.9, 32], [0.95, 34]] as const).map(([x, intensity]) => ({ kind: 'spot' as const, pos: [x, 4.4, -14.9] as Vec3, dir: [0, -3.1, -0.55] as Vec3, color: '#ffe6c4', intensity, angle: 30, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    // down the west wall, for the glaze of the brick
    ...[-8.1, -11.7].map((z) => ({ kind: 'spot' as const, pos: [-7.05, 4.3, z] as Vec3, dir: [-0.24, -1, 0] as Vec3, color: '#fff0d6', intensity: 16, angle: 30, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    // the carousel, from the girder
    ...[-5.6, -2.4, 0.8, 4.0].map((x) => ({ kind: 'spot' as const, pos: [x, 3.9, -10.25] as Vec3, dir: [0, 0.42, -1] as Vec3, color: '#ffe6c4', intensity: 7, angle: 50, penumbra: 0.8, profile: 'flood' as const, beam: 0 })),
    // the size checker on the conveyor
    { kind: 'spot', pos: [6.2, 3.3, -14.0], dir: [1.2, -2.25, -0.9], color: '#ffe6c4', intensity: 16, angle: 20, penumbra: 0.8, profile: 'flood', beam: 0 },
    // the reading lamp on the desk
    { kind: 'spot', pos: [5.72, 1.12, -5.94], dir: [0.1, -1, -0.1], color: '#ffd49a', intensity: 5, angle: 58, penumbra: 0.8, profile: 'flood', beam: 0 },
    ...spotLights(track, { intensity: 92, angle: 25, color: '#ffe0b4' }).map((l, i) => (i ? l : { ...l, intensity: 10 })),
    ...spotLights(wayOut, { intensity: 80, angle: 29, penumbra: 0.7, color: '#ffdcaa' }),
  ],
};

export const level: LevelDef = {
  id: 'sc-103',
  order: 3,
  ticket: 'SC-103',
  title: { en: 'Downsizing', ko: '다운사이징' },
  objective: {
    en: 'Unblock the door, then ship the MVP at exactly the right weight: 110–180 kg.',
    ko: '문을 막은 캐비닛을 치우고, MVP를 딱 맞는 무게(110–180kg)로 출고하세요.',
  },
  spawn: { pos: [0, 0, 0.9], yaw: 0, pitch: 8 },
  killY: -10,
  lighting: 'office',
  parSeconds: 60,
  solids,
  props: [archive, mvp],
  elements: [
    // 110–180 kg as READ: the readout and the HUD round to whole kg, so the bounds sit on the rounding
    // edges (109.5 shows "110", 180.49 shows "180") — the light is green exactly when the number is.
    plate('scale', 'freight', PLATE_POS[0], PLATE_POS[2], 109.5, { maxMass: 180.49, size: [2.4, 2.4] }),
    doorFor(B, B.doors![1], { id: 'freightDoor', requires: ['freight'], latch: true }),
    exitAt(9.4, -10.4, 'w'),

    // ── Closet signage.
    { ...wallSign(A, 'w', -3.8, 2.75, [1.2, 0.36], { en: '→ SHIPPING & RECEIVING', ko: '→ 물류 · 발송실' }, 'arrow'), finish: 'enamel', tint: '#b84a12' },
    { type: 'sign', pos: [A.x1 - 0.035, 2.75, -3.8], rotY: -90, size: [1.2, 0.36], text: { en: '← SHIPPING & RECEIVING', ko: '← 물류 · 발송실' }, style: 'arrow', finish: 'enamel', tint: '#b84a12' },
    { type: 'sign', pos: [A.x1 - 0.035, 1.68, -2.55], rotY: -90, size: [1.4, 0.98], finish: 'letter', mount: 'tape', style: 'memo', text: {
      en: 'FROM: Facilities\nThe Legacy Archive (4.2 t)\nis blocking the door. Again.\nToo heavy to push.\nNot too heavy to pick up.',
      ko: '발신: 시설관리팀\n레거시 아카이브(4.2톤)가\n또 문을 막았습니다.\n밀기엔 너무 무겁습니다.\n들기엔 전혀 안 무겁습니다.',
    } },
    { type: 'sign', pos: [0, 1.85, A.z1 - 0.035], rotY: 180, size: [1.5, 1.0], style: 'poster', finish: 'walnut', text: {
      en: 'Up close, everything is small.\nThat is not a metaphor.',
      ko: '가까이 두면 뭐든 작아집니다.\n비유가 아닙니다.',
    } },
    { type: 'hint', pos: [0, 1, -1.6], size: [4.4, 2, 2.2],
      text: { en: 'Grab the cabinet, look down at your feet (or a nearby wall), then let go.', ko: '캐비닛을 집고 발밑(또는 가까운 벽)을 본 다음 놓아 보세요.' } },

    // ── Shipping hall signage.
    { type: 'sign', pos: [-1.745, 1.56, -8.13], rotY: 0, size: [0.98, 0.72], style: 'memo', finish: 'letter', mount: 'magnet',
      text: { en: 'RE: The MVP\nIt experienced some scope creep.\nShip it at a Minimum Viable weight.', ko: 'RE: MVP 건\n범위가 조금 늘어났습니다.\n최소 기능 무게로 출고 바랍니다.' } },
    { type: 'sign', pos: [0, 0.66, -8.1], rotY: 0, size: [1.0, 0.3], style: 'label', finish: 'enamel', mount: 'none', tint: '#efe0bd',
      text: { en: 'OUT OF ORDER\nPlease downsize by hand', ko: '고장\n직접 줄여 주세요' } },
    { ...onBoard('n', PLATE_POS[0], 1.79), size: [1.7, 1.13], style: 'memo', text: {
      en: 'FREIGHT LIFT\nLoad: 110–180 kg\nUnder 110: not worth the trip\nOver 180: not minimal',
      ko: '화물 승강기\n적재 허용: 110–180kg\n110 미만: 운행 가치 없음\n180 초과: 최소가 아님',
    }, finish: 'letter', mount: 'pin' },
    { ...onBoard('w', -9.6, 1.8), size: [1.5, 1.12], style: 'memo', text: {
      en: 'RIGHTSIZING GUIDE\nToo heavy? Hold it closer.\nToo light? Step back.\nThe kg readout never lies.\n(It rounds.)',
      ko: '적정 규모화 지침\n너무 무거우면? 더 가까이.\n너무 가벼우면? 한 걸음 뒤로.\nkg 표시는 거짓말 안 합니다.\n(반올림은 합니다.)',
    }, finish: 'letter', mount: 'pin' },
    { ...wallSign(B, 'w', -14.2, 1.98, [1.2, 0.84], {
      // Posters print line 1 as the big title and the rest small: keep the whole claim in line 1.
      en: 'Rightsizing is not downsizing.\n(It is.)',
      ko: '적정화는 감축이 아닙니다.\n(감축 맞습니다.)',
    }, 'poster'), finish: 'walnut' },
    { ...wallSign(B, 's', 6.5, 1.655, [1.1, 0.36], { en: 'SC-103\nDownsizing', ko: 'SC-103\n다운사이징' }, 'ticket') },
    { ...wallSign(B, 'e', -12.95, 2.7, [1.3, 0.38], { en: '→ FREIGHT ELEVATOR', ko: '→ 화물 엘리베이터' }, 'arrow'), finish: 'enamel', tint: '#4a2413' },
    { ...onBoard('s', 2.75, 1.62), size: [1.3, 0.87], style: 'memo', text: {
      en: 'Q3 SHIPPING KPIs\nParcels shipped: 3\nParcels enlarged: 41\nMugs, CEO\'s: 1 (sorry)',
      ko: '3분기 발송 KPI\n발송한 소포: 3\n확대된 소포: 41\nCEO 머그컵: 1 (죄송)',
    }, finish: 'form' },
    { type: 'hint', pos: [4.6, 1, -11.2], size: [6.4, 2, 3.6],
      text: { en: 'Hold the item and watch its kg: closer makes it lighter, farther makes it heavier.', ko: '물건을 든 채 kg을 보세요. 가까울수록 가벼워지고, 멀수록 무거워져요.' } },

    // ── Lights (≤ 6): what the lamps give to props in play.
    { type: 'light', pos: [0.98, 2.35, -1.0], color: '#ffbf73', intensity: 2.5, distance: 7 },
    { type: 'light', pos: [6.45, 2.1, -6.1], color: '#ffc98a', intensity: 3, distance: 5 },

    ...DECOR,
  ],
  visual: VISUAL,
};

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-closet-arrival' },
  { op: 'expect', signal: 'freight', value: false },
  // ── Beat 1: the 4.2 t archive plugs the doorway. Grab it, look at your feet, let go.
  { op: 'walkTo', to: [0, -1.2], tol: 0.1 },
  { op: 'lookAt', target: [0, 1.6, -3.4] },
  { op: 'grab', expect: 'archive' },
  { op: 'expect', heldScaleMin: 2.5 },
  { op: 'shot', name: '02-archive-held' },
  { op: 'look', yaw: -60, pitch: -62 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 1.7 },
  { op: 'shot', name: '03-archive-at-feet' },
  { op: 'drop' },
  { op: 'wait', steps: 40 },
  { op: 'look', yaw: 0, pitch: 0 },
  { op: 'shot', name: '04-doorway-clear' },
  { op: 'walkTo', to: [0, -3.6] },
  { op: 'walkTo', to: [0, -5.4] },
  { op: 'walkTo', to: [-3.0, -7.0] },
  { op: 'look', yaw: 30, pitch: -5 },
  { op: 'shot', name: '05-shipping-hall' },
  // ── Beat 2: the 5.4 t MVP. Too heavy: grab it and shrink it against the west wall…
  { op: 'walkTo', to: [-4.6, -9.2], tol: 0.1 },
  { op: 'lookAt', target: [-4.6, 1.5, -11.9] },
  { op: 'grab', expect: 'mvp' },
  { op: 'expect', heldScaleMin: 8 },
  { op: 'shot', name: '06-mvp-held-near' },
  { op: 'walkTo', to: [-7.2, -9.2], tol: 0.1 },
  { op: 'look', yaw: 90, pitch: -25 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 2.5 },
  { op: 'shot', name: '07-mvp-shrunk-at-wall' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  // …pick it up again and put it on the scale from close up: too light (~40 kg) — the scale refuses.
  { op: 'walkTo', to: [-6.2, -9.2], tol: 0.08 },
  { op: 'lookAt', target: [-7.62, 0.31, -9.2] },
  { op: 'grab', expect: 'mvp' },
  // (Stand just south of the scale's readout console — it's solid now.)
  { op: 'walkTo', to: [5.4, -11.3], tol: 0.08 },
  { op: 'lookAt', target: [5.4, 0.06, -13.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 2.6 },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'freight', value: false },
  { op: 'walkTo', to: [3.9, -11.2], tol: 0.1 },
  { op: 'lookAt', target: [5.4, 0.3, -12.5] },
  { op: 'shot', name: '08-too-light' },
  // Just right: pick it up again, step back while watching the HUD kg until it reads 110–180, drop.
  { op: 'walkTo', to: [5.4, -11.3], tol: 0.08 },
  { op: 'lookAt', target: [5.384, 0.393, -12.912] },
  { op: 'grab', expect: 'mvp' },
  { op: 'walkTo', to: [5.4, -10.8], tol: 0.08 },
  { op: 'lookAt', target: [5.4, 0.1, -14.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.85, heldScaleMax: 3.15 },
  { op: 'shot', name: '09-mvp-lined-up-far' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'freight', value: true },
  { op: 'look', yaw: 15, pitch: -14 },
  { op: 'shot', name: '10-shipped' },
  { op: 'walkTo', to: [7.0, -10.4] },
  { op: 'look', yaw: -90, pitch: 0 },
  { op: 'shot', name: '11-next-sprint' },
  { op: 'walkTo', to: [9.4, -10.4] },
];
