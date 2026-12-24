/** Lamps under a ceiling: pendants, tracks with spots; luminous strips in any surface. */
import { ArchCtx, vec, type Def } from './ctx';
import { add, along, arc, at, ball, circle, cross, dot, flat, frame, lathe, moved, mul, norm, NX, NY, NZ, profile, PX, PY, PZ, random, rod, slab, sub, sweep, type Fr, type Pen, type V2, type V3 } from './mesh';
import type { R4 } from './surface';

const X: V3 = [1, 0, 0], Z: V3 = [0, 0, 1];

export function pendants(c: ArchCtx, d: Def<'pendants'>): void {
  d.at.forEach((p, i) => pendant(c, d, p, i));
}

function pendant(c: ArchCtx, d: Def<'pendants'>, [px, pz]: readonly [number, number] | V2, idx: number): void {
  const top = d.box[4];
  const g = d.glow ?? {};
  const col = g.color ?? '#ffdcae';
  const size = d.size ?? { linear: 1.5, ring: 1.4, globe: 0.3, cluster: 0.26, dome: 0.5, cylinder: 0.12, cone: 0.36, disc: 0.6, sputnik: 0.9 }[d.type];
  const drop = d.drop ?? { linear: 0.6, ring: 0.6, globe: 0.6, cluster: 0.55, dome: 0.6, cylinder: 0.5, cone: 0.6, disc: 0.45, sputnik: 0.6 }[d.type];
  const body = c.pen(d.mat ?? (d.type === 'dome' || d.type === 'linear' || d.type === 'cylinder' ? 'paint#1d1e20' : 'brass'));
  const cord = c.pen(d.cord ?? 'rubber#18181a');
  const y = top - drop;
  /** Frame at the lower edge of the lamp, w up. */
  const f = frame([px, y, pz], X, [0, 0, -1], [0, 1, 0]);
  const rose = (x: number, z: number, r = 0.05): void => lathe(body, frame([x, top, z], X, Z, [0, -1, 0]), [[r, 0], [r, 0.012], [r * 0.5, 0.026], [0, 0.028]], 18);
  const down = (o: V3, a: V3, b: V3, flux: number): void => c.emit(o, a, b, flux, col); // a × b must point down: X × Z = −Y
  switch (d.type) {
    case 'linear': {
      const L = size, w = 0.06, h = 0.075;
      const t = d.along === 'z' ? Z : X, s = d.along === 'z' ? X : Z;
      const q: Fr = frame([px, y, pz], t, s, [0, 1, 0]);
      slab(body, q, -L / 2, L / 2, -w / 2, w / 2, 0.006, h, { grain: 0, bevel: 0.003 });
      slab(c.glow(g, 6.5, '#ffeed8'), q, -L / 2 + 0.006, L / 2 - 0.006, -w / 2 + 0.006, w / 2 - 0.006, 0, 0.006, { bevel: 0, hide: PZ, whole: true });
      for (const e of [-0.36, 0.36]) {
        rod(cord, at(q, e * L, 0, h), at(q, e * L, 0, drop), 0.0018, 5);
        lathe(body, moved(q, e * L, 0, h), [[0.012, 0], [0.012, 0.01], [0, 0.012]], 8);
        rose(...xz(at(q, e * L, 0, 0)), 0.03);
      }
      const n = Math.max(1, Math.round(L / 1.2));
      for (let i = 0; i < n; i++) {
        const o = at(q, -L / 2 + ((i + 0.5) * L) / n, 0, -0.004);
        down(o, mul(d.along === 'z' ? s : t, d.along === 'z' ? w / 2 - 0.006 : (L / n) * 0.49), mul(d.along === 'z' ? t : s, d.along === 'z' ? (L / n) * 0.49 : w / 2 - 0.006), ((g.flux ?? 9) * L) / n);
      }
      // a little light on the ceiling
      c.emit(at(q, 0, 0, h + 0.01), mul(Z, d.along === 'z' ? L * 0.45 : 0.02), mul(X, d.along === 'z' ? 0.02 : L * 0.45), (g.flux ?? 9) * L * 0.16, col);
      break;
    }
    case 'ring': {
      const R = size / 2, w = 0.05, h = 0.06;
      const n = Math.max(40, Math.round(R * 60));
      const path = circle(0, 0, R, n).reverse().map((q) => at(f, q[0], q[1], 0)); // x of the profile points inwards
      sweep(body, path, f.w, profile([[w / 2, 0.006], [w / 2, h], [-w / 2, h], [-w / 2, 0.006]], { bevel: 0.003 }), { closed: true, smooth: true });
      sweep(c.glow(g, 6.5, '#ffeed8'), path, f.w, profile([[-w / 2 + 0.004, 0.006], [-w / 2 + 0.004, 0], [w / 2 - 0.004, 0], [w / 2 - 0.004, 0.006]], { bevel: 0 }), { closed: true, smooth: true });
      const hub: V3 = [px, y + Math.min(drop * 0.8, R * 0.9), pz];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        rod(cord, at(f, R * Math.cos(a), R * Math.sin(a), h), hub, 0.0018, 5);
      }
      rod(cord, hub, [px, top, pz], 0.0025, 6);
      lathe(body, moved(f, 0, 0, hub[1] - y - 0.02), [[0, 0], [0.02, 0.004], [0.02, 0.05], [0, 0.055]].reverse() as V2[], 12);
      rose(px, pz, 0.07);
      const k = 16;
      for (let i = 0; i < k; i++) {
        const a = ((i + 0.5) / k) * Math.PI * 2;
        const t: V3 = at({ ...f, o: [0, 0, 0] }, -Math.sin(a), Math.cos(a), 0), r: V3 = at({ ...f, o: [0, 0, 0] }, Math.cos(a), Math.sin(a), 0);
        // r × t = up in this frame: t × r shines down
        c.emit(at(f, R * Math.cos(a), R * Math.sin(a), -0.004), mul(t, (Math.PI * R) / k), mul(r, w / 2 - 0.004), ((g.flux ?? 30) * size) / 1.4 / k, col);
      }
      break;
    }
    case 'globe':
      globe(c, body, cord, f, size / 2, drop, g, g.flux ?? 12, col);
      rose(px, pz);
      break;
    case 'cluster': {
      // globes at different heights from one rose, never touching
      const n = d.n ?? 7;
      const rnd = random(d.seed ?? `cluster${c.n}.${idx}`);
      const done: Array<[number, number, number, number]> = [];
      const reach = size * (1.1 + n * 0.12);
      for (let i = 0; i < n; i++) {
        for (let t = 0; t < 40; t++) {
          const r = (size / 2) * (0.62 + 0.5 * rnd());
          const a = i * 2.39996 + rnd() * 0.5, q = reach * Math.sqrt((i + 0.3) / n);
          const x = q * Math.cos(a), yy = q * Math.sin(a), z = rnd() * Math.max(0, drop - 2 * r - 0.12);
          if (done.some((o) => Math.hypot(o[0] - x, o[1] - yy, o[2] - z) < o[3] + r + 0.03)) continue;
          done.push([x, yy, z, r]);
          globe(c, body, cord, moved(f, x, yy, z), r, drop - z, g, ((g.flux ?? 26) * r * r) / (n * size * size * 0.2), col);
          rose(...xz(at(f, x, yy, 0)), 0.035);
          break;
        }
      }
      break;
    }
    case 'dome': {
      const R = size / 2, h = size * 0.42;
      const shell: V2[] = arc(0, 0, R, 2, 84, 9, h);
      lathe(body, f, shell, 32, { bevel: 0, smooth: 60 });
      // white enamel a hand's breadth from the bulb: it shines by itself (no light of its own in the bake), or its few vertices show
      lathe(c.glow({ ...g, look: 0.8 }, 0.8, '#ffe9c6', 'enamel'), f, shell.map(([x, z]): V2 => [Math.max(0, x - 0.006 - 0.012 * (z / h)), z - 0.004 - 0.016 * (z / h)]).reverse(), 32, { bevel: 0, smooth: 60 });
      lathe(body, f, [[R - 0.006, 0.004], [R + 0.003, 0], [R + 0.003, 0.012]], 32);
      lathe(body, moved(f, 0, 0, h - 0.004), [[0.045, 0], [0.04, 0.05], [0.018, 0.075], [0, 0.078]], 18);
      ball(c.glow(g, 8, '#ffe0b0'), moved(f, 0, 0, h * 0.45), R * 0.22, 14);
      rod(cord, at(f, 0, 0, h + 0.07), [px, top, pz], 0.003, 6);
      rose(px, pz);
      down(at(f, 0, 0, h * 0.2), mul(X, R * 0.45), mul(Z, R * 0.45), g.flux ?? 13);
      break;
    }
    case 'cone': {
      const R = size / 2, h = size * 0.95;
      lathe(body, f, [[R, 0], [R * 0.16, h], [0, h + 0.004]], 28, { smooth: 20 });
      lathe(c.pen('brass#e7c793'), f, [[R * 0.13, h - 0.01], [R - 0.004, 0.002]], 28, { bevel: 0 });
      ball(c.glow(g, 8, '#ffe0b0'), moved(f, 0, 0, h * 0.35), R * 0.26, 12);
      rod(cord, at(f, 0, 0, h), [px, top, pz], 0.003, 6);
      rose(px, pz);
      down(at(f, 0, 0, h * 0.12), mul(X, R * 0.6), mul(Z, R * 0.6), g.flux ?? 9);
      break;
    }
    case 'cylinder': {
      const R = size / 2, h = size * 2.6;
      lathe(body, f, [[R - 0.012, 0.03], [R - 0.01, 0], [R, 0], [R, h], [0, h + 0.002]], 24);
      lathe(c.glow(g, 9, '#ffe6c2'), moved(f, 0, 0, 0.028), [[0, 0], [R - 0.012, 0]], 20, { bevel: 0 });
      rod(cord, at(f, 0, 0, h), [px, top, pz], 0.003, 6);
      rose(px, pz, 0.04);
      down(at(f, 0, 0, 0.024), mul(X, R * 0.6), mul(Z, R * 0.6), g.flux ?? 9);
      break;
    }
    case 'disc': {
      // opal drum with a dark band
      const R = size / 2, h = 0.1;
      const n = Math.max(32, Math.round(R * 80));
      lathe(body, f, [[R - 0.012, 0.006], [R - 0.01, 0], [R, 0], [R, h], [R - 0.02, h]], n);
      lathe(c.glow(g, 4, '#ffedd2'), moved(f, 0, 0, 0.007), [[0, 0], [R - 0.011, 0]], n, { bevel: 0 });
      lathe(body, moved(f, 0, 0, h - 0.002), [[R - 0.02, 0], [0, 0.002]], n);
      for (let i = 0; i < 3; i++) rod(cord, at(f, R * 0.7 * Math.cos(i * 2.0944), R * 0.7 * Math.sin(i * 2.0944), h), [px, top - 0.02, pz], 0.0016, 5);
      rose(px, pz);
      down(at(f, 0, 0, 0.001), mul(X, R * 0.85), mul(Z, R * 0.85), g.flux ?? 60 * size * size);
      break;
    }
    case 'sputnik': {
      const R = size / 2;
      const o = moved(f, 0, 0, R);
      ball(body, o, size * 0.1, 18);
      const n = d.n ?? 18;
      const lamp = c.glow(g, 6, '#ffe4bd');
      for (let i = 0; i < n; i++) {
        const z = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - z * z), a = i * 2.39996;
        const v: V3 = [r * Math.cos(a), z, r * Math.sin(a)];
        const L = R * (0.72 + 0.28 * (((i * 7) % 5) / 4)) - 0.045;
        rod(body, o.o, add(o.o, v, L), 0.0045, 6);
        const b = along(add(o.o, v, L + 0.02), v);
        lathe(body, moved(b, 0, 0, -0.045), [[0, 0], [0.012, 0.002], [0.017, 0.035], [0, 0.036]].reverse() as V2[], 10);
        ball(lamp, b, 0.034, 10);
      }
      rod(body, at(o, 0, 0, size * 0.09), [px, top, pz], 0.008, 10);
      rose(px, pz, 0.07);
      const F = g.flux ?? 24;
      down([px, y + R - size * 0.3, pz], mul(X, R * 0.4), mul(Z, R * 0.4), F * 0.6);
      c.emit([px, y + R + size * 0.3, pz], mul(Z, R * 0.4), mul(X, R * 0.4), F * 0.4, col);
      break;
    }
  }
}
const xz = (p: V3): [number, number] => [p[0], p[2]];
const smooth = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

