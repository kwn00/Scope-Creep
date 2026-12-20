/** Lounge, kitchen and meeting furniture. */
import * as THREE from 'three';
import { type Kit, type V3, cyl, extrude, lathe, pipe, plane, rbox, roundedRectShape, sphere, torus, tube } from '../kit';
import { pr, sr, type ScreenCell } from '../atlas';
import { labelMaterial } from '../materials';
import { rugRect } from '../textures';
import { C, type ModelOpts, accent, blob, caster, jitter, orient, pick, shadeOf } from './common';

// ───────────────────────────── sofa / armchair ─────────────────────────────
function upholstered(k: Kit, o: ModelOpts, seats: number): void {
  const { w, h, d, y0 } = k;
  const fab = accent(o, [C.tealDeep, '#c9654e', '#7b8590', C.navy, C.mustard]);
  const fabDark: V3 = jitter(k, fab, 0);
  const tuftCol: V3 = [fabDark[0] * 0.55, fabDark[1] * 0.55, fabDark[2] * 0.55];
  const style = o.v % 2;
  const legH = style === 0 ? 0.13 : 0.06;
  const armW = Math.min(0.2, w * 0.14);
  const baseH = Math.min(0.2, h * 0.25);
  const baseY = y0 + legH + baseH / 2;
  const backD = Math.min(0.2, d * 0.24);
  const armH = Math.min(h * 0.78, 0.64) - legH;
  // legs
  const lx = w / 2 - 0.07, lz = d / 2 - 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    if (style === 0) {
      const g = cyl(0.018, 0.012, legH, 10);
      g.translate(0, -legH / 2, 0);
      orient(g, 0, sz * 0.12, -sx * 0.12, [sx * lx, y0 + legH, sz * lz]);
      k.add('wood', g, { color: C.walnut, grain: 'y' });
    } else {
      k.add('metal', rbox(0.04, legH, 0.04, 0.006), { at: [sx * lx, y0 + legH / 2, sz * lz], color: C.charcoal });
    }
  }
  // base platform
  k.add('fabric', rbox(w, baseH, d, 0.03, 2), { at: [0, baseY, 0], color: fab });
  // arms
  for (const sx of [-1, 1]) {
    k.add('fabric', rbox(armW, armH, d, style === 0 ? 0.07 : 0.04, 3), { at: [sx * (w / 2 - armW / 2), y0 + legH + armH / 2, 0], color: fab });
  }
  // back frame
  const backH = h - legH;
  k.add('fabric', rbox(w - 2 * armW + 0.02, backH, backD, 0.05, 3), { at: [0, y0 + legH + backH / 2, -d / 2 + backD / 2], color: fab });
  // seat cushions
  const innerW = w - 2 * armW;
  const cw = innerW / seats;
  const seatD = d - backD - 0.02;
  const cushH = Math.min(0.15, h * 0.18);
  const seatTop = baseY + baseH / 2;
  for (let i = 0; i < seats; i++) {
    const cx = -innerW / 2 + cw * (i + 0.5);
    const g = rbox(cw - 0.012, cushH, seatD, 0.055, 3);
    // puff the top a little
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let j = 0; j < p.count; j++) {
      const y = p.getY(j);
      if (y > 0) {
        const fx = 1 - Math.pow(Math.abs(p.getX(j)) / (cw / 2), 2);
        const fz = 1 - Math.pow(Math.abs(p.getZ(j)) / (seatD / 2), 2);
        p.setY(j, y + Math.max(0, fx * fz) * 0.018);
      }
    }
    g.computeVertexNormals();
    k.add('fabric', g, { at: [cx, seatTop + cushH / 2 - 0.01, d / 2 - seatD / 2 - 0.005], color: fab });
    // back cushion (leaning) with tufting
    const bh = Math.min(backH - baseH - cushH + 0.02, 0.48);
    const bc = rbox(cw - 0.02, bh, 0.15, 0.06, 3);
    orient(bc, 0, -0.16, 0, [cx, seatTop + cushH + bh / 2 - 0.03, -d / 2 + backD + 0.06]);
    k.add('fabric', bc, { color: fab });
    if (k.q >= 1) {
      const rows = 2, cols = Math.max(2, Math.round(cw / 0.22));
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const bx = cx - (cw - 0.12) / 2 + (c + (r % 2 ? 0.5 : 0)) * ((cw - 0.12) / Math.max(1, cols - (r % 2 ? 0 : 1)));
        if (Math.abs(bx - cx) > cw / 2 - 0.06) continue;
        const by = seatTop + cushH + bh * (0.35 + r * 0.32) - 0.03;
        const bzz = -d / 2 + backD + 0.06 + 0.075 + Math.sin(0.16) * (by - (seatTop + cushH + bh / 2 - 0.03)) - 0.004;
        k.add('fabric', sphere(0.011, 8, 6), { at: [bx, by, bzz], color: tuftCol, cast: false });
      }
    }
  }
  // throw pillow
  if (seats >= 2 && k.q >= 1) {
    const pc = pick([C.mustard, C.coral, C.offWhite, C.teal], o.v + 2);
    const g = rbox(0.4, 0.36, 0.13, 0.06, 3);
    orient(g, 0.35, -0.25, 0.12, [-innerW / 2 + 0.24, seatTop + cushH + 0.17, -d / 2 + backD + 0.16]);
    k.add('fabric', g, { color: pc });
  }
  blob(k, w * 1.02, d * 1.04);
}

