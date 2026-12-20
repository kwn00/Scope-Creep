/**
 * Ceiling dressing: recessed trims (or surface housings + hangers) for light panels; on acoustic tile
 * ceilings — aligned to the tile grid — square 4-way supply diffusers, slot return grilles, access
 * panels, smoke detectors, speakers and pendent sprinklers; on hard ceilings sprinklers and
 * detectors; in basement presets exposed services (pipe bundles, a sprinkler main with drops,
 * ladder cable trays on hangers). Nothing ever overlaps a light panel, a wall or another fixture.
 */
import type { AABB, Ceiling, LightPanel, Solid } from './analyze';
import { F, ceilingFrame, WORLD, type Frame } from './batch';
import { cylinder, type Ctx } from './ctx';

// ───────────────────────────── light panels ─────────────────────────────

function buildLightTrims(ctx: Ctx, lp: LightPanel): void {
  const b = lp.s.b;
  const B = ctx.B;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  // free-floating panels (nothing above within reach) are someone's special effect: leave them be
  if (!(lp.gap < 1.6)) return;
  // and never dress fittings that sit in a field / beam / exit keep-out zone
  const zone = ctx.a.inZone({ x0: b.x0 - 0.05, y0: b.y0 - 0.08, z0: b.z0 - 0.05, x1: b.x1 + 0.05, y1: b.y1 + 0.08, z1: b.z1 + 0.05 });
  if (zone && (zone.why === 'field' || zone.why === 'beam' || zone.why === 'exit')) return;
  const above = lp.gap < 0.03 ? ctx.a.solidAt(cx, b.y1 + 0.01, cz, (o) => o.visible && o !== lp.s) : null;
  if (lp.gap < 0.03 && above && above.mat !== 'ceiling') {
    // hard (concrete / timber) ceiling: a surface-mounted steel fitting whose body hangs below the lens
    const steel = ctx.k('steel');
    const w = 0.035;
    const top = b.y1 + lp.gap;
    const bot = b.y0 - 0.065;
    B.aabb(steel, b.x0 - w, bot, b.z0 - w, b.x1 + w, top, b.z0, F.all & ~F.py);
    B.aabb(steel, b.x0 - w, bot, b.z1, b.x1 + w, top, b.z1 + w, F.all & ~F.py);
    B.aabb(steel, b.x0 - w, bot, b.z0, b.x0, top, b.z1, F.all & ~F.py);
    B.aabb(steel, b.x1, bot, b.z0, b.x1 + w, top, b.z1, F.all & ~F.py);
    if (ctx.q.micro) {
      // wire guard bars across the lens
      const long = b.x1 - b.x0 >= b.z1 - b.z0;
      const n = 4;
      for (let k = 1; k < n; k++) {
        if (long) {
          const x = b.x0 + ((b.x1 - b.x0) * k) / n;
          B.aabb(steel, x - 0.005, bot + 0.004, b.z0, x + 0.005, bot + 0.014, b.z1);
        } else {
          const z = b.z0 + ((b.z1 - b.z0) * k) / n;
          B.aabb(steel, b.x0, bot + 0.004, z - 0.005, b.x1, bot + 0.014, z + 0.005);
        }
      }
    }
    ctx.mark({ x0: b.x0 - w, y0: bot, z0: b.z0 - w, x1: b.x1 + w, y1: top, z1: b.z1 + w }, 'light');
    ctx.count('lightSurface');
  } else if (lp.gap < 0.03) {
    // recessed troffer: a white regressed frame around the lens, flush to the ceiling
    const key = ctx.k('ceilWhite');
    const w = 0.032;
    const top = b.y1 + lp.gap;
    const bot = b.y0 - 0.012;
    B.aabb(key, b.x0 - w, bot, b.z0 - w, b.x1 + w, top, b.z0, F.all & ~F.py);
    B.aabb(key, b.x0 - w, bot, b.z1, b.x1 + w, top, b.z1 + w, F.all & ~F.py);
    B.aabb(key, b.x0 - w, bot, b.z0, b.x0, top, b.z1, F.all & ~F.py);
    B.aabb(key, b.x1, bot, b.z0, b.x1 + w, top, b.z1, F.all & ~F.py);
    if (ctx.q.micro) {
      // centre baffle across the short side (reads as a twin-lamp troffer)
      const long = b.x1 - b.x0 >= b.z1 - b.z0;
      if (long) B.aabb(key, cx - 0.012, b.y0 - 0.008, b.z0, cx + 0.012, b.y0 + 0.001, b.z1, F.all & ~F.py);
      else B.aabb(key, b.x0, b.y0 - 0.008, cz - 0.012, b.x1, b.y0 + 0.001, cz + 0.012, F.all & ~F.py);
    }
    ctx.count('lightTrim');
  } else {
    // surface / suspended fitting: a steel housing and (if hung) two hanger rods
    const steel = ctx.k('steel');
    const m = 0.025;
    const hh = 0.07;
    B.aabb(steel, b.x0 - m, b.y1 - 0.004, b.z0 - m, b.x1 + m, b.y1 + hh, b.z1 + m, F.all);
    if (Number.isFinite(lp.gap) && lp.gap > hh + 0.01 && lp.gap < 1.6) {
      const long = b.x1 - b.x0 >= b.z1 - b.z0;
      const L = long ? b.x1 - b.x0 : b.z1 - b.z0;
      const top = b.y1 + lp.gap;
      for (const f of [-0.3, 0.3]) {
        const x = long ? cx + f * L : cx;
        const z = long ? cz : cz + f * L;
        // the rod must not pass through anything (fields, glass, other fittings)
        const rod: AABB = { x0: x - 0.01, y0: b.y1 + hh + 0.002, z0: z - 0.01, x1: x + 0.01, y1: top - 0.002, z1: z + 0.01 };
        if (!ctx.free(rod, (o) => o === lp.s)) continue;
        cylinder(ctx, steel, WORLD, x, (b.y1 + hh + top) / 2, z, 0.005, top - (b.y1 + hh), 'y', 6, false);
        if (ctx.q.micro) cylinder(ctx, steel, WORLD, x, top - 0.006, z, 0.03, 0.012, 'y', 10);
      }
    }
    ctx.count('lightHousing');
  }
}

