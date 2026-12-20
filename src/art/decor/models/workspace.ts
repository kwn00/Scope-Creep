/** Workspace furniture: desk, chair, monitor, laptop, lamp, paper, clutter, cubicle, storage, printer. */
import * as THREE from 'three';
import { type Kit, type V3, cyl, lathe, pipe, plane, rbox, sphere, torus, tube, twoSided } from '../kit';
import { pr, sr, type ScreenCell } from '../atlas';
import { labelMaterial } from '../materials';
import { C, type ModelOpts, accent, blob, caster, jitter, orient, pick } from './common';

const SCREENS: ScreenCell[] = ['sheet', 'kanban', 'dash', 'code', 'call'];

// ───────────────────────────── desk ─────────────────────────────
export function desk(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const style = o.v % 3;
  const t = 0.03;
  const topY = h / 2 - t / 2;
  const topCol = pick([C.oak, C.walnut, C.white], style);
  const frameCol = o.color ?? pick([C.white, C.black, C.charcoal], style);
  // worktop with eased edges
  if (style === 2) {
    k.add('paint', rbox(w, t, d, 0.008, 2), { at: [0, topY, 0], color: C.white });
    // thin oak edge band
    k.add('wood', rbox(w + 0.002, 0.012, d + 0.002, 0.004, 1), { at: [0, topY - t / 2 + 0.006, 0], color: C.birch, grain: 'x' });
  } else {
    k.add('wood', rbox(w, t, d, 0.008, 2), { at: [0, topY, 0], color: topCol, grain: 'x' });
  }
  const legH = h - t;
  const legY = y0 + legH / 2;
  const lx = w / 2 - 0.07;
  if (style === 1) {
    // solid panel legs
    for (const sx of [-1, 1]) k.add('wood', rbox(0.035, legH, d - 0.06, 0.006), { at: [sx * (w / 2 - 0.05), legY, 0], color: C.walnut, grain: 'y' });
  } else {
    // steel sled frame: two legs + foot + top rail per side
    const lz = d / 2 - 0.08;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) k.add('paint', rbox(0.05, legH - 0.03, 0.05, 0.006), { at: [sx * lx, legY + 0.015, sz * lz], color: frameCol });
      k.add('paint', rbox(0.055, 0.03, d - 0.06, 0.008), { at: [sx * lx, y0 + 0.015, 0], color: frameCol });
      k.add('paint', rbox(0.05, 0.04, d - 0.1, 0.006), { at: [sx * lx, h / 2 - t - 0.02, 0], color: frameCol });
      // levelling feet
      for (const sz of [-1, 1]) k.add('plastic', cyl(0.018, 0.02, 0.008, 10), { at: [sx * lx, y0 + 0.004, sz * (d / 2 - 0.04)], color: C.black, cast: false });
    }
    // rear cross beam
    k.add('paint', rbox(w - 0.16, 0.06, 0.04, 0.006), { at: [0, h / 2 - t - 0.05, -d / 2 + 0.12], color: frameCol });
  }
  // modesty panel (perforated steel or wood)
  const mpH = Math.min(0.38, legH * 0.5);
  if (style === 1) k.add('wood', rbox(w - 0.14, mpH, 0.018, 0.004), { at: [0, h / 2 - t - mpH / 2, -d / 2 + 0.07], color: C.walnut, grain: 'x' });
  else k.add('perf', rbox(w - 0.2, mpH, 0.006, 0.002), { at: [0, h / 2 - t - mpH / 2 - 0.01, -d / 2 + 0.07], color: frameCol });
  // cable tray + cable drop
  if (k.q >= 1) {
    const trayW = Math.min(w * 0.6, 1.2);
    const ty = h / 2 - t - 0.1;
    k.add('paint', rbox(trayW, 0.004, 0.11, 0.001), { at: [0, ty - 0.05, -d / 2 + 0.16], color: C.charcoal, cast: k.smallCast });
    k.add('paint', rbox(trayW, 0.1, 0.004, 0.001), { at: [0, ty, -d / 2 + 0.105], color: C.charcoal, cast: k.smallCast });
    k.add('paint', rbox(trayW, 0.05, 0.004, 0.001), { at: [0, ty - 0.025, -d / 2 + 0.215], color: C.charcoal, cast: k.smallCast });
    // cables sagging out of the tray, down the back of a leg
    const cx = -lx + 0.06;
    k.add('plastic', tube([[cx + 0.1, ty - 0.04, -d / 2 + 0.16], [cx + 0.03, ty - 0.2, -d / 2 + 0.12], [cx, y0 + 0.25, -d / 2 + 0.1], [cx - 0.02, y0 + 0.01, -d / 2 + 0.03]], 0.007, 5, 6), { color: C.black, cast: k.smallCast });
    k.add('plastic', tube([[cx + 0.14, ty - 0.04, -d / 2 + 0.17], [cx + 0.06, ty - 0.25, -d / 2 + 0.13], [cx + 0.02, y0 + 0.2, -d / 2 + 0.11], [cx + 0.05, y0 + 0.008, -d / 2 + 0.02]], 0.005, 5, 6), { color: C.charcoal, cast: k.smallCast });
    // grommet
    k.add('plastic', cyl(0.03, 0.03, 0.004, 16), { at: [-w / 2 + 0.25, h / 2 + 0.001, -d / 2 + 0.08], color: C.charcoal, cast: false });
    k.add('plastic', cyl(0.024, 0.024, 0.005, 16), { at: [-w / 2 + 0.25, h / 2 + 0.002, -d / 2 + 0.08], color: C.black, cast: false });
  }
  // mobile pedestal (3 drawers) on the right
  if (w >= 1.15 && h > 0.55) {
    const pw = 0.4, pd = Math.min(0.56, d - 0.16), ph = legH - 0.05;
    const px = w / 2 - 0.12 - pw / 2 - (style === 1 ? 0.03 : 0.04), pz = d / 2 - pd / 2 - 0.06;
    const pcol = style === 1 ? C.charcoal : pick([C.white, C.offWhite], o.v);
    const bodyY = y0 + 0.05 + (ph - 0.03) / 2;
    k.add('paint', rbox(pw, ph - 0.03, pd, 0.008), { at: [px, bodyY, pz], color: pcol });
    const drawers = [0.14, 0.14, ph - 0.03 - 0.28 - 0.02];
    let dy = y0 + 0.05 + ph - 0.03;
    for (let i = 0; i < 3; i++) {
      const dh = drawers[i];
      const cyD = dy - dh / 2 - 0.004;
      k.add('paint', rbox(pw - 0.012, dh - 0.008, 0.018, 0.004), { at: [px, cyD, pz + pd / 2 + 0.008], color: i === 0 && o.color ? o.color : pcol });
      // recessed pull
      k.add('plastic', rbox(0.14, 0.014, 0.012, 0.004), { at: [px, cyD + dh / 2 - 0.03, pz + pd / 2 + 0.017], color: C.charcoal, cast: false });
      dy -= dh + 0.004;
    }
    k.add('chrome', cyl(0.009, 0.009, 0.01, 12), { at: [px + pw / 2 - 0.04, y0 + 0.05 + ph - 0.05, pz + pd / 2 + 0.019], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) caster(k, px + sx * (pw / 2 - 0.05), y0, pz + sz * (pd / 2 - 0.05), 0.022, 0, C.black);
    blob(k, pw * 1.05, pd * 1.05, px, pz);
  }
  blob(k, w * 0.98, d * 0.96);
}

