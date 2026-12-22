/** Floors: borders and patches of another finish, metal inlays, drains, thresholds. Columns. */
import type { ArchMat } from '../../types';
import type { Solid } from '../detail/analyze';
import { ArchCtx, matOf, type Def } from './ctx';
import { strokeTriangles } from './font';
import { circle, frame, moved, NX, NY, NZ, parseMat, PX, PY, PZ, random, slab, triangulate, WORLD, type Fr, type Pen, type V2 } from './mesh';
import type { Face, R4 } from './surface';
import { slatProfile, stick } from './walls';

/** x, z rectangle → local rectangle of a floor face. */
const local = (F: Face, r: readonly [number, number, number, number]): R4 => F.rectOf([r[0], 0, r[1]], [r[2], 0, r[3]]);

export function floor(c: ArchCtx, d: Def<'floor'>): void {
  const F = c.face(d.box, d.on ?? 'floor');
  const mat = matOf(d.finish);
  const all = F.all;
  const rects: R4[] = (d.rects ?? []).map((r) => local(F, r));
  if (d.border) {
    // a frame `border[1]` wide, `border[0]` away from the walls
    const [off, w] = d.border;
    const o: R4 = [all[0] + off, all[1] + off, all[2] - off, all[3] - off];
    rects.push([o[0], o[1], o[2], o[1] + w], [o[0], o[3] - w, o[2], o[3]], [o[0], o[1] + w, o[0] + w, o[3] - w], [o[2] - w, o[1] + w, o[2], o[3] - w]);
  }
  if (!d.rects && !d.border) rects.push(all);
  const ground = F.region({ ignore: () => true }).rects();
  for (const r of rects) for (const g of ground) {
    const q: R4 = [Math.max(r[0], g[0]), Math.max(r[1], g[1]), Math.min(r[2], g[2]), Math.min(r[3], g[3])];
    if (q[2] - q[0] > 0.005 && q[3] - q[1] > 0.005) c.patch(F, q, mat);
  }
  if (d.on === 'ceiling' && !d.rects && !d.border && mat.name !== 'acousticTile') c.claims.ceilings.push(c.aabb(F, F.all, 0.05, 0.05));
  if (d.edge) {
    const w = d.edgeW ?? 0.012;
    const m = parseMat(d.edge);
    const lines: V2[][] = [];
    if (d.border) {
      for (const e of [d.border[0], d.border[0] + d.border[1]]) lines.push([[all[0] + e, all[1] + e], [all[2] - e, all[1] + e], [all[2] - e, all[3] - e], [all[0] + e, all[3] - e]]);
    }
    for (const r of (d.rects ?? []).map((q) => local(F, q))) lines.push([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
    const out: V2[] = [];
    for (const l of lines) strokeTriangles(l, w, true, out);
    c.paint(F, onGround(F, out), m, 0);
  }
}

/** Cut triangles at the edges of the floor and around plates. */
function onGround(F: Face, tris: V2[]): V2[] {
  const reg = F.region();
  const out: V2[] = [];
  for (const r of reg.rects()) for (let i = 0; i < tris.length; i += 3) {
    let p: V2[] = [tris[i], tris[i + 1], tris[i + 2]];
    for (const [a, b, k] of [[-1, 0, -r[0]], [1, 0, r[2]], [0, -1, -r[1]], [0, 1, r[3]]]) {
      const q: V2[] = [];
      for (let j = 0; j < p.length; j++) {
        const u = p[j], v = p[(j + 1) % p.length];
        const du = a * u[0] + b * u[1] - k, dv = a * v[0] + b * v[1] - k;
        if (du <= 0) q.push(u);
        if ((du < 0 && dv > 0) || (du > 0 && dv < 0)) { const t = du / (du - dv); q.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]); }
      }
      p = q;
      if (p.length < 3) break;
    }
    for (let j = 1; j + 1 < p.length; j++) out.push(p[0], p[j], p[j + 1]);
  }
  return out;
}

/** Where the lines ab and cd cross. */
const meet = (a: V2, b: V2, c: V2, d: V2): V2 => {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1];
  const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / (ux * vy - uy * vx);
  return [a[0] + ux * t, a[1] + uy * t];
};

