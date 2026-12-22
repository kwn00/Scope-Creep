/** Supergraphics: vector drawings painted on walls, floors and ceilings, also projected from one eye point. */
import { FINISHES } from '../../art/pbr/finishes';
import type { ArchMat, ArchShape, FinishName } from '../../types';
import { ArchCtx, vec, type Def } from './ctx';
import { layoutText, strokeTriangles } from './font';
import { add, arc, at, cross, dot, finishRef, norm, parseMat, rect, roundRect, sub, triangulate, type MatRef, type V2, type V3 } from './mesh';
import { clipHalf } from './skin';
import type { Face, R4 } from './surface';

export interface Drawn { mat: MatRef; tris: V2[] }

const colourOf = (s: ArchShape): MatRef => {
  const base = parseMat((s.mat ?? 'paint') as ArchMat);
  const c = parseMat(`paint#${s.color.replace('#', '')}` as ArchMat).rgb;
  return { ...base, rgb: [base.rgb[0] * c[0], base.rgb[1] * c[1], base.rgb[2] * c[2]] };
};
const rot = (p: V2, a: number, c: V2 = [0, 0]): V2 => {
  const s = Math.sin(a), k = Math.cos(a);
  const x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * k - y * s, c[1] + x * s + y * k];
};
const DEG = Math.PI / 180;

function fill(contour: V2[], holes: V2[][] = []): V2[] {
  const { pts, tris } = triangulate(contour, holes);
  return tris.flatMap((t) => t.map((i) => pts[i]));
}

/** Triangles of one shape in its own plane. */
export function draw(s: ArchShape): V2[] {
  switch (s.t) {
    case 'rect': {
      const o = s.r ? roundRect(s.x, s.y, s.x + s.w, s.y + s.h, s.r, 8) : rect(s.x, s.y, s.x + s.w, s.y + s.h);
      const c: V2 = [s.x + s.w / 2, s.y + s.h / 2];
      return fill(s.turn ? o.map((p) => rot(p, s.turn! * DEG, c)) : o);
    }
    case 'circle': {
      const n = Math.max(32, Math.min(128, Math.round(s.r * 60)));
      const [a0, a1] = s.arc ?? [0, 360];
      const hole = s.hole ?? 0;
      const m = Math.max(4, Math.round((n * Math.abs(a1 - a0)) / 360));
      const O = arc(s.x, s.y, s.r, a0, a1, m), I = arc(s.x, s.y, hole, a0, a1, m);
      const out: V2[] = [];
      for (let i = 0; i < m; i++) {
        if (hole > 0) out.push(I[i], O[i], O[i + 1], I[i], O[i + 1], I[i + 1]);
        else out.push([s.x, s.y], O[i], O[i + 1]);
      }
      return out;
    }
    case 'poly':
      return fill(s.pts.map((p): V2 => [p[0], p[1]]));
    case 'line': {
      const out: V2[] = [];
      let pts = s.pts.map((p): V2 => [p[0], p[1]]);
      if (s.r) pts = soften(pts, s.r, s.closed === true);
      if (s.dash) for (const d of dashes(pts, s.dash[0], s.dash[1], s.closed === true)) strokeTriangles(d, s.w, false, out);
      else strokeTriangles(pts, s.w, s.closed === true, out);
      return out;
    }
    case 'arrow': {
      const h = s.w * 2.4, a = (s.turn ?? 0) * DEG;
      const o: V2[] = [[0, -s.w / 2], [s.len - h, -s.w / 2], [s.len - h, -h * 0.72], [s.len, 0], [s.len - h, h * 0.72], [s.len - h, s.w / 2], [0, s.w / 2]];
      return fill(o.map((p) => { const q = rot(p, a); return [q[0] + s.x, q[1] + s.y] as V2; }));
    }
    case 'hazard': {
      const p = s.pitch ?? s.h * 1.6;
      const out: V2[] = [];
      for (let x = s.x - s.h; x < s.x + s.w; x += p) {
        let q: V2[] = [[x, s.y], [x + p / 2, s.y], [x + p / 2 + s.h, s.y + s.h], [x + s.h, s.y + s.h]];
        q = clipHalf(clipHalf(q, -1, 0, -s.x), 1, 0, s.x + s.w);
        if (q.length > 2) out.push(...fan(q));
      }
      return out;
    }
    case 'text': {
      const { strokes, width, line } = layoutText(s.text, s.h, { weight: s.weight, width: s.width, track: s.track });
      const dx = s.align === 'c' ? -width / 2 : s.align === 'r' ? -width : 0;
      const out: V2[] = [];
      const style = s.style ?? 'solid';
      for (const k of strokes) {
        const o: V2[] = [];
        if (style === 'triple' || style === 'outline') {
          // several thin lines inside the weight of the letter
          const n = style === 'triple' ? 3 : 2;
          const t = style === 'triple' ? line * 0.2 : line * 0.14;
          for (let i = 0; i < n; i++) strokeTriangles(offset(k.pts, (i / (n - 1) - 0.5) * (line - t), k.closed), t, k.closed, o, 4);
        } else if (style === 'stencil') {
          for (const p of bridges(k.pts, line, k.closed)) strokeTriangles(p, line, false, o, 9);
        } else strokeTriangles(k.pts, line, k.closed, o, k.cut ? 9 : 1.5);
        if (!k.cut) out.push(...o);
        else for (let i = 0; i < o.length; i += 3) out.push(...fan(clipHalf(clipHalf([o[i], o[i + 1], o[i + 2]], 0, -1, 0), 0, 1, s.h)));
      }
      const a = (s.turn ?? 0) * DEG;
      return out.map((p) => { const q = rot([p[0] + dx, p[1]], a); return [q[0] + s.x, q[1] + s.y] as V2; });
    }
  }
}
const fan = (q: V2[]): V2[] => { if (q.length < 3) return []; const o: V2[] = []; for (let i = 1; i + 1 < q.length; i++) o.push(q[0], q[i], q[i + 1]); return o; };

