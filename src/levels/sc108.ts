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
 * Set dressing: every furniture box keeps its collider but is drawn by a decor model fitted to it
 * (see `dressAs`); extra decor is visual only and stays out of walk lines, the MVP's flight to Brand
 * Approval, both illusion sightlines (eye → shards) and the bridge's landing slots.
 */
import type { DecorDef, DecorKind, LevelDef, PropDef, SolidDef, SolveStep, Txt, Vec3 } from '../types';
import {
  againstWall, box, boxFromTo, decor, deskSet, doorFor, exitAt, onFloor, plate, prop, room, wall, wallDecor, wallSign, type RoomSpec,
} from './builders';

const NC = { collide: false } as const;

// ───────────────────────────── furniture → decor ─────────────────────────────

/** Decor drawn in place of hidden furniture boxes (collected while the solids list is built). */
const furniture: DecorDef[] = [];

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

interface FitOpts {
  rotY?: number;
  variant?: number;
  color?: string;
  label?: Txt;
  /** Nudge the fitted box: e.g. pull it off a wall it touches, or let foliage grow taller. */
  adj?: Partial<Record<'x0' | 'x1' | 'y0' | 'y1' | 'z0' | 'z1', number>>;
}

/** A decor fitted to a world AABB (rotY multiple of 90°: the extents are swapped into the model frame). */
function fitted(kind: DecorKind, b: Bounds, o: FitOpts = {}): DecorDef {
  const a = o.adj ?? {};
  const min: Vec3 = [b.min[0] + (a.x0 ?? 0), b.min[1] + (a.y0 ?? 0), b.min[2] + (a.z0 ?? 0)];
  const max: Vec3 = [b.max[0] + (a.x1 ?? 0), b.max[1] + (a.y1 ?? 0), b.max[2] + (a.z1 ?? 0)];
  const rot = o.rotY ?? 0;
  const side = Math.abs(Math.round(rot / 90)) % 2 === 1;
  const ex = max[0] - min[0], ey = max[1] - min[1], ez = max[2] - min[2];
  return decor(kind, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], {
    size: side ? [ez, ey, ex] : [ex, ey, ez], rotY: rot, variant: o.variant, color: o.color, label: o.label, onFloor: false,
  });
}

/** Keep the colliders of a furniture cluster (hidden), drop its visual-only parts. */
function hide(parts: SolidDef[]): SolidDef[] {
  return parts.filter((s) => s.collide !== false).map((s) => ({ ...s, visible: false }));
}

/** Hide a furniture cluster and draw one `kind` fitted to its bounds instead. */
function dressAs(parts: SolidDef[], kind: DecorKind, o: FitOpts = {}): SolidDef[] {
  furniture.push(fitted(kind, bounds(parts), o));
  return hide(parts);
}

/** Hide a seat + backrest pair and draw a (slightly roomier) office chair on its footprint. */
function chairAt(parts: SolidDef[], rotY: number, variant: number): SolidDef[] {
  const b = bounds(parts);
  furniture.push(decor('officeChair', [(b.min[0] + b.max[0]) / 2, 0, (b.min[2] + b.max[2]) / 2], { size: [0.6, 1.0, 0.6], rotY, variant }));
  return hide(parts);
}

// ───────────────────────────── furniture clusters ─────────────────────────────

/**
 * Drafting / work desk (solid pedestal, hidden) drawn as a decor desk with chair and lamp, plus a
 * tilted drafting board or a pair of monitors. The sitter is on the south side, facing north.
 */
