/**
 * SC-108 — "Perspective Alignment" (Brand & Design floor, golden hour).
 *
 * Idea: anamorphic illusions. Scattered fragments only line up from one viewpoint (the eye marker);
 * stand there, look, and they snap into a real prop.
 *
 *   Brand Studio  Fragments float across the studio. Stand on the eye by the window, look at the
 *                 mess → it becomes a real MVP box (95 kg). "Brand Approval" wants 450 kg: enlarge
 *                 the MVP onto the plate (forced perspective, ticket 101) → door.
 *   Boardroom     (twist) A 5.4 m "scope gap" splits the boardroom from the executive lounge and the
 *                 elevator. Wooden shards hang over the gap; their eye marker is on the brand
 *                 photographer's platform, 1.8 m up — too high to jump. Enlarge the "Brand Assets"
 *                 box into a step (≈0.7–1.1 m), climb, stand on the eye, look → the shards assemble
 *                 into a giant ruler that bridges the gap. Walk across, NEXT SPRINT.
 *
 * Look (docs/ART_BIBLE.md): circles that only close from the right spot, and each room has its own. One low orange sun from
 * the west against white walls and a clear sky.
 *   studio      white plaster, birch, pale concrete. A pink disc in a cobalt ring runs over wall, ceiling, floor and closes
 *               where the player arrives (EYE_IN), with its dimension line under it; a cobalt disc in a mint ring closes on the
 *               eye marker (V1), with the MVP in its centre. Where the two overlap on the floor they overprint. A drafting
 *               compass, taller than the door, leans where it stopped drawing.
 *   boardroom   burgundy, blush and walnut. The gap is a cut through the whole building: a plum portal with four frames of light
 *               that shrink towards the lounge, and under it a black shaft where the lines go on, quarter by quarter. The
 *               chandelier is six discs that close to a target from the platform. Contact sheets of one crate in three sizes
 *               hang beside it.
 *   lounge      the rings close a third time around the lift, from the step in front of the bridge (EYE_OUT).
 *
 *   colliders   furniture boxes, unchanged and hidden (`hide`); a decor model fitted to their bounds draws them (`fit`)
 *   the rest    decor without colliders, `visual.arch`, `visual.lights`: clear of the walk lines, the MVP's flight to Brand
 *               Approval, both illusion sightlines (eye → shards) and the bridge's landing slots
 */
import type { ArchDef, ArchShape, BakedLightDef, DecorDef, DecorKind, LevelDef, PropDef, SolidDef, SolveStep, Txt, Vec2, Vec3, VisualDef } from '../types';
import { arch, archRoom, ArchRoom, lettering, pane, spotLights, wallTrack } from './arch';
import {
  againstWall, box, boxFromTo, decor, doorFor, exitAt, onFloor, plate, prop, room, wall, wallDecor, wallSign, type DecorOpts, type RoomSpec,
} from './builders';

const NC = { collide: false } as const;

// ───────────────────────────── colliders of the furniture (drawn by decor) ─────────────────────────────

/** Hide boxes: they keep colliding exactly as before (gameplay unchanged); a decor model draws them. */
const hide = (parts: SolidDef[]): SolidDef[] => parts.map((s) => ({ ...s, visible: false }));

/** World AABB of unrotated boxes. */
function bounds(parts: SolidDef[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of parts) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], s.pos[i] - s.size[i] / 2);
      max[i] = Math.max(max[i], s.pos[i] + s.size[i] / 2);
    }
  }
  return { min, max };
}

type FitOpts = Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> & { grow?: Vec3 };

/** A decor model on the bounds of a cluster of boxes, standing on its floor. `grow` enlarges the box (height grows upwards). */
function fit(parts: SolidDef[], kind: DecorKind, opts: FitOpts = {}): DecorDef {
  const { grow = [0, 0, 0], ...rest } = opts;
  const { min, max } = bounds(parts);
  let sx = max[0] - min[0] + grow[0], sz = max[2] - min[2] + grow[2];
  const sy = max[1] - min[1] + grow[1];
  if (Math.abs(Math.round((rest.rotY ?? 0) / 90)) % 2 === 1) [sx, sz] = [sz, sx];
  return decor(kind, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], { ...rest, size: [sx, sy, sz], onFloor: true });
}

/** Desk: worktop and pedestal. The sitter is on the south side, facing north. */
const desk = (x: number, z: number, w: number, d: number): SolidDef[] => [
  box([x, 0.73, z], [w, 0.05, d], 'wood'),
  box([x, 0.355, z], [w - 0.1, 0.71, d - 0.1], 'trim'),
];
const pot = (x: number, z: number, w = 0.6): SolidDef[] => [box([x, 0.22, z], [w * 0.75, 0.44, w * 0.75], 'trim')];

function sofa(x: number, z: number, w: number, facing: 'n' | 's'): SolidDef[] {
  const s = facing === 'n' ? 1 : -1; // backrest on the side away from the facing direction
  return [
    box([x, 0.22, z], [w, 0.44, 0.9], 'carpetDark'),
    box([x, 0.62, z + s * 0.36], [w, 0.5, 0.18], 'carpetDark'),
    box([x - w / 2 + 0.09, 0.52, z], [0.18, 0.3, 0.9], 'carpetDark'),
    box([x + w / 2 - 0.09, 0.52, z], [0.18, 0.3, 0.9], 'carpetDark'),
  ];
}

// ───────────────────────────── layout ─────────────────────────────

// Every surface gets a finish below, so the rooms are plain 'wall': a material that never shows would still be loaded.

/** Brand Studio (spawn). */
const A: RoomSpec = {
  x0: -7, z0: -14, x1: 7, z1: 0, height: 4.0, floor: 'wall', ceiling: 'wall', trim: false, lights: false,
  doors: [{ side: 'n', at: -4.5, width: 1.6, height: 2.6 }],
  windows: [
    { side: 'w', at: -3.2, width: 3.2, height: 2.0, sill: 0.8 },
    { side: 'w', at: -9.6, width: 3.2, height: 2.0, sill: 0.8 },
  ],
};

/** Boardroom + executive lounge (double height), split by the scope gap. */
const HB = 6;
const B: RoomSpec = {
  x0: -8, z0: -31, x1: 8, z1: -14.2, height: HB, floor: false, ceiling: 'wall', omit: ['s'], trim: false, lights: false,
  windows: [
    { side: 'w', at: -17.0, width: 3.6, height: 3.6, sill: 0.8 },
    { side: 'w', at: -28.6, width: 3.0, height: 3.6, sill: 0.8 },
    { side: 'n', at: -4.6, width: 3.2, height: 3.4, sill: 0.8 },
    { side: 'n', at: 4.6, width: 3.2, height: 3.4, sill: 0.8 },
  ],
};
/**
 * The scope gap (pit across the whole room). 5.4 m: a running jump from the floor lands ≈1 m short.
 * Measured (regression probe): a running jump off a ≈1.2 m box cantilevered out over the edge, or off
 * a die + box stack at the edge, DOES make it (the far slot's lowered corner catches the player).
 * Hence the near glass line below (to the ceiling, one 2.6 m-high doorway with a scope barrier): no
 * prop can stand or overhang at the edge, and a launch from a stack behind the glass is capped by the
 * doorway's head.
 */
const GAP = { x0: -8, z0: -25.0, x1: 8, z1: -19.6 };
/**
 * Executive lounge glass line, right at the far edge of the gap, with a small glass vestibule where
 * the bridge lands (doorway at LOUNGE_Z). Props can't be stranded on the far side before the bridge
 * exists: the glass runs to the ceiling and the vestibule's front opening carries a scope barrier
 * (its bottom sits just above the bridge's top, so the bridge lands underneath it).
 */
const GLASS_Z = GAP.z0 - 0.03;
const LOUNGE_Z = -26.1;
/** Height of the name of the lounge: clear of the head of the near doorway from anywhere in the boardroom. */
const SIGN_Y = 4.35;
const VEST_HW = 1.1;
const VEST_H = 2.6;
const VEST_FIELD_Y0 = 0.02;
/**
 * Near glass line (boardroom side of the gap), mirroring the far one: floor to ceiling, with one
 * doorway where the bridge lands; the doorway carries a scope barrier from just above the bridge's
 * top, so props can't be stacked in it or cantilevered out over the edge, nor carried across.
 */
const NEAR_Z = GAP.z1 + 0.1;
const NEAR_HW = 0.8;
/** Brand photographer's platform (SE corner): 1.8 m — too high to jump, fine from a ~1 m box. */
const PLAT = { x0: 6.6, z0: -16.0, x1: 8.0, z1: -14.2, top: 1.8 };

// ── illusions
const V1: Vec3 = [-5.3, 1.6, -7.2];
const mvp: PropDef = prop('mvp', 'mvp', 2.4, -7.6, { scale: 2.6, rotY: -20, label: 'MVP' });
const V2: Vec3 = [(PLAT.x0 + PLAT.x1) / 2, PLAT.top + 1.6, (PLAT.z0 + PLAT.z1) / 2];
const BRIDGE_SCALE = 5.4; // 6.48 m long, 1.08 m wide, 0.324 m thick
const BRIDGE_T = 0.06 * BRIDGE_SCALE;
/** Ruler-shaped slots in both edges of the gap: the bridge rests in them flush with the floor. */
const SLOT = { hw: 0.62, len: 0.62, depth: BRIDGE_T + 0.004 };
const bridge: PropDef = {
  id: 'bridge', kind: 'plank', pos: [0, -SLOT.depth + BRIDGE_T / 2 + 0.003, (GAP.z0 + GAP.z1) / 2], rotY: 90, scale: BRIDGE_SCALE, grabbable: false,
};

const SHAFT = { name: 'boardConcrete', tint: '#4a4148' } as const;
/**
 * Boardroom floor with the scope gap (hand-built instead of builders.pit so both edges get a slot
 * for the bridge): 0.3 m slabs, slot floors 0.28 m down, shaft walls, a void bottom, hazard edges.
 */