export function sofa(k: Kit, o: ModelOpts): void {
  const seats = k.w > 1.7 ? 3 : k.w > 1.1 ? 2 : 1;
  upholstered(k, o, seats);
}

export function armchair(k: Kit, o: ModelOpts): void {
  upholstered(k, o, 1);
}

// ───────────────────────────── coffee table ─────────────────────────────
export function coffeeTable(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const style = o.v % 2;
  const t = 0.035;
  const topY = h / 2 - t / 2;
  if (style === 0) {
    k.add('wood', extrude(roundedRectShape(w, d, Math.min(w, d) * 0.18), t, 0.008), { at: [0, topY, 0], rot: [Math.PI / 2, 0, 0], color: C.oak, grain: 'x' });
    // splayed tapered legs
    const lx = w / 2 - 0.12, lz = d / 2 - 0.1;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const g = cyl(0.022, 0.014, h - t, 12);
      g.translate(0, -(h - t) / 2, 0);
      orient(g, 0, sz * 0.1, -sx * 0.1, [sx * lx, h / 2 - t, sz * lz]);
      k.add('wood', g, { color: C.oak, grain: 'y' });
    }
    // lower shelf with magazines
    const sy = y0 + 0.12;
    k.add('wood', rbox(w - 0.3, 0.018, d - 0.22, 0.004), { at: [0, sy, 0], color: C.oak, grain: 'x' });
    for (let i = 0; i < 3; i++) {
      const g = rbox(0.21, 0.006, 0.28, 0.001);
      orient(g, 0.2 + i * 0.35, 0, 0, [-w * 0.15 + i * 0.03, sy + 0.012 + i * 0.006, k.r(-0.03, 0.03)]);
      k.add('print', g, { faces: { py: pr(`mag${i}`) }, rect: pr('paperEdge'), cast: false });
    }
  } else {
    k.add('stone', rbox(w, t, d, 0.01, 2), { at: [0, topY, 0], color: '#ffffff' });
    // black sled legs
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 0.08);
      k.addAll('paint', pipe([[x, y0 + 0.01, d / 2 - 0.06], [x, h / 2 - t - 0.01, d / 2 - 0.06], [x, h / 2 - t - 0.01, -d / 2 + 0.06], [x, y0 + 0.01, -d / 2 + 0.06], [x, y0 + 0.01, d / 2 - 0.06]], 0.011, 8), { color: C.black });
    }
    // book + plant tray on top
    k.add('print', rbox(0.22, 0.03, 0.17, 0.002), { at: [-w * 0.2, h / 2 + 0.015, 0], faces: { py: pr('mag1'), pz: pr('book3') }, rect: pr('paperEdge'), cast: k.smallCast });
  }
  // decorative bowl
  if (k.q >= 1) {
    const bowl = lathe([[0, 0], [0.05, 0.002], [0.1, 0.03], [0.11, 0.06], [0.104, 0.062], [0.094, 0.032], [0.045, 0.01], [0, 0.008]], k.lod(12, 18, 24, 28));
    k.add('gloss', bowl, { at: [w * 0.18, h / 2, 0.02], color: pick([C.terracotta, C.tealDeep, C.white], o.v), uv: 'cyl' });
  }
  blob(k, w * 1.02, d * 1.04);
}

// ───────────────────────────── meeting table ─────────────────────────────
export function meetingTable(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const t = 0.04;
  const top = pick([C.oak, C.walnut, C.white], o.v);
  const topSlot = o.v % 3 === 2 ? 'paint' : 'wood';
  k.add(topSlot, extrude(roundedRectShape(w, d, d * 0.48), t, 0.01, k.lod(8, 12, 16, 20)), { at: [0, h / 2 - t / 2, 0], rot: [Math.PI / 2, 0, 0], color: top, grain: 'x' });
  // pedestal legs: panel + foot plate
  const legCol = pick([C.charcoal, C.alu, C.black], o.v);
  const nLegs = w > 2.4 ? 2 : 1;
  for (let i = 0; i < nLegs; i++) {
    const x = nLegs === 1 ? 0 : (i === 0 ? -1 : 1) * w * 0.28;
    k.add('paint', rbox(0.1, h - t - 0.03, d * 0.45, 0.02), { at: [x, y0 + 0.03 + (h - t - 0.03) / 2, 0], color: legCol });
    k.add('paint', rbox(0.34, 0.03, d * 0.72, 0.012), { at: [x, y0 + 0.015, 0], color: legCol });
  }
  // under-top beam
  k.add('paint', rbox(w * 0.7, 0.05, 0.08, 0.01), { at: [0, h / 2 - t - 0.025, 0], color: legCol });
  // cable box (flush lid) + conference phone
  k.add('metal', rbox(0.3, 0.004, 0.12, 0.002), { at: [0, h / 2 + 0.001, 0], color: C.alu, cast: false });
  if (k.q >= 2) {
    const phone = lathe([[0, 0], [0.11, 0], [0.12, 0.01], [0.09, 0.03], [0, 0.034]], 3, Math.PI / 6);
    k.add('plastic', phone, { at: [w * 0.18, h / 2, 0], color: C.charcoal });
    k.add('glow', cyl(0.015, 0.015, 0.003, 12), { at: [w * 0.18, h / 2 + 0.034, 0], color: [0.3, 2.4, 2.2], blink: [0.25, 0.4] });
  }
  blob(k, w * 1.0, d * 1.02);
}

