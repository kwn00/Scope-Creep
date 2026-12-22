/**
 * Level-building helpers. Levels are plain `LevelDef` data; these functions just generate the
 * repetitive parts (boxes, rooms with doorway gaps, stairs, pits…) so geometry and doors always
 * line up. Pure functions, no engine imports — safe to use from tests.
 *
 * Conventions
 * - Metres, +Y up. Floors are at y = 0 unless you say otherwise.
 * - North = −Z, south = +Z, east = +X, west = −X. Yaw 0 faces north; positive yaw turns LEFT
 *   (so yaw 90 faces west, 180 south, −90 east). Use `facing(side)` to get a yaw.
 * - Room bounds `x0,z0,x1,z1` are the INTERIOR (walkable floor) rectangle; walls are built outside
 *   it (thickness `t`, default 0.2), so the interior is exactly what you asked for.
 * - A doorway/opening's `at` is the WORLD coordinate of its centre along the wall: an x for north /
 *   south walls, a z for east / west walls.
 *
 * Typical use:
 * ```ts
 * const A: RoomSpec = { x0: -5, z0: -10, x1: 5, z1: 0, height: 4,
 *   doors: [{ side: 'n', at: 0, width: 1.6 }] };
 * solids: [...room(A)],
 * elements: [doorFor(A, A.doors![0], { id: 'd1', requires: ['p1'] })],
 * ```
 */
import { propHalfHeight } from '../catalog';
import type {
  DoorDef, ExitDef, MaterialName, PlateDef, PropDef, PropKind, SignDef, SignStyle, SolidDef, Txt, Vec2, Vec3,
} from '../types';
import type { DecorDef, DecorKind } from '../types';

export type Side = 'n' | 's' | 'e' | 'w';

/** Default wall thickness (matches the 0.2 m door slab). */
export const WALL_T = 0.2;
/** Default doorway size. */
export const DOOR_W = 1.4;
export const DOOR_H = 2.4;
/**
 * Max stair riser `stairs()` accepts. This is what the player MEASURABLY climbs, not
 * config.STEP_HEIGHT (Rapier's autostep "max height" is not the climbable riser height). Measured
 * (scratch probe, capsule r 0.3): a lone riser is climbed walking up to 0.19 m and from a standstill
 * up to 0.15 m; a flight of 0.18 m stairs is climbed at walking speed; 0.20 m blocks are never
 * auto-stepped (levels rely on that). Keep stairs at ≤ 0.18 m (≤ 0.15 m if the player may start
 * at the foot of the flight from a standstill).
 */
export const MAX_STEP_RISE = 0.18;

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

// ───────────────────────────── primitives ─────────────────────────────

/** A box solid centred at `pos` with full extents `size`. `extra` sets rot / collide / visible / layer / uvScale. */
export function box(pos: Vec3, size: Vec3, material: MaterialName, extra?: Partial<Omit<SolidDef, 'pos' | 'size' | 'material'>>): SolidDef {
  return { pos: [r4(pos[0]), r4(pos[1]), r4(pos[2])], size: [r4(size[0]), r4(size[1]), r4(size[2])], material, ...extra };
}

