/**
 * Geometry of the architecture kit: a sink that collects vertices per material and room, and the solids
 * everything is made of (bevelled boxes, swept profiles, tubes, lathes, extrusions). Edges that light runs over are
 * chamfered with the normals of the neighbouring faces, so they read as rounded and catch a highlight.
 *
 * Long parts are cut every ~0.46 m here: baked light is stored per vertex and the generic refinement of
 * src/lighting would cut slender parts into twice as many pieces.
 *
 * UV: slots get metres with u along the grain; finishes get world-aligned metres (same as applyBoxUVs).
 */
import * as THREE from 'three';
import { FINISHES } from '../../art/pbr/finishes';
import type { ArchMat, FinishName } from '../../types';

export type V3 = [number, number, number];
export type V2 = [number, number];

/** Longest piece of a slender part (just under MAX_EDGE of src/lighting/receivers.ts). */
export const SEG = 0.462;
const segs = (len: number): number => Math.max(1, Math.ceil(len / SEG - 1e-6));

// ───────────────────────────── vectors, frames ─────────────────────────────

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Local axes in world space; `flip` = left-handed (winding is corrected, nobody else needs to care). */
export interface Fr { o: V3; u: V3; v: V3; w: V3; flip: boolean }
export function frame(o: V3, u: V3, v: V3, w: V3): Fr {
  return { o, u, v, w, flip: dot(cross(u, v), w) < 0 };
}
export const WORLD: Fr = frame([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
export const at = (f: Fr, x: number, y: number, z: number): V3 => [
  f.o[0] + f.u[0] * x + f.v[0] * y + f.w[0] * z,
  f.o[1] + f.u[1] * x + f.v[1] * y + f.w[1] * z,
  f.o[2] + f.u[2] * x + f.v[2] * y + f.w[2] * z,
];
const dirOf = (f: Fr, x: number, y: number, z: number): V3 => [
  f.u[0] * x + f.v[0] * y + f.w[0] * z,
  f.u[1] * x + f.v[1] * y + f.w[1] * z,
  f.u[2] * x + f.v[2] * y + f.w[2] * z,
];
/** The same axes at another point (local coordinates). */
export const moved = (f: Fr, x: number, y: number, z: number): Fr => ({ ...f, o: at(f, x, y, z) });
/** Turned by `deg` around its w axis. */
export function turned(f: Fr, deg: number): Fr {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return { ...f, u: dirOf(f, c, s, 0), v: dirOf(f, -s, c, 0) };
}
/** Frame at `o` whose w axis is `dir`. */
export function along(o: V3, dir: V3, up: V3 = [0, 1, 0]): Fr {
  const w = norm(dir);
  const u = norm(cross(Math.abs(dot(w, up)) > 0.98 ? (Math.abs(w[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]) : up, w));
  return frame(o, u, cross(w, u), w);
}
/** Upright frame turned by `yaw` radians about +Y. */
export function yawed(o: V3, yaw: number): Fr {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return frame(o, [c, 0, -s], [0, 1, 0], [s, 0, c]);
}

// ───────────────────────────── materials ─────────────────────────────

export interface MatRef {
  name: string;
  finish: boolean;
  turn: 0 | 90;
  scale: number;
  /** Factor on the roughness of a finish. */
  matte: number;
  /** Vertex colour (linear). */
  rgb: V3;
  /** Colour that is part of the material (glazes and palettes: their joints and mates depend on it). */
  tint: string;
  /** Finish that divides itself into slabs: their size (m). */
  slab: V2 | null;
}

const _c = new THREE.Color();
export function rgbOf(css: string): V3 {
  _c.set(css);
  return [_c.r, _c.g, _c.b];
}

/** Finishes whose tint is more than a factor. */
const OWN_TINT = new Set<string>(['glazedBrick', 'zellige', 'subway', 'checker', 'carpetPatch', 'raisedFloor', 'feltPanel', 'carpetPlush']);
const slabs = new Map<string, V2 | null>();

export function finishRef(name: FinishName, css?: string, turn: 0 | 90 = 0, scale = 1, matte = 1): MatRef {
  const spec = FINISHES[name];
  if (!spec) return { name: 'plaster', finish: true, turn: 0, scale: 1, matte: 1, rgb: rgbOf(css ?? '#ebe6dc'), tint: '#ffffff', slab: null };
  let size = slabs.get(name);
  if (size === undefined) slabs.set(name, (size = (spec.surface(new THREE.Color('#ffffff')) as { slabs?: { size: [number, number] } }).slabs?.size ?? null));
  const own = OWN_TINT.has(name);
  return { name, finish: true, turn, scale, matte, rgb: own ? [1, 1, 1] : rgbOf(css ?? spec.color), tint: own ? css ?? spec.color : '#ffffff', slab: size && [size[0] * scale, size[1] * scale] };
}

/** Slots whose name says a colour that their texture does not have: brass is the plain metal set, white without a tint. */
const SLOT_COLOR: Record<string, string> = { brass: '#d9a85c' };

const parsed = new Map<string, MatRef>();
/** 'walnut#c9a27e' → slot, linear colour. */
export function parseMat(m: ArchMat | string): MatRef {
  let r = parsed.get(m);
  if (!r) {
    const i = m.indexOf('#');
    const name = i < 0 ? m : m.slice(0, i);
    const css = i < 0 ? SLOT_COLOR[name] : m.slice(i);
    r = Object.prototype.hasOwnProperty.call(FINISHES, name)
      ? finishRef(name as FinishName, css)
      : { name, finish: false, turn: 0, scale: 1, matte: 1, rgb: css ? rgbOf(css) : [1, 1, 1], tint: '', slab: null };
    parsed.set(m, r);
  }
  return r;
}

/** Bucket key: 'paint', 'glow', 'f:brick|0|1|1|#ffffff'. */
export const keyOf = (m: MatRef): string => (m.finish ? `f:${m.name}|${m.turn}|${m.scale}|${m.matte}|${m.tint}` : m.name);

// ───────────────────────────── sink ─────────────────────────────

export interface Bucket { key: string; room: number; shadow: boolean; pos: number[]; nrm: number[]; uv: number[]; col: number[]; idx: number[] }

function worldUV(p: V3, n: V3): V2 {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ax >= ay && ax >= az) return [n[0] > 0 ? -p[2] : p[2], p[1]];
  if (ay >= az) return [p[0], n[1] > 0 ? -p[2] : p[2]];
  return [n[2] > 0 ? p[0] : -p[0], p[1]];
}

/** Writes into one bucket with one colour. */
export class Pen {
  constructor(readonly b: Bucket, readonly rgb: V3, readonly world: boolean, readonly du = 0, readonly dv = 0, readonly slab: V2 | null = null) {}
  /** Brighter / darker copy with another part of the grain. */
  tone(k: number, du = this.du, dv = this.dv): Pen {
    return new Pen(this.b, mul(this.rgb, k), this.world, du, dv, this.slab);
  }
  tint(rgb: V3): Pen {
    return new Pen(this.b, [this.rgb[0] * rgb[0], this.rgb[1] * rgb[1], this.rgb[2] * rgb[2]], this.world, this.du, this.dv, this.slab);
  }
  /** For slabbed finishes: a pen that cuts a face with these corners out of ONE slab, if it is big enough. */
  within(n: V3, a: V3, b: V3): Pen {
    if (!this.slab) return this;
    const p = worldUV(a, n), q = worldUV(b, n);
    const u0 = Math.min(p[0], q[0]), v0 = Math.min(p[1], q[1]);
    const w = Math.abs(p[0] - q[0]), h = Math.abs(p[1] - q[1]);
    const [sw, sh] = this.slab;
    if (w > sw * 0.99 && h > sh * 0.99) return this;
    // some slab, always the same for the same place
    const k = Math.abs(Math.round(a[0] * 71 + a[1] * 137 + a[2] * 59 + this.du * 13));
    const du = w > sw * 0.99 ? 0 : (k % 23) * sw + (sw - w) * (0.2 + 0.6 * ((k % 7) / 7)) - u0, dv = h > sh * 0.99 ? 0 : (k % 11) * sh + (sh - h) * (0.2 + 0.6 * ((k % 5) / 5)) - v0;
    return new Pen(this.b, this.rgb, this.world, du, dv, this.slab);
  }
  vert(p: V3, n: V3, u: number, v: number): number {
    const b = this.b;
    const i = b.pos.length / 3;
    b.pos.push(p[0], p[1], p[2]);
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    b.nrm.push(n[0] / l, n[1] / l, n[2] / l);
    if (this.world) {
      const t = worldUV(p, n);
      b.uv.push(t[0] + this.du, t[1] + this.dv);
    } else b.uv.push(u + this.du, v + this.dv);
    b.col.push(this.rgb[0], this.rgb[1], this.rgb[2]);
    return i;
  }
  /** Vertex in a frame. */
  put(f: Fr, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    return this.vert(at(f, x, y, z), dirOf(f, nx, ny, nz), u, v);
  }
  tri(a: number, b: number, c: number): void {
    this.b.idx.push(a, b, c);
  }
  /** Triangle turned so that it faces the way its vertex normals do. */
  face(a: number, b: number, c: number): void {
    const P = this.b.pos, N = this.b.nrm;
    const ax = P[b * 3] - P[a * 3], ay = P[b * 3 + 1] - P[a * 3 + 1], az = P[b * 3 + 2] - P[a * 3 + 2];
    const bx = P[c * 3] - P[a * 3], by = P[c * 3 + 1] - P[a * 3 + 1], bz = P[c * 3 + 2] - P[a * 3 + 2];
    const gx = ay * bz - az * by, gy = az * bx - ax * bz, gz = ax * by - ay * bx;
    const d = gx * (N[a * 3] + N[b * 3] + N[c * 3]) + gy * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + gz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    if (gx * gx + gy * gy + gz * gz < 1e-20) return;
    if (d >= 0) this.b.idx.push(a, b, c);
    else this.b.idx.push(a, c, b);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.face(a, b, c);
    this.face(a, c, d);
  }
}

export class Sink {
  readonly buckets = new Map<string, Bucket>();
  /** Room the next pieces belong to: meshes are split by room so that rooms out of sight are not drawn. */
  room = 0;

  pen(mat: ArchMat | string | MatRef, o: { rgb?: V3 } = {}): Pen {
    const m = typeof mat === 'string' ? parseMat(mat) : mat;
    const rgb = o.rgb ? ([m.rgb[0] * o.rgb[0], m.rgb[1] * o.rgb[1], m.rgb[2] * o.rgb[2]] as V3) : m.rgb;
    return new Pen(this.bucket(keyOf(m), !NO_SHADOW.has(m.name)), rgb, m.finish, 0, 0, m.slab);
  }

  bucket(key: string, shadow: boolean): Bucket {
    const id = `${key}|${this.room}|${shadow ? 1 : 0}`;
    let b = this.buckets.get(id);
    if (!b) this.buckets.set(id, (b = { key, room: this.room, shadow, pos: [], nrm: [], uv: [], col: [], idx: [] }));
    return b;
  }

  get triangles(): number {
    let n = 0;
    for (const b of this.buckets.values()) n += b.idx.length / 3;
    return n;
  }
}
const NO_SHADOW = new Set(['glow', 'enamel', 'emit', 'clear', 'frost', 'stain']);

// ───────────────────────────── boxes ─────────────────────────────

/** Faces of a box, for `hide`. */
export const PX = 1, NX = 2, PY = 4, NY = 8, PZ = 16, NZ = 32;

export interface SlabOpts {
  /** Chamfer (m); default 0.002, 0 = sharp. */
  bevel?: number;
  /** Faces nobody sees. */
  hide?: number;
  /** Axis the grain runs along: 0 x, 1 y, 2 z. Default: the longest. */
  grain?: 0 | 1 | 2;
  /** Do not cut into pieces (tiny parts, unlit). */
  whole?: boolean;
}

/** Bevelled box in frame coordinates. */
export function slab(p: Pen, f: Fr, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, o: SlabOpts = {}): void {
  const lo: V3 = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)];
  const hi: V3 = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
  const L: V3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  if (!(L[0] > 1e-5 && L[1] > 1e-5 && L[2] > 1e-5)) return;
  const bev = Math.min(o.bevel ?? 0.002, 0.45 * Math.min(L[0], L[1], L[2]));
  const hide = o.hide ?? 0;
  const g = o.grain ?? (L[0] >= L[1] && L[0] >= L[2] ? 0 : L[1] >= L[2] ? 1 : 2);
  const seen = (a: number, s: number): boolean => !(hide & (1 << (a * 2 + (s > 0 ? 0 : 1))));
  const N: V3 = [o.whole ? 1 : segs(L[0]), o.whole ? 1 : segs(L[1]), o.whole ? 1 : segs(L[2])];
  const pa = (g + 1) % 3, qa = (g + 2) % 3; // around the grain
  const uvOf = (a: number, s: number, c: V3): V2 => {
    if (a === g) return [c[pa] - lo[pa], c[qa] - lo[qa]];
    // the four sides unrolled: no stretch over the chamfers
    if (a === qa) return [c[g], s > 0 ? c[pa] : hi[pa] + L[qa] + (hi[pa] - c[pa])];
    return [c[g], s > 0 ? hi[pa] + (hi[qa] - c[qa]) : lo[pa] - (hi[qa] - c[qa])];
  };
  // vertices of a face: grid[i][j] along (b, c)
  const grid = new Map<number, number[][]>();
  const coord = (ax: number, i: number, minus: boolean, plus: boolean): number => {
    if (i === 0) return lo[ax] + (minus ? bev : 0);
    if (i === N[ax]) return hi[ax] - (plus ? bev : 0);
    return lo[ax] + (L[ax] * i) / N[ax];
  };
  for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
    if (!seen(a, s)) continue;
    const b = (a + 1) % 3, c = (a + 2) % 3;
    const rows: number[][] = [];
    const nrm: V3 = [0, 0, 0];
    nrm[a] = s;
    const q: V3 = [0, 0, 0];
    q[a] = s > 0 ? hi[a] : lo[a];
    const pen = p.slab ? p.within(dirOf(f, nrm[0], nrm[1], nrm[2]), at(f, ...corner(a, b, c, q[a], lo[b], lo[c])), at(f, ...corner(a, b, c, q[a], hi[b], hi[c]))) : p;
    for (let i = 0; i <= N[b]; i++) {
      const row: number[] = [];
      q[b] = coord(b, i, bev > 0 && seen(b, -1), bev > 0 && seen(b, 1));
      for (let j = 0; j <= N[c]; j++) {
        q[c] = coord(c, j, bev > 0 && seen(c, -1), bev > 0 && seen(c, 1));
        const t = uvOf(a, s, q);
        row.push(pen.put(f, q[0], q[1], q[2], nrm[0], nrm[1], nrm[2], t[0], t[1]));
      }
      rows.push(row);
    }
    for (let i = 0; i < N[b]; i++) for (let j = 0; j < N[c]; j++) p.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
    grid.set(a * 2 + (s > 0 ? 0 : 1), rows);
  }
  if (!(bev > 0)) return;
  /** Vertex of face (a, s) at the border towards (b, t), k-th along the third axis. */
  const border = (a: number, s: number, b: number, t: number, k: number): number => {
    const rows = grid.get(a * 2 + (s > 0 ? 0 : 1))!;
    const e = t > 0 ? N[b] : 0;
    return (a + 1) % 3 === b ? rows[e][k] : rows[k][e];
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (const s of [1, -1]) for (const t of [1, -1]) {
      if (!seen(a, s) || !seen(b, t)) continue;
      for (let k = 0; k < N[c]; k++) p.quad(border(a, s, b, t, k), border(a, s, b, t, k + 1), border(b, t, a, s, k + 1), border(b, t, a, s, k));
    }
  }
  for (const s of [1, -1]) for (const t of [1, -1]) for (const r of [1, -1]) {
    if (!seen(0, s) || !seen(1, t) || !seen(2, r)) continue;
    p.face(border(0, s, 1, t, r > 0 ? N[2] : 0), border(1, t, 2, r, s > 0 ? N[0] : 0), border(2, r, 0, s, t > 0 ? N[1] : 0));
  }
}