// ───────────────────────────── fixtures ─────────────────────────────

/** Square 4-way diffuser filling one ceiling tile (size `g`), centred at (x, y, z) on the ceiling plane. */
function diffuser(ctx: Ctx, x: number, y: number, z: number, g: number): void {
  const fr = ceilingFrame([x, y, z]);
  const W = ctx.k('ceilWhite');
  const D = ctx.k('throat');
  const B = ctx.B;
  const half = g / 2 - 0.012;
  // dark throat behind the cones, then the flange ring and stepped cones
  B.box(D, fr, 0, 0, 0.003, half * 1.7, half * 1.7, 0.006, F.pz);
  const ring = (r: number, w: number, d0: number, d1: number) => {
    const t = d1 - d0, cz = (d0 + d1) / 2;
    B.box(W, fr, 0, r - w / 2, cz, 2 * r, w, t, F.all & ~F.nz);
    B.box(W, fr, 0, -r + w / 2, cz, 2 * r, w, t, F.all & ~F.nz);
    B.box(W, fr, r - w / 2, 0, cz, w, 2 * r - 2 * w, t, F.all & ~F.nz);
    B.box(W, fr, -r + w / 2, 0, cz, w, 2 * r - 2 * w, t, F.all & ~F.nz);
  };
  ring(half, 0.05, 0, 0.012);
  const steps = ctx.q.tier >= 3 ? 4 : 3;
  const pitch = (half - 0.1) / steps;
  const rw = Math.max(0.026, pitch * 0.64); // cone width: slots between cones stay narrow
  for (let i = 0; i < steps; i++) {
    const r = half - 0.07 - i * pitch;
    ring(r, rw, 0.006, 0.02 + i * 0.008);
  }
  const rc = half - 0.07 - steps * pitch;
  B.box(W, fr, 0, 0, 0.006 + (0.022 + steps * 0.008) / 2, Math.max(0.06, 2 * rc), Math.max(0.06, 2 * rc), 0.022 + steps * 0.008, F.all & ~F.nz);
  ctx.count('diffuser');
}