/** Axis-aligned box from two opposite corners (any order). */
export function boxFromTo(a: Vec3, b: Vec3, material: MaterialName, extra?: Partial<Omit<SolidDef, 'pos' | 'size' | 'material'>>): SolidDef {
  const min: Vec3 = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
  const max: Vec3 = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
  return box(
    [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    material,
    extra,
  );
}

export interface SlabOpts { y?: number; material?: MaterialName; thickness?: number; uvScale?: number }

/** Floor slab over [x0,x1]×[z0,z1] whose TOP surface is at `y` (default 0). Default material 'carpet'. */
export function floor(x0: number, z0: number, x1: number, z1: number, opts: SlabOpts = {}): SolidDef {
  const y = opts.y ?? 0;
  const t = opts.thickness ?? 0.2;
  return boxFromTo([x0, y - t, z0], [x1, y, z1], opts.material ?? 'carpet', opts.uvScale !== undefined ? { uvScale: opts.uvScale } : undefined);
}

/** Ceiling slab over [x0,x1]×[z0,z1] whose BOTTOM surface is at `y`. Default material 'ceiling'. */
export function ceiling(x0: number, z0: number, x1: number, z1: number, opts: SlabOpts & { y: number }): SolidDef {
  const t = opts.thickness ?? 0.2;
  return boxFromTo([x0, opts.y, z0], [x1, opts.y + t, z1], opts.material ?? 'ceiling', opts.uvScale !== undefined ? { uvScale: opts.uvScale } : undefined);
}

/**
 * Raised block with its top at `top` (e.g. a ledge or a mezzanine), from `bottom` (default 0)
 * up. Remember: jump apex ≈ 1.2 m, so a ledge higher than that needs a prop to climb.
 */
export function platform(x0: number, z0: number, x1: number, z1: number, top: number, opts: { bottom?: number; material?: MaterialName } = {}): SolidDef {
  return boxFromTo([x0, opts.bottom ?? 0, z0], [x1, top, z1], opts.material ?? 'wallAccent');
}

/** Alias of `platform` — reads better for wall-side shelves. */
export const ledge = platform;

// ───────────────────────────── walls & openings ─────────────────────────────

/** A gap in a wall. Doors: leave `sill` at 0. Windows: set `sill` (+ `glass` for a pane). */
export interface Opening {
  /** World coordinate of the opening centre along the wall (x for walls running E–W, z for N–S). */
  at: number;
  width: number;
  /** Height of the opening above its sill (default: DOOR_H). */
  height?: number;
  /** Bottom of the opening above the wall base (default 0 = doorway). */
  sill?: number;
  /** Fill the opening with a colliding glass pane (windows). */
  glass?: boolean;
}

export interface WallOpts {
  height: number;
  /** Base of the wall (default 0). */
  y?: number;
  thickness?: number;
  material?: MaterialName;
  openings?: Opening[];
}

/**
 * Straight axis-aligned wall whose CENTRE LINE runs from `a` to `b` ([x, z] points sharing either x
 * or z), with rectangular `openings` cut out (lintels above doors, sills below windows).
 */
export function wall(a: Vec2, b: Vec2, opts: WallOpts): SolidDef[] {
  const alongX = Math.abs(a[1] - b[1]) < 1e-9;
  if (!alongX && Math.abs(a[0] - b[0]) > 1e-9) throw new Error(`wall(): ${a} → ${b} is not axis-aligned`);
  const fixed = alongX ? a[1] : a[0];
  const s0 = alongX ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
  const s1 = alongX ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
  return wallRun(alongX, fixed, s0, s1, opts);
}

function wallRun(alongX: boolean, fixed: number, s0: number, s1: number, opts: WallOpts): SolidDef[] {
  const y = opts.y ?? 0;
  const H = opts.height;
  const t = opts.thickness ?? WALL_T;
  const mat = opts.material ?? 'wall';
  const out: SolidDef[] = [];
  const piece = (a: number, b: number, y0: number, y1: number, m: MaterialName = mat, thick = t) => {
    if (b - a < 1e-4 || y1 - y0 < 1e-4) return;
    const c = (a + b) / 2;
    out.push(box(
      alongX ? [c, y + (y0 + y1) / 2, fixed] : [fixed, y + (y0 + y1) / 2, c],
      alongX ? [b - a, y1 - y0, thick] : [thick, y1 - y0, b - a],
      m,
    ));
  };
  const ops = [...(opts.openings ?? [])].sort((p, q) => p.at - q.at);
  let cursor = s0;
  for (const op of ops) {
    const a = Math.max(s0, op.at - op.width / 2);
    const b = Math.min(s1, op.at + op.width / 2);
    if (b <= a) continue;
    if (a > cursor) piece(cursor, a, 0, H);
    const sill = op.sill ?? 0;
    const top = Math.min(H, sill + (op.height ?? DOOR_H));
    piece(a, b, 0, sill);
    piece(a, b, top, H);
    if (op.glass) piece(a, b, sill, top, 'glass', Math.min(0.04, t));
    cursor = Math.max(cursor, b);
  }
  if (cursor < s1) piece(cursor, s1, 0, H);
  return out;
}

// ───────────────────────────── rooms ─────────────────────────────

/** A doorway in a room wall (a gap; add a door element with `doorFor` if it should close). */
export interface Doorway {
  side: Side;
  /** World coordinate of the doorway centre along that wall (x for n/s, z for e/w). */
  at: number;
  width?: number;  // default DOOR_W (1.4)
  height?: number; // default DOOR_H (2.4)
}

/** A window in a room wall. */
export interface RoomWindow {
  side: Side;
  at: number;
  width: number;
  height: number;
  /** Height of the window bottom above the floor. */
  sill: number;
  /** Colliding glass pane (default true). */
  glass?: boolean;
}

export interface RoomSpec {
  /** Interior (walkable) bounds. */
  x0: number; z0: number; x1: number; z1: number;
  /** Clear interior height (floor top → ceiling bottom). */
  height: number;
  /** Floor top (default 0). */
  y?: number;
  floor?: MaterialName | false;      // default 'carpet'
  wall?: MaterialName;               // default 'wall'
  ceiling?: MaterialName | false;    // default 'ceiling' (false = open to the sky / atrium)
  /** Per-side wall material override, e.g. { n: 'wallAccent' }. */
  wallBySide?: Partial<Record<Side, MaterialName>>;
  thickness?: number;                // default WALL_T
  doors?: Doorway[];
  windows?: RoomWindow[];
  /** Walls NOT to build (shared with a neighbouring room that already builds them). */
  omit?: Side[];
  /** Baseboard trims (default true). */
  trim?: boolean;
  /** Emissive ceiling light panels every N metres (default 3.2; false = none). */
  lights?: number | false;
}

/**
 * Floor + four walls (+ ceiling, trims, light panels) around the interior rectangle, with doorway
 * and window gaps. Walls sit OUTSIDE the interior. For two rooms sharing a wall, build it once:
 * give one room the doorway and list that side in the other room's `omit`.
 */
export function room(r: RoomSpec): SolidDef[] {
  const t = r.thickness ?? WALL_T;
  const y = r.y ?? 0;
  const out: SolidDef[] = [];
  const omit = new Set(r.omit ?? []);
  // Slabs extend under our own walls only — never under an omitted (neighbour-owned) wall, so two
  // rooms never have coplanar overlapping floors in a shared doorway.
  const ex = (side: Side) => (omit.has(side) ? 0 : t);
  const fx0 = r.x0 - ex('w'), fz0 = r.z0 - ex('n'), fx1 = r.x1 + ex('e'), fz1 = r.z1 + ex('s');
  if (r.floor !== false) out.push(floor(fx0, fz0, fx1, fz1, { y, material: r.floor ?? 'carpet' }));
  if (r.ceiling !== false) out.push(ceiling(fx0, fz0, fx1, fz1, { y: y + r.height, material: r.ceiling ?? 'ceiling' }));

  const openingsFor = (side: Side): Opening[] => [
    ...(r.doors ?? []).filter((d) => d.side === side).map((d) => ({ at: d.at, width: d.width ?? DOOR_W, height: d.height ?? DOOR_H })),
    ...(r.windows ?? []).filter((w) => w.side === side).map((w) => ({ at: w.at, width: w.width, height: w.height, sill: w.sill, glass: w.glass !== false })),
  ];
  const mat = (side: Side) => r.wallBySide?.[side] ?? r.wall ?? 'wall';
  const base: Omit<WallOpts, 'material' | 'openings'> = { height: r.height, y, thickness: t };
  // N/S walls span the corners; E/W walls fit between them.
  if (!omit.has('n')) out.push(...wallRun(true, r.z0 - t / 2, fx0, fx1, { ...base, material: mat('n'), openings: openingsFor('n') }));
  if (!omit.has('s')) out.push(...wallRun(true, r.z1 + t / 2, fx0, fx1, { ...base, material: mat('s'), openings: openingsFor('s') }));
  if (!omit.has('w')) out.push(...wallRun(false, r.x0 - t / 2, r.z0, r.z1, { ...base, material: mat('w'), openings: openingsFor('w') }));
  if (!omit.has('e')) out.push(...wallRun(false, r.x1 + t / 2, r.z0, r.z1, { ...base, material: mat('e'), openings: openingsFor('e') }));

  if (r.trim !== false) {
    const th = 0.1, td = 0.02;
    const doorGaps = (side: Side): Opening[] =>
      (r.doors ?? []).filter((d) => d.side === side).map((d) => ({ at: d.at, width: d.width ?? DOOR_W, height: th }));
    const trimRun = (side: Side, alongX: boolean, fixed: number, s0: number, s1: number) => {
      if (omit.has(side)) return;
      for (const s of wallRun(alongX, fixed, s0, s1, { height: th, y, thickness: td, material: 'trim', openings: doorGaps(side) })) {
        out.push({ ...s, collide: false });
      }
    };
    trimRun('n', true, r.z0 + td / 2, r.x0, r.x1);
    trimRun('s', true, r.z1 - td / 2, r.x0, r.x1);
    trimRun('w', false, r.x0 + td / 2, r.z0 + td, r.z1 - td);
    trimRun('e', false, r.x1 - td / 2, r.z0 + td, r.z1 - td);
  }

  if (r.ceiling !== false && r.lights !== false) {
    out.push(...lightPanels(r.x0, r.z0, r.x1, r.z1, y + r.height, r.lights ?? 3.2));
  }
  return out;
}

/** Interior bounds helper: the `RoomSpec` rectangle grown by `m` metres (negative shrinks). */
export function inset(r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1'>, m: number): { x0: number; z0: number; x1: number; z1: number } {
  return { x0: r.x0 + m, z0: r.z0 + m, x1: r.x1 - m, z1: r.z1 - m };
}

export interface DoorProps {
  id: string;
  /** Signals that open it (empty ⇒ always open). */
  requires: string[];
  mode?: 'all' | 'any';
  latch?: boolean;
}

/**
 * DoorDef that exactly fills a room doorway (same numbers as the wall gap, so they always match).
 * `doorway` must be one of `r.doors` (or an identical object).
 */
export function doorFor(r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1' | 'y' | 'thickness'>, doorway: Doorway, props: DoorProps): DoorDef {
  const t = r.thickness ?? WALL_T;
  const y = r.y ?? 0;
  const w = doorway.width ?? DOOR_W;
  const h = doorway.height ?? DOOR_H;
  let pos: Vec3;
  let rotY = 0;
  switch (doorway.side) {
    case 'n': pos = [doorway.at, y, r.z0 - t / 2]; break;
    case 's': pos = [doorway.at, y, r.z1 + t / 2]; break;
    case 'w': pos = [r.x0 - t / 2, y, doorway.at]; rotY = 90; break;
    case 'e': pos = [r.x1 + t / 2, y, doorway.at]; rotY = 90; break;
  }
  return { type: 'door', id: props.id, pos: [r4(pos[0]), r4(pos[1]), r4(pos[2])], width: w, height: h, rotY, requires: props.requires, mode: props.mode, latch: props.latch };
}

/** DoorDef filling an opening of a free-standing `wall(a, b, …)`. */
export function doorInWall(a: Vec2, b: Vec2, opening: Opening, props: DoorProps & { y?: number }): DoorDef {
  const alongX = Math.abs(a[1] - b[1]) < 1e-9;
  const y = props.y ?? 0;
  const pos: Vec3 = alongX ? [opening.at, y, a[1]] : [a[0], y, opening.at];
  return { type: 'door', id: props.id, pos, width: opening.width, height: opening.height ?? DOOR_H, rotY: alongX ? 0 : 90, requires: props.requires, mode: props.mode, latch: props.latch };
}

// ───────────────────────────── vertical circulation ─────────────────────────────

const DIR: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

export interface StairsSpec {
  /** Centre of the bottom edge of the first step. */
  x: number; z: number;
  /** Direction you walk to go UP. */
  dir: Side;
  width: number;
  /** Total height gained. */
  rise: number;
  /** Number of steps (each rise/steps must be ≤ MAX_STEP_RISE = 0.18 m — throws otherwise). */
  steps: number;
  /** Depth of each step (default 0.35). */
  run?: number;
  /** Base height (default 0). */
  y?: number;
  material?: MaterialName; // default 'wood'
}

/** Solid stairs (each step is a block down to the base, so nothing can slip underneath). */
export function stairs(s: StairsSpec): SolidDef[] {
  const stepRise = s.rise / s.steps;
  if (stepRise > MAX_STEP_RISE + 1e-6) throw new Error(`stairs(): step rise ${stepRise.toFixed(3)} m > ${MAX_STEP_RISE} m — add steps`);
  const run = s.run ?? 0.35;
  const [dx, dz] = DIR[s.dir];
  const y = s.y ?? 0;
  const out: SolidDef[] = [];
  for (let i = 0; i < s.steps; i++) {
    const along = (i + 0.5) * run;
    const top = y + (i + 1) * stepRise;
    const cx = s.x + dx * along;
    const cz = s.z + dz * along;
    out.push(box([cx, (y + top) / 2, cz], dx !== 0 ? [run, top - y, s.width] : [s.width, top - y, run], s.material ?? 'wood'));
  }
  return out;
}

export interface RampSpec {
  /** Footprint of the ramp. */
  x0: number; z0: number; x1: number; z1: number;
  /** Height at the low edge and at the high edge. */
  y0: number; y1: number;
  /** Direction you walk to go UP (the high edge is on this side). Slope must be ≤ 46°. */
  dir: Side;
  thickness?: number;
  material?: MaterialName; // default 'concrete'
}

/** Sloped slab (rotated box). Props roll/slide on it — fine for the player, careful with puzzles. */
export function ramp(r: RampSpec): SolidDef {
  const t = r.thickness ?? 0.2;
  const alongX = r.dir === 'e' || r.dir === 'w';
  const L = alongX ? Math.abs(r.x1 - r.x0) : Math.abs(r.z1 - r.z0);
  const W = alongX ? Math.abs(r.z1 - r.z0) : Math.abs(r.x1 - r.x0);
  const H = r.y1 - r.y0;
  const theta = Math.atan2(H, L);
  if (theta > (46 * Math.PI) / 180) throw new Error('ramp(): steeper than 46°');
  const len = Math.hypot(L, H);
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, cy = (r.y0 + r.y1) / 2;
  const deg = (theta * 180) / Math.PI;
  // Rotation that tilts the top face up toward `dir`; centre pushed down by t/2 along the normal.
  let rot: Vec3, nx = 0, nz = 0;
  const ny = Math.cos(theta);
  switch (r.dir) {
    case 'n': rot = [deg, 0, 0]; nz = Math.sin(theta); break;
    case 's': rot = [-deg, 0, 0]; nz = -Math.sin(theta); break;
    case 'e': rot = [0, 0, deg]; nx = -Math.sin(theta); break;
    case 'w': rot = [0, 0, -deg]; nx = Math.sin(theta); break;
  }
  const size: Vec3 = alongX ? [len, t, W] : [W, t, len];
  return box([cx - (nx * t) / 2, cy - (ny * t) / 2, cz - (nz * t) / 2], size, r.material ?? 'concrete', { rot: [r4(rot[0]), r4(rot[1]), r4(rot[2])] });
}

// ───────────────────────────── pits ─────────────────────────────

export interface PitSpec {
  /** Outer floor rectangle. */
  x0: number; z0: number; x1: number; z1: number;
  /** The hole (must lie inside the outer rectangle). */
  hole: { x0: number; z0: number; x1: number; z1: number };
  /** Floor top (default 0). */
  y?: number;
  /** Visual depth of the shaft (default 8). Nothing collides at the bottom: falling ⇒ killY respawn. */
  depth?: number;
  floor?: MaterialName;   // default 'carpet'
  walls?: MaterialName;   // default 'concrete'
  /** Yellow/black hazard edge trims (default true). */
  trims?: boolean;
}

/**
 * Floor with a rectangular hole: 4 floor strips around it, shaft walls below the edges, a dark
 * (non-colliding) bottom, and hazard trims along the edges. Use it INSTEAD of a full floor slab
 * (e.g. `room({ ..., floor: false })` + `pit({...})`).
 *
 * Colliders are laid out separately from the visible boxes so that every chasm face is ONE collider
 * from the shaft bottom up to the floor top (a 0.2 m ring around the hole). Stacked colliders on a
 * vertical face leave internal horizontal edges that a character controller can mistake for ground.
 */
export function pit(p: PitSpec): SolidDef[] {
  const y = p.y ?? 0;
  const h = p.hole;
  const depth = p.depth ?? 8;
  const fm = p.floor ?? 'carpet';
  const wm = p.walls ?? 'concrete';
  const out: SolidDef[] = [];
  const wt = 0.2, top = y - 0.2, bot = y - depth;
  const NC = { collide: false } as const;
  const INV = { visible: false } as const;
  // ── visuals (non-colliding)
  const slab = (x0: number, z0: number, x1: number, z1: number) => {
    if (x1 - x0 > 1e-4 && z1 - z0 > 1e-4) out.push({ ...floor(x0, z0, x1, z1, { y, material: fm }), ...NC });
  };
  slab(p.x0, p.z0, p.x1, h.z0);
  slab(p.x0, h.z1, p.x1, p.z1);
  slab(p.x0, h.z0, h.x0, h.z1);
  slab(h.x1, h.z0, p.x1, h.z1);
  // Shaft walls under the slabs (start 0.2 below the floor top so faces don't overlap the slab edge).
  out.push(boxFromTo([h.x0 - wt, bot, h.z0 - wt], [h.x1 + wt, top, h.z0], wm, NC));
  out.push(boxFromTo([h.x0 - wt, bot, h.z1], [h.x1 + wt, top, h.z1 + wt], wm, NC));
  out.push(boxFromTo([h.x0 - wt, bot, h.z0], [h.x0, top, h.z1], wm, NC));
  out.push(boxFromTo([h.x1, bot, h.z0], [h.x1 + wt, top, h.z1], wm, NC));
  out.push(boxFromTo([h.x0, bot - 0.2, h.z0], [h.x1, bot, h.z1], 'void', NC));
  // ── colliders (invisible): a wt-wide ring around the hole, full height (one box per face) …
  out.push(boxFromTo([h.x0 - wt, bot, h.z0 - wt], [h.x1 + wt, y, h.z0], wm, INV));
  out.push(boxFromTo([h.x0 - wt, bot, h.z1], [h.x1 + wt, y, h.z1 + wt], wm, INV));
  out.push(boxFromTo([h.x0 - wt, bot, h.z0], [h.x0, y, h.z1], wm, INV));
  out.push(boxFromTo([h.x1, bot, h.z0], [h.x1 + wt, y, h.z1], wm, INV));
  // … and the floor outside the ring.
  const solid = (x0: number, z0: number, x1: number, z1: number) => {
    if (x1 - x0 > 1e-4 && z1 - z0 > 1e-4) out.push({ ...floor(x0, z0, x1, z1, { y, material: fm }), ...INV });
  };
  solid(p.x0, p.z0, p.x1, h.z0 - wt);
  solid(p.x0, h.z1 + wt, p.x1, p.z1);
  solid(p.x0, h.z0 - wt, h.x0 - wt, h.z1 + wt);
  solid(h.x1 + wt, h.z0 - wt, p.x1, h.z1 + wt);
  if (p.trims !== false) {
    const tw = 0.14, ty0 = y, ty1 = y + 0.008;
    const trim = (a: Vec3, b: Vec3) => out.push(boxFromTo(a, b, 'hazard', NC));
    if (h.z0 > p.z0 + 1e-4) trim([h.x0 - tw, ty0, h.z0 - tw], [h.x1 + tw, ty1, h.z0]);
    if (h.z1 < p.z1 - 1e-4) trim([h.x0 - tw, ty0, h.z1], [h.x1 + tw, ty1, h.z1 + tw]);
    if (h.x0 > p.x0 + 1e-4) trim([h.x0 - tw, ty0, h.z0], [h.x0, ty1, h.z1]);
    if (h.x1 < p.x1 - 1e-4) trim([h.x1, ty0, h.z0], [h.x1 + tw, ty1, h.z1]);
  }
  return out;
}

// ───────────────────────────── decoration ─────────────────────────────

/** Emissive ceiling light panels (non-colliding) on a grid over the rectangle, just under `ceilingY`. */
export function lightPanels(x0: number, z0: number, x1: number, z1: number, ceilingY: number, spacing = 3.2): SolidDef[] {
  const out: SolidDef[] = [];
  const nx = Math.max(1, Math.round((x1 - x0) / spacing));
  const nz = Math.max(1, Math.round((z1 - z0) / spacing));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const cx = x0 + ((i + 0.5) * (x1 - x0)) / nx;
      const cz = z0 + ((j + 0.5) * (z1 - z0)) / nz;
      out.push(box([cx, ceilingY - 0.015, cz], [1.2, 0.03, 0.6], 'lightPanel', { collide: false }));
    }
  }
  return out;
}