function corner(a: number, b: number, c: number, x: number, y: number, z: number): V3 {
  const q: V3 = [0, 0, 0];
  q[a] = x;
  q[b] = y;
  q[c] = z;
  return q;
}

/** Box from two world corners. */
export function boxAt(p: Pen, a: V3, b: V3, o: SlabOpts = {}): void {
  slab(p, WORLD, a[0], b[0], a[1], b[1], a[2], b[2], o);
}

/** Box around a line between two points: `w` across (horizontal), `h` up. */
export function bar(p: Pen, a: V3, b: V3, w: number, h: number, o: SlabOpts & { up?: V3 } = {}): void {
  const L = len(sub(b, a));
  if (L < 1e-4) return;
  slab(p, along(a, sub(b, a), o.up), -w / 2, w / 2, -h / 2, h / 2, 0, L, { grain: 2, ...o });
}

// ───────────────────────────── profiles ─────────────────────────────

export interface ProfileV { x: number; y: number; nx: number; ny: number; v: number }
/** Vertices in pairs: every even / odd couple is a strip. */
export type Profile = ProfileV[];

/**
 * Outline (x out of the wall, y up) with the surface to the RIGHT of the direction of travel. Corners sharper than
 * `smooth` degrees get a chamfer of `bevel`; flatter ones are shaded round.
 */
