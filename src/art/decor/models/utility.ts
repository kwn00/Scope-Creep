/** Utility / industrial / architectural decor. */
import * as THREE from 'three';
import { type Kit, type V3, cyl, lathe, pipe, plane, rbox, sphere, torus } from '../kit';
import { pr, sr } from '../atlas';
import { C, type ModelOpts, accent, blob, caster, jitter, orient, pick, shadeOf } from './common';

// ───────────────────────────── server rack ─────────────────────────────
export function serverRack(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const frame = '#24282e';
  const t = 0.02;
  const feet = 0.05;
  // shell
  for (const sx of [-1, 1]) k.add('paint', rbox(t, h - feet, d, 0.004), { at: [sx * (w / 2 - t / 2), y0 + feet + (h - feet) / 2, 0], color: frame, grain: 'y' });
  k.add('perf', rbox(w, t, d, 0.004), { at: [0, h / 2 - t / 2, 0], color: '#2c3138' });
  k.add('paint', rbox(w - 2 * t, h - feet - t, 0.01), { at: [0, y0 + feet + (h - feet - t) / 2, -d / 2 + 0.005], color: '#15181c' });
  k.add('paint', rbox(w, 0.04, d, 0.004), { at: [0, y0 + feet + 0.02, 0], color: frame });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add('plastic', cyl(0.02, 0.025, feet, 10), { at: [sx * (w / 2 - 0.06), y0 + feet / 2, sz * (d / 2 - 0.08)], color: C.black, cast: false });
  // mounting rails
  const fz = d / 2 - 0.06;
  for (const sx of [-1, 1]) k.add('perf', rbox(0.03, h - feet - 0.08, 0.01), { at: [sx * (w / 2 - t - 0.015), y0 + feet + 0.04 + (h - feet - 0.08) / 2, fz + 0.01], color: '#6b737d' });
  // equipment
  const U = 0.0445;
  let y = y0 + feet + 0.06;
  const yTop = h / 2 - t - 0.02;
  const ew = w - 2 * t - 0.01;
  let i = 0;
  const pattern = [2, 1, 1, 2, 0, 1, 2, 1, 3, 1, 1, 2, 0, 2, 1, 1];
  while (y < yTop - U) {
    const kind = pattern[(i + o.v * 3) % pattern.length];
    const units = kind === 2 ? 2 : kind === 3 ? 1 : 1;
    const eh = units * U - 0.002;
    if (y + eh > yTop) break;
    const cy = y + eh / 2;
    if (kind === 0) {
      // blanking panel
      k.add('paint', rbox(ew, eh, 0.004), { at: [0, cy, fz + 0.012], color: '#2a2f36', cast: false });
    } else if (kind === 3) {
      // patch panel with coloured cables
      k.add('paint', rbox(ew, eh, 0.02), { at: [0, cy, fz], color: '#1b1e22' });
      if (k.q >= 1) {
        const n = 12;
        for (let c = 0; c < n; c++) {
          const cx = -ew / 2 + 0.06 + c * ((ew - 0.12) / (n - 1));
          k.add('plastic', rbox(0.012, 0.012, 0.03), { at: [cx, cy, fz + 0.025], color: pick(['#2f7fd9', '#f2b638', '#3fa7a0', '#e65a3f'], c + i), cast: false });
          k.add('glow', plane(0.004, 0.003), { at: [cx + 0.008, cy + 0.009, fz + 0.0105], color: [0.3, 2.8, 0.6], blink: [k.r(1.5, 5), k.rand()], cast: false });
        }
      }
    } else {
      k.add('paint', rbox(ew, eh, d - 0.14), { at: [0, cy, fz - (d - 0.14) / 2 + 0.01], color: '#1c1f24' });
      k.add('print', plane(ew, eh), { at: [0, cy, fz + 0.0105], uv: 'keep', rect: pr(units === 2 ? 'server2' : 'server1'), cast: false });
      // LEDs: power (steady), activity (blinking)
      const lx = -ew / 2 + 0.035;
      k.add('glow', plane(0.01, 0.006), { at: [lx, cy + eh * 0.25, fz + 0.011], color: [0.6, 1.4, 5.0] });
      const nLed = k.lod(2, 4, 6, 8);
      for (let l = 0; l < nLed; l++) {
        const amber = (l + i) % 7 === 3;
        const col: V3 = amber ? [5.0, 2.4, 0.3] : [0.45, 5.0, 1.1];
        k.add('glow', plane(0.008, 0.005), { at: [-ew / 2 + 0.17 + l * ((ew - 0.3) / Math.max(1, nLed)), cy - eh * 0.32, fz + 0.011], color: col, blink: [k.r(1, 7), k.rand()] });
      }
    }
    y += units * U;
    i++;
  }
  // front door: glass (variant 1) or open
  if (o.v % 2 === 1) {
    k.add('clear', plane(w - 0.05, h - feet - 0.06), { at: [0, y0 + feet + (h - feet) / 2, d / 2 - 0.004], color: [0.05, 0.06, 0.07] });
    k.add('paint', rbox(w, 0.03, 0.02), { at: [0, h / 2 - 0.015, d / 2 - 0.01], color: frame });
    k.add('chrome', rbox(0.02, 0.18, 0.02, 0.006), { at: [w / 2 - 0.05, 0, d / 2 + 0.005], color: C.steel });
  }
  blob(k, w * 1.06, d * 1.04);
}

