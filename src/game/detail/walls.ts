/**
 * Wall dressing: duplex outlets + data ports near the floor, light switches beside doorways,
 * thermostats, twin-head emergency lights over doors, stainless corner guards on exposed outer
 * corners and columns, a crisp shadow gap where walls meet the ceiling and a fine metal cap on the
 * skirting. Every fixture is tested against solids, decor, gameplay keep-out zones and the frames.
 */
import { type AABB, type Axis, type Solid, type WallPiece, isHostWall, wallBox, wallPieceOf } from './analyze';
import { F, faceFrame, type Frame } from './batch';
import { cylinder, taken, type Ctx } from './ctx';

interface Face {
  w: WallPiece;
  axis: Axis;
  /** +1 / −1: outward normal sign across the wall. */
  n: number;
  /** Coordinate of the face plane. */
  fc: number;
}

const toWorld = (axis: Axis, s: number, y: number, c: number): [number, number, number] => (axis === 'x' ? [s, y, c] : [c, y, s]);

/** Fixture footprint on a face: along [s - hw, s + hw], height [y - hh, y + hh], depth d out of the face. */
function fixtureBox(f: Face, s: number, y: number, hw: number, hh: number, d: number): AABB {
  const c0 = f.fc, c1 = f.fc + f.n * d;
  return wallBox(f.axis, s - hw, s + hw, y - hh, y + hh, Math.min(c0, c1), Math.max(c0, c1));
}

/** Frame on the face at (s, y): u along the wall, v up, w out of the wall. */
function frameAt(f: Face, s: number, y: number): Frame {
  return faceFrame(f.axis, f.n, toWorld(f.axis, s, y, f.fc));
}

/** Allow the host wall (and coplanar pieces of the same wall line) to touch fixtures. */
function hostAllow(f: Face): (s: Solid) => boolean {
  return (s) => {
    if (s === f.w.s) return true;
    if (s.mat === 'trim') return true;
    const w = wallPieceOf(s);
    return !!w && w.axis === f.axis && Math.abs(w.c - f.w.c) < 0.02 && Math.abs(w.t - f.w.t) < 0.02;
  };
}

/** The floor in front of the face at s (local storey), or null. */
function floorAt(ctx: Ctx, f: Face, s: number): number | null {
  const [x, , z] = toWorld(f.axis, s, 0, f.fc + f.n * 0.3);
  const fy = ctx.a.floorBelow(x, z, f.w.y1 - 1.9, f.w.y0 - 0.4);
  if (fy === null) return null;
  // the face must actually be in front of open space there
  if (ctx.a.solidAt(x, fy + 1.0, z, (o) => o.visible && o.mat !== 'glass')) return null;
  return fy;
}

/** Point behind the fixture really is this wall (not a gap / another surface). */
function backedByWall(ctx: Ctx, f: Face, s: number, y: number): boolean {
  const [x, yy, z] = toWorld(f.axis, s, y, f.fc - f.n * 0.01);
  const hit = ctx.a.solidAt(x, yy, z, (o) => o.visible);
  return !!hit && (hit === f.w.s || hostAllow(f)(hit));
}

function tryPlace(ctx: Ctx, f: Face, s: number, y: number, hw: number, hh: number, d: number, margin = 0.05): boolean {
  const box = fixtureBox(f, s, y, hw + margin, hh + margin, d + 0.06);
  if (!ctx.free(box, hostAllow(f))) return false;
  if (!backedByWall(ctx, f, s - hw, y) || !backedByWall(ctx, f, s + hw, y)) return false;
  ctx.mark(fixtureBox(f, s, y, hw, hh, d), 'wallFixture');
  return true;
}

// ───────────────────────────── fixtures ─────────────────────────────

function outlet(ctx: Ctx, f: Face, s: number, y: number, data: boolean): void {
  const fr = frameAt(f, s, y);
  const W = ctx.k('white');
  const B = ctx.B;
  B.box(W, fr, 0, 0, 0.004, 0.072, 0.118, 0.008, F.all & ~F.nz);
  if (!ctx.q.micro) return;
  const D = ctx.k('dark');
  if (!data) {
    for (const oy of [-0.026, 0.026]) {
      B.box(W, fr, 0, oy, 0.0095, 0.038, 0.034, 0.003, F.all & ~F.nz);
      B.box(D, fr, -0.007, oy + 0.004, 0.0112, 0.0025, 0.011, 0.0008, F.pz);
      B.box(D, fr, 0.007, oy + 0.004, 0.0112, 0.0025, 0.013, 0.0008, F.pz);
      B.box(D, fr, 0, oy - 0.01, 0.0112, 0.004, 0.005, 0.0008, F.pz);
    }
  } else {
    for (const oy of [-0.026, 0.026]) B.box(D, fr, 0, oy, 0.0085, 0.017, 0.015, 0.001, F.pz);
    B.box(ctx.k('ledGreen'), fr, 0.025, 0.045, 0.0085, 0.004, 0.004, 0.001, F.pz);
  }
}