export function profile(pts: V2[], o: { bevel?: number; smooth?: number; closed?: boolean } = {}): Profile {
  const bevel = o.bevel ?? 0.002;
  const cosS = Math.cos(((o.smooth ?? 38) * Math.PI) / 180);
  const src = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 1e-6);
  const closed = o.closed === true;
  const n = src.length;
  const S: Array<{ a: V2; b: V2; d: V2; n: V2; l: number }> = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = src[i], b = src[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const d: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    S.push({ a, b, d, n: [d[1], -d[0]], l });
  }
  const out: Profile = [];
  let v = 0;
  const m = S.length;
  const joint = (i: number, j: number): 'end' | 'round' | 'sharp' => {
    if (!closed && (i < 0 || j >= m)) return 'end';
    const p = S[(i + m) % m], q = S[j % m];
    return p.n[0] * q.n[0] + p.n[1] * q.n[1] > cosS ? 'round' : 'sharp';
  };
  const avg = (i: number, j: number): V2 => {
    const p = S[(i + m) % m], q = S[j % m];
    const x = p.n[0] + q.n[0], y = p.n[1] + q.n[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  let first: ProfileV | null = null;
  for (let i = 0; i < m; i++) {
    const s = S[i];
    const j0 = joint(i - 1, i), j1 = joint(i, i + 1);
    const cut = Math.min(bevel, s.l * 0.4);
    const c0 = j0 === 'sharp' ? cut : 0, c1 = j1 === 'sharp' ? cut : 0;
    const n0 = j0 === 'round' ? avg(i - 1, i) : s.n, n1 = j1 === 'round' ? avg(i, i + 1) : s.n;
    const A: ProfileV = { x: s.a[0] + s.d[0] * c0, y: s.a[1] + s.d[1] * c0, nx: n0[0], ny: n0[1], v: v + c0 };
    const B: ProfileV = { x: s.b[0] - s.d[0] * c1, y: s.b[1] - s.d[1] * c1, nx: n1[0], ny: n1[1], v: v + s.l - c1 };
    if (j0 === 'sharp' && out.length && bevel > 0) out.push({ ...out[out.length - 1] }, { ...A });
    if (!first) first = A;
    out.push(A, B);
    v += s.l;
  }
  if (closed && first && joint(m - 1, m) === 'sharp' && bevel > 0) out.push({ ...out[out.length - 1] }, { ...first, v });
  return out;
}

/** Points of an arc for profiles and outlines (degrees). */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number, ry = r): V2[] {
  const out: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + r * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}