function studioDesk(x: number, z: number, w: number, d: number, kind: 'draft' | 'screen', v: number, label?: Txt): SolidDef[] {
  const body = [
    box([x, 0.73, z], [w, 0.05, d], 'wood'),
    box([x, 0.355, z], [w - 0.1, 0.71, d - 0.1], 'trim'),
  ];
  const b = bounds(body);
  const top = b.max[1];
  furniture.push(fitted('desk', b, { variant: v }));
  const set = deskSet(x, z, { floorY: top - 0.75, variant: v, monitors: 2, width: w, label });
  for (const it of set.slice(1)) {
    if (it.kind === 'officeChair') it.pos[1] = it.size[1] / 2; // chair on the real floor
    if (kind === 'draft' && (it.kind === 'monitor' || it.kind === 'deskClutter')) continue;
    furniture.push(it);
  }
  if (kind === 'screen') return hide(body);
  // drafting: paper by the board, the board itself stays a (visual-only) tilted blueprint panel
  furniture.push(decor('paperStack', [x - w / 2 + 0.2, top, z + d / 2 - 0.2], { rotY: 14 + v * 9, variant: v, onFloor: true }));
  return [...hide(body), box([x, 0.9, z - d / 2 + 0.25], [w * 0.62, 0.03, 0.5], 'blueprint', { ...NC, rot: [-25, 0, 0] })];
}

function plant(x: number, z: number, h = 1.4, w = 0.6): SolidDef[] {
  return [
    box([x, 0.22, z], [w * 0.75, 0.44, w * 0.75], 'trim'),
    box([x, 0.44 + (h - 0.44) / 2, z], [w, h - 0.44, w], 'grass', NC),
  ];
}

function sofa(x: number, z: number, w: number, facing: 'n' | 's'): SolidDef[] {
  const s = facing === 'n' ? 1 : -1; // backrest on the side away from the facing direction
  return [
    box([x, 0.22, z], [w, 0.44, 0.9], 'carpetDark'),
    box([x, 0.62, z + s * 0.36], [w, 0.5, 0.18], 'carpetDark'),
    box([x - w / 2 + 0.09, 0.52, z], [0.18, 0.3, 0.9], 'carpetDark'),
    box([x + w / 2 - 0.09, 0.52, z], [0.18, 0.3, 0.9], 'carpetDark'),
  ];
}

/** Fake outdoors behind a window in a wall running along Z (west/east walls). */
const skyZ = (x: number, z: number, w: number, y: number, h: number): SolidDef =>
  box([x, y, z], [0.05, h, w], 'skyWindow', NC);
/** …and along X (north/south walls). */
const skyX = (x: number, z: number, w: number, y: number, h: number): SolidDef =>
  box([x, y, z], [w, h, 0.05], 'skyWindow', NC);

// ───────────────────────────── layout ─────────────────────────────

/** Brand Studio (spawn). */
const A: RoomSpec = {
  x0: -7, z0: -14, x1: 7, z1: 0, height: 4.0, floor: 'wood', wall: 'wall', wallBySide: { n: 'wallAccent' },
  doors: [{ side: 'n', at: -4.5, width: 1.6, height: 2.6 }],
  windows: [
    { side: 'w', at: -3.2, width: 3.2, height: 2.0, sill: 0.8 },
    { side: 'w', at: -9.6, width: 3.2, height: 2.0, sill: 0.8 },
  ],
};