// ───────────────────────────── workbench ─────────────────────────────
export function workbench(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const frame = accent(o, ['#2f5d8a', C.charcoal, C.tealDeep, '#8a3a2e']);
  const t = 0.05;
  k.add('wood', rbox(w, t, d, 0.006, 2), { at: [0, h / 2 - t / 2, 0], color: C.pine, grain: 'x' });
  const lx = w / 2 - 0.05, lz = d / 2 - 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add('paint', rbox(0.05, h - t, 0.05, 0.004), { at: [sx * lx, y0 + (h - t) / 2, sz * lz], color: frame, grain: 'y' });
  for (const sx of [-1, 1]) k.add('paint', rbox(0.04, 0.04, d - 0.1), { at: [sx * lx, y0 + 0.15, 0], color: frame });
  k.add('paint', rbox(w - 0.1, 0.06, 0.04), { at: [0, h / 2 - t - 0.03, -lz], color: frame });
  // lower shelf
  k.add('wood', rbox(w - 0.1, 0.02, d - 0.1, 0.003), { at: [0, y0 + 0.17, 0], color: [0.8, 0.72, 0.6], grain: 'x' });
  // drawer unit
  const dw = Math.min(0.5, w * 0.3);
  const dx = w / 2 - 0.05 - dw / 2 - 0.03;
  const dh = 0.26;
  k.add('paint', rbox(dw, dh, d - 0.12, 0.004), { at: [dx, h / 2 - t - dh / 2, 0], color: C.charcoal });
  for (let i = 0; i < 2; i++) {
    const cy = h / 2 - t - 0.065 - i * 0.13;
    k.add('paint', rbox(dw - 0.01, 0.12, 0.012, 0.003), { at: [dx, cy, d / 2 - 0.06 + 0.006], color: C.slate });
    k.add('chrome', rbox(0.12, 0.014, 0.02, 0.006), { at: [dx, cy + 0.02, d / 2 - 0.04], color: C.steel, cast: k.smallCast });
  }
  // bench vise at the front-left corner
  if (k.q >= 1) {
    const vx = -w / 2 + 0.16, vy = h / 2 + 0.05, vz = d / 2 - 0.02;
    k.add('paint', rbox(0.16, 0.1, 0.12, 0.01), { at: [vx, vy, vz - 0.06], color: '#2f5d8a' });
    k.add('paint', rbox(0.16, 0.08, 0.04, 0.008), { at: [vx, vy + 0.01, vz + 0.03], color: '#2f5d8a' });
    k.add('chrome', cyl(0.009, 0.009, 0.2, 8), { at: [vx, vy - 0.02, vz + 0.05], rot: [Math.PI / 2, 0, 0], color: C.steel });
    k.add('chrome', cyl(0.006, 0.006, 0.16, 8), { at: [vx, vy - 0.02, vz + 0.15], rot: [0, 0, Math.PI / 2], color: C.steel });
    // toolbox
    const bx = w * 0.12;
    k.add('paint', rbox(0.44, 0.16, 0.2, 0.01), { at: [bx, h / 2 + 0.08, -d * 0.2], color: '#c7382b' });
    k.add('chrome', rbox(0.3, 0.02, 0.025, 0.008), { at: [bx, h / 2 + 0.18, -d * 0.2], color: C.steel });
  }
  blob(k, w * 1.02, d * 1.04);
}

