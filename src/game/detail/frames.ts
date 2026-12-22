/**
 * Openings and glazing: door casings + guide channels + thresholds, doorway casings + reveal
 * linings, window casings + boards + glazing profiles / mullions, frames and mullions for fake
 * (skyWindow) windows, storefront framing for openings in glass walls, shoe / head channels and
 * butt-joint mullions for free-standing glass, cap rails on glass balustrades, skylight grids.
 * All visual only; structural pieces ignore the gameplay keep-out zones except signs.
 */
import { type AABB, type Axis, type FakeWindow, type Opening, type Solid, type WallPiece, overlaps, wallBox, wallPieceOf } from './analyze';
import { F } from './batch';
import { type Ctx, taken } from './ctx';

/** Face mask that drops the box face lying against the wall (normal −σ across the wall). */
function backless(axis: Axis, sigma: number): number {
  if (axis === 'x') return F.all & ~(sigma > 0 ? F.nz : F.pz);
  return F.all & ~(sigma > 0 ? F.nx : F.px);
}

/** Add a wall-space box (s along the wall, y up, c across) and return its AABB. */
function wbox(ctx: Ctx, key: string, axis: Axis, s0: number, s1: number, y0: number, y1: number, c0: number, c1: number, faces: number = F.all): AABB {
  const b = wallBox(axis, s0, s1, y0, y1, Math.min(c0, c1), Math.max(c0, c1));
  ctx.B.aabb(key, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, faces);
  return b;
}

/** Overlaps a sign's keep-out box (structural detail only avoids signs). */
function hitsSign(ctx: Ctx, b: AABB): boolean {
  for (const z of ctx.a.zones) if (z.why === 'sign' && overlaps(z, b, 0)) return true;
  return false;
}

/** Solids that belong to the wall line of an opening (its pieces, its glass) — allowed to touch frames. */
function lineAllow(o: { axis: Axis; c: number; t: number }): (s: Solid) => boolean {
  return (s) => {
    const w = wallPieceOf(s);
    if (w && w.axis === o.axis && Math.abs(w.c - o.c) <= Math.max(0.12, o.t / 2 + 0.02)) return true;
    return s.mat === 'glass' || s.mat === 'lightPanel' || s.mat === 'trim';
  };
}

function structuralFree(ctx: Ctx, b: AABB, allow: (s: Solid) => boolean): boolean {
  if (hitsSign(ctx, b)) return false;
  for (const o of ctx.a.extraObstacles) if (overlaps(o, b, 0)) return false; // decor (pictures, blinds, exit signs…)
  return !ctx.a.boxHit(b, (s) => s.visible && !allow(s) && s.mat !== 'skyWindow');
}

// ───────────────────────────── openings ─────────────────────────────

