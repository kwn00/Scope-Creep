/**
 * "Room box minus openings": for one face of a room (a wall, the floor, the ceiling) finds where there really is a
 * surface to put something on, and what has to stay free: doors and their status lamps, windows, passages, solids that
 * abut the wall, signs, things hanging on it.
 *
 * Local coordinates of a face: x to the reader's right, y up (walls: metres above the floor of the room; floor: north
 * is up; ceiling: south is up), z out of the face into the room. Always right-handed.
 */
import type { ArchBox, DecorDef, Vec2, WallSide } from '../../types';
import type { Analysis, Axis, FakeWindow, Opening, Solid } from '../detail/analyze';
import { frame, type Fr, type V2, type V3 } from './mesh';

export type FaceId = WallSide | 'floor' | 'ceiling';
/** x0, y0, x1, y1 */
export type R4 = [number, number, number, number];

export type HoleKind = 'door' | 'doorway' | 'window' | 'gap' | 'front' | 'lamp' | 'sign' | 'hung' | 'light' | 'beam' | 'pier';
export interface Hole {
  kind: HoleKind;
  r: R4;
  /** How far a thing on the wall reaches into the room; pieces deeper than `clear` must leave it out. */
  clear: number;
  opening?: Opening;
  fake?: FakeWindow;
  /** Glass wall or roof that is part of the face. */
  pane?: Solid;
}

const EPS = 1e-4;
export const overlap = (a: R4, b: R4): boolean => a[0] < b[2] - EPS && a[2] > b[0] + EPS && a[1] < b[3] - EPS && a[3] > b[1] + EPS;
export const grown = (r: R4, m: number, my = m): R4 => [r[0] - m, r[1] - my, r[2] + m, r[3] + my];

// ───────────────────────────── rectangle sets ─────────────────────────────

/** A set of axis-aligned rectangles, stored as an irregular grid. */
export class Region {
  readonly xs: number[];
  readonly ys: number[];
  private readonly on: Uint8Array;
  private readonly w: number;
  private readonly h: number;

