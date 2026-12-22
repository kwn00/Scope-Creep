/** Around and in openings: casings, reveals and sills, glazing bars, frosted and reeded bands. Lamps on walls. */
import type { ArchMat, Vec2 } from '../../types';
import { ArchCtx, type Def } from './ctx';
import { arc, at, ball, flat, lathe, moved, NX, NY, NZ, plate, profile, PX, PY, rect, rgbOf, rod, slab, sweep, tube, turned, type Profile, type V2, type V3, type Fr } from './mesh';
import type { Face, Hole, R4 } from './surface';
import { extent, rhythm, slatProfile, stick } from './walls';

function picked(F: Face, holes: Hole[], x: Vec2, where?: number): Hole[] {
  const inside = holes.filter((h) => h.r[2] > x[0] && h.r[0] < x[1]);
  if (where === undefined) return inside;
  const m = F.x(where);
  return inside.sort((a, b) => Math.abs((a.r[0] + a.r[2]) / 2 - m) - Math.abs((b.r[0] + b.r[2]) / 2 - m)).slice(0, 1);
}

/** Path around an opening so that the profile's x points away from it. Doors: open at the floor. */
const around = (f: Fr, r: R4, door: boolean, z = 0): V3[] => (door
  ? [at(f, r[2], r[1], z), at(f, r[2], r[3], z), at(f, r[0], r[3], z), at(f, r[0], r[1], z)]
  : [at(f, r[2], r[1], z), at(f, r[2], r[3], z), at(f, r[0], r[3], z), at(f, r[0], r[1], z)]);

export function surround(c: ArchCtx, d: Def<'surround'>): void {
  const F = c.face(d.box, d.wall);
  const { x } = extent(F, d);
  for (const h of picked(F, F.openings(d.to ?? 'doors'), x, d.at)) casing(c, F, h, d);
}

