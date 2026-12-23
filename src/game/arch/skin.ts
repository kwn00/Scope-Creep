/**
 * Skins: what the architecture kit does to the faces of the static solids themselves.
 *
 *   Patch     a rectangle of a face gets another material, may move out of (or into) the wall and may have its own
 *             texture offset. The rest of the face stays. Exact lightmap: a patch keeps the atlas texels of the wall.
 *   Overlay   flat triangles painted on a face (supergraphics, inlays), 0.5 mm in front of it, with the light of the
 *             face under them.
 *
 * Both are plain data made by the pieces; src/game/staticWorld.ts turns them into geometry with `skinFace()` and
 * `overlayGeometry()`. Coordinates (u, v) are those of src/lighting/layout.ts: (z, y) on x faces, (x, z) on floors
 * and ceilings, (x, y) on z faces, in world metres.
 */
import * as THREE from 'three';
import type { LayoutSolid } from '../../lighting/layout';
import { at, type Fr, type MatRef, type V2, type V3 } from './mesh';

export const UAX = [2, 0, 0] as const;
export const VAX = [1, 2, 1] as const;

export interface Plane { axis: 0 | 1 | 2; sign: 1 | -1; plane: number }

export interface Patch extends Plane {
  /** u0, v0, u1, v1 */
  r: [number, number, number, number];
  mat: MatRef;
  /** Metres out of the face (negative: recess). */
  offset: number;
  /** Texture: u' = su·u + ou, v' = sv·v + ov (finishes; slots: u, v swapped when `turn` is set). */
  uv?: [number, number, number, number];
}

export interface Overlay extends Plane {
  /** (u, v) of three corners per triangle, any winding. */
  tris: number[];
  mat: MatRef;
  /** 0 … 1 */
  wear: number;
  /** What is painted over what: higher layers lie on top. */
  layer: number;
}

export interface Skins {
  patches: Patch[];
  overlays: Overlay[];
  /** Skirting solids that arch pieces replace (indices in def.solids). */
  hidden: Set<number>;
}

