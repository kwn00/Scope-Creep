/** Wall pieces: cladding, slats, joinery, mouldings, coves, piers, niches, tiles, pegboards. */
import type { ArchDef, OnWall, Vec2, WallSide } from '../../types';
import { ArchCtx, matOf, NEXT, type Def } from './ctx';
import {
  arc, area, circle, flat, lathe, moved, parseMat, Pen, plate, profile, PX, NX, PY, NY, NZ, PZ, random, rect, rgbOf, rod, SEG, slab, triangulate, type Fr, type MatRef, type Profile, type V2, type V3, at,
} from './mesh';
import { moulding, mouldingProfile } from './profiles';
import { clipRect, metricUV } from './skin';
import { Region, type Face, type Hole, type R4 } from './surface';

const SHADOW = parseMat('paint#17181a');

/** Local extent a piece asked for. */
export function extent(F: Face, d: OnWall): { x: Vec2; y: Vec2 } {
  const x: Vec2 = d.s ? F.span(d.s) : [F.all[0], F.all[2]];
  return { x: [Math.max(x[0], F.all[0]), Math.min(x[1], F.all[2])], y: [Math.max(0, d.y?.[0] ?? 0), Math.min(F.all[3], d.y?.[1] ?? Infinity)] };
}

/** Marks a cladding for the automatic detail. */
function claim(c: ArchCtx, F: Face, r: R4, d: number): void {
  c.claims.walls.push(c.aabb(F, r, d + 0.02, 0.01));
  if (r[1] < 0.05) c.claims.skirting.push(c.aabb(F, [r[0], 0, r[2], 0.2], 0.05, 0.005));
}

// ───────────────────────────── cladding fields ─────────────────────────────

/**
 * Texture transform that cuts a panel out of one slab of the finish, so that joints are where the panel ends. Columns
 * and rows take neighbouring slabs: a book-matched finish opens like a book from panel to panel.
 */
function cut(F: Face, m: MatRef, x: number, y: number, w: number, h: number, i: number, j: number, book: boolean): [number, number, number, number] | undefined {
  const world = metricUV(at(F.f, x + w / 2, y + h / 2, 0), F.axis, F.sign);
  if (!m.slab) return undefined;
  const [sw, sh] = m.slab;
  // too big for one slab: take as many whole ones as needed, centred
  const cu = (book ? i : i * 3 + j * 5) * sw + (w > sw ? 0 : sw / 2), cv = (book ? j : j * 3 + i) * sh + (h > sh ? 0 : sh / 2);
  return [1, cu - world[0], 1, cv - world[1]];
}

export function field(c: ArchCtx, d: Def<'field'>): void {
  const F = c.face(d.box, d.wall);
  const { x, y } = extent(F, d);
  const mat = matOf(d.finish);
  const panels = !!d.size && (d.size[0] > 0 || d.size[1] > 0);
  const thick = d.thick ?? (panels ? 0.012 : 0);
  const reg = F.region({ x, y, depth: thick });
  const area = reg.rects();
  if (!area.length) return;
  if (!panels && thick === 0) {
    for (const r of area) c.patch(F, r, mat);
    if (d.edge) trimEdges(c, F, reg, d.edge, 0.004, 0.012);
    return;
  }
  const bev = Math.min(0.0025, thick / 3);
  const gap = d.gap ?? 0.006;
  const metal = d.joint !== undefined;
  const joint = d.joint ? parseMat(d.joint) : SHADOW;
  const floorOfJoint = metal ? thick - 0.0015 : Math.min(0, thick);
  for (const r of area) c.patch(F, r, joint, floorOfJoint);
  // the front faces stop short of openings by the bevel
  const inner = F.region({ x, y, depth: thick, margin: (h) => margin(h) + bev }).rects();
  const W = x[1] - x[0], H = y[1] - y[0];
  const nx = d.size?.[0] ? Math.max(1, Math.round(W / d.size[0])) : 1;
  const ny = d.size?.[1] ? Math.max(1, Math.round(H / d.size[1])) : 1;
  const pw = W / nx, ph = H / ny;
  const rnd = random(`field${c.n}`);
  const side = c.pen(mat);
  for (let j = 0; j < ny; j++) {
    const shift = d.bond === 'running' && j % 2 === 1 ? pw / 2 : 0;
    for (let i = shift ? -1 : 0; i < nx; i++) {
      const px0 = Math.max(x[0], x[0] + i * pw + shift), px1 = Math.min(x[1], x[0] + (i + 1) * pw + shift);
      if (px1 - px0 < 0.02) continue;
      const g = gap / 2;
      const cell: R4 = [px0 + (px0 > x[0] + 1e-3 ? g : 0), y[0] + j * ph + (j > 0 ? g : 0), px1 - (px1 < x[1] - 1e-3 ? g : 0), y[0] + (j + 1) * ph - (j < ny - 1 ? g : 0)];
      const part = new Region(cell, area, []);
      if (part.empty) continue;
      const rgb = d.tints?.length ? rgbOf(d.tints[Math.floor(rnd() * d.tints.length)]) : mat.rgb;
      const k = 1 + (rnd() - 0.5) * 0.05;
      const m = { ...mat, rgb: [rgb[0] * k, rgb[1] * k, rgb[2] * k] as V3 };
      const uv = cut(F, mat, px0, y[0] + j * ph, px1 - px0, ph, i, j, d.book === true);
      const front = new Region([cell[0] + bev, cell[1] + bev, cell[2] - bev, cell[3] - bev], inner, []);
      for (const r of front.rects()) c.patch(F, r, m, thick, uv);
      const pen = new Pen(side.b, m.rgb, true, uv ? uv[1] : 0, uv ? uv[3] : 0);
      lips(pen, F, part, thick, bev, metal ? thick - 0.0015 : 0);
    }
  }
  for (const r of area) claim(c, F, r, thick);
  if (d.edge) trimEdges(c, F, reg, d.edge, thick + 0.003, 0.012);
}