export interface SweepOpts {
  closed?: boolean;
  /** Path is a smooth curve: shade it round. */
  smooth?: boolean;
  /** Close the ends with the outline (open paths). */
  caps?: boolean;
}

/**
 * Sweep a profile along a path that lies in a plane with normal `up`. The profile's x axis points to the right of the
 * path (seen with `up` towards the viewer, travelling forward), its y axis along `up`. Corners are mitred.
 */
export function sweep(p: Pen, path: V3[], up: V3, prof: Profile, o: SweepOpts = {}): void {
  const n = path.length;
  if (n < 2) return;
  const count = o.closed ? n : n - 1;
  const T: V3[] = [];
  for (let i = 0; i < count; i++) T.push(norm(sub(path[(i + 1) % n], path[i])));
  const X = T.map((t) => norm(cross(t, up)));
  const ring = (i: number): { x: V3; k: number } => {
    // mitre direction at path point i
    const a = i > 0 ? X[i - 1] : o.closed ? X[count - 1] : X[0];
    const b = i < count ? X[i] : o.closed ? X[0] : X[count - 1];
    const s = add(a, b);
    const l = len(s) || 1;
    const m = mul(s, 1 / l);
    return { x: m, k: Math.min(4, 1 / Math.max(0.2, dot(m, b))) };
  };
  let u = 0;
  for (let i = 0; i < count; i++) {
    const A = path[i], B = path[(i + 1) % n];
    const L = len(sub(B, A));
    const m = o.smooth ? 1 : segs(L);
    const r0 = ring(i), r1 = ring(i + 1);
    const rows: number[][] = [];
    for (let k = 0; k <= m; k++) {
      const c = mix3(A, B, k / m);
      const row: number[] = [];
      for (const q of prof) {
        // the ends of the segment lie on the mitre planes, the middle is straight
        const xv = k === 0 ? mul(r0.x, r0.k) : k === m ? mul(r1.x, r1.k) : X[i];
        const nx = o.smooth ? (k === 0 ? r0.x : r1.x) : X[i];
        const pos = add(add(c, xv, q.x), up, q.y);
        const nn = norm(add(mul(nx, q.nx), up, q.ny));
        row.push(p.vert(pos, nn, u + (L * k) / m, q.v));
      }
      rows.push(row);
    }
    for (let k = 0; k < m; k++) for (let j = 0; j + 1 < prof.length; j += 2) p.quad(rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]);
    u += L;
  }
  if (o.caps && !o.closed) {
    for (const end of [0, 1]) {
      const q = end ? path[n - 1] : path[0];
      const x = end ? X[count - 1] : X[0];
      const d = end ? T[count - 1] : mul(T[0], -1);
      const outline: V2[] = [];
      for (const v of prof) {
        const l = outline[outline.length - 1];
        if (!l || Math.hypot(l[0] - v.x, l[1] - v.y) > 1e-5) outline.push([v.x, v.y]);
      }
      if (outline.length > 2) flat(p, { o: q, u: x, v: up, w: d, flip: false }, outline, [], 0);
    }
  }
}