// ───────────────────────────── office chair ─────────────────────────────
export function officeChair(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const s = Math.min(w / 0.66, d / 0.66, h / 1.1, 1.6);
  const R = Math.min(w, d) / 2 - 0.03 * s;
  const base = o.v % 2 === 0 ? 'chrome' : 'plastic';
  const baseCol = o.v % 2 === 0 ? C.steel : C.black;
  const upCol = accent(o, [C.charcoal, C.teal, C.navy, C.coralDeep]);
  const meshCol = o.v % 3 === 1 ? C.charcoal : C.black;
  const cr = 0.026 * s;
  // star base
  const hubY = y0 + cr * 2.6 + 0.02 * s;
  k.add(base, cyl(0.045 * s, 0.05 * s, 0.06 * s, 16), { at: [0, hubY + 0.01 * s, 0], color: baseCol });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const len = R - 0.02 * s;
    const arm = rbox(len, 0.03 * s, 0.045 * s, 0.012 * s, 2);
    arm.translate(len / 2, 0, 0);
    arm.rotateZ(-0.08);
    orient(arm, a, 0, 0, [0, hubY, 0]);
    k.add(base, arm, { color: baseCol });
    caster(k, Math.cos(a) * R, y0, -Math.sin(a) * R, cr, -a, C.black);
  }
  // gas lift + shroud
  const seatTop = y0 + Math.min(0.5 * s, h * 0.45);
  const seatT = 0.085 * s;
  const seatY = seatTop - seatT / 2;
  const liftTop = seatY - seatT / 2 - 0.05 * s;
  k.add('chrome', cyl(0.014 * s, 0.014 * s, liftTop - hubY, 12), { at: [0, (liftTop + hubY) / 2, 0], color: C.steel });
  k.add('plastic', cyl(0.028 * s, 0.03 * s, 0.13 * s, 14), { at: [0, hubY + 0.1 * s, 0], color: C.black });
  // mechanism + lever
  k.add('plastic', rbox(0.2 * s, 0.05 * s, 0.24 * s, 0.012 * s), { at: [0, liftTop + 0.02 * s, 0.01 * s], color: C.black });
  k.add('plastic', rbox(0.12 * s, 0.01 * s, 0.02 * s, 0.004), { at: [0.15 * s, liftTop + 0.01 * s, 0.06 * s], rot: [0, 0.3, 0], color: C.black, cast: k.smallCast });
  // seat: shell + padded cushion with waterfall front
  const sw = Math.min(w * 0.76, 0.52 * s), sd = Math.min(d * 0.72, 0.5 * s);
  k.add('plastic', rbox(sw * 0.96, 0.025 * s, sd * 0.96, 0.01 * s), { at: [0, seatY - seatT / 2 + 0.01 * s, 0.02 * s], color: C.black });
  k.add('fabric', rbox(sw, seatT * 0.8, sd, 0.034 * s, 3), { at: [0, seatY + seatT * 0.08, 0.02 * s], color: upCol });
  // backrest: frame tube + curved mesh panel
  const bw = Math.min(w * 0.7, 0.46 * s);
  const bBot = seatTop + 0.07 * s;
  const bTop = y0 + h - 0.01;
  const bh = bTop - bBot;
  const bz = -sd / 2 - 0.02 * s;
  const curve = (x: number): number => 0.06 * s * (x / (bw / 2)) ** 2;
  const panel = plane(bw - 0.03 * s, bh - 0.03 * s, k.lod(4, 8, 10, 12), k.lod(2, 6, 8, 10));
  const pp = panel.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i), y = pp.getY(i);
    const yn = y / bh;
    pp.setZ(i, curve(x) - 0.04 * s * Math.sin((yn + 0.5) * Math.PI) * 0.6 - yn * 0.05 * s);
  }
  panel.computeVertexNormals();
  const tilt = -0.12;
  k.add('fabric', twoSided(panel), { at: [0, bBot + bh / 2, bz], rot: [tilt, 0, 0], color: meshCol, uv: 'box', grain: 'x' });
  // frame loop
  const fr = 0.012 * s;
  const loop: V3[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ex = (bw / 2) * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.25);
    const ey = (bh / 2) * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.25);
    const yn = ey / bh;
    loop.push([ex, ey, curve(ex) - 0.04 * s * Math.sin((yn + 0.5) * Math.PI) * 0.6 - yn * 0.05 * s]);
  }
  const fg = tube(loop, fr, 6, k.lod(2, 3, 4, 5), true);
  k.add('plastic', fg, { at: [0, bBot + bh / 2, bz], rot: [tilt, 0, 0], color: C.black });
  // spine from seat to back + lumbar
  const spine = rbox(0.06 * s, bh * 0.55, 0.025 * s, 0.01 * s);
  k.add('plastic', spine, { at: [0, bBot + bh * 0.15, bz - 0.045 * s], rot: [tilt, 0, 0], color: C.black });
  k.add('plastic', rbox(0.06 * s, 0.025 * s, sd * 0.4, 0.01 * s), { at: [0, seatY - seatT / 2 - 0.01 * s, bz + sd * 0.12], color: C.black });
  k.add('plastic', rbox(bw * 0.7, 0.05 * s, 0.02 * s, 0.01 * s), { at: [0, bBot + bh * 0.28, bz + 0.012 * s], rot: [tilt, 0, 0], color: C.charcoal, cast: k.smallCast });
  // armrests
  if (k.q >= 0) {
    for (const sx of [-1, 1]) {
      const ax = sx * (sw / 2 + 0.02 * s);
      const armTop = seatTop + 0.21 * s;
      k.add('plastic', rbox(0.03 * s, armTop - seatY, 0.05 * s, 0.01 * s), { at: [ax, (armTop + seatY) / 2 - 0.01 * s, -0.04 * s], color: C.black });
      k.add('plastic', rbox(0.065 * s, 0.025 * s, 0.24 * s, 0.012 * s), { at: [ax, armTop, -0.01 * s], color: C.charcoal });
      k.add('plastic', rbox(0.025 * s, 0.025 * s, 0.14 * s, 0.008 * s), { at: [sx * (sw / 2 - 0.02 * s), seatY - seatT / 2 - 0.005 * s, -0.04 * s], color: C.black, cast: k.smallCast });
    }
  }
  blob(k, R * 2.1, R * 2.1);
}

