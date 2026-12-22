/**
 * Helpers for `LevelDef.visual.arch` (docs/ARCH_KIT.md). Plain data in, plain data out: no engine imports.
 *
 * ```ts
 * const A = archRoom(RECEPTION);                       // the RoomSpec that built the room
 * visual: {
 *   arch: arch(
 *     A.skin({ floor: 'terrazzo', walls: 'limewash', ceiling: 'smoothCeiling' }),
 *     A.wall('n', { kind: 'slats', mat: 'walnut', pitch: 0.07 }),
 *     A.wall('sew', { kind: 'moulding', profile: 'skirtRound', mat: 'oak' }),
 *     A.top({ kind: 'coffers', mat: 'paint#e9e2d4', grid: [3, 2], glow: {} }),
 *     A.pendants('ring', [[0, -6]], { size: 1.6 }),
 *   ),
 *   lights: spotLights(track),
 * }
 * ```
 * Pieces keep clear of doors, windows, solids and signs by themselves; `s` (world, along the wall) and `y` (above the
 * floor) narrow them down.
 */
import type {
  ArchBox, ArchDef, ArchGlow, ArchMat, ArchShape, BakedLightDef, Face, Finish, MouldingProfile, OnWall, SolidDef, Vec2, Vec3, WallSide,
} from '../types';
import { box, DOOR_H, DOOR_W, type Doorway, type RoomSpec } from './builders';

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type OfKind<K extends ArchDef['kind']> = Extract<ArchDef, { kind: K }>;

/** Any piece that goes on a wall, without its place. */
export type WallPiece = Without<Extract<ArchDef, OnWall>, 'box' | 'wall'>;
/** Any piece that needs only the room. */
export type RoomPiece = Without<Exclude<Extract<ArchDef, { box: ArchBox }>, OnWall>, 'box'>;

export type ArchPart = ArchDef | ArchPart[] | null | undefined | false;

/** Flatten nested lists of pieces. Order matters: later cladding and paint covers earlier. */
export function arch(...parts: ArchPart[]): ArchDef[] {
  const out: ArchDef[] = [];
  const walk = (p: ArchPart): void => {
    if (Array.isArray(p)) p.forEach(walk);
    else if (p) out.push(p);
  };
  parts.forEach(walk);
  return out;
}

/** 'n', 'ew', 'all' → sides. */
export type Walls = WallSide | 'all' | (string & {});
const sides = (w: Walls): WallSide[] => (w === 'all' ? ['n', 'e', 's', 'w'] : ([...w].filter((c) => 'nsew'.includes(c)) as WallSide[]));

export interface RoomSkin {
  floor?: Finish;
  ceiling?: Finish;
  walls?: Finish;
  n?: Finish;
  s?: Finish;
  e?: Finish;
  w?: Finish;
}

export interface PendantOpts { size?: number; drop?: number; along?: 'x' | 'z'; mat?: ArchMat; cord?: ArchMat; glow?: ArchGlow; n?: number; seed?: number }

/** A room as the architecture kit sees it: its interior box. */
export class ArchRoom {
  /** `doors`: what stripes climb over (archRoom() takes them from the RoomSpec). */
  constructor(readonly box: ArchBox, readonly doors: readonly Doorway[] = []) {}
  get w(): number { return this.box[3] - this.box[0]; }
  get d(): number { return this.box[5] - this.box[2]; }
  get h(): number { return this.box[4] - this.box[1]; }
  get cx(): number { return (this.box[0] + this.box[3]) / 2; }
  get cz(): number { return (this.box[2] + this.box[5]) / 2; }

  /** Part of the room as a room of its own, for ceilings, floors and lamps over an area (walls: use the whole room and `s`). */
  part(x0: number, z0: number, x1: number, z1: number, h = this.h): ArchRoom {
    const y = this.box[1];
    return new ArchRoom([x0, y, z0, x1, y + h, z1]);
  }

  /** The same piece on one or more walls. */
  wall(on: Walls, ...pieces: WallPiece[]): ArchDef[] {
    return pieces.flatMap((p) => sides(on).map((wall) => ({ ...p, box: this.box, wall }) as ArchDef));
  }
  /** Ceiling, floor, column and light pieces. */
  add(...pieces: RoomPiece[]): ArchDef[] {
    return pieces.map((p) => ({ ...p, box: this.box }) as ArchDef);
  }
  /** Alias of add() that reads better for ceilings. */
  top(...pieces: RoomPiece[]): ArchDef[] {
    return this.add(...pieces);
  }

