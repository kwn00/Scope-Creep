/** Ceiling pieces. Local z of a ceiling face points DOWN: "drop" and "depth" are distances below the ceiling. */
import type { Vec2 } from '../../types';
import { ArchCtx, matOf, type Def } from './ctx';
import {
  arc, area, at, bar, circle, flat, frame, moved, NX, NY, NZ, parseMat, plate, profile, PX, PY, random, rect, rod, SEG, slab, sweep, tube, type Fr, type Pen, type Profile, type V2, type V3, lathe,
} from './mesh';
import type { Face, R4 } from './surface';
import { stick } from './walls';

const k3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Frame of a ceiling whose y axis runs along `along`. */
function lengthwise(F: Face, along: 'x' | 'z'): { f: Fr; across: Vec2; run: Vec2; swap: boolean } {
  const [x0, z0, x1, z1] = F.all;
  if (along === 'z') return { f: F.f, across: [x0, x1], run: [z0, z1], swap: false };
  return { f: { o: F.f.o, u: F.f.v, v: F.f.u, w: F.f.w, flip: !F.f.flip }, across: [z0, z1], run: [x0, x1], swap: true };
}
const claimCeiling = (c: ArchCtx, F: Face, r: R4 = F.all): void => void c.claims.ceilings.push(c.aabb(F, r, 0.7, 0.05));

/** Free stretches of a lane below the ceiling (or a glass roof). */
function lanes(F: Face, swap: boolean, a: number, b: number, depth: number, gap = 0.04): Vec2[] {
  const reg = F.region({ depth, glass: true, margin: (h) => (h.kind === 'light' ? gap : 0) });
  return swap ? reg.row(a, b) : reg.column(a, b);
}

// ───────────────────────────── coffers ─────────────────────────────

/** Sweep an outline around a closed contour of the face (counter-clockwise), x pointing into the opening. */
function rim(p: Pen, f: Fr, contour: V2[], prof: Profile, round: boolean): void {
  const cw = (area(contour) > 0) !== f.flip ? contour.slice().reverse() : contour;
  sweep(p, cw.map((q) => at(f, q[0], q[1], 0)), f.w, prof, { closed: true, smooth: round });
}

export function coffers(c: ArchCtx, d: Def<'coffers'>): void {
  const F = c.face(d.box, 'ceiling');
  const f = F.f;
  const [x0, y0, x1, y1] = F.all;
  const [nx, ny] = d.grid;
  const rib = d.rib ?? 0.3, D = Math.min(d.depth ?? 0.28, 0.6);
  const W = (x1 - x0 - rib) / nx, H = (y1 - y0 - rib) / ny;
  const shape = d.shape ?? 'rect';
  const body = c.pen(d.mat), mat = parseMat(d.mat);
  const field = matOf(d.field ?? 'smoothCeiling');
  const cove = d.glow && (d.glow.type ?? 'cove') === 'cove';
  const L = cove ? 0.1 : 0;
  const steps = d.steps ?? 1;
  const reg = F.region({ depth: D });
  const solid = reg.rects();
  const flatPlane = shape === 'rect';
  if (flatPlane) for (const r of solid) c.patch(F, r, { ...mat, turn: mat.finish ? mat.turn : 90 }, D);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = x0 + rib + i * W, b = y0 + rib + j * H;
    const w = W - rib, h = H - rib;
    let r: R4 = [a, b, a + w, b + h];
    const cx = a + w / 2, cy = b + h / 2;
    let hole = rect(...r);
    if (shape !== 'rect') {
      const R = Math.min(w, h) / 2;
      const n = shape === 'round' ? Math.max(24, Math.min(72, Math.round(R * 34))) : 8;
      hole = circle(cx, cy, shape === 'round' ? R : R / Math.cos(Math.PI / 8), n, shape === 'round' ? 0 : Math.PI / 8);
      r = [cx - R - L - 0.02, cy - R - L - 0.02, cx + R + L + 0.02, cy + R + L + 0.02];
      // this cell of the dropped plane, with its hole
      const cell: R4 = [i === 0 ? x0 : a - rib / 2, j === 0 ? y0 : b - rib / 2, i === nx - 1 ? x1 : a + w + rib / 2, j === ny - 1 ? y1 : b + h + rib / 2];
      // a collar first: points right at the edge sit under the trim, and their shadow must not spread over the plane
      const far = Math.min(0.1, rib * 0.4) / R;
      const collar = hole.map((q): V2 => [cx + (q[0] - cx) * (1 + far), cy + (q[1] - cy) * (1 + far)]);
      flat(body, f, collar, [hole], D);
      spread(body, f, collar, [cx, cy], cell, D);
    }
    c.patch(F, L || shape !== 'rect' ? [r[0] - (shape === 'rect' ? L : 0), r[1] - (shape === 'rect' ? L : 0), r[2] + (shape === 'rect' ? L : 0), r[3] + (shape === 'rect' ? L : 0)] : r, field, 0);
    const round = shape === 'round';
    const s = steps > 1 ? Math.min(0.09, Math.min(w, h) * 0.06) : 0;
    const pts: V2[] = [];
    // from the ceiling down; x into the opening
    const zTop = cove ? D - 0.035 : D;
    for (let q = steps - 1; q >= 0; q--) {
      const xx = -L + s * q;
      const za = q === steps - 1 ? 0 : (zTop * (steps - 1 - q)) / steps * 0.8;
      const zb = q === 0 ? zTop : (zTop * (steps - q)) / steps * 0.8;
      pts.push([xx, za], [xx, zb]);
    }
    if (cove) pts.push([-0.0, zTop], [0, D]);
    rim(body, f, hole, profile(pts, { bevel: 0.003 }), round);
    if (d.bead) rim(c.pen(d.bead), f, hole, profile([[0.012, D - 0.02], [0.012, D + 0.006], [-0.03, D + 0.006], [-0.03, D]], { bevel: 0.002 }), round);
    if (d.glow) {
      const g = d.glow;
      const color = g.color ?? '#ffdfb4';
      const per = hole.reduce((q, p0, m) => { const p1 = hole[(m + 1) % hole.length]; return q + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); }, 0);
      if (cove) {
        rim(c.glow(g, 6), f, hole, profile([[-0.04, zTop - 0.008], [-0.052, zTop - 0.008]], { bevel: 0 }), round);
        ledger(c, f, hole, -0.045, zTop - 0.012, true, (g.flux ?? 4.5) * per, color);
      } else {
        rim(c.glow(g, 7), f, hole, profile([[-0.012, D + 0.003], [-0.052, D + 0.003]], { bevel: 0 }), round);
        ledger(c, f, hole, -0.032, D + 0.007, false, (g.flux ?? 5) * per, color);
      }
    }
  }
  fascia(c, F, body, D);
  claimCeiling(c, F);
  if (D > 0.6) c.warn('coffers deeper than 0.6 m');
}