/** Bevel and side of a panel along the border of a region. */
function lips(p: Pen, F: Face, reg: Region, z: number, bev: number, back: number): void {
  for (const e of reg.edges()) {
    // borders that lie on a neighbouring wall, the floor or the ceiling are not seen
    const hor = e.n[0] === 0;
    const pos = hor ? e.a[1] : e.a[0];
    if (hor ? pos <= F.all[1] + 1e-3 || pos >= F.all[3] - 1e-3 : pos <= F.all[0] + 1e-3 || pos >= F.all[2] - 1e-3) continue;
    const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    const n = Math.max(1, Math.ceil(L / SEG));
    const dir: V2 = [(e.b[0] - e.a[0]) / L, (e.b[1] - e.a[1]) / L];
    const s = Math.SQRT1_2;
    let prev: number[] | null = null;
    for (let k = 0; k <= n; k++) {
      const t = (L * k) / n;
      const ix = k === 0 ? e.ca * bev : k === n ? -e.cb * bev : 0;
      const o: V2 = [e.a[0] + dir[0] * t, e.a[1] + dir[1] * t];
      const q: V2 = [o[0] + dir[0] * ix - e.n[0] * bev, o[1] + dir[1] * ix - e.n[1] * bev];
      const row = [
        p.put(F.f, q[0], q[1], z, e.n[0] * s * 0.4, e.n[1] * s * 0.4, 0.95, 0, 0),
        p.put(F.f, o[0], o[1], z - bev, e.n[0] * s, e.n[1] * s, s, 0, 0),
        p.put(F.f, o[0], o[1], z - bev, e.n[0], e.n[1], 0, 0, 0),
        p.put(F.f, o[0], o[1], Math.min(back, z - bev - 1e-4), e.n[0], e.n[1], 0, 0, 0),
      ];
      if (prev) for (const j of [0, 2]) p.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
      prev = row;
    }
  }
}

/** Slim strip around the outside of a region (not along floor, ceiling and room corners). */
export function trimEdges(c: ArchCtx, F: Face, reg: Region, mat: string, out: number, w: number): void {
  const p = c.sink.pen(mat);
  for (const e of reg.edges()) {
    const hor = e.n[0] === 0;
    const pos = hor ? e.a[1] : e.a[0];
    if (hor ? pos <= F.all[1] + 1e-3 || pos >= F.all[3] - 1e-3 : pos <= F.all[0] + 1e-3 || pos >= F.all[2] - 1e-3) continue;
    if (hor) slab(p, F.f, e.a[0] - (e.ca > 0 ? 0 : w), e.b[0] + (e.cb > 0 ? 0 : w), pos - (e.n[1] > 0 ? w : 0), pos + (e.n[1] > 0 ? 0 : w), 0, out, { hide: NZ, bevel: 0.0015 });
    else slab(p, F.f, pos - (e.n[0] > 0 ? w : 0), pos + (e.n[0] > 0 ? 0 : w), e.a[1], e.b[1], 0, out, { hide: NZ, bevel: 0.0015 });
  }
}

export const margin = (h: Hole): number => ({ door: 0.08, doorway: 0.07, window: 0.075, gap: 0, front: 0, lamp: 0, sign: 0.03, hung: 0.02, light: 0, beam: 0, pier: 0 })[h.kind];

// ───────────────────────────── slats ─────────────────────────────

/** Cross-section of a slat: x across, y out of the wall; surface to the right of the direction of travel. */
export function slatProfile(shape: 'square' | 'round' | 'vee' | 'flute', w: number, h: number): Profile {
  const a = w / 2;
  switch (shape) {
    case 'round': // half round on a short neck
      return profile([[a, 0], [a, h * 0.25], ...arc(0, h * 0.25, a, 0, 180, w < 0.07 ? 3 : 4, h * 0.75).slice(1, -1), [-a, h * 0.25], [-a, 0]], { bevel: 0, smooth: 65 });
    case 'vee':
      return profile([[a, 0], [0, h], [-a, 0]], { bevel: Math.min(0.002, h / 5) });
    case 'flute': // hollow between two arrises
      return profile([[a, h * 0.9], ...arc(0, h, a * 0.9, 0, -180, 6, h * 0.72), [-a, h * 0.9]].map(([x, y]): V2 => [x, y]), { bevel: 0, smooth: 50 });
    default:
      return profile([[a, 0], [a, h], [-a, h], [-a, 0]], { bevel: Math.min(0.0025, w / 6, h / 4) });
  }
}

/** Straight stick with a cross-section, between two heights along the local y (or x) axis of a face. */
export function stick(p: Pen, f: Fr, prof: Profile, c0: number, t0: number, t1: number, horizontal = false, lift = 0, cap = true): void {
  const n = Math.max(1, Math.ceil((t1 - t0) / SEG));
  let prev: number[] | null = null;
  for (let k = 0; k <= n; k++) {
    const t = t0 + ((t1 - t0) * k) / n;
    // across = x (vertical sticks) or −y (horizontal ones): both keep the frame right-handed
    const row = prof.map((q) => (horizontal ? p.put(f, t, c0 - q.x, q.y + lift, 0, -q.nx, q.ny, t, q.v) : p.put(f, c0 + q.x, t, q.y + lift, q.nx, 0, q.ny, t, q.v)));
    if (prev) for (let j = 0; j + 1 < row.length; j += 2) p.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
    prev = row;
  }
  if (!cap) return;
  const out: V2[] = [];
  for (const q of prof) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(l[0] - q.x, l[1] - q.y) > 1e-5) out.push([q.x, q.y]);
  }
  for (const [t, s] of [[t0, -1], [t1, 1]]) {
    const ids = out.map((q) => (horizontal ? p.put(f, t, c0 - q[0], q[1] + lift, s, 0, 0, q[0], q[1]) : p.put(f, c0 + q[0], t, q[1] + lift, 0, s, 0, q[0], q[1])));
    for (let i = 1; i + 1 < ids.length; i++) p.face(ids[0], ids[i], ids[i + 1]);
  }
}