function buildOpening(ctx: Ctx, o: Opening): void {
  if (o.inGlass || o.t < 0.08) {
    buildStorefront(ctx, o);
    return;
  }
  const { axis, c, t, s0, s1, y0, y1 } = o;
  const fr = ctx.k('frame');
  const steel = ctx.k('steel');
  const allow = lineAllow(o);
  const isDoor = o.kind === 'door';
  const isWindow = o.kind === 'window';
  const cw = isDoor ? 0.08 : 0.07; // casing width
  const p = 0.02;                   // casing projection
  const rich = ctx.q.tier >= 2;
  // a casing of the architecture kit replaces ours and brings its own sill
  const dressed = ctx.arch?.casings.has(o) ?? false;

  for (let side = 0; side < 2; side++) {
    if (!o.sides[side]) continue;
    const sg = side === 0 ? 1 : -1;
    const face = c + (sg * t) / 2;
    const out = face + sg * p;
    const mask = backless(axis, sg);
    const yb = isWindow ? y0 - 0.025 : y0; // window casings stop on the board
    const pieces: Array<[number, number, number, number]> = [
      [s0 - cw, s0, yb, y1 + cw],
      [s1, s1 + cw, yb, y1 + cw],
      [s0 - cw, s1 + cw, y1, y1 + cw],
    ];
    for (const [a0, a1, b0, b1] of pieces) {
      const bb = wallBox(axis, a0, a1, b0, b1, Math.min(face, out), Math.max(face, out));
      if (dressed && taken(ctx.arch!.walls, bb)) continue;
      if (!structuralFree(ctx, bb, allow)) continue;
      wbox(ctx, fr, axis, a0, a1, b0, b1, face, out, mask);
      ctx.mark(bb, 'casing');
      if (rich) {
        // raised back band on the outer edge of the casing: a crisp two-step profile
        const bw = 0.016;
        const out2 = out + sg * 0.007;
        if (a1 - a0 < 0.2) {
          const outer = a0 < s0 ? [a0, a0 + bw] : [a1 - bw, a1];
          wbox(ctx, fr, axis, outer[0], outer[1], b0, b1, out, out2, mask);
        } else {
          wbox(ctx, fr, axis, a0, a1, b1 - bw, b1, out, out2, mask);
        }
      }
      ctx.count('casing');
    }
    // window board (interior sill) on room sides
    if (isWindow) {
      const ext = cw + 0.035;
      const inner = o.glazed ? c + (sg * (o.glassT || 0.04)) / 2 : c - (sg * t) / 2;
      const proj = face + sg * 0.055;
      const bb = wallBox(axis, s0 - ext, s1 + ext, y0 - 0.025, y0 + 0.012, Math.min(inner, proj), Math.max(inner, proj));
      if (!(dressed && taken(ctx.arch!.walls, bb)) && structuralFree(ctx, bb, allow)) {
        const mat = o.wallMat === 'concrete' ? ctx.k('concrete') : ctx.k('wood');
        wbox(ctx, mat, axis, s0 - ext, s1 + ext, y0 - 0.025, y0 + 0.012, inner, proj);
        ctx.mark(bb, 'board');
        ctx.count('windowBoard');
      }
    }
  }

  // reveal linings (cover the cut faces of the wall inside the opening)
  const lin = 0.012;
  const cA = c - t / 2, cB = c + t / 2;
  wbox(ctx, fr, axis, s0, s0 + lin, y0, y1, cA, cB);
  wbox(ctx, fr, axis, s1 - lin, s1, y0, y1, cA, cB);
  wbox(ctx, fr, axis, s0, s1, y1 - lin, y1, cA, cB);
  ctx.mark(wallBox(axis, s0, s1, y0, y1, cA, cB), 'reveal');

  if (o.glazed && !ctx.arch?.glazing.has(o)) buildGlazing(ctx, o);

  if (isDoor) {
    // slim steel guide lips on the jambs + head (the panel runs inside them). Kept ≤ 14 mm so the
    // door's own edge status strips (≥ 16 mm in from its edges) stay fully visible.
    const cd = 0.1;
    wbox(ctx, steel, axis, s0, s0 + 0.014, y0, y1, c - cd, c + cd);
    wbox(ctx, steel, axis, s1 - 0.014, s1, y0, y1, c - cd, c + cd);
    wbox(ctx, steel, axis, s0, s1, y1 - 0.022, y1, c - cd, c + cd);
    ctx.count('doorChannel');
  }
  if (o.kind === 'doorway') {
    // steel threshold strip where the floor is level through the opening (doors draw their own track)
    const [px0, , pz0] = axis === 'x' ? [(s0 + s1) / 2, 0, c + t / 2 + 0.2] : [c + t / 2 + 0.2, 0, (s0 + s1) / 2];
    const [px1, , pz1] = axis === 'x' ? [(s0 + s1) / 2, 0, c - t / 2 - 0.2] : [c - t / 2 - 0.2, 0, (s0 + s1) / 2];
    const fa = ctx.a.floorBelow(px0, pz0, y0 + 0.02, y0 - 0.3);
    const fb = ctx.a.floorBelow(px1, pz1, y0 + 0.02, y0 - 0.3);
    if (fa !== null && fb !== null && Math.abs(fa - y0) < 0.01 && Math.abs(fb - y0) < 0.01) {
      wbox(ctx, steel, axis, s0 + lin, s1 - lin, y0, y0 + 0.007, c - t / 2 - 0.035, c + t / 2 + 0.035, F.all & ~F.ny);
      ctx.count('threshold');
    }
  }
}