  /** Finishes on floor, ceiling and walls, flush. */
  skin(s: RoomSkin): ArchDef[] {
    const out: ArchDef[] = [];
    if (s.floor) out.push({ kind: 'floor', box: this.box, finish: s.floor });
    if (s.ceiling) out.push({ kind: 'floor', on: 'ceiling', box: this.box, finish: s.ceiling });
    for (const wall of ['n', 'e', 's', 'w'] as const) {
      const f = s[wall] ?? s.walls;
      if (f) out.push({ kind: 'field', box: this.box, wall, finish: f });
    }
    return out;
  }

  /** Skirting and / or cornice around the room. */
  trim(on: Walls, o: { skirt?: MouldingProfile; cornice?: MouldingProfile; mat: ArchMat; corniceMat?: ArchMat; size?: number }): ArchDef[] {
    return [
      ...(o.skirt ? this.wall(on, { kind: 'moulding', profile: o.skirt, mat: o.mat, size: o.size }) : []),
      ...(o.cornice ? this.wall(on, { kind: 'moulding', profile: o.cornice, mat: o.corniceMat ?? o.mat, size: o.size }) : []),
    ];
  }

  /** Two-storey wall: tiles, stone or paint up to `h` with a rail on top, another finish above. */
  dado(on: Walls, o: { h: number; finish: Finish; above?: Finish; rail?: MouldingProfile; railMat?: ArchMat }): ArchDef[] {
    return [
      ...(o.above ? this.wall(on, { kind: 'field', finish: o.above, y: [o.h, this.h] }) : []),
      ...this.wall(on, { kind: 'field', finish: o.finish, y: [0, o.h] }),
      ...(o.rail ? this.wall(on, { kind: 'moulding', profile: o.rail, mat: o.railMat ?? 'paint#2a2d2e', at: o.h - 0.012 }) : []),
    ];
  }

  /** Lamps at x, z positions. */
  pendants(type: OfKind<'pendants'>['type'], at: Vec2[], o: PendantOpts = {}): ArchDef[] {
    return this.add({ kind: 'pendants', type, at, ...o });
  }
  /** Regular lamps: nx × nz over the room, or over `area` [x0, z0, x1, z1]. */
  pendantGrid(type: OfKind<'pendants'>['type'], nx: number, nz: number, o: PendantOpts & { area?: [number, number, number, number] } = {}): ArchDef[] {
    const { area, ...rest } = o;
    const [x0, z0, x1, z1] = area ?? [this.box[0], this.box[2], this.box[3], this.box[5]];
    const at: Vec2[] = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) at.push([x0 + ((i + 0.5) * (x1 - x0)) / nx, z0 + ((j + 0.5) * (z1 - z0)) / nz]);
    return this.pendants(type, at, rest);
  }

  /** Painted drawing. `at`: along the wall / above the floor (walls), x / z (floor, ceiling). */
  paint(on: WallSide | 'floor' | 'ceiling', at: Vec2, shapes: Array<ArchShape | ArchShape[]>, o: { turn?: number; scale?: number; mode?: 'paint' | 'surface'; wear?: number } = {}): ArchDef[] {
    return [{ kind: 'graphic', box: this.box, on, at, shapes: shapes.flat(), ...o }];
  }
  /** Drawing that comes together only when seen from `eye` towards `look`. */
  anamorph(eye: Vec3, look: Vec3, shapes: Array<ArchShape | ArchShape[]>, o: { on?: Array<WallSide | 'floor' | 'ceiling'>; scale?: number; wear?: number } = {}): ArchDef[] {
    return [{ kind: 'graphic', box: this.box, on: o.on ?? ['n', 'e', 's', 'w', 'floor', 'ceiling'], shapes: shapes.flat(), eye, look, scale: o.scale, wear: o.wear }];
  }

  /**
   * 1970s stripes that run around the walls and climb over doors. `y`: height of the band above the floor, `w`: width
   * of a stripe, or its width at the start and at the end of each wall without doors (makes the room look longer than it
   * is). `doors` names world centre, width and top of doors that are not in the RoomSpec of this room.
   */
  stripes(on: Walls, o: { colors: string[]; y: number; w: number | Vec2; gap?: number; doors?: Partial<Record<WallSide, Array<{ at: number; width: number; top: number }>>>; r?: number; wear?: number; mode?: 'paint' | 'surface' }): ArchDef[] {
    const gap = o.gap ?? 0;
    const [w0, w1] = typeof o.w === 'number' ? [o.w, o.w] : o.w;
    return sides(on).flatMap((side) => {
      const ns = side === 'n' || side === 's';
      const a = ns ? this.box[0] : this.box[2], b = ns ? this.box[3] : this.box[5];
      const flip = side === 's' || side === 'w' ? -1 : 1;
      // reader's coordinates, origin at world 0
      const x0 = Math.min(a * flip, b * flip), x1 = Math.max(a * flip, b * flip);
      const own = this.doors.filter((d) => d.side === side && (d.height ?? DOOR_H) > o.y).map((d) => ({ at: d.at, width: d.width ?? DOOR_W, top: d.height ?? DOOR_H }));
      const doors = (o.doors?.[side] ?? own).map((d) => ({ x: d.at * flip, half: d.width / 2, top: d.top })).sort((p, q) => p.x - q.x);
      const n = o.colors.length;
      const band = n * w0 + (n - 1) * gap;
      const shapes: ArchShape[] = o.colors.map((color, i) => {
        // i = 0 is the lowest stripe
        const mid = (i + 0.5) * w0 + i * gap;
        if (!doors.length) {
          const y0 = o.y + i * (w0 + gap), y1 = o.y + band / 2 - (n * w1 + (n - 1) * gap * (w1 / w0)) / 2 + i * (w1 + gap * (w1 / w0));
          return { t: 'poly', color, pts: [[x0, y0], [x1, y1], [x1, y1 + w1], [x0, y0 + w0]] };
        }
        const pts: Vec2[] = [[x0 - 0.2, o.y + mid]];
        for (const d of doors) {
          const m = 0.16 + mid;
          pts.push([d.x - d.half - m, o.y + mid], [d.x - d.half - m, d.top + 0.16 + mid], [d.x + d.half + m, d.top + 0.16 + mid], [d.x + d.half + m, o.y + mid]);
        }
        pts.push([x1 + 0.2, o.y + mid]);
        return { t: 'line', color, pts, w: w0, r: (o.r ?? 0.12) + mid };
      });
      return [{ kind: 'graphic', box: this.box, on: side, at: [0, 0], shapes, wear: o.wear ?? 0.1, mode: o.mode } satisfies ArchDef];
    });
  }
}