// ───────────────────────────── monitor ─────────────────────────────
export function monitor(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const ph = Math.min(h * 0.74, w * 0.62);
  const pt = Math.min(0.022, d * 0.15);
  const pz = Math.min(d / 2 - pt / 2, 0.02);
  const pY = h / 2 - ph / 2;
  const body = o.v % 2 === 0 ? C.black : C.white;
  k.add('plastic', rbox(w, ph, pt, 0.004, 2), { at: [0, pY, pz], color: body });
  // rear housing bump
  k.add('plastic', rbox(w * 0.55, ph * 0.55, Math.min(0.035, d * 0.2), 0.012, 2), { at: [0, pY - ph * 0.05, pz - pt / 2 - Math.min(0.035, d * 0.2) / 2 + 0.004], color: body });
  // screen (inset, glowing)
  const bez = Math.min(0.008, w * 0.02);
  const chin = Math.min(0.022, ph * 0.08);
  const scr = plane(w - 2 * bez, ph - bez - chin);
  const sy = pY + (chin - bez) / 2;
  if (o.label) k.add('screen', scr, { at: [0, sy, pz + pt / 2 + 0.0008], uv: 'keep', rect: [0, 0, 1, 1], color: [1.15, 1.15, 1.15], material: labelMaterial('screen', o.label, o.v) });
  else k.add('screen', scr, { at: [0, sy, pz + pt / 2 + 0.0008], uv: 'keep', rect: sr(pick(SCREENS, o.v)), color: [1.15, 1.15, 1.15] });
  // power LED
  k.add('glow', plane(0.006, 0.003), { at: [w / 2 - 0.03, pY - ph / 2 + chin / 2, pz + pt / 2 + 0.0009], color: [0.4, 2.2, 3.2] });
  // stand neck + foot
  const footD = Math.min(d * 0.9, 0.2);
  const footW = Math.min(w * 0.45, 0.26);
  const neckTop = pY - ph * 0.05;
  const neckZ = pz - pt / 2 - 0.03;
  const neckH = neckTop - y0 - 0.01;
  k.add('metal', rbox(0.055, neckH, 0.02, 0.006), { at: [0, y0 + 0.01 + neckH / 2, Math.max(-d / 2 + 0.012, neckZ)], rot: [0.06, 0, 0], color: C.alu, grain: 'y' });
  k.add('metal', rbox(footW, 0.012, footD, 0.006, 2), { at: [0, y0 + 0.006, Math.max(-d / 2 + footD / 2, 0) - 0.01], color: C.alu });
  blob(k, footW * 1.2, footD * 1.1, 0, -0.01);
}

// ───────────────────────────── laptop ─────────────────────────────
export function laptop(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const bt = Math.min(0.016, h * 0.08);
  let a = (18 * Math.PI) / 180; // lid lean past vertical
  let L = Math.min(d / (1 + Math.sin(a)), (h - bt) / Math.cos(a));
  if (L < d * 0.55) {
    a = 0;
    L = Math.min(d, h - bt);
  }
  const bz = d / 2 - L / 2; // base sits at the front
  const shell = o.v % 2 === 0 ? C.alu : C.charcoal;
  k.add('metal', rbox(w, bt, L, 0.006, 2), { at: [0, y0 + bt / 2, bz], color: shell });
  k.add('print', plane(w * 0.9, L * 0.86), { at: [0, y0 + bt + 0.0006, bz + L * 0.02], rot: [-Math.PI / 2, 0, 0], uv: 'keep', rect: pr('keyboard'), color: o.v % 2 === 0 ? '#ffffff' : '#9aa0a8', cast: false });
  // lid (hinged at the back edge)
  const hz = bz - L / 2;
  const lt = 0.006;
  const lidGeo = rbox(w, L, lt, 0.004, 2);
  lidGeo.translate(0, L / 2, -lt / 2);
  lidGeo.rotateX(-a);
  lidGeo.translate(0, y0 + bt, hz + lt);
  k.add('metal', lidGeo, { color: shell });
  const scr = plane(w * 0.93, L * 0.88);
  scr.translate(0, L / 2 + L * 0.01, 0.0008);
  scr.rotateX(-a);
  scr.translate(0, y0 + bt, hz + lt);
  if (o.label) k.add('screen', scr, { uv: 'keep', rect: [0, 0, 1, 1], color: [1.1, 1.1, 1.1], material: labelMaterial('screen', o.label, o.v) });
  else k.add('screen', scr, { uv: 'keep', rect: sr(pick(['code', 'sheet', 'call', 'wallpaper'] as ScreenCell[], o.v)), color: [1.1, 1.1, 1.1] });
  blob(k, w * 1.05, L * 1.05, 0, bz);
}