function gapFloor(): SolidDef[] {
  const out: SolidDef[] = [];
  const T = 0.3, D = 9, W = 0.2;
  const X0 = -8.2, X1 = 8.2, ZS = -14.2, ZN = -31.2;
  const { hw, len, depth } = SLOT;
  const slab = (x0: number, z0: number, x1: number, z1: number) => out.push(boxFromTo([x0, -T, z0], [x1, 0, z1], 'wall', { finish: SHAFT }));
  // south (near) side
  slab(X0, GAP.z1, -hw, ZS); slab(hw, GAP.z1, X1, ZS); slab(-hw, GAP.z1 + len, hw, ZS);
  out.push(boxFromTo([-hw, -0.65, GAP.z1], [hw, -depth, GAP.z1 + len], 'wood', { finish: 'plywood' }));
  // north (lounge) side
  slab(X0, ZN, -hw, GAP.z0); slab(hw, ZN, X1, GAP.z0); slab(-hw, ZN, hw, GAP.z0 - len);
  out.push(boxFromTo([-hw, -0.65, GAP.z0 - len], [hw, -depth, GAP.z0], 'wood', { finish: 'plywood' }));
  // shaft walls (lower under the slots) and the void
  for (const [za, zb] of [[GAP.z1, GAP.z1 + W], [GAP.z0 - W, GAP.z0]]) {
    out.push(boxFromTo([GAP.x0 - W, -D, za], [-hw, -T, zb], 'concrete', { finish: SHAFT }));
    out.push(boxFromTo([hw, -D, za], [GAP.x1 + W, -T, zb], 'concrete', { finish: SHAFT }));
    out.push(boxFromTo([-hw, -D, za], [hw, -0.65, zb], 'concrete', { finish: SHAFT }));
  }
  out.push(boxFromTo([GAP.x0 - W, -D, GAP.z0], [GAP.x0, -T, GAP.z1], 'concrete', { finish: SHAFT }));
  out.push(boxFromTo([GAP.x1, -D, GAP.z0], [GAP.x1 + W, -T, GAP.z1], 'concrete', { finish: SHAFT }));
  // edge of the floor slab under the side walls (closes the slits between wall and shaft)
  out.push(boxFromTo([GAP.x0 - W, -T, GAP.z0], [GAP.x0, 0, GAP.z1], 'concrete', { ...NC, finish: SHAFT }));
  out.push(boxFromTo([GAP.x1, -T, GAP.z0], [GAP.x1 + W, 0, GAP.z1], 'concrete', { ...NC, finish: SHAFT }));
  out.push(boxFromTo([GAP.x0, -D - 0.2, GAP.z0], [GAP.x1, -D, GAP.z1], 'void', NC));
  // hazard edges (not across the slots)
  const tw = 0.14, ty = 0.008;
  for (const [a, b] of [[GAP.x0, -hw - 0.04], [hw + 0.04, GAP.x1]]) {
    out.push(boxFromTo([a, 0, GAP.z1], [b, ty, GAP.z1 + tw], 'hazard', NC));
    out.push(boxFromTo([a, 0, GAP.z0 - tw], [b, ty, GAP.z0], 'hazard', NC));
  }
  return out;
}

const assets = prop('assets', 'crate', 2.4, -16.6, { rotY: -10, label: { en: 'BRAND ASSETS', ko: '브랜드 자산' } });
const die = prop('die', 'die', -1.2, -15.4, { rotY: 20 });

/** Mullions of both glass lines: the lounge sign stays whole from the platform, from the studio door and from the middle of the room. */
const BARS_NEAR = [-5.65, -3.25, -NEAR_HW, NEAR_HW, 3.25, 5.65], BARS_FAR = [-4.55, -VEST_HW, VEST_HW, 4.55];
/** Height of the transom that carries on the heads of the doorways. */
const TRANSOM = VEST_H + 0.03;
// near glass line (see NEAR_Z): full-height glass, one doorway, mullions, a handrail (decor)
const nearGlass = (): SolidDef[] => [
  ...hide(wall([-8, NEAR_Z], [8, NEAR_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 2 * NEAR_HW, height: VEST_H }] })),
  ...BARS_NEAR.map((x) => box([x, HB / 2, NEAR_Z], [0.06, HB, 0.07], 'metal', NC)),
  box([0, TRANSOM, NEAR_Z], [16, 0.06, 0.066], 'metal', NC),
  boxFromTo([-8, 1.0, NEAR_Z + 0.02], [-NEAR_HW - 0.03, 1.06, NEAR_Z + 0.1], 'wood', NC),
  boxFromTo([NEAR_HW + 0.03, 1.0, NEAR_Z + 0.02], [8, 1.06, NEAR_Z + 0.1], 'wood', NC),
];

// ───────────────────────────── palette ─────────────────────────────

const PINK = '#ea64ad', COBALT = '#3054c6', ORANGE = '#f3943b', MINT = '#8fd6b8', VIOLET = '#5c2d96', WHITE = '#f3ede2', INK = '#22283f';
const BURGUNDY = '#6d2342', PLUM = '#43203a', BLUSH = '#ecc6b8', CREAM = '#f1e0cd', NIGHT = '#4d2a48';
const STEEL_COBALT = 'paint#2344b8' as const, BIRCH = 'birch' as const, WALNUT = 'walnut' as const, BRASS = 'brass' as const, BRONZE = 'paint#2a2024' as const;

// ───────────────────────────── circles that close from one spot ─────────────────────────────

/** Where the player arrives, the eye marker, and where the bridge lets go of you. */
const EYE_IN: Vec3 = [0, 1.62, -1], LOOK_IN: Vec3 = [-0.35, 1.62, -8];
const EYE: Vec3 = [V1[0], 1.62, V1[2]], LOOK: Vec3 = [mvp.pos[0], mvp.pos[1], mvp.pos[2]];
const EYE_OUT: Vec3 = [0, 1.62, -25.7], LOOK_OUT: Vec3 = [0, 1.62, B.z0];
interface Disc { x: number; y: number; r: number }
/** Sines differ in the last digit from browser to browser, and the bake is tied to these numbers: a tenth of a millimetre is enough. */
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
/** Radius of the line of light around the third drawing (a landmark of its own). */
const HALO = 3.02;
/** Where it meets the floor. */
const HALO_FOOT = 2.47;
const DISC_IN: Disc = { x: -0.95, y: 0.4, r: 2.55 }, DISC_EYE: Disc = { x: 0, y: 0.35, r: 1.7 };
const circle = (d: Disc, color: string, r = d.r, hole?: number, mat?: ArchShape['mat']): ArchShape => ({ t: 'circle', x: d.x, y: d.y, r, hole, color, mat });
/** On the floor the drawings are matt: the low sun would turn a glossy coat into one white glare. */
const matt = (list: ArchShape[]): ArchShape[] => list.map((s) => ({ ...s, mat: 'plaster' as const }));