function lightSwitch(ctx: Ctx, f: Face, s: number, y: number): void {
  const fr = frameAt(f, s, y);
  const W = ctx.k('white');
  ctx.B.box(W, fr, 0, 0, 0.004, 0.08, 0.125, 0.008, F.all & ~F.nz);
  ctx.B.box(W, fr, 0, 0, 0.0105, 0.032, 0.062, 0.005, F.all & ~F.nz);
  if (ctx.q.micro) ctx.B.box(ctx.k('ledGreen'), fr, 0, -0.022, 0.0135, 0.004, 0.004, 0.001, F.pz);
}

function thermostat(ctx: Ctx, f: Face, s: number, y: number): void {
  const fr = frameAt(f, s, y);
  ctx.B.box(ctx.k('white'), fr, 0, 0, 0.012, 0.09, 0.12, 0.024, F.all & ~F.nz);
  ctx.B.box(ctx.k('screen'), fr, 0, 0.018, 0.0245, 0.056, 0.036, 0.002, F.all & ~F.nz);
  if (ctx.q.micro) {
    for (const ox of [-0.022, 0, 0.022]) ctx.B.box(ctx.k('white'), fr, ox, -0.03, 0.026, 0.014, 0.01, 0.004, F.all & ~F.nz);
  }
}

function emergencyLight(ctx: Ctx, f: Face, s: number, y: number): void {
  const fr = frameAt(f, s, y);
  const W = ctx.k('white');
  ctx.B.box(W, fr, 0, 0, 0.035, 0.3, 0.09, 0.07, F.all & ~F.nz);
  const L = ctx.k('lens');
  for (const ox of [-0.1, 0.1]) {
    // lamp head, aimed out and slightly down
    cylinder(ctx, W, fr, ox, -0.06, 0.06, 0.03, 0.03, [0, -0.5, 0.86], Math.max(8, ctx.q.seg - 2));
    cylinder(ctx, L, fr, ox, -0.068, 0.074, 0.024, 0.006, [0, -0.5, 0.86], Math.max(8, ctx.q.seg - 2));
  }
  ctx.B.box(ctx.k('ledGreen'), fr, 0, 0.01, 0.071, 0.008, 0.008, 0.002);
  ctx.count('emergency');
}

/** Stainless L-angle corner guard at a convex corner (dx, dz = outward diagonal). */
function cornerGuard(ctx: Ctx, x: number, z: number, dx: number, dz: number, y0: number, h: number): void {
  const k = ctx.k('steel');
  const leg = 0.045, th = 0.003;
  // leg along the face whose normal is ±x (runs along z, back toward the wall)
  ctx.B.aabb(k, Math.min(x, x + dx * th), y0, Math.min(z, z - dz * leg), Math.max(x, x + dx * th), y0 + h, Math.max(z, z - dz * leg));
  // leg along the face whose normal is ±z (runs along x)
  ctx.B.aabb(k, Math.min(x + dx * th, x - dx * leg), y0, Math.min(z, z + dz * th), Math.max(x + dx * th, x - dx * leg), y0 + h, Math.max(z, z + dz * th));
  ctx.count('cornerGuard');
}

// ───────────────────────────── entry ─────────────────────────────

