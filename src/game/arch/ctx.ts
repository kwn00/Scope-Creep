/** What every piece builder gets: geometry sink, the faces of its room, and places to leave notes for other modules. */
import type { ArchBox, ArchDef, ArchGlow, ArchMat, Finish, Vec3, WallSide } from '../../types';
import type { AABB, Analysis, FakeWindow, Opening, Solid } from '../detail/analyze';
import { at, finishRef, rgbOf, Sink, WORLD, type Fr, type MatRef, type Pen, type V2, type V3 } from './mesh';
import { patchRect, toUV, type Skins } from './skin';
import { Face, type FaceId, type R4 } from './surface';
import { pierSpots } from './walls';

export type Def<K extends ArchDef['kind']> = Extract<ArchDef, { kind: K }>;

/** Notes for src/game/detail and src/game/staticWorld.ts. */
export interface Claims {
  /** No sockets, switches, thermostats, guards in here. */
  walls: AABB[];
  /** Ceilings that are something else than acoustic tiles now: no diffusers, grilles, speakers. */
  ceilings: AABB[];
  /** Openings that have a casing already. */
  casings: Set<Opening | FakeWindow>;
  /** Windows whose bars are modelled. */
  glazing: Set<Opening | FakeWindow | Solid>;
  /** Skirtings and ceiling joints that are modelled. */
  skirting: AABB[];
  cornice: AABB[];
  /** Corners of columns with a cladding. */
  columns: AABB[];
}

export class ArchCtx {
  readonly sink = new Sink();
  readonly skins: Skins = { patches: [], overlays: [], hidden: new Set() };
  readonly claims: Claims = { walls: [], ceilings: [], casings: new Set(), glazing: new Set(), skirting: [], cornice: [], columns: [] };
  readonly warnings: string[] = [];
  private readonly faces = new Map<string, Face>();
  /** Order number of the piece that is being built (seeds). */
  n = 0;

  constructor(readonly a: Analysis, readonly defs: readonly ArchDef[]) {}

  face(box: ArchBox, id: FaceId): Face {
    const k = `${id}|${box.join()}`;
    let f = this.faces.get(k);
    if (!f) {
      this.faces.set(k, (f = new Face(this.a, box, id)));
      this.reserve(f);
    }
    return f;
  }

  /** Pieces that others must respect whatever the order: light strips cut through slats, decks, coffers, cladding. */
  private reserve(f: Face): void {
    for (const d of this.defs) {
      // rails and skirtings die into pilasters
      if (d.kind === 'piers' && d.wall === f.id && d.box.join() === f.box.join()) {
        const s = pierSpots(f, d);
        for (const m of s.at) f.holes.push({ kind: 'pier', r: [m - s.w / 2, s.y[0], m + s.w / 2, s.y[1]], clear: 0 });
      }
      if (d.kind !== 'strip' || d.on === 'floor' || d.on !== f.id) continue;
      const plane = { n: d.box[2], s: d.box[5], w: d.box[0], e: d.box[3], ceiling: d.box[4] }[d.on];
      if (Math.abs(plane - f.plane) > 0.03) continue;
      const m = (d.w ?? 0.06) / 2 + 0.012;
      for (const l of d.lines) {
        const p: V3 = d.on === 'ceiling' ? [l[0], plane, l[1]] : f.axis === 2 ? [l[0], d.box[1] + l[1], plane] : [plane, d.box[1] + l[1], l[0]];
        const q: V3 = d.on === 'ceiling' ? [l[2], plane, l[3]] : f.axis === 2 ? [l[2], d.box[1] + l[3], plane] : [plane, d.box[1] + l[3], l[2]];
        const r = f.rectOf(p, q);
        f.holes.push({ kind: 'light', r: [r[0] - m, r[1] - m, r[2] + m, r[3] + m], clear: 0 });
      }
    }
  }

  pen(m: ArchMat | string | MatRef, o?: { rgb?: V3 }): Pen {
    return this.sink.pen(m, o);
  }

  /** Unlit lamp surface: `look` × colour (HDR). Gives no light by itself: use emit(). `enamel`: the inside of a shade. */
  glow(g: ArchGlow | undefined, look = 5, color = '#ffe2b8', slot: 'glow' | 'enamel' = 'glow'): Pen {
    const c = rgbOf(g?.color ?? color);
    const k = g?.look ?? look;
    // keep the hue but let the brightest channel burn out like a real lamp in a photograph
    return this.sink.pen(slot, { rgb: [c[0] * k, c[1] * k, c[2] * k] });
  }