/** The part of a disc (drawn in the air at `look`, seen from `eye`) that falls on the floor: x and -z, a convex polygon. */
function onTheFloor(eye: Vec3, look: Vec3, d: Disc): Vec2[] {
  const v: Vec3 = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]];
  const flat = Math.hypot(v[0], v[2]), l = Math.hypot(flat, v[1]);
  const right: Vec3 = [-v[2] / flat, 0, v[0] / flat];
  const up: Vec3 = [(-v[0] * v[1]) / (flat * l), flat / l, (-v[2] * v[1]) / (flat * l)];
  const horizon = (-0.06 * l - v[1]) / up[1]; // a little under it: farther away than any wall
  const out: Vec2[] = [];
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * 2 * Math.PI, x = d.x + d.r * Math.cos(a), y = Math.min(horizon, d.y + d.r * Math.sin(a));
    const ray = [0, 1, 2].map((k) => v[k] + right[k] * x + up[k] * y);
    const t = -eye[1] / ray[1];
    out.push([r4(eye[0] + ray[0] * t), r4(-(eye[2] + ray[2] * t))]);
  }
  return out;
}
/** Convex ∩ convex. */
function common(p: Vec2[], q: Vec2[]): Vec2[] {
  const area = (o: Vec2[]): number => o.reduce((s, a, i) => { const b = o[(i + 1) % o.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
  const by = area(q) > 0 ? q : [...q].reverse();
  let out = p;
  for (let i = 0; i < by.length && out.length > 2; i++) {
    const a = by[i], b = by[(i + 1) % by.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
    const side = (s: Vec2): number => (b[0] - a[0]) * (s[1] - a[1]) - (b[1] - a[1]) * (s[0] - a[0]);
    out = out.flatMap((s, k): Vec2[] => {
      const n = out[(k + 1) % out.length], ds = side(s), dn = side(n);
      const cut: Vec2[] = ds * dn < 0 ? [[s[0] + ((n[0] - s[0]) * ds) / (ds - dn), s[1] + ((n[1] - s[1]) * ds) / (ds - dn)]] : [];
      return ds >= 0 ? [s, ...cut] : cut;
    });
  }
  return out.map((s): Vec2 => [r4(s[0]), r4(s[1])]);
}
/** Centre of the first disc on the north wall: the compass stands astride it. */
const CENTRE_X = r4((LOOK_IN[0] + DISC_IN.x) * (13 / 7)), CENTRE_Y = r4(1.62 + DISC_IN.y * (13 / 7));
/** Where the two drawings overlap on the floor: ring on disc, gap on disc, disc on disc. */
const OVERPRINT = ([[2.9, '#1d2f86'], [2.7, COBALT], [DISC_IN.r, VIOLET]] as const).map(([r, color]): [Vec2[], string] =>
  [common(onTheFloor(EYE_IN, LOOK_IN, { ...DISC_IN, r }), onTheFloor(EYE, LOOK, DISC_EYE)), color]);

// ───────────────────────────── furniture boxes (colliders; drawn by decor) ─────────────────────────────

const DRAFT_S = desk(4.6, -3.0, 1.6, 0.9), DRAFT_N = desk(4.6, -5.6, 1.6, 0.9), SCREENS = desk(2.5, -2.4, 1.6, 0.9);
const SOFA_A = sofa(-4.4, -0.62, 2.2, 'n');
const COFFEE_A = box([-4.4, 0.2, -2.0], [1.2, 0.4, 0.6], 'wood');
const PLAN_CHEST = box([6.6, 0.45, -9.6], [0.5, 0.9, 1.4], 'wood');
const POT_SW = pot(-6.5, -0.6), POT_NE = pot(6.5, -13.4), POT_W = pot(-6.5, -6.4, 0.5);
const TABLE: SolidDef[] = [
  box([-3.4, 0.74, -16.9], [4.2, 0.06, 1.3], 'wood'),
  box([-3.4, 0.36, -16.9], [3.6, 0.7, 0.5], 'trim'),
];
const CHAIRS = [-4.9, -3.4, -1.9];
const chairS = (x: number): SolidDef[] => [box([x, 0.24, -15.85], [0.5, 0.48, 0.5], 'carpetDark'), box([x, 0.62, -15.62], [0.5, 0.5, 0.06], 'carpetDark')];
const chairN = (x: number): SolidDef[] => [box([x, 0.24, -17.95], [0.5, 0.48, 0.5], 'carpetDark'), box([x, 0.62, -18.18], [0.5, 0.5, 0.06], 'carpetDark')];
const POT_BW = pot(-7.4, -19.0), POT_BS = pot(0.9, -14.75, 0.5);
const SOFA_LW = sofa(-4.8, -27.7, 2.4, 's'), SOFA_LE = sofa(4.8, -27.7, 2.4, 's');
const POT_LW = pot(-7.4, -30.4, 0.7), POT_LE = pot(7.4, -30.4, 0.7);
/** y of a box's top face. */
const topOf = (s: SolidDef): number => s.pos[1] + s.size[1] / 2;
const SMOKED = { name: 'blackSteel', tint: '#8a6a58' } as const;
const mullion = (s: SolidDef): SolidDef => (s.material === 'metal' ? { ...s, finish: SMOKED } : s.material === 'wood' ? { ...s, finish: { name: 'woodPanel', tint: '#c9a58c' } } : s);

/** Seamless paper behind the way in: centre, width, front face, radius of the sweep, top, front edge on the floor. */
const PAPER = { x: -0.45, w: 2.7, z: -0.201, r: 0.16, top: 3.12, front: -1.98 };
/** Measuring post at the north wall of the studio, up against the paper store. */
const POST = { x: 6.115, w: 0.27, d: 0.22, h: 2.5 };
/** Contact sheets on the south wall of the boardroom. */
const PICTURES = [5.35, 4.1, 2.85], PICTURE_Y = 3.5;

/**
 * Window bars, drawn as plain painted boxes on the pane: two broad posts that lay the bars of light on the floor, thin bars
 * between them, a transom in pieces from bar to bar. (The tee bars of `glazing` are so slim that they break into dashes against
 * the sky.)
 */
function windowBars(side: 'w' | 'n', wallAt: number, at: number, width: number, sill: number, h: number, o: { posts?: number; bars: number[]; transom: number; tint: string }): SolidDef[] {
  const d = 0.026, c = wallAt + 0.022 + d / 2;
  const part = (s0: number, s1: number, y0: number, y1: number): SolidDef => box(
    side === 'w' ? [c, (y0 + y1) / 2, r4(at + (s0 + s1) / 2)] : [r4(at + (s0 + s1) / 2), (y0 + y1) / 2, c],
    side === 'w' ? [d, y1 - y0, r4(s1 - s0)] : [r4(s1 - s0), y1 - y0, d], 'wall', { ...NC, finish: { name: 'plaster', tint: o.tint } });
  const v = [...(o.posts ? [-o.posts, o.posts].map((q): Vec2 => [q - 0.1, q + 0.1]) : []), ...o.bars.map((q): Vec2 => [q - 0.025, q + 0.025])].sort((a, b) => a[0] - b[0]);
  const ends = [-width / 2, ...v.flat(), width / 2];
  return [
    ...v.map(([a, b]) => part(a, b, sill, sill + h)),
    ...v.concat([[0, 0]]).map((_, i) => part(ends[2 * i], ends[2 * i + 1], o.transom - 0.03, o.transom + 0.03)),
  ];
}

const solids: SolidDef[] = [
  // ── Brand Studio
  ...room(A),
  // the two old openings are walled up (look only: their glass still collides); the studio windows hang in front of them
  box([-7.1, 1.8, -3.2], [0.2, 2.0, 3.2], 'wall', NC), box([-7.1, 1.8, -9.6], [0.2, 2.0, 3.2], 'wall', NC),
  pane(A, 'w', -3.0, 3.9, 0.5, 3.05),
  pane(A, 'w', -9.9, 3.9, 0.5, 3.05),
  ...[-3.0, -9.9].flatMap((z) => windowBars('w', A.x0, z, 3.9, 0.5, 3.05, { posts: 0.65, bars: [-1.3, 0, 1.3], transom: 2.55, tint: COBALT })),
  // drafting tables (east), screen desk (centre-south), mood board wall (east), sofa corner (SW)
  ...hide(DRAFT_S), ...hide(DRAFT_N), ...hide(SCREENS),
  box([6.96, 1.9, -4.4], [0.06, 1.4, 3.6], 'cork'),
  ...hide(SOFA_A), ...hide([COFFEE_A]),
  ...hide(POT_SW), ...hide(POT_NE), ...hide(POT_W),
  ...hide([PLAN_CHEST]),
  // board for the giant mood board (north)
  box([0.6, 1.6, -13.94], [2.6, 1.6, 0.08], 'whiteboard', { finish: { name: 'plywood', tint: '#f4e6cf' } }),
  // measuring post beside the plate: how big it really is. It also stands in the glow of the second eye, which reaches through the
  // wall at 1.8 m
  box([POST.x, POST.h / 2, A.z0 + POST.d / 2], [POST.w, POST.h, POST.d], 'wall', { ...NC, finish: { name: 'plaster', tint: '#ecd5ae' } }),
  // paper background: the upright sheet (the one on the floor is a finish of the floor, the sweep between them belongs to the model)
  box([PAPER.x, (PAPER.r + PAPER.top) / 2, PAPER.z + 0.01], [PAPER.w, PAPER.top - PAPER.r, 0.02], 'wall', { ...NC, finish: { name: 'plaster', tint: ORANGE } }),
  // ── Boardroom + lounge
  ...room(B),
  // B omits its south wall (the studio's north wall), but B is 2 m taller and 1.6 m wider than the
  // studio: close the two corner strips (floor to ceiling) and the band above the studio's ceiling.
  boxFromTo([B.x0 - 0.2, 0, B.z1], [A.x0 - 0.2, HB, B.z1 + 0.2], 'wall'),
  boxFromTo([A.x1 + 0.2, 0, B.z1], [B.x1 + 0.2, HB, B.z1 + 0.2], 'wall'),
  // (the collider of the band stands 2 cm proud; it is drawn flush, two centimetres of ledge nobody sees make sparkling slivers)
  ...hide([boxFromTo([A.x0 - 0.2, A.height, B.z1 - 0.02], [A.x1 + 0.2, HB, B.z1 + 0.2], 'wall')]),
  boxFromTo([A.x0 - 0.2, A.height, B.z1], [A.x1 + 0.2, HB, B.z1 + 0.2], 'wall', NC),
  ...gapFloor(),
  box([-8.1, 2.6, -17.0], [0.2, 3.6, 3.6], 'wall', NC), box([-8.1, 2.6, -28.6], [0.2, 3.6, 3.0], 'wall', NC),
  box([-4.6, 2.5, -31.1], [3.2, 3.4, 0.2], 'wall', NC), box([4.6, 2.5, -31.1], [3.2, 3.4, 0.2], 'wall', NC),
  pane(B, 'w', -17.05, 4.2, 0.35, 5.0),
  pane(B, 'w', -28.55, 3.9, 0.35, 5.0),
  ...windowBars('w', B.x0, -17.05, 4.2, 0.35, 5.0, { posts: 0.7, bars: [-1.4, 0, 1.4], transom: 3.6, tint: '#33262b' }),
  ...windowBars('w', B.x0, -28.55, 3.9, 0.35, 5.0, { posts: 0.65, bars: [-1.3, 0, 1.3], transom: 3.6, tint: '#33262b' }),
  pane(B, 'n', -4.75, 3.2, 0.6, 4.6),
  pane(B, 'n', 4.75, 3.2, 0.6, 4.6),
  ...[-4.75, 4.75].flatMap((x) => windowBars('n', B.z0, x, 3.2, 0.6, 4.6, { bars: [-0.535, 0.535], transom: 3.6, tint: '#33262b' })),
  ...nearGlass().map(mullion),
  // lounge glass line + vestibule (front opening 2.6 m tall, glass transom above), mullions
  ...hide(wall([-8, GLASS_Z], [8, GLASS_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 2 * VEST_HW, height: 2.6 }] })),
  ...hide(wall([-VEST_HW, GLASS_Z], [-VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04 })),
  ...hide(wall([VEST_HW, GLASS_Z], [VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04 })),
  ...hide(wall([-VEST_HW, LOUNGE_Z], [VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 1.6, height: 2.6 }] })),
  ...[
    ...BARS_FAR.map((x) => box([x, HB / 2, GLASS_Z], [0.06, HB, 0.07], 'metal', NC)),
    ...[-VEST_HW, VEST_HW].map((x) => box([x, HB / 2, LOUNGE_Z], [0.06, HB, 0.07], 'metal', NC)),
    ...[-0.82, 0.82].map((x) => box([x, VEST_H / 2, LOUNGE_Z], [0.05, VEST_H, 0.06], 'metal', NC)),
    box([0, TRANSOM, GLASS_Z], [16, 0.06, 0.066], 'metal', NC),
    box([0, TRANSOM, LOUNGE_Z], [2 * VEST_HW, 0.06, 0.066], 'metal', NC),
    ...[-VEST_HW, VEST_HW].map((x) => box([x, TRANSOM, (GLASS_Z + LOUNGE_Z) / 2], [0.066, 0.06, GLASS_Z - LOUNGE_Z], 'metal', NC)),
  ].map(mullion),
  // back plates of the two signs on the glass: from the lounge one reads something else
  box([0, SIGN_Y, GLASS_Z + 0.029], [2.12, 0.5, 0.012], 'wall', { ...NC, finish: SMOKED }),
  box([0, 2.84, GLASS_Z + 0.029], [1.86, 0.28, 0.012], 'wall', { ...NC, finish: SMOKED }),
  // the flanks of the lift: walnut, a brass line at the height of the rail
  ...[-1, 1].flatMap((s) => [
    box([s * 0.935, 1.55, -30.0], [0.02, 3.1, 1.7], 'wall', { ...NC, finish: { name: 'woodPanel', tint: '#c9a48a' } }),
    ...[0.09, 1.04, 2.62].map((y) => box([s * 0.949, y, -30.0], [0.008, y < 0.1 ? 0.18 : 0.024, 1.7], 'metal', { ...NC, finish: { name: 'blackSteel', tint: y < 0.1 ? '#4a3a34' : '#e0b070' } })),
  ]),
  // photographer's platform: a birch plinth with a hazard nosing
  boxFromTo([PLAT.x0, 0, PLAT.z0], [PLAT.x1, PLAT.top, PLAT.z1], 'metal', { finish: 'plywood' }),
  boxFromTo([PLAT.x0 - 0.01, PLAT.top - 0.1, PLAT.z0 - 0.01], [PLAT.x1, PLAT.top + 0.004, PLAT.z0 + 0.06], 'hazard', NC),
  boxFromTo([PLAT.x0 - 0.01, PLAT.top - 0.1, PLAT.z0], [PLAT.x0 + 0.06, PLAT.top + 0.004, PLAT.z1], 'hazard', NC),
  // one crate, three careers: the photographer's contact sheets, at eye level from the platform
  ...PICTURES.map((x) => box([x, PICTURE_Y, B.z1 - 0.014], [1.0, 0.82, 0.028], 'wall', { ...NC, finish: SMOKED })),
  // boardroom table + chairs (far from the platform)
  ...hide(TABLE), ...CHAIRS.flatMap((x) => [...hide(chairS(x)), ...hide(chairN(x))]),
  ...hide(POT_BW), ...hide(POT_BS),
  // lounge: sofas, plants
  ...hide(SOFA_LW), ...hide(SOFA_LE), ...hide(POT_LW), ...hide(POT_LE),
];

// ───────────────────────────── decor ─────────────────────────────

const LOUNGE = { ...B, z1: GLASS_Z };
const DESK_TOP = topOf(SCREENS[0]);

