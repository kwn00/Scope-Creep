/** Ducts, pipes, trays, conduits, festoon strings along a path. */
import type { ArchMat } from '../../types';
import { ArchCtx, vec, type Def } from './ctx';
import {
  add, along, at, ball, bar, bend, cross, dot, frame, lathe, len, mix3, moved, mul, norm, profile, random, rod, SEG, slab, sub, sweep, tube, type Fr, type Pen, type V3, circle, flat,
} from './mesh';

const UP: V3 = [0, 1, 0];

/** Points every `step` metres along a polyline, with the direction there. */
function marks(path: V3[], step: number, first = step / 2): Array<{ p: V3; d: V3; s: number }> {
  const out: Array<{ p: V3; d: V3; s: number }> = [];
  let s = 0, next = first;
  for (let i = 0; i + 1 < path.length; i++) {
    const L = len(sub(path[i + 1], path[i])), d = norm(sub(path[i + 1], path[i]));
    while (next <= s + L + 1e-6) {
      out.push({ p: add(path[i], d, next - s), d, s: next });
      next += step;
    }
    s += L;
  }
  return out;
}
const total = (path: V3[]): number => path.slice(1).reduce((s, p, i) => s + len(sub(p, path[i])), 0);
function pointAt(path: V3[], s: number): { p: V3; d: V3 } {
  for (let i = 0; i + 1 < path.length; i++) {
    const L = len(sub(path[i + 1], path[i])), d = norm(sub(path[i + 1], path[i]));
    if (s <= L || i + 2 === path.length) return { p: add(path[i], d, Math.min(s, L)), d };
    s -= L;
  }
  return { p: path[0], d: [1, 0, 0] };
}
/** Sideways, horizontal. */
const side = (d: V3): V3 => (Math.abs(d[1]) > 0.95 ? [1, 0, 0] : norm(cross(d, UP)));

/** Path moved sideways by `off` with its corners kept parallel. */
function parallel(path: V3[], off: number): V3[] {
  if (Math.abs(off) < 1e-6) return path;
  const n = path.length;
  const S = path.slice(1).map((p, i) => side(norm(sub(p, path[i]))));
  return path.map((p, i) => {
    const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 2, i)];
    const m = norm(add(a, b));
    return add(p, m, off / Math.max(0.35, dot(m, b)));
  });
}

export function run(c: ArchCtx, d: Def<'run'>): void {
  const path = d.path.map(vec);
  if (path.length < 2) return;
  switch (d.type) {
    case 'duct': return duct(c, d, path);
    case 'ductRect': return ductRect(c, d, path);
    case 'tray': return tray(c, d, path);
    case 'festoon': return festoon(c, d, path);
    default: return pipes(c, d, path);
  }
}

function hangers(c: ArchCtx, d: Def<'run'>, path: V3[], step: number, half: number, below: number, strap?: (p: V3, dir: V3) => void): void {
  if (d.hang === undefined) return;
  const p = c.pen('metal#8d9094');
  for (const m of marks(path, step)) {
    if (Math.abs(m.d[1]) > 0.3 || d.hang - m.p[1] < 0.02) continue;
    const s = side(m.d);
    if (strap) strap(m.p, m.d);
    for (const k of half > 0 ? [-1, 1] : [0]) {
      const a = add(m.p, s, k * half);
      rod(p, [a[0], a[1] + below, a[2]], [a[0], d.hang, a[2]], 0.004, 6);
    }
  }
}

// ───────────────────────────── ducts ─────────────────────────────