function globe(c: ArchCtx, body: Pen, cord: Pen, f: Fr, r: number, drop: number, g: { look?: number; color?: string; flux?: number }, flux: number, col: string): void {
  const o = moved(f, 0, 0, r);
  // opal glass around one lamp: the belly shines, towards the neck it gets darker, so that the ball reads as a ball
  const glass = c.glow(g, 2.8, '#ffe9c9');
  const { pos, col: tint } = glass.b;
  const first = pos.length;
  const n = Math.max(20, Math.min(32, Math.round(r * 170)));
  lathe(glass, o, arc(0, 0, r, -90, 78, Math.round(n * 0.45)).map(([x, z]): V2 => [Math.max(0, x), z]), n, { bevel: 0, smooth: 60 });
  for (let i = first; i < pos.length; i += 3) {
    const h = dot(sub([pos[i], pos[i + 1], pos[i + 2]], o.o), o.w) / r; // −1 at the bottom, 1 at the neck
    const k = 1.12 - 0.62 * smooth((h + 0.55) / 1.5);
    for (let j = i; j < i + 3; j++) tint[j] *= k;
  }
  lathe(body, moved(f, 0, 0, 2 * r - r * 0.06), [[r * 0.3, 0], [r * 0.3, r * 0.12], [r * 0.12, r * 0.3], [0, r * 0.32]], 16);
  rod(cord, at(f, 0, 0, 2 * r + r * 0.2), at(f, 0, 0, drop), 0.0028, 6);
  // six sides, more of it down
  const ax: Array<[V3, number]> = [[[0, 0, -1], 0.34], [[0, 0, 1], 0.14], [[1, 0, 0], 0.13], [[-1, 0, 0], 0.13], [[0, 1, 0], 0.13], [[0, -1, 0], 0.13]];
  const w = { ...o, o: [0, 0, 0] as V3 };
  for (const [n, k] of ax) {
    const nn = norm(at(w, n[0], n[1], n[2]));
    const q = along([0, 0, 0], nn);
    c.emit(add(o.o, nn, r * 1.03), mul(q.u, r * 0.55), mul(q.v, r * 0.55), flux * k, col);
  }
}