export function inlay(c: ArchCtx, d: Def<'inlay'>): void {
  const F = c.face(d.box, 'floor');
  const all = F.all;
  const w = d.w ?? 0.012;
  const at0: V2 = d.at ? (F.local([d.at[0], 0, d.at[1]]).slice(0, 2) as V2) : [(all[0] + all[2]) / 2, (all[1] + all[3]) / 2];
  const layers = new Map<string, V2[]>();
  const put = (m: ArchMat, t: V2[]): void => {
    let l = layers.get(m);
    if (!l) layers.set(m, (l = []));
    for (const p of t) l.push(p);
  };
  const line = (m: ArchMat, p: V2[], ww: number, closed = false): void => { const o: V2[] = []; strokeTriangles(p, ww, closed, o); put(m, o); };
  const fill = (m: ArchMat, contour: V2[], holes: V2[][] = []): void => {
    const { pts, tris } = triangulate(contour, holes);
    put(m, tris.flatMap((t) => t.map((i) => pts[i])));
  };
  const M = d.mat, M2 = d.mat2 ?? d.mat, M3 = d.mat3 ?? M2;
  const far = Math.hypot(all[2] - all[0], all[3] - all[1]);
  const [px, py] = Array.isArray(d.pitch) ? d.pitch : [d.pitch ?? 1.2, d.pitch ?? 1.2];
  switch (d.pattern) {
    case 'grid': {
      const nx = Math.max(1, Math.round((all[2] - all[0]) / px)), ny = Math.max(1, Math.round((all[3] - all[1]) / py));
      for (let i = 1; i < nx; i++) { const x = all[0] + ((all[2] - all[0]) * i) / nx; line(M, [[x, all[1]], [x, all[3]]], w); }
      for (let j = 1; j < ny; j++) { const y = all[1] + ((all[3] - all[1]) * j) / ny; line(M, [[all[0], y], [all[2], y]], w); }
      break;
    }
    case 'border': {
      const n = d.n ?? 2, e = d.size ?? 0.4;
      for (let i = 0; i < n; i++) { const q = e + i * px * 0.1; line(M, [[all[0] + q, all[1] + q], [all[2] - q, all[1] + q], [all[2] - q, all[3] - q], [all[0] + q, all[3] - q]], w, true); }
      break;
    }
    case 'rays': {
      const n = d.n ?? 24, r0 = d.size ?? 0.6;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; line(M, [[at0[0] + r0 * Math.cos(a), at0[1] + r0 * Math.sin(a)], [at0[0] + far * Math.cos(a), at0[1] + far * Math.sin(a)]], w); }
      line(M, circle(at0[0], at0[1], r0, 64), w * 1.5, true);
      break;
    }
    case 'perspective': {
      // lines that run to a vanishing point, crossed by lines whose spacing shrinks towards it
      const n = d.n ?? 11;
      const south = Math.abs(at0[1] - all[1]) > Math.abs(at0[1] - all[3]);
      const y1 = south ? all[1] : all[3]; // the near edge
      const D = Math.abs(at0[1] - y1);
      const span = (all[2] - all[0]) * 1.6;
      for (let i = 0; i < n; i++) {
        const x = at0[0] + ((i + 0.5) / n - 0.5) * span;
        const k = Math.max(0.02, (d.size ?? 0.6) / Math.max(0.1, D));
        line(M, [[x, y1], [at0[0] + (x - at0[0]) * k, y1 + (at0[1] - y1) * (1 - k)]], w);
      }
      let q = 1;
      for (let i = 0; i < 16; i++) {
        q *= 0.8;
        const y = at0[1] + (y1 - at0[1]) * q;
        if (Math.abs(y - at0[1]) < (d.size ?? 0.6)) break;
        const h = (span / 2) * q;
        line(M, [[at0[0] - h, y], [at0[0] + h, y]], w);
      }
      break;
    }
    case 'compass': {
      const R = d.size ?? 1.4;
      line(M, circle(at0[0], at0[1], R, 96), w * 2, true);
      line(M, circle(at0[0], at0[1], R * 0.86, 96), w, true);
      line(M, circle(at0[0], at0[1], R * 0.3, 64), w, true);
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2, l = i % 6 === 0 ? 0.08 : 0.04;
        line(M, [[at0[0] + R * 0.86 * Math.cos(a), at0[1] + R * 0.86 * Math.sin(a)], [at0[0] + R * (0.86 + l) * Math.cos(a), at0[1] + R * (0.86 + l) * Math.sin(a)]], w * 0.7);
      }
      const p = (r: number, b: number): V2 => [at0[0] + R * r * Math.cos(b), at0[1] + R * r * Math.sin(b)];
      const Q = Math.PI / 4, sh = 0.115 * Math.SQRT2, long = 1.12, short = 0.62;
      // the diagonal points begin where they come out from under the main ones
      for (let i = 0; i < 4; i++) {
        // every point: one light and one dark half
        const a = i * 2 * Q, d2 = a + Q;
        fill(M2, [p(0, 0), p(sh, a - Q), p(long * 0.98, a)]);
        fill(M3, [p(0, 0), p(long * 0.98, a), p(sh, a + Q)]);
        line(M, [p(sh, a - Q), p(long, a), p(sh, a + Q)], w * 0.7);
        const X = meet(p(sh, d2), p(long, a), p(sh, a), p(short, d2)), Y = meet(p(sh, d2), p(long, a + 2 * Q), p(sh, a + 2 * Q), p(short, d2));
        fill(M2, [p(sh, d2), X, p(short * 0.98, d2)]);
        fill(M3, [p(sh, d2), p(short * 0.98, d2), Y]);
        line(M, [X, p(short, d2), Y], w * 0.7);
      }
      break;
    }
    case 'rings': {
      const n = d.n ?? 5, R = d.size ?? 2;
      for (let i = 1; i <= n; i++) line(M, circle(at0[0], at0[1], (R * i) / n, Math.min(160, 48 + i * 16)), w, true);
      break;
    }
    case 'medallion': {
      const R = d.size ?? 1.2;
      const seg = 72;
      fill(M2, circle(at0[0], at0[1], R, seg), [circle(at0[0], at0[1], R * 0.8, seg)]);
      line(M, circle(at0[0], at0[1], R, seg), w * 1.6, true);
      line(M, circle(at0[0], at0[1], R * 0.8, seg), w * 1.2, true);
      const n = d.n ?? 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, m = (a + b) / 2;
        const p = (r: number, q: number): V2 => [at0[0] + R * r * Math.cos(q), at0[1] + R * r * Math.sin(q)];
        fill(i % 2 ? M3 : M2, [p(0.2, m), p(0.52, a), p(0.76, m), p(0.52, b)]);
        line(M, [p(0.2, m), p(0.52, a), p(0.76, m), p(0.52, b)], w * 0.6, true);
      }
      fill(M3, circle(at0[0], at0[1], R * 0.16, 40));
      line(M, circle(at0[0], at0[1], R * 0.16, 40), w, true);
      break;
    }
    case 'lines':
      for (const l of d.lines ?? []) {
        const a = F.local([l[0], 0, l[1]]), b = F.local([l[2], 0, l[3]]);
        line(M, [[a[0], a[1]], [b[0], b[1]]], w);
      }
      break;
  }
  // lines cover fillings
  const order = [...layers].sort((a, b) => Number(a[0] === M) - Number(b[0] === M));
  for (const [i, [m, t]] of order.entries()) c.paint(F, onGround(F, t), parseMat(m), 0, m === M ? 2 : i ? 1 : 0);
}