const STUDIO_DECOR: DecorDef[] = [
  // North wall: the compass that drew all this, and what it was coloured in with.
  decor('landmark', [CENTRE_X, 0, -13.68], { size: [1.9, 3.5, 0.62], variant: 1080, color: COBALT, onFloor: true, blocksPlayer: true }),
  onFloor('paintCans', -0.35, -13.62, 0, { size: [0.62, 0.42, 0.42], variant: 0, rotY: 12, blocksPlayer: true }),
  // North-west corner: a lay figure salutes everybody who leaves.
  onFloor('mannequin', -6.3, -12.85, 0, { variant: 2, rotY: 62, blocksPlayer: true }),
  decor('landmark', [-6.62, 0, -13.64], { size: [0.36, 3.0, 0.68], variant: 1087, color: ORANGE, onFloor: true, blocksPlayer: true }),
  onFloor('filmLight', -6.5, -11.5, 0, { size: [0.8, 2.2, 0.8], variant: 1, rotY: 170, color: PINK, blocksPlayer: true }),
  // East: two drafting tables under the birch raft, stools, the desk where v48 lives.
  fit(DRAFT_S, 'landmark', { variant: 1083, color: COBALT, grow: [0, 0.28, 0] }),
  fit(DRAFT_N, 'landmark', { variant: 1084, color: PINK, grow: [0, 0.28, 0] }),
  onFloor('barStool', 4.45, -2.2, 0, { size: [0.42, 0.72, 0.42], variant: 4, color: COBALT, rotY: 20, blocksPlayer: true }),
  onFloor('barStool', 4.75, -4.78, 0, { size: [0.42, 0.72, 0.42], variant: 4, color: ORANGE, rotY: -35, blocksPlayer: true }),
  fit(SCREENS, 'desk', { variant: 0 }),
  onFloor('monitor', 2.44, -2.6, DESK_TOP, { rotY: 8, variant: 1, label: { en: 'logo_FINAL_v48.psd\n(do not open)', ko: '로고_최종_v48.psd\n(열지 마시오)' } }),
  onFloor('monitor', 3.02, -2.58, DESK_TOP, { rotY: -9, variant: 3 }),
  onFloor('deskClutter', 2.1, -2.14, DESK_TOP, { rotY: 10, variant: 2 }),
  onFloor('deskLamp', 1.9, -2.62, DESK_TOP, { rotY: 28, variant: 3, color: ORANGE }),
  onFloor('officeChair', 2.45, -1.72, 0, { size: [0.62, 1.0, 0.62], rotY: 188, variant: 1, color: '#f07fbb', blocksPlayer: true }),
  onFloor('trashBin', 3.55, -1.75, 0, { size: [0.3, 0.46, 0.3], variant: 1 }),
  fit([PLAN_CHEST], 'cardCatalog', { rotY: -90, variant: 3 }),
  onFloor('paperStack', 6.6, -9.95, topOf(PLAN_CHEST), { size: [0.44, 0.13, 0.3], rotY: 80, variant: 5 }),
  onFloor('plant', 6.62, -9.12, topOf(PLAN_CHEST), { size: [0.3, 0.42, 0.3], variant: 6 }),
  wallDecor(A, 'e', 'toolPegboard', -1.45, 1.75, { size: [1.2, 0.9, 0.06], variant: 1 }),
  // South: the material library, a coffee bar under the colour fan, a plotter that has an opinion.
  againstWall(A, 's', 'bookshelf', 1.62, { size: [0.95, 2.1, 0.34], variant: 6, color: COBALT, blocksPlayer: true }),
  againstWall(A, 's', 'bookshelf', 2.62, { size: [0.95, 1.3, 0.34], variant: 2, blocksPlayer: true }),
  againstWall(A, 's', 'counter', 4.2, { size: [2.0, 0.92, 0.6], variant: 21, color: MINT, blocksPlayer: true }),
  onFloor('coffeeMachine', 3.62, -0.33, 0.92, { rotY: 180, variant: 0 }),
  onFloor('plant', 4.98, -0.32, 0.92, { size: [0.26, 0.38, 0.26], variant: 1 }),
  wallDecor(A, 's', 'landmark', 4.2, 2.5, { size: [4.0, 2.2, 0.1], variant: 1082 }),
  againstWall(A, 's', 'plotter', 6.05, { size: [1.3, 1.1, 0.7], variant: 0, blocksPlayer: true }),
  // Behind the way in: a paper background and an umbrella. Everybody arrives in the picture.
  decor('landmark', [-0.45, 0, -1.02], { size: [3.0, 3.25, 2.0], variant: 1086, rotY: 180, color: ORANGE, onFloor: true }),
  decor('landmark', [-2.42, 0, -1.42], { size: [0.94, 1.5, 0.8], variant: 1089, rotY: 118, color: COBALT, onFloor: true, blocksPlayer: true }),
  // Sofa corner.
  fit(SOFA_A, 'sofa', { rotY: 180, variant: 1, color: MINT }),
  fit([COFFEE_A], 'coffeeTable', { variant: 4 }),
  onFloor('laptop', -4.78, -2.02, 0.4, { rotY: 168, label: { en: 'Moodboard_v12', ko: '무드보드_v12' } }),
  onFloor('deskClutter', -4.1, -1.98, 0.4, { rotY: 170, variant: 2 }),
  onFloor('rug', -4.4, -1.75, 0, { size: [3.6, 0.012, 2.5], variant: 3 }),
  onFloor('pouf', -5.95, -2.45, 0, { size: [0.7, 0.42, 0.7], variant: 2, color: ORANGE, blocksPlayer: true }),
  onFloor('pouf', -5.55, -3.15, 0, { size: [0.55, 0.38, 0.55], variant: 2, color: '#e874b1', blocksPlayer: true }),
  againstWall(A, 'w', 'magazineRack', -0.0 - 1.02, { size: [0.7, 1.3, 0.32], variant: 3, blocksPlayer: true }),
  fit(POT_SW, 'plant', { variant: 5, grow: [0.35, 0.55, 0.35], color: '#f0ece2' }),
  // paper store in the corner behind the plate, over the pot's collider, 0.7 m off the plate: nothing that misses it hides in here;
  // its closed top also takes the glow of the second eye
  decor('locker', [6.62, 0, -13.57], { size: [0.74, 2.12, 0.84], variant: 4, color: COBALT, onFloor: true, blocksPlayer: true }),
  onFloor('plant', 6.64, -13.5, 2.12, { size: [0.58, 0.62, 0.58], variant: 4 }),
  fit(POT_W, 'plant', { variant: 3, grow: [0.3, 0.9, 0.3], color: COBALT }),
];

const BOARD_DECOR: DecorDef[] = [
  fit(TABLE, 'meetingTable', { variant: 4 }),
  ...CHAIRS.flatMap((x, i) => [
    onFloor('officeChair', x, -15.76, 0, { size: [0.62, 1.0, 0.62], rotY: 180 + (i - 1) * 9, variant: 3, color: '#e79ab0' }),
    onFloor('officeChair', x, -18.04, 0, { size: [0.62, 1.0, 0.62], rotY: (1 - i) * 8, variant: 3, color: '#e79ab0' }),
  ]),
  onFloor('deskClutter', -4.75, -16.62, topOf(TABLE[0]), { rotY: 186, variant: 1 }),
  onFloor('paperStack', -2.05, -17.2, topOf(TABLE[0]), { rotY: 12, variant: 2 }),
  onFloor('laptop', -3.5, -17.22, topOf(TABLE[0]), { rotY: 4, variant: 0 }),
  // six discs on one line of sight, hung over the table
  decor('landmark', [-3.4, HB - 1.55, -16.9], { size: [2.4, 3.1, 4.3], variant: 1081, rotY: 80.45, onFloor: false }),
  onFloor('tvScreen', -6.62, -16.75, 0, {
    size: [1.3, 1.6, 0.6], rotY: 90, variant: 0, blocksPlayer: true,
    label: { en: 'Q4 BRAND REFRESH\nslide 1 of 212', ko: '4분기 브랜드 리프레시\n슬라이드 1 / 212' },
  }),
  onFloor('curtain', -7.87, -14.56, 0, { size: [0.62, 5.72, 0.22], rotY: 90, variant: 0, color: '#8a2f52' }),
  // the photographer's corner
  decor('landmark', [7.66, PLAT.top, -14.55], { size: [0.6, 1.62, 0.6], variant: 1085, rotY: -138, onFloor: true }),
  onFloor('filmLight', 7.42, -17.9, 0, { size: [0.85, 2.4, 0.85], variant: 0, rotY: -8, blocksPlayer: true }),
  onFloor('trashBin', 1.3, -19.12, 0, { size: [0.34, 0.6, 0.34], variant: 3, blocksPlayer: true }),
  fit(POT_BW, 'tallPlant', { variant: 2, grow: [0.45, 1.9, 0.45], color: '#2b2024' }),
  fit(POT_BS, 'plant', { variant: 3, grow: [0.35, 1.0, 0.35], color: '#2b2024' }),
];

/**
 * What one sees of the glass lines: sheets of smoked glass (a decor slot) in place of the hidden colliders. The shaft
 * behind them has to be black, and `glass` lies over it like a veil when the rooms on both sides are bright. They end at the
 * transom: above it there is nothing to see but the ceiling, mirrored with torn edges.
 */
const sheet = (x: number, z: number, w: number, rotY = 0): DecorDef =>
  decor('landmark', [x, 0, z], { size: [w, TRANSOM, 0.012], variant: 1088, rotY, onFloor: true });
const GLASS_DECOR: DecorDef[] = [-1, 1].flatMap((s) => [
  sheet((s * (8 + NEAR_HW)) / 2, NEAR_Z, 8 - NEAR_HW),
  sheet((s * (8 + VEST_HW)) / 2, GLASS_Z, 8 - VEST_HW),
  sheet(s * VEST_HW, (GLASS_Z + LOUNGE_Z) / 2, GLASS_Z - LOUNGE_Z, 90),
  sheet(s * 0.95, LOUNGE_Z, 0.3),
]);

const LOUNGE_DECOR: DecorDef[] = [
  fit(SOFA_LW, 'sofa', { variant: 1, color: '#cf7f9c' }),
  fit(SOFA_LE, 'sofa', { variant: 1, color: '#cf7f9c' }),
  onFloor('rug', -4.8, -26.75, 0, { size: [3.6, 0.012, 2.3], variant: 3, color: '#c9a7a0' }),
  onFloor('rug', 4.8, -26.75, 0, { size: [3.6, 0.012, 2.3], rotY: 180, variant: 3, color: '#c9a7a0' }),
  onFloor('coffeeTable', -4.8, -26.45, 0, { size: [1.1, 0.42, 0.62], variant: 3, color: BURGUNDY, blocksPlayer: true }),
  onFloor('coffeeTable', 4.8, -26.45, 0, { size: [1.1, 0.42, 0.62], variant: 1, blocksPlayer: true }),
  onFloor('deskClutter', -4.75, -26.45, 0.42, { rotY: 184, variant: 1 }),
  ...[-4.8, 4.8].map((x) => decor('pendantLamp', [x, 4.48, -27.2], { size: [1.5, 2.36, 1.5], variant: 4, rotY: x * 20 })),
  onFloor('floorLamp', -6.4, -27.9, 0, { variant: 0, blocksPlayer: true }),
  onFloor('armchair', -6.75, -26.1, 0, { rotY: 90, variant: 0, color: COBALT, blocksPlayer: true }),
  onFloor('pouf', 3.35, -26.35, 0, { size: [0.6, 0.42, 0.6], variant: 1, color: COBALT, blocksPlayer: true }),
  onFloor('sculpture', 7.25, -25.75, 0, { size: [0.9, 1.95, 0.9], rotY: -70, variant: 4, label: { en: 'NEXT STEPS, 1998', ko: '다음 단계, 1998' }, blocksPlayer: true }),
  againstWall(LOUNGE, 'e', 'counter', -28.45, { size: [2.4, 1.02, 0.62], variant: 0, color: '#5a2036', blocksPlayer: true }),
  onFloor('coffeeMachine', 7.66, -29.2, 1.02, { rotY: -90, variant: 2 }),
  onFloor('plant', 7.66, -27.55, 1.02, { size: [0.3, 0.42, 0.3], variant: 1 }),
  onFloor('barStool', 6.95, -28.9, 0, { variant: 1, color: COBALT, blocksPlayer: true }),
  onFloor('barStool', 6.95, -28.1, 0, { variant: 1, color: COBALT, blocksPlayer: true }),
  wallDecor(LOUNGE, 'e', 'pictureFrame', -28.45, 2.25, { size: [1.5, 1.05, 0.05], variant: 4, label: { en: 'VISION 2030 (blurry)', ko: '비전 2030 (흐릿함)' } }),
  // the halo around the rings
  decor('landmark', [0, 0, B.z0 + 0.022], { size: [2 * HALO + 0.044, 1.77 + HALO + 0.022, 0.034], variant: 1088, onFloor: true }),
  // velvet, held aside for the view
  onFloor('curtain', -7.0, -30.86, 0, { size: [1.15, 5.72, 0.22], variant: 0, color: '#8a2f52' }),
  onFloor('curtain', 7.0, -30.86, 0, { size: [1.15, 5.72, 0.22], variant: 0, color: '#8a2f52' }),
  fit(POT_LW, 'tallPlant', { variant: 0, grow: [0.45, 2.1, 0.45], color: '#2b2024' }),
  fit(POT_LE, 'tallPlant', { variant: 3, grow: [0.45, 2.1, 0.45], color: '#2b2024' }),
];