// ───────────────────────────── props & elements ─────────────────────────────

/** Yaw (degrees) that faces the given side: n 0, w 90, s 180, e −90. */
export function facing(side: Side): number {
  return side === 'n' ? 0 : side === 'w' ? 90 : side === 's' ? 180 : -90;
}

/**
 * A prop resting on a floor: centre y = floorY + halfHeight·scale (works for boxes, balls and
 * upright cylinders).
 */
export function prop(
  id: string,
  kind: PropKind,
  x: number,
  z: number,
  opts: { y?: number; scale?: number; rotY?: number; grabbable?: boolean; label?: Txt } = {},
): PropDef {
  const scale = opts.scale ?? 1;
  const p: PropDef = { id, kind, pos: [r4(x), r4((opts.y ?? 0) + propHalfHeight(kind) * scale + 0.002), r4(z)] };
  if (opts.scale !== undefined) p.scale = opts.scale;
  if (opts.rotY !== undefined) p.rotY = opts.rotY;
  if (opts.grabbable !== undefined) p.grabbable = opts.grabbable;
  if (opts.label !== undefined) p.label = opts.label;
  return p;
}

/** Pressure plate on the floor at (x, z). */
export function plate(
  id: string,
  signal: string,
  x: number,
  z: number,
  minMass: number,
  opts: { y?: number; size?: Vec2; maxMass?: number; acceptsPlayer?: boolean } = {},
): PlateDef {
  const p: PlateDef = { type: 'plate', id, pos: [x, opts.y ?? 0, z], minMass, signal };
  if (opts.size) p.size = opts.size;
  if (opts.maxMass !== undefined) p.maxMass = opts.maxMass;
  if (opts.acceptsPlayer !== undefined) p.acceptsPlayer = opts.acceptsPlayer;
  return p;
}