// ───────────────────────────── desk lamp ─────────────────────────────
export function deskLamp(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const col = accent(o, [C.black, C.coralDeep, C.white, C.teal]);
  const br = Math.min(w, d) * 0.38;
  const bz = -d / 2 + br + 0.005;
  k.add('paint', cyl(br, br * 1.04, 0.022, 24), { at: [0, y0 + 0.011, bz], color: col });
  k.add('plastic', cyl(br * 0.25, br * 0.25, 0.012, 12), { at: [0, y0 + 0.028, bz], color: C.charcoal });
  // arms: base pivot → elbow → head
  const p0: V3 = [0, y0 + 0.035, bz];
  const shadeL = Math.min(0.16, d * 0.45, h * 0.35);
  const shR = Math.min(0.06, w * 0.32);
  const head: V3 = [0, y0 + h - shR * 0.6 - 0.01, d / 2 - shadeL * 0.85];
  const elbow: V3 = [0, y0 + h * 0.62, bz - 0.02];
  for (const sx of [-1, 1]) {
    k.addAll('metal', pipe([[sx * 0.012, p0[1], p0[2]], [sx * 0.012, elbow[1], elbow[2]]], 0.0055, 8), { color: col });
    k.addAll('metal', pipe([[sx * 0.012, elbow[1], elbow[2]], [sx * 0.012, head[1], head[2] - 0.02]], 0.0055, 8), { color: col });
  }
  // springs
  k.addAll('chrome', pipe([[0.024, p0[1] + 0.06, p0[2] + 0.01], [0.024, elbow[1] - 0.06, elbow[2] + 0.02]], 0.003, 6), { color: C.steel, cast: k.smallCast });
  k.add('plastic', sphere(0.016, 12, 10), { at: elbow, color: C.charcoal });
  k.add('plastic', cyl(0.014, 0.014, 0.035, 12), { at: [0, head[1], head[2] - 0.02], rot: [0, 0, Math.PI / 2], color: C.charcoal });
  // shade: cone opening down-forward
  const shade = lathe([[0.012, 0], [0.018, 0.012], [shR * 0.75, shadeL * 0.55], [shR, shadeL]], k.lod(12, 16, 24, 28));
  shade.rotateX(Math.PI); // opening down
  shade.translate(0, shadeL * 0.3, 0);
  orient(shade, 0, -0.6, 0, [0, head[1] + 0.01, head[2] + 0.02]);
  k.add('paint', shade, { color: col });
  // glowing bulb disc inside the opening
  const bulb = new THREE.CircleGeometry(shR * 0.82, 20);
  bulb.rotateX(Math.PI / 2);
  bulb.translate(0, -shadeL * 0.68, 0);
  orient(bulb, 0, -0.6, 0, [0, head[1] + 0.01, head[2] + 0.02]);
  k.add('glow', bulb, { color: [6, 5.2, 4] });
  blob(k, br * 2.4, br * 2.4, 0, bz);
}

// ───────────────────────────── paper stack ─────────────────────────────
export function paperStack(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  let y = y0;
  const n = Math.max(1, Math.round(h / 0.03));
  const th = h / n;
  for (let i = 0; i < n; i++) {
    const folder = i % 3 === 1;
    const sw = w * (0.86 + k.r(-0.03, 0.03));
    const sd = d * (0.86 + k.r(-0.03, 0.03));
    const yaw = k.r(-0.06, 0.06);
    const geo = rbox(sw, th * 0.96, sd, 0.002, 1);
    orient(geo, yaw, 0, 0, [k.r(-0.01, 0.01), y + th / 2, k.r(-0.01, 0.01)]);
    if (folder) k.add('paint', geo, { color: pick([C.tealDeep, C.coral, C.mustard, C.navy], o.v + i) });
    else k.add('print', geo, { faces: { py: pr('paper') }, rect: pr('paperEdge'), color: '#ffffff' });
    y += th;
  }
  // binder clip
  if (k.q >= 1) k.add('paint', rbox(0.035, 0.012, 0.02, 0.003), { at: [0, y0 + h - 0.006, -d * 0.42], color: C.black, cast: false });
  blob(k, w * 0.95, d * 0.95);
}

// ───────────────────────────── desk clutter ─────────────────────────────
export function deskClutter(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const s = Math.min(1.4, w / 0.46, d / 0.28, h / 0.15);
  const seg = k.lod(10, 16, 20, 24);
  // mug
  const mx = -w / 2 + 0.06 * s, mz = d / 2 - 0.07 * s;
  const mugCol = accent(o, [C.coral, C.teal, C.white, C.mustard]);
  const mug = lathe([[0, 0], [0.036 * s, 0], [0.04 * s, 0.004 * s], [0.04 * s, 0.095 * s], [0.036 * s, 0.095 * s], [0.035 * s, 0.012 * s], [0, 0.012 * s]], seg);
  k.add('gloss', mug, { at: [mx, y0, mz], color: mugCol, uv: 'cyl' });
  k.add('gloss', torus(0.025 * s, 0.007 * s, 6, 12, Math.PI), { at: [mx + 0.04 * s, y0 + 0.05 * s, mz], rot: [0, 0, -Math.PI / 2], color: mugCol });
  k.add('soil', cyl(0.034 * s, 0.034 * s, 0.002, seg), { at: [mx, y0 + 0.08 * s, mz], color: [0.35, 0.22, 0.14], cast: false });
  // pen cup with pens
  const px = w / 2 - 0.06 * s, pz = -d / 2 + 0.06 * s;
  k.add('metal', cyl(0.035 * s, 0.032 * s, 0.1 * s, seg, true), { at: [px, y0 + 0.05 * s, pz], color: C.charcoal, uv: 'cyl' });
  k.add('metal', cyl(0.032 * s, 0.032 * s, 0.004, seg), { at: [px, y0 + 0.004, pz], color: C.charcoal });
  const pens = [C.navy, C.coralDeep, C.black, C.teal];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    const g = cyl(0.0045 * s, 0.0045 * s, 0.14 * s, 6);
    orient(g, a, 0.18, 0, [px + Math.cos(a) * 0.012 * s, y0 + 0.08 * s, pz + Math.sin(a) * 0.012 * s]);
    k.add('plastic', g, { color: pens[i], cast: k.smallCast });
  }
  // sticky notes pad + one stuck note
  const sc = pick(['#ffe36e', '#ff9ec4', '#9fe3d8'], o.v);
  const pad = rbox(0.076 * s, 0.018 * s, 0.076 * s, 0.002);
  orient(pad, 0.25, 0, 0, [-0.02 * s, y0 + 0.009 * s, d / 2 - 0.06 * s]);
  k.add('print', pad, { faces: { py: pr('sticky') }, rect: pr('paperEdge'), color: sc, cast: k.smallCast });
  // stapler
  const sx = 0.06 * s, sz = -d / 2 + 0.07 * s;
  const base = rbox(0.15 * s, 0.014 * s, 0.035 * s, 0.006 * s);
  orient(base, -0.35, 0, 0, [sx, y0 + 0.007 * s, sz]);
  k.add('plastic', base, { color: C.black, cast: k.smallCast });
  const top = rbox(0.15 * s, 0.026 * s, 0.032 * s, 0.012 * s);
  orient(top, -0.35, 0, 0.05, [sx, y0 + 0.03 * s, sz]);
  k.add('paint', top, { color: pick([C.coralDeep, C.black, C.teal], o.v + 1), cast: k.smallCast });
  // phone (screen down-ish) on high detail
  if (k.q >= 2) {
    const ph = rbox(0.072 * s, 0.008 * s, 0.15 * s, 0.006 * s, 2);
    orient(ph, 0.5, 0, 0, [0.12 * s, y0 + 0.004 * s, d / 2 - 0.1 * s]);
    k.add('gloss', ph, { color: C.black, cast: k.smallCast });
  }
  blob(k, w * 0.9, d * 0.9);
}