// ───────────────────────────── architecture ─────────────────────────────

const RA = archRoom(A), RB = archRoom(B);
const northTrack = wallTrack(RA, 'n', { from: -5.6, to: 2.4, n: 5, h: 2.1, off: 2.3, mat: 'paint#f2ede4' });
const eastTrack = wallTrack(RA, 'e', { from: -13.3, to: -5.3, n: 4, h: 1.7, off: 2.0, mat: 'paint#f2ede4' });
const westTrack = wallTrack(RA, 'w', { from: -8.6, to: -3.8, n: 2, h: 2.2, off: 1.9, mat: 'paint#f2ede4' });
/** What is painted on the floor stands in the sun: a shade deeper than on the wall, or it burns out. */
const FLOOR_PINK = '#dc4f98', FLOOR_ORANGE = '#e5852f';
const ORANGE_IN: Disc = { x: -2.07, y: -0.28, r: 1.2 };
/** The cork board hangs in front of the wall: the drawing of the eye runs on over it. */
const CORK = new ArchRoom([6, 1.2, -6.2, 6.93, 2.6, -2.6]);
const drawnFromTheEye = [circle(DISC_EYE, WHITE, 1.9, 1.7), circle(DISC_EYE, MINT, 2.15, 1.9), circle(DISC_EYE, COBALT)];
const southTrack = wallTrack(RA, 's', { from: 2.4, to: 6.0, n: 3, h: 2.2, off: 1.9, drop: 0.2, mat: 'paint#f2ede4' });

const STUDIO_ARCH: ArchDef[] = arch(
  RA.skin({
    floor: { name: 'polishedConcrete', tint: '#b0b4ba', matte: 1.9 }, walls: { name: 'plaster', tint: WHITE }, ceiling: { name: 'paintedConcrete', tint: '#efe9df' },
  }),
  // the south-east corner is a workshop lined with birch
  RA.wall('e', { kind: 'field', finish: 'plywood', s: [-6.5, 0] }),
  RA.wall('s', { kind: 'field', finish: 'plywood', s: [1.12, 7] }),
  RA.part(1.12, -6.5, 7, 0).top({ kind: 'ceilingSlats', mat: BIRCH, along: 'x', pitch: 0.16, width: 0.036, depth: 0.12, drop: 0.05, back: 'paint#d9b98e', glow: { every: 5, color: '#fff0dc', flux: 3 } }),
  // light on the ceiling: hidden lines over the windows, the sofa and the disc
  RA.wall('w', { kind: 'cove', mat: 'paint#f3ede2', up: true, drop: 0.28, out: 0.16, s: [-12.3, 0], glow: { color: '#f6f4f0', flux: 8, look: 3 } }),
  RA.wall('s', { kind: 'cove', mat: 'paint#f3ede2', up: true, drop: 0.28, out: 0.16, s: [-7, 1.1], glow: { color: '#f6f4f0', flux: 8, look: 3 } }),
  RA.wall('e', { kind: 'cove', mat: 'paint#f3ede2', up: true, drop: 0.2, out: 0.16, s: [-14, -6.55], glow: { color: '#f6f4f0', flux: 8, look: 3 } }),
  // windows: cobalt steel over a birch sill, plywood below
  RA.wall('w', { kind: 'field', finish: 'plywood', y: [0, 0.46] }, { kind: 'moulding', profile: 'ledge', mat: BIRCH, at: 0.46 }),
  RA.wall('w', { kind: 'surround', style: 'steel', mat: STEEL_COBALT, to: 'windows' }, { kind: 'glazing', mat: STEEL_COBALT, cols: 1, rows: 1 }),
  RA.wall('n', { kind: 'surround', style: 'steel', mat: STEEL_COBALT, to: 'doors' }),
  // the drawing of the way in, the drawing of the eye, and where they overlap
  RA.anamorph(EYE_IN, LOOK_IN, [
    circle(DISC_IN, COBALT, 2.9, 2.7), circle(DISC_IN, PINK), circle(ORANGE_IN, ORANGE),
  ], { on: ['n', 'w', 'e', 'ceiling'], wear: 0 }),
  RA.anamorph(EYE_IN, LOOK_IN, matt([
    circle(DISC_IN, COBALT, 2.9, 2.7), circle(DISC_IN, WHITE, 2.7, 2.55), circle(DISC_IN, FLOOR_PINK), circle(ORANGE_IN, FLOOR_ORANGE),
    // the dimension of a circle that is not there (white: cobalt drowns in the shadows on the concrete)
    { t: 'line', pts: [[DISC_IN.x - 2.9, -2.96], [DISC_IN.x + 2.9, -2.96]], w: 0.03, color: WHITE },
    ...[-1, 1].flatMap((q): ArchShape[] => [
      { t: 'line', pts: [[DISC_IN.x + q * 2.9, -2.72], [DISC_IN.x + q * 2.9, -3.2]], w: 0.03, color: WHITE },
      { t: 'arrow', x: DISC_IN.x + q * 2.6, y: -2.96, len: 0.29, w: 0.05, turn: q > 0 ? 0 : 180, color: WHITE },
    ]),
    lettering('5.80 M, IF YOU ASK FROM HERE', 0.2, WHITE, { align: 'c', x: DISC_IN.x, y: -3.32, weight: 0.17 }),
  ]), { on: ['floor'], wear: 0 }),
  RA.anamorph(EYE, LOOK, drawnFromTheEye, { on: ['e'], wear: 0 }),
  RA.anamorph(EYE, LOOK, matt(drawnFromTheEye), { on: ['floor'], wear: 0 }),
  CORK.anamorph(EYE, LOOK, drawnFromTheEye, { on: ['e'], wear: 0 }),
  RA.paint('floor', [0, 0], matt(OVERPRINT.map(([pts, color]) => ({ t: 'poly' as const, pts, color }))), { wear: 0 }),
  RA.paint('e', [-12.2, 0], ['ROUND FROM', 'THE EYE.', 'AN EGG', 'FROM HERE.'].map((q, i) => lettering(q, 0.16, COBALT, { x: -0.62, y: 1.92 - i * 0.235, weight: 0.19 })), { wear: 0 }),
  // a lamp for the instructions
  RA.wall('w', { kind: 'wallLight', type: 'picture', at: [-6.2], h: 2.74, w: 1.3, mat: STEEL_COBALT, glow: { color: '#fff0dc', flux: 3 } }),
  // the construction lines nobody rubbed out
  RA.paint('n', [CENTRE_X, CENTRE_Y], [
    { t: 'line', pts: [[-0.16, 0], [0.16, 0]], w: 0.012, color: CREAM }, { t: 'line', pts: [[0, -0.16], [0, 0.16]], w: 0.012, color: CREAM },
    { t: 'circle', x: 0, y: 0, r: 0.075, hole: 0.065, color: CREAM },
    { t: 'line', pts: [[0.06, 0.107], [0.92, 1.64]], w: 0.012, color: CREAM },
    lettering('R = DEPENDS WHERE YOU STAND', 0.062, CREAM, { x: 0.45, y: 0.62, turn: 60.7, weight: 0.14 }),
  ], { wear: 0 }),
  // a band behind the neon; what Brand Approval approves, behind the plate
  RA.paint('n', [0.15, 3.15], [{ t: 'rect', x: -1.92, y: -0.36, w: 3.84, h: 0.72, r: 0.36, color: INK }], { wear: 0 }),
  RA.paint('n', [4.02, 0], [
    { t: 'line', pts: [[-0.98, 0.42], [0.98, 0.42], [0.98, 2.34], [-0.98, 2.34]], closed: true, w: 0.13, color: COBALT },
    { t: 'line', pts: [[-0.66, 0.66], [0.62, 0.66], [0.62, 1.94], [-0.66, 1.94]], closed: true, w: 0.03, dash: [0.11, 0.07], color: COBALT },
    { t: 'rect', x: -0.66, y: 0.66, w: 0.3, h: 0.3, color: PINK },
    { t: 'line', pts: [[-0.36, 0.96], [0.62, 1.94]], w: 0.014, dash: [0.06, 0.05], color: COBALT },
    { t: 'arrow', x: -0.24, y: 0.81, len: 0.72, w: 0.05, color: ORANGE },
    { t: 'line', pts: [[0.76, 0.66], [0.76, 1.94]], w: 0.014, color: COBALT },
    { t: 'line', pts: [[0.71, 0.66], [0.81, 0.66]], w: 0.014, color: COBALT }, { t: 'line', pts: [[0.71, 1.94], [0.81, 1.94]], w: 0.014, color: COBALT },
    lettering('ACTUAL SIZE. APPROX.', 0.085, COBALT, { align: 'c', y: 2.09, weight: 0.18 }),
  ], { wear: 0 }),
  new ArchRoom([POST.x - POST.w / 2, 0, A.z0 + POST.d, POST.x + POST.w / 2, POST.h, A.z0 + POST.d + 1]).paint('n', [POST.x, 0], [
    ...Array.from({ length: 24 }, (_, i): ArchShape => {
      const y = r4((i + 1) * 0.1), l = (i + 1) % 10 === 0 ? 0.12 : (i + 1) % 5 === 0 ? 0.09 : 0.05;
      return { t: 'rect', x: -0.135, y: y - 0.004, w: l, h: 0.008, color: COBALT };
    }),
    ...[1, 2].map((m) => lettering(String(m), 0.13, PINK, { align: 'c', x: 0.055, y: m - 0.065, weight: 0.21 })),
    ...[0.5, 1.5].map((m) => lettering(m.toFixed(1), 0.055, COBALT, { align: 'c', x: 0.045, y: m - 0.0275, weight: 0.17 })),
    lettering('METRES', 0.036, COBALT, { align: 'c', x: 0, y: 2.44, weight: 0.18 }),
  ], { wear: 0 }),
  // the values of the brand, to scale
  RA.paint('s', [-4.45, 0], [lettering('BOLD', 1.35, COBALT, { align: 'c', y: 1.62, weight: 0.23 }), lettering('YET HUMBLE', 0.12, COBALT, { align: 'c', y: 1.36, weight: 0.17 })], { wear: 0 }),
  // everybody who arrives stands in the picture
  RA.add({ kind: 'floor', finish: { name: 'plaster', tint: ORANGE }, rects: [[PAPER.x - PAPER.w / 2, PAPER.front, PAPER.x + PAPER.w / 2, PAPER.z - PAPER.r]] }),
  RA.paint('floor', [0, -1.0], [
    { t: 'line', pts: [[-0.16, -0.16], [0.16, 0.16]], w: 0.045, color: WHITE }, { t: 'line', pts: [[-0.16, 0.16], [0.16, -0.16]], w: 0.045, color: WHITE },
    lettering('TALENT', 0.085, WHITE, { align: 'c', y: -0.36, weight: 0.18 }),
  ], { turn: 180, wear: 0 }),
  RA.pendants('dome', [[4.6, -3.0], [4.6, -5.6], [2.5, -2.4]], { size: 0.62, drop: 1.75, mat: 'paint#e863ab', glow: { flux: 26, color: '#ffe3c0' } }),
  northTrack, eastTrack, southTrack, westTrack,
);