// ───────────────────────────── tool pegboard ─────────────────────────────
export function toolPegboard(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const t = Math.min(0.012, d * 0.3);
  const bz = -d / 2 + t / 2 + 0.01;
  k.add('print', rbox(w - 0.04, h - 0.04, t), { at: [0, 0, bz], faces: { pz: pr('pegboard') }, rect: pr('white'), color: '#ffffff' });
  for (const sy of [-1, 1]) k.add('wood', rbox(w, 0.03, 0.025, 0.004), { at: [0, sy * (h / 2 - 0.015), -d / 2 + 0.0125], color: C.pine, grain: 'x' });
  for (const sx of [-1, 1]) k.add('wood', rbox(0.03, h - 0.06, 0.025, 0.004), { at: [sx * (w / 2 - 0.015), 0, -d / 2 + 0.0125], color: C.pine, grain: 'y' });
  const fz = bz + t / 2;
  // map atlas pixel (768×576 cell) → board coordinates
  const bw = w - 0.04, bh = h - 0.04;
  const P = (px: number, py: number): [number, number] => [-bw / 2 + (px / 768) * bw, bh / 2 - (py / 576) * bh];
  const sx = bw / 768, sy = bh / 576;
  const tz = (depth: number) => fz + depth / 2 + 0.002;
  const peg = (px: number, py: number) => {
    const [x, y] = P(px, py);
    k.add('chrome', cyl(0.003, 0.003, 0.04, 6), { at: [x, y, fz + 0.02], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
  };
  // hammer
  {
    const [x, y] = P(83, 240);
    k.add('wood', rbox(26 * sx, 300 * sy, 0.022, 0.008), { at: [x, y, tz(0.022)], color: C.pine, grain: 'y' });
    const [hx, hy] = P(85, 82);
    k.add('paint', rbox(110 * sx, 44 * sy, 0.03, 0.006), { at: [hx, hy, tz(0.03)], color: C.charcoal });
    peg(60, 115);
    peg(110, 115);
  }
  // wrench
  {
    const [x, y] = P(205, 250);
    k.add('chrome', rbox(30 * sx, 280 * sy, 0.008, 0.004), { at: [x, y, tz(0.008)], color: C.steel });
    const [rx, ry] = P(205, 90);
    k.add('chrome', torus(32 * sx, 8 * sx, 6, 16), { at: [rx, ry, tz(0.008)], color: C.steel });
    peg(205, 140);
  }
  // screwdrivers
  for (let i = 0; i < 3; i++) {
    const [x, y] = P(317 + i * 60, 135);
    k.add('plastic', rbox(34 * sx, 110 * sy, 0.026, 0.01), { at: [x, y, tz(0.026)], color: pick([C.coralDeep, C.mustard, '#2f7fd9'], i + o.v) });
    const len = (150 - i * 20) * sy;
    const [x2, y2] = P(317 + i * 60, 190 + (150 - i * 20) / 2);
    k.add('chrome', cyl(0.004, 0.004, len, 6), { at: [x2, y2, tz(0.008)], color: C.steel, cast: false });
    peg(305 + i * 60, 75);
    peg(329 + i * 60, 75);
  }
  // pliers
  {
    for (const s of [-1, 1]) {
      const [x0, y0p] = P(560 + s * 20, 160);
      const g = rbox(16 * sx, 150 * sy, 0.01, 0.004);
      g.rotateZ(s * 0.28);
      k.add('chrome', g, { at: [x0, y0p, tz(0.01)], color: C.steel });
      const [x1, y1] = P(560 + s * 15, 305);
      const g2 = rbox(20 * sx, 150 * sy, 0.016, 0.006);
      g2.rotateZ(-s * 0.2);
      k.add('plastic', g2, { at: [x1, y1, tz(0.016)], color: C.coralDeep });
    }
    peg(560, 220);
  }
  // tape measure
  {
    const [x, y] = P(690, 140);
    k.add('plastic', rbox(100 * sx, 100 * sy, 0.04, 0.012), { at: [x, y, tz(0.04)], color: C.mustard });
    peg(690, 85);
  }
  // saw
  {
    const [x, y] = P(290, 480);
    const blade = new THREE.Shape();
    blade.moveTo(-230 * sx, 10 * sy);
    blade.lineTo(230 * sx, 40 * sy);
    blade.lineTo(230 * sx, -40 * sy);
    blade.lineTo(-230 * sx, -40 * sy);
    blade.closePath();
    k.add('chrome', new THREE.ExtrudeGeometry(blade, { depth: 0.002, bevelEnabled: false }), { at: [x, y, tz(0.002) - 0.001], color: C.steel });
    const [hx, hy] = P(565, 480);
    k.add('wood', rbox(90 * sx, 100 * sy, 0.025, 0.012), { at: [hx, hy, tz(0.025)], color: C.walnut });
    peg(470, 430);
  }
}

// ───────────────────────────── pallet ─────────────────────────────
export function pallet(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const bt = Math.min(0.022, h * 0.16);
  const blockH = h - 2 * bt;
  const raw: V3 = o.v % 2 === 0 ? C.pine : [0.92, 0.78, 0.6];
  const nTop = Math.max(3, Math.round(w / 0.17));
  const boardW = Math.min(0.14, w / nTop - 0.02);
  // top deck boards run along z
  for (let i = 0; i < nTop; i++) {
    const x = -w / 2 + boardW / 2 + i * ((w - boardW) / (nTop - 1));
    k.add('wood', rbox(boardW, bt, d, 0.003), { at: [x, h / 2 - bt / 2, 0], color: jitter(k, raw, 0.08), grain: 'z' });
  }
  // stringer boards (along x) under the deck + blocks
  for (const sz of [-1, 0, 1]) {
    const z = sz * (d / 2 - 0.05);
    k.add('wood', rbox(w, bt, 0.1, 0.003), { at: [0, h / 2 - bt * 1.5, z], color: jitter(k, raw, 0.08), grain: 'x' });
    for (const sx of [-1, 0, 1]) {
      k.add('wood', rbox(0.12, blockH - bt, 0.1, 0.004), { at: [sx * (w / 2 - 0.06), y0 + bt + (blockH - bt) / 2, z], color: jitter(k, raw, 0.1), grain: 'y' });
    }
  }
  // bottom boards
  for (const sx of [-1, 0, 1]) k.add('wood', rbox(0.12, bt, d, 0.003), { at: [sx * (w / 2 - 0.06), y0 + bt / 2, 0], color: jitter(k, raw, 0.08), grain: 'z' });
  blob(k, w * 1.02, d * 1.02);
}

// ───────────────────────────── box stack ─────────────────────────────
function cardboardBox(k: Kit, bw: number, bh: number, bd: number, at: V3, yaw: number, labelSeed: number): void {
  const g = rbox(bw, bh, bd, 0.006, 1);
  orient(g, yaw, 0, 0, at);
  k.add('cardboard', g, { color: jitter(k, k.rand() < 0.3 ? [0.86, 0.8, 0.72] : '#ffffff', 0.06), grain: 'x' });
  // tape along the top seam, wrapping down front and back
  const tw = Math.min(0.05, bw * 0.3);
  const tape = (gg: THREE.BufferGeometry) => {
    orient(gg, yaw, 0, 0, at);
    return gg;
  };
  const tcell = labelSeed % 5 === 0 ? 'tape2' : 'tape';
  const tp = plane(tw, bd + 0.002);
  tp.rotateX(-Math.PI / 2);
  tp.translate(0, bh / 2 + 0.0012, 0);
  k.add('print', tape(tp), { uv: 'keep', rect: pr(tcell), cast: false });
  for (const s of [1, -1]) {
    const f = plane(tw, Math.min(0.08, bh * 0.4));
    if (s < 0) f.rotateY(Math.PI);
    f.translate(0, bh / 2 - Math.min(0.04, bh * 0.2), s * (bd / 2 + 0.0012));
    k.add('print', tape(f), { uv: 'keep', rect: pr(tcell), cast: false });
  }
  // label on the front
  if (k.q >= 1 && labelSeed % 3 !== 2) {
    const cell = pick(['label', 'fragile', 'arrows', 'label'], labelSeed);
    const lw = Math.min(bw * 0.45, cell === 'arrows' ? 0.1 : 0.16);
    const lh = cell === 'arrows' ? lw : lw * (cell === 'fragile' ? 0.5 : 0.62);
    const lp = plane(lw, lh);
    lp.translate(bw * 0.18, -bh * 0.1, bd / 2 + 0.0015);
    k.add('print', tape(lp), { uv: 'keep', rect: pr(cell), cast: false });
  }
}

export function boxStack(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  let y = y0;
  let layer = 0;
  let seed = o.v * 7;
  const layers = Math.max(1, Math.round(h / 0.42));
  const lh = h / layers;
  while (layer < layers) {
    const shrink = 1 - layer * 0.12;
    const lw = w * shrink, ld = d * Math.max(0.6, shrink + 0.05);
    const nx = lw > 0.9 ? 2 : 1;
    const nz = ld > 0.9 ? 2 : 1;
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const cw = lw / nx, cd = ld / nz;
        const bw = cw * k.r(0.86, 0.97), bd = cd * k.r(0.86, 0.97);
        const bh = lh * (layer === layers - 1 ? k.r(0.75, 0.99) : 0.995);
        if (layer > 0 && k.rand() < 0.25 && nx * nz > 1) continue;
        const cx = -lw / 2 + cw * (ix + 0.5) + k.r(-0.02, 0.02) + (layer % 2 ? 0.03 : -0.02) * (w > 0.6 ? 1 : 0);
        const cz = -ld / 2 + cd * (iz + 0.5) + k.r(-0.02, 0.02);
        const yaw = k.r(-0.06, 0.06);
        const ex = Math.abs(cx) + bw / 2 + Math.abs(Math.sin(yaw)) * bd / 2;
        const sx = ex > w / 2 ? (w / 2 - bw / 2 - 0.005) * Math.sign(cx) : cx;
        cardboardBox(k, bw, bh, bd, [sx, y + bh / 2, cz], yaw, seed++);
      }
    }
    y += lh;
    layer++;
  }
  blob(k, w * 1.02, d * 1.02);
}