function casing(c: ArchCtx, F: Face, h: Hole, d: Def<'surround'>): void {
  const f = F.f;
  const door = h.kind !== 'window';
  const key = h.opening ?? h.fake;
  if (key) c.claims.casings.add(key);
  const r = h.r;
  const style = d.style;
  const mats: Record<typeof style, ArchMat> = { steel: 'paint#1c1f22', timber: 'oak', bronze: 'brass#8a6a42', civic: 'paint#dfe3d2', stone: 'travertine', brick: 'brick', deco: 'brass' };
  const mat = d.mat ?? mats[style];
  const p = c.pen(mat);
  // how deep the hole is: to the glass, or through the wall
  const o = h.opening;
  const deep = h.fake ? -0.001 : o ? (door ? o.t : Math.max(0.02, o.t / 2 - (o.glassT || 0.04) / 2)) : 0.05;
  // hung panels stand proud of the wall: the casing starts at their front
  const proud = h.fake ? Math.max(0, (h.fake.front - h.fake.wallFace) * h.fake.n) : 0;
  const w = d.w ?? { steel: 0.05, timber: 0.1, bronze: 0.085, civic: 0.13, stone: 0.2, brick: 0.215, deco: 0.12 }[style];
  const path = around(f, r, door);
  const up = f.w;
  const run = (prof: V2[], pen = p, bevel = 0.0015, smooth = 34): void => sweep(pen, path, up, profile(prof, { bevel, smooth }), { closed: !door, caps: false });
  const reveal = door ? 0.012 : deep;
  const z = (v: number): number => v + proud;
  const mark = (e: number): void => {
    c.claims.walls.push(c.aabb(F, [r[0] - e, r[1] - (door ? 0 : e), r[2] + e, r[3] + e], 0.06, 0.01));
  };
  switch (style) {
    case 'steel':
      run([[w, 0], [w, z(0.012)], [0.012, z(0.012)], [0.012, z(0.026)], [0, z(0.026)], [0, -reveal]]);
      break;
    case 'bronze':
      run([[w, 0], [w, z(0.01)], [w * 0.72, z(0.01)], [w * 0.72, z(0.018)], [w * 0.36, z(0.018)], [w * 0.36, z(0.027)], [0, z(0.027)], [0, -reveal]]);
      break;
    case 'deco':
      run([[w, 0], [w, z(0.008)], [w * 0.75, z(0.008)], [w * 0.75, z(0.015)], [w * 0.5, z(0.015)], [w * 0.5, z(0.022)], [w * 0.25, z(0.022)], [w * 0.25, z(0.029)], [0, z(0.029)], [0, -reveal]]);
      break;
    case 'timber': {
      run([[w, 0], [w, z(0.02)], [w - 0.012, z(0.025)], [w - 0.026, z(0.02)], [0.03, z(0.0165)], ...arc(0.018, z(0.0165), 0.012, 0, 180, 5, 0.006), [0.004, z(0.0145)], [0, z(0.0105)], [0, -reveal]], p, 0.0012, 40);
      if (door) for (const s of [0, 1]) {
        const a = s ? r[2] - 0.004 : r[0] - w - 0.006;
        slab(p, f, a, a + w + 0.01, r[1], r[1] + 0.2, 0, z(0.028), { hide: NZ | NY, grain: 1, bevel: 0.003 });
      }
      // head: a flat cap
      const e = 0.022;
      slab(p, f, r[0] - w - e, r[2] + w + e, r[3] + w, r[3] + w + 0.024, 0, z(0.029), { hide: NZ, grain: 0, bevel: 0.004 });
      break;
    }
    case 'civic': {
      const e = 0.018;
      run([[w, 0], [w, z(0.014)], [w - e, z(0.014)], [w - e, z(0.008)], [e, z(0.008)], [e, z(0.02)], [0, z(0.02)], [0, -reveal]]);
      // corner blocks with a disc, entablature above
      for (const s of door ? [0, 1] : [0, 1, 2, 3]) {
        const a = s % 2 ? r[2] : r[0] - w, b = s > 1 ? r[1] - w : r[3];
        slab(p, f, a - 0.004, a + w + 0.004, b - 0.004, b + w + 0.004, 0, z(0.026), { hide: NZ, bevel: 0.004 });
        lathe(p, moved(f, a + w / 2, b + w / 2, z(0.026)), [[w * 0.34, 0], [w * 0.34, 0.003], [w * 0.2, 0.001], [w * 0.1, 0.003], [0, 0.0036]], 16);
      }
      if (door) {
        const y = r[3] + w + 0.004;
        slab(p, f, r[0] - w, r[2] + w, y, y + 0.07, 0, z(0.012), { hide: NZ | NY, grain: 0 });
        slab(p, f, r[0] - w - 0.02, r[2] + w + 0.02, y + 0.07, y + 0.095, 0, z(0.03), { hide: NZ, grain: 0, bevel: 0.006 });
        for (const s of [0, 1]) {
          const a = s ? r[2] : r[0] - w;
          slab(p, f, a - 0.006, a + w + 0.006, r[1], r[1] + 0.24, 0, z(0.028), { hide: NZ | NY, grain: 1, bevel: 0.004 });
        }
      }
      break;
    }
    case 'stone': {
      // blocks with open joints; the head is one lintel
      const t = z(0.03);
      const n = Math.max(2, Math.round((r[3] - r[1]) / 0.62));
      for (const s of [0, 1]) for (let k = 0; k < n; k++) {
        const wide = k % 2 ? w : w * 1.25;
        const y0 = r[1] + ((r[3] - r[1]) * k) / n + 0.0025, y1 = r[1] + ((r[3] - r[1]) * (k + 1)) / n - 0.0025;
        const q = p.tone(0.93 + ((k * 37 + s * 11) % 10) / 70, k * 0.71 + s, k * 0.37);
        slab(q, f, s ? r[2] : r[0] - wide, s ? r[2] + wide : r[0], y0, y1, -reveal, t, { hide: NZ, bevel: 0.006 });
      }
      slab(p.tone(1.02, 3.3, 1.7), f, r[0] - w * 1.25, r[2] + w * 1.25, r[3] + 0.0025, r[3] + w * 1.15, -reveal, t, { hide: NZ, bevel: 0.006 });
      if (!door) slab(p.tone(0.98, 1.3, 2.7), f, r[0] - w * 1.25, r[2] + w * 1.25, r[1] - 0.08, r[1] - 0.0025, -reveal, t + 0.02, { hide: NZ, bevel: 0.006 });
      break;
    }
    case 'brick': {
      // flat arch of upright bricks, bull-headed jambs
      const t = z(0.018);
      const nTop = Math.max(3, Math.round((r[2] - r[0] + 2 * 0.1) / 0.075)) | 1;
      const L = r[2] - r[0] + 0.2;
      for (let k = 0; k < nTop; k++) {
        const a = r[0] - 0.1 + (L * k) / nTop, b = r[0] - 0.1 + (L * (k + 1)) / nTop;
        const lean = ((k + 0.5) / nTop - 0.5) * 0.22;
        const o1: V2[] = [[a + 0.004, r[3]], [b - 0.004, r[3]], [b - 0.004 + lean, r[3] + w], [a + 0.004 + lean, r[3] + w]];
        plate(p.tone(0.82 + ((k * 53) % 17) / 48, k * 0.31, k * 0.17), f, o1, [], -reveal, t, { bevel: 0.004 });
      }
      // toothed jambs, three courses at a time
      const m = Math.max(1, Math.round((r[3] - r[1]) / 0.225)), hh = (r[3] - r[1]) / m;
      for (const s of [0, 1]) for (let k = 0; k < m; k++) {
        const out = k % 2 ? 0.115 : 0.225;
        slab(p.tone(0.9 + ((k * 31 + s * 7) % 11) / 60), f, s ? r[2] : r[0] - out, s ? r[2] + out : r[0], r[1] + k * hh + 0.003, r[1] + (k + 1) * hh - 0.003, -reveal, t, { hide: NZ, bevel: 0.003 });
      }
      break;
    }
  }
  mark(style === 'stone' ? w * 1.25 : style === 'brick' ? 0.23 : w);
  if (h.kind === 'doorway' && o && style !== 'brick' && style !== 'stone') {
    // an open passage is lined in the same material, right through the wall
    const t = 0.02;
    slab(p, f, r[0], r[0] + t, r[1], r[3], -o.t, 0.002, { hide: NX | NZ | NY, grain: 1 });
    slab(p, f, r[2] - t, r[2], r[1], r[3], -o.t, 0.002, { hide: PX | NZ | NY, grain: 1 });
    slab(p, f, r[0] + t, r[2] - t, r[3] - t, r[3], -o.t, 0.002, { hide: PY | NZ | PX | NX, grain: 0 });
  }
  if (!door && style !== 'stone') {
    // sill with nosing
    const q = c.pen(d.sill ?? (style === 'brick' ? 'stone#8f8a82' : mat));
    const drop = F.all[1] + r[1] > 2.4 ? 0.12 : 0.03;
    slab(q, f, r[0] - w - 0.02, r[2] + w + 0.02, r[1] - 0.036, r[1] + 0.002, h.fake ? 0 : -deep, z(drop), { hide: h.fake ? NZ : 0, grain: 0, bevel: 0.005 });
  }
}