/**
 * Plane between a ring around `mid` and a rectangle, in rings that turn from one shape into the other: its light is stored
 * per vertex, and one polygon with long thin triangles would show every one of them.
 */
function spread(p: Pen, f: Fr, ring: V2[], mid: V2, r: R4, z: number): void {
  const inner: V2[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.3));
    for (let k = 0; k < n; k++) inner.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const outer = inner.map((q): V2 => {
    const dx = q[0] - mid[0], dy = q[1] - mid[1];
    const k = Math.min(dx > 1e-9 ? (r[2] - mid[0]) / dx : dx < -1e-9 ? (r[0] - mid[0]) / dx : Infinity, dy > 1e-9 ? (r[3] - mid[1]) / dy : dy < -1e-9 ? (r[1] - mid[1]) / dy : Infinity);
    return [mid[0] + dx * k, mid[1] + dy * k];
  });
  for (const c of rect(...r)) {
    let best = 0;
    outer.forEach((q, i) => { if (Math.hypot(q[0] - c[0], q[1] - c[1]) < Math.hypot(outer[best][0] - c[0], outer[best][1] - c[1])) best = i; });
    outer[best] = [c[0], c[1]];
  }
  const far = Math.max(...inner.map((q, i) => Math.hypot(outer[i][0] - q[0], outer[i][1] - q[1])));
  const m = Math.max(1, Math.min(9, Math.ceil(far / 0.32)));
  const rows = Array.from({ length: m + 1 }, (_, k) => inner.map((q, i) => {
    const x = q[0] + ((outer[i][0] - q[0]) * k) / m, y = q[1] + ((outer[i][1] - q[1]) * k) / m;
    return p.put(f, x, y, z, 0, 0, 1, x, y);
  }));
  for (let k = 0; k < m; k++) for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    p.quad(rows[k][i], rows[k + 1][i], rows[k + 1][j], rows[k][j]);
  }
}

/** Boards where a dropped ceiling ends in the open instead of at a wall. */
function fascia(c: ArchCtx, F: Face, p: Pen, depth: number): void {
  const [x0, y0, x1, y1] = F.all;
  const t = 0.02;
  const walled = (x: number, y: number): boolean => {
    const q = at(F.f, x, y, depth * 0.6);
    return !!c.a.solidAt(q[0], q[1], q[2], (s) => s.visible);
  };
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  if (!walled(x0 - 0.04, my)) slab(p, F.f, x0, x0 + t, y0, y1, 0, depth, { hide: NZ, grain: 1 });
  if (!walled(x1 + 0.04, my)) slab(p, F.f, x1 - t, x1, y0, y1, 0, depth, { hide: NZ, grain: 1 });
  if (!walled(mx, y0 - 0.04)) slab(p, F.f, x0, x1, y0, y0 + t, 0, depth, { hide: NZ, grain: 0 });
  if (!walled(mx, y1 + 0.04)) slab(p, F.f, x0, x1, y1 - t, y1, 0, depth, { hide: NZ, grain: 0 });
}