/** The rings around the lift, in the materials of the lounge. */
const RINGS: Array<[number, number, string, ArchShape['mat']?]> = [
  [2.95, 2.62, BURGUNDY], [2.6, 2.54, '#ffffff', BRASS], [2.52, 2.22, '#bd8a7c'], [2.2, 2.14, '#ffffff', BRASS], [2.12, 1.82, COBALT], [1.8, 1.74, '#ffffff', BRASS], [1.72, 0, '#bba085'],
];
const CUT: Vec2 = [GAP.z0, GAP.z1];
const ringTrack = wallTrack(new ArchRoom([-8, 0, B.z0, 8, HB, GLASS_Z]), 'n', { from: -2.4, to: 2.4, n: 3, h: 2.2, off: 3.4, drop: 0.3, mat: BRONZE });
const line = { color: '#ffd2b4', flux: 7, look: 5 };

/** Blush flutes above the cornice: a finish, not slats, because only flat faces take the light of the coves without blotches. */
const FLUTE = { name: 'flutedPlaster', tint: '#c4a09c', scale: 2 } as const;
/** The same flutes in the dark: walls of the cut. */
const FLUTE_NIGHT = { name: 'flutedPlaster', tint: NIGHT, scale: 2 } as const;
/** The burgundy field with the contact sheets, between the flutes. */
const GALLERY: Vec2 = [2.1, 6.1];
/** The same crate three times, and somebody beside it: small, medium, large. */
function contactSheet(i: number): ArchShape[] {
  const h = [0.5, 0.25, 0.1][i], x = 0.24, foot = -0.19;
  return [
    { t: 'rect', x: -0.46, y: -0.37, w: 0.92, h: 0.74, color: '#efe6da' },
    { t: 'rect', x: -0.46, y: -0.37, w: 0.92, h: foot + 0.37, color: ['#f3b9c9', '#8fd6b8', '#f6bd7e'][i] },
    // the crate, with tape over its lid and a label
    { t: 'rect', x: -0.3, y: foot, w: 0.28, h: 0.26, color: '#c98f54' },
    { t: 'poly', pts: [[-0.02, foot], [0.07, foot + 0.05], [0.07, foot + 0.31], [-0.02, foot + 0.26]], color: '#9c6a38' },
    { t: 'poly', pts: [[-0.3, foot + 0.26], [-0.02, foot + 0.26], [0.07, foot + 0.31], [-0.21, foot + 0.31]], color: '#e2b47c' },
    { t: 'poly', pts: [[-0.185, foot + 0.26], [-0.135, foot + 0.26], [-0.045, foot + 0.31], [-0.095, foot + 0.31]], color: '#f1dcb4' },
    { t: 'rect', x: -0.185, y: foot + 0.19, w: 0.05, h: 0.07, color: '#f1dcb4' }, { t: 'rect', x: -0.27, y: foot + 0.04, w: 0.1, h: 0.06, color: '#efe6da' },
    { t: 'circle', x, y: foot + h * 0.87, r: h * 0.13, color: INK }, { t: 'rect', x: x - h * 0.15, y: foot, w: h * 0.3, h: h * 0.7, r: h * 0.1, color: INK },
    lettering(['SMALL', 'MEDIUM', 'LARGE'][i], 0.07, INK, { align: 'c', y: -0.325, weight: 0.18 }),
  ];
}
/** The slots the bridge will lie in, and the shaft under the boardroom. */
const SLOT_NEAR = new ArchRoom([-SLOT.hw, -SLOT.depth, GAP.z1, SLOT.hw, 0, GAP.z1 + SLOT.len]), SLOT_FAR = new ArchRoom([-SLOT.hw, -SLOT.depth, GAP.z0 - SLOT.len, SLOT.hw, 0, GAP.z0]);
const PIT = new ArchRoom([GAP.x0, -9, GAP.z0, GAP.x1, -0.3, GAP.z1]);
/** Ruler marks along both long sides of a slot, zero at the end `z0`, as on the thing that belongs there. */
const ruler = (z0: number, dir: 1 | -1): ArchShape[] => [-1, 1].flatMap((q): ArchShape[] => [
  { t: 'line', pts: [[q * (SLOT.hw + 0.035), -z0], [q * (SLOT.hw + 0.035), -(z0 + dir * (SLOT.len + 0.02))]], w: 0.012, color: CREAM },
  ...Array.from({ length: 13 }, (_, i): ArchShape => ({
    t: 'line', pts: [[q * (SLOT.hw + 0.035), -(z0 + dir * i * 0.05)], [q * (SLOT.hw + (i % 2 ? 0.075 : i % 10 ? 0.1 : 0.15)), -(z0 + dir * i * 0.05)]], w: 0.009, color: CREAM,
  })),
]);

/** Pale, so that the three lines of a frame read as one from afar. */
const LINE_RIM = 'paint#f3cdbd' as const;
/**
 * A frame of light round walls and ceiling at `z`: a flat line on them and a narrow edge standing on either side of it. Seen along
 * the wall the flat line is thinner than a pixel and falls apart into dashes; the edges face whoever looks through the cut.
 */