// ───────────────────────────── glazing ─────────────────────────────

export function glazing(c: ArchCtx, d: Def<'glazing'>): void {
  const F = c.face(d.box, d.wall);
  const { x } = extent(F, d);
  const p = c.pen(d.mat);
  const wins = picked(F, [...F.openings('windows'), ...F.panes()], x, d.at);
  for (const h of wins) {
    const key = h.opening ?? h.fake ?? h.pane;
    if (key) c.claims.glazing.add(key);
    const o = h.opening;
    const t = h.pane ? (F.axis === 0 ? h.pane.b.x1 - h.pane.b.x0 : h.pane.b.z1 - h.pane.b.z0) : o?.glassT || 0.04;
    const f = F.f;
    const r: R4 = h.fake ? [...F.span([h.fake.s0, h.fake.s1]), 0, 0] as unknown as R4 : [...h.r];
    if (h.fake) {
      const [a, b] = F.span([h.fake.s0, h.fake.s1]);
      r[0] = a; r[1] = h.fake.y0 - F.box[1]; r[2] = b; r[3] = h.fake.y1 - F.box[1];
    }
    // plane of the glass, and how far the bars reach on both sides
    const zc = h.fake ? (h.fake.front - h.fake.wallFace) * h.fake.n : o ? -o.t / 2 : -t / 2;
    const half = h.fake ? 0.028 : t / 2 + 0.016;
    const back = h.fake ? 0 : -half;
    const W = r[2] - r[0], H = r[3] - r[1];
    const cols = d.cols ?? Math.max(1, Math.round(W / 0.75)), rows = d.rows ?? Math.max(1, Math.round(H / 0.75));
    const b = d.bar ?? 0.026;
    const edge = 0.042;
    const hideB = h.fake ? NZ : 0;
    slab(p, f, r[0], r[0] + edge, r[1], r[3], zc + back, zc + half + 0.008, { hide: hideB, grain: 1 });
    slab(p, f, r[2] - edge, r[2], r[1], r[3], zc + back, zc + half + 0.008, { hide: hideB, grain: 1 });
    slab(p, f, r[0], r[2], r[1], r[1] + edge, zc + back, zc + half + 0.008, { hide: hideB, grain: 0 });
    slab(p, f, r[0], r[2], r[3] - edge, r[3], zc + back, zc + half + 0.008, { hide: hideB, grain: 0 });
    // tee bars: a flat outside, a slim web inside
    const vert = (m: number, k: number): void => {
      slab(p, f, m - (b * k) / 2, m + (b * k) / 2, r[1], r[3], zc + back, zc + half * 0.62, { hide: hideB | PY | NY, grain: 1 });
      slab(p, f, m - 0.004 * k, m + 0.004 * k, r[1], r[3], zc + half * 0.62, zc + half + 0.006, { hide: NZ | PY | NY, grain: 1, bevel: 0.0015 });
    };
    const hori = (m: number, k: number): void => {
      slab(p, f, r[0], r[2], m - (b * k) / 2, m + (b * k) / 2, zc + back, zc + half * 0.6, { hide: hideB | PX | NX, grain: 0 });
      slab(p, f, r[0], r[2], m - 0.004 * k, m + 0.004 * k, zc + half * 0.6, zc + half + 0.0055, { hide: NZ | PX | NX, grain: 0, bevel: 0.0015 });
    };
    for (let i = 1; i < cols; i++) vert(r[0] + (W * i) / cols, cols % 2 === 0 && i === cols / 2 && cols > 3 ? 1.6 : 1);
    for (let j = 1; j < rows; j++) hori(r[1] + (H * j) / rows, 1);
    if (d.transom !== undefined) hori(d.transom, 1.7);
    const zg = zc + (h.fake ? 0.004 : t / 2 + 0.003);
    const band = (q: Vec2 | undefined, make: (y0: number, y1: number) => void): void => {
      if (!q) return;
      const y0 = Math.max(q[0], r[1] + edge), y1 = Math.min(q[1], r[3] - edge);
      if (y1 > y0) make(y0, y1);
    };
    band(d.frost, (y0, y1) => flat(c.sink.pen('frost', { rgb: [0.82, 0.86, 0.86] }), f, rect(r[0] + edge, y0, r[2] - edge, y1), [], zg));
    band(d.reeded, (y0, y1) => {
      const n = Math.max(4, Math.round((W - 2 * edge) / 0.032));
      const w = (W - 2 * edge) / n;
      const prof = slatProfile('round', w, 0.011);
      const q = c.sink.pen('frost', { rgb: [0.66, 0.74, 0.72] });
      for (let i = 0; i < n; i++) stick(q, f, prof, r[0] + edge + (i + 0.5) * w, y0, y1, false, zg, false);
    });
    if (d.tints?.length) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const t = d.tints[(i * 7 + j * 5 + i * j) % d.tints.length];
      if (t) flat(c.sink.pen('stain', { rgb: rgbOf(t) }), f, rect(r[0] + (W * i) / cols, r[1] + (H * j) / rows, r[0] + (W * (i + 1)) / cols, r[1] + (H * (j + 1)) / rows), [], zg);
    }
  }
}