/** Emitters along a closed contour, `out` metres inside (negative: outside) of it. Up = towards the ceiling. */
function ledger(c: ArchCtx, f: Fr, contour: V2[], out: number, z: number, up: boolean, flux: number, color: string): void {
  const s = area(contour) > 0 ? 1 : -1;
  const n = contour.length;
  // merge the many sides of a circle into about 16 emitters
  const skip = Math.max(1, Math.floor(n / 16));
  const parts: Array<{ m: V2; t: V2; l: number }> = [];
  for (let i = 0; i < n; i += skip) {
    const a = contour[i], b = contour[Math.min(i + skip, n) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-4) continue;
    const t: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const inn: V2 = [-t[1] * s, t[0] * s];
    const cut = Math.max(1, Math.round(l / 1.6));
    for (let k = 0; k < cut; k++) {
      const q = (k + 0.5) / cut;
      parts.push({ m: [a[0] + (b[0] - a[0]) * q + inn[0] * out, a[1] + (b[1] - a[1]) * q + inn[1] * out], t, l: l / cut });
    }
  }
  const total = parts.reduce((q, p) => q + p.l, 0);
  for (const p of parts) {
    const A = plus(k3(f.u, p.t[0] * p.l * 0.49), k3(f.v, p.t[1] * p.l * 0.49));
    const B = plus(k3(f.u, -p.t[1] * 0.012), k3(f.v, p.t[0] * 0.012));
    // u × v = w (down) in a right-handed face
    const down = !f.flip;
    if (up === down) c.emit(at(f, p.m[0], p.m[1], z), B, A, (flux * p.l) / total, color);
    else c.emit(at(f, p.m[0], p.m[1], z), A, B, (flux * p.l) / total, color);
  }
}

// ───────────────────────────── rafts ─────────────────────────────

export function rafts(c: ArchCtx, d: Def<'rafts'>): void {
  const F = c.face(d.box, 'ceiling');
  const f = F.f;
  const drop = d.drop ?? 0.32, t = d.thick ?? 0.05;
  const p = c.pen(d.mat), e = c.pen(d.edge ?? d.mat), wire = c.pen('chrome');
  for (const [x, z, w, h] of d.rafts) {
    const o = d.round ? circle(x, z, w / 2, Math.max(28, Math.round(w * 22))) : rect(x - w / 2, z - h / 2, x + w / 2, z + h / 2);
    const inner = d.round ? circle(x, z, w / 2 - 0.02, o.length) : rect(x - w / 2 + 0.02, z - h / 2 + 0.02, x + w / 2 - 0.02, z + h / 2 - 0.02);
    // field a touch behind a slim frame
    flat(p, f, inner, [], drop - 0.004);
    plate(e, f, o, [inner], drop - t, drop, { bevel: 0.003, back: false, round: d.round });
    flat(p, f, o, [], drop - t, true);
    const hx = d.round ? w * 0.32 : w / 2 - 0.18, hz = d.round ? w * 0.32 : h / 2 - 0.18;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(wire, at(f, x + sx * hx, z + sz * hz, 0), at(f, x + sx * hx, z + sz * hz, drop - t), 0.002, 4);
    if (d.glow) {
      const g = d.glow;
      ledger(c, f, d.round ? circle(x, z, w / 2 - 0.1, 24) : rect(x - w / 2 + 0.1, z - h / 2 + 0.1, x + w / 2 - 0.1, z + h / 2 - 0.1), 0, drop - t - 0.012, true, (g.flux ?? 4.5) * (d.round ? Math.PI * w : 2 * (w + h)), g.color ?? '#ffdfb4');
    }
    c.claims.ceilings.push(c.aabb(F, [x - w / 2, z - (d.round ? w : h) / 2, x + w / 2, z + (d.round ? w : h) / 2], drop + 0.02, 0.05));
  }
}

// ───────────────────────────── slats ─────────────────────────────