const portal = (z: number, w: number, glow: { color: string; flux: number; look: number }): ArchDef[] => {
  const x = 7.978, y = HB - 0.022, q = r4(w * 0.75), edge = { ...glow, flux: r4(glow.flux * 0.35) };
  const lines: Array<[number, number, number, number]> = [[-x, 0.02, -x, y], [x, 0.02, x, y], [-x, y, x, y]];
  return [
    ...(['w', 'e'] as const).flatMap((on) => RB.add({ kind: 'strip', on, w, mat: LINE_RIM, lines: [[z, 0.02, z, HB - 0.02]], glow: { ...glow, flux: r4(glow.flux * 0.5) } })),
    ...RB.add({ kind: 'strip', on: 'ceiling', w, mat: LINE_RIM, lines: [[-7.98, z, 7.98, z]], glow: { ...glow, flux: r4(glow.flux * 0.5) } }),
    ...new ArchRoom([-8, 0, z + q, 8, HB, z + q + 1]).add({ kind: 'strip', on: 'n', w: 0.026, mat: LINE_RIM, lines, glow: edge }),
    ...new ArchRoom([-8, 0, z - q - 1, 8, HB, z - q]).add({ kind: 'strip', on: 's', w: 0.026, mat: LINE_RIM, lines, glow: edge }),
  ];
};
const BOARD_ARCH: ArchDef[] = arch(
  RB.skin({ walls: { name: 'plaster', tint: BLUSH }, ceiling: { name: 'smoothCeiling', tint: '#e2c6bc' }, n: { name: 'woodPanel', tint: '#c9a48a' } }),
  RB.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: PLUM }, rects: [[-8, GAP.z1, 8, B.z1]] }),
  RB.add({ kind: 'floor', finish: { name: 'herringbone', tint: '#9a6b4c' }, rects: [[-8, B.z0, 8, GAP.z0]] }),
  // the cut: the shaft below is black, the portal above it dark plum with four frames of light, smaller from one to the next
  RB.wall('ew', { kind: 'field', finish: FLUTE_NIGHT, s: CUT }),
  RB.add({ kind: 'floor', on: 'ceiling', finish: { name: 'smoothCeiling', tint: NIGHT }, rects: [[-8, CUT[0], 8, CUT[1]]] }),
  portal(CUT[1] - 0.05, 0.045, line), portal(-21.4, 0.03, { color: '#ff9c96', flux: 5, look: 2.6 }), portal(-23.2, 0.03, { color: '#ee5fa0', flux: 3.2, look: 1.7 }), portal(CUT[0] + 0.05, 0.045, line),
  // boardroom: channelled burgundy cloth between walnut posts to the height of the door, blush flutes above it
  (['s', 'e', 'w'] as const).map((w) => {
    const q = w === 's' ? {} : { s: [GAP.z1, B.z1] as Vec2 };
    return [
      RB.wall(w, { kind: 'piers', mat: WALNUT, style: 'flat', every: 2.4, w: 0.11, d: 0.03, y: [0, 2.5], base: false, capital: false, ...q }),
      RB.wall(w, { kind: 'slats', mat: 'fabric#5e2840', shape: 'round', pitch: 0.16, width: 0.158, depth: 0.028, back: 'felt#2a1018', y: [0.16, 2.44], ...q }),
      RB.wall(w, { kind: 'moulding', profile: 'line', mat: BRASS, at: 2.44, ...q }, { kind: 'moulding', profile: 'cornice', mat: WALNUT, at: 2.5, ...q }),
    ];
  }),
  RB.wall('s', { kind: 'field', finish: FLUTE, s: [-8, GALLERY[0]], y: [2.66, HB], edge: BRASS }),
  RB.wall('s', { kind: 'field', finish: FLUTE, s: [GALLERY[1], 8], y: [2.66, HB], edge: BRASS }),
  RB.wall('e', { kind: 'field', finish: FLUTE, s: [GAP.z1, B.z1], y: [2.66, HB], edge: BRASS }),
  RB.wall('s', { kind: 'field', finish: { name: 'plaster', tint: BURGUNDY }, s: GALLERY, y: [2.66, HB] }),
  RB.paint('s', [(GALLERY[0] + GALLERY[1]) / 2, 0], [lettering('ONE CRATE, THREE CAREERS', 0.13, BLUSH, { align: 'c', y: 4.5, weight: 0.17 })], { wear: 0 }),
  PICTURES.map((x, i) => new ArchRoom([x - 0.5, 0, -16, x + 0.5, HB, B.z1 - 0.028]).paint('s', [x, PICTURE_Y], contactSheet(i), { wear: 0 })),
  RB.wall('s', { kind: 'wallLight', type: 'picture', at: PICTURES, h: PICTURE_Y + 0.56, w: 0.7, mat: BRASS, glow: { color: '#ffe6c8', flux: 3 } }),
  RB.wall('s', { kind: 'cove', mat: 'paint#e8c3b6', up: false, drop: 0.3, out: 0.26, glow: { color: '#fff0e2', flux: 3.2 } }),
  RB.wall('e', { kind: 'cove', mat: 'paint#e8c3b6', up: false, drop: 0.3, out: 0.26, s: [GAP.z1, B.z1], glow: { color: '#fff0e2', flux: 3.2 } }),
  RB.wall('s', { kind: 'wallLight', type: 'picture', at: [-1.55], h: 2.46, w: 1.3, mat: BRASS, glow: { color: '#ffdcb0', flux: 5 } }),
  RB.wall('w', { kind: 'wallLight', type: 'picture', at: [(GAP.z0 + GAP.z1) / 2], h: 2.86, w: 0.9, mat: BRASS, glow: { color: '#ffdcb0', flux: 4 } }),
  RB.part(-8, GAP.z1, 8, B.z1).top({ kind: 'rafts', mat: 'felt#7c2a4a', edge: BRASS, rafts: [[-3.4, -16.9, 4.6, 4.6], [0.55, -17.75, 2, 2], [1.0, -15.4, 1.3, 1.3], [4.5, -17.7, 2.5, 2.5]], round: true, drop: 0.34, glow: { flux: 2.4, color: '#ffe6cc' } }),
  RB.pendants('cylinder', [[2.4, -16.4], [6.4, -16.6], [6.6, -28.4]], { size: 0.15, drop: 0.42, mat: BRONZE, glow: { flux: 0.5 } }),
  // the slots for the bridge: birch, a line of light under the lip, a scale along the sides
  ([[SLOT_NEAR, 's'], [SLOT_FAR, 'n']] as const).map(([r, end]) => [
    r.wall(`ew${end}`, { kind: 'field', finish: 'plywood' }),
    r.add({ kind: 'strip', on: end, w: 0.014, mat: BRASS, lines: [[-SLOT.hw + 0.02, SLOT.depth - 0.03, SLOT.hw - 0.02, SLOT.depth - 0.03]], glow: { color: '#ffd6a6', flux: 1.1, look: 4 } }),
  ]),
  RB.part(-8, GAP.z1, 8, B.z1).paint('floor', [0, 0], [ruler(GAP.z1 + 0.17, 1), lettering('0 CM', 0.09, CREAM, { align: 'c', y: -(GAP.z1 + SLOT.len + 0.2), weight: 0.17 })], { wear: 0 }),
  RB.part(-8, B.z0, 8, GAP.z0).paint('floor', [0, 0], [ruler(GAP.z0 - 0.17, -1), lettering('648 CM', 0.09, CREAM, { align: 'c', y: -(GAP.z0 - SLOT.len - 0.2), turn: 180, weight: 0.17 })], { wear: 0 }),
  // lounge: walnut below, burgundy above, the rings
  RB.wall('ew', { kind: 'field', finish: { name: 'woodPanel', tint: '#c9a48a' }, s: [B.z0, GAP.z0], y: [0, 3.1] }, { kind: 'moulding', profile: 'line', mat: BRASS, s: [B.z0, GAP.z0], at: 3.1 }),
  RB.wall('ew', { kind: 'field', finish: { name: 'plaster', tint: '#8a3455' }, s: [B.z0, GAP.z0], y: [3.1, HB] }),
  RB.wall('esw', { kind: 'moulding', profile: 'skirtTall', mat: BRONZE }),
  RB.wall('n', { kind: 'moulding', profile: 'skirtTall', mat: BRONZE, s: [-8, -HALO_FOOT] }, { kind: 'moulding', profile: 'skirtTall', mat: BRONZE, s: [HALO_FOOT, 8] }),
  RB.wall('n', { kind: 'cove', mat: BRONZE, up: false, drop: 0.24, out: 0.22, glow: { color: '#ffe9d2', flux: 10 } }),
  RB.wall('e', { kind: 'wallLight', type: 'updown', at: [-26.2, -30.55], h: 2.62, mat: BRASS, glow: { color: '#ffd3a0', flux: 14 } }),
  RB.wall('nw', { kind: 'surround', style: 'bronze', mat: BRONZE, to: 'windows' }),
  RB.wall('nw', { kind: 'glazing', mat: BRONZE, cols: 1, rows: 1 }),
  RB.wall('s', { kind: 'surround', style: 'bronze', to: 'doors' }),
  RB.anamorph(EYE_OUT, LOOK_OUT, RINGS.map(([r, hole, color, mat]) => circle({ x: 0, y: 0.15, r }, color, r, hole, mat)), { on: ['n', 'floor'], wear: 0 }),
  RB.part(-8, B.z0, 8, GAP.z0).top({ kind: 'rafts', mat: 'felt#7c2a4a', edge: BRASS, rafts: [[-4.8, -27.4, 3.2, 3.2], [4.8, -27.4, 3.2, 3.2]], round: true, drop: 0.34, glow: { flux: 2.4, color: '#ffe6cc' } }),
  ringTrack,
  // how high the platform is, and how deep the quarter
  new ArchRoom([PLAT.x0 - 1, 0, PLAT.z0, PLAT.x0, PLAT.top, PLAT.z1]).paint('e', [-15.1, 0], [lettering('1.80 M', 0.2, COBALT, { align: 'c', y: 0.24, weight: 0.2 })], { wear: 0.02 }),
  (['n', 's'] as const).map((w) => PIT.paint(w, [0, 0], ['Q1', 'Q2', 'Q3', 'Q4'].map((q, i) => lettering(q, 0.9, '#e6b4a8', { align: 'c', x: w === 'n' ? 3.2 : -3.2, y: 7.2 - i * 1.7, weight: 0.2 })), { wear: 0.05 })),
  // four frames of light that shrink into the dark, one for every quarter
  ([[2.4, 4, '#ffd2b4'], [1.3, 2.6, '#ff9c96'], [0.7, 1.7, '#ee5fa0'], [0.35, 1.1, '#9a45c0']] as const).map(([flux, look, color], i) => {
    const y = 6.98 - i * 1.7;
    return [
      (['n', 's'] as const).map((w) => PIT.add({ kind: 'strip', on: w, w: 0.03, mat: BRONZE, lines: [[GAP.x0 + 0.01, y, GAP.x1 - 0.01, y]], glow: { flux, look, color } })),
      (['e', 'w'] as const).map((w) => PIT.add({ kind: 'strip', on: w, w: 0.03, mat: BRONZE, lines: [[GAP.z0 + 0.01, y, GAP.z1 - 0.01, y]], glow: { flux, look, color } })),
    ];
  }),
);

const VISUAL: VisualDef = {
  zones: [
    { min: [A.x0, 0, A.z0], max: [A.x1, A.height, A.z1] },
    { min: [B.x0, 0, GAP.z1], max: [B.x1, HB, B.z1] },
    { min: [B.x0, -9, GAP.z0], max: [B.x1, HB, GAP.z1] },
    { min: [B.x0, 0, B.z0], max: [B.x1, HB, GAP.z0] },
  ],
  // low, from the west: across the whole studio floor, along the boardroom table, onto the side of the lift. The sky is that of
  // the 'office' preset: its cool light keeps the plaster white and the city outside awake
  sun: { azimuth: -80, elevation: 14, intensity: 11, color: '#ffb266' },
  sky: 0.9,
  exposure: 1.12,
  volumetric: 0.3,
  grade: { contrast: 1.0, saturation: 1.0, adapt: 0.42, dust: 1, haze: { density: 0.3, color: '#a8a4a6' }, mist: { floor: -9, height: 3, density: 2, color: '#5a2a4a' } },
  arch: arch(STUDIO_ARCH, BOARD_ARCH),
  lights: [
    // nearly white on the pigments, so that pink stays pink; long washers, because cones draw clouds on a flat picture and hard
    // shadows of whatever stands in front of it (the fittings on the tracks are for the eye)
    { kind: 'rect', pos: [-0.4, 3.7, -11.7], dir: [0, -1.9, -2.3], right: [1, 0, 0], size: [11.6, 0.08], color: '#fff6ec', intensity: 42 },
    { kind: 'rect', pos: [5.1, 3.7, -9.4], dir: [1.9, -1.8, 0], right: [0, 0, 1], size: [8, 0.08], color: '#fff6ec', intensity: 28 },
    { kind: 'rect', pos: [-5.1, 3.7, -6.45], dir: [-1.9, -1.7, 0], right: [0, 0, 1], size: [2.8, 0.08], color: '#fff6ec', intensity: 24 },
    ...spotLights(southTrack, { intensity: 36, angle: 34, color: '#ffffff', profile: 'flood' }),
    // the plate
    { kind: 'spot', pos: [4.0, 3.85, -11.4], dir: [0, -1, -0.5], color: '#fff6ec', intensity: 90, angle: 34, penumbra: 0.7, profile: 'spot', beam: 0 },
    // what the coves throw across the ceiling: the last of it would be lost in their first metre
    ...([[-3.2, -5.0], [-1.0, -10.4], [1.4, -6.6], [3.7, -9.3]] as const).map(([x, z]): BakedLightDef => (
      { kind: 'spot', pos: [x, 0.4, z], dir: [0, 1, 0], color: '#ffffff', intensity: 16, angle: 76, penumbra: 1, profile: 'flood', beam: 0, radius: 0.5 })),
    // the umbrella on the paper background, the film light on the lay figure
    { kind: 'spot', pos: [-0.45, 3.7, -3.0], dir: [0, -2.1, 2.8], color: '#fff6ea', intensity: 34, angle: 34, penumbra: 1, profile: 'flood', beam: 0, radius: 0.4 },
    { kind: 'spot', pos: [-6.42, 1.9, -11.85], dir: [0.06, -0.42, -1], color: '#ffe0bc', intensity: 26, angle: 32, penumbra: 0.8, profile: 'spot', beam: 0.4, radius: 0.2 },
    // chandelier: the opal ring, and a pool on the table under it
    { kind: 'point', pos: [-4.2, 4.3, -16.7], color: '#ffcf9c', intensity: 26, radius: 0.35 },
    { kind: 'point', pos: [-2.4, 4.3, -17.1], color: '#ffcf9c', intensity: 26, radius: 0.35 },
    { kind: 'spot', pos: [-3.4, 5.5, -16.9], dir: [0, -1, 0], color: '#ffdcb0', intensity: 190, angle: 24, penumbra: 0.8, profile: 'spot', beam: 0 },
    // what there is to mind
    { kind: 'spot', pos: [-6.1, 3.9, -22.3], dir: [-1.9, -1.7, 0], color: '#ffe0bc', intensity: 30, angle: 24, penumbra: 0.8, profile: 'flood', beam: 0 },
    // the best angle in the building
    { kind: 'spot', pos: [6.4, 5.54, -16.6], dir: [0.28, -1, 0.42], color: '#ffe6c8', intensity: 260, angle: 17, penumbra: 0.35, profile: 'par', beam: 1 },
    { kind: 'spot', pos: [2.4, 5.54, -16.4], dir: [0, -1, 0], color: '#ffdcb0', intensity: 120, angle: 20, penumbra: 0.7, profile: 'spot', beam: 0.4 },
    // lounge
    ...[-4.8, 4.8].map((x): BakedLightDef => ({ kind: 'spot', pos: [x, 3.2, -27.2], dir: [0, -1, 0.05], color: '#ffe4c4', intensity: 26, angle: 46, penumbra: 0.9, profile: 'flood', beam: 0 })),
    ...[-4.8, 4.8].map((x): BakedLightDef => ({ kind: 'point', pos: [x, 3.0, -27.2], color: '#ffd3a0', intensity: 9, radius: 0.3 })),
    ...Array.from({ length: 13 }, (_, i): BakedLightDef => {
      const a = ((-27 + i * 19.5) * Math.PI) / 180;
      return { kind: 'point', pos: [r4(HALO * Math.cos(a)), r4(1.77 + HALO * Math.sin(a)), B.z0 + 0.45], color: '#ffd9b0', intensity: 1.7, radius: 0.2 };
    }),
    ...spotLights(ringTrack, { intensity: 72, angle: 26, color: '#ffe2c0', profile: 'flood' }),
    { kind: 'spot', pos: [6.6, 5.54, -28.4], dir: [0.4, -1, 0], color: '#ffd9ac', intensity: 90, angle: 24, penumbra: 0.7, profile: 'spot', beam: 0 },
  ],
};