// ───────────────────────────── flat polygons, extrusions ─────────────────────────────

const toVec = (c: V2[]): THREE.Vector2[] => c.map((q) => new THREE.Vector2(q[0], q[1]));
/** Ear clipping; indices into contour followed by the holes. */
export function triangulate(contour: V2[], holes: V2[][]): { pts: V2[]; tris: number[][] } {
  // three wants the contour counter-clockwise and the holes clockwise
  const c = area(contour) < 0 ? contour.slice().reverse() : contour;
  const h = holes.map((q) => (area(q) > 0 ? q.slice().reverse() : q));
  return { pts: [...c, ...h.flat()], tris: THREE.ShapeUtils.triangulateShape(toVec(c), h.map(toVec)) };
}
export function area(c: V2[]): number {
  let a = 0;
  for (let i = 0; i < c.length; i++) {
    const q = c[(i + 1) % c.length];
    a += c[i][0] * q[1] - q[0] * c[i][1];
  }
  return a / 2;
}

/** Polygon in the plane z of a frame; faces +w (`down`: −w). */
export function flat(p: Pen, f: Fr, contour: V2[], holes: V2[][], z: number, down = false): void {
  const { pts, tris } = triangulate(contour, holes);
  const ids = pts.map((q) => p.put(f, q[0], q[1], z, 0, 0, down ? -1 : 1, q[0], q[1]));
  for (const t of tris) p.face(ids[t[0]], ids[t[1]], ids[t[2]]);
}