/** The room a RoomSpec built (or any box given the same way). */
export function archRoom(r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1' | 'height' | 'y' | 'doors'>): ArchRoom {
  const y = r.y ?? 0;
  return new ArchRoom([Math.min(r.x0, r.x1), y, Math.min(r.z0, r.z1), Math.max(r.x0, r.x1), y + r.height, Math.max(r.z0, r.z1)], r.doors);
}

/**
 * A new window: a pane onto the city, the sky and the sun on the inner face of a wall (does not collide, 2 cm). `at` =
 * centre along the wall (world), sill and height in metres above the floor. Casing and bars: `surround` with
 * `to: 'windows'` and `glazing`.
 */
export function pane(r: Pick<RoomSpec, 'x0' | 'z0' | 'x1' | 'z1' | 'y'>, side: WallSide, at: number, width: number, sill: number, height: number): SolidDef {
  const inward = side === 'n' || side === 'w' ? 0.012 : -0.012;
  const y = (r.y ?? 0) + sill + height / 2;
  return side === 'n' || side === 's'
    ? box([at, y, (side === 'n' ? r.z0 : r.z1) + inward], [width, height, 0.02], 'skyWindow', { collide: false })
    : box([(side === 'w' ? r.x0 : r.x1) + inward, y, at], [0.02, height, width], 'skyWindow', { collide: false });
}

/** Pipes, ducts, trays, conduits and strings follow a path; everything else about them is in `o`. */
export function run(type: OfKind<'run'>['type'], path: Vec3[], o: Omit<OfKind<'run'>, 'kind' | 'type' | 'path'> = {}): ArchDef {
  return { kind: 'run', type, path, ...o };
}

/** Text as wide shapes: a number or word painted on a wall or floor. */
export function lettering(text: string, h: number, color: string, o: Partial<Omit<Extract<ArchShape, { t: 'text' }>, 't' | 'text' | 'h' | 'color'>> = {}): ArchShape {
  return { t: 'text', text, h, color, x: 0, y: 0, ...o };
}

/** Height scale for a wall: ticks every `step` metres with numbers, from `from` to `to`. */
export function heightScale(o: { from: number; to: number; step?: number; color: string; h?: number; w?: number }): ArchShape[] {
  const step = o.step ?? 0.5, w = o.w ?? 0.6, h = o.h ?? 0.26;
  const out: ArchShape[] = [{ t: 'rect', x: 0, y: o.from, w: 0.035, h: o.to - o.from, color: o.color }];
  for (let y = o.from, i = 0; y <= o.to + 1e-6; y += step / 5, i++) {
    const big = i % 5 === 0;
    out.push({ t: 'rect', x: 0, y: y - 0.0125, w: big ? w : i % 5 === 0 ? w : w * 0.35, h: 0.025, color: o.color });
    if (big) out.push({ t: 'text', x: w + 0.1, y: y - h / 2, h, text: y.toFixed(1), color: o.color });
  }
  return out;
}