/** Linear slot return grille filling a tile. */
function returnGrille(ctx: Ctx, x: number, y: number, z: number, g: number, alongX: boolean): void {
  const fr = ceilingFrame([x, y, z]);
  const W = ctx.k('ceilWhite');
  const D = ctx.k('throat');
  const B = ctx.B;
  const half = g / 2 - 0.015;
  B.box(D, fr, 0, 0, 0.002, 2 * half - 0.04, 2 * half - 0.04, 0.004, F.pz);
  // flange
  B.box(W, fr, 0, half - 0.02, 0.006, 2 * half, 0.04, 0.012, F.all & ~F.nz);
  B.box(W, fr, 0, -half + 0.02, 0.006, 2 * half, 0.04, 0.012, F.all & ~F.nz);
  B.box(W, fr, half - 0.02, 0, 0.006, 0.04, 2 * half - 0.08, 0.012, F.all & ~F.nz);
  B.box(W, fr, -half + 0.02, 0, 0.006, 0.04, 2 * half - 0.08, 0.012, F.all & ~F.nz);
  const n = ctx.q.micro ? 10 : 6;
  const pitch = (2 * half - 0.08) / n;
  const blade = pitch * 0.55;
  for (let i = 0; i < n; i++) {
    const o = -half + 0.04 + (i + 0.5) * pitch;
    if (alongX) B.box(W, fr, 0, o, 0.012, 2 * half - 0.08, blade, 0.024, F.all & ~F.nz);
    else B.box(W, fr, o, 0, 0.012, blade, 2 * half - 0.08, 0.024, F.all & ~F.nz);
  }
  ctx.count('return');
}

function accessPanel(ctx: Ctx, x: number, y: number, z: number, g: number): void {
  const fr = ceilingFrame([x, y, z]);
  const W = ctx.k('ceilWhite');
  const B = ctx.B;
  const half = g / 2 - 0.02;
  const f = 0.016;
  B.box(W, fr, 0, 0, 0.003, 2 * half - 2 * f, 2 * half - 2 * f, 0.006, F.all & ~F.nz);
  B.box(W, fr, 0, half - f / 2, 0.005, 2 * half, f, 0.01, F.all & ~F.nz);
  B.box(W, fr, 0, -half + f / 2, 0.005, 2 * half, f, 0.01, F.all & ~F.nz);
  B.box(W, fr, half - f / 2, 0, 0.005, f, 2 * half - 2 * f, 0.01, F.all & ~F.nz);
  B.box(W, fr, -half + f / 2, 0, 0.005, f, 2 * half - 2 * f, 0.01, F.all & ~F.nz);
  cylinder(ctx, ctx.k('chrome'), fr, half - 0.06, 0, 0.008, 0.009, 0.006, 'z', 8);
  ctx.count('access');
}

function smokeDetector(ctx: Ctx, x: number, y: number, z: number): void {
  const fr = ceilingFrame([x, y, z]);
  const W = ctx.k('ceilWhite');
  cylinder(ctx, W, fr, 0, 0, 0.004, 0.075, 0.008, 'z');
  cylinder(ctx, W, fr, 0, 0, 0.02, 0.062, 0.026, 'z');
  if (ctx.q.micro) {
    cylinder(ctx, ctx.k('dark'), fr, 0, 0, 0.034, 0.045, 0.004, 'z');
    ctx.B.box(ctx.k('ledRed'), fr, 0.05, 0, 0.034, 0.006, 0.006, 0.004);
  }
  ctx.count('smoke');
}

function speaker(ctx: Ctx, x: number, y: number, z: number): void {
  const fr = ceilingFrame([x, y, z]);
  cylinder(ctx, ctx.k('ceilWhite'), fr, 0, 0, 0.004, 0.11, 0.008, 'z');
  cylinder(ctx, ctx.k('throat'), fr, 0, 0, 0.006, 0.085, 0.006, 'z');
  if (ctx.q.micro) cylinder(ctx, ctx.k('ceilWhite'), fr, 0, 0, 0.008, 0.02, 0.008, 'z', 8);
  ctx.count('speaker');
}