// ───────────────────────────── grilles ─────────────────────────────

export function grille(c: ArchCtx, d: Def<'grille'>): void {
  const F = c.face(d.box, d.wall);
  const { x, y } = extent(F, d);
  const p = c.pen(d.mat);
  const z = d.z ?? 0.018;
  const f = moved(F.f, 0, 0, z);
  const [x0, x1] = x, [y0, y1] = y;
  const style = d.style ?? 'bars';
  const e = 0.03, t = 0.006;
  // flat frame with a rail at a third from the top
  for (const [a, b, u, v] of [[x0, x1, y0, y0 + e], [x0, x1, y1 - e, y1], [x0, x0 + e, y0 + e, y1 - e], [x1 - e, x1, y0 + e, y1 - e]]) slab(p, f, a, b, u, v, -t, t, { bevel: 0.0015 });
  const H = y1 - y0;
  if (style === 'lattice') {
    const pitch = d.pitch ?? 0.12;
    const w = x1 - x0 - 2 * e, h = H - 2 * e;
    for (const s of [1, -1]) for (let q = -h; q < w; q += pitch) {
      // diagonal flats, cut at the frame
      let a: V2 = [q, 0], b: V2 = [q + h, h];
      if (a[0] < 0) a = [0, -q];
      if (b[0] > w) b = [w, w - q];
      if (b[0] - a[0] < 0.01) continue;
      const m = (v: V2): V2 => [s > 0 ? x0 + e + v[0] : x1 - e - v[0], y0 + e + v[1]];
      const A = m(a), B = m(b);
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const g = turned(moved(f, A[0], A[1], 0), (Math.atan2(B[1] - A[1], B[0] - A[0]) * 180) / Math.PI);
      slab(p, g, 0, L, -0.006, 0.006, s > 0 ? 0 : -0.003, s > 0 ? 0.003 : 0, { hide: PX | NX, bevel: 0.0008 });
    }
    return;
  }
  const pitch0 = d.pitch ?? 0.11;
  const n = Math.max(1, Math.round((x1 - x0 - 2 * e) / pitch0));
  const pitch = (x1 - x0 - 2 * e) / n;
  const rail = y1 - Math.min(0.34, H * 0.3);
  if (H > 0.7) slab(p, f, x0 + e, x1 - e, rail - 0.01, rail + 0.01, -t, t, { hide: PX | NX, bevel: 0.0015 });
  for (let i = 0; i <= n; i++) {
    const m = x0 + e + i * pitch;
    if (i > 0 && i < n) {
      rod(p, at(f, m, y0 + e, 0), at(f, m, y1 - e, 0), 0.006, 8);
      const g: Fr = { o: at(f, m, y0 + H * 0.28, 0), u: f.w, v: f.u, w: f.v, flip: f.flip };
      lathe(p, g, [[0.006, -0.018], [0.0095, -0.014], [0.0125, 0], [0.0095, 0.014], [0.006, 0.018]], 10);
    }
    if (style === 'deco' && i < n && H > 0.7) {
      // a ring in every bay of the band
      const r = Math.min(pitch, y1 - e - rail) * 0.44;
      const o = at(f, m + pitch / 2, (rail + y1 - e) / 2, 0);
      const path: V3[] = [];
      for (let k = 0; k < 18; k++) path.push(at({ ...f, o }, r * Math.cos((k / 18) * Math.PI * 2), r * Math.sin((k / 18) * Math.PI * 2), 0));
      sweep(p, path, f.w, profile([[0.004, -0.004], [0.004, 0.004], [-0.004, 0.004], [-0.004, -0.004]], { closed: true, bevel: 0.001 }), { closed: true, smooth: true });
    }
  }
}