export const toUV = (p: Plane, w: V3): V2 => [w[UAX[p.axis]], w[VAX[p.axis]]];
/** Rectangle in local coordinates of a face → layout coordinates. */
export function patchRect(p: Plane, f: Fr, r: readonly [number, number, number, number]): [number, number, number, number] {
  const a = toUV(p, at(f, r[0], r[1], 0)), b = toUV(p, at(f, r[2], r[3], 0));
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

/** Largest distance between the plane of a room box and the face of a solid that counts as the same surface. */
const SAME = 0.031;
const EPS = 1e-4;

/** One rectangle of a solid's face with its place in the lightmap atlas (world coordinates). */
export interface AtlasRect extends Plane {
  u: number[];
  v: number[];
  /** uv1 = o + (u − u0)·du + (v − v0)·dv */
  o: V2;
  du: V2;
  dv: V2;
  solid: number;
  /** Nobody can see it: shares one dark texel. */
  dark: boolean;
  /** Edges u0, u1, v0, v1 where the layout runs a millimetre on into the neighbouring solid: how far (0: not). */
  rim: [number, number, number, number];
}

/** Widest strip of that kind (layout.ts OVERLAP is 1 mm). */
const RIM = 0.0025;

/** Take the layout of an unrotated solid apart into its rectangles. */
export function atlasRects(l: LayoutSolid, centre: V3): AtlasRect[] {
  const n = l.position.length / 3;
  const parent = new Int32Array(n).map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < l.indices.length; t += 3) {
    const a = root(l.indices[t]), b = root(l.indices[t + 1]), c = root(l.indices[t + 2]);
    parent[b] = a;
    parent[root(c)] = root(a);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = root(i);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(i);
  }
  const out: AtlasRect[] = [];
  for (const g of groups.values()) {
    if (g.length < 4) continue;
    const i0 = g[0];
    const axis = (Math.abs(l.normal[i0 * 3]) > 0.5 ? 0 : Math.abs(l.normal[i0 * 3 + 1]) > 0.5 ? 1 : 2) as 0 | 1 | 2;
    const sign = (l.normal[i0 * 3 + axis] > 0 ? 1 : -1) as 1 | -1;
    const ua = UAX[axis], va = VAX[axis];
    const U = (i: number): number => l.position[i * 3 + ua] + centre[ua];
    const V = (i: number): number => l.position[i * 3 + va] + centre[va];
    const allU = sorted(g.map(U)), allV = sorted(g.map(V));
    const inner = (a: number[]): [number, number, number, number] => {
      const n = a.length;
      const lo = n > 2 && a[1] - a[0] < RIM ? 1 : 0, hi = n > 2 && a[n - 1] - a[n - 2] < RIM ? n - 2 : n - 1;
      // a strip no wider than its own rims has nothing left between them
      if (a[hi] - a[lo] < EPS) return [a[0], a[n - 1], 0, 0];
      return [a[lo], a[hi], a[lo] - a[0], a[n - 1] - a[hi]];
    };
    const [u0, u1, ru0, ru1] = inner(allU), [v0, v1, rv0, rv1] = inner(allV);
    const find = (u: number, v: number): number => g.find((i) => Math.abs(U(i) - u) < EPS && Math.abs(V(i) - v) < EPS) ?? i0;
    const a = find(u0, v0), b = find(u1, v0), c = find(u0, v1);
    const T = (i: number): V2 => [l.uv1[i * 2], l.uv1[i * 2 + 1]];
    const o = T(a), pu = T(b), pv = T(c);
    // keep the vertices on the border: neighbours have a corner there
    const us: number[] = [], vs: number[] = [];
    for (const i of g) {
      const u = U(i), v = V(i);
      if (u < u0 - EPS || u > u1 + EPS || v < v0 - EPS || v > v1 + EPS) continue;
      if (Math.abs(v - v0) < EPS || Math.abs(v - v1) < EPS) us.push(u);
      if (Math.abs(u - u0) < EPS || Math.abs(u - u1) < EPS) vs.push(v);
    }
    out.push({
      axis, sign, plane: l.position[i0 * 3 + axis] + centre[axis], solid: l.index,
      u: sorted(us), v: sorted(vs), o,
      du: [(pu[0] - o[0]) / (u1 - u0), (pu[1] - o[1]) / (u1 - u0)], dv: [(pv[0] - o[0]) / (v1 - v0), (pv[1] - o[1]) / (v1 - v0)],
      dark: Math.abs(pu[0] - o[0]) + Math.abs(pu[1] - o[1]) + Math.abs(pv[0] - o[0]) + Math.abs(pv[1] - o[1]) < 1e-9,
      rim: [ru0, ru1, rv0, rv1],
    });
  }
  return out;
}
function sorted(v: number[]): number[] {
  v.sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of v) if (!out.length || x - out[out.length - 1] > EPS) out.push(x);
  return out;
}

export const samePlane = (a: Plane, b: Plane): boolean => a.axis === b.axis && a.sign === b.sign && Math.abs(a.plane - b.plane) < SAME;

/** Growing vertex list of a lightmapped mesh. */
export interface Skin { pos: number[]; nrm: number[]; uv: number[]; uv1: number[]; col: number[] | null; idx: number[] }
export const newSkin = (colours: boolean): Skin => ({ pos: [], nrm: [], uv: [], uv1: [], col: colours ? [] : null, idx: [] });

export function skinGeometry(s: Skin): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute(s.uv1, 2));
  if (s.col) g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 3));
  g.setIndex(s.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(s.idx, 1) : new THREE.Uint16BufferAttribute(s.idx, 1));
  return g;
}

/** World-aligned metres, the same as art/applyBoxUVs. */
export function metricUV(p: ArrayLike<number>, axis: number, sign: number): V2 {
  if (axis === 0) return [sign > 0 ? -p[2] : p[2], p[1]];
  if (axis === 1) return [p[0], sign > 0 ? -p[2] : p[2]];
  return [sign > 0 ? p[0] : -p[0], p[1]];
}

export type Target = (mat: MatRef | null) => Skin;

/**
 * Append one atlas rectangle, cut along the borders of the patches on it. `base` = null: the material of the solid.
 * The whole rectangle becomes one grid, so its pieces share every corner. `shift` moves the origin of the texture.
 */