// ───────────────────────────── cubicle wall ─────────────────────────────
/** Modular partition: ~1.5 m fabric panels between aluminium posts (long runs stay believable). */
export function cubicleWall(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const fab = accent(o, ['#7d8c99', C.tealDeep, '#9a9288', '#5f6f86']);
  const frame = C.alu;
  const post = Math.min(0.035, w / 6);
  const kick = Math.min(0.09, h * 0.1);
  const cap = 0.03;
  const glassH = o.v % 2 === 1 ? Math.min(0.4, h * 0.28) : 0;
  const n = Math.max(1, Math.round(w / 1.5));
  const m = w / n;
  // posts at every module joint, continuous cap + kick
  for (let i = 0; i <= n; i++) {
    const x = Math.max(-w / 2 + post / 2, Math.min(w / 2 - post / 2, -w / 2 + i * m));
    k.add('metal', rbox(post, h - cap * 0.5, d, 0.008), { at: [x, -cap * 0.25, 0], color: frame, grain: 'y' });
  }
  k.add('metal', rbox(w, cap, d, 0.012), { at: [0, h / 2 - cap / 2, 0], color: frame });
  k.add('plastic', rbox(w - 2 * post, kick, d * 0.9, 0.004), { at: [0, y0 + kick / 2, 0], color: C.charcoal });
  const fabBot = y0 + kick;
  const fabTop = h / 2 - cap - glassH;
  const fabH = fabTop - fabBot;
  const rows = fabH > 1.0 ? 2 : 1;
  const tileH = (fabH - (rows - 1) * 0.02) / rows;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + (i + 0.5) * m;
    const tw = m - post;
    for (let r = 0; r < rows; r++) {
      const cy = fabBot + tileH / 2 + r * (tileH + 0.02);
      k.add('fabric', rbox(tw, tileH, d * 0.82, 0.012, 2), { at: [cx, cy, 0], color: fab });
      if (r < rows - 1) k.add('metal', rbox(tw, 0.02, d * 0.86, 0.004), { at: [cx, cy + tileH / 2 + 0.01, 0], color: frame });
    }
    if (glassH > 0) {
      k.add('metal', rbox(tw, 0.02, d * 0.9, 0.004), { at: [cx, fabTop + 0.01, 0], color: frame });
      k.add('clear', rbox(tw, glassH - 0.02, 0.008), { at: [cx, fabTop + 0.02 + (glassH - 0.02) / 2, 0], color: [0.1, 0.15, 0.16] });
    }
    // pinned papers on both faces
    if (k.q >= 1) {
      for (const side of [1, -1]) {
        if (k.rand() < 0.4) continue;
        const px = cx + k.r(-tw * 0.3, tw * 0.3);
        const py = fabBot + fabH * k.r(0.45, 0.75);
        const cell = pick(['paper', 'notice', 'calendar', 'sticky'], Math.floor(k.rand() * 4));
        const sw = cell === 'sticky' ? 0.076 : 0.21, sh = cell === 'sticky' ? 0.076 : 0.27;
        k.add('print', plane(sw, sh), { at: [px, py, side * (d * 0.41 + 0.002)], rot: [0, side > 0 ? 0 : Math.PI, k.r(-0.06, 0.06)], uv: 'keep', rect: pr(cell), color: cell === 'sticky' ? '#ffe36e' : '#ffffff', cast: false });
        k.add('plastic', sphere(0.006, 6, 4), { at: [px, py + sh / 2 - 0.015, side * (d * 0.41 + 0.004)], color: pick([C.coral, C.teal, C.mustard], i), cast: false });
      }
    }
  }
  blob(k, w, d * 2.4);
}