/** Outline moved inwards by `d` (miter joins; for small bevels of simple outlines). */
export function inset(c: V2[], d: number): V2[] {
  const s = area(c) > 0 ? 1 : -1;
  const n = c.length;
  return c.map((q, i) => {
    const a = c[(i + n - 1) % n], b = c[(i + 1) % n];
    const e1: V2 = [q[0] - a[0], q[1] - a[1]], e2: V2 = [b[0] - q[0], b[1] - q[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    const n1: V2 = [(-e1[1] / l1) * s, (e1[0] / l1) * s], n2: V2 = [(-e2[1] / l2) * s, (e2[0] / l2) * s];
    const m: V2 = [n1[0] + n2[0], n1[1] + n2[1]];
    const k = d / Math.max(0.3, (m[0] * m[0] + m[1] * m[1]) / 2);
    return [q[0] + m[0] * k, q[1] + m[1] * k];
  });
}

/**
 * Plate with an outline and holes between the planes z0 (back) and z1 (front, bevelled). `back`: draw the back too.
 * `round` shades the side walls of curved outlines smoothly.
 */
export function plate(p: Pen, f: Fr, contour: V2[], holes: V2[][], z0: number, z1: number, o: { bevel?: number; back?: boolean; round?: boolean; roundHoles?: boolean } = {}): void {
  const s = z1 > z0 ? 1 : -1;
  const bev = Math.min(o.bevel ?? 0.002, Math.abs(z1 - z0) * 0.45);
  const ins = bev > 0 ? inset(contour, bev) : contour;
  const hin = bev > 0 ? holes.map((h) => inset(h, -bev)) : holes;
  flat(p, f, ins, hin, z1, s < 0);
  if (o.back) flat(p, f, contour, holes, z0, s > 0);
  const wall = (c: V2[], e: V2[], hole: boolean, round: boolean): void => {
    const dir = (area(c) > 0 ? 1 : -1) * (hole ? -1 : 1);
    const n = c.length;
    const N: V2[] = c.map((q, i) => {
      const b = c[(i + 1) % n];
      const l = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1;
      return [((b[1] - q[1]) / l) * dir, (-(b[0] - q[0]) / l) * dir];
    });
    let u = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = c[i], b = c[j];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-6) continue;
      const na = round ? avg2(N[(i + n - 1) % n], N[i]) : N[i], nb = round ? avg2(N[i], N[j]) : N[i];
      const zt = z1 - s * bev;
      const m = segs(Math.abs(zt - z0)), h = segs(l);
      let prev: number[] | null = null;
      for (let k = 0; k <= h; k++) {
        const t = k / h;
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const nn = round ? avg2(na, nb, t) : N[i];
        const row: number[] = [];
        for (let r = 0; r <= m; r++) row.push(p.put(f, x, y, z0 + ((zt - z0) * r) / m, nn[0], nn[1], 0, u + l * t, z0 + ((zt - z0) * r) / m));
        if (bev > 0) row.push(p.put(f, e[i][0] + (e[j][0] - e[i][0]) * t, e[i][1] + (e[j][1] - e[i][1]) * t, z1, 0, 0, s, u + l * t, z1));
        if (prev) for (let r = 0; r + 1 < row.length; r++) p.quad(prev[r], row[r], row[r + 1], prev[r + 1]);
        prev = row;
      }
      u += l;
    }
  };
  wall(contour, ins, false, o.round === true);
  holes.forEach((h, i) => wall(h, hin[i], true, o.roundHoles ?? o.round === true));
}
function avg2(a: V2, b: V2, t = 0.5): V2 {
  const x = a[0] * (1 - t) + b[0] * t, y = a[1] * (1 - t) + b[1] * t;
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

export function circle(cx: number, cy: number, r: number, n: number, turn = 0): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}
export const rect = (x0: number, y0: number, x1: number, y1: number): V2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Rectangle with rounded corners. */
export function roundRect(x0: number, y0: number, x1: number, y1: number, r: number, n = 5): V2[] {
  const q = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  return [...arc(x1 - q, y0 + q, q, -90, 0, n), ...arc(x1 - q, y1 - q, q, 0, 90, n), ...arc(x0 + q, y1 - q, q, 90, 180, n), ...arc(x0 + q, y0 + q, q, 180, 270, n)];
}