/** "NEXT SPRINT" elevator standing on the floor at (x, z) with its open front facing `opens`. */
export function exitAt(x: number, z: number, opens: Side, y = 0): ExitDef {
  const rotY = opens === 's' ? 0 : opens === 'n' ? 180 : opens === 'e' ? 90 : -90;
  return { type: 'exit', pos: [x, y, z], rotY };
}

/**
 * A sign hung on the INSIDE face of a room wall (2 cm off the surface, facing into the room).
 * `at` = position along the wall (x for n/s, z for e/w), `y` = sign centre height.
 */
export function wallSign(
  r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1'>,
  side: Side,
  at: number,
  y: number,
  size: Vec2,
  text: Txt,
  style: SignStyle = 'memo',
): SignDef {
  const off = 0.02;
  switch (side) {
    case 'n': return { type: 'sign', pos: [at, y, r.z0 + off], rotY: 0, size, text, style };
    case 's': return { type: 'sign', pos: [at, y, r.z1 - off], rotY: 180, size, text, style };
    case 'w': return { type: 'sign', pos: [r.x0 + off, y, at], rotY: 90, size, text, style };
    case 'e': return { type: 'sign', pos: [r.x1 - off, y, at], rotY: -90, size, text, style };
  }
}

// ───────────────────────────── decor (set dressing) ─────────────────────────────
// Visual-only furniture from src/art/decor. Decor never collides unless `collide: true`; to keep an
// existing box collider but give it a furniture look, use `dress()`.