// ───────────────────────────── track ─────────────────────────────

export function track(c: ArchCtx, d: Def<'track'>): void {
  const top = d.box[4];
  const drop = d.drop ?? 0.04;
  const p = c.pen(d.mat ?? 'paint#17181a');
  const A: V3 = [d.from[0], top - drop, d.from[1]], B: V3 = [d.to[0], top - drop, d.to[1]];
  const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
  const t = norm(sub(B, A));
  const s = norm(cross([0, 1, 0], t));
  const f = frame(A, t, s, cross(t, s));
  slab(p, f, 0, L, -0.018, 0.018, -0.017, 0.017, { grain: 0, bevel: 0.002 });
  if (drop > 0.05) for (let x = 0.3; x < L; x += 1.5) rod(p, at(f, x, 0, 0.012), [at(f, x, 0, 0)[0], top, at(f, x, 0, 0)[2]], 0.004, 6);
  const g = d.glow ?? {};
  const n = d.aim.length;
  const lens = c.glow(g, 14, '#ffeeda');
  for (let i = 0; i < n; i++) {
    const o = spotPosition(d, i);
    const m: V3 = [o[0], A[1], o[2]];
    const dir = norm(sub(vec(d.aim[i]), o));
    slab(p, { ...f, o: m }, -0.06, 0.06, -0.016, 0.016, -0.045, -0.018, { bevel: 0.002 });
    rod(p, [m[0], m[1] - 0.04, m[2]], o, 0.007, 8);
    const h = along(add(o, dir, -0.05), dir);
    lathe(p, h, [[0, -0.05], [0.026, -0.046], [0.04, -0.02], [0.04, 0.11], [0.034, 0.11], [0.032, 0.09]].reverse() as V2[], 18);
    lathe(p, h, [[0.032, 0.09], [0.034, 0.11]], 18, { bevel: 0 });
    flat(lens, h, circle(0, 0, 0.032, 16), [], 0.086);
  }
}