// ───────────────────────────── round things ─────────────────────────────

/** Body of revolution around the w axis of `f`: outline [radius, z] with the surface to the right. */
export function lathe(p: Pen, f: Fr, pts: V2[], n = 16, o: { bevel?: number; smooth?: number; arc?: V2 } = {}): void {
  const prof = profile(pts, { bevel: o.bevel ?? 0.0015, smooth: o.smooth ?? 50 });
  const a0 = ((o.arc?.[0] ?? 0) * Math.PI) / 180, a1 = ((o.arc?.[1] ?? 360) * Math.PI) / 180;
  const rows: number[][] = [];
  const R = Math.max(...pts.map((q) => q[0]));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const c = Math.cos(a), s = Math.sin(a);
    rows.push(prof.map((q) => p.put(f, q.x * c, q.x * s, q.y, q.nx * c, q.nx * s, q.ny, a * R, q.v)));
  }
  for (let i = 0; i < n; i++) for (let j = 0; j + 1 < prof.length; j += 2) p.quad(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
}

/** Straight rod between two points; `caps`: closed ends. */
export function rod(p: Pen, a: V3, b: V3, r: number, n = 10, caps = false, r1 = r): void {
  const L = len(sub(b, a));
  if (L < 1e-5) return;
  const f = along(a, sub(b, a));
  const m = segs(L);
  const rows: number[][] = [];
  for (let k = 0; k <= m; k++) {
    const row: number[] = [];
    const q = r + ((r1 - r) * k) / m;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2;
      row.push(p.put(f, q * Math.cos(t), q * Math.sin(t), (L * k) / m, Math.cos(t), Math.sin(t), 0, (L * k) / m, t * r));
    }
    rows.push(row);
  }
  for (let k = 0; k < m; k++) for (let i = 0; i < n; i++) p.quad(rows[k][i], rows[k][i + 1], rows[k + 1][i + 1], rows[k + 1][i]);
  if (caps) {
    flat(p, f, circle(0, 0, r, n), [], 0, true);
    flat(p, f, circle(0, 0, r1, n), [], L);
  }
}