export function skinFace(r: AtlasRect, patches: Patch[], base: MatRef | null, baseScale: number, into: Target, shift: V3 = [0, 0, 0]): void {
  const u0 = r.u[0], u1 = r.u[r.u.length - 1], v0 = r.v[0], v1 = r.v[r.v.length - 1];
  const mine = r.dark ? [] : patches.filter((p) => samePlane(p, r) && p.r[0] < u1 - EPS && p.r[2] > u0 + EPS && p.r[1] < v1 - EPS && p.r[3] > v0 + EPS);
  const us = r.u.slice(), vs = r.v.slice();
  for (const p of mine) {
    for (const u of [p.r[0], p.r[2]]) if (u > u0 && u < u1) us.push(u);
    for (const v of [p.r[1], p.r[3]]) if (v > v0 && v < v1) vs.push(v);
  }
  const U = sorted(us), V = sorted(vs);
  if (r.rim[0] > EPS) U.unshift(u0 - r.rim[0]);
  if (r.rim[1] > EPS) U.push(u1 + r.rim[1]);
  if (r.rim[2] > EPS) V.unshift(v0 - r.rim[2]);
  if (r.rim[3] > EPS) V.push(v1 + r.rim[3]);
  const within = (x: number, a: number, b: number): number => Math.min(b - 1e-6, Math.max(a + 1e-6, x));
  const vert = new Map<string, number>();
  const ua = UAX[r.axis], va = VAX[r.axis];
  // (u, v, axis) is right-handed on z faces, left-handed on the others
  const flip = (r.axis === 2 ? 1 : -1) * r.sign < 0;
  for (let j = 0; j + 1 < V.length; j++) for (let i = 0; i + 1 < U.length; i++) {
    const cu = within((U[i] + U[i + 1]) / 2, u0, u1), cv = within((V[j] + V[j + 1]) / 2, v0, v1);
    let k = -1;
    for (let q = mine.length - 1; q >= 0; q--) {
      const p = mine[q].r;
      if (cu > p[0] && cu < p[2] && cv > p[1] && cv < p[3]) { k = q; break; }
    }
    const patch = k >= 0 ? mine[k] : null;
    const mat = patch ? patch.mat : base;
    const s = into(mat);
    const id = (a: number, b: number): number => {
      const key = `${k}|${a}|${b}`;
      let n = vert.get(key);
      if (n === undefined) {
        n = s.pos.length / 3;
        vert.set(key, n);
        const p: V3 = [0, 0, 0];
        p[r.axis] = r.plane + (patch ? patch.offset * r.sign : 0);
        p[ua] = U[a];
        p[va] = V[b];
        s.pos.push(p[0], p[1], p[2]);
        const nn: V3 = [0, 0, 0];
        nn[r.axis] = r.sign;
        s.nrm.push(nn[0], nn[1], nn[2]);
        let t = metricUV([p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]], r.axis, r.sign);
        if (!mat) t = [t[0] * baseScale, t[1] * baseScale];
        else if (!mat.finish && mat.turn) t = [t[1], t[0]];
        if (patch?.uv) t = [t[0] * patch.uv[0] + patch.uv[1], t[1] * patch.uv[2] + patch.uv[3]];
        s.uv.push(t[0], t[1]);
        const fu = Math.min(u1, Math.max(u0, U[a])) - u0, fv = Math.min(v1, Math.max(v0, V[b])) - v0;
        s.uv1.push(r.o[0] + r.du[0] * fu + r.dv[0] * fv, r.o[1] + r.du[1] * fu + r.dv[1] * fv);
        s.col?.push(mat ? mat.rgb[0] : 1, mat ? mat.rgb[1] : 1, mat ? mat.rgb[2] : 1);
      }
      return n;
    };
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
    if (flip) s.idx.push(a, c, b, a, d, c);
    else s.idx.push(a, b, c, a, c, d);
  }
}

/** Convex polygon ∩ half plane a·x + b·y ≤ c. */
export function clipHalf(poly: V2[], a: number, b: number, c: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}
export function clipRect(poly: V2[], u0: number, v0: number, u1: number, v1: number): V2[] {
  let p = poly;
  p = clipHalf(p, -1, 0, -u0);
  if (p.length > 2) p = clipHalf(p, 1, 0, u1);
  if (p.length > 2) p = clipHalf(p, 0, -1, -v0);
  if (p.length > 2) p = clipHalf(p, 0, 1, v1);
  return p;
}