/**
 * The cones of light of a `track` piece, for `visual.lights`: spots sit where the fitting is modelled and point at
 * the same places.
 */
export function spotLights(t: OfKind<'track'>, o: { intensity?: number; angle?: number; color?: string; penumbra?: number; profile?: BakedLightDef['profile'] } = {}): BakedLightDef[] {
  return t.aim.map((a, i) => {
    const k = (i + 0.5) / t.aim.length;
    const pos: Vec3 = [t.from[0] + (t.to[0] - t.from[0]) * k, t.box[4] - (t.drop ?? 0.04) - 0.13, t.from[1] + (t.to[1] - t.from[1]) * k];
    const d: Vec3 = [a[0] - pos[0], a[1] - pos[1], a[2] - pos[2]];
    const l = Math.hypot(...d) || 1;
    const dir: Vec3 = [d[0] / l, d[1] / l, d[2] / l];
    // in front of the housing, or the lamp would light only itself
    return {
      kind: 'spot', pos: [pos[0] + dir[0] * 0.09, pos[1] + dir[1] * 0.09, pos[2] + dir[2] * 0.09], dir,
      color: o.color ?? '#ffe3bf', intensity: o.intensity ?? 14, angle: o.angle ?? 22, penumbra: o.penumbra ?? 0.6, profile: o.profile ?? 'spot',
    };
  });
}

/** A track along a wall: `off` metres in front of it, aimed at `h` metres height on it. */
export function wallTrack(room: ArchRoom, wall: WallSide, o: { from: number; to: number; n: number; h?: number; off?: number; drop?: number; mat?: ArchMat }): OfKind<'track'> {
  const off = o.off ?? 1.1, h = o.h ?? 1.6;
  const [x0, y0, z0, x1, , z1] = room.box;
  const line = { n: z0 + off, s: z1 - off, w: x0 + off, e: x1 - off }[wall];
  const face = { n: z0, s: z1, w: x0, e: x1 }[wall];
  const ns = wall === 'n' || wall === 's';
  const aim = Array.from({ length: o.n }, (_, i): Vec3 => {
    const s = o.from + ((i + 0.5) * (o.to - o.from)) / o.n;
    return ns ? [s, y0 + h, face] : [face, y0 + h, s];
  });
  return { kind: 'track', box: room.box, from: ns ? [o.from, line] : [line, o.from], to: ns ? [o.to, line] : [line, o.to], aim, drop: o.drop, mat: o.mat };
}

/**
 * Give the faces of solids that bound a room a finish (`SolidDef.finish`), door reveals included. The same look as
 * `ArchRoom.skin()`, but part of the solids: use it when a level has no arch pieces, or for reveals and mezzanines.
 */
export function finishRoom(solids: SolidDef[], room: ArchRoom, skin: RoomSkin): SolidDef[] {
  const [x0, y0, z0, x1, y1, z1] = room.box;
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.012;
  const over = (a0: number, a1: number, b0: number, b1: number): boolean => a0 < b1 - 0.01 && a1 > b0 + 0.01;
  return solids.map((s) => {
    if (s.rot && s.rot.some((r) => r !== 0)) return s;
    if (['glass', 'skyWindow', 'lightPanel', 'void', 'hazard', 'trim'].includes(s.material)) return s;
    const lo = s.pos.map((p, k) => p - s.size[k] / 2), hi = s.pos.map((p, k) => p + s.size[k] / 2);
    const X = over(lo[0], hi[0], x0, x1), Y = over(lo[1], hi[1], y0, y1), Z = over(lo[2], hi[2], z0, z1);
    const faces: Partial<Record<Face, Finish>> = {};
    const put = (f: Face, v: Finish | undefined): void => { if (v) faces[f] = v; };
    if (X && Z && near(hi[1], y0)) put('py', skin.floor);
    if (X && Z && near(lo[1], y1)) put('ny', skin.ceiling);
    if (X && Y && near(hi[2], z0)) put('pz', skin.n ?? skin.walls);
    if (X && Y && near(lo[2], z1)) put('nz', skin.s ?? skin.walls);
    if (Z && Y && near(hi[0], x0)) put('px', skin.w ?? skin.walls);
    if (Z && Y && near(lo[0], x1)) put('nx', skin.e ?? skin.walls);
    if (!Object.keys(faces).length) return s;
    const old = s.finish;
    const all = old && (typeof old === 'string' || 'name' in old) ? (old as Finish) : undefined;
    const base: Partial<Record<Face, Finish>> = all ? { px: all, nx: all, py: all, ny: all, pz: all, nz: all } : (old as Partial<Record<Face, Finish>> | undefined) ?? {};
    return { ...s, finish: { ...base, ...faces } };
  });
}