export function slats(c: ArchCtx, d: Def<'slats'>): void {
  const F = c.face(d.box, d.wall);
  const { x, y } = extent(F, d);
  const pitch0 = d.pitch ?? 0.06, depth = d.depth ?? 0.028;
  const hor = d.dir === 'h';
  const reg = F.region({ x, y, depth });
  const area = reg.rects();
  if (!area.length) return;
  const back = d.back === false ? null : parseMat(d.back ?? 'felt#22201f');
  if (back) for (const r of area) c.patch(F, r, { ...back, turn: 0 });
  const L = hor ? y[1] - y[0] : x[1] - x[0];
  const n = Math.max(1, Math.round(L / pitch0));
  const pitch = L / n;
  const w = d.shape === 'flute' ? pitch : Math.min(pitch * 0.98, d.width ?? pitch0 * 0.6);
  const prof = slatProfile(d.shape ?? 'square', w, depth);
  const pen = c.pen(d.mat);
  const rnd = random(`slats${c.n}`);
  const o0 = hor ? y[0] : x[0];
  const glow = d.glow;
  for (let i = 0; i < n; i++) {
    const m = o0 + (i + 0.5) * pitch;
    const k = 0.92 + rnd() * 0.16, du = rnd() * 7, dv = rnd() * 3;
    const lift = d.wave ? -depth * 0.55 * d.wave * (0.5 + 0.5 * Math.sin(m * 2.1 + Math.sin(m * 0.7) * 1.4)) : 0;
    const parts = hor ? reg.row(m - w / 2, m + w / 2, x[0], x[1]) : reg.column(m - w / 2, m + w / 2, y[0], y[1]);
    const q = pen.tone(k, du, dv);
    for (const [a, b] of parts) if (b - a > 0.02) stick(q, F.f, prof, m, a, b, hor, lift, true);
    if (glow && i % glow.every === glow.every - 1 && i < n - 1) {
      const g = m + pitch / 2;
      const lamp = c.glow(glow, 6);
      for (const [a, b] of hor ? reg.row(g - 0.004, g + 0.004, x[0], x[1]) : reg.column(g - 0.004, g + 0.004, y[0], y[1])) {
        const half = Math.max(0.004, (pitch - w) * 0.42);
        if (hor) slab(lamp, F.f, a, b, g - half, g + half, 0.002, 0.005, { hide: NZ, bevel: 0, whole: true });
        else slab(lamp, F.f, g - half, g + half, a, b, 0.002, 0.005, { hide: NZ, bevel: 0, whole: true });
        const mid = (a + b) / 2;
        const { u, v } = F.f;
        const hl = (b - a) / 2;
        const A: V3 = hor ? [u[0] * hl, u[1] * hl, u[2] * hl] : [u[0] * half, u[1] * half, u[2] * half];
        const B: V3 = hor ? [v[0] * half, v[1] * half, v[2] * half] : [v[0] * hl, v[1] * hl, v[2] * hl];
        c.emit(hor ? at(F.f, mid, g, 0.007) : at(F.f, g, mid, 0.007), A, B, (glow.flux ?? 1.2) * (b - a), glow.color);
      }
    }
  }
  for (const r of area) claim(c, F, r, depth);
  if (d.edge) trimEdges(c, F, reg, d.edge, depth + 0.004, 0.016);
}

// ───────────────────────────── panelling ─────────────────────────────

export function panelling(c: ArchCtx, d: Def<'panelling'>): void {
  const F = c.face(d.box, d.wall);
  const style = d.style ?? 'raised';
  const e = extent(F, d);
  const y: Vec2 = d.y ? e.y : [0, Math.min(1.1, F.all[3])];
  const frameT = 0.018; // face of stiles and rails
  const cap = d.cap === false ? null : d.cap ?? d.mat;
  const top = cap && y[1] < F.all[3] - 0.05 ? y[1] - 0.034 : y[1];
  const reg = F.region({ x: e.x, y: [y[0], y[1]], depth: frameT });
  if (reg.empty) return;
  const mat = parseMat(d.mat), infill = parseMat(d.infill ?? d.mat);
  const pen = c.pen(d.mat);
  const stile = d.stile ?? 0.09, pitch0 = d.pitch ?? 0.9;
  const baseH = y[0] < 0.02 ? 0.14 : stile;
  const rnd = random(`panel${c.n}`);
  const rows = d.rows?.length ? d.rows : [1];
  const sum = rows.reduce((s, r) => s + r, 0);
  // full-height runs between openings; what is above doors and below windows is its own field
  for (const r of bands(reg, y)) {
    const [x0, , x1] = r;
    const r0 = r[1], r1 = Math.min(r[3], top);
    if (x1 - x0 < 0.12 || r1 - r0 < 0.12) {
      slab(pen, F.f, x0, x1, r0, r1, 0, frameT, { hide: NZ, grain: 1 });
      claim(c, F, r, frameT);
      continue;
    }
    const foot = r0 < 0.02 ? baseH : stile;
    const n = Math.max(1, Math.round((x1 - x0) / pitch0));
    const w = (x1 - x0 - stile * (n + 1)) / n;
    // stiles
    for (let i = 0; i <= n; i++) {
      const a = x0 + i * (w + stile);
      slab(pen.tone(0.96 + rnd() * 0.08, rnd() * 5, rnd() * 2), F.f, a, a + stile, r0, r1, 0, frameT, { hide: NZ, grain: 1, bevel: 0.0012 });
    }
    const inner = r1 - r0 - foot - stile * rows.length;
    let yy = r0;
    for (let j = 0; j <= rows.length; j++) {
      const h = j === 0 ? foot : stile;
      slab(pen.tone(0.96 + rnd() * 0.08, rnd() * 5, rnd() * 2), F.f, x0 + stile, x1 - stile, yy, yy + h, 0, frameT - 0.0006, { hide: NZ | PX | NX, grain: 0, bevel: 0 });
      yy += h;
      if (j === rows.length) break;
      const ph = (inner * rows[j]) / sum;
      for (let i = 0; i < n; i++) {
        const a = x0 + stile + i * (w + stile);
        panel(c, F, [a, yy, a + w, yy + ph], style, mat, infill, d.bead, rnd);
      }
      yy += ph;
    }
    claim(c, F, r, frameT);
  }
  if (cap && y[1] < F.all[3] - 0.05) {
    const prof = mouldingProfile('cap');
    runMoulding(c, F, c.pen(cap), prof, y[1] - 0.036, 0.036, 0.029, e.x, mates(c, d, d.wall), { piers: true });
  }
}

/** Vertical bands: maximal columns first, then the rest above and below openings. */
function bands(reg: Region, y: Vec2): R4[] {
  const full = reg.row(y[0], y[1]).filter((s) => s[1] - s[0] > 0.02);
  const rest = new Region(reg.bounds, reg.rects(), full.map((s): R4 => [s[0], y[0], s[1], y[1]]));
  return [...full.map((s): R4 => [s[0], y[0], s[1], y[1]]), ...rest.rects().filter((r) => r[2] - r[0] > 0.03 && r[3] - r[1] > 0.03)];
}