export function ceilingSlats(c: ArchCtx, d: Def<'ceilingSlats'>): void {
  const F = c.face(d.box, 'ceiling');
  const { f, across, run, swap } = lengthwise(F, d.along);
  const pitch0 = d.pitch ?? 0.12, w = d.width ?? 0.045, h = d.depth ?? 0.09, drop = d.drop ?? 0.06;
  const vault = d.vault ?? 0;
  if (d.back !== false) {
    const b = parseMat(d.back ?? 'paint#201f1f');
    for (const r of F.region().rects()) c.patch(F, r, b);
  }
  const n = Math.max(2, Math.round((across[1] - across[0]) / pitch0));
  const pitch = (across[1] - across[0]) / n;
  const pen = c.pen(d.mat);
  // nobody comes close enough to see a chamfer up there
  const prof = profile([[w / 2, 0], [w / 2, h], [-w / 2, h], [-w / 2, 0]], { bevel: 0 });
  const rnd = random(`cs${c.n}`);
  const mid = (across[0] + across[1]) / 2, hw = (across[1] - across[0]) / 2;
  // barrel: a circular arc through both springings
  const R = vault > 0 ? (hw * hw + vault * vault) / (2 * vault) : 0;
  for (let i = 0; i < n; i++) {
    const m = across[0] + (i + 0.5) * pitch;
    const t = m - mid;
    const z = drop + (vault > 0 ? R - Math.sqrt(Math.max(0, R * R - t * t)) : 0);
    const a = vault > 0 ? Math.asin(Math.max(-1, Math.min(1, t / R))) : 0;
    const cs = Math.cos(a), sn = Math.sin(a);
    // the slat stands square on the arc
    const g: Fr = { o: at(f, m, 0, z), u: plus(k3(f.u, cs), k3(f.w, sn)), v: f.v, w: plus(k3(f.u, -sn), k3(f.w, cs)), flip: f.flip };
    const lamp = d.glow && i % d.glow.every === Math.floor(d.glow.every / 2);
    for (const [s0, s1] of lanes(F, swap, m - w / 2, m + w / 2, z + h)) {
      if (s1 - s0 < 0.05) continue;
      if (lamp) {
        const G = d.glow!;
        slab(c.pen('paint#202020'), g, -w / 2, w / 2, s0, s1, 0, h * 0.6, { grain: 1 });
        slab(c.glow(G, 6, '#ffe6c4'), g, -w * 0.38, w * 0.38, s0 + 0.01, s1 - 0.01, h * 0.6, h * 0.6 + 0.006, { bevel: 0, hide: NZ, whole: true });
        const pieces = Math.max(1, Math.round((s1 - s0) / 1.8));
        for (let q = 0; q < pieces; q++) {
          const y = s0 + ((q + 0.5) * (s1 - s0)) / pieces, hl = ((s1 - s0) / pieces) * 0.49;
          const A = k3(g.u, w * 0.38), B = k3(g.v, hl);
          const o = at(g, 0, y, h * 0.6 + 0.01);
          if (f.flip) c.emit(o, B, A, (G.flux ?? 6) * hl * 2, G.color ?? '#ffe6c4');
          else c.emit(o, A, B, (G.flux ?? 6) * hl * 2, G.color ?? '#ffe6c4');
        }
      } else stick(pen.tone(0.9 + rnd() * 0.2, rnd() * 6, rnd() * 3), g, prof, 0, s0, s1, false, 0, true);
    }
  }
  // carriers across, every 1.2 m
  const carrier = c.pen('paint#262626');
  const nc = Math.max(1, Math.round((run[1] - run[0]) / 1.4));
  for (let k = 0; k <= nc; k++) {
    const y = run[0] + 0.08 + ((run[1] - run[0] - 0.16) * k) / nc;
    if (vault > 0) {
      const pts: V3[] = [];
      for (let q = 0; q <= 14; q++) {
        const t = -hw + (2 * hw * q) / 14;
        pts.push(at(f, mid + t, y, Math.max(0.004, drop - 0.022 + R - Math.sqrt(Math.max(0, R * R - t * t)))));
      }
      for (let q = 0; q < 14; q++) bar(carrier, pts[q], pts[q + 1], 0.03, 0.03, { bevel: 0 });
    } else slab(carrier, f, across[0], across[1], y - 0.015, y + 0.015, Math.max(0.001, drop - 0.03), drop + 0.002, { bevel: 0 });
  }
  claimCeiling(c, F);
}

// ───────────────────────────── baffles ─────────────────────────────

export function baffles(c: ArchCtx, d: Def<'baffles'>): void {
  const F = c.face(d.box, 'ceiling');
  const { f, across, run, swap } = lengthwise(F, d.along);
  const pitch = d.pitch ?? 0.6, h = d.h ?? 0.32, t = d.thick ?? 0.04, drop = d.drop ?? 0.14;
  const n = Math.max(1, Math.floor((across[1] - across[0]) / pitch));
  const off = (across[1] - across[0] - (n - 1) * pitch) / 2 + across[0];
  const L = d.len ?? run[1] - run[0] - 0.4, G = d.gapLen ?? 0.3;
  const m = Math.max(1, Math.floor((run[1] - run[0] - 0.1 + G) / (L + G)));
  const start = (run[0] + run[1]) / 2 - (m * L + (m - 1) * G) / 2;
  const mat = d.mat ?? 'felt';
  const wire = c.pen('chrome');
  const rnd = random(`baf${c.n}`);
  const pens = d.colors.map((q) => c.pen(`${mat}#${q.replace('#', '')}` as `felt#${string}`));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const x = off + i * pitch, a = start + j * (L + G);
    if (!lanes(F, swap, x - t / 2 - 0.05, x + t / 2 + 0.05, drop + h, 0.05).some((s) => s[0] <= a && s[1] >= a + L)) continue;
    // drawn upright: u along, v up, w across
    const g: Fr = frame(at(f, x, a, drop + h), f.v, k3(f.w, -1), f.u);
    let o: V2[];
    const q = Math.max(4, Math.round(L / 0.24));
    switch (d.shape) {
      case 'wave': {
        o = [[L, h], [0, h]];
        for (let k = 0; k <= q; k++) { const u = k / q; o.push([L * u, h * 0.32 * (0.5 - 0.5 * Math.cos(u * Math.PI * 4 + i * 0.7))]); }
        break;
      }
      case 'peak':
        o = [[0, h], [0, h * 0.45], [L / 2, 0], [L, h * 0.45], [L, h]];
        break;
      case 'round': {
        const r = Math.min(h / 2, L / 2);
        o = [...arc(L - r, r, r, -90, 90, 8), ...arc(r, r, r, 90, 270, 8)];
        break;
      }
      default:
        o = rect(0, 0, L, h);
    }
    const p = pens[(i + (i >> 1) + 2 * j) % pens.length].tone(0.95 + rnd() * 0.1, rnd() * 4, rnd() * 4);
    const cc = area(o) < 0 ? o.slice().reverse() : o;
    // two halves meet in the middle plane: both faces bevelled
    plate(p, g, cc, [], 0, t / 2, { bevel: 0.004 });
    plate(p, g, cc, [], 0, -t / 2, { bevel: 0.004 });
    for (const s of [0.14, 0.86]) rod(wire, at(f, x, a + L * s, 0), at(f, x, a + L * s, drop + 0.004), 0.0016, 4);
  }
  claimCeiling(c, F);
}