function duct(c: ArchCtx, d: Def<'run'>, path: V3[]): void {
  const r = d.r ?? 0.2;
  const p = c.pen(d.mat ?? 'steel');
  tube(p, path, r, { n: r > 0.15 ? 24 : 16, bend: r * 1.6, steps: 6 });
  // spiral seams would be too fine: swaged joints every 1.5 m, wide collars at the ends
  for (const m of marks(path, 1.5, 0.75)) lathe(p, along(m.p, m.d), [[r, -0.03], [r + 0.012, -0.02], [r + 0.012, 0.02], [r, 0.03]], r > 0.15 ? 24 : 16);
  for (const e of [0, 1]) {
    const m = pointAt(path, e ? total(path) - 1e-4 : 0);
    lathe(p, along(m.p, m.d), [[r, -0.02], [r + 0.025, -0.02], [r + 0.025, 0.02], [r, 0.02]], 24);
    // closed ends (hidden in a wall or a cap)
    flat(p, along(m.p, e ? m.d : mul(m.d, -1)), circle(0, 0, r, 24), [], 0.002);
  }
  if (d.outlets) for (const m of marks(path, d.outlets, d.outlets / 2)) {
    if (Math.abs(m.d[1]) > 0.3) continue;
    // drum louvre looking down and out
    const s = side(m.d);
    const w = norm([s[0] * 0.75, -0.85, s[2] * 0.75]);
    const g = frame(add(m.p, w, r - 0.004), m.d, norm(cross(w, m.d)), w);
    const L = 0.32, H = Math.min(0.13, r * 0.9);
    const dark = c.pen('paint#26282a');
    slab(p, g, -L, L, -H / 2 - 0.02, -H / 2, 0, 0.03, {});
    slab(p, g, -L, L, H / 2, H / 2 + 0.02, 0, 0.03, {});
    slab(p, g, -L - 0.02, -L, -H / 2 - 0.02, H / 2 + 0.02, 0, 0.03, {});
    slab(p, g, L, L + 0.02, -H / 2 - 0.02, H / 2 + 0.02, 0, 0.03, {});
    slab(dark, g, -L, L, -H / 2, H / 2, -0.01, 0.006, { bevel: 0 });
    for (let i = 0; i < 11; i++) slab(p, g, -L + ((i + 0.5) * 2 * L) / 11 - 0.002, -L + ((i + 0.5) * 2 * L) / 11 + 0.002, -H / 2, H / 2, 0.006, 0.024, { bevel: 0 });
  }
  hangers(c, d, path, 2.2, r + 0.012, 0, (q, dir) => {
    const s = side(dir);
    const strap = c.pen('metal#8d9094');
    const pts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + (Math.PI * i) / 10;
      pts.push(add(add(q, s, Math.cos(a) * (r + 0.004)), UP, Math.sin(a) * (r + 0.004)));
    }
    sweep(strap, pts, dir, profile([[-0.002, -0.014], [0.002, -0.014], [0.002, 0.014], [-0.002, 0.014]], { closed: true, bevel: 0 }), { smooth: true });
  });
}