// ───────────────────────────── filing cabinet ─────────────────────────────
export function filingCabinet(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const col = accent(o, [C.putty, C.charcoal, C.white, C.tealDeep]);
  const plinth = 0.045;
  k.add('paint', rbox(w, h - plinth, d - 0.02, 0.006), { at: [0, y0 + plinth + (h - plinth) / 2, -0.01], color: col });
  k.add('plastic', rbox(w - 0.04, plinth, d - 0.06), { at: [0, y0 + plinth / 2, -0.02], color: C.black });
  const n = Math.max(2, Math.round((h - plinth) / 0.32));
  const dh = (h - plinth - 0.02) / n;
  for (let i = 0; i < n; i++) {
    const cy = y0 + plinth + 0.01 + dh * (i + 0.5);
    k.add('paint', rbox(w - 0.016, dh - 0.008, 0.02, 0.004), { at: [0, cy, d / 2 - 0.012], color: col });
    // handle + label holder
    const hy = cy + dh * 0.18;
    k.add('chrome', rbox(Math.min(0.14, w * 0.35), 0.016, 0.022, 0.006), { at: [0, hy, d / 2 + 0.008], color: C.steel, cast: k.smallCast });
    k.add('chrome', rbox(0.09, 0.04, 0.004, 0.002), { at: [0, hy + 0.05, d / 2 - 0.0005], color: C.steel, cast: false });
    k.add('print', plane(0.08, 0.032), { at: [0, hy + 0.05, d / 2 + 0.0018], uv: 'keep', rect: pr('drawerTag'), cast: false });
  }
  k.add('chrome', cyl(0.01, 0.01, 0.012, 12), { at: [w / 2 - 0.05, h / 2 - 0.035, d / 2 - 0.003], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
  blob(k, w * 1.08, d * 1.05);
}

// ───────────────────────────── bookshelf ─────────────────────────────
const BOOK_SIDE = (i: number): readonly [number, number, number, number] => {
  const r = pr(`book${i}`);
  return [r[0] + r[2] * 0.05, r[1], r[2] * 0.08, r[3]];
};

/** Fill a shelf bay [x0,x1] at floor y with books/binders/objects. */
function fillBooks(k: Kit, x0: number, x1: number, y: number, maxH: number, depth: number, zBack: number, density = 1): void {
  let x = x0 + 0.01;
  while (x < x1 - 0.03) {
    const roll = k.rand();
    if (roll < 0.06 * density && x1 - x > 0.25 && k.q >= 1) {
      // decorative object: vase or small box
      if (k.rand() < 0.5) {
        const vr = Math.min(0.05, maxH * 0.25);
        const vh = Math.min(maxH * 0.75, 0.22);
        const vase = lathe([[0, 0], [vr * 0.7, 0], [vr, vh * 0.3], [vr * 0.6, vh * 0.85], [vr * 0.5, vh], [vr * 0.42, vh]], k.lod(10, 14, 18, 20));
        k.add('gloss', vase, { at: [x + vr + 0.01, y, zBack + depth * 0.5], color: pick([C.terracotta, C.white, C.tealDeep, C.mustard], Math.floor(k.rand() * 4)), uv: 'cyl' });
        x += vr * 2 + 0.05;
      } else {
        const bw = 0.16, bh = Math.min(maxH * 0.5, 0.12);
        k.add('cardboard', rbox(bw, bh, depth * 0.8, 0.003), { at: [x + bw / 2 + 0.01, y + bh / 2, zBack + depth * 0.5], color: [0.95, 0.9, 0.85] });
        x += bw + 0.03;
      }
      continue;
    }
    if (roll < 0.16 * density && x1 - x > 0.2) {
      // horizontal stack
      const n = 2 + Math.floor(k.rand() * 3);
      let sy = y;
      const sw = 0.17 + k.r(0, 0.05);
      for (let i = 0; i < n; i++) {
        const bh = 0.025 + k.r(0, 0.02);
        const bi = Math.floor(k.rand() * 16);
        const g = rbox(sw, bh, depth * k.r(0.7, 0.85), 0.002, 1);
        orient(g, k.r(-0.08, 0.08), 0, 0, [x + sw / 2 + 0.01, sy + bh / 2, zBack + depth * 0.45]);
        k.add('print', g, { faces: { pz: BOOK_SIDE(bi), py: BOOK_SIDE(bi), ny: BOOK_SIDE(bi), nz: BOOK_SIDE(bi) }, rect: pr('paperEdge'), cast: k.smallCast });
        sy += bh;
        if (sy > y + maxH * 0.6) break;
      }
      x += sw + 0.03;
      continue;
    }
    if (roll < 0.28 * density && maxH > 0.27) {
      // binders
      const n = 2 + Math.floor(k.rand() * 3);
      const bi = Math.floor(k.rand() * 4);
      for (let i = 0; i < n && x < x1 - 0.06; i++) {
        const bh = Math.min(maxH * 0.94, 0.32);
        const bw = 0.06;
        k.add('print', rbox(bw, bh, depth * 0.92, 0.003, 1), { at: [x + bw / 2, y + bh / 2, zBack + depth * 0.47], faces: { pz: pr(`binder${bi}`) }, rect: BOOK_SIDE(bi * 4 % 16), cast: k.smallCast });
        x += bw + 0.002;
      }
      x += 0.01;
      continue;
    }
    // run of upright books
    const n = 3 + Math.floor(k.rand() * 7);
    for (let i = 0; i < n && x < x1 - 0.03; i++) {
      const bw = 0.018 + k.rand() * 0.035;
      const bh = Math.min(maxH * 0.96, maxH * (0.6 + k.rand() * 0.35), 0.34);
      const bd = depth * (0.62 + k.rand() * 0.3);
      const bi = Math.floor(k.rand() * 16);
      const lean = i === n - 1 && k.rand() < 0.3 ? 0.12 : 0;
      const g = rbox(bw, bh, bd, 0.0015, 1);
      g.translate(0, bh / 2, 0);
      orient(g, 0, 0, -lean, [x + bw / 2 + (lean ? 0.02 : 0), y, zBack + depth - bd / 2 - 0.01]);
      k.add('print', g, { faces: { pz: pr(`book${bi}`), py: pr('paperEdge'), px: BOOK_SIDE(bi), nx: BOOK_SIDE(bi) }, rect: BOOK_SIDE(bi), cast: k.smallCast });
      x += bw + 0.001 + (lean ? 0.04 : 0);
    }
    x += 0.012 + k.rand() * 0.03;
  }
}

export function bookshelf(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const wood = pick([C.oak, C.walnut, C.birch, C.white], o.v);
  const slot = o.v % 4 === 3 ? 'paint' : 'wood';
  const t = 0.022;
  const kick = 0.07;
  const back = o.v % 4 === 3 ? C.white : pick([C.oak, C.walnut, C.birch], o.v);
  for (const sx of [-1, 1]) k.add(slot, rbox(t, h, d, 0.004), { at: [sx * (w / 2 - t / 2), 0, 0], color: wood, grain: 'y' });
  k.add(slot, rbox(w, t, d, 0.004), { at: [0, h / 2 - t / 2, 0], color: wood, grain: 'x' });
  k.add('plastic', rbox(w - 2 * t, kick, d - 0.04), { at: [0, y0 + kick / 2, -0.02], color: C.black });
  k.add(slot === 'paint' ? 'paint' : 'wood', rbox(w - 2 * t, h - t, 0.008), { at: [0, -t / 2, -d / 2 + 0.004], color: shadeBack(back), grain: 'y' });
  const inner = h - t - kick;
  const n = Math.max(2, Math.round(inner / 0.36));
  const bay = (inner - (n - 1) * t) / n;
  const cols = w > 1.2 ? Math.round(w / 0.9) : 1;
  for (let i = 0; i < n; i++) {
    const fy = y0 + kick + i * (bay + t);
    k.add(slot, rbox(w - 2 * t, t, d - 0.012, 0.003), { at: [0, fy - (i === 0 ? 0 : t / 2) + (i === 0 ? -t / 2 + t / 2 : 0), 0.004], color: wood, grain: 'x' });
    const bottom = i === 0 ? fy + t / 2 : fy + t / 2 - t / 2;
    for (let c = 0; c < cols; c++) {
      const bx0 = -w / 2 + t + c * ((w - 2 * t) / cols);
      const bx1 = bx0 + (w - 2 * t) / cols - (c < cols - 1 ? t : 0);
      fillBooks(k, bx0, bx1, bottom, bay - t * 0.5, d - 0.03, -d / 2 + 0.012, k.q >= 1 ? 1 : 0.6);
    }
  }
  // vertical dividers
  for (let c = 1; c < cols; c++) {
    const x = -w / 2 + t + c * ((w - 2 * t) / cols) - t / 2;
    k.add(slot, rbox(t, inner, d - 0.012, 0.003), { at: [x, y0 + kick + inner / 2, 0.004], color: wood, grain: 'y' });
  }
  blob(k, w * 1.06, d * 1.1);
}

function shadeBack(c: V3 | string): V3 {
  const l = typeof c === 'string' ? new THREE.Color(c) : new THREE.Color(c[0], c[1], c[2]);
  return [l.r * 0.82, l.g * 0.82, l.b * 0.82];
}

// ───────────────────────────── shelf unit (industrial) ─────────────────────────────
export function shelfUnit(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const frame = accent(o, [C.charcoal, C.alu, C.tealDeep]);
  const p = 0.035;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.add('perf', rbox(p, h, p, 0.003), { at: [sx * (w / 2 - p / 2), 0, sz * (d / 2 - p / 2)], color: frame, grain: 'y' });
    k.add('plastic', rbox(p * 1.3, 0.01, p * 1.3), { at: [sx * (w / 2 - p / 2), y0 + 0.005, sz * (d / 2 - p / 2)], color: C.black, cast: false });
  }
  const n = Math.max(2, Math.round(h / 0.45));
  const gap = (h - 0.12) / (n - 1);
  for (let i = 0; i < n; i++) {
    const y = y0 + 0.1 + i * gap;
    const deck = o.v % 2 === 0 ? 'paint' : 'wood';
    k.add(deck, rbox(w - 0.01, 0.02, d - 0.01, 0.003), { at: [0, y, 0], color: deck === 'wood' ? C.pine : frame });
    for (const sz of [-1, 1]) k.add('paint', rbox(w - 0.01, 0.04, 0.012, 0.003), { at: [0, y - 0.01, sz * (d / 2 - 0.006)], color: frame });
    if (i === n - 1) break;
    // contents
    const bayH = gap - 0.03;
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.12) {
      const r = k.rand();
      if (r < 0.45) {
        const bw = Math.min(w / 2 - 0.04 - x, 0.22 + k.rand() * 0.2);
        const bh = Math.min(bayH * 0.9, 0.16 + k.rand() * 0.18);
        const bd = d * k.r(0.6, 0.85);
        const g = rbox(bw, bh, bd, 0.004);
        orient(g, k.r(-0.05, 0.05), 0, 0, [x + bw / 2, y + 0.01 + bh / 2, k.r(-0.03, 0.03)]);
        k.add('cardboard', g, { color: jitter(k, '#ffffff', 0.08), cast: k.smallCast });
        if (k.q >= 1) k.add('print', plane(Math.min(0.1, bw * 0.6), 0.06), { at: [x + bw / 2, y + 0.01 + bh * 0.6, bd / 2 + 0.002], uv: 'keep', rect: pr(k.rand() < 0.3 ? 'fragile' : 'label'), cast: false });
        x += bw + 0.03;
      } else if (r < 0.75) {
        // plastic tote
        const bw = Math.min(w / 2 - 0.04 - x, 0.3);
        const bh = Math.min(bayH * 0.8, 0.18);
        const tc = pick([C.teal, C.mustard, C.slate, C.coral], Math.floor(k.rand() * 4));
        k.add('plastic', rbox(bw, bh, d * 0.75, 0.012, 2), { at: [x + bw / 2, y + 0.01 + bh / 2, 0], color: tc, cast: k.smallCast });
        k.add('print', plane(0.08, 0.04), { at: [x + bw / 2, y + 0.01 + bh * 0.6, d * 0.375 + 0.002], uv: 'keep', rect: pr('drawerTag'), cast: false });
        x += bw + 0.03;
      } else {
        const nb = 3 + Math.floor(k.rand() * 4);
        const bi = Math.floor(k.rand() * 4);
        for (let b = 0; b < nb && x < w / 2 - 0.08; b++) {
          const bh = Math.min(bayH * 0.9, 0.3);
          k.add('print', rbox(0.055, bh, d * 0.7, 0.003), { at: [x + 0.03, y + 0.01 + bh / 2, 0], faces: { pz: pr(`binder${bi}`) }, rect: BOOK_SIDE(bi * 4), cast: k.smallCast });
          x += 0.057;
        }
        x += 0.03;
      }
    }
  }
  blob(k, w * 1.05, d * 1.1);
}