export const level: LevelDef = {
  id: 'sc-108',
  order: 8,
  ticket: 'SC-108',
  title: { en: 'Perspective Alignment', ko: '관점 정렬' },
  objective: {
    en: 'Get everyone aligned — literally — and take the NEXT SPRINT elevator.',
    ko: '모두의 관점을 (말 그대로) 정렬하고 NEXT SPRINT 엘리베이터를 타세요.',
  },
  spawn: { pos: [0, 0, -1.0], yaw: 0 },
  lighting: 'office',
  parSeconds: 80,
  killY: -11,
  solids,
  props: [assets, die],
  elements: [
    // ── Studio
    { type: 'illusion', id: 'i1', viewpoint: V1, reward: mvp, pieces: 28, scatter: [0.28, 0.9], signal: 'aligned' },
    plate('p1', 'approved', 4.0, -12.65, 450, { size: [3.0, 2.6] }),
    doorFor(A, A.doors![0], { id: 'd1', requires: ['approved'], latch: true }),
    { type: 'sign', pos: [0.15, 3.15, -13.98], rotY: 0, size: [3.6, 0.7], text: { en: '[pink]BRAND & DESIGN', ko: '[pink]브랜드 & 디자인' }, style: 'neon', finish: 'open', tint: '#ffa3da' },
    { ...wallSign(A, 'w', -6.2, 2.05, [1.5, 1.05], {
      en: '[purple]ALIGNMENT 101\nStand on the eye.\nLook at the mess.\nAgree with it.',
      ko: '[purple]정렬 기초\n눈 표시 위에 서세요.\n저 난장판을 보세요.\n동의하세요.',
    }, 'memo'), finish: 'letter', tint: '#f2dc8c' },
    { type: 'sign', pos: [0.6, 1.62, -13.88], rotY: 0, size: [2.3, 1.34], text: { en: 'MOOD BOARD\nQ3: "Bold, yet humble.\nBig, yet small.\nDepends where you stand."', ko: '무드보드\n3분기: "대담하지만 겸손하게.\n크지만 작게.\n어디서 보느냐에 따라."' }, style: 'memo', finish: 'form', tint: '#f6efde' },
    { ...wallSign(A, 'n', 4.02, 2.72, [1.8, 0.4], { en: 'BRAND APPROVAL', ko: '브랜드 승인' }, 'label'), finish: 'enamel', tint: COBALT },
    { type: 'sign', pos: [6.92, 2.24, -3.14], rotY: -90, size: [0.9, 0.62], text: { en: 'SC-108\nPerspective Alignment', ko: 'SC-108\n관점 정렬' }, style: 'ticket' },
    { type: 'sign', pos: [6.92, 2.18, -4.1], rotY: -90, size: [0.9, 0.62], text: { en: '[green]SC-042\nMake logo bigger', ko: '[green]SC-042\n로고 더 크게' }, style: 'ticket' },
    { type: 'sign', pos: [6.92, 1.54, -3.55], rotY: -90, size: [0.8, 0.55], text: { en: '[amber]SC-043\nMake logo smaller', ko: '[amber]SC-043\n로고 더 작게' }, style: 'ticket' },
    { type: 'hint', pos: [0, 1, -1.6], size: [6, 2, 3], text: { en: 'Some things only add up from the right spot. Find the eye on the floor.', ko: '어떤 건 딱 맞는 자리에서만 맞아떨어져요. 바닥의 눈 표시를 찾아보세요.' } },
    { type: 'light', pos: [4.4, 3.3, -4.2], color: '#ffd2a0', intensity: 7, distance: 8 },
    { type: 'light', pos: [1.0, 3.4, -10.5], color: '#ffb6d9', intensity: 7, distance: 9 },
    ...STUDIO_DECOR,

    // ── Boardroom
    { type: 'illusion', id: 'i2', viewpoint: V2, reward: bridge, pieces: 30, scatter: [0.3, 0.9], signal: 'bridged' },
    {
      type: 'field', id: 'vestibule',
      pos: [0, (VEST_FIELD_Y0 + VEST_H) / 2, GLASS_Z], size: [2 * VEST_HW, VEST_H - VEST_FIELD_Y0, 0.1],
    },
    {
      type: 'field', id: 'gapgate',
      pos: [0, (VEST_FIELD_Y0 + VEST_H) / 2, NEAR_Z], size: [2 * NEAR_HW, VEST_H - VEST_FIELD_Y0, 0.1],
    },
    { type: 'sign', pos: [7.855, 3.95, -15.1], rotY: -90, size: [1.7, 0.85], text: { en: '↓ BEST ANGLE IN THE BUILDING', ko: '↓ 이 건물 최고의 각도' }, style: 'arrow', finish: 'enamel', tint: '#d8418f' },
    { type: 'sign', pos: [6.58, 1.12, -15.1], rotY: -90, size: [1.1, 0.5], text: { en: 'PHOTOGRAPHY ONLY\nNo climbing (unless\nyou bring a box)', ko: '촬영 전용\n올라가지 마세요\n(상자가 있으면 예외)' }, style: 'memo' },
    wallSign(B, 'w', (GAP.z0 + GAP.z1) / 2, 2.2, [1.3, 1.0], {
      en: 'MIND THE GAP\n(in requirements)',
      ko: '틈 조심\n(요구사항의 틈)',
    }, 'poster'),
    { type: 'sign', pos: [0, SIGN_Y, GLASS_Z + 0.05], rotY: 0, size: [2.1, 0.46], text: { en: '[amber]EXECUTIVE LOUNGE', ko: '[amber]임원 라운지' }, style: 'neon' },
    { type: 'sign', pos: [0, 2.84, GLASS_Z + 0.05], rotY: 0, size: [1.8, 0.24], text: { en: 'NO DELIVERABLES BEYOND THIS POINT', ko: '이 너머로 산출물 반입 금지' }, style: 'label', finish: 'brass', tint: '#c9a46c' },
    { type: 'sign', pos: [0, SIGN_Y, GLASS_Z - 0.03], rotY: 180, size: [2.0, 0.42], text: { en: 'YOU ARE NOW ALIGNED', ko: '정렬이 완료되었습니다' }, style: 'label', finish: 'brass', tint: '#c9a46c' },
    { type: 'sign', pos: [0, 2.84, GLASS_Z - 0.03], rotY: 180, size: [1.8, 0.24], text: { en: 'THIS SIDE IS ALSO THE RIGHT SIDE', ko: '이쪽도 맞는 쪽입니다' }, style: 'label', finish: 'enamel', tint: '#a8406a' },
    { type: 'sign', pos: [-1.55, 1.62, -14.22], rotY: 180, size: [2.6, 1.4], text: { en: 'Q4 BRAND REFRESH\nIt all comes together\nfrom the right angle.', ko: '4분기 브랜드 리프레시\n제대로 된 각도에서 보면\n다 맞아떨어집니다.' }, style: 'poster', finish: 'brass' },
    { type: 'hint', pos: [-4.5, 1, -15.4], size: [2.4, 2, 1.6], text: { en: 'Those shards over the gap want to be seen from somewhere higher.', ko: '틈 위의 파편들은 더 높은 곳에서 봐 주길 원해요.' } },
    { type: 'light', pos: [-3.4, 4.6, -17.0], color: '#ffc58a', intensity: 10, distance: 12 },
    { type: 'light', pos: [5.6, 4.2, -17.4], color: '#ffd9b8', intensity: 8, distance: 10 },
    { type: 'light', pos: [0, 4.2, -28.4], color: '#ffe0b0', intensity: 9, distance: 10 },
    exitAt(0, -29.95, 's'),
    ...BOARD_DECOR,
    ...GLASS_DECOR,
    ...LOUNGE_DECOR,
  ],
  visual: VISUAL,
};

export const solution: SolveStep[] = [
  { op: 'expect', signal: 'aligned', value: false },
  { op: 'shot', name: '01-arrival' },
  // ── Studio: stand on the eye, look at the fragments → a real MVP box.
  { op: 'look', yaw: 60, pitch: -8 },
  { op: 'shot', name: '02-shards-from-spawn' },
  { op: 'walkTo', to: [V1[0], V1[2]], tol: 0.1 },
  { op: 'lookAt', target: mvp.pos },
  { op: 'shot', name: '03-aligned' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'aligned', value: true },
  { op: 'expect', signal: 'approved', value: false },
  // Pick it up from ~1.3 m and enlarge it onto Brand Approval (300 kg).
  { op: 'walkTo', to: [mvp.pos[0] - 0.55, mvp.pos[2] + 1.05], tol: 0.08 },
  { op: 'lookAt', target: mvp.pos },
  { op: 'grab', expect: 'mvp' },
  { op: 'shot', name: '04-mvp-held-near' },
  { op: 'lookAt', target: [4.2, 1.6, -14] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 4.0 },
  { op: 'shot', name: '05-mvp-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 80 },
  { op: 'expect', signal: 'approved', value: true },
  // ── Boardroom
  { op: 'walkTo', to: [-4.5, -13.2] },
  { op: 'walkTo', to: [-4.5, -15.2] },
  { op: 'look', yaw: -60, pitch: 2 },
  { op: 'shot', name: '06-boardroom' },
  { op: 'expect', signal: 'bridged', value: false },
  // Grab the Brand Assets box and make it a ~0.8 m step against the platform.
  { op: 'walkTo', to: [2.4, -15.65], tol: 0.08 },
  { op: 'lookAt', target: assets.pos },
  { op: 'grab', expect: 'assets' },
  { op: 'walkTo', to: [3.4, -15.1], tol: 0.08 },
  { op: 'lookAt', target: [6.15, 0.45, -15.1] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 1.45, heldScaleMax: 2.25 },
  { op: 'shot', name: '07-step-held' },
  { op: 'drop' },
  { op: 'wait', steps: 40 },
  // Climb: box, then platform.
  { op: 'walkTo', to: [V2[0], V2[2]], tol: 0.12, jump: true, maxSteps: 600 },
  { op: 'lookAt', target: bridge.pos },
  { op: 'shot', name: '09-bridge-aligned' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'bridged', value: true },
  { op: 'shot', name: '10-bridge-real' },
  // Down, across the ruler, into the lounge.
  { op: 'walkTo', to: [4.0, -17.0] },
  { op: 'walkTo', to: [0, -18.6] },
  { op: 'look', yaw: 0, pitch: -10 },
  { op: 'shot', name: '11-crossing' },
  { op: 'walkTo', to: [0, -22.3], tol: 0.15 },
  { op: 'walkTo', to: [0, -25.6], tol: 0.15 },
  { op: 'walkTo', to: [0, -27.2], tol: 0.2 },
  { op: 'walkTo', to: [0, -30.2], tol: 0.2 },
];