// ───────────────────────────── trolley ─────────────────────────────
export function trolley(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const wr = Math.min(0.06, h * 0.07);
  if (o.v % 2 === 0) {
    // platform trolley with push handle at the back
    const deckY = y0 + wr * 2 + 0.06;
    k.add('paint', rbox(w, 0.04, d - 0.04, 0.008), { at: [0, deckY, 0.02], color: C.slate });
    k.add('plastic', rbox(w - 0.03, 0.008, d - 0.07, 0.003), { at: [0, deckY + 0.024, 0.02], color: C.black });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) caster(k, sx * (w / 2 - 0.08), y0, sz * (d / 2 - 0.1) + 0.02, wr, 0, C.black);
    const hz = -d / 2 + 0.03;
    for (const sx of [-1, 1]) k.addAll('paint', pipe([[sx * (w / 2 - 0.05), deckY, hz], [sx * (w / 2 - 0.05), h / 2 - 0.05, hz], [sx * (w / 2 - 0.12), h / 2 - 0.016, hz]], 0.014, 10), { color: accent(o, [C.coralDeep, '#2f5d8a', C.tealDeep]) });
    k.addAll('paint', pipe([[-(w / 2 - 0.12), h / 2 - 0.016, hz], [w / 2 - 0.12, h / 2 - 0.016, hz]], 0.014, 10), { color: accent(o, [C.coralDeep, '#2f5d8a', C.tealDeep]) });
    k.add('plastic', cyl(0.019, 0.019, w * 0.4, 12), { at: [0, h / 2 - 0.016, hz], rot: [0, 0, Math.PI / 2], color: C.black });
    // a box riding on it
    if (k.q >= 1 && h > 0.6) cardboardBox(k, w * 0.6, Math.min(0.35, h * 0.35), d * 0.55, [0, deckY + 0.028 + Math.min(0.35, h * 0.35) / 2, d * 0.12], 0.08, o.v + 1);
  } else {
    // two-tier utility cart
    const col = accent(o, [C.tealDeep, C.charcoal, C.offWhite]);
    const trays = [y0 + wr * 2 + 0.12, h / 2 - 0.04];
    for (const ty of trays) {
      k.add('plastic', rbox(w, 0.04, d, 0.012, 2), { at: [0, ty, 0], color: col });
      k.add('plastic', rbox(w - 0.03, 0.01, d - 0.03), { at: [0, ty + 0.02, 0], color: shadeOf(col, 0.8), cast: false });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.add('plastic', rbox(0.035, trays[1] - trays[0] + 0.06, 0.035, 0.01), { at: [sx * (w / 2 - 0.03), (trays[0] + trays[1]) / 2, sz * (d / 2 - 0.03)], color: col });
      caster(k, sx * (w / 2 - 0.05), y0, sz * (d / 2 - 0.05), wr * 0.7, 0);
    }
    if (k.q >= 1) {
      for (let i = 0; i < 4; i++) k.add('print', rbox(0.055, 0.28, 0.24, 0.003), { at: [-w * 0.25 + i * 0.058, trays[0] + 0.16, 0], faces: { px: pr(`binder${i}`) }, rect: pr(`binder${i}`), cast: k.smallCast });
      k.add('print', rbox(0.22, 0.04, 0.3, 0.002), { at: [w * 0.18, trays[1] + 0.04, 0], faces: { py: pr('paper') }, rect: pr('paperEdge'), cast: k.smallCast });
    }
  }
  blob(k, w * 1.02, d * 1.02);
}