/** Aluminium glazing profiles + mullions on a pane filling an opening. */
function buildGlazing(ctx: Ctx, o: Opening): void {
  const { axis, c, s0, s1, y0, y1 } = o;
  const fr = ctx.k('frame');
  const d = Math.min(o.t / 2 + 0.015, Math.max(0.05, (o.glassT || 0.04) + 0.03) / 2);
  const fw = 0.045;
  wbox(ctx, fr, axis, s0, s0 + fw, y0, y1, c - d, c + d);
  wbox(ctx, fr, axis, s1 - fw, s1, y0, y1, c - d, c + d);
  wbox(ctx, fr, axis, s0, s1, y1 - fw, y1, c - d, c + d);
  wbox(ctx, fr, axis, s0, s1, y0, y0 + fw, c - d, c + d);
  ctx.count('glazingFrame');
  if (o.hasMullions) return;
  const W = s1 - s0, H = y1 - y0;
  const n = W > 1.9 ? Math.round(W / 1.45) : 1;
  for (let k = 1; k < n; k++) {
    const s = s0 + (k * W) / n;
    wbox(ctx, fr, axis, s - 0.025, s + 0.025, y0, y1, c - d, c + d);
    ctx.count('mullion');
  }
  if (H > 2.9) {
    const ty = y0 + Math.min(2.3, H * 0.62);
    wbox(ctx, fr, axis, s0, s1, ty - 0.025, ty + 0.025, c - d, c + d);
    ctx.count('transom');
  }
}

/** Openings cut in glass walls: slim frames that wrap the glass edges. */
function buildStorefront(ctx: Ctx, o: Opening): void {
  const { axis, c, t, s0, s1, y0, y1 } = o;
  const fr = ctx.k('frame');
  const d = t / 2 + 0.022;
  const w = 0.05;
  const allow = lineAllow(o);
  const parts: Array<[number, number, number, number]> = [
    [s0 - w, s0, y0, y1 + w],
    [s1, s1 + w, y0, y1 + w],
    [s0 - w, s1 + w, y1, y1 + w],
  ];
  if (o.kind === 'window') parts.push([s0 - w, s1 + w, y0 - w, y0]);
  for (const [a0, a1, b0, b1] of parts) {
    const bb = wallBox(axis, a0, a1, b0, b1, c - d, c + d);
    if (!structuralFree(ctx, bb, allow)) continue;
    wbox(ctx, fr, axis, a0, a1, b0, b1, c - d, c + d);
    ctx.mark(bb, 'casing');
  }
  ctx.count('storefront');
  if (o.kind === 'door') {
    const steel = ctx.k('steel');
    const cd = 0.1;
    wbox(ctx, steel, axis, s0, s0 + 0.014, y0, y1, c - cd, c + cd);
    wbox(ctx, steel, axis, s1 - 0.014, s1, y0, y1, c - cd, c + cd);
    wbox(ctx, steel, axis, s0, s1, y1 - 0.022, y1, c - cd, c + cd);
    ctx.count('doorChannel');
  }
}

// ───────────────────────────── fake windows ─────────────────────────────