// ───────────────────────────── counter ─────────────────────────────
export function counter(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const cab = accent(o, [C.white, C.tealDeep, C.navy, '#d8cbb5']);
  const topT = 0.035;
  const kick = 0.1;
  const cd = d - 0.03;
  // carcass + toe kick
  k.add('paint', rbox(w - 0.01, h - topT - kick, cd, 0.004), { at: [0, y0 + kick + (h - topT - kick) / 2, -0.015], color: cab });
  k.add('plastic', rbox(w - 0.02, kick, cd - 0.08), { at: [0, y0 + kick / 2, -0.055], color: C.black });
  // worktop
  k.add('stone', rbox(w, topT, d, 0.006, 2), { at: [0, h / 2 - topT / 2, 0], color: '#ffffff' });
  // shaker doors / drawers
  const n = Math.max(1, Math.round(w / 0.6));
  const dw = (w - 0.02) / n;
  const doorH = h - topT - kick - 0.02;
  const fz = d / 2 - 0.03 + 0.009;
  const sinkAt = o.v % 2 === 1 ? Math.floor(n / 2) : -1;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + 0.01 + dw * (i + 0.5);
    const drawers = i === n - 1 && n > 1 && o.v % 3 !== 1;
    const parts = drawers ? [doorH * 0.28, doorH * 0.34, doorH * 0.38] : [doorH];
    let top = h / 2 - topT - 0.01;
    for (const ph of parts) {
      const cy = top - ph / 2;
      k.add('paint', rbox(dw - 0.006, ph - 0.006, 0.018, 0.003), { at: [cx, cy, fz], color: cab });
      // inset panel (shaker)
      k.add('paint', rbox(dw - 0.1, ph - 0.1, 0.006, 0.002), { at: [cx, cy, fz + 0.007], color: shadeOf(cab, 0.93), cast: false });
      // bar handle
      if (drawers) k.add('chrome', rbox(Math.min(0.16, dw * 0.5), 0.012, 0.012, 0.005), { at: [cx, cy + ph / 2 - 0.04, fz + 0.03], color: C.steel, cast: k.smallCast });
      else k.add('chrome', rbox(0.012, 0.16, 0.012, 0.005), { at: [cx + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), cy + ph / 2 - 0.14, fz + 0.03], color: C.steel, cast: k.smallCast });
      if (drawers || ph === doorH) for (const sx of [-1, 1]) if (drawers || ph === doorH) {
        k.add('chrome', rbox(0.006, 0.012, 0.024, 0.002), { at: [drawers ? cx + sx * Math.min(0.075, dw * 0.24) : cx + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), drawers ? cy + ph / 2 - 0.04 : cy + ph / 2 - 0.14 + sx * 0.07, fz + 0.016], color: C.steel, cast: false });
      }
      top -= ph + 0.006;
    }
    if (i === sinkAt) {
      // undermount sink + gooseneck tap
      k.add('chrome', rbox(Math.min(0.5, dw - 0.1), 0.003, Math.min(0.38, d - 0.2)), { at: [cx, h / 2 + 0.0008, 0.0], color: [0.12, 0.13, 0.14], cast: false });
      const tx = cx, tz = -d / 2 + 0.09;
      k.addAll('chrome', pipe([[tx, h / 2, tz], [tx, h / 2 + 0.28, tz], [tx, h / 2 + 0.3, tz + 0.08], [tx, h / 2 + 0.22, tz + 0.18]], 0.012, 10), { color: C.steel });
      k.add('chrome', cyl(0.026, 0.028, 0.04, 14), { at: [tx, h / 2 + 0.02, tz], color: C.steel });
    }
  }
  // kettle / fruit bowl on top
  if (k.q >= 1 && w > 1) {
    const ex = sinkAt >= 0 ? -w / 2 + 0.25 : w * 0.2;
    const kettle = lathe([[0, 0], [0.08, 0], [0.085, 0.02], [0.075, 0.15], [0.05, 0.19], [0, 0.2]], k.lod(12, 16, 20, 24));
    k.add('gloss', kettle, { at: [ex, h / 2, -d / 2 + 0.18], color: pick([C.white, C.coral, C.black], o.v), uv: 'cyl' });
    k.add('plastic', torus(0.06, 0.012, 6, 14, Math.PI), { at: [ex, h / 2 + 0.2, -d / 2 + 0.18], rot: [0, Math.PI / 2, 0], color: C.black });
  }
  blob(k, w * 1.01, d * 1.05);
}