function soften(p: V2[], r: number, closed: boolean): V2[] {
  const n = p.length;
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out.push(p[i]); continue; }
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const u: V2 = [(a[0] - b[0]) / l1, (a[1] - b[1]) / l1], v: V2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
    const cos = u[0] * v[0] + u[1] * v[1];
    const half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
    if (half > 1.55) { out.push(b); continue; }
    const t = Math.min(r / Math.tan(half), l1 * 0.5, l2 * 0.5);
    const rr = t * Math.tan(half);
    const m = Math.hypot(u[0] + v[0], u[1] + v[1]) || 1;
    const C: V2 = [b[0] + (((u[0] + v[0]) / m) * rr) / Math.sin(half), b[1] + (((u[1] + v[1]) / m) * rr) / Math.sin(half)];
    const A: V2 = [b[0] + u[0] * t, b[1] + u[1] * t], B: V2 = [b[0] + v[0] * t, b[1] + v[1] * t];
    let a0 = Math.atan2(A[1] - C[1], A[0] - C[0]), a1 = Math.atan2(B[1] - C[1], B[0] - C[0]);
    if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
    if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
    const k = Math.max(3, Math.min(24, Math.round((Math.abs(a1 - a0) * Math.sqrt(rr)) * 9)));
    for (let j = 0; j <= k; j++) { const q = a0 + ((a1 - a0) * j) / k; out.push([C[0] + rr * Math.cos(q), C[1] + rr * Math.sin(q)]); }
  }
  return out;
}

function offset(p: V2[], d: number, closed: boolean): V2[] {
  const n = p.length;
  return p.map((q, i) => {
    const a = p[i > 0 ? i - 1 : closed ? n - 1 : 0], b = p[i < n - 1 ? i + 1 : closed ? 0 : n - 1];
    const e = (x: V2, y: V2): V2 => { const l = Math.hypot(y[0] - x[0], y[1] - x[1]) || 1; return [-(y[1] - x[1]) / l, (y[0] - x[0]) / l]; };
    const n1 = a === q ? e(q, b) : e(a, q), n2 = b === q ? e(a, q) : e(q, b);
    const mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const l = Math.hypot(mx, my) || 1;
    const k = d / Math.max(0.5, l / 2);
    return [q[0] + (mx / l) * k, q[1] + (my / l) * k];
  });
}