// ───────────────────────────── drains, boxes, thresholds ─────────────────────────────

export function floorItem(c: ArchCtx, d: Def<'floorItem'>): void {
  const F = c.face(d.box, 'floor');
  const f = F.f;
  const p = c.pen(d.mat ?? (d.type === 'mat' ? 'rubber#2a2b2d' : d.type === 'threshold' ? 'brass' : 'steel#8f9290'));
  const dark = c.pen('paint#0e0f10');
  for (const q of d.at) {
    const r = local(F, [q[0] - q[2] / 2, q[1] - q[3] / 2, q[0] + q[2] / 2, q[1] + q[3] / 2]);
    const W = r[2] - r[0], H = r[3] - r[1];
    if (d.type === 'threshold') {
      slab(p, f, r[0], r[2], r[1], r[3], 0, 0.006, { hide: NZ, bevel: 0.003 });
      continue;
    }
    if (d.type === 'mat') {
      slab(p, f, r[0], r[2], r[1], r[3], 0, 0.004, { hide: NZ, bevel: 0.002 });
      const n = Math.round((W > H ? H : W) / 0.03);
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n);
        if (W > H) slab(p, f, r[0] + 0.03, r[2] - 0.03, r[1] + H * t - 0.008, r[1] + H * t + 0.008, 0.004, 0.0085, { hide: NZ, bevel: 0.002 });
        else slab(p, f, r[0] + W * t - 0.008, r[0] + W * t + 0.008, r[1] + 0.03, r[3] - 0.03, 0.004, 0.0085, { hide: NZ, bevel: 0.002 });
      }
      continue;
    }
    const e = 0.022;
    slab(dark, f, r[0] + e, r[2] - e, r[1] + e, r[3] - e, 0, 0.001, { hide: NZ, bevel: 0, whole: true });
    slab(p, f, r[0], r[2], r[1], r[1] + e, 0, 0.005, { hide: NZ });
    slab(p, f, r[0], r[2], r[3] - e, r[3], 0, 0.005, { hide: NZ });
    slab(p, f, r[0], r[0] + e, r[1] + e, r[3] - e, 0, 0.005, { hide: NZ });
    slab(p, f, r[2] - e, r[2], r[1] + e, r[3] - e, 0, 0.005, { hide: NZ });
    if (d.type === 'box') {
      slab(p, f, r[0] + e + 0.003, r[2] - e - 0.003, r[1] + e + 0.003, r[3] - e - 0.003, 0, 0.0045, { hide: NZ });
      slab(dark, f, (r[0] + r[2]) / 2 - 0.03, (r[0] + r[2]) / 2 + 0.03, r[3] - e - 0.03, r[3] - e - 0.015, 0.0045, 0.0052, { hide: NZ, bevel: 0 });
      continue;
    }
    const lengthways = W >= H;
    const L = lengthways ? W : H;
    const n = Math.max(2, Math.round((L - 2 * e) / 0.024));
    for (let i = 0; i < n; i++) {
      const t = e + ((i + 0.5) * (L - 2 * e)) / n;
      if (lengthways) slab(p, f, r[0] + t - 0.006, r[0] + t + 0.006, r[1] + e, r[3] - e, 0.001, 0.0048, { hide: NZ | PY | NY, bevel: 0.001 });
      else slab(p, f, r[0] + e, r[2] - e, r[1] + t - 0.006, r[1] + t + 0.006, 0.001, 0.0048, { hide: NZ | PX | NX, bevel: 0.001 });
    }
  }
}