function ductRect(c: ArchCtx, d: Def<'run'>, path: V3[]): void {
  const [w, h] = d.size ?? [0.5, 0.3];
  const p = c.pen(d.mat ?? 'steel');
  const pts = path.length > 2 ? bend(path, Math.max(w, h) * 0.9, 4) : path.map((q) => ({ p: q, curve: false }));
  const P = pts.map((q) => q.p);
  const box = profile([[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]], { closed: true, bevel: 0.004 });
  sweep(p, P, UP, box, { caps: true });
  for (const m of marks(P, 1.25, 0.6)) {
    const g = along(m.p, m.d);
    // flange pair with corner pieces
    for (const z of [-0.012, 0.012]) {
      const fl = profile([[w / 2 + 0.024, -h / 2 - 0.024], [w / 2 + 0.024, h / 2 + 0.024], [-w / 2 - 0.024, h / 2 + 0.024], [-w / 2 - 0.024, -h / 2 - 0.024]], { closed: true, bevel: 0.001 });
      sweep(p, [at(g, 0, 0, z - 0.004), at(g, 0, 0, z + 0.004)], UP, fl, { caps: true });
    }
  }
  // cross breaks: the sheet is folded very flat from corner to corner
  if (d.outlets) for (const m of marks(P, d.outlets, d.outlets / 2)) {
    if (Math.abs(m.d[1]) > 0.3) continue;
    const s = side(m.d);
    const g = frame(add(m.p, UP, -h / 2), m.d, s, [0, -1, 0]);
    const a = 0.26, b = Math.min(0.26, w * 0.4);
    grille(c, p, g, a, b);
  }
  hangers(c, d, P, 2.4, w / 2 + 0.05, -h / 2 - 0.02, (q, dir) => {
    const s = side(dir);
    const strap = c.pen('metal#8d9094');
    bar(strap, add(add(q, s, -w / 2 - 0.07), UP, -h / 2 - 0.02), add(add(q, s, w / 2 + 0.07), UP, -h / 2 - 0.02), 0.04, 0.03, { bevel: 0.002 });
  });
}
function grille(c: ArchCtx, p: Pen, g: Fr, a: number, b: number): void {
  const dark = c.pen('paint#26282a');
  slab(dark, g, -a, a, -b, b, 0, 0.004, { bevel: 0 });
  for (const [x0, x1, y0, y1] of [[-a - 0.025, a + 0.025, b, b + 0.025], [-a - 0.025, a + 0.025, -b - 0.025, -b], [-a - 0.025, -a, -b, b], [a, a + 0.025, -b, b]]) slab(p, g, x0, x1, y0, y1, 0, 0.03, {});
  const n = Math.round((2 * b) / 0.035);
  for (let i = 0; i < n; i++) {
    const y = -b + ((i + 0.5) * 2 * b) / n;
    slab(p, g, -a, a, y - 0.003, y + 0.009, 0.006, 0.022, { bevel: 0.0008 });
  }
}

// ───────────────────────────── pipes ─────────────────────────────