// ───────────────────────────── bar stool ─────────────────────────────
export function barStool(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const r = Math.min(w, d) / 2;
  const seg = k.lod(14, 20, 28, 32);
  k.add('chrome', lathe([[0, 0], [r * 0.95, 0], [r * 0.95, 0.008], [r * 0.6, 0.022], [0.04, 0.03], [0, 0.03]], seg), { at: [0, y0, 0], color: C.steel });
  const seatT = 0.06;
  k.add('chrome', cyl(0.025, 0.028, h - seatT - 0.05, 16), { at: [0, y0 + 0.03 + (h - seatT - 0.05) / 2, 0], color: C.steel });
  k.add('chrome', torus(r * 0.72, 0.011, 8, seg), { at: [0, y0 + h * 0.36, 0], rot: [Math.PI / 2, 0, 0], color: C.steel });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const g = cyl(0.007, 0.007, r * 0.7, 8);
    g.rotateZ(Math.PI / 2);
    g.translate(r * 0.36, 0, 0);
    orient(g, a, 0, 0, [0, y0 + h * 0.36, 0]);
    k.add('chrome', g, { color: C.steel, cast: k.smallCast });
  }
  k.add('plastic', cyl(0.05, 0.05, 0.03, 16), { at: [0, h / 2 - seatT - 0.012, 0], color: C.black });
  if (o.v % 2 === 0) {
    const seat = lathe([[0, 0], [r * 0.92, 0], [r, seatT * 0.4], [r * 0.95, seatT * 0.92], [r * 0.6, seatT], [0, seatT]], seg);
    k.add('fabric', seat, { at: [0, h / 2 - seatT, 0], color: accent(o, [C.coralDeep, C.tealDeep, C.charcoal, C.mustard]), uv: 'cyl' });
  } else {
    k.add('wood', cyl(r, r * 0.96, seatT * 0.7, seg), { at: [0, h / 2 - seatT * 0.35, 0], color: C.oak });
  }
  blob(k, r * 2, r * 2);
}

// ───────────────────────────── water cooler ─────────────────────────────
export function waterCooler(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const bodyH = h * 0.64;
  const bw = w * 0.96, bd = d * 0.96;
  k.add('plastic', rbox(bw, bodyH, bd, 0.025, 2), { at: [0, y0 + bodyH / 2, 0], color: '#eef0f2' });
  // recess + taps + drip tray
  const ry = y0 + bodyH * 0.7;
  k.add('plastic', rbox(bw * 0.7, bodyH * 0.22, 0.02, 0.01), { at: [0, ry, bd / 2 - 0.006], color: '#5d6670' });
  for (const [sx, col] of [[-1, '#2f7fd9'], [1, '#e04a3a']] as const) {
    k.add('plastic', rbox(0.04, 0.045, 0.05, 0.01), { at: [sx * bw * 0.16, ry + bodyH * 0.06, bd / 2 + 0.02], color: col });
    k.add('plastic', cyl(0.007, 0.007, 0.02, 8), { at: [sx * bw * 0.16, ry + bodyH * 0.02, bd / 2 + 0.03], color: C.charcoal, cast: false });
  }
  k.add('perf', rbox(bw * 0.66, 0.012, 0.08, 0.004), { at: [0, ry - bodyH * 0.1, bd / 2], color: C.alu });
  k.add('print', plane(bw * 0.4, 0.08), { at: [0, y0 + bodyH * 0.3, bd / 2 + 0.0005], uv: 'keep', rect: pr('vent'), color: '#ffffff', cast: false });
  // bottle (upside down)
  const br = Math.min(w, d) * 0.45;
  const bh = h - bodyH;
  const seg = k.lod(14, 20, 28, 32);
  const prof: [number, number][] = [
    [0.03, 0], [0.035, 0.02], [br * 0.5, bh * 0.08], [br * 0.95, bh * 0.2], [br, bh * 0.3],
    [br * 0.97, bh * 0.4], [br, bh * 0.5], [br * 0.97, bh * 0.62], [br, bh * 0.72], [br * 0.96, bh * 0.92], [br * 0.8, bh * 0.99], [0, bh],
  ];
  const bottle = lathe(prof, seg);
  k.add('clear', bottle, { at: [0, y0 + bodyH - 0.005, 0], color: [0.45, 0.72, 1.0], uv: 'cyl' });
  // water fill: slightly smaller, more saturated volume
  const water = lathe(prof.slice(0, 10).map(([r, y]) => [Math.max(0, r - 0.006), y] as [number, number]).concat([[0, bh * 0.9]]), seg);
  k.add('clear', water, { at: [0, y0 + bodyH - 0.003, 0], color: [0.2, 0.55, 1.0], uv: 'cyl' });
  k.add('plastic', cyl(0.055, 0.06, 0.03, 16), { at: [0, y0 + bodyH + 0.005, 0], color: '#d9dde2' });
  void o;
  blob(k, w, d);
}