function buildFakeWindow(ctx: Ctx, w: FakeWindow): void {
  const { axis, n, wallFace, front, s0, s1, y0, y1 } = w;
  const fr = ctx.k('frame');
  const allow = (s: Solid) => s === w.s || lineAllow({ axis, c: wallFace - n * 0.1, t: 0.2 })(s) || ((s.mat === 'metal' || s.mat === 'trim') && w.framed);
  const W = s1 - s0, H = y1 - y0;
  const depth = front + n * 0.032;
  let boardTop = w.frameBottom;
  const dressed = ctx.arch?.casings.has(w) ?? false;
  if (!w.framed && !dressed) {
    const fw = 0.075;
    const out = front + n * 0.04;
    const parts: Array<[number, number, number, number]> = [
      [s0 - fw, s0 + 0.012, y0 - 0.012, y1 + fw],
      [s1 - 0.012, s1 + fw, y0 - 0.012, y1 + fw],
      [s0 - fw, s1 + fw, y1 - 0.012, y1 + fw],
      [s0 - fw, s1 + fw, y0 - fw, y0 + 0.012],
    ];
    for (const [a0, a1, b0, b1] of parts) {
      const bb = wallBox(axis, a0, a1, b0, b1, Math.min(wallFace, out), Math.max(wallFace, out));
      if (!structuralFree(ctx, bb, allow)) continue;
      wbox(ctx, fr, axis, a0, a1, b0, b1, wallFace, out, backless(axis, n));
      ctx.mark(bb, 'casing');
    }
    boardTop = y0 - fw;
  }
  // mullions + transom on the glass (sky panel), in the frame's finish
  const mk = w.framed ? ctx.k('steel') : fr;
  const barred = ctx.arch?.glazing.has(w) ?? false;
  const panes = !barred && W > 1.7 ? Math.max(2, Math.round(W / 1.35)) : 1;
  for (let k = 1; k < panes; k++) {
    const s = s0 + (k * W) / panes;
    wbox(ctx, mk, axis, s - 0.022, s + 0.022, y0, y1, front, depth, backless(axis, n));
    ctx.count('mullion');
  }
  if (barred) ctx.count('fakeWindowBars');
  else if (H > 3.5) {
    // tall clerestory / curtain wall: evenly spaced transoms
    const nt = Math.round(H / 2.6);
    for (let k = 1; k < nt; k++) {
      const ty = y0 + (k * H) / nt;
      wbox(ctx, mk, axis, s0, s1, ty - 0.03, ty + 0.03, front, depth, backless(axis, n));
      ctx.count('transom');
    }
  } else if (H > 1.45) {
    const ty = y1 - Math.min(0.55, H * 0.27);
    wbox(ctx, mk, axis, s0, s1, ty - 0.022, ty + 0.022, front, depth, backless(axis, n));
    ctx.count('transom');
  }
  // window board (not on clerestories far above the floor)
  const [fx, , fz] = axis === 'x' ? [(s0 + s1) / 2, 0, wallFace + n * 0.4] : [wallFace + n * 0.4, 0, (s0 + s1) / 2];
  const floorY = ctx.a.floorBelow(fx, fz, y0, y0 - 30);
  if (dressed || floorY === null || y0 - floorY > 2.4) {
    ctx.count('fakeWindow');
    return;
  }
  const ext = 0.11;
  const proj = wallFace + n * 0.13;
  const bb = wallBox(axis, s0 - ext, s1 + ext, boardTop - 0.032, boardTop, Math.min(wallFace, proj), Math.max(wallFace, proj));
  if (structuralFree(ctx, bb, allow) && !ctx.a.inZone(bb)) {
    wbox(ctx, ctx.k('wood'), axis, s0 - ext, s1 + ext, boardTop - 0.032, boardTop, wallFace, proj, backless(axis, n));
    ctx.mark(bb, 'board');
    ctx.count('windowBoard');
  }
  ctx.count('fakeWindow');
}

// ───────────────────────────── glass walls ─────────────────────────────

function buildGlassWall(ctx: Ctx, g: WallPiece): void {
  const { axis, c, t, s0, s1, y0, y1 } = g;
  const a = ctx.a;
  const fr = ctx.k('frame');
  const H = y1 - y0;
  const L = s1 - s0;
  const d = t / 2 + 0.016;
  const allow = lineAllow(g);
  // on a floor? (sample beside the pane on both sides)
  const sideFloor = (sg: number) => {
    const [x, , z] = axis === 'x' ? [(s0 + s1) / 2, 0, c + sg * (t / 2 + 0.06)] : [c + sg * (t / 2 + 0.06), 0, (s0 + s1) / 2];
    const f = a.floorBelow(x, z, y0 + 0.02, y0 - 0.05);
    return f !== null;
  };
  const onFloor = sideFloor(1) || sideFloor(-1);
  if (!onFloor) return; // a transom / lintel of glass: the opening framing covers it
  const add = (s0_: number, s1_: number, b0: number, b1: number, c0: number, c1: number, key = fr): boolean => {
    const bb = wallBox(axis, s0_, s1_, b0, b1, c0, c1);
    if (hitsSign(ctx, bb)) return false;
    wbox(ctx, key, axis, s0_, s1_, b0, b1, c0, c1);
    ctx.mark(bb, 'glassFrame');
    return true;
  };
  // floor shoe
  add(s0, s1, y0, y0 + 0.055, c - d, c + d);
  const above = a.solidAt(...(axis === 'x' ? [(s0 + s1) / 2, y1 + 0.03, c] as const : [c, y1 + 0.03, (s0 + s1) / 2] as const), (s) => s.visible && s !== g.s);
  if (H <= 1.45) {
    // balustrade: cap rail unless the level already has a rail on top
    const railRegion = wallBox(axis, s0 + 0.1, s1 - 0.1, y1, y1 + 0.12, c - 0.1, c + 0.1);
    if (!a.boxHit(railRegion, (s) => s.visible && (s.mat === 'metal' || s.mat === 'trim' || s.mat === 'wood'))) {
      add(s0, s1, y1, y1 + 0.035, c - t / 2 - 0.012, c + t / 2 + 0.012, ctx.k('chrome'));
      ctx.count('capRail');
    }
    return;
  }
  if (above) add(s0, s1, y1 - 0.05, y1, c - d, c + d);
  // butt-joint mullions, unless the level modelled its own
  const plane = wallBox(axis, s0 + 0.05, s1 - 0.05, y0 + 0.2, y1 - 0.2, c - t / 2 - 0.14, c + t / 2 + 0.14);
  if (a.boxHit(plane, (s) => s.visible && (s.mat === 'metal' || s.mat === 'trim') && !allow(s))) return;
  const n = L > 1.9 ? Math.round(L / 1.5) : 1;
  for (let k = 1; k < n; k++) {
    const s = s0 + (k * L) / n;
    add(s - 0.02, s + 0.02, y0, y1, c - d + 0.004, c + d - 0.004);
    ctx.count('glassMullion');
  }
  // wall channels where the pane meets an opaque solid
  for (const [e, dir] of [[s0, -1], [s1, 1]] as const) {
    const pt = axis === 'x' ? [e + dir * 0.04, (y0 + y1) / 2, c] as const : [c, (y0 + y1) / 2, e + dir * 0.04] as const;
    const hit = a.solidAt(pt[0], pt[1], pt[2], (s) => s.visible && s.mat !== 'glass');
    if (hit) add(dir < 0 ? e : e - 0.035, dir < 0 ? e + 0.035 : e, y0, y1, c - d, c + d);
  }
}