/** Boardroom + executive lounge (double height), split by the scope gap. */
const HB = 6;
const B: RoomSpec = {
  x0: -8, z0: -31, x1: 8, z1: -14.2, height: HB, floor: false, wall: 'wall', omit: ['s'],
  wallBySide: { n: 'wallAccent' },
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

/**
 * Boardroom floor with the scope gap (hand-built instead of builders.pit so both edges get a slot
 * for the bridge): 0.3 m slabs, slot floors 0.28 m down, shaft walls, a void bottom, hazard edges.
 */
function gapFloor(): SolidDef[] {
  const out: SolidDef[] = [];
  const T = 0.3, D = 9, W = 0.2;
  const X0 = -8.2, X1 = 8.2, ZS = -14.2, ZN = -31.2;
  const { hw, len, depth } = SLOT;
  const slab = (x0: number, z0: number, x1: number, z1: number) => out.push(boxFromTo([x0, -T, z0], [x1, 0, z1], 'carpetDark'));
  // south (near) side
  slab(X0, GAP.z1, -hw, ZS); slab(hw, GAP.z1, X1, ZS); slab(-hw, GAP.z1 + len, hw, ZS);
  out.push(boxFromTo([-hw, -0.65, GAP.z1], [hw, -depth, GAP.z1 + len], 'wood'));
  // north (lounge) side
  slab(X0, ZN, -hw, GAP.z0); slab(hw, ZN, X1, GAP.z0); slab(-hw, ZN, hw, GAP.z0 - len);
  out.push(boxFromTo([-hw, -0.65, GAP.z0 - len], [hw, -depth, GAP.z0], 'wood'));
  // shaft walls (lower under the slots) and the void
  for (const [za, zb] of [[GAP.z1, GAP.z1 + W], [GAP.z0 - W, GAP.z0]]) {
    out.push(boxFromTo([GAP.x0 - W, -D, za], [-hw, -T, zb], 'concrete'));
    out.push(boxFromTo([hw, -D, za], [GAP.x1 + W, -T, zb], 'concrete'));
    out.push(boxFromTo([-hw, -D, za], [hw, -0.65, zb], 'concrete'));
  }
  out.push(boxFromTo([GAP.x0 - W, -D, GAP.z0], [GAP.x0, -T, GAP.z1], 'concrete'));
  out.push(boxFromTo([GAP.x1, -D, GAP.z0], [GAP.x1 + W, -T, GAP.z1], 'concrete'));
  // edge of the floor slab under the side walls (closes the slits between wall and shaft)
  out.push(boxFromTo([GAP.x0 - W, -T, GAP.z0], [GAP.x0, 0, GAP.z1], 'concrete', NC));
  out.push(boxFromTo([GAP.x1, -T, GAP.z0], [GAP.x1 + W, 0, GAP.z1], 'concrete', NC));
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

// near glass line (see NEAR_Z): full-height glass, one doorway, mullions, a handrail (decor)
const nearGlass = (): SolidDef[] => [
  ...wall([-8, NEAR_Z], [8, NEAR_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 2 * NEAR_HW, height: VEST_H }] }),
  ...[-6.5, -4.5, -2.5, -NEAR_HW, NEAR_HW, 2.5, 4.5, 6.5].map((x) => box([x, HB / 2, NEAR_Z], [0.06, HB, 0.07], 'metal', NC)),
  box([0, VEST_H + 0.03, NEAR_Z], [2 * NEAR_HW, 0.06, 0.07], 'metal', NC),
  boxFromTo([-8, 1.0, NEAR_Z + 0.02], [-NEAR_HW - 0.03, 1.06, NEAR_Z + 0.1], 'wood', NC),
  boxFromTo([NEAR_HW + 0.03, 1.0, NEAR_Z + 0.02], [8, 1.06, NEAR_Z + 0.1], 'wood', NC),
];