/** Pendent sprinkler: escutcheon, body, deflector (and the glass bulb at high tiers). */
function sprinkler(ctx: Ctx, x: number, y: number, z: number, drop = 0, escutcheon = true): void {
  const fr = ceilingFrame([x, y, z]);
  const C = ctx.k('chrome');
  const seg = Math.max(6, Math.round(ctx.q.seg * 0.75));
  if (drop > 0) cylinder(ctx, ctx.k('steel'), fr, 0, 0, drop / 2, 0.011, drop, 'z', 6, false);
  if (escutcheon) cylinder(ctx, C, fr, 0, 0, drop + 0.004, 0.038, 0.008, 'z', seg);
  cylinder(ctx, C, fr, 0, 0, drop + 0.026, 0.01, 0.038, 'z', 6);
  cylinder(ctx, C, fr, 0, 0, drop + 0.047, 0.02, 0.003, 'z', seg);
  if (ctx.q.micro) ctx.B.box(ctx.k('ledRed'), fr, 0, 0, drop + 0.034, 0.005, 0.005, 0.012);
  ctx.count('sprinkler');
}

// ───────────────────────────── placement on a ceiling ─────────────────────────────

interface Cell {
  i: number;
  j: number;
  x: number;
  z: number;
}

function placeOnCeiling(ctx: Ctx, c: Ceiling, basement: boolean): void {
  const a = ctx.a;
  const s = c.s;
  const b = s.b;
  const y = c.y;
  const rng = ctx.rng.fork(`ceil${s.i}`);
  const uv = s.def.uvScale;
  // tile pitch: the art ceiling texture paints 2×2 tiles per repeat (repeat = 1.2 m by default)
  const g = c.kind === 'tile' ? 0.5 / (uv ?? 1 / 1.2) : 0.6;
  const self = (o: Solid) => o === s;
  const i0 = Math.ceil((b.x0 + 0.3) / g - 0.5), i1 = Math.floor((b.x1 - 0.3) / g - 0.5);
  const j0 = Math.ceil((b.z0 + 0.3) / g - 0.5), j1 = Math.floor((b.z1 - 0.3) / g - 0.5);
  if (i1 < i0 || j1 < j0) return;
  const cells: Cell[] = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) cells.push({ i, j, x: (i + 0.5) * g, z: (j + 0.5) * g });

  const used = new Set<string>();
  const ck = (i: number, j: number) => `${i},${j}`;
  /** Free test: box of half-size h around the cell centre down to `depth`, with clearance from walls. */
  const ok = (cell: Cell, h: number, depth: number, wallClear: number, spanCells = 0): boolean => {
    for (let di = -spanCells; di <= spanCells; di++) for (let dj = -spanCells; dj <= spanCells; dj++) if (used.has(ck(cell.i + di, cell.j + dj))) return false;
    const box: AABB = { x0: cell.x - h, y0: y - depth, z0: cell.z - h, x1: cell.x + h, y1: y - 0.001, z1: cell.z + h };
    if (!ctx.free(box, self)) return false;
    // clear of walls / columns / beams (anything opaque hanging down near it)
    if (wallClear > 0) {
      const wb: AABB = { x0: cell.x - wallClear, y0: y - 0.9, z0: cell.z - wallClear, x1: cell.x + wallClear, y1: y - 0.12, z1: cell.z + wallClear };
      if (a.boxHit(wb, (o) => o.visible && o !== s && o.mat !== 'glass')) return false;
    }
    // something below to look up from (not over a void)
    return a.floorBelow(cell.x, cell.z, y - 2.3, y - 30) !== null;
  };
  const take = (cell: Cell, span = 0) => {
    for (let di = -span; di <= span; di++) for (let dj = -span; dj <= span; dj++) used.add(ck(cell.i + di, cell.j + dj));
  };
  const area = cells.length * g * g;
  /** Mitchell best-candidate: spread `n` fixtures, ≥ minD apart. */
  const scatter = (n: number, minD: number, test: (c: Cell) => boolean, put: (c: Cell) => void, others: Cell[] = []) => {
    const mine: Cell[] = [];
    for (let k = 0; k < n; k++) {
      let best: Cell | null = null;
      let bestD = -1;
      for (let t = 0; t < 18; t++) {
        const cand = cells[Math.floor(rng() * cells.length)];
        if (!test(cand)) continue;
        let d = Infinity;
        for (const m of mine) d = Math.min(d, Math.hypot(m.x - cand.x, m.z - cand.z));
        for (const m of others) d = Math.min(d, Math.hypot(m.x - cand.x, m.z - cand.z) * 1.4);
        if (d < minD) continue;
        if (d > bestD) { bestD = d; best = cand; }
      }
      if (!best) continue;
      mine.push(best);
      put(best);
    }
    return mine;
  };

  const placedBig: Cell[] = [];
  if (c.kind === 'tile') {
    const nDiff = area >= 8 ? Math.max(1, Math.round(area / 20)) : 0;
    const diffs = scatter(nDiff, 2.8, (cl) => ok(cl, g / 2 + 0.18, 0.06, 0.75, 1), (cl) => {
      diffuser(ctx, cl.x, y, cl.z, g);
      take(cl, 1);
      ctx.mark({ x0: cl.x - g / 2, y0: y - 0.05, z0: cl.z - g / 2, x1: cl.x + g / 2, y1: y, z1: cl.z + g / 2 }, 'ceilFixture');
    });
    placedBig.push(...diffs);
    const nRet = area >= 14 ? Math.max(1, Math.round(area / 34)) : 0;
    placedBig.push(...scatter(nRet, 2.4, (cl) => ok(cl, g / 2 + 0.12, 0.05, 0.6, 1), (cl) => {
      returnGrille(ctx, cl.x, y, cl.z, g, rng() < 0.5);
      take(cl, 1);
      ctx.mark({ x0: cl.x - g / 2, y0: y - 0.03, z0: cl.z - g / 2, x1: cl.x + g / 2, y1: y, z1: cl.z + g / 2 }, 'ceilFixture');
    }, diffs));
    if (ctx.q.extras && area >= 18 && rng() < 0.75) {
      placedBig.push(...scatter(1, 1.5, (cl) => ok(cl, g / 2 + 0.05, 0.03, 0.4), (cl) => {
        accessPanel(ctx, cl.x, y, cl.z, g);
        take(cl);
      }, placedBig));
    }
  }
  const nSmoke = area >= 5 ? Math.max(1, Math.round(area / 55)) : 0;
  scatter(nSmoke, 3.5, (cl) => ok(cl, 0.12, 0.06, 0.5), (cl) => {
    smokeDetector(ctx, cl.x, y, cl.z);
    take(cl);
  }, placedBig);
  if (ctx.q.extras && c.kind === 'tile' && area >= 12) {
    scatter(Math.max(1, Math.round(area / 45)), 3.2, (cl) => ok(cl, 0.15, 0.03, 0.5), (cl) => {
      speaker(ctx, cl.x, y, cl.z);
      take(cl);
    }, placedBig);
  }
  // sprinkler lattice (~3 m), each nudged to a free neighbouring tile if its spot is taken
  if (!basement || c.kind === 'tile') {
    const k = Math.max(3, Math.round(3.0 / g));
    const oi = ((s.i * 7) % k + k) % k, oj = ((s.i * 13) % k + k) % k;
    for (const cl of cells) {
      if (((cl.i - oi) % k + k) % k !== 0 || ((cl.j - oj) % k + k) % k !== 0) continue;
      let spot: Cell | null = null;
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]) {
        const cand = { i: cl.i + di, j: cl.j + dj, x: (cl.i + di + 0.5) * g, z: (cl.j + dj + 0.5) * g };
        if (cand.x < b.x0 + 0.3 || cand.x > b.x1 - 0.3 || cand.z < b.z0 + 0.3 || cand.z > b.z1 - 0.3) continue;
        if (ok(cand, 0.07, 0.07, 0.3)) { spot = cand; break; }
      }
      if (!spot) continue;
      sprinkler(ctx, spot.x, y, spot.z);
      take(spot);
    }
  }
}