// ───────────────────────────── trash bin ─────────────────────────────
export function trashBin(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const r = Math.min(w, d) / 2;
  const seg = k.lod(14, 20, 28, 32);
  const style = o.v % 3;
  const col = accent(o, [C.slate, '#2f7fd9', C.charcoal, C.tealDeep]);
  const body = lathe([[0, 0], [r * 0.82, 0], [r * 0.84, 0.01], [r * 0.97, h * 0.96], [r, h * 0.97], [r, h], [r * 0.95, h], [r * 0.93, h * 0.95], [r * 0.8, 0.03], [0, 0.03]], seg);
  if (style === 1) k.add('perf', body, { at: [0, y0, 0], color: C.charcoal, uv: 'cyl' });
  else k.add('plastic', body, { at: [0, y0, 0], color: col, uv: 'cyl' });
  // liner bag folded over the rim
  k.add('plastic', torus(r * 0.985, 0.006, 6, seg), { at: [0, y0 + h - 0.004, 0], rot: [Math.PI / 2, 0, 0], color: C.black, cast: false });
  k.add('plastic', cyl(r * 0.99, r * 0.98, 0.05, seg, true), { at: [0, y0 + h - 0.03, 0], color: C.black, cast: false });
  if (style === 2) {
    const lid = lathe([[r * 1.01, 0], [r * 0.98, 0.03], [r * 0.6, 0.07], [0, 0.08]], seg);
    k.add('plastic', lid, { at: [0, y0 + h - 0.08 + 0.0, 0], color: col });
    k.add('plastic', rbox(r * 0.9, 0.02, 0.012, 0.004), { at: [0, y0 + h - 0.02, r * 0.55], color: C.black, cast: false });
  } else if (k.q >= 1) {
    // crumpled paper
    for (let i = 0; i < 3; i++) {
      const g = sphere(0.035, 7, 5);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let j = 0; j < p.count; j++) p.setXYZ(j, p.getX(j) * k.r(0.8, 1.2), p.getY(j) * k.r(0.8, 1.2), p.getZ(j) * k.r(0.8, 1.2));
      g.computeVertexNormals();
      k.add('print', g, { at: [k.r(-r, r) * 0.4, y0 + h - 0.06 + i * 0.01, k.r(-r, r) * 0.4], uv: 'box', rect: pr('paper'), cast: false });
    }
  }
  blob(k, r * 2.1, r * 2.1);
}

// ───────────────────────────── fire extinguisher ─────────────────────────────
export function fireExtinguisher(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const r = Math.min(w, d) * 0.36;
  const seg = k.lod(14, 20, 24, 28);
  const standH = h > 0.7 ? 0.04 : 0;
  const bodyH = Math.min(h - standH - 0.12, 0.52);
  const by = y0 + standH;
  if (standH > 0) {
    k.add('plastic', rbox(Math.min(w, r * 3), standH, Math.min(d, r * 3), 0.01), { at: [0, y0 + standH / 2, 0], color: C.charcoal });
  }
  const red = accent(o, ['#c62f25', '#b8261e']);
  if (standH === 0) {
    // wall bracket: back plate, two straps and a foot under the cylinder
    const zb = -d / 2;
    k.add('paint', rbox(0.07, bodyH * 0.86, 0.006, 0.002), { at: [0, by + bodyH * 0.47, zb + 0.003], color: C.charcoal });
    for (const f of [0.22, 0.74]) {
      k.add('metal', rbox(0.045, 0.028, Math.max(0.004, d / 2 - r + 0.004), 0.002), { at: [0, by + bodyH * f, zb + (d / 2 - r + 0.004) / 2], color: C.steel });
      k.add('metal', new THREE.CylinderGeometry(r * 1.012, r * 1.012, 0.022, seg, 1, true), { at: [0, by + bodyH * f, 0], color: C.steel, uv: 'cyl' });
    }
    k.add('metal', rbox(0.06, 0.006, d / 2 + r * 0.3, 0.002), { at: [0, by - 0.004, zb + (d / 2 + r * 0.3) / 2], color: C.steel });
  }
  k.add('paint', lathe([[0, 0], [r * 0.95, 0], [r, 0.02], [r, bodyH * 0.86], [r * 0.85, bodyH * 0.95], [r * 0.4, bodyH], [r * 0.3, bodyH + 0.01], [0, bodyH + 0.01]], seg), { at: [0, by, 0], color: red, uv: 'cyl' });
  k.add('plastic', cyl(r * 1.01, r * 1.01, 0.03, seg), { at: [0, by + 0.015, 0], color: C.black });
  // wrap-around label (front arc)
  const lab = new THREE.CylinderGeometry(r + 0.0015, r + 0.0015, bodyH * 0.42, seg, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  k.add('print', lab, { at: [0, by + bodyH * 0.45, 0], uv: 'keep', rect: pr('extLabel'), cast: false });
  // valve, lever, gauge, pin
  const vy = by + bodyH + 0.01;
  k.add('chrome', cyl(0.016, 0.02, 0.05, 12), { at: [0, vy + 0.025, 0], color: C.steel });
  k.add('paint', rbox(0.11, 0.012, 0.025, 0.004), { at: [-0.02, vy + 0.06, 0], rot: [0, 0, 0.18], color: C.black });
  k.add('paint', rbox(0.1, 0.012, 0.025, 0.004), { at: [-0.025, vy + 0.042, 0], rot: [0, 0, -0.05], color: C.black });
  k.add('chrome', cyl(0.018, 0.018, 0.012, 14), { at: [0.03, vy + 0.03, 0.01], rot: [Math.PI / 2, 0, 0], color: C.steel });
  k.add('print', new THREE.CircleGeometry(0.015, 14), { at: [0.03, vy + 0.03, 0.0165], uv: 'keep', rect: pr('gauge'), cast: false });
  k.add('chrome', torus(0.009, 0.0018, 4, 10), { at: [0.012, vy + 0.05, 0.02], color: C.steel, cast: false });
  // hose to a nozzle clipped on the side
  k.add('plastic', pipeTube([[0.02, vy + 0.035, -0.012], [0.07, vy + 0.0, -0.02], [r + 0.02, by + bodyH * 0.6, -0.01], [r + 0.012, by + bodyH * 0.35, 0.0]], 0.008), { color: C.black });
  k.add('plastic', cyl(0.012, 0.009, 0.05, 10), { at: [r + 0.012, by + bodyH * 0.31, 0], color: C.black });
  blob(k, r * 2.4, r * 2.4);
}

function pipeTube(pts: V3[], r: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, 16, r, 6, false);
}