/** Typical real-world sizes (x, y, z in metres) per decor kind — the default box for `decor()`. */
export const DECOR_SIZE: Readonly<Record<DecorKind, Vec3>> = {
  desk: [1.6, 0.75, 0.8],
  officeChair: [0.66, 1.1, 0.66],
  monitor: [0.6, 0.45, 0.22],
  laptop: [0.34, 0.24, 0.27],
  deskLamp: [0.22, 0.48, 0.36],
  paperStack: [0.32, 0.1, 0.24],
  deskClutter: [0.46, 0.16, 0.28],
  cubicleWall: [1.6, 1.4, 0.06],
  filingCabinet: [0.46, 1.32, 0.62],
  bookshelf: [0.9, 1.8, 0.32],
  shelfUnit: [1.0, 1.8, 0.45],
  locker: [0.9, 1.8, 0.5],
  printer: [0.6, 1.1, 0.6],
  sofa: [2.0, 0.82, 0.9],
  armchair: [0.86, 0.82, 0.86],
  coffeeTable: [1.1, 0.42, 0.6],
  meetingTable: [2.8, 0.75, 1.2],
  counter: [2.4, 0.92, 0.65],
  barStool: [0.42, 0.76, 0.42],
  waterCooler: [0.34, 1.3, 0.36],
  coffeeMachine: [0.36, 0.45, 0.42],
  vendingMachine: [0.95, 1.85, 0.85],
  fridge: [0.7, 1.8, 0.72],
  tvScreen: [1.4, 0.82, 0.06],
  whiteboardStand: [1.5, 1.9, 0.6],
  rug: [2.4, 0.012, 1.7],
  plant: [0.55, 0.95, 0.55],
  tallPlant: [0.8, 1.9, 0.8],
  planter: [1.6, 0.9, 0.45],
  hangingPlant: [0.55, 0.9, 0.55],
  serverRack: [0.6, 2.0, 1.0],
  workbench: [1.8, 0.9, 0.75],
  toolPegboard: [1.2, 0.9, 0.06],
  pallet: [1.2, 0.144, 1.0],
  boxStack: [1.0, 1.0, 0.8],
  trolley: [0.6, 1.0, 0.9],
  trashBin: [0.36, 0.6, 0.36],
  fireExtinguisher: [0.24, 0.62, 0.24],
  ductPipe: [6, 0.6, 0.45],
  column: [0.5, 3.0, 0.5],
  railing: [4, 1.05, 0.08],
  bench: [1.6, 0.45, 0.45],
  reception: [2.6, 1.1, 0.9],
  wallClock: [0.36, 0.36, 0.06],
  pictureFrame: [0.6, 0.8, 0.04],
  pendantLamp: [0.5, 1.0, 0.5],
  floorLamp: [0.46, 1.65, 0.46],
  exitSign: [0.4, 0.2, 0.06],
  ventGrille: [0.6, 0.04, 0.6],
  blinds: [1.2, 1.5, 0.07],
  coatRack: [0.5, 1.75, 0.5],
  projector: [0.42, 0.2, 0.36],
  plotter: [1.3, 1.1, 0.7],
  easel: [0.75, 1.75, 0.7],
  paintCans: [0.6, 0.4, 0.4],
  handTruck: [0.55, 1.25, 0.5],
  conveyor: [3.0, 0.85, 0.7],
  parcelCage: [0.8, 1.7, 0.7],
  ladder: [0.6, 2.1, 0.9],
  cableSpool: [0.8, 0.8, 0.5],
  breakerPanel: [0.8, 1.2, 0.2],
  boiler: [1.0, 2.2, 1.0],
  pump: [1.2, 0.9, 0.6],
  gasCylinders: [0.8, 1.5, 0.35],
  oilDrum: [0.6, 0.9, 0.6],
  workLight: [0.7, 1.9, 0.7],
  floorFan: [0.7, 0.8, 0.35],
  coolingUnit: [0.8, 2.0, 0.9],
  labBench: [1.8, 1.5, 0.75],
  warningBeacon: [0.18, 0.26, 0.18],
  cctvCamera: [0.16, 0.18, 0.36],
  stanchion: [1.6, 1.0, 0.32],
  bodyScanner: [1.4, 2.35, 1.0],
  xrayMachine: [2.4, 1.4, 0.95],
  sideTable: [0.45, 0.5, 0.45],
  pouf: [0.55, 0.42, 0.55],
  phoneBooth: [1.1, 2.25, 1.1],
  magazineRack: [0.6, 1.2, 0.3],
  wallSconce: [0.16, 0.36, 0.14],
  curtain: [1.2, 2.6, 0.16],
  banner: [0.9, 2.4, 0.04],
  tree: [2.4, 4.2, 2.4],
  greenWall: [2.0, 2.4, 0.24],
  sculpture: [1.0, 2.0, 1.0],
  landmark: [2.0, 2.0, 2.0],
  mobile: [2.4, 2.0, 2.4],
  cardCatalog: [1.0, 1.25, 0.5],
  libraryLadder: [0.55, 2.6, 0.8],
  globe: [0.6, 1.05, 0.6],
  typewriter: [0.36, 0.22, 0.36],
  trophyCase: [1.4, 2.0, 0.42],
  podium: [0.6, 1.15, 0.5],
  infoTotem: [0.7, 2.0, 0.3],
  fountain: [2.4, 1.0, 2.4],
  mannequin: [0.5, 1.75, 0.4],
  filmLight: [0.9, 2.3, 0.9],
  scaffold: [2.0, 3.0, 1.0],
};