// ───────────────────────────── exposed services (basement) ─────────────────────────────

interface Run {
  alongX: boolean;
  q: number;   // lane coordinate across
  a0: number;  // extent along
  a1: number;
}

function buildServices(ctx: Ctx, c: Ceiling): void {
  const a = ctx.a;
  const s = c.s;
  const b = s.b;
  const y = c.y;
  const alongX = b.x1 - b.x0 >= b.z1 - b.z0;
  const A0 = alongX ? b.x0 : b.z0, A1 = alongX ? b.x1 : b.z1;
  const Q0 = alongX ? b.z0 : b.x0, Q1 = alongX ? b.z1 : b.x1;
  const self = (o: Solid) => o === s;
  const P = (along: number, yy: number, across: number): [number, number, number] => (alongX ? [along, yy, across] : [across, yy, along]);
  const boxAt = (al0: number, al1: number, y0: number, y1: number, q0: number, q1: number): AABB =>
    alongX ? { x0: al0, y0, z0: q0, x1: al1, y1, z1: q1 } : { x0: q0, y0, z0: al0, x1: q1, y1, z1: al1 };
  // free span across, at mid length, at pipe height
  const mid = (A0 + A1) / 2;
  const probeY = y - 0.2;
  let bestSpan: [number, number] | null = null;
  let cur: number | null = null;
  for (let q = Q0 + 0.02; q <= Q1; q += 0.05) {
    const [x, yy, z] = P(mid, probeY, q);
    const blocked = !!a.solidAt(x, yy, z, (o) => o.visible && o !== s && o.mat !== 'glass') || q + 0.05 > Q1;
    if (!blocked && cur === null) cur = q;
    if (blocked && cur !== null) {
      if (!bestSpan || q - cur > bestSpan[1] - bestSpan[0]) bestSpan = [cur, q];
      cur = null;
    }
  }
  if (!bestSpan || bestSpan[1] - bestSpan[0] < 2.2) return;
  const [qa, qb] = bestSpan;
  const rng = ctx.rng.fork(`svc${s.i}`);
  const lanes = rng() < 0.5 ? [qa + 0.42, qb - 0.42, qa + 0.75, qb - 0.75] : [qb - 0.42, qa + 0.42, qb - 0.75, qa + 0.75];
  const bundleW = 0.42;
  const runs: Run[] = [];
  for (const q of lanes) {
    if (runs.length >= (ctx.q.tier >= 2 ? 2 : 1)) break;
    if (runs.some((r) => Math.abs(r.q - q) < bundleW + 0.2)) continue;
    // extent: grow from the middle until something blocks the bundle's cross-section
    const blockedAt = (al: number) => {
      const bb = boxAt(al - 0.05, al + 0.05, y - 0.34, y - 0.01, q - bundleW / 2, q + bundleW / 2);
      return !ctx.free(bb, self);
    };
    if (blockedAt(mid)) continue;
    let e0 = mid, e1 = mid;
    while (e0 - 0.1 > A0 && !blockedAt(e0 - 0.1)) e0 -= 0.1;
    while (e1 + 0.1 < A1 && !blockedAt(e1 + 0.1)) e1 += 0.1;
    if (e1 - e0 < 3) continue;
    // both ends must die into something opaque (a wall), never stop in mid-air
    const endHit = (al: number) => {
      const [x, yy, z] = P(al, y - 0.16, q);
      const e: AABB = { x0: x - 0.04, y0: yy - 0.06, z0: z - 0.04, x1: x + 0.04, y1: yy + 0.06, z1: z + 0.04 };
      return !!a.boxHit(e, (o) => o.visible && o !== s && o.mat !== 'glass' && o.mat !== 'lightPanel');
    };
    if (!endHit(e0 - 0.12) || !endHit(e1 + 0.12)) continue;
    runs.push({ alongX, q, a0: e0 - 0.1, a1: e1 + 0.1 });
  }
  runs.forEach((r, idx) => {
    const L = r.a1 - r.a0;
    const cm = (r.a0 + r.a1) / 2;
    const axis = alongX ? 'x' : 'z';
    const steel = ctx.k('steel', ctx.q.castShadows);
    const teal = ctx.k('pipeTeal', ctx.q.castShadows);
    const red = ctx.k('pipeRed', ctx.q.castShadows);
    const hangers: number[] = [];
    for (let h = r.a0 + 0.6; h < r.a1 - 0.4; h += 1.6) hangers.push(h);
    if (idx === 0 || !ctx.q.micro) {
      // pipe bundle: big teal service pipe, red sprinkler main, steel conduit
      const big = { q: r.q - 0.08, y: y - 0.2, r: 0.06 };
      const main = { q: r.q + 0.12, y: y - 0.14, r: 0.032 };
      const cond = { q: r.q + 0.2, y: y - 0.05, r: 0.014 };
      for (const [p, key] of [[big, teal], [main, red], [cond, steel]] as const) {
        const [x, yy, z] = P(cm, p.y, p.q);
        cylinder(ctx, key, WORLD, x, yy, z, p.r, L, axis, ctx.q.seg, false);
      }
      for (const h of hangers) {
        for (const p of [big, main]) {
          const [x, , z] = P(h, 0, p.q);
          const top = y, bot = p.y + p.r;
          ctx.B.aabb(steel, x - 0.005, bot, z - 0.005, x + 0.005, top, z + 0.005);
          // clamp band
          const [cx, cy, cz] = P(h, p.y, p.q);
          cylinder(ctx, steel, WORLD, cx, cy, cz, p.r + 0.006, 0.03, axis, ctx.q.seg);
        }
        if (ctx.q.tier >= 3) {
          // flange collars on the big pipe every other hanger
          const [fx, fy, fz] = P(h + 0.8, big.y, big.q);
          if (h + 0.8 < r.a1 - 0.3) cylinder(ctx, teal, WORLD, fx, fy, fz, big.r + 0.012, 0.035, axis, ctx.q.seg);
        }
      }
      // sprinkler drops off the main
      for (let d = r.a0 + 1.4; d < r.a1 - 0.8; d += 3.0) {
        const [x, , z] = P(d, 0, main.q);
        const under = main.y - main.r;
        cylinder(ctx, red, WORLD, x, under - 0.04, z, 0.012, 0.08, 'y', 6);
        sprinkler(ctx, x, under - 0.08, z, 0, false);
      }
      ctx.count('pipeRun');
      ctx.mark(boxAt(r.a0, r.a1, y - 0.3, y, r.q - bundleW / 2, r.q + bundleW / 2), 'services');
    } else {
      // ladder cable tray with a few cable bundles
      const ty = y - 0.3;
      const tw = 0.32;
      for (const sgn of [-1, 1]) {
        const [x, yy, z] = P(cm, ty + 0.03, r.q + (sgn * tw) / 2);
        const bb = alongX ? [L, 0.06, 0.012] : [0.012, 0.06, L];
        ctx.B.box(steel, WORLD, x, yy, z, bb[0], bb[1], bb[2]);
      }
      for (let k = r.a0 + 0.15; k < r.a1 - 0.1; k += 0.3) {
        const [x, yy, z] = P(k, ty + 0.006, r.q);
        const bb = alongX ? [0.025, 0.012, tw] : [tw, 0.012, 0.025];
        ctx.B.box(steel, WORLD, x, yy, z, bb[0], bb[1], bb[2]);
      }
      const D = ctx.k('dark', ctx.q.castShadows);
      for (const [off, rr] of [[-0.08, 0.016], [-0.04, 0.012], [0.0, 0.018], [0.05, 0.013], [0.09, 0.015]] as const) {
        const [x, yy, z] = P(cm, ty + 0.014 + rr, r.q + off);
        cylinder(ctx, D, WORLD, x, yy, z, rr, L - 0.02, axis, 6, false);
      }
      for (const h of hangers) {
        for (const sgn of [-1, 1]) {
          const [x, , z] = P(h, 0, r.q + sgn * (tw / 2 + 0.02));
          ctx.B.aabb(steel, x - 0.005, ty - 0.01, z - 0.005, x + 0.005, y, z + 0.005);
        }
        const [x, yy, z] = P(h, ty - 0.015, r.q);
        const bb = alongX ? [0.04, 0.012, tw + 0.08] : [tw + 0.08, 0.012, 0.04];
        ctx.B.box(steel, WORLD, x, yy, z, bb[0], bb[1], bb[2]);
      }
      ctx.count('cableTray');
      ctx.mark(boxAt(r.a0, r.a1, ty - 0.03, y, r.q - tw / 2 - 0.05, r.q + tw / 2 + 0.05), 'services');
    }
  });
}

