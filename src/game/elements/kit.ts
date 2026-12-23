/**
 * Hard-surface modelling kit of the gameplay elements. Everything interactive has a size that a level decides
 * (plates of 1.4 to 4 m, doors of any width), so it is built at that size here instead of being stretched from
 * a file: real bevels, mitred corners, metric UVs for the KTX2 sets, one indexed mesh per material slot.
 *
 * Shapes are swept: a `Path` (closed outline in XY, counter-clockwise) carries a `Profile` (points [inset, z],
 * inset = distance inwards from the outline). Short profile segments are bevels: they take the normals of the
 * faces beside them ("weighted normals"), so one segment reads as a round edge.
 *
 *   const k = new Mesher();
 *   k.at([0, 0.3, 0], [0, yaw, 0], () => {
 *     k.box('paint', [0.6, 0.04, 0.2], [0, 0, 0], { r: 0.006, color: '#23282e' });
 *     k.frame('steel', 0.5, 0.2, [[0, 0], [0, 0.01], [0.002, 0.012], [0.014, 0.012], [0.014, 0]]);
 *   });
 *   k.parts();   // → TemplatePart[] for the element batch
 */
import * as THREE from 'three';
import type { TemplatePart } from '../../art/decor';
import type { DecorSlot } from '../../art/decor/materials';

export type V2 = readonly [number, number];
export type V3 = readonly [number, number, number];
/** sRGB css colour, or a linear rgb triple (may exceed 1 for `glow`). */
export type Col = string | V3;

const _c = new THREE.Color();
export function lin(c: Col): V3 {
  if (typeof c !== 'string') return c;
  _c.set(c);
  return [_c.r, _c.g, _c.b];
}
/** Linear colour × k (emission of `glow` parts). */
export function hdr(c: Col, k: number): V3 {
  const [r, g, b] = lin(c);
  return [r * k, g * k, b * k];
}

/** Vertex of an outline: position, how far it moves per metre of inset, normals of the edges before / after. */
interface PV { x: number; y: number; mx: number; my: number; a: V2; b: V2 }
export type Path = readonly PV[];
/** [inset, z] from the back of the shape to its front, going round the outside. */
export type Profile = readonly V2[];

/** Rounded rectangle centred at (cx, cy). r = 0: sharp mitred corners. */
export function rectPath(w: number, h: number, r = 0, cx = 0, cy = 0, seg = 4): Path {
  const rr = Math.min(r, w / 2, h / 2);
  const out: PV[] = [];
  const corners: Array<[number, number, number]> = [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]];
  for (const [sx, sy, a0] of corners) {
    const x = cx + sx * (w / 2 - rr), y = cy + sy * (h / 2 - rr);
    if (rr <= 1e-5) {
      const n0 = dir(a0), n1 = dir(a0 + 90);
      out.push({ x, y, mx: -(n0[0] + n1[0]), my: -(n0[1] + n1[1]), a: n0, b: n1 });
      continue;
    }
    for (let i = 0; i <= seg; i++) {
      const n = dir(a0 + (90 * i) / seg);
      out.push({ x: x + n[0] * rr, y: y + n[1] * rr, mx: -n[0], my: -n[1], a: n, b: n });
    }
  }
  return out;
}

function dir(deg: number): V2 {
  const t = (deg * Math.PI) / 180;
  return [Math.cos(t), Math.sin(t)];
}

export function circlePath(r: number, seg = 24, cx = 0, cy = 0): Path {
  return Array.from({ length: seg }, (_, i) => {
    const n = dir((360 * i) / seg);
    return { x: cx + n[0] * r, y: cy + n[1] * r, mx: -n[0], my: -n[1], a: n, b: n };
  });
}