// ───────────────────────────── coffee machine ─────────────────────────────
export function coffeeMachine(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const chromeBody = o.v % 2 === 0;
  const bodySlot = chromeBody ? 'chrome' : 'paint';
  const bodyCol = chromeBody ? C.steel : accent(o, [C.black, C.coralDeep, C.white]);
  // base plinth + drip tray
  k.add('plastic', rbox(w, 0.04, d, 0.01), { at: [0, y0 + 0.02, 0], color: C.black });
  k.add('perf', rbox(w * 0.7, 0.01, d * 0.28, 0.003), { at: [0, y0 + 0.045, d / 2 - d * 0.16], color: C.steel });
  // main body (back block) + top cup warmer
  const bodyD = d * 0.62;
  k.add(bodySlot, rbox(w, h - 0.04, bodyD, 0.02, 2), { at: [0, y0 + 0.04 + (h - 0.04) / 2, -d / 2 + bodyD / 2], color: bodyCol });
  k.add('perf', rbox(w * 0.92, 0.008, bodyD * 0.9, 0.003), { at: [0, h / 2 + 0.0, -d / 2 + bodyD / 2], color: C.steel, cast: false });
  // cups on the warmer
  const seg = k.lod(10, 14, 18, 20);
  if (k.q >= 1) {
    for (let i = 0; i < 2; i++) {
      const cup = lathe([[0, 0], [0.025, 0], [0.034, 0.05], [0.031, 0.05], [0.022, 0.006], [0, 0.006]], seg);
      cup.rotateX(Math.PI);
      k.add('gloss', cup, { at: [-w * 0.2 + i * 0.09, h / 2 + 0.054, -d / 2 + bodyD / 2], color: C.white });
    }
  }
  // front head: group head + portafilter + steam wand
  const fy = y0 + h * 0.56;
  const fz = -d / 2 + bodyD;
  k.add(bodySlot, rbox(w * 0.9, h * 0.22, d * 0.2, 0.02, 2), { at: [0, fy + h * 0.15, fz + d * 0.08], color: bodyCol });
  k.add('chrome', cyl(0.04, 0.035, 0.05, 16), { at: [0, fy, fz + 0.06], color: C.steel });
  k.add('plastic', rbox(0.025, 0.02, 0.13, 0.008), { at: [0, fy - 0.03, fz + 0.15], rot: [-0.1, 0.3, 0], color: C.black });
  k.add('chrome', cyl(0.042, 0.042, 0.025, 16), { at: [0, fy - 0.035, fz + 0.06], color: C.steel });
  k.addAll('chrome', pipe([[w * 0.36, fy + 0.03, fz + 0.04], [w * 0.4, fy - 0.05, fz + 0.08], [w * 0.38, y0 + 0.16, fz + 0.1]], 0.006, 8), { color: C.steel, cast: k.smallCast });
  // espresso cup under the spout
  const cup = lathe([[0, 0], [0.024, 0], [0.03, 0.045], [0.027, 0.045], [0.02, 0.006], [0, 0.006]], seg);
  k.add('gloss', cup, { at: [0, y0 + 0.05, fz + 0.06], color: C.white });
  // display + LEDs
  const disp = plane(w * 0.42, 0.05);
  k.add('screen', disp, { at: [0, fy + h * 0.18, fz + d * 0.18 + 0.001], uv: 'keep', rect: sr('lcd1'), color: [1.4, 1.4, 1.4] });
  for (let i = 0; i < 3; i++) {
    k.add('glow', sphere(0.005, 6, 4), { at: [-w * 0.3 + i * 0.03, fy + h * 0.1, fz + d * 0.18 + 0.002], color: i === 2 ? [3.2, 1.2, 0.3] : [0.4, 3, 1.2], blink: i === 2 ? [0.6, 0.2 + o.v * 0.1] : undefined, cast: false });
  }
  blob(k, w * 1.02, d * 1.02);
}