// ───────────────────────────── duct pipe ─────────────────────────────
/** Built along X (the caller rotates long-Z boxes). */
export function ductPipe(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const L = w;
  const D = Math.min(h, d) * (h > d + 0.05 ? 1 : 0.98);
  const round = o.v % 2 === 0;
  const R = D / 2;
  const dy = h > D + 0.04 ? h / 2 - R - Math.min(0.3, (h - D) * 0.5) : 0;
  const galv: V3 = [1.06, 1.04, 1.0];
  const seg = k.lod(14, 20, 28, 32);
  if (round) {
    const g = cyl(R * 0.97, R * 0.97, L, seg, true);
    g.rotateZ(Math.PI / 2);
    k.add('metal', g, { at: [0, dy, 0], color: galv, grain: 'x' });
    // spiral seam
    if (k.q >= 2) {
      const pitch = 0.16;
      const turns = L / pitch;
      const pts: V3[] = [];
      const steps = Math.min(1600, Math.ceil(turns * 10));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * turns * Math.PI * 2;
        pts.push([-L / 2 + t * L, dy + Math.cos(a) * R * 0.975, Math.sin(a) * R * 0.975]);
      }
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      k.add('metal', new THREE.TubeGeometry(curve, steps, 0.0035, 3, false), { color: galv, cast: false });
    }
    // joints
    const nJ = Math.max(1, Math.floor(L / 1.5));
    for (let i = 0; i <= nJ; i++) {
      const x = -L / 2 + (i / nJ) * L;
      const jg = cyl(R, R, 0.04, seg, true);
      jg.rotateZ(Math.PI / 2);
      k.add('metal', jg, { at: [Math.max(-L / 2 + 0.02, Math.min(L / 2 - 0.02, x)), dy, 0], color: [0.95, 0.95, 0.98] });
    }
  } else {
    k.add('metal', rbox(L, D * 0.94, Math.min(d, D * 1.3) * 0.94, 0.008), { at: [0, dy, 0], color: galv, grain: 'x' });
    const nJ = Math.max(1, Math.floor(L / 1.2));
    for (let i = 0; i <= nJ; i++) {
      const x = -L / 2 + (i / nJ) * L;
      k.add('metal', rbox(0.03, D, Math.min(d, D * 1.3), 0.004), { at: [Math.max(-L / 2 + 0.015, Math.min(L / 2 - 0.015, x)), dy, 0], color: [0.92, 0.92, 0.95] });
    }
  }
  // hangers: strap + threaded rod to the top of the box
  if (h / 2 - (dy + R) > 0.03) {
    const nH = Math.max(1, Math.round(L / 2));
    for (let i = 0; i < nH; i++) {
      const x = -L / 2 + (i + 0.5) * (L / nH);
      const top = h / 2;
      k.add('chrome', cyl(0.005, 0.005, top - (dy + R), 6), { at: [x, (top + dy + R) / 2, 0], color: C.steel, cast: k.smallCast });
      if (round) {
        const s = torus(R + 0.006, 0.006, 4, seg, Math.PI);
        k.add('metal', s, { at: [x, dy, 0], rot: [0, Math.PI / 2, Math.PI], color: [0.8, 0.8, 0.84] });
        k.add('metal', rbox(0.025, 0.004, 2 * R + 0.06), { at: [x, dy + R + 0.006, 0], color: [0.8, 0.8, 0.84], cast: false });
      } else {
        k.add('metal', rbox(0.04, 0.006, Math.min(d, D * 1.3) + 0.04), { at: [x, dy + D / 2 + 0.005, 0], color: [0.8, 0.8, 0.84], cast: false });
      }
    }
  }
}