function pipes(c: ArchCtx, d: Def<'run'>, path: V3[]): void {
  const thin = d.type === 'conduit';
  const r = d.r ?? (thin ? 0.0125 : 0.045);
  const n = d.n ?? 1;
  const pitch = d.pitch ?? r * 3.2;
  const seg = thin ? 8 : r > 0.06 ? 18 : 14;
  for (let i = 0; i < n; i++) {
    const q = parallel(path, (i - (n - 1) / 2) * pitch);
    const mat: ArchMat = d.mats?.[i % d.mats.length] ?? d.mat ?? (thin ? 'steel' : 'paint#5d6a6c');
    const p = c.pen(mat);
    tube(p, q, r, { n: seg, bend: thin ? r * 6 : r * 2.4, steps: thin ? 4 : 5, caps: true });
    if (!thin) {
      // flanges at every turn and every 3 m
      const flange = (m: { p: V3; d: V3 }): void => {
        const f = along(m.p, m.d);
        lathe(p, f, [[r, -0.022], [r * 1.55, -0.02], [r * 1.55, -0.003], [r * 1.5, 0], [r * 1.55, 0.003], [r * 1.55, 0.02], [r, 0.022]], seg);
        const nb = r > 0.05 ? 8 : 6;
        const b = c.pen('metal#9a9da0');
        for (let k = 0; k < nb; k++) {
          const a = (k / nb) * Math.PI * 2;
          rod(b, at(f, Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3, -0.03), at(f, Math.cos(a) * r * 1.3, Math.sin(a) * r * 1.3, 0.03), r * 0.1 + 0.002, 6, true);
        }
      };
      if (r > 0.03) for (const m of marks(q, 3, 1.1 + i * 0.4)) flange(m);
      if (d.band) {
        const b = c.pen(`paint${d.band.startsWith('#') ? d.band : `#${d.band}`}` as ArchMat);
        for (const m of marks(q, 2.6, 0.5)) {
          const f = along(m.p, m.d);
          lathe(b, f, [[r + 0.001, -0.07], [r + 0.0012, 0.07]], seg);
        }
      }
      for (const s of d.valves ?? []) valve(c, p, pointAt(q, s), r);
    } else {
      const box = c.pen(mat);
      // draw boxes at the turns
      for (let k = 1; k + 1 < q.length; k++) if (n === 1 && k % 2 === 1) lathe(box, along(add(q[k], UP, 0), [0, 0, 1]), [[0.045, -0.02], [0.045, 0.02], [0, 0.022]], 12);
    }
  }
  const w = ((n - 1) * pitch) / 2;
  if (thin) {
    // saddles
    const s = c.pen('steel');
    for (const m of marks(path, 1.1, 0.4)) {
      const sd = side(m.d);
      for (let i = 0; i < n; i++) lathe(s, along(add(m.p, sd, (i - (n - 1) / 2) * pitch), m.d), [[r + 0.002, -0.01], [r + 0.004, -0.008], [r + 0.004, 0.008], [r + 0.002, 0.01]], 8);
    }
    return;
  }
  const clamp = c.pen('metal#8d9094');
  hangers(c, d, path, 2.2, n > 1 ? w + r + 0.05 : 0, n > 1 ? -r - 0.02 : r, (q, dir) => {
    const s = side(dir);
    if (n > 1) bar(clamp, add(add(q, s, -w - r - 0.08), UP, -r - 0.02), add(add(q, s, w + r + 0.08), UP, -r - 0.02), 0.04, 0.03, { bevel: 0.002 });
    else lathe(clamp, along(q, dir), [[r, -0.016], [r + 0.006, -0.015], [r + 0.006, 0.015], [r, 0.016]], seg);
  });
}

function valve(c: ArchCtx, p: Pen, m: { p: V3; d: V3 }, r: number): void {
  const f = along(m.p, m.d);
  const s = side(m.d);
  // body, bonnet, stem, wheel
  lathe(p, f, [[r, -r * 2.2], [r * 1.7, -r * 2], [r * 1.7, -r * 1.7], [r * 1.25, -r * 1.5], [r * 1.5, 0], [r * 1.25, r * 1.5], [r * 1.7, r * 1.7], [r * 1.7, r * 2], [r, r * 2.2]], 18);
  const up: V3 = Math.abs(m.d[1]) > 0.7 ? s : UP;
  const g = along(add(m.p, up, r * 0.9), up);
  lathe(p, g, [[r * 1.1, 0], [r * 0.9, r * 1.1], [r * 1.15, r * 1.15], [r * 1.15, r * 1.45], [r * 0.45, r * 1.6], [r * 0.4, r * 2.3], [0, r * 2.35]], 14);
  rod(c.pen('chrome'), at(g, 0, 0, r * 2.2), at(g, 0, 0, r * 3.4), r * 0.16, 8);
  const wheel = c.pen('paint#b3261e');
  const R = Math.max(0.055, r * 1.5), z = r * 3.2;
  const ring: V3[] = [];
  for (let i = 0; i < 20; i++) ring.push(at(g, R * Math.cos((i / 20) * Math.PI * 2), R * Math.sin((i / 20) * Math.PI * 2), z));
  sweep(wheel, ring, g.w, profile(circle(0, 0, R * 0.09, 8).reverse(), { closed: true, smooth: 60, bevel: 0 }), { closed: true, smooth: true });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    rod(wheel, at(g, 0, 0, z - R * 0.05), at(g, R * Math.cos(a), R * Math.sin(a), z), R * 0.06, 6);
  }
  lathe(wheel, moved(g, 0, 0, z - R * 0.14), [[R * 0.2, 0], [R * 0.2, R * 0.24], [0, R * 0.26]], 10);
}

// ───────────────────────────── cable trays ─────────────────────────────