function panel(c: ArchCtx, F: Face, r: R4, style: string, frameMat: MatRef, infill: MatRef, bead: string | undefined, rnd: () => number): void {
  const [x0, y0, x1, y1] = r;
  const p = c.pen(infill).tone(0.95 + rnd() * 0.1, rnd() * 6, rnd() * 3);
  const f = F.f;
  const b = c.pen(bead ?? frameMat);
  const plain = { ...infill, rgb: p.rgb, turn: 90 as const };
  const uv: [number, number, number, number] = [1, rnd() * 9, 1, rnd() * 4];
  // bead around the opening: slopes from the frame down to the panel
  const rim = (dz0: number, dz1: number, w: number): void => frameRing(b, f, r, w, dz0, dz1);
  if (style === 'bead') {
    // tongue and groove boards: painted grooves are real vees
    c.patch(F, r, plain, 0.004, uv);
    const n = Math.max(2, Math.round((x1 - x0) / 0.075));
    const w = (x1 - x0) / n;
    const prof = profile([[w / 2, 0.004], [w / 2 - 0.004, 0.01], [-w / 2 + 0.004, 0.01], [-w / 2, 0.004]], { bevel: 0.001 });
    for (let i = 0; i < n; i++) stick(p.tone(0.97 + rnd() * 0.06, rnd() * 5), f, prof, x0 + (i + 0.5) * w, y0, y1, false, 0, false);
    rim(0.018, 0.009, 0.006);
    return;
  }
  if (style === 'padded') {
    // upholstered: a cushion with soft edges
    const m = 0.006;
    const N = 6;
    const nx = Math.max(4, Math.round((x1 - x0) / 0.12)), ny = Math.max(4, Math.round((y1 - y0) / 0.12));
    const grid: number[][] = [];
    const H = (s: number): number => 1 - Math.pow(Math.abs(s * 2 - 1), N);
    const dH = (s: number): number => -2 * N * Math.sign(s * 2 - 1) * Math.pow(Math.abs(s * 2 - 1), N - 1);
    const X = x1 - x0 - 2 * m, Y = y1 - y0 - 2 * m;
    const warp = (k: number, n: number): number => { const t = k / n; return t < 0.5 ? 2 * t * t * 0.7 + t * 0.3 : 1 - (2 * (1 - t) * (1 - t) * 0.7 + (1 - t) * 0.3); };
    for (let i = 0; i <= nx; i++) {
      const row: number[] = [];
      for (let j = 0; j <= ny; j++) {
        const s = warp(i, nx), t = warp(j, ny);
        const z = 0.006 + 0.021 * H(s) * H(t);
        const gx = (0.021 * dH(s) * H(t)) / X, gy = (0.021 * H(s) * dH(t)) / Y;
        const l = Math.hypot(gx, gy, 1);
        row.push(p.put(f, x0 + m + s * X, y0 + m + t * Y, z, -gx / l, -gy / l, 1 / l, s * X, t * Y));
      }
      grid.push(row);
    }
    // diagonals in both directions: with all of them parallel, the edge of a light becomes a staircase on one side
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const q = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
      if ((i + j) % 2) p.quad(q[1], q[2], q[3], q[0]);
      else p.quad(q[0], q[1], q[2], q[3]);
    }
    c.patch(F, r, SHADOW, 0.001);
    return;
  }
  if (style === 'flat') {
    c.patch(F, r, plain, 0.006, uv);
    rim(0.018, 0.0062, 0.005);
    return;
  }
  if (style === 'moulded') {
    // applied moulding, stands proud of the frame
    c.patch(F, r, plain, 0.006, uv);
    const m = profile([[0, 0.0062], [0.004, 0.018], [0.012, 0.0245], [0.02, 0.021], [0.026, 0.0118], [0.031, 0.0062]].map(([a, z]): V2 => [a, z]).reverse(), { bevel: 0, smooth: 60 });
    ringProfile(b, f, r, m);
    return;
  }
  // raised and fielded: flat centre, sloping margin, bead
  const s = Math.min(0.055, (x1 - x0) * 0.2, (y1 - y0) * 0.2);
  c.patch(F, [x0 + s, y0 + s, x1 - s, y1 - s], plain, 0.0155, uv);
  ringProfile(p, f, r, profile([[s, 0.0155], [s, 0.0125], [0.012, 0.0045], [0, 0.0045]], { bevel: 0, smooth: 10 }));
  rim(0.018, 0.006, 0.009);
}

/** Quarter bead along the inside of a rectangle, from height z0 at the edge to z1 further in. */
function frameRing(p: Pen, f: Fr, r: R4, w: number, z0: number, z1: number): void {
  ringProfile(p, f, r, profile([[w, z1], ...arc(0, z1, 1, 0, 90, 2).map(([a, b]): V2 => [a * w, z1 + (b - z1) * (z0 - z1 - 0.001)])], { bevel: 0, smooth: 60 }));
}

/** Sweep an outline (x: inwards from the edge, y: out of the wall) around the inside of a rectangle, mitred. */
export function ringProfile(p: Pen, f: Fr, r: R4, prof: Profile): void {
  const C: V2[] = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  const I: V2[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let k = 0; k < 4; k++) {
    const a = C[k], b = C[(k + 1) % 4], ia = I[k], ib = I[(k + 1) % 4];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: V2 = k === 0 ? [0, 1] : k === 1 ? [-1, 0] : k === 2 ? [0, -1] : [1, 0]; // inwards
    const m = Math.max(1, Math.ceil(L / SEG));
    let prev: number[] | null = null;
    for (let s = 0; s <= m; s++) {
      const t = s / m;
      const row = prof.map((q) => {
        const pa: V2 = [a[0] + ia[0] * q.x, a[1] + ia[1] * q.x], pb: V2 = [b[0] + ib[0] * q.x, b[1] + ib[1] * q.x];
        return p.put(f, pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, q.y, n[0] * q.nx, n[1] * q.nx, q.ny, L * t, q.v);
      });
      if (prev) for (let j = 0; j + 1 < row.length; j += 2) p.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
      prev = row;
    }
  }
}

// ───────────────────────────── mouldings ─────────────────────────────

type Mates = { left: boolean; right: boolean };