// ───────────────────────────── vending machine ─────────────────────────────
export function vendingMachine(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const cab = accent(o, [C.navy, C.coralDeep, C.tealDeep, C.charcoal]);
  const winW = w * 0.68, winH = h * 0.68;
  const wx = -w / 2 + 0.04 + winW / 2;
  const wy = y0 + h * 0.24 + winH / 2;
  const fz = d / 2 - 0.01;
  const recess = Math.min(0.26, d * 0.4);
  const bodyY = y0 + 0.06 + (h - 0.06) / 2;
  const bodyH = h - 0.06;
  // rear body (behind the product recess) + plinth
  const backD = d - 0.01 - recess;
  k.add('paint', rbox(w, bodyH, backD, 0.012), { at: [0, bodyY, -d / 2 + backD / 2], color: cab });
  k.add('plastic', rbox(w - 0.04, 0.06, d - 0.08), { at: [0, y0 + 0.03, -0.03], color: C.black });
  // front frame around the window: left stile, right control column, header, bottom
  const fzc = fz - recess / 2;
  const leftW = wx - winW / 2 + w / 2;
  const rightX0 = wx + winW / 2;
  k.add('paint', rbox(leftW, bodyH, recess, 0.01), { at: [-w / 2 + leftW / 2, bodyY, fzc], color: cab });
  k.add('paint', rbox(w / 2 - rightX0, bodyH, recess, 0.01), { at: [(rightX0 + w / 2) / 2, bodyY, fzc], color: cab });
  const topH = h / 2 - (wy + winH / 2);
  k.add('paint', rbox(winW + 0.01, topH, recess, 0.01), { at: [wx, h / 2 - topH / 2, fzc], color: cab });
  const botH = wy - winH / 2 - (y0 + 0.06);
  k.add('paint', rbox(winW + 0.01, botH, recess, 0.01), { at: [wx, y0 + 0.06 + botH / 2, fzc], color: cab });
  // lit back panel
  k.add('screen', plane(winW, winH), { at: [wx, wy, fz - recess + 0.002], uv: 'keep', rect: sr('vend'), color: [1.35, 1.35, 1.35] });
  // shelves with products
  const rows = 5;
  const rh = (winH - 0.06) / rows;
  const cols = Math.max(3, Math.round(winW / 0.13));
  const pw = winW / cols;
  for (let r = 0; r < rows; r++) {
    const sy = wy - winH / 2 + 0.03 + r * rh;
    k.add('chrome', rbox(winW, 0.006, recess - 0.04), { at: [wx, sy, fz - recess / 2 - 0.01], color: C.steel, cast: false });
    k.add('plastic', rbox(winW, 0.016, 0.004), { at: [wx, sy + 0.004, fz - 0.03], color: '#eef0f2', cast: false });
    for (let c = 0; c < cols; c++) {
      const cell = (r * 3 + c * 5 + o.v) % 8;
      const ph = Math.min(rh * 0.72, 0.16);
      const px = wx - winW / 2 + pw * (c + 0.5);
      if (r === 0 && c % 2 === 1) {
        // cans
        const can = cyl(0.03, 0.03, ph * 0.8, k.lod(8, 12, 14, 16));
        k.add('print', can, { at: [px, sy + 0.003 + ph * 0.4, fz - 0.08], uv: 'keep', rect: pr(`snack${cell}`), cast: false });
        continue;
      }
      const g = rbox(pw * 0.78, ph, 0.028, 0.008, 1);
      orient(g, 0, -0.08, 0, [px, sy + 0.003 + ph / 2, fz - 0.08]);
      k.add('print', g, { faces: { pz: pr(`snack${cell}`) }, rect: pr(`snack${cell}`), cast: false });
      if (k.q >= 2) {
        // spiral coil behind the front item
        const pts: V3[] = [];
        const turns = k.q >= 3 ? 3 : 2;
        for (let a = 0; a <= turns * Math.PI * 2 + 1e-3; a += Math.PI / 4) pts.push([Math.cos(a) * pw * 0.32, Math.sin(a) * pw * 0.32 + pw * 0.32, -a * 0.008]);
        k.add('chrome', tube(pts, 0.0025, 3, 1, false, 0.5), { at: [px, sy + 0.002, fz - 0.05], color: C.steel, cast: false });
      }
    }
  }
  // glass pane
  k.add('clear', plane(winW, winH), { at: [wx, wy, fz + 0.004], color: [0.06, 0.08, 0.09] });
  // side control column: keypad, coin, card reader
  const cx = w / 2 - 0.04 - (w - winW - 0.08) / 2;
  const cw = w - winW - 0.1;
  k.add('paint', rbox(cw, winH, 0.02, 0.006), { at: [cx, wy, fz], color: C.charcoal });
  k.add('screen', plane(cw * 0.8, 0.06), { at: [cx, wy + winH * 0.38, fz + 0.011], uv: 'keep', rect: sr('lcd0'), color: [1.2, 1.2, 1.2] });
  k.add('print', plane(cw * 0.8, cw * 0.4), { at: [cx, wy + winH * 0.2, fz + 0.011], uv: 'keep', rect: pr('panel'), cast: false });
  k.add('chrome', rbox(0.05, 0.08, 0.02, 0.006), { at: [cx, wy - winH * 0.05, fz + 0.015], color: C.steel, cast: false });
  k.add('glow', plane(0.03, 0.005), { at: [cx, wy - winH * 0.15, fz + 0.012], color: [0.3, 2.6, 1.2], blink: [0.5, 0.33] });
  // pickup flap
  k.add('plastic', rbox(winW * 0.9, h * 0.11, 0.03, 0.008), { at: [wx, y0 + h * 0.15, fz], color: C.black });
  k.add('plastic', rbox(winW * 0.86, h * 0.07, 0.01, 0.004), { at: [wx, y0 + h * 0.15, fz + 0.016], color: '#2a2e33', cast: false });
  blob(k, w * 1.03, d * 1.05);
}