/** Where the lamp of spot `i` of a track hangs (used for the cones too). */
export function spotPosition(d: Pick<Def<'track'>, 'box' | 'from' | 'to' | 'aim' | 'drop'>, i: number): V3 {
  const k = (i + 0.5) / d.aim.length;
  const y = d.box[4] - (d.drop ?? 0.04) - 0.13;
  return [d.from[0] + (d.to[0] - d.from[0]) * k, y, d.from[1] + (d.to[1] - d.from[1]) * k];
}

// ───────────────────────────── strips ─────────────────────────────

export function strip(c: ArchCtx, d: Def<'strip'>): void {
  const F = c.face(d.box, d.on);
  const f = F.f;
  const w = d.w ?? (d.on === 'floor' ? 0.03 : 0.06);
  const g = d.glow ?? {};
  const wall = d.on !== 'floor' && d.on !== 'ceiling';
  const rimPen = c.pen(d.mat ?? (d.on === 'floor' ? 'metal' : 'paint#d9d9d4'));
  for (const l of d.lines) {
    // world → local: walls take (along, height), floor and ceiling (x, z)
    const P = (a: number, b: number): V2 => (wall ? [F.x(a), b] : (F.local([a, 0, b]).slice(0, 2) as V2));
    const a = P(l[0], l[1]), b = P(l[2], l[3]);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.01) continue;
    const t: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const q: Fr = { o: at(f, a[0], a[1], 0), u: vecOf(f, t[0], t[1]), v: vecOf(f, -t[1], t[0]), w: f.w, flip: f.flip };
    const e = Math.min(0.012, w * 0.25);
    // under a ceiling with a relief (deck, slats) it is a shallow trough that reaches down to it
    const z = d.on === 'floor' ? 0.004 : d.h ?? 0.008;
    for (const s of [-1, 1]) slab(rimPen, q, 0, L, s > 0 ? w / 2 : -w / 2 - e, s > 0 ? w / 2 + e : -w / 2, 0, z, { hide: NZ, grain: 0, bevel: 0.001 });
    slab(c.glow(g, d.on === 'floor' ? 3 : 6), q, 0, L, -w / 2, w / 2, 0, z > 0.02 ? z - 0.012 : z * 0.7, { hide: NZ | PX | NX, bevel: 0, whole: true });
    if (w > 0.2) {
      // wide ones have a diffuser in fields
      const m = Math.max(1, Math.round(L / 1.2));
      for (let i = 0; i <= m; i++) slab(rimPen, q, Math.max(0, (L * i) / m - 0.01), Math.min(L, (L * i) / m + 0.01), -w / 2, w / 2, 0, z, { hide: NZ | PY | NY, grain: 1, bevel: 0.001 });
    }
    const n = Math.max(1, Math.round(L / 1.5));
    for (let i = 0; i < n; i++) {
      const A = mul(q.u, (L / n) * 0.495), B = mul(q.v, w / 2);
      const o = at(q, ((i + 0.5) * L) / n, 0, z + 0.003);
      const flux = ((g.flux ?? (d.on === 'floor' ? 2 : 6)) * L) / n;
      if (f.flip) c.emit(o, B, A, flux, g.color);
      else c.emit(o, A, B, flux, g.color);
    }
    const r: R4 = [Math.min(a[0], b[0]) - w, Math.min(a[1], b[1]) - w, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w];
    if (wall) c.claims.walls.push(c.aabb(F, r, 0.03, 0.01));
    if (d.on === 'ceiling') c.claims.ceilings.push(c.aabb(F, r, 0.03, 0.02));
  }
}
const vecOf = (f: Fr, x: number, y: number): V3 => [f.u[0] * x + f.v[0] * y, f.u[1] * x + f.v[1] * y, f.u[2] * x + f.v[2] * y];