  /**
   * Light for the bake: an invisible quad (centre, two half axes) that shines along a × b with `flux`
   * (GRAPHICS.md §4; a ceiling panel has 17).
   */
  emit(c: V3, a: V3, b: V3, flux: number, color = '#ffe2b8'): void {
    if (!(flux > 0)) return;
    const n: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const S = Math.hypot(n[0], n[1], n[2]) * 4;
    if (S < 1e-8) return;
    const rgb = rgbOf(color);
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    const L = Math.min(380, flux / (Math.PI * S)) / Math.max(0.05, lum);
    const p = this.sink.pen('emit', { rgb: [rgb[0] * L, rgb[1] * L, rgb[2] * L] });
    const l = Math.hypot(n[0], n[1], n[2]);
    const nn: V3 = [n[0] / l, n[1] / l, n[2] / l];
    const v = (s: number, t: number): number => p.vert([c[0] + a[0] * s + b[0] * t, c[1] + a[1] * s + b[1] * t, c[2] + a[2] * s + b[2] * t], nn, 0, 0);
    p.quad(v(-1, -1), v(1, -1), v(1, 1), v(-1, 1));
  }

  /** The finish on a rectangle of a face (local coordinates). */
  patch(F: Face, r: R4, mat: MatRef, offset = 0, uv?: [number, number, number, number]): void {
    this.skins.patches.push({ axis: F.axis, sign: F.sign, plane: F.plane, r: patchRect(F, F.f, r), mat, offset, uv });
  }

  /**
   * Paint triangles (local coordinates of the face). Paint over other paint gets a layer of its own, `least` or higher:
   * two coats at the same depth would fight.
   */
  paint(F: Face, tris: V2[], mat: MatRef, wear: number, least = 0): void {
    const o: number[] = [];
    const r: R4 = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of tris) {
      const t = toUV(F, at(F.f, q[0], q[1], 0));
      o.push(t[0], t[1]);
      r[0] = Math.min(r[0], q[0]); r[1] = Math.min(r[1], q[1]); r[2] = Math.max(r[2], q[0]); r[3] = Math.max(r[3], q[1]);
    }
    // no thermostat in the middle of a letter
    if (F.axis !== 1 && tris.length) this.claims.walls.push(this.aabb(F, r, 0.02, 0.01));
    this.skins.overlays.push({ axis: F.axis, sign: F.sign, plane: F.plane, tris: o, mat, wear, layer: this.coat(F, o, mat, least) });
  }

  /** What is painted where already: cell of 4 cm → layer and colour. */
  private readonly coats = new Map<string, Map<number, { layer: number; colour: string }>>();
  private coat(F: Face, t: number[], mat: MatRef, least: number): number {
    const plane = `${F.axis}|${F.sign}|${Math.round(F.plane * 50)}`;
    let map = this.coats.get(plane);
    if (!map) this.coats.set(plane, (map = new Map()));
    const colour = `${mat.name}|${mat.rgb.join()}`;
    const S = 0.04;
    const cells = new Set<number>();
    const key = (i: number, j: number): number => (i + 32768) * 65536 + j + 32768;
    for (let k = 0; k < t.length; k += 6) {
      const [ax, ay, bx, by, cx, cy] = [t[k], t[k + 1], t[k + 2], t[k + 3], t[k + 4], t[k + 5]];
      cells.add(key(Math.floor((ax + bx + cx) / 3 / S), Math.floor((ay + by + cy) / 3 / S)));
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      for (let i = Math.floor(Math.min(ax, bx, cx) / S); i <= Math.floor(Math.max(ax, bx, cx) / S); i++) for (let j = Math.floor(Math.min(ay, by, cy) / S); j <= Math.floor(Math.max(ay, by, cy) / S); j++) {
        const x = (i + 0.5) * S, y = (j + 0.5) * S;
        const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) cells.add(key(i, j));
      }
    }
    let layer = least;
    for (const c of cells) {
      const under = map.get(c);
      if (under && under.colour !== colour) layer = Math.max(layer, under.layer + 1);
    }
    layer = Math.min(6, layer);
    for (const c of cells) map.set(c, { layer, colour });
    return layer;
  }

  /** World box of a part of a face, from the wall out to `d`. */
  aabb(F: Face, r: R4, d: number, back = 0): AABB {
    const p = at(F.f, r[0], r[1], -back), q = at(F.f, r[2], r[3], d);
    return { x0: Math.min(p[0], q[0]), y0: Math.min(p[1], q[1]), z0: Math.min(p[2], q[2]), x1: Math.max(p[0], q[0]), y1: Math.max(p[1], q[1]), z1: Math.max(p[2], q[2]) };
  }

  warn(text: string): void {
    this.warnings.push(text);
  }
}

export const matOf = (f: Finish): MatRef => (typeof f === 'string' ? finishRef(f) : finishRef(f.name, f.tint, f.turn ?? 0, f.scale ?? 1, f.matte ?? 1));

export const NEXT: Record<WallSide, { left: WallSide; right: WallSide }> = {
  // seen from inside the room
  n: { left: 'w', right: 'e' }, e: { left: 'n', right: 's' }, s: { left: 'e', right: 'w' }, w: { left: 's', right: 'n' },
};

export const vec = (v: Vec3): V3 => [v[0], v[1], v[2]];
export { WORLD, type Fr };