// ───────────────────────────── lamps on walls ─────────────────────────────

export function wallLight(c: ArchCtx, d: Def<'wallLight'>): void {
  const F = c.face(d.box, d.wall);
  const { x } = extent(F, d);
  const w = d.w ?? { bulkhead: 0.24, batten: 1.2, washer: 0.9, picture: 0.6, globe: 0.2, updown: 0.1, strip: 1 }[d.type];
  const half = (d.vertical ? 0.06 : w / 2) + 0.01;
  const spots = d.at ? d.at.map((s) => F.x(s)) : rhythm(F, x, d.every ?? 2.4, half, [d.h - 0.12, d.h + 0.12], 0.05);
  for (const m of spots) {
    lamp(c, F, m, d, w);
    c.claims.walls.push(c.aabb(F, [m - half - 0.03, d.h - 0.2, m + half + 0.03, d.h + 0.2], 0.2, 0.005));
  }
}

function lamp(c: ArchCtx, F: Face, m: number, d: Def<'wallLight'>, w: number): void {
  const base = moved(F.f, m, d.h, 0);
  const f = d.vertical ? turned(base, 90) : base;
  const g = d.glow ?? {};
  const col = g.color ?? '#ffdcae';
  const { u, v, w: n } = f;
  const k = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
  switch (d.type) {
    case 'bulkhead': {
      // oval casting, glass and guard; 9 cm deep: hang it above 2.4 m or behind something
      const p = c.pen(d.mat ?? 'paint#3a4042');
      const A = w / 2, B = w * 0.32;
      const o = arc(0, 0, A, 0, 360, 20, B).slice(0, -1);
      plate(p, f, o, [], 0, 0.028, { bevel: 0.006, round: true });
      const lens = c.glow(g, 5.5, '#ffd9a6');
      const rows = [0, 0.4, 0.75, 1];
      let prev: number[] | null = null;
      for (const t of rows) {
        const s = Math.cos((t * Math.PI) / 2) * 0.78, z = 0.028 + 0.048 * Math.sin((t * Math.PI) / 2);
        const row = o.map((q) => lens.put(f, q[0] * s, q[1] * s, z, q[0] / A, q[1] / B, 0.4 + t, 0, 0));
        if (prev) for (let i = 0; i < o.length; i++) lens.quad(prev[i], prev[(i + 1) % o.length], row[(i + 1) % o.length], row[i]);
        prev = row;
      }
      for (const q of [-0.5, 0, 0.5]) tube(p, [at(f, A * q, -B * 0.92, 0.026), at(f, A * q, -B * 0.7, 0.082), at(f, A * q, B * 0.7, 0.082), at(f, A * q, B * 0.92, 0.026)], 0.004, { n: 6, bend: 0.03, steps: 3 });
      tube(p, [at(f, -A * 0.92, 0, 0.026), at(f, -A * 0.74, 0, 0.084), at(f, A * 0.74, 0, 0.084), at(f, A * 0.92, 0, 0.026)], 0.004, { n: 6, bend: 0.03, steps: 3 });
      c.emit(at(f, 0, 0, 0.088), k(u, A * 0.7), k(v, B * 0.7), g.flux ?? 5, col);
      break;
    }
    case 'batten': {
      const p = c.pen(d.mat ?? 'paint#e9e7e0');
      slab(p, f, -w / 2, w / 2, -0.03, 0.03, 0, 0.03, { hide: NZ, grain: 0 });
      for (const s of [-1, 1]) slab(p, f, s * (w / 2) - (s > 0 ? 0.03 : 0), s * (w / 2) + (s > 0 ? 0 : 0.03), -0.022, 0.022, 0.03, 0.082, { grain: 2 });
      rod(c.glow(g, 7, '#fff2de'), at(f, -w / 2 + 0.03, 0, 0.06), at(f, w / 2 - 0.03, 0, 0.06), 0.013, 10);
      c.emit(at(f, 0, 0, 0.075), k(u, w / 2 - 0.04), k(v, 0.013), g.flux ?? 9 * w, g.color ?? '#fff2de');
      break;
    }
    case 'washer': {
      // slim bracket lamp that throws its light back on the wall below and above
      const p = c.pen(d.mat ?? 'brass');
      for (const s of [-0.36, 0.36]) rod(p, at(f, w * s, 0, 0), at(f, w * s, 0.03, 0.16), 0.007, 8);
      slab(p, f, -w / 2, w / 2, 0.02, 0.042, 0.13, 0.19, { grain: 0, bevel: 0.004 });
      slab(c.glow(g, 6), f, -w / 2 + 0.02, w / 2 - 0.02, 0.016, 0.02, 0.138, 0.182, { bevel: 0, hide: PY, whole: true });
      c.emit(at(f, 0, 0.012, 0.16), k(u, w / 2 - 0.02), k([-n[0] * 0.02 + v[0] * 0.012, -n[1] * 0.02 + v[1] * 0.012, -n[2] * 0.02 + v[2] * 0.012], -1), g.flux ?? 4 * w, col);
      break;
    }
    case 'picture': {
      const p = c.pen(d.mat ?? 'brass');
      lathe(p, moved(f, 0, 0, 0), [[0.03, 0], [0.03, 0.008], [0.012, 0.014], [0, 0.015]], 16);
      tube(p, [at(f, 0, 0, 0.01), at(f, 0, 0.012, 0.09), at(f, 0, 0.05, 0.13), at(f, 0, 0.035, 0.17)], 0.006, { n: 8, bend: 0.05 });
      // half-round trough
      const r = 0.024;
      const prof: Profile = profile(arc(0, 0, r, -20, 200, 8), { bevel: 0, smooth: 60 });
      const q = moved(f, 0, 0.03, 0.17);
      stick(p, { o: q.o, u: q.v, v: q.u, w: q.w, flip: !q.flip }, prof.map((e) => ({ ...e, x: e.y, y: -e.x, nx: e.ny, ny: -e.nx })), 0, -w / 2, w / 2);
      rod(c.glow(g, 6), at(f, -w / 2 + 0.02, 0.026, 0.168), at(f, w / 2 - 0.02, 0.026, 0.168), 0.009, 8);
      c.emit(at(f, 0, 0.004, 0.164), k(u, w / 2 - 0.02), k([-n[0] * 0.014 + v[0] * 0.01, -n[1] * 0.014 + v[1] * 0.01, -n[2] * 0.014 + v[2] * 0.01], -1), g.flux ?? 3.4 * w, col);
      break;
    }
    case 'globe': {
      const p = c.pen(d.mat ?? 'brass');
      const r = w / 2;
      lathe(p, f, [[0.05, 0], [0.05, 0.01], [0.02, 0.018], [0, 0.02]], 18);
      tube(p, [at(f, 0, 0, 0.012), at(f, 0, 0, r + 0.05), at(f, 0, 0.055, r + 0.05)], 0.008, { n: 8, bend: 0.03 });
      const o = moved(f, 0, 0.06 + r, r + 0.05);
      lathe(p, { o: moved(f, 0, 0.05, r + 0.05).o, u: f.u, v: f.w, w: f.v, flip: !f.flip }, [[0.02, 0], [r * 0.5, 0.012], [r * 0.52, 0.03]], 16);
      ball(c.glow(g, 4.5), o, r, 18);
      c.emit(moved(o, 0, 0, r * 1.02).o, k(u, r * 0.6), k(v, r * 0.6), (g.flux ?? 6) * 0.6, col);
      c.emit(moved(o, 0, -r * 1.02, 0).o, k(u, r * 0.6), k(n, r * 0.6), (g.flux ?? 6) * 0.4, col);
      break;
    }
    case 'updown': {
      const p = c.pen(d.mat ?? 'metal#6d6a66');
      const h = 0.13;
      slab(p, f, -w / 2, w / 2, -h, h, 0.008, 0.07, { grain: 1, bevel: 0.004 });
      for (const s of [-1, 1]) {
        slab(c.glow(g, 8), f, -w / 2 + 0.012, w / 2 - 0.012, s * h - 0.001 * (s > 0 ? 0 : 1), s * h + 0.001 * (s > 0 ? 1 : 0), 0.02, 0.058, { bevel: 0, whole: true });
        // s > 0 shines up (w × u = v), s < 0 down
        c.emit(at(f, 0, s * (h + 0.004), 0.04), s > 0 ? k(n, 0.016) : k(u, 0.03), s > 0 ? k(u, 0.03) : k(n, 0.016), (g.flux ?? 6) / 2, col);
      }
      break;
    }
    case 'strip': {
      const p = c.pen(d.mat ?? 'metal');
      slab(p, f, -w / 2, w / 2, -0.012, 0.012, 0, 0.012, { hide: NZ, grain: 0 });
      slab(c.glow(g, 6), f, -w / 2 + 0.004, w / 2 - 0.004, -0.008, 0.008, 0.012, 0.0145, { hide: NZ, bevel: 0, whole: true });
      c.emit(at(f, 0, 0, 0.016), k(u, w / 2 - 0.004), k(v, 0.008), g.flux ?? 5 * w, col);
      break;
    }
  }
}