const solids: SolidDef[] = [
  // ── Brand Studio
  ...room(A),
  skyZ(-7.5, -3.2, 3.8, 1.8, 2.6), skyZ(-7.5, -9.6, 3.8, 1.8, 2.6),
  // window mullions
  box([-7.02, 1.8, -3.2], [0.04, 2.0, 0.06], 'trim', NC), box([-7.02, 1.8, -9.6], [0.04, 2.0, 0.06], 'trim', NC),
  // drafting desks (east), screen desks (centre-south), mood board wall (east), sofa + rug (SW)
  ...studioDesk(4.6, -3.0, 1.6, 0.9, 'draft', 0),
  ...studioDesk(4.6, -5.6, 1.6, 0.9, 'draft', 1),
  ...studioDesk(2.5, -2.4, 1.6, 0.9, 'screen', 2, { en: 'logo_FINAL_v48.psd\n(do not open)', ko: '로고_최종_v48.psd\n(열지 마시오)' }),
  box([6.96, 1.9, -4.4], [0.06, 1.4, 3.6], 'cork'),
  ...dressAs(sofa(-4.4, -0.62, 2.2, 'n'), 'sofa', { rotY: 180, color: '#d49a2f' }),
  ...dressAs([box([-4.4, 0.2, -2.0], [1.2, 0.4, 0.6], 'wood')], 'coffeeTable', { variant: 0 }),
  ...dressAs(plant(-6.5, -0.6, 1.6), 'tallPlant', { variant: 0, adj: { y1: 0.15 } }),
  ...dressAs(plant(6.5, -13.4, 1.5), 'tallPlant', { variant: 1, adj: { y1: 0.1 } }),
  ...dressAs(plant(-6.5, -6.4, 1.1, 0.5), 'plant', { variant: 3 }),
  // flat-file cabinet (plan chest)
  ...dressAs([box([6.6, 0.45, -9.6], [0.5, 0.9, 1.4], 'wood')], 'filingCabinet', { rotY: -90, variant: 2 }),
  // easel with a giant mood board (north-east)
  box([0.6, 1.6, -13.94], [2.6, 1.6, 0.08], 'whiteboard'),
  // ── Boardroom + lounge
  ...room(B),
  // B omits its south wall (the studio's north wall), but B is 2 m taller and 1.6 m wider than the
  // studio: close the two corner strips (floor to ceiling) and the band above the studio's ceiling.
  boxFromTo([B.x0 - 0.2, 0, B.z1], [A.x0 - 0.2, HB, B.z1 + 0.2], 'wall'),
  boxFromTo([A.x1 + 0.2, 0, B.z1], [B.x1 + 0.2, HB, B.z1 + 0.2], 'wall'),
  boxFromTo([A.x0 - 0.2, A.height, B.z1 - 0.02], [A.x1 + 0.2, HB, B.z1 + 0.2], 'wall'),
  ...gapFloor(),
  skyZ(-8.5, -17.0, 4.2, 2.6, 4.2), skyZ(-8.5, -28.6, 3.6, 2.6, 4.2),
  skyX(-4.6, -31.5, 3.8, 2.5, 4.0), skyX(4.6, -31.5, 3.8, 2.5, 4.0),
  ...nearGlass(),
  // lounge glass line + vestibule (front opening 2.6 m tall, glass transom above), mullions
  ...wall([-8, GLASS_Z], [8, GLASS_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 2 * VEST_HW, height: 2.6 }] }),
  ...wall([-VEST_HW, GLASS_Z], [-VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04 }),
  ...wall([VEST_HW, GLASS_Z], [VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04 }),
  ...wall([-VEST_HW, LOUNGE_Z], [VEST_HW, LOUNGE_Z], { height: HB, material: 'glass', thickness: 0.04, openings: [{ at: 0, width: 1.6, height: 2.6 }] }),
  ...[-6.5, -4.5, -2.5, -VEST_HW, VEST_HW, 2.5, 4.5, 6.5].map((x) => box([x, HB / 2, GLASS_Z], [0.06, HB, 0.07], 'metal', NC)),
  ...[-VEST_HW, -0.82, 0.82, VEST_HW].map((x) => box([x, HB / 2, LOUNGE_Z], [0.06, HB, 0.07], 'metal', NC)),
  box([0, 2.63, GLASS_Z], [2 * VEST_HW, 0.06, 0.07], 'metal', NC),
  box([0, 2.63, LOUNGE_Z], [2 * VEST_HW, 0.06, 0.07], 'metal', NC),
  // photographer's platform (scaffold block), hazard nosing, tripod + camera (visual), softbox
  boxFromTo([PLAT.x0, 0, PLAT.z0], [PLAT.x1, PLAT.top, PLAT.z1], 'metal'),
  boxFromTo([PLAT.x0 - 0.01, PLAT.top - 0.1, PLAT.z0 - 0.01], [PLAT.x1, PLAT.top + 0.004, PLAT.z0 + 0.06], 'hazard', NC),
  boxFromTo([PLAT.x0 - 0.01, PLAT.top - 0.1, PLAT.z0], [PLAT.x0 + 0.06, PLAT.top + 0.004, PLAT.z1], 'hazard', NC),
  box([7.75, PLAT.top + 0.6, -14.45], [0.04, 1.2, 0.04], 'trim', NC),
  box([7.75, PLAT.top + 1.25, -14.45], [0.22, 0.14, 0.3], 'trim', NC),
  box([5.6, 1.1, -14.6], [0.04, 2.2, 0.04], 'trim', NC),
  box([5.6, 2.3, -14.62], [0.8, 0.6, 0.12], 'lightPanel', NC),
  // boardroom table + chairs (far from the platform), presentation screen
  ...dressAs([
    box([-3.4, 0.74, -16.9], [4.2, 0.06, 1.3], 'wood'),
    box([-3.4, 0.36, -16.9], [3.6, 0.7, 0.5], 'trim'),
  ], 'meetingTable', { variant: 1, adj: { y0: -0.01 } }),
  ...[-4.9, -3.4, -1.9].flatMap((x, i) => [
    ...chairAt([box([x, 0.24, -15.85], [0.5, 0.48, 0.5], 'carpetDark'), box([x, 0.62, -15.62], [0.5, 0.5, 0.06], 'carpetDark')], 180 + (i - 1) * 7, 1),
    ...chairAt([box([x, 0.24, -17.95], [0.5, 0.48, 0.5], 'carpetDark'), box([x, 0.62, -18.18], [0.5, 0.5, 0.06], 'carpetDark')], (1 - i) * 6, 1),
  ]),
  ...dressAs(plant(-7.4, -19.0, 1.7, 0.6), 'tallPlant', { variant: 2, adj: { y1: 0.15 } }),
  ...dressAs(plant(0.9, -14.75, 1.2, 0.5), 'plant', { variant: 0 }),
  // lounge: sofas, plants (the "corner office" rug is decor)
  ...dressAs(sofa(-4.8, -27.7, 2.4, 's'), 'sofa', { variant: 1, color: '#2f4a63' }),
  ...dressAs(sofa(4.8, -27.7, 2.4, 's'), 'sofa', { variant: 1, color: '#2f4a63' }),
  ...dressAs(plant(-7.4, -30.4, 1.9, 0.7), 'tallPlant', { variant: 0, adj: { y1: 0.1 } }),
  ...dressAs(plant(7.4, -30.4, 1.9, 0.7), 'tallPlant', { variant: 3, adj: { y1: 0.1 } }),
];