// ───────────────────────────── skylights ─────────────────────────────

function buildSkylight(ctx: Ctx, s: Solid): void {
  const b = s.b;
  const a = ctx.a;
  const y = b.y0;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  if (a.solidAt(cx, y - 0.05, cz, (o) => o.visible && o.mat !== 'glass')) return;
  const fr = ctx.k('frame');
  const w = 0.05, dd = 0.06;
  const sx = b.x1 - b.x0, sz = b.z1 - b.z0;
  const nx = Math.max(1, Math.round(sx / 1.25)), nz = Math.max(1, Math.round(sz / 1.25));
  ctx.B.aabb(fr, b.x0, y - dd, b.z0, b.x0 + w, y, b.z1);
  ctx.B.aabb(fr, b.x1 - w, y - dd, b.z0, b.x1, y, b.z1);
  ctx.B.aabb(fr, b.x0, y - dd, b.z0, b.x1, y, b.z0 + w);
  ctx.B.aabb(fr, b.x0, y - dd, b.z1 - w, b.x1, y, b.z1);
  for (let i = 1; i < nx; i++) {
    const x = b.x0 + (i * sx) / nx;
    ctx.B.aabb(fr, x - w / 2, y - dd, b.z0, x + w / 2, y, b.z1);
  }
  for (let j = 1; j < nz; j++) {
    const z = b.z0 + (j * sz) / nz;
    ctx.B.aabb(fr, b.x0, y - dd * 0.8, z - w / 2, b.x1, y, z + w / 2);
  }
  ctx.mark({ x0: b.x0, y0: y - dd, z0: b.z0, x1: b.x1, y1: y, z1: b.z1 }, 'skylight');
  ctx.count('skylight');
}

// ───────────────────────────── entry ─────────────────────────────

export function buildFrames(ctx: Ctx): void {
  const a = ctx.a;
  const glassInOpenings = new Set<Solid>();
  for (const o of a.openings) {
    buildOpening(ctx, o);
    if (o.glazed) {
      const rect = wallBox(o.axis, o.s0 + 0.02, o.s1 - 0.02, o.y0 + 0.02, o.y1 - 0.02, o.c - o.t / 2 - 0.01, o.c + o.t / 2 + 0.01);
      for (const g of a.glassWalls) if (g.axis === o.axis && Math.abs(g.c - o.c) <= o.t / 2 + 0.02 && overlaps(g.s.b, rect)) glassInOpenings.add(g.s);
    }
  }
  for (const w of a.fakeWindows) buildFakeWindow(ctx, w);
  for (const g of a.glassWalls) if (!glassInOpenings.has(g.s) && !ctx.arch?.glazing.has(g.s)) buildGlassWall(ctx, g);
  for (const s of a.skylights) buildSkylight(ctx, s);
}