/** Any outline, corners optionally rounded by r (one radius or one per point). */
export function polyPath(pts: readonly V2[], r: number | readonly number[] = 0, seg = 4): Path {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  if (area < 0) return polyPath([...pts].reverse(), typeof r === 'number' ? r : [...r].reverse(), seg);
  const out: PV[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], q0 = pts[(i + n - 1) % n], q1 = pts[(i + 1) % n];
    const e0 = unit([p[0] - q0[0], p[1] - q0[1]]), e1 = unit([q1[0] - p[0], q1[1] - p[1]]);
    const n0: V2 = [e0[1], -e0[0]], n1: V2 = [e1[1], -e1[0]];
    const dot = n0[0] * n1[0] + n0[1] * n1[1];
    const cross = e0[0] * e1[1] - e0[1] * e1[0];
    const k = 1 / Math.max(0.05, 1 + dot);
    const mx = -(n0[0] + n1[0]) * k, my = -(n0[1] + n1[1]) * k;
    const want = typeof r === 'number' ? r : r[i];
    const half = Math.tan(Math.acos(Math.min(1, Math.max(-1, dot))) / 2);
    const lim = 0.49 * Math.min(Math.hypot(p[0] - q0[0], p[1] - q0[1]), Math.hypot(q1[0] - p[0], q1[1] - p[1])) / Math.max(1e-4, half);
    const rr = Math.min(want, lim);
    if (rr <= 1e-5 || half < 1e-3) {
      out.push({ x: p[0], y: p[1], mx, my, a: n0, b: n1 });
      continue;
    }
    // centre of the corner arc: inside for convex corners, outside for concave ones
    const s = cross >= 0 ? 1 : -1;
    const cx = p[0] + mx * rr * s, cy = p[1] + my * rr * s;
    const a0 = Math.atan2(n0[1], n0[0]);
    let da = Math.atan2(n1[1], n1[0]) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    for (let j = 0; j <= seg; j++) {
      const t = a0 + (da * j) / seg;
      const m: V2 = [Math.cos(t), Math.sin(t)];
      out.push({ x: cx + m[0] * rr * s, y: cy + m[1] * rr * s, mx: -m[0], my: -m[1], a: m, b: m });
    }
  }
  return out;
}