/** Distance of painted things from the wall: under the ray offset of the light baker, enough for the depth buffer. */
export const PAINT = 0.0005;
const LAYER = 0.0001;

/**
 * Append the part of an overlay that lies on one atlas rectangle. `flatLight`: the bake wants the colour but no
 * second set of texels for it. `raised`: patches that lie proud of the face carry the paint too.
 */
export function paintFace(r: AtlasRect, o: Overlay, patches: Patch[], into: Skin, flatLight: boolean): void {
  if (r.dark || !samePlane(o, r)) return;
  const u0 = r.u[0], u1 = r.u[r.u.length - 1], v0 = r.v[0], v1 = r.v[r.v.length - 1];
  const ua = UAX[r.axis], va = VAX[r.axis];
  const flip = (r.axis === 2 ? 1 : -1) * r.sign < 0;
  const mine = patches.filter((p) => samePlane(p, r) && Math.abs(p.offset) > 1e-5 && p.r[0] < u1 && p.r[2] > u0 && p.r[1] < v1 && p.r[3] > v0);
  const T = o.tris;
  const emit = (poly: V2[], offset: number): void => {
    if (poly.length < 3) return;
    const base = into.pos.length / 3;
    for (const [u, v] of poly) {
      const p: V3 = [0, 0, 0];
      p[r.axis] = r.plane + (offset + PAINT + o.layer * LAYER) * r.sign;
      p[ua] = u;
      p[va] = v;
      into.pos.push(p[0], p[1], p[2]);
      const n: V3 = [0, 0, 0];
      n[r.axis] = r.sign;
      into.nrm.push(n[0], n[1], n[2]);
      const t = metricUV(p, r.axis, r.sign);
      into.uv.push(t[0], t[1]);
      if (flatLight) into.uv1.push(0, 0);
      else into.uv1.push(r.o[0] + r.du[0] * (u - u0) + r.dv[0] * (v - v0), r.o[1] + r.du[1] * (u - u0) + r.dv[1] * (v - v0));
      into.col?.push(o.mat.rgb[0], o.mat.rgb[1], o.mat.rgb[2]);
    }
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const q = poly[(i + 1) % poly.length];
      a += poly[i][0] * q[1] - q[0] * poly[i][1];
    }
    const rev = a > 0 ? flip : !flip;
    for (let i = 1; i + 1 < poly.length; i++) into.idx.push(base, rev ? base + i + 1 : base + i, rev ? base + i : base + i + 1);
  };
  for (let t = 0; t < T.length; t += 6) {
    const tri: V2[] = [[T[t], T[t + 1]], [T[t + 2], T[t + 3]], [T[t + 4], T[t + 5]]];
    if (Math.max(tri[0][0], tri[1][0], tri[2][0]) <= u0 || Math.min(tri[0][0], tri[1][0], tri[2][0]) >= u1 || Math.max(tri[0][1], tri[1][1], tri[2][1]) <= v0 || Math.min(tri[0][1], tri[1][1], tri[2][1]) >= v1) continue;
    const poly = clipRect(tri, u0, v0, u1, v1);
    if (poly.length < 3) continue;
    let rest: V2[][] = [poly];
    for (const p of mine) {
      const next: V2[][] = [];
      for (const q of rest) {
        const on = clipRect(q, ...p.r);
        if (on.length < 3) { next.push(q); continue; }
        emit(on, p.offset);
        // what is left of q around the patch: up to four convex pieces
        let left = q;
        for (const [a, b, c] of [[1, 0, p.r[0]], [-1, 0, -p.r[2]], [0, 1, p.r[1]], [0, -1, -p.r[3]]]) {
          const outside = clipHalf(left, a, b, c);
          if (outside.length > 2) next.push(outside);
          left = clipHalf(left, -a, -b, -c);
          if (left.length < 3) break;
        }
      }
      rest = next;
    }
    for (const q of rest) emit(q, 0);
  }
}