  /** `bounds` ∩ ∪ `add` ∖ ∪ `cut`. Without `add`: all of the bounds. */
  constructor(readonly bounds: R4, add: R4[] | null, cut: R4[]) {
    const [x0, y0, x1, y1] = bounds;
    const xs = [x0, x1], ys = [y0, y1];
    const take = (r: R4): void => {
      if (!overlap(r, bounds)) return;
      xs.push(Math.max(x0, r[0]), Math.min(x1, r[2]));
      ys.push(Math.max(y0, r[1]), Math.min(y1, r[3]));
    };
    add?.forEach(take);
    cut.forEach(take);
    this.xs = unique(xs);
    this.ys = unique(ys);
    this.w = Math.max(0, this.xs.length - 1);
    this.h = Math.max(0, this.ys.length - 1);
    this.on = new Uint8Array(this.w * this.h);
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const cx = (this.xs[i] + this.xs[i + 1]) / 2, cy = (this.ys[j] + this.ys[j + 1]) / 2;
      const inside = (r: R4): boolean => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3];
      if ((!add || add.some(inside)) && !cut.some(inside)) this.on[j * this.w + i] = 1;
    }
  }

  has(x: number, y: number): boolean {
    const i = cell(this.xs, x), j = cell(this.ys, y);
    return i >= 0 && j >= 0 && this.on[j * this.w + i] === 1;
  }

  get empty(): boolean {
    return !this.on.includes(1);
  }

  area(): number {
    let a = 0;
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (this.on[j * this.w + i]) a += (this.xs[i + 1] - this.xs[i]) * (this.ys[j + 1] - this.ys[j]);
    return a;
  }

  /** The rows cy where the column [x0, x1] is completely covered. */
  column(x0: number, x1: number, y0 = -Infinity, y1 = Infinity): Vec2[] {
    return runs(this.ys, this.h, y0, y1, (j) => this.all(j, true, x0, x1));
  }
  /** The parts of the row [y0, y1] that are completely covered. */
  row(y0: number, y1: number, x0 = -Infinity, x1 = Infinity): Vec2[] {
    return runs(this.xs, this.w, x0, x1, (i) => this.all(i, false, y0, y1));
  }
  private all(k: number, col: boolean, a: number, b: number): boolean {
    const g = col ? this.xs : this.ys;
    const n = col ? this.w : this.h;
    if (a < g[0] - 1e-3 || b > g[g.length - 1] + 1e-3) return false;
    for (let m = 0; m < n; m++) {
      if (g[m + 1] <= a + EPS || g[m] >= b - EPS) continue;
      if (!this.on[col ? k * this.w + m : m * this.w + k]) return false;
    }
    return true;
  }

  /** Few big rectangles that cover the set. */
  rects(): R4[] {
    const left = this.on.slice();
    const out: R4[] = [];
    for (;;) {
      let best = 0, res: [number, number, number, number] | null = null;
      const height = new Int32Array(this.w);
      for (let j = 0; j < this.h; j++) {
        for (let i = 0; i < this.w; i++) height[i] = left[j * this.w + i] ? height[i] + 1 : 0;
        for (let i = 0; i < this.w; i++) {
          let m = height[i];
          for (let k = i; k < this.w && m > 0; k++) {
            m = Math.min(m, height[k]);
            if (m === 0) break;
            const a = (this.xs[k + 1] - this.xs[i]) * (this.ys[j + 1] - this.ys[j + 1 - m]);
            if (a > best * (1 + 1e-9)) {
              best = a;
              res = [i, j + 1 - m, k + 1, j + 1];
            }
          }
        }
      }
      if (!res) return out;
      const [a, b, c, d] = res;
      for (let j = b; j < d; j++) left.fill(0, j * this.w + a, j * this.w + c);
      out.push([this.xs[a], this.ys[b], this.xs[c], this.ys[d]]);
    }
  }

  /** Border segments with the direction that leads out of the set, and whether their ends are convex corners. */
  edges(): Array<{ a: V2; b: V2; n: V2; ca: number; cb: number }> {
    const out: Array<{ a: V2; b: V2; n: V2; ca: number; cb: number }> = [];
    const on = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < this.w && j < this.h && this.on[j * this.w + i] === 1;
    // horizontal borders
    for (let j = 0; j <= this.h; j++) for (const up of [1, -1]) {
      let i = 0;
      while (i < this.w) {
        const edge = (k: number): boolean => (up > 0 ? on(k, j - 1) && !on(k, j) : on(k, j) && !on(k, j - 1));
        if (!edge(i)) { i++; continue; }
        const s = i;
        while (i < this.w && edge(i)) i++;
        const side = up > 0 ? j : j - 1;
        out.push({ a: [this.xs[s], this.ys[j]], b: [this.xs[i], this.ys[j]], n: [0, up], ca: on(s - 1, side) ? -1 : 1, cb: on(i, side) ? -1 : 1 });
      }
    }
    for (let i = 0; i <= this.w; i++) for (const r of [1, -1]) {
      let j = 0;
      while (j < this.h) {
        const edge = (k: number): boolean => (r > 0 ? on(i - 1, k) && !on(i, k) : on(i, k) && !on(i - 1, k));
        if (!edge(j)) { j++; continue; }
        const s = j;
        while (j < this.h && edge(j)) j++;
        const side = r > 0 ? i : i - 1;
        out.push({ a: [this.xs[i], this.ys[s]], b: [this.xs[i], this.ys[j]], n: [r, 0], ca: on(side, s - 1) ? -1 : 1, cb: on(side, j) ? -1 : 1 });
      }
    }
    return out;
  }
}

function unique(v: number[]): number[] {
  v.sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of v) if (!out.length || x - out[out.length - 1] > EPS) out.push(x);
  return out;
}
function cell(g: number[], v: number): number {
  for (let i = 0; i + 1 < g.length; i++) if (v >= g[i] && v <= g[i + 1]) return i;
  return -1;
}
function runs(g: number[], n: number, a: number, b: number, ok: (i: number) => boolean): Vec2[] {
  const out: Vec2[] = [];
  let s = NaN;
  for (let i = 0; i <= n; i++) {
    const good = i < n && g[i + 1] > a + EPS && g[i] < b - EPS && ok(i);
    if (good && Number.isNaN(s)) s = Math.max(a, g[i]);
    if (!good && !Number.isNaN(s)) {
      const e = Math.min(b, g[i]);
      if (e - s > EPS) out.push([s, e]);
      s = NaN;
    }
  }
  return out;
}