/** Do the neighbouring walls carry the same piece, so that the corner can be mitred? */
export function mates(c: ArchCtx, d: ArchDef & { wall: WallSide }, wall: WallSide): Mates {
  const same = (w: WallSide, end: number): boolean => c.defs.some((o) => {
    if (o.kind !== d.kind || !('wall' in o) || o.wall !== w || o.box.join() !== (d as OnWall).box.join()) return false;
    const a = o as unknown as Record<string, unknown>, b = d as unknown as Record<string, unknown>;
    for (const k of ['profile', 'size', 'at', 'drop', 'out', 'style']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false;
    const F = c.face((o as OnWall).box, w);
    const e = extent(F, o as OnWall);
    return end < 0 ? e.x[1] > F.all[2] - 0.01 : e.x[0] < F.all[0] + 0.01;
  });
  return { left: same(NEXT[wall].left, -1), right: same(NEXT[wall].right, 1) };
}

/** Run a profile along the free parts of a wall. `h`, `out`: its size. */
export function runMoulding(c: ArchCtx, F: Face, p: Pen, prof: Profile, y0: number, h: number, out: number, x: Vec2, m: Mates, o: { stop?: (h: Hole) => boolean; piers?: boolean } = {}): Vec2[] {
  const reg = F.region({ x, y: [y0, Math.min(y0 + h, F.all[3])], depth: out, piers: o.piers, ignore: o.stop ? (q) => !o.stop!(q) : undefined });
  const runs = reg.row(Math.max(0, y0) + 1e-3, Math.min(y0 + h, F.all[3]) - 1e-3);
  const outline: V2[] = [];
  for (const q of prof) {
    const l = outline[outline.length - 1];
    if (!l || Math.hypot(l[0] - q.x, l[1] - q.y) > 1e-5) outline.push([q.x, q.y]);
  }
  outline.push([0, outline[outline.length - 1][1]], [0, outline[0][1]]);
  for (const [a, b] of runs) {
    if (b - a < 0.03) continue;
    const ma = m.left && a < F.all[0] + 0.005, mb = m.right && b > F.all[2] - 0.005;
    const n = Math.max(1, Math.ceil((b - a) / SEG));
    let prev: number[] | null = null;
    for (let k = 0; k <= n; k++) {
      const row = prof.map((q) => {
        const xa = a + (ma ? q.x : 0), xb = b - (mb ? q.x : 0);
        const xx = xa + ((xb - xa) * k) / n;
        return p.put(F.f, xx, y0 + q.y, q.x, 0, q.ny, q.nx, xx, q.v);
      });
      if (prev) for (let j = 0; j + 1 < row.length; j += 2) p.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
      prev = row;
    }
    for (const [xx, s, mitre] of [[a, -1, ma], [b, 1, mb]] as const) {
      if (mitre || Math.abs(xx - (s < 0 ? F.all[0] : F.all[2])) < 0.004) continue;
      const ids = outlineCap(outline).map((q) => p.put(F.f, xx, y0 + q[1], q[0], s, 0, 0, q[0], q[1]));
      const { tris } = triangulateCap(outlineCap(outline));
      for (const t of tris) p.face(ids[t[0]], ids[t[1]], ids[t[2]]);
    }
  }
  return runs;
}
const outlineCap = (o: V2[]): V2[] => o.filter((q, i) => i === 0 || Math.hypot(q[0] - o[i - 1][0], q[1] - o[i - 1][1]) > 1e-5);
function triangulateCap(o: V2[]): { tris: number[][] } {
  const ccw = area(o) >= 0;
  const t = triangulate(ccw ? o : o.slice().reverse(), []);
  return { tris: ccw ? t.tris : t.tris.map((x) => x.map((i) => o.length - 1 - i)) };
}

export function mould(c: ArchCtx, d: Def<'moulding'>): void {
  const F = c.face(d.box, d.wall);
  const { x } = extent(F, d);
  const size = d.size ?? 1;
  const M = moulding(d.profile, size);
  const y0 = d.at ?? (M.at < 0 ? F.all[3] + M.at : M.at);
  const low = y0 < 0.05;
  // skirtings and cornices pass behind signs and pictures; only real obstacles stop them
  const runs = runMoulding(c, F, c.pen(d.mat), mouldingProfile(d.profile, size), y0, M.h, M.out, x, mates(c, d, d.wall), { stop: (h) => h.kind !== 'hung' && h.kind !== 'beam', piers: y0 + M.h < F.all[3] - 0.02 });
  for (const [a, b] of runs) {
    if (low) c.claims.skirting.push(c.aabb(F, [a, 0, b, 0.2], 0.05, 0.005));
    else if (y0 + M.h > F.all[3] - 0.02) c.claims.cornice.push(c.aabb(F, [a, F.all[3] - 0.05, b, F.all[3]], 0.1, 0.005));
  }
}

// ───────────────────────────── coves ─────────────────────────────

export function cove(c: ArchCtx, d: Def<'cove'>): void {
  const F = c.face(d.box, d.wall);
  const { x } = extent(F, d);
  const up = d.up !== false;
  const drop = d.drop ?? 0.22, out = d.out ?? 0.12;
  const top = F.all[3];
  const y0 = d.y ? d.y[0] : top - drop;
  const hh = up ? 0.09 : Math.max(0.08, top - y0);
  // pelmet: a trough open to the ceiling, or an apron open to the floor
  const pts: V2[] = up
    ? [[0, 0], [out, 0], [out, hh], [out - 0.014, hh], [out - 0.014, 0.022], [0, 0.022]]
    : [[out - 0.014, hh], [out - 0.014, 0], [out, 0], [out, hh]];
  const m = mates(c, d, d.wall);
  const p = c.pen(d.mat);
  const runs = runMoulding(c, F, p, profile(pts, { bevel: 0.002 }), y0, hh, out, x, m, { stop: (h) => h.kind !== 'hung' && h.kind !== 'beam' && h.kind !== 'sign' });
  const flux = d.glow?.flux ?? 5;
  const look = c.glow(d.glow, 7);
  const { u, w } = F.f;
  for (const [a, b] of runs) {
    const L = b - a;
    const ly = up ? y0 + 0.03 : y0 + hh - 0.02;
    const lz = up ? out * 0.45 : out * 0.45;
    slab(look, F.f, a + 0.02, b - 0.02, up ? ly - 0.008 : ly, up ? ly : ly + 0.008, lz - 0.006, lz + 0.006, { bevel: 0, whole: true });
    // long runs in pieces: better sampling
    const n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < n; k++) {
      const q = a + ((k + 0.5) * L) / n;
      const hl = (L / n) * 0.48;
      const A: V3 = [u[0] * hl, u[1] * hl, u[2] * hl], B: V3 = [w[0] * 0.02, w[1] * 0.02, w[2] * 0.02];
      // u × w = −v
      if (up) c.emit(at(F.f, q, ly + 0.004, lz), B, A, (flux * L) / n, d.glow?.color);
      else c.emit(at(F.f, q, ly - 0.004, lz), A, B, (flux * L) / n, d.glow?.color);
    }
    if (!up) c.claims.cornice.push(c.aabb(F, [a, y0, b, top], out, 0.005));
    c.claims.walls.push(c.aabb(F, [a, y0, b, y0 + hh], out, 0.005));
  }
}

// ───────────────────────────── piers ─────────────────────────────

/** Evenly spaced centres that keep clear of openings and signs. */
export function rhythm(F: Face, x: Vec2, every: number, half: number, y: Vec2, depth: number): number[] {
  const reg = F.region({ x, y, depth });
  const L = x[1] - x[0];
  const n = Math.max(1, Math.round(L / every));
  const out: number[] = [];
  const ok = (m: number): boolean => reg.column(m - half, m + half, y[0], y[1]).some((s) => s[0] < y[0] + 0.01 && s[1] > y[1] - 0.01);
  for (let i = 0; i <= n; i++) {
    let m = x[0] + (L * i) / n;
    m = Math.min(x[1] - half, Math.max(x[0] + half, m));
    // slide to the next free spot, at most a third of a bay
    for (let s = 0; s <= every / 3; s += 0.05) {
      if (ok(m + s) && m + s + half <= x[1] + 1e-6) { out.push(m + s); break; }
      if (ok(m - s) && m - s - half >= x[0] - 1e-6) { out.push(m - s); break; }
    }
  }
  return out.filter((m, i) => i === 0 || m - out[i - 1] > half * 2.5);
}