// ───────────────────────────── corners ─────────────────────────────

/** Angle trims on convex vertical edges. */
export function corners(c: ArchCtx, d: Def<'corners'>): void {
  const [x0, y0, z0, x1, y1, z1] = d.box;
  const y = y0 + 1;
  const free = (x: number, z: number): boolean => x > x0 && x < x1 && z > z0 && z < z1 && !c.a.solidAt(x, y, z, (s) => s.visible && s.mat !== 'glass' && s.mat !== 'trim');
  const found = new Map<string, { x: number; z: number; dx: number; dz: number; top: number }>();
  for (const s of c.a.solids) {
    const b = s.b;
    if (!s.visible || s.rotated || s.mat === 'glass' || s.mat === 'trim' || b.y0 > y0 + 0.05 || b.y1 < y0 + 1.6) continue;
    for (const [x, dx] of [[b.x0, -1], [b.x1, 1]]) for (const [z, dz] of [[b.z0, -1], [b.z1, 1]]) {
      const e = 0.03;
      if (free(x + dx * e, z + dz * e) && free(x + dx * e, z - dz * e) && free(x - dx * e, z + dz * e)) found.set(`${x.toFixed(2)},${z.toFixed(2)}`, { x, z, dx, dz, top: Math.min(b.y1, y1) });
    }
  }
  let list = [...found.values()];
  if (d.at) list = d.at.flatMap((p) => list.slice().sort((a, b) => Math.hypot(a.x - p[0], a.z - p[1]) - Math.hypot(b.x - p[0], b.z - p[1])).slice(0, 1));
  const p = c.pen(d.mat), leg = d.leg ?? 0.035, t = 0.004;
  for (const q of new Set(list)) {
    const h = Math.min(d.h ?? Infinity, q.top - y0);
    slab(p, WORLD, q.x - q.dx * leg, q.x + q.dx * t, y0, y0 + h, q.z, q.z + q.dz * t, { hide: q.dz > 0 ? NZ : PZ, grain: 1, bevel: 0.0012 });
    slab(p, WORLD, q.x, q.x + q.dx * t, y0, y0 + h, q.z - q.dz * leg, q.z, { hide: q.dx > 0 ? NX : PX, grain: 1, bevel: 0.0012 });
    c.claims.columns.push({ x0: q.x - 0.06, y0, z0: q.z - 0.06, x1: q.x + 0.06, y1: y0 + h, z1: q.z + 0.06 });
  }
}