// ───────────────────────────── faces of a room ─────────────────────────────

const UPRIGHT: Record<FaceId, { u: V3; v: V3; w: V3 }> = {
  n: { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] },
  s: { u: [-1, 0, 0], v: [0, 1, 0], w: [0, 0, -1] },
  w: { u: [0, 0, -1], v: [0, 1, 0], w: [1, 0, 0] },
  e: { u: [0, 0, 1], v: [0, 1, 0], w: [-1, 0, 0] },
  floor: { u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] },
  ceiling: { u: [1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] },
};

export class Face {
  readonly f: Fr;
  /** Normal axis (0 x, 1 y, 2 z), sign of the normal, plane coordinate. */
  readonly axis: 0 | 1 | 2;
  readonly sign: 1 | -1;
  readonly plane: number;
  /** All of the face in local coordinates. */
  readonly all: R4;
  /** Where a solid is behind the face and air in front. */
  readonly backed: R4[] = [];
  readonly holes: Hole[] = [];
  /** Solids whose face this is. */
  readonly solids = new Set<Solid>();

  constructor(readonly a: Analysis, readonly box: ArchBox, readonly id: FaceId) {
    const [x0, y0, z0, x1, y1, z1] = box;
    const { u, v, w } = UPRIGHT[id];
    this.axis = id === 'n' || id === 's' ? 2 : id === 'e' || id === 'w' ? 0 : 1;
    this.sign = (w[this.axis] > 0 ? 1 : -1) as 1 | -1;
    this.plane = { n: z0, s: z1, w: x0, e: x1, floor: y0, ceiling: y1 }[id];
    const o: V3 = [0, 0, 0];
    o[this.axis] = this.plane;
    if (this.axis !== 1) o[1] = y0;
    this.f = frame(o, u, v, w);
    this.all = this.rectOf([x0, y0, z0], [x1, y1, z1]);
    this.scan();
  }