function cut(p: V2[], a: number, b: number): V2[] {
  const out: V2[] = [];
  let s = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    const e = s + l;
    const q = (t: number): V2 => [p[i][0] + ((p[i + 1][0] - p[i][0]) * (t - s)) / l, p[i][1] + ((p[i + 1][1] - p[i][1]) * (t - s)) / l];
    if (e > a && s < b && l > 1e-9) {
      if (!out.length) out.push(s >= a ? p[i] : q(a));
      out.push(e <= b ? p[i + 1] : q(b));
    }
    s = e;
  }
  return out;
}
const length = (p: V2[]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
function dashes(p: V2[], on: number, off: number, closed: boolean): V2[][] {
  const q = closed ? [...p, p[0]] : p;
  const L = length(q);
  const n = Math.max(1, Math.round((L + (closed ? 0 : off)) / (on + off)));
  const k = (L + (closed ? 0 : off)) / (n * (on + off));
  return Array.from({ length: n }, (_, i) => cut(q, i * (on + off) * k, i * (on + off) * k + on * k)).filter((d) => d.length > 1);
}
/** Stencil: long strokes keep a bridge in the middle. */
function bridges(p: V2[], w: number, closed: boolean): V2[][] {
  const q = closed ? [...p.slice(Math.floor(p.length / 4)), ...p.slice(0, Math.floor(p.length / 4) + 1)] : p;
  const L = length(q), g = w * 0.34;
  if (closed) return [cut(q, g / 2, L / 2 - g / 2), cut(q, L / 2 + g / 2, L - g / 2)];
  if (L < w * 3.2) return [q];
  return [cut(q, 0, L / 2 - g / 2), cut(q, L / 2 + g / 2, L)];
}

// ───────────────────────────── placing ─────────────────────────────

/** What a natural surface looks like under a coat of paint; painted ones take the colour as they are. */
const COAT: Partial<Record<FinishName, FinishName>> = { brick: 'brickWhite', brickWhite: 'brickWhite', boardConcrete: 'paintedConcrete', polishedConcrete: 'paintedConcrete' };

export function graphic(c: ArchCtx, d: Def<'graphic'>): void {
  const targets = Array.isArray(d.on) ? d.on : [d.on];
  const wear = d.wear ?? 0.15;
  const shapes = d.shapes.map((s) => ({ mat: colourOf(s), tris: draw(s) }));
  // neighbours in the same colour go together
  const list: Drawn[] = [];
  for (const s of shapes) {
    const last = list[list.length - 1];
    if (last && last.mat.name === s.mat.name && last.mat.rgb.join() === s.mat.rgb.join()) for (const p of s.tris) last.tris.push(p);
    else if (s.tris.length) list.push({ mat: s.mat, tris: s.tris.slice() });
  }
  if (d.eye) return project(c, d, targets, list, wear);
  const F = c.face(d.box, targets[0]);
  const k = d.scale ?? 1, a = (d.turn ?? 0) * DEG;
  const o = d.at ?? [0, 0];
  const org: V2 = targets[0] === 'floor' || targets[0] === 'ceiling' ? (F.local([o[0], 0, o[1]]).slice(0, 2) as V2) : [F.x(o[0]), o[1]];
  for (const s of list) {
    const tris = s.tris.map((p): V2 => { const q = rot([p[0] * k, p[1] * k], a); return [org[0] + q[0], org[1] + q[1]]; });
    lay(c, F, tris, coat(c, F, d, s.mat), wear);
  }
}

function coat(c: ArchCtx, F: Face, d: Def<'graphic'>, m: MatRef): MatRef {
  if (d.mode !== 'surface') return m;
  // the finish of the solid (or of a patch) under the drawing
  let name: string | null = null;
  for (const p of c.skins.patches) if (p.axis === F.axis && p.sign === F.sign && Math.abs(p.plane - F.plane) < 0.01 && p.mat.finish) name = p.mat.name;
  if (!name) for (const s of F.solids) {
    const f = s.def.finish;
    const q = typeof f === 'string' || (f && 'name' in f) ? f : undefined;
    if (q) name = typeof q === 'string' ? q : (q as { name: string }).name;
  }
  const f = (name ?? 'plaster') as FinishName;
  const n = COAT[f] ?? (FINISHES[f]?.paint && !finishRef(f).slab ? f : null);
  return n ? { ...finishRef(n, '#ffffff'), rgb: m.rgb } : m;
}

/** Keep only what lies on real wall. */
function lay(c: ArchCtx, F: Face, tris: V2[], mat: MatRef, wear: number): void {
  const reg = F.region({ margin: () => 0, ignore: (h) => h.kind === 'sign' || h.kind === 'hung' || h.kind === 'lamp' || h.kind === 'beam' });
  const out: V2[] = [];
  for (const r of reg.rects()) for (let i = 0; i < tris.length; i += 3) {
    const t = [tris[i], tris[i + 1], tris[i + 2]];
    const q = clip(t, r);
    if (q.length > 2) out.push(...fan(q));
  }
  if (out.length) c.paint(F, out, mat, wear);
}
function clip(t: V2[], r: R4): V2[] {
  const x0 = Math.min(t[0][0], t[1][0], t[2][0]), x1 = Math.max(t[0][0], t[1][0], t[2][0]);
  const y0 = Math.min(t[0][1], t[1][1], t[2][1]), y1 = Math.max(t[0][1], t[1][1], t[2][1]);
  if (x1 <= r[0] || x0 >= r[2] || y1 <= r[1] || y0 >= r[3]) return [];
  if (x0 >= r[0] && x1 <= r[2] && y0 >= r[1] && y1 <= r[3]) return t;
  let p = clipHalf(t, -1, 0, -r[0]);
  if (p.length > 2) p = clipHalf(p, 1, 0, r[2]);
  if (p.length > 2) p = clipHalf(p, 0, -1, -r[1]);
  if (p.length > 2) p = clipHalf(p, 0, 1, r[3]);
  return p;
}

// ───────────────────────────── anamorphic ─────────────────────────────

interface Screen { eye: V3; r: V3; u: V3; d: V3; dist: number }

/** World point → picture coordinates, and the depth along the view. */
function toPicture(s: Screen, p: V3): { q: V2; z: number } {
  const v = sub(p, s.eye);
  const z = dot(v, s.d);
  return { q: [(dot(v, s.r) * s.dist) / z, (dot(v, s.u) * s.dist) / z], z };
}

/** Rectangle of a surface in the picture (convex), cut at a near plane. */
function silhouette(s: Screen, corners: V3[]): V2[] {
  const near = 0.08;
  const out: V3[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    const za = dot(sub(a, s.eye), s.d) - near, zb = dot(sub(b, s.eye), s.d) - near;
    if (za >= 0) out.push(a);
    if ((za < 0) !== (zb < 0)) out.push(add(a, sub(b, a), za / (za - zb)));
  }
  return out.map((p) => toPicture(s, p).q);
}

function project(c: ArchCtx, d: Def<'graphic'>, targets: Def<'graphic'>['on'][], list: Drawn[], wear: number): void {
  const eye = vec(d.eye!);
  const to = vec(d.look ?? [eye[0], eye[1], eye[2] - 4]);
  const dir = norm(sub(to, eye));
  const right = norm(cross(dir, [0, 1, 0]));
  const s: Screen = { eye, r: right, u: cross(right, dir), d: dir, dist: Math.hypot(...sub(to, eye)) };
  const k = d.scale ?? 1, a = (d.turn ?? 0) * DEG, o = d.at ?? [0, 0];
  const moved2 = list.map((l) => ({ mat: l.mat, tris: l.tris.map((p): V2 => { const q = rot([p[0] * k, p[1] * k], a); return [q[0] + o[0], q[1] + o[1]]; }) }));
  // faces of the room, and of the columns and low solids in it
  const faces: Array<{ F: Face; rects: R4[] }> = [];
  for (const id of targets as Array<Exclude<Def<'graphic'>['on'], unknown[]>>) {
    const F = c.face(d.box, id);
    faces.push({ F, rects: F.region({ margin: () => 0, ignore: (h) => ['sign', 'hung', 'lamp', 'beam'].includes(h.kind) }).rects() });
  }
  const [x0, y0, z0, x1, y1, z1] = d.box;
  const blocks = c.a.solids.filter((q) => q.visible && !q.rotated && q.collide && q.mat !== 'glass' && q.b.x0 > x0 + 0.02 && q.b.x1 < x1 - 0.02 && q.b.z0 > z0 + 0.02 && q.b.z1 < z1 - 0.02 && q.b.y1 > y0 + 0.3 && q.b.y0 < y1 && Math.min(q.b.x1 - q.b.x0, q.b.z1 - q.b.z0) > 0.18);
  for (const b of blocks) {
    const box: [number, number, number, number, number, number] = [b.b.x0, y0, b.b.z0, b.b.x1, y1, b.b.z1];
    for (const id of ['n', 's', 'e', 'w'] as const) {
      // the outside of a solid = the inside of a very thin room next to it
      const out = [...box] as typeof box;
      const T = 0.4;
      if (id === 'n') { out[2] = b.b.z1; out[5] = b.b.z1 + T; }
      if (id === 's') { out[5] = b.b.z0; out[2] = b.b.z0 - T; }
      if (id === 'w') { out[0] = b.b.x1; out[3] = b.b.x1 + T; }
      if (id === 'e') { out[3] = b.b.x0; out[0] = b.b.x0 - T; }
      const F = c.face(out, id);
      faces.push({ F, rects: F.region({ margin: () => 0 }).rects() });
    }
  }
  // what stands in front of what: silhouettes of the blocks
  const hulls = blocks.map((b) => {
    const pts: V2[] = [];
    let zmin = Infinity;
    for (const x of [b.b.x0, b.b.x1]) for (const y of [b.b.y0, b.b.y1]) for (const z of [b.b.z0, b.b.z1]) {
      const q = toPicture(s, [x, y, z]);
      zmin = Math.min(zmin, q.z);
      pts.push(q.q);
    }
    return { b, hull: zmin > 0.1 ? convexHull(pts) : null };
  });
  for (const { F, rects } of faces) {
    const n = F.f.w;
    const h = dot(sub(F.f.o, eye), n);
    if (h > -0.02) continue; // seen from behind
    for (const r of rects) {
      const corners = [at(F.f, r[0], r[1], 0), at(F.f, r[2], r[1], 0), at(F.f, r[2], r[3], 0), at(F.f, r[0], r[3], 0)];
      let sil = silhouette(s, corners);
      if (sil.length < 3) continue;
      if (areaOf(sil) < 0) sil = sil.reverse();
      const mid = at(F.f, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2, 0);
      const shade = hulls.filter((q) => q.hull && !touches(q.b.b, corners) && Math.hypot(...sub([(q.b.b.x0 + q.b.b.x1) / 2, mid[1], (q.b.b.z0 + q.b.b.z1) / 2], eye)) < Math.max(...corners.map((p) => Math.hypot(...sub([p[0], mid[1], p[2]], eye))))).map((q) => q.hull!);
      for (const l of moved2) {
        const out: V2[] = [];
        for (let i = 0; i < l.tris.length; i += 3) {
          let polys: V2[][] = [clipConvex([l.tris[i], l.tris[i + 1], l.tris[i + 2]], sil)];
          for (const g of shade) polys = polys.flatMap((p) => minusConvex(p, g));
          for (const p of polys) {
            if (p.length < 3) continue;
            // picture point → ray → plane of the face
            const w = p.map((q): V2 => {
              const ray = add(add([dir[0] * s.dist, dir[1] * s.dist, dir[2] * s.dist], s.r, q[0]), s.u, q[1]);
              const t = h / dot(ray, n);
              const v = F.local(add(eye, ray, t));
              return [v[0], v[1]];
            });
            out.push(...fan(w));
          }
        }
        if (out.length) c.paint(F, out, coat(c, F, d, l.mat), wear);
      }
    }
  }
}
const areaOf = (p: V2[]): number => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;
const touches = (b: { x0: number; x1: number; z0: number; z1: number }, c: V3[]): boolean => c.every((p) => p[0] > b.x0 - 0.01 && p[0] < b.x1 + 0.01 && p[2] > b.z0 - 0.01 && p[2] < b.z1 + 0.01);
/** Convex ∩ convex (counter-clockwise). */
function clipConvex(p: V2[], by: V2[]): V2[] {
  for (let i = 0; i < by.length && p.length > 2; i++) {
    const a = by[i], b = by[(i + 1) % by.length];
    const nx = b[1] - a[1], ny = -(b[0] - a[0]);
    p = clipHalf(p, nx, ny, nx * a[0] + ny * a[1]);
  }
  return p.length > 2 ? p : [];
}
function minusConvex(p: V2[], by: V2[]): V2[][] {
  if (p.length < 3 || clipConvex(p, by).length < 3) return p.length < 3 ? [] : [p];
  const out: V2[][] = [];
  let left = p;
  for (let i = 0; i < by.length && left.length > 2; i++) {
    const a = by[i], b = by[(i + 1) % by.length];
    const nx = b[1] - a[1], ny = -(b[0] - a[0]), k = nx * a[0] + ny * a[1];
    const outside = clipHalf(left, -nx, -ny, -k);
    if (outside.length > 2) out.push(outside);
    left = clipHalf(left, nx, ny, k);
  }
  return out;
}
export function convexHull(p: V2[]): V2[] {
  const s = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (q: V2[]): V2[] => {
    const o: V2[] = [];
    for (const v of q) {
      while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (v[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (v[0] - o[o.length - 2][0]) <= 1e-12) o.pop();
      o.push(v);
    }
    o.pop();
    return o;
  };
  return [...half(s), ...half(s.reverse())];
}