/** Where the piers of a piece stand: centre lines, width, depth, height. */
export function pierSpots(F: Face, d: Def<'piers'>): { at: number[]; w: number; d: number; y: Vec2 } {
  const { x, y } = extent(F, d);
  const w = d.w ?? (d.style === 'steelH' ? 0.2 : 0.42);
  const deep = d.d ?? 0.03;
  return { at: d.at ? d.at.map((s) => F.x(s)) : rhythm(F, x, d.every ?? 3, w / 2, y, deep), w, d: deep, y };
}

export function piers(c: ArchCtx, d: Def<'piers'>): void {
  const F = c.face(d.box, d.wall);
  const s = pierSpots(F, d);
  for (const m of s.at) pier(c, F, m, s.y, s.w, s.d, d);
}

function pier(c: ArchCtx, F: Face, m: number, y: Vec2, w: number, d: number, o: Def<'piers'>): void {
  const p = c.pen(o.mat);
  const f = F.f;
  const style = o.style ?? 'flat';
  const a = m - w / 2, b = m + w / 2;
  const top = y[1];
  let y0 = y[0], y1 = top;
  if (o.base !== false && style !== 'steelH' && style !== 'brick') {
    const q = c.pen(o.base ?? o.mat);
    const e = Math.min(0.012, d * 0.4);
    slab(q, f, a - e, b + e, y0, y0 + 0.2, 0, d + e, { hide: NZ | NY, grain: 0, bevel: 0.003 });
    slab(q, f, a - e / 2, b + e / 2, y0 + 0.2, y0 + 0.235, 0, d + e / 2, { hide: NZ | NY, grain: 0, bevel: 0.006 });
    y0 += 0.235;
  }
  if (o.capital !== false && style !== 'steelH' && style !== 'brick') {
    const q = c.pen(o.capital ?? o.mat);
    const e = 0.03, dd = Math.max(d, 0.03);
    const steps = style === 'deco' ? 4 : 2;
    for (let k = 0; k < steps; k++) {
      const h = style === 'deco' ? 0.07 : k ? 0.07 : 0.04;
      const g = (e * (steps - k)) / steps;
      slab(q, f, a - g, b + g, y1 - h, y1, 0, dd + g, { hide: NZ | (k === 0 ? PY : 0), grain: 0, bevel: 0.003 });
      y1 -= h;
    }
  }
  if (style === 'steelH') {
    // flange, web, flange: one flange stands in front of the wall
    slab(p, f, a, b, y0, y1, d - 0.014, d, { grain: 1 });
    slab(p, f, m - 0.006, m + 0.006, y0, y1, 0, d - 0.014, { hide: NZ | PZ, grain: 1 });
    slab(p, f, a, b, y0, y1, 0, 0.012, { hide: NZ, grain: 1 });
    slab(p, f, a - 0.05, b + 0.05, y0, y0 + 0.02, 0, d + 0.05, { hide: NY | NZ, bevel: 0.002 });
    for (const sx of [-1, 1]) lathe(p, { ...moved(f, m + sx * (w / 2 + 0.02), y0 + 0.02, d + 0.02), v: f.w, w: f.v, flip: true }, [[0.013, 0], [0.013, 0.014], [0, 0.016]], 6);
  } else if (style === 'fluted') {
    slab(p, f, a, b, y0, y1, 0, d * 0.72, { hide: NZ, grain: 1 });
    const n = Math.max(3, Math.round((w - 0.04) / 0.08));
    const g = (w - 0.03) / n;
    const prof = slatProfile('round', g * 0.72, Math.max(0.008, d * 0.45));
    for (let i = 0; i < n; i++) stick(p, f, prof, a + 0.015 + (i + 0.5) * g, y0 + 0.02, y1 - 0.02, false, d * 0.72 - 0.001, false);
  } else if (style === 'panel') {
    slab(p, f, a, b, y0, y1, 0, d * 0.7, { hide: NZ, grain: 1 });
    const s = Math.min(0.06, w * 0.16);
    slab(p, f, a, a + s, y0, y1, 0, d, { hide: NZ, grain: 1 });
    slab(p, f, b - s, b, y0, y1, 0, d, { hide: NZ, grain: 1 });
    slab(p, f, a + s, b - s, y0, y0 + s, 0, d, { hide: NZ | PX | NX, grain: 0 });
    slab(p, f, a + s, b - s, y1 - s, y1, 0, d, { hide: NZ | PX | NX, grain: 0 });
  } else slab(p, f, a, b, y0, y1, 0, d, { hide: NZ | (style === 'brick' ? PY | NY : 0), grain: 1, bevel: style === 'brick' ? 0.004 : 0.003 });
  if (style === 'deco') for (const k of [-1, 0, 1]) slab(c.pen(o.capital || o.mat), f, m + k * w * 0.22 - 0.008, m + k * w * 0.22 + 0.008, y0, y1, d - 0.002, d + 0.006, { hide: NZ, grain: 1 });
  claim(c, F, [a - 0.03, y[0], b + 0.03, top], d);
}

// ───────────────────────────── niches ─────────────────────────────