/**
 * Exposed sprinkler branch lines across a hard ceiling (basements): red pipes on hangers every ~3 m
 * across the room, each in a lane clear of light fittings, with pendent heads hanging off them.
 */
function buildSprinklerBranches(ctx: Ctx, c: Ceiling): void {
  const a = ctx.a;
  const s = c.s;
  const b = s.b;
  const y = c.y;
  const alongX = b.x1 - b.x0 >= b.z1 - b.z0;
  const A0 = alongX ? b.x0 : b.z0, A1 = alongX ? b.x1 : b.z1;
  const Q0 = alongX ? b.z0 : b.x0, Q1 = alongX ? b.z1 : b.x1;
  const self = (o: Solid) => o === s;
  const P = (along: number, yy: number, across: number): [number, number, number] => (alongX ? [along, yy, across] : [across, yy, along]);
  const boxAt = (al0: number, al1: number, y0: number, y1: number, q0: number, q1: number): AABB =>
    alongX ? { x0: al0, y0, z0: q0, x1: al1, y1, z1: q1 } : { x0: q0, y0, z0: al0, x1: q1, y1, z1: al1 };
  const red = ctx.k('pipeRed', ctx.q.castShadows);
  const steel = ctx.k('steel');
  const py = y - 0.2;
  const pr = 0.024;
  const mid = (A0 + A1) / 2;
  const span = Q1 - Q0;
  const nLanes = Math.max(1, Math.round(span / 3.2));
  for (let li = 0; li < nLanes; li++) {
    const q0 = Q0 + ((li + 0.5) * span) / nLanes;
    let lane: { q: number; e0: number; e1: number } | null = null;
    for (const dq of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const q = q0 + dq;
      const blockedAt = (al: number) => !ctx.free(boxAt(al - 0.05, al + 0.05, py - 0.12, y - 0.001, q - 0.07, q + 0.07), self);
      if (blockedAt(mid)) continue;
      let e0 = mid, e1 = mid;
      while (e0 - 0.1 > A0 && !blockedAt(e0 - 0.1)) e0 -= 0.1;
      while (e1 + 0.1 < A1 && !blockedAt(e1 + 0.1)) e1 += 0.1;
      if (e1 - e0 < 3) continue;
      const endHit = (al: number) => {
        const [x, yy, z] = P(al, py, q);
        const e: AABB = { x0: x - 0.04, y0: yy - 0.04, z0: z - 0.04, x1: x + 0.04, y1: yy + 0.04, z1: z + 0.04 };
        return !!a.boxHit(e, (o) => o.visible && o !== s && o.mat !== 'glass' && o.mat !== 'lightPanel');
      };
      if (!endHit(e0 - 0.12) || !endHit(e1 + 0.12)) continue;
      lane = { q, e0: e0 - 0.1, e1: e1 + 0.1 };
      break;
    }
    if (!lane) continue;
    const L = lane.e1 - lane.e0;
    const [cx, cy, cz] = P((lane.e0 + lane.e1) / 2, py, lane.q);
    cylinder(ctx, red, WORLD, cx, cy, cz, pr, L, alongX ? 'x' : 'z', Math.max(8, ctx.q.seg - 2), false);
    for (let h = lane.e0 + 0.5; h < lane.e1 - 0.3; h += 2.0) {
      const [x, , z] = P(h, 0, lane.q);
      ctx.B.aabb(steel, x - 0.005, py + pr, z - 0.005, x + 0.005, y, z + 0.005);
      const [kx, ky, kz] = P(h, py, lane.q);
      cylinder(ctx, steel, WORLD, kx, ky, kz, pr + 0.006, 0.025, alongX ? 'x' : 'z', Math.max(8, ctx.q.seg - 2));
    }
    for (let d = lane.e0 + 1.5; d < lane.e1 - 0.6; d += 3.0) {
      const [x, , z] = P(d, 0, lane.q);
      cylinder(ctx, red, WORLD, x, py - pr - 0.03, z, 0.011, 0.06, 'y', 6);
      sprinkler(ctx, x, py - pr - 0.06, z, 0, false);
    }
    ctx.mark(boxAt(lane.e0, lane.e1, py - 0.12, y, lane.q - 0.07, lane.q + 0.07), 'services');
    ctx.count('sprinklerBranch');
  }
}

// ───────────────────────────── entry ─────────────────────────────

export function buildCeilings(ctx: Ctx): void {
  const a = ctx.a;
  for (const lp of a.lights) buildLightTrims(ctx, lp);
  if (!ctx.q.fixtures) return;
  const basement = a.def.lighting === 'basement';
  // services first (they claim their lanes), then fixtures around them
  if (basement && ctx.q.services) {
    for (const c of a.ceilings) if (c.kind === 'hard') buildServices(ctx, c);
    for (const c of a.ceilings) if (c.kind === 'hard') buildSprinklerBranches(ctx, c);
  }
  for (const c of a.ceilings) placeOnCeiling(ctx, c, basement);
}