// ───────────────────────────── open cell grid ─────────────────────────────

export function cells(c: ArchCtx, d: Def<'cells'>): void {
  const F = c.face(d.box, 'ceiling');
  const f = F.f;
  const cell = d.cell ?? 0.3, h = d.depth ?? 0.08, drop = d.drop ?? 0.18, b = d.blade ?? 0.014;
  const p = c.pen(d.mat);
  const [x0, y0, x1, y1] = F.all;
  if (d.back !== false) for (const r of F.region().rects()) c.patch(F, r, parseMat(d.back ?? 'paint#1c1d1f'));
  const nx = Math.round((x1 - x0) / cell), ny = Math.round((y1 - y0) / cell);
  for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx;
    const a = Math.max(x0, x - b / 2), e = Math.min(x1, x + b / 2);
    for (const [s0, s1] of lanes(F, false, a, e, drop + h, 0)) slab(p, f, a, e, s0, s1, drop, drop + h, { hide: NZ | PY | NY, grain: 1, bevel: 0 });
  }
  for (let j = 0; j <= ny; j++) {
    const y = y0 + ((y1 - y0) * j) / ny;
    const a = Math.max(y0, y - b / 2), e = Math.min(y1, y + b / 2);
    for (const [s0, s1] of lanes(F, true, a, e, drop + h, 0)) slab(p, f, s0, s1, a, e, drop, drop + h - 0.0006, { hide: NZ | PX | NX, grain: 0, bevel: 0 });
  }
  claimCeiling(c, F);
}

// ───────────────────────────── beams ─────────────────────────────

/** Rolled section, lower edge at 0. */
export function steelI(w: number, h: number, t = 0.012): Profile {
  const a = w / 2, s = t * 0.35;
  return profile([[a, 0], [a, t], [s + 0.006, t + 0.004], [s, t + 0.012], [s, h - t - 0.012], [s + 0.006, h - t - 0.004], [a, h - t], [a, h], [-a, h], [-a, h - t], [-s - 0.006, h - t - 0.004], [-s, h - t - 0.012], [-s, t + 0.012], [-s - 0.006, t + 0.004], [-a, t], [-a, 0]], { bevel: 0.0015, closed: true });
}
export function steelC(w: number, h: number, t = 0.01): Profile {
  return profile([[w / 2, 0], [w / 2, t], [-w / 2 + t, t], [-w / 2 + t, h - t], [w / 2, h - t], [w / 2, h], [-w / 2, h], [-w / 2, 0]], { bevel: 0.0015, closed: true });
}

function spots(across: Vec2, at0: number[] | undefined, every: number): number[] {
  if (at0) return at0;
  const n = Math.max(1, Math.round((across[1] - across[0]) / every));
  return Array.from({ length: n }, (_, i) => across[0] + ((i + 0.5) * (across[1] - across[0])) / n);
}