export interface DecorOpts {
  /** Box size; default DECOR_SIZE[kind]. */
  size?: Vec3;
  rotY?: number;
  variant?: number;
  color?: string;
  label?: Txt;
  collide?: boolean;
  /** Stops the player only (docs/LEVEL_KIT.md §6): furniture without a collider of its own that one could walk into. */
  blocksPlayer?: boolean;
  /**
   * true (default for floor-standing kinds): `pos[1]` is the FLOOR height and the box sits on it.
   * false: `pos` is the box centre (wall / ceiling items, items on a desk use `onTop`).
   */
  onFloor?: boolean;
}

/** Kinds that hang on walls / ceilings: `decor()` treats their pos as the box centre by default. */
const DECOR_MOUNTED: ReadonlySet<DecorKind> = new Set<DecorKind>([
  'wallClock', 'pictureFrame', 'pendantLamp', 'exitSign', 'ventGrille', 'blinds', 'tvScreen', 'toolPegboard', 'hangingPlant', 'ductPipe',
  'wallSconce', 'banner', 'mobile', 'cctvCamera',
]);

/**
 * A decor element. For floor-standing kinds `pos` = [x, floorY, z] (the box is lifted onto the floor);
 * for mounted kinds (clock, frame, lamp, sign, vent, blinds, TV, pegboard, hanging plant, duct) `pos`
 * is the box centre. Override with `opts.onFloor`.
 */