function tray(c: ArchCtx, d: Def<'run'>, path: V3[]): void {
  const [w, h] = d.size ?? [0.3, 0.06];
  const p = c.pen(d.mat ?? 'steel');
  const rail = profile([[0.006, 0], [0.006, h], [-0.006, h], [-0.006, 0]], { closed: true, bevel: 0.001 });
  for (const s of [-1, 1]) {
    const q = bend(parallel(path, (s * w) / 2), 0.3, 4).map((e) => e.p);
    sweep(p, q, UP, rail, { caps: true });
  }
  for (const m of marks(path, 0.28, 0.14)) {
    const s = side(m.d);
    bar(p, add(m.p, s, -w / 2), add(m.p, s, w / 2), 0.028, 0.012, { bevel: 0.001 });
  }
  const cols = d.cables ?? ['#1d1f22', '#1d1f22', '#2f5d9e', '#1d1f22', '#7b8086'];
  const rnd = random(`tray${c.n}`);
  let x = -w / 2 + 0.02;
  // dressed looms: cables lie parallel, two layers here and there
  let i = 0;
  while (x < w / 2 - 0.02) {
    const r = 0.007 + rnd() * 0.009;
    if (x + 2 * r > w / 2 - 0.01) break;
    const pen = c.pen(`rubber#${cols[i % cols.length].replace('#', '')}` as ArchMat);
    const q = parallel(path, x + r).map((e) => add(e, UP, r + 0.007));
    tube(pen, q, r, { n: 6, bend: 0.3, steps: 4 });
    if (rnd() < 0.4) tube(pen, q.map((e) => add(e, UP, r * 1.7)), r * 0.9, { n: 6, bend: 0.3, steps: 4 });
    x += 2 * r + 0.003 + (rnd() < 0.2 ? 0.02 : 0);
    i++;
  }
  const tie = c.pen('plastic#4a4d4e'); // pale ones read as a broken line from below
  for (const m of marks(path, 0.9, 0.5)) bar(tie, add(add(m.p, side(m.d), -w / 2 + 0.02), UP, 0.034), add(add(m.p, side(m.d), w / 2 - 0.02), UP, 0.034), 0.006, 0.003, { bevel: 0 });
  hangers(c, d, path, 1.8, w / 2 + 0.03, -0.03, (q, dir) => {
    const s = side(dir);
    bar(c.pen('metal#8d9094'), add(add(q, s, -w / 2 - 0.05), UP, -0.024), add(add(q, s, w / 2 + 0.05), UP, -0.024), 0.04, 0.03, { bevel: 0.002 });
  });
}

// ───────────────────────────── festoon ─────────────────────────────

function festoon(c: ArchCtx, d: Def<'run'>, path: V3[]): void {
  const cable = c.pen(d.mat ?? 'rubber#1c1b1a');
  const cap = c.pen('rubber#191817');
  const g = d.glow ?? {};
  const color = g.color ?? '#ffc784';
  const gap = d.bulbs ?? 0.5;
  const glass = c.glow(g, 7, '#ffc27a');
  for (let i = 0; i + 1 < path.length; i++) {
    const A = path[i], B = path[i + 1];
    const L = len(sub(B, A));
    const sag = d.sag ?? L * 0.07;
    const P = (t: number): V3 => add(mix3(A, B, t), UP, -4 * sag * t * (1 - t));
    const m = Math.max(4, Math.ceil(L / SEG));
    const pts: V3[] = [];
    for (let k = 0; k <= m; k++) pts.push(P(k / m));
    tube(cable, pts, 0.0045, { n: 5, bend: 0.0001 });
    const n = Math.max(1, Math.floor(L / gap));
    for (let k = 0; k < n; k++) {
      const p = P((k + 0.5) / n);
      const f = along(p, [0, -1, 0]);
      lathe(cap, f, [[0.014, 0.036], [0.012, -0.008], [0, -0.012]], 6, { bevel: 0 });
      lathe(glass, moved(f, 0, 0, 0.036), [[0.012, 0], [0.022, 0.02], [0.031, 0.046], [0.024, 0.072], [0, 0.085]], 8, { smooth: 70, bevel: 0 });
      c.emit(at(f, 0, 0, 0.13), [0.02, 0, 0], [0, 0, 0.02].map((v) => -v) as V3, (g.flux ?? 1.6) * 0.5, color);
      c.emit(at(f, 0, 0, 0.128), [0.02, 0, 0], [0, 0, 0.02], (g.flux ?? 1.6) * 0.5, color);
    }
    for (const e of [A, B]) ball(c.pen('metal'), along(e, UP), 0.014, 8);
  }
}