// ───────────────────────────── column ─────────────────────────────
export function column(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const R = Math.min(w, d) / 2;
  const col = o.color ?? pick([C.white, C.offWhite, '#e8e1d4'], o.v);
  const seg = k.lod(18, 28, 40, 48);
  if (o.v % 2 === 0) {
    const r = R * 0.82;
    const prof: [number, number][] = [
      [0, 0], [R, 0], [R, 0.08], [R * 0.95, 0.1], [r, 0.14],
      [r, h - 0.24], [r * 1.02, h - 0.2], [R * 0.92, h - 0.1], [R, h - 0.06], [R, h], [0, h],
    ];
    k.add('paint', lathe(prof, seg), { at: [0, y0, 0], color: col, uv: 'cyl' });
    k.add('plastic', cyl(R * 1.002, R * 1.002, 0.07, seg), { at: [0, y0 + 0.035, 0], color: C.charcoal });
  } else {
    const s = R * 1.6;
    k.add('paint', rbox(s, h - 0.25, s, 0.012, 2), { at: [0, y0 + 0.1 + (h - 0.25) / 2, 0], color: col, grain: 'y' });
    k.add('plastic', rbox(Math.min(w, s * 1.08), 0.1, Math.min(d, s * 1.08), 0.006), { at: [0, y0 + 0.05, 0], color: C.charcoal });
    k.add('paint', rbox(Math.min(w, s * 1.14), 0.08, Math.min(d, s * 1.14), 0.01), { at: [0, h / 2 - 0.11, 0], color: col });
    k.add('paint', rbox(Math.min(w, s * 1.08), 0.07, Math.min(d, s * 1.08), 0.01), { at: [0, h / 2 - 0.035, 0], color: col });
    // stainless corner guards
    if (k.q >= 1) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.add('chrome', rbox(0.03, 1.2, 0.03, 0.003), { at: [sx * (s / 2 - 0.012), y0 + 0.1 + 0.6, sz * (s / 2 - 0.012)], color: C.steel, cast: false });
    }
  }
  blob(k, Math.min(w, R * 2.4), Math.min(d, R * 2.4));
}

// ───────────────────────────── railing ─────────────────────────────
/** Built along X. */
export function railing(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const L = w;
  const n = Math.max(1, Math.ceil(L / 1.2));
  const span = L / n;
  const metal: V3 = [1.1, 1.1, 1.12];
  const railR = Math.min(0.025, d / 2);
  const topY = h / 2 - railR;
  const postW = Math.min(0.04, d * 0.8);
  const glass = o.v % 2 === 0;
  for (let i = 0; i <= n; i++) {
    const x = Math.max(-L / 2 + postW / 2, Math.min(L / 2 - postW / 2, -L / 2 + i * span));
    k.add('metal', rbox(postW, h - railR * 2 - 0.02, postW, 0.004), { at: [x, y0 + 0.02 + (h - railR * 2 - 0.02) / 2, 0], color: metal, grain: 'y' });
    k.add('metal', rbox(0.08, 0.012, Math.min(d, 0.08), 0.003), { at: [x, y0 + 0.006, 0], color: metal, cast: false });
  }
  // handrail
  const hr = cyl(railR, railR, L, k.lod(10, 14, 18, 20));
  hr.rotateZ(Math.PI / 2);
  if (o.v % 3 === 2) k.add('wood', hr, { at: [0, topY, 0], color: C.oak, grain: 'x' });
  else k.add('chrome', hr, { at: [0, topY, 0], color: C.steel });
  if (glass) {
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (i + 0.5) * span;
      const gh = h - 0.2;
      k.add('clear', rbox(span - postW - 0.04, gh, 0.012), { at: [x, y0 + 0.08 + gh / 2, 0], color: [0.1, 0.16, 0.15] });
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        k.add('chrome', rbox(0.03, 0.05, 0.03, 0.004), { at: [x + sx * (span / 2 - postW / 2 - 0.02), y0 + 0.08 + gh / 2 + sy * gh * 0.32, 0], color: C.steel, cast: false });
      }
    }
  } else {
    const bottom = y0 + 0.1;
    const midTop = topY - 0.08;
    const br = cyl(0.012, 0.012, L, 8);
    br.rotateZ(Math.PI / 2);
    k.add('metal', br, { at: [0, bottom, 0], color: metal });
    const br2 = cyl(0.012, 0.012, L, 8);
    br2.rotateZ(Math.PI / 2);
    k.add('metal', br2, { at: [0, midTop, 0], color: metal });
    const nb = Math.round(L / 0.11);
    for (let i = 0; i < nb; i++) {
      const x = -L / 2 + (i + 0.5) * (L / nb);
      k.add('metal', cyl(0.007, 0.007, midTop - bottom, 6), { at: [x, (midTop + bottom) / 2, 0], color: metal, cast: k.smallCast });
    }
  }
}