export function buildWalls(ctx: Ctx): void {
  const a = ctx.a;
  const rng = ctx.rng.fork('walls');
  const faces: Face[] = [];
  for (const w of a.walls) {
    if (!isHostWall(w)) continue;
    for (const n of [1, -1]) if (isHostWall(w, n)) faces.push({ w, axis: w.axis, n, fc: w.c + (n * w.t) / 2 });
  }

  if (ctx.q.fixtures) {
    // ── switches beside doorways (first, so they get the best spots)
    for (const o of a.openings) {
      if (o.kind === 'window' || o.inGlass) continue;
      for (let side = 0; side < 2; side++) {
        if (!o.sides[side]) continue;
        const n = side === 0 ? 1 : -1;
        const fc = o.c + (n * o.t) / 2;
        const host = faces.find((f) => f.axis === o.axis && f.n === n && Math.abs(f.fc - fc) < 0.02 && (f.w.s1 >= o.s1 + 0.3 || f.w.s0 <= o.s0 - 0.3));
        if (!host) continue;
        const order = rng() < 0.5 ? [1, -1] : [-1, 1];
        for (const dir of order) {
          const s = dir > 0 ? o.s1 + 0.08 + 0.17 : o.s0 - 0.08 - 0.17;
          const f = faces.find((ff) => ff.axis === o.axis && ff.n === n && Math.abs(ff.fc - fc) < 0.02 && s > ff.w.s0 + 0.06 && s < ff.w.s1 - 0.06);
          if (!f) continue;
          const y = o.y0 + 1.1;
          if (!tryPlace(ctx, f, s, y, 0.045, 0.07, 0.016)) continue;
          lightSwitch(ctx, f, s, y);
          ctx.count('switch');
          break;
        }
      }
      // emergency light over doors (room side with space under the ceiling)
      if (ctx.q.extras && (o.kind === 'door' || rng() < 0.4)) {
        for (let side = 0; side < 2; side++) {
          if (!o.sides[side]) continue;
          const n = side === 0 ? 1 : -1;
          const fc = o.c + (n * o.t) / 2;
          const s = (o.s0 + o.s1) / 2;
          const y = o.y1 + 0.36;
          const [x, , z] = toWorld(o.axis, s, 0, fc + n * 0.1);
          const ceil = a.ceilingAbove(x, z, o.y1 + 0.1, o.y1 + 4);
          if (ceil !== null && ceil - (y + 0.06) < 0.12) continue;
          const lintel = a.solidAt(...toWorld(o.axis, s, y, o.c), (q) => q.visible && q.mat !== 'glass');
          if (!lintel) continue;
          const f: Face = { w: wallPieceOf(lintel) ?? { s: lintel, axis: o.axis, c: o.c, t: o.t, s0: o.s0, s1: o.s1, y0: o.y1, y1: o.y1 + 1, glass: false }, axis: o.axis, n, fc };
          if (!tryPlace(ctx, f, s, y, 0.16, 0.07, 0.11, 0.03)) continue;
          emergencyLight(ctx, f, s, y);
          if (rng() < 0.7) break;
        }
      }
    }

    // ── outlets / data ports along the base of walls, thermostats at eye level
    for (const f of faces) {
      const L = f.w.s1 - f.w.s0;
      if (L < 1.0) continue;
      const step = 3.4;
      let s = f.w.s0 + rng.range(0.6, 1.8);
      while (s < f.w.s1 - 0.5) {
        const fy = floorAt(ctx, f, s);
        if (fy !== null) {
          const y = fy + 0.3;
          if (tryPlace(ctx, f, s, y, 0.04, 0.062, 0.012)) {
            outlet(ctx, f, s, y, false);
            ctx.count('outlet');
            if (rng() < 0.45) {
              const s2 = s + (rng() < 0.5 ? 0.13 : -0.13);
              if (tryPlace(ctx, f, s2, y, 0.04, 0.062, 0.012, 0.01)) {
                outlet(ctx, f, s2, y, true);
                ctx.count('dataPort');
              }
            }
          }
        }
        s += step * rng.range(0.8, 1.25);
      }
      if (ctx.q.extras && L >= 3.5 && rng() < 0.22) {
        const st = f.w.s0 + L * rng.range(0.3, 0.7);
        const fy = floorAt(ctx, f, st);
        if (fy !== null && tryPlace(ctx, f, st, fy + 1.5, 0.05, 0.065, 0.026)) {
          thermostat(ctx, f, st, fy + 1.5);
          ctx.count('thermostat');
        }
      }
    }

    // ── corner guards: columns and free wall ends
    const done = new Set<string>();
    for (const s of a.solids) {
      if (!s.visible || s.rotated || !(s.mat === 'wall' || s.mat === 'wallAccent' || s.mat === 'concrete')) continue;
      const b = s.b;
      const sx = b.x1 - b.x0, sz = b.z1 - b.z0, sy = b.y1 - b.y0;
      if (sy < 2.0 || Math.min(sx, sz) < 0.08 || Math.max(sx, sz) > 25) continue;
      const column = sx <= 1.3 && sz <= 1.3 && Math.min(sx, sz) >= 0.2;
      if (!column && !wallPieceOf(s)) continue;
      for (const [ex, dx] of [[b.x0, -1], [b.x1, 1]] as const) {
        for (const [ez, dz] of [[b.z0, -1], [b.z1, 1]] as const) {
          const key = `${ex.toFixed(2)},${ez.toFixed(2)}`;
          if (done.has(key)) continue;
          const fy = a.floorBelow(ex + dx * 0.12, ez + dz * 0.12, b.y1 - 1.9, b.y0 - 0.4);
          if (fy === null) continue;
          const h = 0.65;
          const freeAt = (px: number, pz: number) => !a.solidAt(px, fy + h, pz, (o) => o.visible && o.mat !== 'glass');
          const e = 0.05;
          if (!freeAt(ex + dx * e, ez + dz * e) || !freeAt(ex + dx * e, ez - dz * e) || !freeAt(ex - dx * e, ez + dz * e)) continue;
          if (!freeAt(ex + dx * e, ez + dz * e) || a.solidAt(ex + dx * 0.3, fy + 1.0, ez + dz * 0.3, (o) => o.visible && o.mat !== 'glass')) continue;
          const gh = 1.25;
          const box: AABB = {
            x0: Math.min(ex, ex - dx * 0.05), x1: Math.max(ex, ex - dx * 0.05) + 0.004,
            z0: Math.min(ez, ez - dz * 0.05), z1: Math.max(ez, ez - dz * 0.05) + 0.004,
            y0: fy + 0.002, y1: fy + gh,
          };
          const probe: AABB = { x0: box.x0 - 0.04, x1: box.x1 + 0.04, y0: box.y0, y1: box.y1, z0: box.z0 - 0.04, z1: box.z1 + 0.04 };
          if (ctx.hitsPlaced(probe) || a.inZone(probe)) continue;
          if (ctx.arch && (taken(ctx.arch.columns, probe) || taken(ctx.arch.walls, probe))) continue;
          done.add(key);
          cornerGuard(ctx, ex, ez, dx, dz, fy, gh);
          ctx.mark(box, 'cornerGuard');
        }
      }
    }
  }

  if (ctx.q.extras) {
    // ── shadow gap at the wall/ceiling junction (wall pieces and lintels that meet a ceiling)
    const gapKey = ctx.k('dark');
    for (const w of a.walls) {
      if (w.glass || !(w.s.mat === 'wall' || w.s.mat === 'wallAccent' || w.s.mat === 'wood')) continue;
      for (const n of [1, -1]) {
        const fc = w.c + (n * w.t) / 2;
        const mid = (w.s0 + w.s1) / 2;
        const [x, , z] = toWorld(w.axis, mid, 0, fc + n * 0.25);
        const ceil = a.ceilingAbove(x, z, w.y1 - 0.02, w.y1 + 0.02);
        if (ceil === null) continue;
        if (a.solidAt(x, w.y1 - 0.3, z, (o) => o.visible && o.mat !== 'glass')) continue;
        if (a.floorBelow(x, z, w.y1 - 1.5, w.y1 - 16) === null) continue;
        const c1 = fc + n * 0.004;
        const b = wallBox(w.axis, w.s0, w.s1, w.y1 - 0.016, w.y1, Math.min(fc, c1), Math.max(fc, c1));
        if (ctx.arch && (taken(ctx.arch.cornice, b) || taken(ctx.arch.ceilings, b) || taken(ctx.arch.walls, b))) continue;
        const mask = w.axis === 'x' ? F.all & ~(n > 0 ? F.nz : F.pz) & ~F.py : F.all & ~(n > 0 ? F.nx : F.px) & ~F.py;
        ctx.B.aabb(gapKey, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, mask);
        ctx.count('shadowGap');
      }
    }
    // ── skirting caps
    const capKey = ctx.k('steel');
    for (const s of a.solids) {
      if (s.mat !== 'trim' || !s.visible || s.rotated || ctx.hidden?.has(s.i)) continue;
      const b = s.b;
      const sx = b.x1 - b.x0, sy = b.y1 - b.y0, sz = b.z1 - b.z0;
      const t = Math.min(sx, sz);
      if (sy > 0.16 || sy < 0.05 || t > 0.035 || Math.max(sx, sz) < 0.3) continue;
      const f = a.floorBelow((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, b.y0 + 0.01, b.y0 - 0.05);
      if (f === null) continue;
      const alongX = sx >= sz;
      // grow toward the room side only: find which side is free
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const plus = !a.solidAt(alongX ? cx : b.x1 + 0.02, b.y0 + 0.05, alongX ? b.z1 + 0.02 : cz, (o) => o.visible);
      const g = 0.004;
      const x0 = alongX ? b.x0 : plus ? b.x0 : b.x0 - g;
      const x1 = alongX ? b.x1 : plus ? b.x1 + g : b.x1;
      const z0 = alongX ? (plus ? b.z0 : b.z0 - g) : b.z0;
      const z1 = alongX ? (plus ? b.z1 + g : b.z1) : b.z1;
      ctx.B.aabb(capKey, x0, b.y1, z0, x1, b.y1 + 0.006, z1, F.all & ~F.ny);
      ctx.count('skirtingCap');
    }
  }
}