// ───────────────────────────── locker ─────────────────────────────
export function locker(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const col = accent(o, [C.tealDeep, C.slate, C.coralDeep, C.putty]);
  const plinth = 0.08;
  k.add('paint', rbox(w, h - plinth, d - 0.02, 0.006), { at: [0, y0 + plinth + (h - plinth) / 2, -0.01], color: shadeBack(typeof col === 'string' ? col : '#888') });
  k.add('plastic', rbox(w - 0.03, plinth, d - 0.05), { at: [0, y0 + plinth / 2, -0.02], color: C.black });
  const n = Math.max(1, Math.round(w / 0.3));
  const dw = (w - 0.02) / n;
  const doorH = h - plinth - 0.03;
  const tiers = doorH > 1.3 && o.v % 2 === 1 ? 2 : 1;
  const th = doorH / tiers;
  for (let i = 0; i < n; i++) {
    for (let t = 0; t < tiers; t++) {
      const cx = -w / 2 + 0.01 + dw * (i + 0.5);
      const cy = y0 + plinth + 0.015 + th * (t + 0.5);
      k.add('paint', rbox(dw - 0.008, th - 0.008, 0.018, 0.004), { at: [cx, cy, d / 2 - 0.01], color: col });
      // vent slots
      for (const vy of [cy + th / 2 - 0.1, cy - th / 2 + 0.1]) {
        if (th < 0.5 && vy < cy) continue;
        k.add('print', plane(Math.min(0.12, dw * 0.55), 0.1), { at: [cx, vy, d / 2 + 0.0002], uv: 'keep', rect: pr('vent'), color: typeof col === 'string' ? col : '#ffffff', cast: false });
      }
      // handle + tag
      k.add('chrome', rbox(0.022, 0.1, 0.022, 0.006), { at: [cx + dw / 2 - 0.045, cy + Math.min(0.1, th * 0.12), d / 2 + 0.01], color: C.steel, cast: k.smallCast });
      k.add('print', plane(0.06, 0.04), { at: [cx, cy + th / 2 - 0.2, d / 2 + 0.0003], uv: 'keep', rect: pr(`locker${(i * tiers + t) % 8}`), cast: false });
    }
  }
  blob(k, w * 1.04, d * 1.08);
}