/** Path with its corners rounded by radius `r` (`n` pieces per right angle). */
export function bend(path: V3[], r: number, n = 4): Array<{ p: V3; curve: boolean }> {
  const out: Array<{ p: V3; curve: boolean }> = [{ p: path[0], curve: false }];
  for (let i = 1; i + 1 < path.length; i++) {
    const A = path[i - 1], B = path[i], C = path[i + 1];
    const d1 = norm(sub(B, A)), d2 = norm(sub(C, B));
    const cos = dot(d1, d2);
    if (cos > 0.999) continue;
    const half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
    const t = Math.min(r * Math.tan(half), len(sub(B, A)) * 0.45, len(sub(C, B)) * 0.45);
    const rr = t / Math.tan(half);
    const P0 = add(B, d1, -t), P1 = add(B, d2, t);
    const m = norm(sub(add(d2, [0, 0, 0]), d1)); // towards the centre
    const centre = add(B, m, rr / Math.cos(half));
    const k = Math.max(1, Math.round((n * half * 2) / (Math.PI / 2)));
    for (let j = 0; j <= k; j++) {
      const a = sub(P0, centre), b = sub(P1, centre);
      const w = (half * 2 * j) / k;
      const s = Math.sin(half * 2) || 1;
      const q = add(mul(a, Math.sin(half * 2 - w) / s), b, Math.sin(w) / s);
      out.push({ p: add(centre, q), curve: j > 0 });
    }
  }
  out.push({ p: path[path.length - 1], curve: false });
  return out;
}

/** Tube along a path with rounded corners (parallel-transported, watertight). */
export function tube(p: Pen, path: V3[], r: number, o: { n?: number; bend?: number; caps?: boolean; steps?: number } = {}): void {
  const n = o.n ?? 10;
  const pts = bend(path, o.bend ?? r * 2.5, o.steps ?? 4).map((q) => q.p);
  // straight parts in pieces
  const P: V3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const m = segs(len(sub(pts[i], pts[i - 1])));
    for (let k = 1; k <= m; k++) P.push(mix3(pts[i - 1], pts[i], k / m));
  }
  let f = along(P[0], sub(P[1], P[0]));
  let u = 0;
  let prev: number[] | null = null;
  for (let i = 0; i < P.length; i++) {
    const d1 = i > 0 ? norm(sub(P[i], P[i - 1])) : null, d2 = i + 1 < P.length ? norm(sub(P[i + 1], P[i])) : null;
    const t = norm(d1 && d2 ? add(d1, d2) : (d1 ?? d2)!);
    if (i > 0) u += len(sub(P[i], P[i - 1]));
    const ux = norm(sub(f.u, mul(t, dot(f.u, t))));
    f = frame(P[i], ux, cross(t, ux), t);
    const row: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      row.push(p.put(f, r * Math.cos(a), r * Math.sin(a), 0, Math.cos(a), Math.sin(a), 0, u, a * r));
    }
    if (prev) for (let k = 0; k < n; k++) p.quad(prev[k], prev[k + 1], row[k + 1], row[k]);
    prev = row;
    if (o.caps && (i === 0 || i === P.length - 1)) flat(p, f, circle(0, 0, r, n), [], 0, i === 0);
  }
}

/** Sphere (or the part of one between two latitudes in degrees, −90 bottom … 90 top) around the w axis. */
export function ball(p: Pen, f: Fr, r: number, n = 14, lat: V2 = [-90, 90], squash = 1): void {
  const m = Math.max(3, Math.round(((lat[1] - lat[0]) / 180) * n * 0.6));
  lathe(p, f, arc(0, 0, r, lat[0], lat[1], m, r * squash).map(([x, z]) => [Math.max(0, x), z]), n, { bevel: 0, smooth: 60 });
}

/** Deterministic random numbers. */
export function random(seed: number | string): () => number {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