export function decor(kind: DecorKind, pos: Vec3, opts: DecorOpts = {}): DecorDef {
  const size = opts.size ?? DECOR_SIZE[kind];
  const lift = opts.onFloor ?? !DECOR_MOUNTED.has(kind);
  const d: DecorDef = {
    type: 'decor',
    kind,
    pos: [r4(pos[0]), r4(lift ? pos[1] + size[1] / 2 : pos[1]), r4(pos[2])],
    size: [r4(size[0]), r4(size[1]), r4(size[2])],
  };
  if (opts.rotY !== undefined) d.rotY = opts.rotY;
  if (opts.variant !== undefined) d.variant = opts.variant;
  if (opts.color !== undefined) d.color = opts.color;
  if (opts.label !== undefined) d.label = opts.label;
  if (opts.collide !== undefined) d.collide = opts.collide;
  if (opts.blocksPlayer) d.blocksPlayer = true;
  return d;
}

/** Floor-standing decor at (x, z) on a floor at `floorY`. */
export function onFloor(kind: DecorKind, x: number, z: number, floorY = 0, opts: Omit<DecorOpts, 'onFloor'> = {}): DecorDef {
  return decor(kind, [x, floorY, z], { ...opts, onFloor: true });
}

/** Decor standing on top of another box (e.g. a monitor on a desk decor / solid): `under` = its pos & size. */
export function onTop(kind: DecorKind, under: { pos: Vec3; size: Vec3 }, dx = 0, dz = 0, opts: Omit<DecorOpts, 'onFloor'> = {}): DecorDef {
  return decor(kind, [under.pos[0] + dx, under.pos[1] + under.size[1] / 2, under.pos[2] + dz], { ...opts, onFloor: true });
}