function unit(v: V2): V2 {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Profile of a slab from z0 to z1 with bevelled edges (front, back). */
export function slab(z0: number, z1: number, bevel = 0.002, back = bevel): Profile {
  const f = Math.min(bevel, Math.abs(z1 - z0) / 2), b = Math.min(back, Math.abs(z1 - z0) / 2);
  const out: V2[] = [];
  if (b > 0) out.push([b, z0]);
  out.push([0, z0 + b], [0, z1 - f]);
  if (f > 0) out.push([f, z1]);
  return out;
}

interface Acc { pos: number[]; nrm: number[]; uv: number[]; col: number[]; idx: number[]; n: number }

export interface BoxOpts {
  /** Edge radius (m), default 3 mm. */
  r?: number;
  color?: Col;
  rot?: V3;
  /** Axis the grain / brushing follows (default: the longest). */
  grain?: 'x' | 'y' | 'z';
  /** Faces to leave out, e.g. 'ny' for the underside. */
  skip?: string;
}
export interface SweepOpts {
  color?: Col;
  /** Profile segments up to this length are bevels (default 8 mm). */
  bevel?: number;
  /** Close the front / back with a flat cap. */
  front?: boolean;
  back?: boolean;
  /** Caps: the grain runs along y instead of x. */
  turn?: boolean;
  /** Smooth normals along the whole profile (domes, tubes). */
  smooth?: boolean;
}

const NO_CAST: ReadonlySet<string> = new Set(['glow', 'clear', 'frost']);

export class Mesher {
  private readonly slots = new Map<string, Acc>();
  private readonly extra = new Map<string, { material: THREE.Material; cast: boolean }>();
  private m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();
  private readonly v = new THREE.Vector3();

  /** Run `fn` with everything it adds placed at `pos`, rotated by `rot` (Euler XYZ, radians). */
  at(pos: V3, rot: V3 | THREE.Quaternion | null, fn: () => void): this {
    const old = this.m;
    const q = rot instanceof THREE.Quaternion ? rot : new THREE.Quaternion();
    if (rot && !(rot instanceof THREE.Quaternion)) q.setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    this.m = old.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(1, 1, 1)));
    this.nm.setFromMatrix4(this.m);
    fn();
    this.m = old;
    this.nm.setFromMatrix4(old);
    return this;
  }

  /** Draw a part name with a material of its own instead of a decor slot. */
  material(name: string, material: THREE.Material, cast = false): this {
    this.extra.set(name, { material, cast });
    return this;
  }

  private acc(slot: string): Acc {
    let a = this.slots.get(slot);
    if (!a) this.slots.set(slot, (a = { pos: [], nrm: [], uv: [], col: [], idx: [], n: 0 }));
    return a;
  }

  private vert(a: Acc, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: V3): number {
    const e = this.m.elements, n = this.nm.elements;
    a.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    const X = n[0] * nx + n[3] * ny + n[6] * nz, Y = n[1] * nx + n[4] * ny + n[7] * nz, Z = n[2] * nx + n[5] * ny + n[8] * nz;
    const l = Math.hypot(X, Y, Z) || 1;
    a.nrm.push(X / l, Y / l, Z / l);
    a.uv.push(u, v);
    a.col.push(c[0], c[1], c[2]);
    return a.n++;
  }

  /** Box with rounded edges: a chamfer with shared normals up to 4 mm, two facets per edge above. */
  box(slot: string, size: V3, pos: V3, o: BoxOpts = {}): this {
    if (o.rot || pos[0] || pos[1] || pos[2]) return this.at(pos, o.rot ?? null, () => this.box(slot, size, [0, 0, 0], { ...o, rot: undefined }));
    const a = this.acc(slot);
    const c = lin(o.color ?? '#ffffff');
    const h = [size[0] / 2, size[1] / 2, size[2] / 2];
    const r = Math.max(0, Math.min(o.r ?? 0.003, h[0] * 0.98, h[1] * 0.98, h[2] * 0.98));
    const grain = o.grain ? 'xyz'.indexOf(o.grain) : h[0] >= h[1] && h[0] >= h[2] ? 0 : h[1] >= h[2] ? 1 : 2;
    const seg = r > 0.004 ? 1 : 0;
    const glow = slot === 'glow';
    // positions along one axis of a face: straight part between the rounded ends
    const steps = (H: number): Array<[number, number]> => {
      if (r <= 0) return [[-H, 0], [H, 0]];
      const lo: Array<[number, number]> = [];
      for (let i = 0; i <= seg; i++) lo.push([-(H - r), -(seg ? 45 * (1 - i / seg) : 0)]);
      return [...lo, ...lo.map(([p, t]) => [-p, -t] as [number, number]).reverse()];
    };
    const corner: number[][][] = [];
    for (let axis = 0; axis < 3; axis++) for (const s of [1, -1]) {
      if (o.skip?.includes(`${s > 0 ? 'p' : 'n'}${'xyz'[axis]}`)) continue;
      const ua = (axis + 1) % 3, va = (axis + 2) % 3;
      const U = steps(h[ua]), W = steps(h[va]);
      const base = a.n;
      for (const [pw, tw] of W) for (const [pu, tu] of U) {
        // rounded: cube direction → sphere of radius r around the inner box
        const d = [0, 0, 0];
        d[axis] = s;
        d[ua] = Math.tan((tu * Math.PI) / 180);
        d[va] = Math.tan((tw * Math.PI) / 180);
        const l = Math.hypot(d[0], d[1], d[2]);
        const p = [0, 0, 0];
        p[axis] = s * (h[axis] - r) + (d[axis] / l) * r;
        p[ua] = pu + (d[ua] / l) * r;
        p[va] = pw + (d[va] / l) * r;
        if (!seg) {
          p[axis] = s * h[axis];
          p[ua] = pu;
          p[va] = pw;
        }
        const g = grain === axis ? ua : grain;
        const other = 3 - axis - g;
        this.vert(a, p[0], p[1], p[2], d[0] / l, d[1] / l, d[2] / l, glow ? 0 : p[g], glow ? 0 : p[other], c);
      }
      const nu = U.length, nw = W.length;
      const grid: number[][] = [];
      for (let j = 0; j < nw; j++) grid.push(Array.from({ length: nu }, (_, i) => base + j * nu + i));
      for (let j = 0; j + 1 < nw; j++) for (let i = 0; i + 1 < nu; i++) {
        const q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
        if (s > 0) a.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
        else a.idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
      }
      corner[axis * 2 + (s > 0 ? 0 : 1)] = grid;
    }
    if (r > 0 && !seg) this.chamfers(a, corner);
    return this;
  }

  /** Joins the six faces of a chamfered box: 12 edge strips and 8 corners between existing vertices. */
  private chamfers(a: Acc, faces: number[][][]): void {
    // vertex of face (axis, sign) at the corner with the given signs
    const at = (axis: number, sg: number[]): number | undefined => {
      const f = faces[axis * 2 + (sg[axis] > 0 ? 0 : 1)];
      if (!f) return undefined;
      const ua = (axis + 1) % 3, va = (axis + 2) % 3;
      return f[sg[va] > 0 ? f.length - 1 : 0][sg[ua] > 0 ? f[0].length - 1 : 0];
    };
    const tri = (i?: number, j?: number, k?: number): void => {
      if (i === undefined || j === undefined || k === undefined) return;
      const P = a.pos;
      const e = [0, 1, 2].map((q) => P[j * 3 + q] - P[i * 3 + q]);
      const f = [0, 1, 2].map((q) => P[k * 3 + q] - P[i * 3 + q]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const N = a.nrm;
      const d = n[0] * (N[i * 3] + N[j * 3] + N[k * 3]) + n[1] * (N[i * 3 + 1] + N[j * 3 + 1] + N[k * 3 + 1]) + n[2] * (N[i * 3 + 2] + N[j * 3 + 2] + N[k * 3 + 2]);
      if (d >= 0) a.idx.push(i, j, k);
      else a.idx.push(i, k, j);
    };
    for (let e = 0; e < 3; e++) {
      const p = (e + 1) % 3, q = (e + 2) % 3;
      for (const sp of [-1, 1]) for (const sq of [-1, 1]) {
        const lo = [0, 0, 0], hi = [0, 0, 0];
        lo[p] = hi[p] = sp;
        lo[q] = hi[q] = sq;
        lo[e] = -1;
        hi[e] = 1;
        const A = at(p, lo), B = at(p, hi), C = at(q, hi), D = at(q, lo);
        tri(A, B, C);
        tri(A, C, D);
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]));
  }

  /** Sweep a profile round an outline (both in the local frame: outline in XY, profile inwards × Z). */
  sweep(slot: string, path: Path, profile: Profile, o: SweepOpts = {}): this {
    const a = this.acc(slot);
    const c = lin(o.color ?? '#ffffff');
    const bv = o.bevel ?? 0.008;
    const glow = slot === 'glow';
    const S = profile.length - 1;
    // profile segments: direction, normal (outwards, z), bevel?
    const seg = Array.from({ length: S }, (_, i) => {
      const d = [profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1]];
      const l = Math.hypot(d[0], d[1]) || 1e-9;
      return { l, n: [d[1] / l, d[0] / l] as V2, bevel: l <= bv }; // n = [outward, z]
    });
    // normal of a segment at one of its ends
    const nAt = (i: number, end: 0 | 1): V2 => {
      const me = seg[i];
      const nb = seg[end ? i + 1 : i - 1];
      if (!nb) return me.n;
      if (o.smooth) return unit([me.n[0] + nb.n[0], me.n[1] + nb.n[1]]);
      if (!me.bevel) return me.n;
      return nb.bevel ? unit([me.n[0] + nb.n[0], me.n[1] + nb.n[1]]) : nb.n;
    };
    const N = path.length;
    const shut = (p: PV, q: PV, d: number): boolean => Math.hypot(p.x + p.mx * d - q.x - q.mx * d, p.y + p.my * d - q.y - q.my * d) < 1e-7;
    let run = 0;
    for (let e = 0; e < N; e++) {
      const P = path[e], Q = path[(e + 1) % N];
      const len = Math.hypot(Q.x - P.x, Q.y - P.y);
      if (len < 1e-7) continue;
      let v = 0;
      for (let i = 0; i < S; i++) {
        const [d0, z0] = profile[i], [d1, z1] = profile[i + 1];
        const n0 = nAt(i, 0), n1 = nAt(i, 1);
        const put = (p: PV, en: V2, d: number, z: number, n: V2, u: number, vv: number): number =>
          this.vert(a, p.x + p.mx * d, p.y + p.my * d, z, en[0] * n[0], en[1] * n[0], n[1], glow ? 0 : u, glow ? 0 : vv, c);
        const A = put(P, P.b, d0, z0, n0, run, v), B = put(Q, Q.a, d0, z0, n0, run + len, v);
        v += seg[i].l;
        const C = put(Q, Q.a, d1, z1, n1, run + len, v), D = put(P, P.b, d1, z1, n1, run, v);
        // where the outline shrinks to a point only one triangle is left
        if (!shut(P, Q, d0)) a.idx.push(A, B, C);
        if (!shut(P, Q, d1)) a.idx.push(A, C, D);
      }
      run += len;
    }
    if (o.front) this.cap(a, path, profile[S], 1, c, !!o.turn, glow);
    if (o.back) this.cap(a, path, profile[0], -1, c, !!o.turn, glow);
    return this;
  }

  private cap(a: Acc, path: Path, at: V2, s: 1 | -1, c: V3, turn: boolean, glow: boolean): void {
    const pts = path.map((p) => new THREE.Vector2(p.x + p.mx * at[0], p.y + p.my * at[0]));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const base = a.n;
    for (const p of pts) this.vert(a, p.x, p.y, at[1], 0, 0, s, glow ? 0 : turn ? p.y : p.x, glow ? 0 : turn ? p.x : p.y, c);
    for (const t of tris) {
      const area = THREE.ShapeUtils.area([pts[t[0]], pts[t[1]], pts[t[2]]]);
      if ((area > 0) === (s > 0)) a.idx.push(base + t[0], base + t[1], base + t[2]);
      else a.idx.push(base + t[0], base + t[2], base + t[1]);
    }
  }

  /** Solid extrusion of an outline from z0 to z1 with bevelled rims. */
  prism(slot: string, path: Path, z0: number, z1: number, o: SweepOpts & { edge?: number; edgeBack?: number } = {}): this {
    return this.sweep(slot, path, slab(z0, z1, o.edge ?? 0.002, o.edgeBack ?? o.edge ?? 0.002), { front: true, back: true, ...o });
  }

  /** Extrude a side view, points [z, y], from x0 to x1 (its flanks get the rounded rims). */
  side(slot: string, pts: readonly V2[], x0: number, x1: number, o: SweepOpts & { edge?: number; r?: number | readonly number[]; seg?: number } = {}): this {
    // a quarter turn about Y takes the drawing's x to −z and its depth to x
    return this.at([0, 0, 0], [0, Math.PI / 2, 0], () => this.prism(slot, polyPath(pts.map(([z, y]) => [-z, y] as V2), o.r ?? 0, o.seg ?? 4), x0, x1, o));
  }

  /** Rectangular frame w × h (outer size), corners mitred or rounded. */
  frame(slot: string, w: number, h: number, profile: Profile, o: SweepOpts & { r?: number } = {}, cx = 0, cy = 0): this {
    return this.sweep(slot, rectPath(w, h, o.r ?? 0, cx, cy), profile, o);
  }

  /** Turned part along local +Z from [radius, z] points. */
  lathe(slot: string, pts: readonly V2[], o: SweepOpts & { seg?: number } = {}): this {
    const R = Math.max(...pts.map((p) => p[0]));
    return this.sweep(slot, circlePath(R, o.seg ?? 24), pts.map(([r, z]) => [R - r, z] as V2), o);
  }

  /** Round tube along a smooth curve through the points. */
  tube(slot: string, pts: readonly V3[], r: number, o: { seg?: number; steps?: number; color?: Col; caps?: boolean; straight?: boolean } = {}): this {
    const P = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    let line: THREE.Vector3[];
    if (o.straight || P.length < 3) line = P;
    else {
      const curve = new THREE.CatmullRomCurve3(P, false, 'centripetal');
      const steps = o.steps ?? (P.length - 1) * 5;
      line = Array.from({ length: steps + 1 }, (_, i) => curve.getPoint(i / steps));
    }
    return this.pipe(slot, line, r, o);
  }

  /** Tube through the given points as they are (parallel-transported rings). */
  pipe(slot: string, line: readonly THREE.Vector3[], r: number, o: { seg?: number; color?: Col; caps?: boolean; colors?: (i: number) => V3 } = {}): this {
    const a = this.acc(slot);
    const seg = o.seg ?? 8;
    const c0 = lin(o.color ?? '#ffffff');
    const glow = slot === 'glow';
    const n = line.length;
    if (n < 2) return this;
    const t = new THREE.Vector3(), prev = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Quaternion();
    const tangent = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      const A = line[Math.max(0, i - 1)], B = line[Math.min(n - 1, i + 1)];
      return out.subVectors(B, A).normalize();
    };
    tangent(0, prev);
    side.set(0, 0, 1);
    if (Math.abs(prev.z) > 0.9) side.set(0, 1, 0);
    side.crossVectors(prev, side).normalize();
    let run = 0;
    const base = a.n;
    for (let i = 0; i < n; i++) {
      tangent(i, t);
      side.applyQuaternion(q.setFromUnitVectors(prev, t)).normalize();
      prev.copy(t);
      up.crossVectors(t, side);
      if (i) run += line[i].distanceTo(line[i - 1]);
      const c = o.colors ? o.colors(i) : c0;
      // a mitred joint keeps its thickness
      for (let j = 0; j <= seg; j++) {
        const w = (j / seg) * Math.PI * 2;
        const x = Math.cos(w), y = Math.sin(w);
        const nx = side.x * x + up.x * y, ny = side.y * x + up.y * y, nz = side.z * x + up.z * y;
        this.vert(a, line[i].x + nx * r, line[i].y + ny * r, line[i].z + nz * r, nx, ny, nz, glow ? 0 : run, glow ? 0 : (j / seg) * Math.PI * 2 * r, c);
      }
    }
    const w = seg + 1;
    for (let i = 0; i + 1 < n; i++) for (let j = 0; j < seg; j++) {
      const p = base + i * w + j;
      a.idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w);
    }
    if (o.caps) for (const end of [0, n - 1]) {
      const s = end ? 1 : -1;
      tangent(end, t).multiplyScalar(s);
      const c = o.colors ? o.colors(end) : c0;
      const k = this.vert(a, line[end].x + t.x * r * 0.6, line[end].y + t.y * r * 0.6, line[end].z + t.z * r * 0.6, t.x, t.y, t.z, 0, 0, c);
      const ring = base + end * w;
      for (let j = 0; j < seg; j++) {
        if (s > 0) a.idx.push(ring + j, ring + j + 1, k);
        else a.idx.push(ring + j + 1, ring + j, k);
      }
    }
    return this;
  }

  /** Flat quad facing local +Z; uv covers `uv` = [u0, v0, u1, v1] (default: metres). */
  quad(slot: string, w: number, h: number, pos: V3 = [0, 0, 0], o: { color?: Col; uv?: readonly [number, number, number, number]; rot?: V3 } = {}): this {
    if (o.rot) return this.at(pos, o.rot, () => this.quad(slot, w, h, [0, 0, 0], { ...o, rot: undefined }));
    const a = this.acc(slot);
    const c = lin(o.color ?? '#ffffff');
    const uv = o.uv ?? (slot === 'glow' ? [0, 0, 0, 0] : [-w / 2, -h / 2, w / 2, h / 2]);
    const [x, y, z] = pos;
    const i = this.vert(a, x - w / 2, y - h / 2, z, 0, 0, 1, uv[0], uv[1], c);
    this.vert(a, x + w / 2, y - h / 2, z, 0, 0, 1, uv[2], uv[1], c);
    this.vert(a, x + w / 2, y + h / 2, z, 0, 0, 1, uv[2], uv[3], c);
    this.vert(a, x - w / 2, y + h / 2, z, 0, 0, 1, uv[0], uv[3], c);
    a.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** Append ready-made triangles (positions, normals, uvs in the local frame). */
  add(slot: string, g: THREE.BufferGeometry, o: { color?: Col; colors?: (i: number) => V3 } = {}): this {
    const a = this.acc(slot);
    const c = lin(o.color ?? '#ffffff');
    // in the 'glow' slot a uv means blinking: a glowing surface made from a plain geometry must not bring one
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = slot === 'glow' ? null : g.getAttribute('uv');
    const base = a.n;
    for (let i = 0; i < P.count; i++) {
      this.vert(a, P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), U ? U.getX(i) : 0, U ? U.getY(i) : 0, o.colors ? o.colors(i) : c);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) a.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) a.idx.push(base + i);
    return this;
  }

  /** Hexagon-socket screw, head facing local +Z. */
  screw(pos: V3, r = 0.005, slot = 'steel', color: Col = '#c9ced3', rot?: V3): this {
    return this.at(pos, rot ?? null, () => {
      this.lathe(slot, [[r, 0], [r, r * 0.45], [r * 0.82, r * 0.7], [r * 0.5, r * 0.7], [r * 0.46, r * 0.3], [0, r * 0.3]], { seg: 10, color, bevel: r * 0.4 });
    });
  }

  get triangles(): number {
    let n = 0;
    for (const a of this.slots.values()) n += a.idx.length / 3;
    return n;
  }

  /** Geometry of one part name (null: nothing was added to it). */
  geometry(slot: string): THREE.BufferGeometry | null {
    const a = this.slots.get(slot);
    return a && a.n ? toGeometry(a) : null;
  }

  has(slot: string): boolean {
    return (this.slots.get(slot)?.n ?? 0) > 0;
  }

  /** One part per slot, ready for the element batch. */
  parts(): TemplatePart[] {
    const out: TemplatePart[] = [];
    for (const [slot, a] of this.slots) {
      if (!a.n) continue;
      const own = this.extra.get(slot);
      const cast = own ? own.cast : !NO_CAST.has(slot);
      out.push({ slot: slot as TemplatePart['slot'], material: own?.material, geometry: toGeometry(a), cast, receive: slot !== 'glow', strict: true });
    }
    return out;
  }

  /** Slots used so far (texture sets to preload). */
  names(): string[] {
    return [...this.slots.keys()].filter((s) => !this.extra.has(s));
  }
}

function toGeometry(a: Acc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a.pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(a.nrm), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(a.uv), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(a.col), 3));
  g.setIndex(new THREE.BufferAttribute(a.n > 65535 ? new Uint32Array(a.idx) : new Uint16Array(a.idx), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export type { DecorSlot };