export function niche(c: ArchCtx, d: Def<'niche'>): void {
  const F = c.face(d.box, d.wall);
  const { y } = extent(F, d);
  const m = F.x(d.at);
  const r: R4 = [m - d.w / 2, y[0], m + d.w / 2, y[1]];
  const depth = Math.min(d.depth ?? 0.12, thickness(F, r) - 0.03);
  const reg = F.region({ x: [r[0], r[2]], y, depth: 0.03, margin: () => 0.02 });
  if (depth < 0.03 || reg.area() < (r[2] - r[0]) * (r[3] - r[1]) * 0.999) {
    c.warn(`niche at ${d.at} on wall ${d.wall}: no room for it`);
    return;
  }
  const f = F.f;
  c.patch(F, r, matOf(d.back ?? 'plaster'), -depth);
  const inner = c.pen(d.mat ?? 'paint#e8e2d6');
  const t = 0.018;
  // lining
  slab(inner, f, r[0], r[0] + t, r[1], r[3], -depth, 0, { hide: NX | NZ, grain: 1 });
  slab(inner, f, r[2] - t, r[2], r[1], r[3], -depth, 0, { hide: PX | NZ, grain: 1 });
  slab(inner, f, r[0] + t, r[2] - t, r[1], r[1] + t, -depth, 0, { hide: NY | NZ, grain: 0 });
  slab(inner, f, r[0] + t, r[2] - t, r[3] - t, r[3], -depth, 0, { hide: PY | NZ, grain: 0 });
  const n = d.shelves ?? 0;
  for (let k = 1; k <= n; k++) {
    const yy = r[1] + t + ((r[3] - r[1] - 2 * t) * k) / (n + 1);
    slab(inner, f, r[0] + t, r[2] - t, yy - 0.011, yy + 0.011, -depth, -0.008, { hide: NZ | PX | NX, grain: 0 });
  }
  if (d.frame) {
    const p = c.pen(d.frame);
    const w = 0.04;
    ringProfile(p, f, [r[0] - w, r[1] - w, r[2] + w, r[3] + w], profile([[w, 0], [w, 0.016], [0, 0.016], [0, 0]], { bevel: 0.002 }));
  }
  if (d.glow !== false) {
    const g = d.glow ?? {};
    const lamp = c.glow(g, 6);
    const { u, w } = f;
    // strip behind the front edge of the head and under every shelf
    for (let k = 0; k <= n; k++) {
      const yy = k === 0 ? r[3] - t : r[1] + t + ((r[3] - r[1] - 2 * t) * k) / (n + 1) - 0.011;
      const hl = d.w / 2 - t - 0.02;
      slab(lamp, f, m - hl, m + hl, yy - 0.004, yy, -0.034, -0.022, { hide: PY, bevel: 0, whole: true });
      c.emit(at(f, m, yy - 0.006, -0.028), [u[0] * hl, u[1] * hl, u[2] * hl], [w[0] * 0.01, w[1] * 0.01, w[2] * 0.01], ((g.flux ?? 2.4) * d.w) / (n + 1), g.color);
    }
  }
  if (d.glass) {
    const p = c.sink.pen('clear', { rgb: [0.05, 0.07, 0.07] });
    flat(p, f, rect(r[0] + t, r[1] + t, r[2] - t, r[3] - t), [], -0.004);
  }
  claim(c, F, [r[0] - 0.05, r[1], r[2] + 0.05, r[3]], 0.02);
}

/** How thick the solids behind a part of a face are. */
export function thickness(F: Face, r: R4): number {
  let t = Infinity;
  for (const s of F.solids) {
    const q = F.rectOf([s.b.x0, s.b.y0, s.b.z0], [s.b.x1, s.b.y1, s.b.z1]);
    if (q[0] >= r[2] || q[2] <= r[0] || q[1] >= r[3] || q[3] <= r[1]) continue;
    const size = F.axis === 0 ? s.b.x1 - s.b.x0 : F.axis === 1 ? s.b.y1 - s.b.y0 : s.b.z1 - s.b.z0;
    t = Math.min(t, size);
  }
  return Number.isFinite(t) ? t : 0;
}

// ───────────────────────────── tiles in patterns ─────────────────────────────

export function tiles(c: ArchCtx, d: Def<'tiles'>): void {
  const F = c.face(d.box, d.wall);
  const { x, y } = extent(F, d);
  const z = d.thick ?? 0.018;
  const s = d.size ?? 0.36;
  const reg = F.region({ x, y, depth: z, margin: (h) => margin(h) + 0.02 });
  if (reg.empty) return;
  const rnd = random(d.seed ?? `tiles${c.n}`);
  const pens = d.colors.map((q) => c.pen(`${d.mat ?? 'felt'}#${q.replace('#', '')}` as `felt#${string}`));
  const gap = 0.006;
  const fill = d.fill ?? 1;
  const put = (o: V2[], round = false): void => {
    // centre decides colour and the loose edge
    let cx = 0, cy = 0;
    for (const q of o) { cx += q[0] / o.length; cy += q[1] / o.length; }
    if (cx < x[0] || cx > x[1] || cy < y[0] || cy > y[1]) return;
    const u = (cx - x[0]) / (x[1] - x[0]);
    if (fill < 1 && rnd() < Math.max(0, (u - fill) / (1 - fill + 1e-6)) * 1.15) return;
    let lo: V2 = [Infinity, Infinity], hi: V2 = [-Infinity, -Infinity];
    for (const q of o) { lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; }
    let shape = o;
    if (!inRegion(reg, lo, hi)) {
      // cut tiles at straight borders; drop the ones an opening bites into
      shape = clipTile(o, [x[0], y[0], x[1], y[1]]);
      if (shape.length < 3 || Math.abs(area(shape)) < 0.12 * Math.abs(area(o))) return;
      lo = [Math.min(...shape.map((q) => q[0])), Math.min(...shape.map((q) => q[1]))];
      hi = [Math.max(...shape.map((q) => q[0])), Math.max(...shape.map((q) => q[1]))];
      if (!inRegion(reg, lo, hi)) return;
    }
    const n = pens.length;
    const mix = d.mix ?? 'random';
    let k = Math.floor(rnd() * n);
    if (mix === 'bands') k = Math.floor(((cy - y[0]) / (y[1] - y[0])) * n + (rnd() - 0.5) * 0.5);
    if (mix === 'fade') k = Math.floor(u * n + (rnd() - 0.5) * 1.1);
    k = Math.max(0, Math.min(n - 1, k));
    plate(pens[k].tone(0.95 + rnd() * 0.1, rnd() * 3, rnd() * 3), F.f, shape, [], 0, z * (0.92 + rnd() * 0.12), { bevel: Math.min(0.004, z * 0.3), round });
  };
  const ins = (o: V2[]): V2[] => {
    let cx = 0, cy = 0;
    for (const q of o) { cx += q[0] / o.length; cy += q[1] / o.length; }
    return o.map(([a, b]) => { const l = Math.hypot(a - cx, b - cy) || 1; const k = 1 - gap / l; return [cx + (a - cx) * k, cy + (b - cy) * k]; });
  };
  const X0 = x[0], Y0 = y[0], W = x[1] - x[0], H = y[1] - y[0];
  if (d.pattern === 'hex') {
    const R = s / 2, dx = R * Math.sqrt(3), dy = R * 1.5;
    for (let j = 0; j * dy < H + R; j++) for (let i = 0; i * dx < W + dx; i++) put(ins(circle(X0 + i * dx + (j % 2 ? dx / 2 : 0), Y0 + j * dy, R, 6, Math.PI / 6)));
  } else if (d.pattern === 'triangle') {
    const h = (s * Math.sqrt(3)) / 2;
    for (let j = 0; j * h < H; j++) for (let i = -1; (i * s) / 2 < W; i++) {
      const a = X0 + (i * s) / 2, b = Y0 + j * h, upT = (i + j) % 2 === 0;
      put(ins(upT ? [[a, b], [a + s, b], [a + s / 2, b + h]] : [[a + s / 2, b], [a + s, b + h], [a, b + h]]));
    }
  } else if (d.pattern === 'diamond') {
    const a = s / 2, b = s * 0.86;
    for (let j = 0; j * b < H + b; j++) for (let i = 0; i * s < W + s; i++) {
      const cx = X0 + i * s + (j % 2 ? a : 0), cy = Y0 + j * b;
      put(ins([[cx - a, cy], [cx, cy - b], [cx + a, cy], [cx, cy + b]]));
    }
  } else if (d.pattern === 'plank') {
    const w = s / 3;
    for (let i = 0; i * w < W; i++) for (let j = -1, o = (i % 2 ? 0.5 : 0) * s * 1.6; j * s * 1.6 + o < H; j++) {
      put(ins(rect(X0 + i * w, Y0 + j * s * 1.6 + o, X0 + (i + 1) * w, Y0 + (j + 1) * s * 1.6 + o)));
    }
  } else if (d.pattern === 'arc') {
    // quarter discs in random turns
    for (let j = 0; j * s < H - 1e-3; j++) for (let i = 0; i * s < W - 1e-3; i++) {
      const cx = X0 + i * s, cy = Y0 + j * s, t = Math.floor(rnd() * 4);
      const C: V2 = [[cx, cy], [cx + s, cy], [cx + s, cy + s], [cx, cy + s]][t] as V2;
      put([C, ...arc(C[0], C[1], s - gap, t * 90, t * 90 + 90, 10)]);
    }
  } else if (d.pattern === 'scale') {
    for (let j = 0; j * (s / 2) < H + s; j++) for (let i = 0; i * s < W + s; i++) {
      const cx = X0 + i * s + (j % 2 ? s / 2 : 0), cy = Y0 + (j * s) / 2;
      put(ins([...arc(cx, cy, s / 2, 180, 360, 12), ...arc(cx + s / 2, cy + s / 2, s / 2, 270, 180, 6).slice(1, -1), [cx, cy + s / 2], ...arc(cx - s / 2, cy + s / 2, s / 2, 0, -90, 6).slice(1, -1)]));
    }
  } else {
    const nx = Math.max(1, Math.round(W / s)), ny = Math.max(1, Math.round(H / s));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) put(ins(rect(X0 + (i * W) / nx, Y0 + (j * H) / ny, X0 + ((i + 1) * W) / nx, Y0 + ((j + 1) * H) / ny)));
  }
  for (const r of reg.rects()) claim(c, F, r, z);
}
const inRegion = (reg: Region, lo: V2, hi: V2): boolean => reg.column(lo[0], hi[0], lo[1], hi[1]).some((s) => s[0] <= lo[1] + 1e-3 && s[1] >= hi[1] - 1e-3);
const clipTile = (o: V2[], r: R4): V2[] => {
  const p = area(o) < 0 ? o.slice().reverse() : o;
  return clipRect(p, r[0], r[1], r[2], r[3]);
};