/**
 * Swap the LOOK of an existing box solid for a decor model without touching gameplay: the solid
 * keeps colliding but is hidden, and a decor with the same pos/size draws the furniture.
 * (Unrotated boxes only; a box's `rot` Y is carried over as rotY.)
 */
export function dress(solid: SolidDef, kind: DecorKind, opts: Omit<DecorOpts, 'size' | 'onFloor' | 'collide'> = {}): { solid: SolidDef; decor: DecorDef } {
  const d = decor(kind, solid.pos, { ...opts, size: solid.size, onFloor: false });
  if (opts.rotY === undefined && solid.rot && solid.rot[1] !== 0) d.rotY = solid.rot[1];
  return { solid: { ...solid, visible: false }, decor: d };
}

/**
 * Mounted decor flush against the INSIDE face of a room wall, facing into the room (like wallSign).
 * `at` = position along the wall, `y` = box centre height.
 */
export function wallDecor(
  r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1'>,
  side: Side,
  kind: DecorKind,
  at: number,
  y: number,
  opts: Omit<DecorOpts, 'onFloor'> = {},
): DecorDef {
  const size = opts.size ?? DECOR_SIZE[kind];
  const off = size[2] / 2 + 0.005;
  const rot = side === 'n' ? 0 : side === 's' ? 180 : side === 'w' ? 90 : -90;
  const pos: Vec3 =
    side === 'n' ? [at, y, r.z0 + off] : side === 's' ? [at, y, r.z1 - off] : side === 'w' ? [r.x0 + off, y, at] : [r.x1 - off, y, at];
  return decor(kind, pos, { ...opts, size, rotY: opts.rotY ?? rot, onFloor: false });
}

/** Floor-standing decor with its back against a room wall, facing into the room. */
export function againstWall(
  r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1'> & { y?: number },
  side: Side,
  kind: DecorKind,
  at: number,
  opts: Omit<DecorOpts, 'onFloor'> & { gap?: number } = {},
): DecorDef {
  const size = opts.size ?? DECOR_SIZE[kind];
  const off = size[2] / 2 + (opts.gap ?? 0.02);
  const rot = side === 'n' ? 0 : side === 's' ? 180 : side === 'w' ? 90 : -90;
  const fy = r.y ?? 0;
  const pos: Vec3 =
    side === 'n' ? [at, fy, r.z0 + off] : side === 's' ? [at, fy, r.z1 - off] : side === 'w' ? [r.x0 + off, fy, at] : [r.x1 - off, fy, at];
  return decor(kind, pos, { ...opts, size, rotY: opts.rotY ?? rot, onFloor: true });
}

/**
 * A furnished workstation at (x, z) on floor `floorY`: desk, chair, monitor(s), lamp / clutter.
 * `rotY` turns the whole set (0 = the sitter faces −Z, i.e. the desk front faces +Z).
 */
export function deskSet(x: number, z: number, opts: { rotY?: number; floorY?: number; variant?: number; monitors?: 1 | 2; width?: number; label?: Txt } = {}): DecorDef[] {
  const rot = opts.rotY ?? 0;
  const fy = opts.floorY ?? 0;
  const v = opts.variant ?? 0;
  const W = opts.width ?? 1.6;
  const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
  // local (lx, lz) → world, rotating like three.js rotation.y
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const deskSize: Vec3 = [W, 0.75, 0.8];
  const top = fy + deskSize[1];
  const out: DecorDef[] = [];
  const [dx, dz] = at(0, 0);
  out.push(decor('desk', [dx, fy, dz], { size: deskSize, rotY: rot, variant: v }));
  const [cx, cz] = at(-0.05, 0.62);
  out.push(decor('officeChair', [cx, fy, cz], { rotY: rot + 180 + ((v * 23) % 30) - 15, variant: v }));
  const n = opts.monitors ?? (W >= 1.6 ? 2 : 1);
  for (let i = 0; i < n; i++) {
    const lx = n === 1 ? -0.05 : (i === 0 ? -0.36 : 0.26);
    const [mx, mz] = at(lx, -0.18);
    out.push(decor('monitor', [mx, top, mz], { rotY: rot + (n === 2 ? (i === 0 ? 8 : -8) : 0), variant: v + i, label: i === 0 ? opts.label : undefined, onFloor: true }));
  }
  const [lx, lz] = at(W / 2 - 0.16, -0.2);
  out.push(decor('deskLamp', [lx, top, lz], { rotY: rot - 25, variant: v, onFloor: true }));
  const [kx, kz] = at(-W / 2 + 0.3, 0.1);
  out.push(decor('deskClutter', [kx, top, kz], { rotY: rot + 10, variant: v, onFloor: true }));
  return out;
}