  /** Local x of a world coordinate along the face. */
  x(world: number): number {
    return this.id === 's' || this.id === 'w' ? -world : world;
  }
  /** Local interval of a world interval. */
  span(s: Vec2): Vec2 {
    const a = this.x(s[0]), b = this.x(s[1]);
    return a < b ? [a, b] : [b, a];
  }
  /** World coordinate along the wall of a local x. */
  world(x: number): number {
    return this.x(x);
  }
  local(p: V3): V3 {
    const { o, u, v, w } = this.f;
    const d: V3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    return [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2], d[0] * w[0] + d[1] * w[1] + d[2] * w[2]];
  }
  /** Footprint of a world box on the face. */
  rectOf(a: V3, b: V3): R4 {
    const p = this.local(a), q = this.local(b);
    return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
  }
  private solidRect(s: Solid): R4 {
    return this.rectOf([s.b.x0, s.b.y0, s.b.z0], [s.b.x1, s.b.y1, s.b.z1]);
  }

  private scan(): void {
    const { a, axis, sign, plane } = this;
    const lo = (s: Solid): number => (axis === 0 ? s.b.x0 : axis === 1 ? s.b.y0 : s.b.z0);
    const hi = (s: Solid): number => (axis === 0 ? s.b.x1 : axis === 1 ? s.b.y1 : s.b.z1);
    const wall = axis !== 1;
    for (const s of a.solids) {
      if (!s.visible || s.rotated) continue;
      const r = this.solidRect(s);
      if (!overlap(r, this.all)) continue;
      const front = sign > 0 ? hi(s) : lo(s), back = sign > 0 ? lo(s) : hi(s);
      const d = (front - plane) * sign; // > 0: reaches into the room
      const e = (back - plane) * sign;
      if (Math.abs(d) < 0.03 && e < -0.005) {
        if (s.mat === 'glass') this.holes.push({ kind: 'window', r, clear: 0, pane: s });
        else if (s.mat === 'skyWindow') this.holes.push({ kind: wall ? 'window' : 'light', r, clear: 0 });
        else if (s.mat !== 'void' && s.mat !== 'lightPanel') {
          this.backed.push(r);
          this.solids.add(s);
        }
        continue;
      }
      if (d > 0.03 && e < 0.03) {
        // stands against the face (counter, slab, partition) or is a thin thing on it
        if (s.mat === 'trim' && wall) continue;
        if (s.mat === 'lightPanel') this.holes.push({ kind: 'light', r, clear: 0 });
        else if (s.mat === 'glass') this.holes.push({ kind: 'front', r, clear: 0 });
        else if (s.mat === 'skyWindow') this.holes.push({ kind: 'window', r, clear: 0 });
        else if (s.mat !== 'hazard') this.holes.push({ kind: 'front', r, clear: 0 });
      } else if (d > 0 && e < 0.03 && (s.mat === 'lightPanel' || s.mat === 'skyWindow')) this.holes.push({ kind: s.mat === 'lightPanel' ? 'light' : 'window', r, clear: 0 });
    }
    if (wall) this.scanWall();
    else if (this.id === 'floor') {
      for (const e of a.def.elements) {
        if (e.type === 'plate') {
          const [sx, sz] = e.size ?? [1.4, 1.4];
          if (Math.abs(e.pos[1] - plane) < 0.1) this.holes.push({ kind: 'front', r: grown(this.rectOf([e.pos[0] - sx / 2, 0, e.pos[2] - sz / 2], [e.pos[0] + sx / 2, 0, e.pos[2] + sz / 2]), 0.1), clear: 0 });
        } else if (e.type === 'exit' && Math.abs(e.pos[1] - plane) < 0.1) {
          const [sx, , sz] = e.size ?? [1.6, 2.6, 1.6];
          const m = Math.max(sx, sz) / 2 + 0.2;
          this.holes.push({ kind: 'front', r: this.rectOf([e.pos[0] - m, 0, e.pos[2] - m], [e.pos[0] + m, 0, e.pos[2] + m]), clear: 0 });
        }
      }
    }
  }

  private scanWall(): void {
    const { a, axis, sign, plane } = this;
    const run: Axis = axis === 2 ? 'x' : 'z';
    const y0 = this.box[1];
    const rect = (s0: number, s1: number, b0: number, b1: number): R4 => {
      const [p, q] = this.span([s0, s1]);
      return [p, b0 - y0, q, b1 - y0];
    };
    for (const o of a.openings) {
      if (o.axis !== run || Math.abs(o.c + (sign * o.t) / 2 - plane) > 0.03) continue;
      const r = rect(o.s0, o.s1, o.y0, o.y1);
      if (!overlap(r, grown(this.all, 0.01))) continue;
      this.holes.push({ kind: o.kind, r, clear: 0, opening: o });
      if (o.kind === 'door') this.holes.push({ kind: 'lamp', r: [(r[0] + r[2]) / 2 - 0.36, r[3], (r[0] + r[2]) / 2 + 0.36, r[3] + 0.24], clear: 0.01 });
    }
    for (const w of a.fakeWindows) {
      if (w.axis !== run || w.n !== sign || Math.abs(w.wallFace - plane) > 0.03) continue;
      const m = w.framed ? Math.max(0, w.y0 - w.frameBottom) : 0;
      const r = grown(rect(w.s0, w.s1, w.y0, w.y1), m);
      if (overlap(r, this.all)) this.holes.push({ kind: 'window', r, clear: 0, fake: w });
    }
    for (const e of a.def.elements) {
      if (e.type === 'sign') {
        const p = this.local(e.pos);
        const yaw = (((e.rotY ?? 0) % 360) + 360) % 360;
        const want = { n: 0, w: 90, s: 180, e: 270 }[this.id as WallSide];
        if (Math.abs(p[2]) > 0.12 || Math.abs(((yaw - want + 540) % 360) - 180) > 5) continue;
        const r: R4 = [p[0] - e.size[0] / 2, p[1] - e.size[1] / 2, p[0] + e.size[0] / 2, p[1] + e.size[1] / 2];
        if (overlap(r, this.all)) this.holes.push({ kind: 'sign', r, clear: Math.max(0.004, p[2] - 0.006) });
      } else if (e.type === 'decor') {
        const h = this.hung(e);
        if (h) this.holes.push(h);
      } else if (e.type === 'beam') {
        for (const q of [e.from, e.to]) {
          const p = this.local(q);
          if (Math.abs(p[2]) < 0.3) this.holes.push({ kind: 'beam', r: [p[0] - 0.2, p[1] - 0.2, p[0] + 0.2, p[1] + 0.2], clear: 0.004 });
        }
      } else if (e.type === 'exit') {
        const [sx, sy, sz] = e.size ?? [1.6, 2.6, 1.6];
        const m = Math.max(sx, sz) / 2 + 0.24;
        const p = this.local(e.pos);
        // in front of this wall, not behind it in the next room
        if (p[2] > 0 && p[2] - m < 0.06) this.holes.push({ kind: 'front', r: [p[0] - m, p[1], p[0] + m, p[1] + sy + 0.42], clear: 0.014 }); // thin cladding runs on behind the lift
      }
    }
  }

  /** Decor hanging flat on this wall. */
  private hung(d: DecorDef): Hole | null {
    const p = this.local(d.pos);
    const yaw = ((d.rotY ?? 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const ex = (c * d.size[0] + s * d.size[2]) / 2, ez = (s * d.size[0] + c * d.size[2]) / 2;
    const half = this.axis === 2 ? ex : ez, deep = this.axis === 2 ? ez : ex;
    const back = p[2] - deep;
    if (back > 0.07 || back < -0.08 || deep > 0.3 || p[1] - d.size[1] / 2 < 0.25) return null;
    const r: R4 = [p[0] - half, p[1] - d.size[1] / 2, p[0] + half, p[1] + d.size[1] / 2];
    // slim things (frames, clocks) may stand on a cladding; it only must not come through them
    return overlap(r, this.all) ? { kind: 'hung', r, clear: Math.max(0.01, p[2] + deep * 0.4) } : null;
  }

  /**
   * Surface for something that is `depth` thick: minus openings (with `margin` around them), solids, and the signs
   * and hung things that would drown in it. `glass`: glazing carries it too (things that hang below a glass roof). `piers`: stop at pilasters.
   */
  region(o: { x?: Vec2; y?: Vec2; depth?: number; margin?: (h: Hole) => number; ignore?: (h: Hole) => boolean; glass?: boolean; piers?: boolean } = {}): Region {
    const b: R4 = [
      Math.max(this.all[0], o.x?.[0] ?? -Infinity), Math.max(this.all[1], o.y?.[0] ?? -Infinity),
      Math.min(this.all[2], o.x?.[1] ?? Infinity), Math.min(this.all[3], o.y?.[1] ?? Infinity),
    ];
    const depth = o.depth ?? 0;
    const cut: R4[] = [];
    for (const h of this.holes) {
      if (h.kind === 'pier' ? !o.piers : h.clear > 0 && depth <= h.clear + 1e-4) continue;
      if (o.ignore?.(h) || (o.glass && h.pane)) continue;
      const m = o.margin?.(h) ?? DEFAULT_MARGIN[h.kind];
      cut.push(grown(h.r, m));
    }
    return new Region(b, o.glass ? [...this.backed, ...this.holes.flatMap((h) => (h.pane ? [h.r] : []))] : this.backed, cut);
  }

  /** Real openings (doors, passages, windows) with a frame around them. */
  openings(kind: 'doors' | 'windows' | 'all' = 'all'): Hole[] {
    return this.holes.filter((h) => (h.kind === 'door' || h.kind === 'doorway' ? kind !== 'windows' : h.kind === 'window' && kind !== 'doors' && (!!h.opening || !!h.fake)));
  }
  /** Glass walls that are not the pane of a window. */
  panes(): Hole[] {
    const w = this.openings('windows');
    return this.holes.filter((h) => h.pane && !w.some((o) => overlap(o.r, h.r)));
  }
}

/** Room for the automatic casings around openings (src/game/detail/frames.ts), and air around signs. */
export const DEFAULT_MARGIN: Record<HoleKind, number> = {
  door: 0.08, doorway: 0.07, window: 0.075, gap: 0, front: 0, lamp: 0, sign: 0.03, hung: 0.02, light: 0, beam: 0, pier: 0,
};