export function beams(c: ArchCtx, d: Def<'beams'>): void {
  const F = c.face(d.box, 'ceiling');
  const { f, across, swap } = lengthwise(F, d.along);
  const type = d.type ?? 'timber';
  const w = d.w ?? 0.16, h = d.h ?? 0.24, drop = d.drop ?? 0;
  const p = c.pen(d.mat);
  const rnd = random(`beam${c.n}`);
  // section: x across, y up from the lower edge
  const sec = type === 'steelI' ? steelI(w, h) : type === 'steelC' ? steelC(w, h) : null;
  for (const m of spots(across, d.at, d.every ?? 1.2)) {
    for (const [s0, s1] of lanes(F, swap, m - w / 2, m + w / 2, drop + h)) {
      if (s1 - s0 < 0.3) continue;
      const q = p.tone(0.92 + rnd() * 0.16, rnd() * 9, rnd() * 4);
      if (sec) {
        const g: Fr = { o: at(f, m, 0, drop + h), u: f.u, v: f.v, w: k3(f.w, -1), flip: !f.flip };
        stick(q, g, sec, 0, s0, s1, false, 0, true);
      } else slab(q, f, m - w / 2, m + w / 2, s0, s1, drop, drop + h, { hide: drop < 0.001 ? NZ : 0, grain: 1, bevel: type === 'concrete' ? 0.02 : 0.007 });
      if (d.brackets) {
        const b = c.pen(d.brackets);
        for (const [e, s] of [[s0, 1], [s1, -1]] as const) {
          slab(b, f, m - w / 2 - 0.008, m + w / 2 + 0.008, e, e + s * 0.18, drop + h, drop + h + 0.008, { grain: 1 });
          for (const k of [-1, 1]) slab(b, f, m + k * (w / 2 + 0.004) - 0.004, m + k * (w / 2 + 0.004) + 0.004, e, e + s * 0.18, drop + h * 0.45, drop + h + 0.008, { grain: 1 });
          for (const k of [-1, 1]) for (const y of [0.05, 0.13]) bolt(b, frame(at(f, m + k * (w / 2 + 0.008), e + s * y, drop + h * 0.72), f.v, k3(f.w, 1), k3(f.u, k)), 0.011);
        }
      }
    }
  }
  if (type === 'concrete' || (d.every ?? 9) < 0.8) claimCeiling(c, F);
}

/** Hexagon head; w axis points away from the surface. 18 triangles: rooms have hundreds of them. */
export function bolt(p: Pen, f: Fr, r: number): void {
  const n = 6;
  const top = p.put(f, 0, 0, r * 0.9, 0, 0, 1, 0, 0);
  let a0 = 0, b0 = 0, c0 = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
    const a1 = p.put(f, x * r, y * r, 0, x, y, 0, i * r, 0), b1 = p.put(f, x * r, y * r, r * 0.75, x * 0.8, y * 0.8, 0.6, i * r, r), c1 = p.put(f, x * r * 0.8, y * r * 0.8, r * 0.9, x * 0.25, y * 0.25, 0.97, i * r, r);
    if (i) {
      p.quad(a0, a1, b1, b0);
      p.face(c0, c1, top);
    }
    a0 = a1; b0 = b1; c0 = c1;
  }
}

// ───────────────────────────── trusses ─────────────────────────────