// ───────────────────────────── printer ─────────────────────────────
export function printer(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const body = '#e9eaec';
  const bodyH = Math.min(h, 0.55, Math.max(0.35, h * 0.55));
  const standH = h - bodyH;
  if (standH > 0.08) {
    k.add('paint', rbox(w * 0.96, standH, d * 0.9, 0.006), { at: [0, y0 + standH / 2, -d * 0.04], color: C.charcoal });
    k.add('paint', rbox(w * 0.94, standH - 0.06, 0.012), { at: [0, y0 + standH / 2 + 0.01, d * 0.41 + 0.005], color: C.slate });
    k.add('chrome', rbox(0.12, 0.014, 0.02, 0.005), { at: [0, y0 + standH - 0.06, d * 0.41 + 0.02], color: C.steel, cast: false });
  }
  const by = y0 + standH;
  const lowerH = bodyH * 0.55;
  // lower body with two paper trays
  k.add('plastic', rbox(w, lowerH, d, 0.02, 2), { at: [0, by + lowerH / 2, 0], color: body });
  for (let i = 0; i < 2; i++) {
    const ty = by + 0.05 + i * (lowerH * 0.38);
    k.add('plastic', rbox(w - 0.04, 0.005, 0.004), { at: [0, ty + lowerH * 0.17, d / 2 + 0.0005], color: '#b9bcc1', cast: false });
    k.add('plastic', rbox(0.12, 0.018, 0.016, 0.006), { at: [0, ty + 0.03, d / 2 + 0.006], color: C.charcoal, cast: false });
  }
  // output gap (dark) + printed sheets
  const gapY = by + lowerH + 0.03;
  k.add('plastic', rbox(w * 0.8, 0.06, d * 0.75), { at: [-w * 0.04, gapY, 0.02], color: C.charcoal });
  k.add('print', rbox(w * 0.5, 0.008, d * 0.5, 0.001), { at: [-w * 0.08, gapY - 0.025, d * 0.12], faces: { py: pr('paper') }, rect: pr('paperEdge'), cast: false });
  // upper body (scanner) with lid
  const upY = gapY + 0.03;
  const upH = by + bodyH - upY;
  k.add('plastic', rbox(w, upH - 0.02, d * 0.92, 0.016, 2), { at: [0, upY + (upH - 0.02) / 2, -d * 0.04], color: body });
  k.add('plastic', rbox(w * 0.98, 0.022, d * 0.88, 0.01, 2), { at: [0, upY + upH - 0.012, -d * 0.05], color: '#d9dbde' });
  // side pillar (left)
  k.add('plastic', rbox(w * 0.1, 0.06, d * 0.8, 0.01), { at: [w * 0.45, gapY, -0.02], color: body });
  // tilted control panel
  const pw = w * 0.42;
  const panel = rbox(pw, 0.018, 0.12, 0.006);
  orient(panel, 0, 0.5, 0, [w * 0.22, upY + upH - 0.04, d / 2 - 0.02]);
  k.add('plastic', panel, { color: C.charcoal });
  const pp = plane(pw * 0.96, 0.11);
  pp.rotateX(-Math.PI / 2);
  orient(pp, 0, 0.5, 0, [w * 0.22, upY + upH - 0.0305, d / 2 - 0.02]);
  k.add('print', pp, { uv: 'keep', rect: pr('panel'), cast: false });
  const lcd = plane(pw * 0.42, 0.045);
  lcd.rotateX(-Math.PI / 2);
  orient(lcd, 0, 0.5, 0, [w * 0.22 - pw * 0.24, upY + upH - 0.03, d / 2 - 0.02]);
  k.add('screen', lcd, { uv: 'keep', rect: sr('lcd0'), color: [1.3, 1.3, 1.3] });
  // status LED
  k.add('glow', sphere(0.004, 6, 4), { at: [w * 0.44, upY + upH - 0.04, d / 2 + 0.01], color: [0.4, 3, 1], blink: [0.35, (o.v * 0.37) % 1] });
  blob(k, w * 1.05, d * 1.05);
}

