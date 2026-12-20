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
 * Set dressing: every furniture box keeps its collider but is drawn by a decor model fitted to it
 * (see `dressAs`); extra decor is visual only and stays out of walk lines, drop zones and the two
 * placement sightlines (over the cage's north barrier, through the hatch).
 */
import type { DecorDef, DecorKind, ElementDef, LevelDef, SolidDef, SolveStep, Txt, Vec3 } from '../types';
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
  /** Nudge the fitted box: e.g. pull it 3 cm off a wall it touches, or let foliage grow taller. */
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

/** Hide a long cluster and draw `n` equal `kind` units along its longer horizontal axis. */
function dressRow(parts: SolidDef[], kind: DecorKind, n: number, o: FitOpts & { each?: (i: number) => FitOpts } = {}): SolidDef[] {
  const b = bounds(parts);
  const a = o.adj ?? {};
  const x0 = b.min[0] + (a.x0 ?? 0), x1 = b.max[0] + (a.x1 ?? 0), z0 = b.min[2] + (a.z0 ?? 0), z1 = b.max[2] + (a.z1 ?? 0);
  const alongX = x1 - x0 >= z1 - z0;
  for (let i = 0; i < n; i++) {
    const u0 = i / n, u1 = (i + 1) / n;
    const ub: Bounds = alongX
      ? { min: [x0 + (x1 - x0) * u0, b.min[1], z0], max: [x0 + (x1 - x0) * u1, b.max[1], z1] }
      : { min: [x0, b.min[1], z0 + (z1 - z0) * u0], max: [x1, b.max[1], z0 + (z1 - z0) * u1] };
    furniture.push(fitted(kind, ub, { ...o, adj: { y0: a.y0, y1: a.y1 }, ...(o.each?.(i) ?? {}) }));
  }
  return hide(parts);
}

/**
 * Desk cluster → fitted desk decor + a furnished workstation (chair, monitor(s), lamp, clutter).
 * `rotY`: 0 = the sitter faces −Z (desk front, the sitter's side, faces +Z).
 */
function workstation(parts: SolidDef[], rotY: number, o: { variant?: number; monitors?: 1 | 2; label?: Txt } = {}): SolidDef[] {
  const b = bounds(parts);
  const side = Math.abs(Math.round(rotY / 90)) % 2 === 1;
  const width = side ? b.max[2] - b.min[2] : b.max[0] - b.min[0];
  const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2;
  const set = deskSet(x, z, { rotY, floorY: b.max[1] - 0.75, variant: o.variant, monitors: o.monitors, width, label: o.label });
  // deskSet's own desk is replaced by one fitted exactly to the hidden collider
  furniture.push(fitted('desk', b, { rotY, variant: o.variant }));
  for (const d of set.slice(1)) {
    if (d.kind === 'officeChair') d.pos[1] = d.size[1] / 2; // chair on the real floor
    furniture.push(d);
  }
  return hide(parts);
}

// ───────────────────────────── furniture clusters (static solids) ─────────────────────────────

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

/** Translucent-barrier emitter post (field frame). */
function emitter(x: number, z: number, h: number): SolidDef[] {
  return [
    box([x, h / 2, z], [0.14, h, 0.14], 'metal'),
    box([x, h + 0.04, z], [0.18, 0.08, 0.18], 'lightPanel', NC),
  ];
}

/** Painted wainscot band (visual only) along an interior wall face, with door gaps. */
function wainscot(a: [number, number], b: [number, number], gaps: { at: number; width: number }[] = []): SolidDef[] {
  return wall(a, b, { height: 1.0, y: 0.1, thickness: 0.02, material: 'wallAccent', openings: gaps.map((g) => ({ ...g, height: 1.2 })) })
    .map((s) => ({ ...s, collide: false }));
}

// ───────────────────────────── layout ─────────────────────────────

/** Quarantine Bay (spawn). Tall so there is plenty of "above the barrier". */
const HA = 6.5;
const A: RoomSpec = {
  x0: -7, z0: -14, x1: 7, z1: 0, height: HA, floor: 'concrete', wall: 'concrete',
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
  x0: -7, z0: -28, x1: 7, z1: -14.2, height: HB, floor: 'carpetDark', wall: 'wall', omit: ['s'],
  wallBySide: { e: 'wallAccent' },
  doors: [{ side: 'n', at: -2.5, width: 1.6, height: 2.6 }],
};
/** Records vault in the NW corner of B: real walls W/N/E (to the ceiling), barrier across the front. */
const VAULT = { x0: -7, z0: -28, x1: -1, z1: -22 };
const VAULT_WALL_X = -0.9; // centre line of the vault's east wall (x −1.0 … −0.8)
const HATCH = { at: -25, width: 1.0, sill: 1.2, height: 0.7 };

/** Elevator alcove behind the vault. */
const X: RoomSpec = { x0: -4.1, z0: -31.6, x1: -0.9, z1: -28.2, height: 3.6, floor: 'concrete', wall: 'wallAccent', omit: ['s'], lights: 2.4 };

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

/** Fake outdoors behind the high basement windows (light wells). */
const skyWell = (x: number, z: number, alongZ: boolean): SolidDef =>
  box([x, 5.6, z], alongZ ? [0.05, 1.4, 3.4] : [3.4, 1.4, 0.05], 'skyWindow', NC);

/** The compliance officer's desk in Records (the officer sits on its south side, facing the hall). */
const recordsDesk = desk(1.6, -16.2, 1.6, 0.8, 's');
/** The fixed filing-cabinet run along Records' south wall. */
const fileRun = box([-4.0, 0.65, -14.55], [4.6, 1.3, 0.62], 'metal');

const solids: SolidDef[] = [
  // ── Quarantine Bay
  ...room(A),
  ...wainscot([-6.99, -13.99], [-6.99, -0.01]),
  ...wainscot([6.99, -13.99], [6.99, -0.01]),
  ...wainscot([-6.99, -0.01], [6.99, -0.01]),
  ...wainscot([-6.99, -13.99], [6.99, -13.99], [{ at: 4.5, width: 1.6 }]),
  skyWell(-7.55, -3.5, true), skyWell(-7.55, -10.5, true), skyWell(7.55, -3.5, true),
  // cage: pallet, emitter posts, top rails (visual), hazard tape
  ...dressAs([box([0, 0.06, -7], [1.1, 0.12, 0.9], 'wood')], 'pallet', { variant: 1 }),
  ...emitter(CAGE.x0, CAGE.z0, CAGE.h), ...emitter(CAGE.x1, CAGE.z0, CAGE.h),
  ...emitter(CAGE.x0, CAGE.z1, CAGE.h), ...emitter(CAGE.x1, CAGE.z1, CAGE.h),
  ...hazardRing(CAGE.x0, CAGE.z0, CAGE.x1, CAGE.z1),
  // neon hanger rods
  box([-1.3, (3.55 + HA) / 2, -4.96], [0.03, HA - 3.55, 0.03], 'metal', NC),
  box([1.3, (3.55 + HA) / 2, -4.96], [0.03, HA - 3.55, 0.03], 'metal', NC),
  // memo board on legs, SW of the cage, facing the spawn
  box([-3.4, 1.35, -4.3], [1.6, 1.15, 0.06], 'cork'),
  box([-4.12, 0.62, -4.3], [0.05, 1.24, 0.05], 'metal'),
  box([-2.68, 0.62, -4.3], [0.05, 1.24, 0.05], 'metal'),
  // structural columns
  box([-4.6, HA / 2, -7], [0.5, HA, 0.5], 'concrete'),
  box([4.6, HA / 2, -7], [0.5, HA, 0.5], 'concrete'),
  // west wall archive shelving, east wall office corner, SE pallet stack
  ...dressRow(shelving(-7, -4.6, -6.25, -1.2, 2.2, 3, 1), 'shelfUnit', 3, { rotY: 90, adj: { x0: 0.03 }, each: (i) => ({ variant: i % 2 * 2 }) }),
  ...dressRow(shelving(-7, -10.6, -6.25, -8.2, 2.2, 3, 2), 'shelfUnit', 2, { rotY: 90, adj: { x0: 0.03 }, each: (i) => ({ variant: 1 + i * 2 }) }),
  ...workstation(desk(6.35, -3.4, 1.6, 0.8, 'e'), -90, {
    variant: 1, monitors: 1, label: { en: 'INBOX (4,096)\nAll flagged: out of scope', ko: '받은편지함 (4,096)\n전부 표시됨: 범위 밖' },
  }),
  ...dressAs(waterCooler(6.65, -5.4), 'waterCooler', { rotY: -90 }),
  ...dressAs([box([5.6, 0.07, -0.9], [1.2, 0.14, 1.0], 'wood')], 'pallet'),
  ...dressAs([box([5.45, 0.44, -0.95], [0.6, 0.6, 0.6], 'cardboard')], 'boxStack', { variant: 1 }),
  ...dressAs([box([5.95, 0.39, -0.75], [0.5, 0.5, 0.5], 'cardboard')], 'boxStack', { variant: 2, rotY: 90 }),
  ...dressAs([box([5.6, 0.99, -0.85], [0.5, 0.5, 0.5], 'cardboard')], 'boxStack', { variant: 4 }),
  ...dressAs(plant(-6.55, -13.45), 'plant', { variant: 2, adj: { y1: 0.1 } }),
  // pipes along the ceiling (visual only so nothing can get stuck up there)
  box([0, HA - 0.25, -0.6], [13.9, 0.16, 0.16], 'metal', NC),
  box([0, HA - 0.45, -0.85], [13.9, 0.1, 0.1], 'metal', NC),
  box([-6.6, HA - 0.25, -7], [0.16, 0.16, 13.9], 'metal', NC),
  // floor guide: a painted path from the cage to the plate's edge is too much hand-holding — just mark the plate bay
  ...hazardRing(-4.9, -13.7, -2.3, -11.1, 0.12, 0.1),

  // ── Records hall
  ...room(B),
  // vault east wall with the Records Requests hatch, and its trim/counter
  ...wall([VAULT_WALL_X, VAULT.z0], [VAULT_WALL_X, VAULT.z1 + 0.06], {
    height: HB, material: 'concrete',
    openings: [{ at: HATCH.at, width: HATCH.width, sill: HATCH.sill, height: HATCH.height, glass: false }],
  }),
  ...dressAs([box([-0.55, 0.525, HATCH.at], [0.5, 1.05, 1.6], 'wood')], 'counter', { rotY: 90, variant: 2, color: '#cbbfa8', adj: { x0: 0.02 } }),
  box([-0.78, HATCH.sill + HATCH.height + 0.05, HATCH.at], [0.04, 0.1, HATCH.width + 0.2], 'metal', NC),
  box([-0.78, HATCH.sill + HATCH.height / 2, HATCH.at - HATCH.width / 2 - 0.05], [0.04, HATCH.height + 0.2, 0.1], 'metal', NC),
  box([-0.78, HATCH.sill + HATCH.height / 2, HATCH.at + HATCH.width / 2 + 0.05], [0.04, HATCH.height + 0.2, 0.1], 'metal', NC),
  // vault interior: tile floor, shelving on the north wall, a safe, barrier emitter rail along the top
  box([(VAULT.x0 + VAULT.x1) / 2 - 0.05, 0.005, (VAULT.z0 + VAULT.z1) / 2], [VAULT.x1 - VAULT.x0 - 0.1, 0.01, VAULT.z1 - VAULT.z0 - 0.1], 'tile', NC),
  ...dressRow(shelving(-6.4, -28, -3.6, -27.45, 2.4, 4, 3), 'shelfUnit', 2, { adj: { z0: 0.03 }, each: (i) => ({ variant: i, color: '#5d6670' }) }),
  box([-4, HB - 0.08, -22], [6.0, 0.16, 0.24], 'metal', NC),
  box([-4, 0.03, -21.86], [6.0, 0.06, 0.12], 'hazard', NC),
  // hall: freestanding archive row, east wall shelving, waiting bench, compliance desk, plant, cooler
  ...dressRow(shelving(4.0, -26.8, 4.6, -21.2, 2.2, 3, 4), 'shelfUnit', 4, { rotY: -90, each: (i) => ({ variant: i % 2 }) }),
  ...dressRow(shelving(6.25, -27.6, 7, -23.2, 2.2, 3, 5), 'shelfUnit', 4, { rotY: -90, adj: { x1: -0.03 }, each: (i) => ({ variant: (i + 1) % 2 }) }),
  ...dressAs([box([1.6, 0.23, -27.65], [1.8, 0.46, 0.5], 'wood')], 'bench', { variant: 1, color: '#2a2f36' }),
  ...workstation(recordsDesk, 0, {
    variant: 2, monitors: 1, label: { en: 'BACK IN 5 MIN\n(since 1998)', ko: '5분 후 돌아옴\n(1998년부터)' },
  }),
  ...dressAs(plant(6.5, -14.75, 1.5), 'tallPlant', { variant: 1, adj: { y1: 0.2 } }),
  ...dressAs(plant(-6.5, -14.75, 1.2), 'plant', { variant: 1 }),
  ...dressAs(waterCooler(6.65, -18.6), 'waterCooler', { rotY: -90 }),
  // a row of (fixed) filing cabinets along the south wall, west of the door
  ...dressRow([fileRun], 'filingCabinet', 10, { rotY: 180, each: (i) => ({ variant: i === 6 ? 3 : 0 }) }),
  // waiting area facing the vault: four chairs and a take-a-number kiosk
  ...[-5.6, -4.8, -4.0, -3.2].flatMap((x, i) => dressAs([
    box([x, 0.23, -18.6], [0.6, 0.46, 0.55], 'carpetDark'),
    box([x, 0.7, -18.35], [0.6, 0.5, 0.08], 'carpetDark'),
  ], 'armchair', { rotY: 180, variant: 1, color: i === 2 ? '#8c5a3c' : '#55636e' })),
  box([-6.55, 0.6, -20.6], [0.4, 1.2, 0.4], 'metal'),
  box([-6.55, 1.3, -20.6], [0.3, 0.2, 0.3], 'wallAccent', NC),

  // ── Elevator alcove
  ...room(X),
];

// ───────────────────────────── set dressing (visual only) ─────────────────────────────

const fileTop = { pos: fileRun.pos, size: fileRun.size };
const dressing: DecorDef[] = [
  // ── Quarantine Bay: a basement that has given up pretending to be an office
  // service duct along the south wall (behind the spawn, clear of the high windows and the north wall);
  // it stops short of the pipe run along the west wall
  decor('ductPipe', [(-6.42 + 6.97) / 2, HA - 0.5, -1.75], { size: [6.97 + 6.42, 1.0, 0.5] }),
  // vending corner behind the spawn
  againstWall(A, 's', 'vendingMachine', 2.45),
  onFloor('trashBin', 3.3, -0.3, 0, { variant: 2 }),
  onFloor('trolley', 4.3, -0.7, 0, { rotY: 18, variant: 1 }),
  // "de-scoping station": workbench + pegboard on the east wall, PPE lockers by the door
  againstWall(A, 'e', 'workbench', -9.6, { variant: 1 }),
  wallDecor(A, 'e', 'toolPegboard', -9.6, 1.6),
  againstWall(A, 'e', 'locker', -12.45, { size: [1.5, 1.8, 0.5], variant: 1 }),
  onFloor('bench', 5.95, -12.45, 0, { size: [0.4, 0.45, 1.2] }),
  // NW: overflow storage next to the release bay (kept 1 m off the plate's hazard ring)
  onFloor('pallet', -6.42, -11.9, 0, { size: [1.0, 0.144, 1.2] }),
  decor('boxStack', [-6.45, 0.144, -11.9], { size: [0.8, 0.86, 1.0], variant: 3, onFloor: true }),
  // fire point and signage by the door, a clock, a framed honour
  onFloor('fireExtinguisher', 5.82, -13.8, 0, { size: [0.26, 0.75, 0.26] }),
  wallDecor(A, 'n', 'exitSign', 4.5, 2.98, { label: { en: 'RECORDS', ko: '기록실' } }),
  wallDecor(A, 'n', 'wallClock', 2.4, 2.75, { size: [0.42, 0.42, 0.06] }),
  wallDecor(A, 'e', 'pictureFrame', -1.45, 1.75, { size: [0.52, 0.66, 0.04], label: { en: 'EMPLOYEE OF THE MONTH', ko: '이달의 직원' } }),

  // ── Records hall
  // waiting area: magazine table in front of the chairs, a plant at the end of the row
  onFloor('coffeeTable', -4.4, -19.62, 0, { size: [1.0, 0.42, 0.55] }),
  onFloor('plant', -2.42, -18.62, 0, { size: [0.5, 0.9, 0.5], variant: 3 }),
  // clutter on the filing run
  decor('paperStack', [-5.85, fileTop.pos[1] + fileTop.size[1] / 2, -14.6], { rotY: 12, onFloor: true }),
  decor('boxStack', [-4.9, fileTop.pos[1] + fileTop.size[1] / 2, -14.55], { size: [0.42, 0.3, 0.36], variant: 5, onFloor: true }),
  decor('plant', [-2.2, fileTop.pos[1] + fileTop.size[1] / 2, -14.55], { size: [0.34, 0.5, 0.34], variant: 1, onFloor: true }),
  // printer and bin by the compliance desk, two pendants over it
  againstWall(B, 's', 'printer', -0.85),
  onFloor('trashBin', 2.72, -15.25, 0, { size: [0.3, 0.46, 0.3] }),
  decor('pendantLamp', [1.15, HB - 0.75, -16.25], { size: [0.36, 1.5, 0.36], variant: 1, color: '#2a7c78' }),
  decor('pendantLamp', [2.05, HB - 0.75, -16.25], { size: [0.36, 1.5, 0.36], variant: 1, color: '#2a7c78' }),
  // walls: clock, honours, fire point
  wallDecor(B, 'e', 'wallClock', -16.3, 2.55, { size: [0.42, 0.42, 0.06], variant: 1 }),
  wallDecor(B, 'e', 'pictureFrame', -21.0, 1.85, { size: [0.62, 0.8, 0.04], variant: 1, label: { en: 'AUDITOR OF THE YEAR', ko: '올해의 감사관' } }),
  wallDecor(B, 'e', 'pictureFrame', -22.1, 1.85, { size: [0.62, 0.8, 0.04], variant: 2, label: { en: 'AUDITOR OF THE YEAR (APPEAL)', ko: '올해의 감사관 (이의 제기)' } }),
  onFloor('fireExtinguisher', 5.85, -14.45, 0, { size: [0.26, 0.75, 0.26], variant: 1 }),
  wallDecor(B, 'n', 'wallClock', 5.3, 3.35, { size: [0.42, 0.42, 0.06], variant: 2 }),
  // vault: exit sign over the elevator door, a clock that has stopped caring, two locked cabinets
  wallDecor(B, 'n', 'exitSign', -2.5, 2.98),
  wallDecor(B, 'n', 'wallClock', -5.0, 3.25, { size: [0.42, 0.42, 0.06] }),
  decor('filingCabinet', [VAULT_WALL_X - 0.1 - 0.33, 0, -22.75], { size: [0.46, 1.32, 0.62], rotY: -90, color: '#3a3f46' }),
  decor('filingCabinet', [VAULT_WALL_X - 0.1 - 0.33, 0, -23.23], { size: [0.46, 1.32, 0.62], rotY: -90, color: '#3a3f46' }),
];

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
    { type: 'sign', pos: [0, 3.2, -4.94], rotY: 0, size: [3.0, 0.66], text: { en: '[cyan]QUARANTINE', ko: '[cyan]격리 구역' }, style: 'neon' },
    {
      type: 'sign', pos: [-3.4, 1.38, -4.26], rotY: 0, size: [1.45, 1.0], style: 'memo',
      text: {
        en: 'QUARANTINE NOTICE\nItem SC-107 is out of scope.\nStaff may enter the barrier.\nItems may not leave it.\n— Compliance',
        ko: '격리 안내\nSC-107 항목은 범위 밖입니다.\n직원은 장벽을 통과해도 됩니다.\n물건은 나갈 수 없습니다.\n— 컴플라이언스팀',
      },
    },
    // Hung high above the release plate: you read it (and aim at it) over the cage's north barrier.
    // High enough (≥ 4.3 m) that a sightline from the middle of the cage clears the 2.4 m barrier.
    wallSign(A, 'n', -3.6, 4.75, [2.2, 1.45], {
      en: '[amber]BUDGET MEMO\nBarrier height: 2.4 m.\nFinance would not approve\nthe rest. Anything above\nis not our department.',
      ko: '[amber]예산 메모\n장벽 높이: 2.4m.\n나머지는 재무팀이\n승인해 주지 않았어요.\n그 위는 우리 소관 아님.',
    }, 'memo'),
    wallSign(A, 'n', -0.2, 3.75, [3.2, 1.35], {
      en: '[teal]REMINDER\nOut of scope means out of reach.\nNot out of sight.',
      ko: '[teal]알림\n범위 밖이란 손이 안 닿는다는 뜻.\n안 보인다는 뜻은 아닙니다.',
    }, 'memo'),
    wallSign(A, 'n', -3.6, 2.6, [1.6, 0.5], { en: 'RELEASED ITEMS', ko: '반출 승인 구역' }, 'label'),
    wallSign(A, 's', -3.6, 2.0, [2.2, 1.1], {
      en: 'Please do not feed\nthe scope creep.',
      ko: '스코프 크립에게\n먹이를 주지 마세요.',
    }, 'poster'),
    wallSign(A, 'e', -9.6, 2.4, [1.7, 0.34], { en: 'DE-SCOPING STATION', ko: '디스코핑 스테이션' }, 'label'),
    wallSign(A, 'e', -12.45, 2.15, [1.2, 0.3], { en: 'PPE · HARD HATS · DENIAL', ko: '보호구 · 안전모 · 부정' }, 'label'),
    { type: 'hint', pos: [0, 1, -2.2], size: [5, 2, 2.6], text: { en: 'Blue barriers stop things, not people.', ko: '파란 장벽은 물건만 막아요. 사람은 통과합니다.' } },
    { type: 'light', pos: [0, 5.6, -7], color: '#bfe8ff', intensity: 14, distance: 15 },
    { type: 'light', pos: [-3.2, 4.0, -12.0], color: '#ffd9a8', intensity: 9, distance: 9 },

    // ── signage: Records
    { type: 'sign', pos: [-4, 4.25, -21.82], rotY: 0, size: [4.2, 0.62], text: { en: '[cyan]RECORDS VAULT · AUTHORIZED ITEMS ONLY', ko: '[cyan]기록 보관실 · 승인된 물품만' }, style: 'neon' },
    { type: 'sign', pos: [-0.775, 2.28, HATCH.at], rotY: 90, size: [1.3, 0.34], text: { en: 'RECORDS REQUESTS', ko: '기록 열람 신청' }, style: 'label' },
    {
      type: 'sign', pos: [-0.775, 2.0, HATCH.at + 1.45], rotY: 90, size: [0.95, 1.05], style: 'memo',
      text: {
        en: 'Requests via the\nwindow only.\nDocuments only.\nMax size: A4.\n(No exceptions.)',
        ko: '신청은 창구로만.\n서류만 받습니다.\n최대 크기: A4.\n(예외 없음.)',
      },
    },
    { type: 'sign', pos: [3.0, 3.3, -27.97], rotY: 0, size: [2.4, 0.6], text: { en: '[amber]NOW SERVING  107', ko: '[amber]현재 처리 번호  107' }, style: 'neon' },
    wallSign(B, 'w', -17.0, 2.1, [2.2, 1.4], {
      en: '[coral]AUDIT SEASON\nSmile. Everything you move\nis being reviewed.',
      ko: '[coral]감사 기간\n웃으세요. 당신이 옮기는\n모든 것이 검토됩니다.',
    }, 'memo'),
    { type: 'sign', pos: [-6.55, 1.62, -20.38], rotY: 0, size: [0.34, 0.2], text: { en: 'TAKE A NUMBER', ko: '번호표' }, style: 'label' },
    wallSign(B, 'e', -18.4, 2.0, [1.9, 1.3], {
      en: 'COMPLIANCE IS\nEVERYONE’S JOB\n(mostly yours)',
      ko: '컴플라이언스는\n모두의 일입니다\n(주로 당신 일)',
    }, 'poster'),
    // plaque on the front (hall side) of the compliance desk
    { type: 'sign', pos: [1.6, 0.55, -16.56], rotY: 180, size: [0.9, 0.22], text: { en: 'COMPLIANCE OFFICER — AT LUNCH', ko: '컴플라이언스 담당 — 점심 식사 중' }, style: 'label' },
    { type: 'sign', pos: [-6.98, 2.2, -25], rotY: 90, size: [2.4, 0.6], text: { en: 'APPROVED · FILED · FORGOTTEN', ko: '승인 · 보관 · 잊힘' }, style: 'label' },
    { type: 'light', pos: [2.4, 4.3, -21], color: '#e6f0ff', intensity: 10, distance: 14 },
    { type: 'light', pos: [-4.2, 4.1, -25], color: '#ffd27a', intensity: 12, distance: 9 },
    { type: 'light', pos: [-2.5, 3.2, -29.6], color: '#9ff3e4', intensity: 5, distance: 6 },
    // warm practical under the compliance desk pendants
    { type: 'light', pos: [1.6, 3.3, -16.3], color: '#ffc98c', intensity: 5, distance: 6 },

    ...furniture,
    ...dressing,
  ],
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