export function trusses(c: ArchCtx, d: Def<'trusses'>): void {
  const F = c.face(d.box, 'ceiling');
  // `span`: the direction a truss runs in
  const { f, across, run } = lengthwise(F, d.span);
  const type = d.type ?? 'king';
  const h = d.h ?? 0.9, drop = d.drop ?? 0;
  const L = run[1] - run[0];
  const p = c.pen(d.mat), s = c.pen(d.steel ?? 'paint#1e1f21');
  const at0 = spots(across, d.at, d.every ?? 3);
  const rnd = random(`truss${c.n}`);
  for (const m of at0) {
    // drawing plane: a along the truss, b up from the lower chord
    const P = (a: number, b: number, off = 0): V3 => at(f, m + off, run[0] + a, drop + h - b);
    const up = k3(f.w, -1);
    const q = (): Pen => p.tone(0.92 + rnd() * 0.16, rnd() * 9, rnd() * 4);
    if (type === 'king' || type === 'queen') {
      const t = d.size ?? 0.16;
      const T = t * 1.25;
      const lo = T / 2, hi = h - T / 2;
      bar(q(), P(0, lo), P(L, lo), t, T, { bevel: 0.007, up });
      const plateAt = (a: number, b: number, ang: number, w: number, hh: number): void => {
        for (const k of [-1, 1]) {
          const g = frame(P(a, b, k * (t / 2 + 0.003)), plus(k3(f.v, Math.cos(ang)), k3(f.w, -Math.sin(ang))), plus(k3(f.v, -Math.sin(ang)), k3(f.w, -Math.cos(ang))), k3(f.u, k));
          slab(s, g, -w / 2, w / 2, -hh / 2, hh / 2, -0.003, 0.004, { hide: NZ, bevel: 0.0015 });
          const n = Math.max(1, Math.round(w / 0.13));
          for (let i = 0; i < n; i++) bolt(s, moved(g, -w / 2 + ((i + 0.5) * w) / n, (i % 2 ? 1 : -1) * hh * 0.2, 0.004), 0.012);
        }
      };
      if (type === 'king') {
        const mid = L / 2;
        for (const e of [0, 1]) {
          const a0 = e ? L : 0, sg = e ? -1 : 1;
          bar(q(), P(a0 + sg * 0.12, lo + T * 0.4), P(mid, hi), t, T, { bevel: 0.007, up });
          // struts
          bar(q(), P(mid + -sg * (t * 0.4), lo + T * 0.6), P(a0 + sg * L * 0.27, lo + (hi - lo) * 0.52), t * 0.8, t * 0.8, { bevel: 0.006, up });
          const ang = Math.atan2(hi - lo, mid);
          plateAt(a0 + sg * 0.34, lo + T * 0.45, sg * ang * 0.5, 0.42, 0.14);
        }
        bar(q(), P(mid, lo), P(mid, hi + T * 0.3), t, t * 1.15, { bevel: 0.007, up: f.v });
        plateAt(mid, hi - T * 0.1, 0, 0.4, 0.2);
        plateAt(mid, lo, 0, 0.3, 0.16);
        rod(s, P(mid - L * 0.24, lo + T / 2, 0), P(mid - L * 0.24, lo + (hi - lo) * 0.5, 0), 0.01, 8);
        rod(s, P(mid + L * 0.24, lo + T / 2, 0), P(mid + L * 0.24, lo + (hi - lo) * 0.5, 0), 0.01, 8);
      } else {
        bar(q(), P(0, hi), P(L, hi), t, T, { bevel: 0.007, up });
        const n = Math.max(2, Math.round(L / (h * 1.25)));
        const bay = L / n;
        for (let i = 0; i <= n; i++) {
          const a = Math.min(L - t / 2, Math.max(t / 2, i * bay));
          bar(q(), P(a, lo), P(a, hi), t * 0.82, t * 0.9, { bevel: 0.006, up: f.v });
          plateAt(a, lo, 0, i === 0 || i === n ? 0.16 : 0.34, T * 0.72);
          plateAt(a, hi, 0, i === 0 || i === n ? 0.16 : 0.34, T * 0.72);
          if (i < n) {
            const down = i < n / 2;
            bar(q(), P(i * bay + t * 0.4, down ? hi - T * 0.4 : lo + T * 0.4), P((i + 1) * bay - t * 0.4, down ? lo + T * 0.4 : hi - T * 0.4), t * 0.66, t * 0.8, { bevel: 0.005, up });
          }
        }
      }
    } else {
      // steel lattice: two chords and diagonals; 'tube' is a triangular space truss
      const r = (d.size ?? 0.07) / 2;
      const n = Math.max(2, Math.round(L / (h * 1.5)));
      const bay = L / n;
      if (type === 'warren') {
        const ang = steelI(r * 3.2, r * 2.4, r * 0.34);
        for (const b of [0, h - r * 2.4]) {
          const g: Fr = { o: at(f, m, run[0], drop + h - b), u: f.u, v: f.v, w: up, flip: !f.flip };
          stick(p, g, ang, 0, 0, L, false, 0, true);
        }
        for (let i = 0; i < n; i++) {
          rod(p, P(i * bay, r * 1.2), P((i + 0.5) * bay, h - r * 1.2), r * 0.62, 8);
          rod(p, P((i + 0.5) * bay, h - r * 1.2), P((i + 1) * bay, r * 1.2), r * 0.62, 8);
        }
      } else {
        const wide = h * 0.55;
        rod(p, P(0, r), P(L, r), r, 12);
        for (const k of [-1, 1]) rod(p, P(0, h - r, (k * wide) / 2), P(L, h - r, (k * wide) / 2), r * 0.86, 12);
        for (let i = 0; i <= n; i++) {
          rod(p, P(Math.min(L, i * bay), h - r, -wide / 2), P(Math.min(L, i * bay), h - r, wide / 2), r * 0.5, 8);
          if (i === n) break;
          for (const k of [-1, 1]) {
            rod(p, P(i * bay, h - r, (k * wide) / 2), P((i + 0.5) * bay, r), r * 0.5, 8);
            rod(p, P((i + 0.5) * bay, r), P((i + 1) * bay, h - r, (k * wide) / 2), r * 0.5, 8);
          }
          const node = at(f, m, run[0] + (i + 0.5) * bay, drop + h - r);
          lathe(p, frame(node, f.u, f.w, f.v), [[r, -r * 1.3], [r * 1.35, -r * 1.1], [r * 1.35, r * 1.1], [r, r * 1.3]], 12);
        }
      }
    }
  }
  const np = d.purlins ?? 0;
  for (let i = 0; i < np; i++) {
    const y = run[0] + ((i + 0.5) * L) / np;
    const t = (d.size ?? 0.16) * 0.62;
    const z = type === 'king' ? drop + h - (h * (1 - Math.abs((i + 0.5) / np - 0.5) * 2)) - t * 0.4 : drop;
    slab(p.tone(0.94 + rnd() * 0.12, rnd() * 9), f, across[0], across[1], y - t / 2, y + t / 2, Math.max(0, z), Math.max(0, z) + t * 1.3, { grain: 0, bevel: 0.005 });
  }
  if (drop + h > 0.62 && F.box[4] - F.box[1] < 4) c.warn(`trusses hang ${(drop + h).toFixed(2)} m below a ceiling of ${(F.box[4] - F.box[1]).toFixed(1)} m`);
}

// ───────────────────────────── metal deck ─────────────────────────────