// ───────────────────────────── bench ─────────────────────────────
/** Built along X. */
export function bench(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const legCol = accent(o, [C.black, C.charcoal, C.tealDeep]);
  const seatT = 0.04;
  if (o.v % 2 === 0) {
    const n = Math.max(3, Math.round(d / 0.08));
    const sw = d / n - 0.01;
    for (let i = 0; i < n; i++) {
      k.add('wood', rbox(w, seatT, sw, 0.006), { at: [0, h / 2 - seatT / 2, -d / 2 + sw / 2 + 0.005 + i * (d / n)], color: C.oak, grain: 'x' });
    }
  } else {
    k.add('wood', rbox(w, 0.025, d, 0.004), { at: [0, h / 2 - 0.09, 0], color: C.walnut, grain: 'x' });
    k.add('fabric', rbox(w - 0.02, 0.07, d - 0.02, 0.025, 3), { at: [0, h / 2 - 0.04, 0], color: pick([C.tealDeep, C.coralDeep, C.slate], o.v) });
  }
  // flat-bar frames
  const legs = w > 2.2 ? 3 : 2;
  for (let i = 0; i < legs; i++) {
    const x = legs === 2 ? (i ? 1 : -1) * (w / 2 - 0.12) : -w / 2 + 0.12 + i * ((w - 0.24) / 2);
    const top = h / 2 - (o.v % 2 === 0 ? seatT : 0.1);
    k.addAll('paint', pipe([[x, y0 + 0.01, -d / 2 + 0.03], [x, top - 0.012, -d / 2 + 0.06], [x, top - 0.012, d / 2 - 0.06], [x, y0 + 0.01, d / 2 - 0.03]], 0.012, 8), { color: legCol });
  }
  blob(k, w * 1.0, d * 1.06);
}

// ───────────────────────────── reception desk ─────────────────────────────
export function reception(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const acc = accent(o, [C.tealDeep, C.coralDeep, C.navy]);
  const ledgeD = Math.min(0.34, d * 0.42);
  const frontT = 0.05;
  const kick = 0.08;
  const fz = d / 2 - ledgeD + frontT / 2 + 0.02;
  // front panel: vertical wood slats over an accent backer
  k.add('paint', rbox(w, h - 0.04 - kick, frontT, 0.006), { at: [0, y0 + kick + (h - 0.04 - kick) / 2, fz], color: acc });
  k.add('plastic', rbox(w - 0.04, kick, frontT - 0.02), { at: [0, y0 + kick / 2, fz - 0.01], color: C.black });
  const slatW = 0.045;
  const nS = Math.floor((w - 0.04) / (slatW + 0.025));
  const logoW = Math.min(0.9, w * 0.4);
  for (let i = 0; i < nS; i++) {
    const x = -w / 2 + 0.03 + slatW / 2 + i * ((w - 0.06 - slatW) / (nS - 1));
    if (Math.abs(x) < logoW / 2 + 0.02) continue;
    k.add('wood', rbox(slatW, h - 0.06 - kick, 0.025, 0.004), { at: [x, y0 + kick + (h - 0.06 - kick) / 2, fz + frontT / 2 + 0.0125], color: C.oak, grain: 'y' });
  }
  // logo plate
  k.add('print', rbox(logoW, logoW * 0.25, 0.012, 0.004), { at: [0, y0 + h * 0.6, fz + frontT / 2 + 0.006], faces: { pz: pr('logo') }, rect: pr('logo') });
  // ledge with LED strip underneath
  k.add('stone', rbox(w + 0.0, 0.035, ledgeD, 0.006, 2), { at: [0, h / 2 - 0.0175, d / 2 - ledgeD / 2], color: '#ffffff' });
  k.add('glow', rbox(w - 0.1, 0.006, 0.01), { at: [0, h / 2 - 0.04, d / 2 - 0.03], color: [3.2, 2.6, 1.8] });
  // work surface behind (lower) + side returns
  const workY = y0 + Math.min(0.74, h * 0.68);
  const workD = d - ledgeD;
  k.add('wood', rbox(w - 0.06, 0.03, workD, 0.006), { at: [0, workY, -d / 2 + workD / 2], color: C.white === '#f1efea' ? C.birch : C.birch, grain: 'x' });
  for (const sx of [-1, 1]) k.add('paint', rbox(0.04, h - 0.04, d - 0.02, 0.006), { at: [sx * (w / 2 - 0.02), y0 + (h - 0.04) / 2, -0.01], color: acc });
  // monitor + keyboard + bell
  if (k.q >= 1) {
    const mx = w * 0.2;
    k.add('plastic', rbox(0.56, 0.34, 0.02, 0.004), { at: [mx, workY + 0.32, -d / 2 + 0.2], rot: [0, Math.PI, 0], color: C.black });
    k.add('screen', plane(0.54, 0.31), { at: [mx, workY + 0.325, -d / 2 + 0.189], rot: [0, Math.PI, 0], uv: 'keep', rect: sr('kanban'), color: [1.1, 1.1, 1.1] });
    k.add('metal', rbox(0.05, 0.15, 0.02, 0.006), { at: [mx, workY + 0.09, -d / 2 + 0.22], color: C.alu });
    k.add('metal', rbox(0.2, 0.01, 0.16, 0.004), { at: [mx, workY + 0.02, -d / 2 + 0.22], color: C.alu });
    k.add('print', rbox(0.42, 0.016, 0.13, 0.004), { at: [mx, workY + 0.023, -d / 2 + 0.38], faces: { py: pr('keyrow') }, rect: pr('white'), color: '#dddfe3' });
    k.add('chrome', sphere(0.04, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), { at: [-w * 0.3, h / 2 + 0.008, d / 2 - ledgeD / 2], color: [1.2, 1.0, 0.6] });
    k.add('plastic', cyl(0.045, 0.045, 0.01, 16), { at: [-w * 0.3, h / 2 + 0.005, d / 2 - ledgeD / 2], color: C.black });
  }
  blob(k, w * 1.02, d * 1.02);
}