// ───────────────────────────── columns ─────────────────────────────

export function columns(c: ArchCtx, d: Def<'columns'>): void {
  const [x0, y0, z0, x1, y1, z1] = d.box;
  const all = c.a.solids.filter((s) => {
    const b = s.b, w = b.x1 - b.x0, h = b.z1 - b.z0;
    return s.visible && !s.rotated && s.mat !== 'glass' && w >= 0.15 && h >= 0.15 && w <= 1.3 && h <= 1.3 && b.y1 - b.y0 > 1.8
      && b.x0 > x0 - 0.01 && b.x1 < x1 + 0.01 && b.z0 > z0 - 0.01 && b.z1 < z1 + 0.01 && b.y0 < y1 - 1 && b.y1 > y0 + 1;
  });
  const mid = (s: Solid): V2 => [(s.b.x0 + s.b.x1) / 2, (s.b.z0 + s.b.z1) / 2];
  const chosen = d.at ? d.at.map((p) => all.slice().sort((a, b) => Math.hypot(mid(a)[0] - p[0], mid(a)[1] - p[1]) - Math.hypot(mid(b)[0] - p[0], mid(b)[1] - p[1]))[0]).filter(Boolean) : all;
  for (const s of new Set(chosen)) column(c, s, d);
}

function column(c: ArchCtx, s: Solid, d: Def<'columns'>): void {
  const b = s.b;
  const [cx, cz] = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
  const y0 = Math.max(b.y0, d.box[1]), top = Math.min(b.y1, d.box[4]);
  const H = Math.min(d.h ?? Infinity, top - y0);
  const f: Fr = frame([cx, y0, cz], [1, 0, 0], [0, 0, -1], [0, 1, 0]);
  const hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
  const style = d.style ?? 'jacket';
  const p = c.pen(d.mat);
  c.claims.columns.push({ x0: b.x0 - 0.05, y0, z0: b.z0 - 0.05, x1: b.x1 + 0.05, y1: y0 + H, z1: b.z1 + 0.05 });
  c.claims.skirting.push({ x0: b.x0 - 0.05, y0: y0 - 0.01, z0: b.z0 - 0.05, x1: b.x1 + 0.05, y1: y0 + 0.2, z1: b.z1 + 0.05 });
  const T = 0.02;
  // four faces as frames: u along the face, v up, w out
  const faces: Array<{ g: Fr; w: number }> = [
    { g: frame([cx, y0, b.z1], [1, 0, 0], [0, 1, 0], [0, 0, 1]), w: hx }, { g: frame([cx, y0, b.z0], [-1, 0, 0], [0, 1, 0], [0, 0, -1]), w: hx },
    { g: frame([b.x1, y0, cz], [0, 0, -1], [0, 1, 0], [1, 0, 0]), w: hz }, { g: frame([b.x0, y0, cz], [0, 0, 1], [0, 1, 0], [-1, 0, 0]), w: hz },
  ];
  let lo = 0, hi = H;
  const ring = (q: Pen, h0: number, h1: number, out: number, bevel = 0.003): void => slab(q, f, -hx - out, hx + out, -hz - out, hz + out, h0, h1, { hide: h0 < 0.001 ? NZ : 0, grain: 0, bevel });
  if (d.base !== false) {
    const q = c.pen(d.base ?? d.mat);
    ring(q, 0, 0.16, T + 0.012);
    ring(q, 0.16, 0.175, T + 0.006, 0.006);
    lo = 0.17;
  }
  if (d.capital !== false && (d.h === undefined || d.h >= top - y0)) {
    const q = c.pen(d.capital ?? d.mat);
    ring(q, H - 0.05, H, T + 0.05);
    ring(q, H - 0.11, H - 0.05, T + 0.025);
    hi = H - 0.11;
  }
  const trim = c.pen(d.trim ?? d.mat);
  const rnd = random(`col${cx},${cz}`);
  switch (style) {
    case 'jacket': {
      // folded sheet with a shadow joint in the middle of two sides and rings at the joints
      const n = Math.max(1, Math.round((hi - lo) / 2.4));
      for (let i = 0; i < n; i++) {
        const a = lo + ((hi - lo) * i) / n + (i ? 0.004 : 0), e = lo + ((hi - lo) * (i + 1)) / n;
        slab(p.tone(0.97 + rnd() * 0.06, rnd() * 5, rnd() * 5), f, -hx - T, hx + T, -hz - T, hz + T, a, e, { hide: NZ, grain: 2, bevel: 0.012 });
      }
      for (const k of [0, 1]) slab(c.pen('paint#101113'), faces[k].g, -0.003, 0.003, lo, hi, T - 0.002, T + 0.0006, { hide: NZ, bevel: 0 });
      break;
    }
    case 'panel': {
      for (const { g, w } of faces) {
        const W = w + T, s0 = Math.min(0.07, W * 0.3);
        slab(p.tone(0.95 + rnd() * 0.08, rnd() * 5, rnd() * 2), g, -W, W, lo, hi, 0, T - 0.008, { hide: NZ, grain: 1 });
        for (const k of [-1, 1]) slab(p.tone(0.95 + rnd() * 0.08, rnd() * 5, rnd() * 2), g, k > 0 ? W - s0 : -W, k > 0 ? W : -W + s0, lo, hi, 0, T, { hide: NZ, grain: 1 });
        for (const h of [lo, lo + (hi - lo) * 0.38, hi - s0]) slab(p.tone(0.95 + rnd() * 0.08, rnd() * 5, rnd() * 2), g, -W + s0, W - s0, h, h + s0, 0, T, { hide: NZ | PX | NX, grain: 0 });
      }
      break;
    }
    case 'slats': case 'fluted': {
      const round = style === 'fluted';
      const back = c.pen(round ? d.mat : 'felt#1d1c1b');
      slab(back, f, -hx - 0.004, hx + 0.004, -hz - 0.004, hz + 0.004, lo, hi, { hide: NZ, grain: 2, bevel: 0 });
      for (const { g, w } of faces) {
        const n = Math.max(3, Math.round((2 * w + 0.03) / 0.055));
        const pitch = (2 * w + 0.036) / n;
        const prof = slatProfile(round ? 'round' : 'square', pitch * (round ? 0.94 : 0.62), 0.024);
        for (let i = 0; i < n; i++) stick(p.tone(0.92 + rnd() * 0.16, rnd() * 6, rnd() * 3), g, prof, -w - 0.018 + (i + 0.5) * pitch, lo, hi, false, 0.002, true);
      }
      break;
    }
    case 'tile': {
      slab(p, f, -hx - 0.012, hx + 0.012, -hz - 0.012, hz + 0.012, lo, hi, { hide: NZ, grain: 2, bevel: 0.002 });
      // metal corner beads
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) slab(trim, moved(f, sx * (hx + 0.009), sz * (hz + 0.009), 0), -0.005, 0.005, -0.005, 0.005, lo, hi, { hide: NZ, grain: 2, bevel: 0.002 });
      break;
    }
    case 'bands': {
      const bands = d.bands ?? [{ y: [0, H], mat: d.mat }];
      // a band over another one stands a coat prouder
      bands.forEach((q, k) => {
        const t = 0.0015 + 0.0012 * k;
        slab(c.pen(q.mat), f, -hx - t, hx + t, -hz - t, hz + t, q.y[0], Math.min(H, q.y[1]), { hide: NZ, grain: 2, bevel: 0 });
      });
      break;
    }
  }
  if (d.bands && style !== 'bands') for (const q of d.bands) ring(c.pen(q.mat), q.y[0], q.y[1], T + 0.004, 0.002);
}