// ───────────────────────────── pegboard ─────────────────────────────

export function pegboard(c: ArchCtx, d: Def<'pegboard'>): void {
  const F = c.face(d.box, d.wall);
  const { x, y } = extent(F, d);
  const t = 0.012, pitch = d.pitch ?? 0.128;
  const reg = F.region({ x, y, depth: 0.03 });
  const area = reg.rects();
  if (!area.length) return;
  const mat = parseMat(d.mat ?? 'birch');
  const board = c.pen(d.mat ?? 'birch');
  const holes = c.pen('paint#2a2622');
  const pegs = c.pen(d.pegs ?? { ...mat, rgb: [mat.rgb[0] * 0.72, mat.rgb[1] * 0.66, mat.rgb[2] * 0.58] });
  const rnd = random(d.seed ?? `peg${c.n}`);
  for (const r of area) {
    // sheets of at most 1.22 m
    const n = Math.max(1, Math.round((r[2] - r[0]) / 1.22));
    for (let i = 0; i < n; i++) {
      const a = r[0] + ((r[2] - r[0]) * i) / n + (i ? 0.002 : 0), b = r[0] + ((r[2] - r[0]) * (i + 1)) / n - 0.002;
      const uv: [number, number, number, number] = [1, rnd() * 9, 1, rnd() * 5];
      c.patch(F, [a, r[1], b, r[3]], { ...mat, turn: mat.finish ? 0 : 90 }, t, uv);
      lips(new Pen(board.b, board.rgb, mat.finish), F, new Region([a, r[1], b, r[3]], null, []), t, 0.001, 0);
    }
    const nx = Math.floor((r[2] - r[0] - 0.08) / pitch), ny = Math.floor((r[3] - r[1] - 0.08) / pitch);
    const ox = (r[2] - r[0] - nx * pitch) / 2 + r[0], oy = (r[3] - r[1] - ny * pitch) / 2 + r[1];
    const used = new Set<string>();
    // shelves on pairs of pegs
    for (let k = 0; k < (d.shelves ?? 0); k++) {
      const i = Math.floor(rnd() * Math.max(1, nx - 4)), j = 1 + Math.floor(rnd() * Math.max(1, ny - 3)), w = 3 + Math.floor(rnd() * 3);
      if (i + w > nx) continue;
      let clash = false;
      for (let q = i - 1; q <= i + w + 1; q++) for (let v = j - 1; v <= j + 2; v++) if (used.has(`${q},${v}`)) clash = true;
      if (clash) continue;
      const a = ox + i * pitch - 0.03, b = ox + (i + w) * pitch + 0.03, yy = oy + j * pitch;
      slab(board.tone(1, rnd() * 5), F.f, a, b, yy + 0.008, yy + 0.026, t, 0.15, { grain: 0 });
      for (let q = i - 1; q <= i + w + 1; q++) for (let v = j - 1; v <= j + 2; v++) used.add(`${q},${v}`);
    }
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const cx = ox + i * pitch, cy = oy + j * pitch;
      if (rnd() < 0.09 && !used.has(`${i},${j}`)) {
        rod(pegs, at(F.f, cx, cy, t), at(F.f, cx, cy + 0.003, 0.03), 0.0085, 8);
        flat(pegs, moved(F.f, cx, cy + 0.003, 0.03), circle(0, 0, 0.0085, 8), [], 0);
      } else flat(holes, F.f, circle(cx, cy, 0.0085, 6), [], t + 0.0006);
    }
    claim(c, F, r, 0.05);
  }
}