// ───────────────────────────── set dressing (visual only) ─────────────────────────────

const LOUNGE = { ...B, z1: GLASS_Z };
const dressing: DecorDef[] = [
  // ── Brand Studio
  // rugs: the lounge corner and the big one under the shard cloud (flat: never in a sightline)
  onFloor('rug', -4.4, -1.7, 0, { size: [3.2, 0.012, 2.2], variant: 1 }),
  onFloor('rug', -0.6, -7.4, 0, { size: [6.0, 0.012, 3.4], variant: 3 }), // soft circles: calm under the shards
  // lounge corner: armchair by the window, a reading lamp, a laptop left on the coffee table
  onFloor('armchair', -6.2, -2.3, 0, { rotY: 90, variant: 0, color: '#2a7c78' }),
  onFloor('floorLamp', -2.95, -0.42, 0, { variant: 0 }),
  decor('laptop', [-4.78, 0.4, -2.02], { rotY: 168, onFloor: true, label: { en: 'Moodboard_v12', ko: '무드보드_v12' } }),
  wallDecor(A, 's', 'pictureFrame', -4.4, 1.85, { size: [1.3, 0.85, 0.04], variant: 3, label: { en: 'BRAND VALUES: BOLD · HUMBLE · BOTH', ko: '브랜드 가치: 대담 · 겸손 · 둘 다' } }),
  // south wall: design library, coffee bar, plotter
  againstWall(A, 's', 'bookshelf', 1.4, { variant: 1 }),
  againstWall(A, 's', 'bookshelf', 2.35, { variant: 3 }),
  againstWall(A, 's', 'counter', 4.05, { size: [1.8, 0.92, 0.6], variant: 0, color: '#2a7c78' }),
  decor('coffeeMachine', [3.5, 0.92, -0.33], { rotY: 180, onFloor: true }),
  againstWall(A, 's', 'printer', 5.95, { size: [0.9, 1.15, 0.62], variant: 1 }),
  // desks: bins, warm pendants over the work tables
  onFloor('trashBin', 3.55, -1.7, 0, { size: [0.3, 0.46, 0.3], variant: 0 }),
  onFloor('trashBin', 5.55, -4.2, 0, { size: [0.3, 0.46, 0.3], variant: 1 }),
  decor('pendantLamp', [4.6, 3.55, -3.0], { size: [0.42, 0.9, 0.42], variant: 1, color: '#e3a93a' }),
  decor('pendantLamp', [4.6, 3.55, -5.6], { size: [0.42, 0.9, 0.42], variant: 1, color: '#e3a93a' }),
  decor('pendantLamp', [2.5, 3.55, -2.4], { size: [0.42, 0.9, 0.42], variant: 1, color: '#e3a93a' }),
  // plan chest: rolled prints and a cactus-grade plant
  decor('paperStack', [6.6, 0.9, -10.0], { rotY: 80, variant: 1, onFloor: true }),
  decor('plant', [6.6, 0.9, -9.05], { size: [0.3, 0.42, 0.3], variant: 2, onFloor: true }),
  // north wall: the logo's journey, a clock over the door, the reading lamp moved into the corner
  wallDecor(A, 'n', 'pictureFrame', -3.15, 1.75, { size: [0.62, 0.8, 0.04], variant: 0, label: { en: 'LOGO v1', ko: '로고 v1' } }),
  wallDecor(A, 'n', 'pictureFrame', -2.25, 1.75, { size: [0.62, 0.8, 0.04], variant: 1, label: { en: 'LOGO v47 (FINAL)', ko: '로고 v47 (최종)' } }),
  wallDecor(A, 'n', 'pictureFrame', -1.35, 1.75, { size: [0.62, 0.8, 0.04], variant: 2, label: { en: 'LOGO v48 (FINAL FINAL)', ko: '로고 v48 (진짜 최종)' } }),
  wallDecor(A, 'n', 'wallClock', -4.5, 3.2, { size: [0.42, 0.42, 0.06] }),
  onFloor('floorLamp', -6.4, -13.35, 0, { size: [0.46, 1.8, 0.46] }),
  // west windows: blinds pulled up for the golden hour
  wallDecor(A, 'w', 'blinds', -3.2, 2.52, { size: [3.2, 0.56, 0.07], variant: 0 }),
  wallDecor(A, 'w', 'blinds', -9.6, 2.52, { size: [3.2, 0.56, 0.07], variant: 0 }),

  // ── Boardroom
  decor('pendantLamp', [-4.8, HB - 1.2, -16.9], { size: [0.5, 2.4, 0.5], variant: 0 }),
  decor('pendantLamp', [-3.4, HB - 1.2, -16.9], { size: [0.5, 2.4, 0.5], variant: 0 }),
  decor('pendantLamp', [-2.0, HB - 1.2, -16.9], { size: [0.5, 2.4, 0.5], variant: 0 }),
  againstWall(B, 'w', 'counter', -17.0, { size: [3.0, 0.75, 0.5], variant: 0, color: '#26364d' }),
  decor('coffeeMachine', [-7.73, 0.75, -15.95], { rotY: 90, onFloor: true }),
  decor('tvScreen', [-6.35, 0, -16.9], {
    size: [1.3, 1.6, 0.6], rotY: 90, onFloor: true,
    label: { en: 'Q4 BRAND REFRESH\nslide 1 of 212', ko: '4분기 브랜드 리프레시\n슬라이드 1 / 212' },
  }),
  wallDecor(B, 'e', 'wallClock', -18.3, 2.7, { size: [0.45, 0.45, 0.06], variant: 1 }),
  wallDecor(B, 'w', 'blinds', -17.0, 4.1, { size: [3.6, 0.6, 0.07], variant: 2 }),

  // ── Executive lounge
  onFloor('rug', 0, -28.6, 0, { size: [5.0, 0.012, 3.6], variant: 0 }),
  onFloor('coffeeTable', -4.8, -26.5, 0, { size: [1.1, 0.42, 0.6], variant: 1 }),
  onFloor('coffeeTable', 4.8, -26.5, 0, { size: [1.1, 0.42, 0.6], variant: 1 }),
  onFloor('floorLamp', -6.45, -27.95, 0, { variant: 0 }),
  onFloor('floorLamp', 6.45, -27.95, 0, { variant: 0 }),
  onFloor('armchair', -6.9, -26.0, 0, { rotY: 90, variant: 1, color: '#8c5a3c' }),
  onFloor('armchair', 6.9, -26.0, 0, { rotY: -90, variant: 1, color: '#8c5a3c' }),
  againstWall(LOUNGE, 'e', 'counter', -28.3, { size: [2.0, 0.92, 0.62], variant: 0, color: '#1d2024' }),
  decor('coffeeMachine', [7.67, 0.92, -28.9], { rotY: -90, onFloor: true }),
  wallDecor(LOUNGE, 'e', 'pictureFrame', -28.3, 2.25, { size: [1.2, 0.85, 0.04], variant: 2, label: { en: 'VISION 2030 (blurry)', ko: '비전 2030 (흐릿함)' } }),
  wallDecor(LOUNGE, 'n', 'pictureFrame', -2.3, 2.0, { size: [0.7, 0.9, 0.04], variant: 0, label: { en: 'Q3 OKR: VIBES ↑', ko: '3분기 OKR: 분위기 ↑' } }),
  wallDecor(LOUNGE, 'n', 'pictureFrame', 2.3, 2.0, { size: [0.7, 0.9, 0.04], variant: 1, label: { en: 'Q4 OKR: VIBES ↑↑', ko: '4분기 OKR: 분위기 ↑↑' } }),
  wallDecor(LOUNGE, 'n', 'wallClock', -2.3, 3.2, { size: [0.45, 0.45, 0.06], variant: 2 }),
  wallDecor(LOUNGE, 'n', 'blinds', -4.6, 3.92, { size: [3.2, 0.56, 0.07], variant: 2 }),
  wallDecor(LOUNGE, 'n', 'blinds', 4.6, 3.92, { size: [3.2, 0.56, 0.07], variant: 2 }),
  wallDecor(LOUNGE, 'w', 'blinds', -28.6, 4.1, { size: [3.0, 0.6, 0.07], variant: 2 }),
];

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
  lighting: 'evening',
  parSeconds: 80,
  killY: -11,
  solids,
  props: [assets, die],
  elements: [
    // ── Studio
    { type: 'illusion', id: 'i1', viewpoint: V1, reward: mvp, pieces: 28, scatter: [0.28, 0.9], signal: 'aligned' },
    plate('p1', 'approved', 4.0, -12.65, 450, { size: [3.0, 2.6] }),
    doorFor(A, A.doors![0], { id: 'd1', requires: ['approved'], latch: true }),
    { type: 'sign', pos: [0.6, 3.25, -13.98], rotY: 0, size: [3.6, 0.7], text: { en: '[pink]BRAND & DESIGN', ko: '[pink]브랜드 & 디자인' }, style: 'neon' },
    wallSign(A, 'w', -6.2, 2.0, [1.5, 1.05], {
      en: '[purple]ALIGNMENT 101\nStand on the eye.\nLook at the mess.\nAgree with it.',
      ko: '[purple]정렬 기초\n눈 표시 위에 서세요.\n저 난장판을 보세요.\n동의하세요.',
    }, 'memo'),
    { type: 'sign', pos: [0.6, 1.75, -13.88], rotY: 0, size: [2.4, 1.4], text: { en: 'MOOD BOARD\nQ3: "Bold, yet humble.\nBig, yet small.\nDepends where you stand."', ko: '무드보드\n3분기: "대담하지만 겸손하게.\n크지만 작게.\n어디서 보느냐에 따라."' }, style: 'memo' },
    wallSign(A, 'n', 4.0, 2.5, [1.8, 0.45], { en: 'BRAND APPROVAL', ko: '브랜드 승인' }, 'label'),
    { type: 'sign', pos: [6.92, 2.1, -3.4], rotY: -90, size: [0.9, 0.62], text: { en: 'SC-108\nAlign stakeholders', ko: 'SC-108\n이해관계자 정렬' }, style: 'ticket' },
    { type: 'sign', pos: [6.92, 1.95, -5.3], rotY: -90, size: [0.9, 0.62], text: { en: '[green]SC-042\nMake logo bigger', ko: '[green]SC-042\n로고 더 크게' }, style: 'ticket' },
    { type: 'sign', pos: [6.92, 1.55, -4.3], rotY: -90, size: [0.8, 0.55], text: { en: '[amber]SC-043\nMake logo smaller', ko: '[amber]SC-043\n로고 더 작게' }, style: 'ticket' },
    { type: 'hint', pos: [0, 1, -1.6], size: [6, 2, 3], text: { en: 'Some things only add up from the right spot. Find the eye on the floor.', ko: '어떤 건 딱 맞는 자리에서만 맞아떨어져요. 바닥의 눈 표시를 찾아보세요.' } },
    { type: 'light', pos: [4.4, 3.3, -4.2], color: '#ffd2a0', intensity: 7, distance: 8 },
    { type: 'light', pos: [1.0, 3.4, -10.5], color: '#ffb6d9', intensity: 7, distance: 9 },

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
    { type: 'sign', pos: [7.98 - 0.02, 3.95, -15.1], rotY: -90, size: [1.7, 0.85], text: { en: '↓ BEST ANGLE IN THE BUILDING', ko: '↓ 이 건물 최고의 각도' }, style: 'arrow' },
    { type: 'sign', pos: [6.58, 1.1, -15.1], rotY: -90, size: [1.1, 0.5], text: { en: 'PHOTOGRAPHY ONLY\nNo climbing (unless\nyou bring a box)', ko: '촬영 전용\n올라가지 마세요\n(상자가 있으면 예외)' }, style: 'memo' },
    wallSign(B, 'w', (GAP.z0 + GAP.z1) / 2, 2.2, [1.3, 1.0], {
      en: 'MIND THE GAP\n(in requirements)',
      ko: '틈 조심\n(요구사항의 틈)',
    }, 'poster'),
    { type: 'sign', pos: [0, 3.3, GLASS_Z + 0.05], rotY: 0, size: [3.2, 0.6], text: { en: '[amber]EXECUTIVE LOUNGE', ko: '[amber]임원 라운지' }, style: 'neon' },
    { type: 'sign', pos: [0, 2.84, GLASS_Z + 0.05], rotY: 0, size: [1.8, 0.24], text: { en: 'NO DELIVERABLES BEYOND THIS POINT', ko: '이 너머로 산출물 반입 금지' }, style: 'label' },
    { type: 'sign', pos: [-3.4, 2.4, -14.22], rotY: 180, size: [3.0, 1.6], text: { en: 'Q4 BRAND REFRESH\nIt all comes together\nfrom the right angle.', ko: '4분기 브랜드 리프레시\n제대로 된 각도에서 보면\n다 맞아떨어집니다.' }, style: 'poster' },
    { type: 'hint', pos: [-4.5, 1, -15.4], size: [2.4, 2, 1.6], text: { en: 'Those shards over the gap want to be seen from somewhere higher.', ko: '틈 위의 파편들은 더 높은 곳에서 봐 주길 원해요.' } },
    { type: 'light', pos: [-3.4, 4.6, -17.0], color: '#ffc58a', intensity: 10, distance: 12 },
    { type: 'light', pos: [5.6, 4.2, -17.4], color: '#d8b8ff', intensity: 8, distance: 10 },
    { type: 'light', pos: [0, 4.2, -28.4], color: '#ffe0b0', intensity: 9, distance: 10 },
    exitAt(0, -29.95, 's'),

    ...furniture,
    ...dressing,
  ],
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