export function deck(c: ArchCtx, d: Def<'deck'>): void {
  const F = c.face(d.box, 'ceiling');
  const { f, across, run, swap } = lengthwise(F, d.along);
  const pitch0 = d.pitch ?? 0.25, h = d.depth ?? 0.05;
  const n = Math.max(1, Math.round((across[1] - across[0]) / pitch0));
  const pitch = (across[1] - across[0]) / n;
  const p = c.pen(d.mat);
  const m = Math.max(1, Math.ceil((run[1] - run[0]) / SEG));
  for (let i = 0; i < n; i++) {
    const a = across[0] + i * pitch;
    if (!lanes(F, swap, a, a + pitch, h).some((s) => s[1] - s[0] > (run[1] - run[0]) * 0.98)) continue;
    const pts: V2[] = [[a, 0.004], [a + pitch * 0.3, 0.004], [a + pitch * 0.42, h], [a + pitch * 0.88, h], [a + pitch, 0.004]];
    const prof = profile(pts.slice().reverse().map(([x, z]): V2 => [x, z]), { bevel: 0.004 });
    let prev: number[] | null = null;
    for (let k = 0; k <= m; k++) {
      const y = run[0] + ((run[1] - run[0]) * k) / m;
      const row = prof.map((q) => p.put(f, q.x, y, q.y, q.nx, 0, q.ny, y, q.v));
      if (prev) for (let j = 0; j + 1 < row.length; j += 2) p.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
      prev = row;
    }
  }
  claimCeiling(c, F);
}

// ───────────────────────────── crane ─────────────────────────────

export function crane(c: ArchCtx, d: Def<'crane'>): void {
  const F = c.face(d.box, 'ceiling');
  const { f, run } = lengthwise(F, d.along);
  const drop = d.drop ?? 0.06;
  const h = 0.24, w = 0.14;
  const p = c.pen(d.mat), dark = c.pen('paint#202225'), chain = c.pen('metal');
  const m = d.at;
  const up = k3(f.w, -1);
  const g: Fr = { o: at(f, m, 0, drop + h), u: f.u, v: f.v, w: up, flip: !f.flip };
  stick(p, g, steelI(w, h, 0.016), 0, run[0], run[1], false, 0, true);
  // brackets to the ceiling, end stops
  const n = Math.max(2, Math.round((run[1] - run[0]) / 1.8));
  for (let i = 0; i < n; i++) {
    const y = run[0] + ((i + 0.5) * (run[1] - run[0])) / n;
    slab(p, f, m - 0.09, m + 0.09, y - 0.05, y + 0.05, 0, 0.012, { hide: NZ });
    slab(p, f, m - 0.006, m + 0.006, y - 0.05, y + 0.05, 0.012, drop + 0.002, {});
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) bolt(dark, { ...moved(f, m + sx * 0.06, y + sy * 0.03, 0.012) }, 0.009);
  }
  for (const y of [run[0] + 0.12, run[1] - 0.12]) slab(dark, f, m - w / 2 - 0.01, m + w / 2 + 0.01, y - 0.03, y + 0.03, drop + h - 0.09, drop + h - 0.002, { bevel: 0.006 });
  const t = d.trolley ?? (run[0] + run[1]) / 2;
  const z = drop + h;
  for (const s of [-1, 1]) {
    slab(dark, f, m + s * (w / 2 + 0.02) - 0.006, m + s * (w / 2 + 0.02) + 0.006, t - 0.16, t + 0.16, z - 0.09, z + 0.12, { bevel: 0.004 });
    for (const y of [-0.1, 0.1]) lathe(chain, frame(at(f, m + s * 0.03, t + y, z - 0.044), f.v, f.w, k3(f.u, s)), [[0.036, 0], [0.036, 0.022], [0.028, 0.03], [0.01, 0.03], [0, 0.034]], 14);
  }
  slab(p, f, m - 0.11, m + 0.11, t - 0.19, t + 0.19, z + 0.03, z + 0.2, { bevel: 0.012 });
  lathe(dark, frame(at(f, m, t + 0.19, z + 0.115), f.u, f.w, f.v), [[0.075, 0], [0.075, 0.1], [0.06, 0.12], [0, 0.122]], 16);
  const hook = d.hook ?? 0.5;
  for (const s of [-1, 1]) rod(chain, at(f, m + s * 0.02, t, z + 0.2), at(f, m + s * 0.02, t, z + 0.2 + hook), 0.004, 6);
  const o = at(f, m, t, z + 0.2 + hook);
  slab(p, moved(f, m, t, z + 0.2 + hook), -0.045, 0.045, -0.03, 0.03, 0, 0.13, { bevel: 0.012 });
  const q: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = ((90 + i * 21) * Math.PI) / 180;
    q.push(plus(o, plus(k3(f.w, 0.215 - Math.sin(a) * 0.052), k3(f.u, Math.cos(a) * 0.05))));
  }
  tube(dark, [plus(o, k3(f.w, 0.13)), ...q], 0.012, { n: 8, bend: 0.001, caps: true });
}