// ───────────────────────────── fridge ─────────────────────────────
export function fridge(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const steel = o.v % 2 === 0;
  const slot = steel ? 'metal' : 'paint';
  const col = steel ? C.alu : accent(o, [C.white, C.mustard, C.tealDeep]);
  const doorT = 0.05;
  k.add(slot, rbox(w, h - 0.06, d - doorT, 0.02), { at: [0, y0 + 0.06 + (h - 0.06) / 2, -doorT / 2], color: col, grain: 'y' });
  k.add('plastic', rbox(w - 0.04, 0.06, d - doorT - 0.04), { at: [0, y0 + 0.03, -doorT / 2], color: C.black });
  k.add('print', plane(w * 0.8, 0.05), { at: [0, y0 + 0.03, d / 2 - doorT + 0.001], uv: 'keep', rect: pr('vent'), color: '#666666', cast: false });
  const split = y0 + 0.06 + (h - 0.06) * 0.35;
  const top = h / 2 - 0.005;
  const doors: Array<[number, number]> = [[y0 + 0.065, split - 0.004], [split + 0.004, top]];
  for (const [a, b] of doors) {
    k.add(slot, rbox(w - 0.006, b - a, doorT, 0.016, 2), { at: [0, (a + b) / 2, d / 2 - doorT / 2], color: col, grain: 'y' });
    // bar handle with standoffs
    const hx = w / 2 - 0.06;
    const hl = Math.min(0.45, (b - a) * 0.6);
    const hy = b - a > 0.8 ? a + 0.15 + hl / 2 : b - 0.1 - hl / 2;
    k.add('chrome', cyl(0.011, 0.011, hl, 12), { at: [hx, hy, d / 2 + 0.035], color: C.steel });
    for (const sy of [-1, 1]) k.add('chrome', cyl(0.007, 0.007, 0.035, 8), { at: [hx, hy + sy * (hl / 2 - 0.02), d / 2 + 0.017], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
  }
  // display on upper door + notes with magnets
  k.add('screen', plane(0.06, 0.03), { at: [-w / 2 + 0.12, top - 0.25, d / 2 + 0.0008], uv: 'keep', rect: sr('fridge'), color: [1.4, 1.4, 1.4] });
  if (k.q >= 1) {
    const notes = ['notice', 'calendar', 'sticky'] as const;
    for (let i = 0; i < 3; i++) {
      const nw = notes[i] === 'sticky' ? 0.08 : 0.16, nh = notes[i] === 'sticky' ? 0.08 : 0.2;
      const px = -w * 0.2 + i * 0.13 + k.r(-0.02, 0.02), py = top - 0.55 - (i % 2) * 0.12;
      k.add('print', plane(nw, nh), { at: [px, py, d / 2 + 0.0012 + i * 0.0003], rot: [0, 0, k.r(-0.08, 0.08)], uv: 'keep', rect: pr(notes[i]), color: notes[i] === 'sticky' ? '#9fe3d8' : '#ffffff', cast: false });
      k.add('gloss', cyl(0.012, 0.012, 0.008, 10), { at: [px, py + nh / 2 - 0.02, d / 2 + 0.006], rot: [Math.PI / 2, 0, 0], color: pick([C.coral, C.teal, C.mustard], i), cast: false });
    }
  }
  blob(k, w * 1.04, d * 1.04);
}

// ───────────────────────────── TV screen ─────────────────────────────
export function tvScreen(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const onStand = d > 0.3 && h > w * 0.9;
  const tvH = onStand ? Math.min(h * 0.5, w * 0.58) : h;
  const tvT = Math.min(0.045, d);
  const ty = onStand ? h / 2 - tvH / 2 - 0.02 : 0;
  const tz = onStand ? 0 : -d / 2 + tvT / 2;
  k.add('gloss', rbox(w, tvH, tvT, 0.006, 2), { at: [0, ty, tz], color: C.black });
  const bez = Math.min(0.014, w * 0.012);
  const cells: ScreenCell[] = ['burndown', 'allhands', 'dash', 'call'];
  const scr = plane(w - 2 * bez, tvH - 2 * bez - 0.01);
  if (o.label) k.add('screen', scr, { at: [0, ty + 0.005, tz + tvT / 2 + 0.0008], uv: 'keep', rect: [0, 0, 1, 1], color: [1.2, 1.2, 1.2], material: labelMaterial('screen', o.label, o.v) });
  else k.add('screen', scr, { at: [0, ty + 0.005, tz + tvT / 2 + 0.0008], uv: 'keep', rect: sr(pick(cells, o.v)), color: [1.2, 1.2, 1.2] });
  k.add('glow', plane(0.01, 0.003), { at: [0, ty - tvH / 2 + bez / 2 + 0.002, tz + tvT / 2 + 0.0009], color: [2, 2, 2] });
  if (onStand) {
    // rolling stand: column + H base with casters
    k.add('paint', rbox(0.08, h - 0.09, 0.05, 0.01), { at: [0, y0 + 0.07 + (h - 0.09) / 2 - 0.02, -tvT / 2 - 0.03], color: C.charcoal });
    k.add('paint', rbox(w * 0.6, 0.04, 0.06, 0.01), { at: [0, y0 + 0.07, -0.02], color: C.charcoal });
    for (const sx of [-1, 1]) {
      k.add('paint', rbox(0.06, 0.04, d * 0.85, 0.01), { at: [sx * w * 0.3, y0 + 0.07, -0.02], color: C.charcoal });
      for (const sz of [-1, 1]) caster(k, sx * w * 0.3, y0, -0.02 + sz * d * 0.38, 0.025, 0);
    }
    blob(k, w * 0.7, d * 0.95);
  }
}

// ───────────────────────────── whiteboard stand ─────────────────────────────
export function whiteboardStand(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const legX = w / 2 - 0.025;
  const boardW = w - 0.09;
  const boardH = Math.min(h * 0.55, boardW * 0.62);
  const by = h / 2 - 0.05 - boardH / 2;
  // frame + board (both faces)
  k.add('metal', rbox(boardW, boardH, 0.03, 0.01), { at: [0, by, 0], color: C.alu });
  for (const sz of [1, -1]) {
    k.add('print', plane(boardW - 0.04, boardH - 0.04), { at: [0, by, sz * 0.0155], rot: [0, sz > 0 ? 0 : Math.PI, 0], uv: 'keep', rect: sz > 0 ? pr('whiteboard') : pr('white'), cast: false });
  }
  // marker tray
  k.add('metal', rbox(boardW * 0.6, 0.012, 0.07, 0.004), { at: [0, by - boardH / 2 - 0.006, 0.035], color: C.alu });
  const mk = [C.black, '#d43b3b', '#2f7fc1', '#1f8a5a'];
  for (let i = 0; i < 4; i++) {
    k.add('plastic', cyl(0.009, 0.009, 0.12, 8), { at: [-0.2 + i * 0.05, by - boardH / 2 + 0.008, 0.04], rot: [0, 0, Math.PI / 2], color: mk[i], cast: k.smallCast });
  }
  k.add('plastic', rbox(0.12, 0.03, 0.05, 0.008), { at: [0.2, by - boardH / 2 + 0.015, 0.04], color: C.black, cast: k.smallCast });
  // posts + feet + casters
  for (const sx of [-1, 1]) {
    k.add('metal', rbox(0.035, h - 0.1, 0.035, 0.008), { at: [sx * legX, y0 + 0.07 + (h - 0.1) / 2, 0], color: C.alu, grain: 'y' });
    k.add('paint', rbox(0.05, 0.03, d * 0.92, 0.008), { at: [sx * legX, y0 + 0.065, 0], color: C.charcoal });
    for (const sz of [-1, 1]) caster(k, sx * legX, y0, sz * (d / 2 - 0.05), 0.022, 0);
    k.add('plastic', sphere(0.02, 10, 8), { at: [sx * legX, by, 0], color: C.charcoal });
  }
  void o;
  blob(k, w * 1.0, d * 0.95);
}

// ───────────────────────────── rug ─────────────────────────────
export function rug(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const th = Math.min(h, 0.012);
  const rect = rugRect(o.v);
  k.add('rug', rbox(w - (o.v % 4 === 1 ? 0.08 : 0), th, d, Math.min(0.004, th / 2.2), 1), { at: [0, y0 + th / 2, 0], faces: { py: rect }, rect: [rect[0] + 0.005, rect[1] + 0.005, 0.01, 0.01], receive: true, cast: false });
  if (o.v % 4 === 1 && k.q >= 1) {
    // fringe on the short ends
    const n = Math.round(d / 0.018);
    for (const sx of [-1, 1]) for (let i = 0; i < n; i++) {
      const z = -d / 2 + (i + 0.5) * (d / n);
      k.add('fabric', rbox(0.04, 0.003, 0.006), { at: [sx * (w / 2 - 0.02), y0 + 0.0015, z], rot: [0, k.r(-0.2, 0.2), 0], color: '#e6dcc6', cast: false });
    }
  }
}
