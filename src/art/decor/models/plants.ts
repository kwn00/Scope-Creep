/** Plants: potted foliage, fiddle-leaf fig, long planter (snake plants), hanging pothos. */
import { type Kit, type V3, cyl, lathe, pipe, rbox, torus, tube } from '../kit';
import { C, type ModelOpts, blob, jitter, leafGeo, orient, pick } from './common';

const POTS = [C.terracotta, C.white, C.tealDeep, C.charcoal, '#d9cbb2'];
const GREENS = ['#4f8f3a', '#3f7a3a', '#5c9a45', '#2f6a3c'];

function pot(k: Kit, r: number, ph: number, col: string | V3, style: number): number {
  const y0 = k.y0;
  const seg = k.lod(14, 20, 28, 36);
  let prof: [number, number][];
  if (style === 0) {
    // tapered pot with rolled rim
    prof = [[0, 0], [r * 0.72, 0], [r * 0.74, 0.01], [r * 0.92, ph * 0.86], [r * 0.98, ph * 0.87], [r, ph * 0.93], [r, ph], [r * 0.9, ph], [r * 0.86, ph * 0.9]];
  } else if (style === 1) {
    // cylinder planter with chamfered base
    prof = [[0, 0], [r * 0.9, 0], [r, ph * 0.06], [r, ph], [r * 0.92, ph], [r * 0.92, ph * 0.9]];
  } else {
    // bowl
    prof = [[0, 0], [r * 0.5, 0], [r * 0.85, ph * 0.3], [r, ph * 0.75], [r * 0.98, ph], [r * 0.9, ph], [r * 0.86, ph * 0.85]];
  }
  k.add(style === 1 ? 'paint' : 'gloss', lathe(prof, seg), { at: [0, y0, 0], color: col, uv: 'cyl' });
  const soilY = y0 + ph * 0.87;
  k.add('soil', cyl(r * 0.88, r * 0.88, 0.01, seg), { at: [0, soilY, 0], color: '#ffffff' });
  return soilY;
}

/** Fan of leaves on stems from the soil (rubber plant / peace lily style). */
function foliage(k: Kit, soilY: number, top: number, halfW: number, n: number, opts: { len: [number, number]; wid: number; shape: number; colors: string[]; stemCol: string; upright: number }): void {
  const segs = k.lod(4, 5, 6, 7);
  for (let i = 0; i < n; i++) {
    const t = (i + k.rand() * 0.8) / n;
    const yaw = i * 2.39996 + k.r(-0.3, 0.3); // golden angle spiral
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    const len = k.r(opts.len[0], opts.len[1]) * (1.1 - t * 0.35);
    const elev = (opts.upright * (0.35 + t * 0.6) + k.r(-0.15, 0.15)) * Math.PI / 2;
    const reachH = Math.cos(elev) * len;
    const tipR = Math.max(0.02, Math.min(halfW - reachH * 0.95, halfW * (0.15 + 0.5 * (1 - t))));
    const sy = soilY + (top - soilY) * (0.15 + 0.6 * t) - Math.sin(elev) * len * 0.5;
    const baseY = Math.min(sy, top - Math.sin(elev) * len - 0.01);
    const tip: V3 = [dx * tipR, Math.max(soilY + 0.02, baseY), dz * tipR];
    // stem from soil centre to leaf base
    k.add('plastic', tube([[dx * 0.01, soilY, dz * 0.01], [dx * tipR * 0.4, soilY + (tip[1] - soilY) * 0.6, dz * tipR * 0.4], tip], 0.0045, 4, 3), { color: opts.stemCol, cast: k.smallCast });
    const leaf = leafGeo(len, len * opts.wid, k.r(0.2, 0.45), k.r(0.3, 0.9), segs, opts.shape);
    orient(leaf, yaw, -(Math.PI / 2 - elev), k.r(-0.25, 0.25), tip);
    k.add('leaf', leaf, { uv: 'keep', color: jitter(k, pick(opts.colors, i), 0.12, 0.05) });
  }
}

export function plant(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const R = Math.min(w, d) / 2;
  const r = Math.min(R * 0.6, 0.22);
  const ph = Math.min(h * 0.36, r * 1.7);
  const soilY = pot(k, r, ph, o.color ?? pick(POTS, o.v), o.v % 3 === 2 ? 2 : 0);
  const n = k.lod(16, 26, 38, 50);
  if (o.v % 2 === 0) {
    // rubber plant / broad glossy leaves
    foliage(k, soilY, k.y0 + h, R, n, { len: [0.16, 0.26].map((x) => x * Math.min(1.6, h / 0.9)) as [number, number], wid: 0.48, shape: 0.5, colors: GREENS, stemCol: '#4c6b34', upright: 0.75 });
  } else {
    // peace lily: narrow upright lanceolate leaves + a few white spathes
    foliage(k, soilY, k.y0 + h, R, n, { len: [0.2, 0.34].map((x) => x * Math.min(1.6, h / 0.9)) as [number, number], wid: 0.3, shape: 0.42, colors: ['#2f6a3c', '#3c7a42', '#2a5e36'], stemCol: '#3f6a34', upright: 0.9 });
    if (k.q >= 1) {
      for (let i = 0; i < 3; i++) {
        const yaw = i * 2.1 + 0.4;
        const sp = leafGeo(0.07, 0.05, 0.6, 0.1, 4, 0.5);
        const base: V3 = [-Math.sin(yaw) * 0.04, k.y0 + h * 0.78 + i * 0.02, -Math.cos(yaw) * 0.04];
        orient(sp, yaw, -0.3, 0, base);
        k.add('leaf', sp, { uv: 'keep', color: '#f4f2e4' });
        k.add('plastic', tube([[0, soilY, 0], [base[0] * 0.5, (soilY + base[1]) / 2, base[2] * 0.5], base], 0.003, 4, 3), { color: '#4c6b34', cast: false });
      }
    }
  }
  blob(k, r * 2.4, r * 2.4);
}

export function tallPlant(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const R = Math.min(w, d) / 2;
  const r = Math.min(R * 0.55, 0.26);
  const ph = Math.min(h * 0.26, r * 1.6);
  const basket = o.v % 2 === 1;
  let soilY: number;
  if (basket) {
    // woven basket planter
    const seg = k.lod(16, 24, 32, 40);
    k.add('fabric', lathe([[0, 0], [r * 0.85, 0], [r * 0.9, 0.01], [r, ph], [r * 0.94, ph], [r * 0.92, ph * 0.9]], seg), { at: [0, y0, 0], color: '#c9a77a', uv: 'cyl' });
    k.add('fabric', torus(r * 0.97, 0.012, 6, seg), { at: [0, y0 + ph, 0], rot: [Math.PI / 2, 0, 0], color: '#a8875c' });
    soilY = y0 + ph * 0.86;
    k.add('soil', cyl(r * 0.9, r * 0.9, 0.01, seg), { at: [0, soilY, 0], color: '#ffffff' });
  } else {
    soilY = pot(k, r, ph, o.color ?? pick([C.white, C.charcoal, '#d9cbb2'], o.v), 1);
  }
  // trunks (1–2), leaves clustered in the upper crown
  const trunks = o.v % 3 === 2 ? 1 : 2;
  const top = y0 + h;
  const segs = k.lod(4, 6, 7, 8);
  const leaves = k.lod(24, 40, 56, 72);
  const sizeK = Math.min(1.4, Math.max(0.6, h / 1.9));
  for (let tI = 0; tI < trunks; tI++) {
    const a = tI * 2.6 + 0.7;
    const lean = 0.04 + tI * 0.06;
    const th = (top - soilY) * (0.8 - tI * 0.16);
    const pts: V3[] = [
      [Math.cos(a) * 0.02, soilY, Math.sin(a) * 0.02],
      [Math.cos(a) * lean * 0.4, soilY + th * 0.35, Math.sin(a) * lean * 0.4],
      [Math.cos(a) * lean, soilY + th * 0.7, Math.sin(a) * lean],
      [Math.cos(a) * lean * 1.1, soilY + th, Math.sin(a) * lean * 1.1],
    ];
    k.add('wood', tube(pts, 0.017 - tI * 0.004, 6, 5), { color: [0.4, 0.31, 0.24], grain: 'y' });
    const nl = Math.round(leaves * (tI === 0 ? 0.6 : 0.4));
    for (let i = 0; i < nl; i++) {
      const u = i / Math.max(1, nl - 1);
      const t = 0.42 + 0.58 * Math.pow(u, 0.75);
      const y = soilY + th * t;
      const cx = Math.cos(a) * lean * Math.min(1.1, t * 1.15), cz = Math.sin(a) * lean * Math.min(1.1, t * 1.15);
      const yaw = i * 2.39996 + tI * 1.3 + k.r(-0.25, 0.25);
      const len = k.r(0.24, 0.36) * sizeK * (1.1 - (t - 0.42) * 0.45);
      const elev = t > 0.94 ? k.r(0.7, 1.2) : k.r(-0.05, 0.5);
      const reach = Math.max(0, Math.cos(elev) * len + 0.03);
      const maxR = Math.max(0.05, R * 0.98 - Math.hypot(cx, cz));
      const sc = reach > maxR ? maxR / reach : 1;
      const lenS = len * sc;
      const petiole: V3 = [cx - Math.sin(yaw) * 0.02, Math.min(y, top - Math.max(0, Math.sin(elev)) * lenS - 0.01), cz - Math.cos(yaw) * 0.02];
      const leaf = leafGeo(lenS, lenS * 0.68, k.r(0.12, 0.3), k.r(0.3, 0.9), segs, 0.7, -0.3);
      orient(leaf, yaw, -(Math.PI / 2 - elev), k.r(-0.35, 0.35), petiole);
      k.add('leaf', leaf, { uv: 'keep', color: jitter(k, pick(['#3b7330', '#326a2c', '#467f36', '#2d6230'], i), 0.12, 0.04) });
    }
  }
  blob(k, r * 2.4, r * 2.4);
}

export function planter(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const ph = Math.min(h * 0.45, 0.5);
  const style = o.v % 3;
  const shell = style === 0 ? 'wood' : style === 1 ? 'paint' : 'perf';
  const col = style === 0 ? C.walnut : style === 1 ? (o.color ?? '#7a5a44') : C.charcoal;
  if (style === 0) {
    // horizontal slats
    const n = Math.max(3, Math.round(ph / 0.09));
    for (let i = 0; i < n; i++) {
      const sh = ph / n - 0.006;
      const y = y0 + 0.02 + (i + 0.5) * (ph - 0.02) / n;
      k.add('wood', rbox(w, sh, d, 0.004), { at: [0, y, 0], color: i % 2 ? C.walnut : [0.42, 0.3, 0.22], grain: 'x' });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add('paint', rbox(0.04, 0.02, 0.04), { at: [sx * (w / 2 - 0.05), y0 + 0.01, sz * (d / 2 - 0.05)], color: C.black, cast: false });
  } else {
    k.add(shell, rbox(w, ph, d, 0.01, 2), { at: [0, y0 + ph / 2, 0], color: col });
    k.add(shell, rbox(w + 0.0, 0.03, d + 0.0, 0.01), { at: [0, y0 + ph - 0.015, 0], color: col });
  }
  const soilY = y0 + ph - 0.03;
  k.add('soil', rbox(w - 0.04, 0.01, d - 0.04), { at: [0, soilY, 0], color: '#ffffff' });
  // snake plants in clusters along the trough
  const clusters = Math.max(1, Math.round(w / 0.32));
  const maxL = y0 + h - soilY;
  const segs = k.lod(3, 4, 5, 6);
  const per = k.lod(5, 7, 9, 11);
  for (let c = 0; c < clusters; c++) {
    const cx = -w / 2 + (c + 0.5) * (w / clusters) + k.r(-0.04, 0.04);
    for (let i = 0; i < per; i++) {
      const yaw = k.r(0, Math.PI * 2);
      const len = maxL * k.r(0.45, 0.97);
      const wid = Math.min(0.07, len * 0.12);
      const elev = Math.PI / 2 - k.r(0.0, 0.28);
      const base: V3 = [cx + k.r(-0.05, 0.05), soilY, k.r(-d * 0.25, d * 0.25)];
      const leaf = leafGeo(len, wid, k.r(0.3, 0.6), k.r(-0.15, 0.2), segs, 0.4);
      orient(leaf, yaw, -(Math.PI / 2 - elev), k.r(-0.5, 0.5), base);
      const g = k.rand();
      k.add('leaf', leaf, { uv: 'keep', color: g < 0.25 ? [0.42, 0.5, 0.18] : jitter(k, '#2f6a35', 0.15, 0.06) });
    }
  }
  blob(k, w * 1.02, d * 1.1);
}

export function hangingPlant(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const R = Math.min(w, d) / 2;
  const r = Math.min(R * 0.45, 0.13);
  const ph = Math.min(r * 1.3, h * 0.25);
  const top = h / 2;
  const potTop = top - Math.max(0.15, h * 0.35);
  const potY = potTop - ph;
  // hook + cords
  k.add('chrome', torus(0.018, 0.004, 6, 14), { at: [0, top - 0.02, 0], color: C.steel, cast: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.addAll('plastic', pipe([[0, top - 0.035, 0], [Math.cos(a) * r * 0.95, potTop - 0.01, Math.sin(a) * r * 0.95]], 0.0022, 4), { color: '#d9cbb2', cast: false });
  }
  // pot (bowl)
  const seg = k.lod(14, 20, 24, 28);
  k.add('gloss', lathe([[0, 0], [r * 0.45, 0], [r * 0.85, ph * 0.35], [r, ph * 0.8], [r, ph], [r * 0.9, ph], [r * 0.86, ph * 0.88]], seg), { at: [0, potY, 0], color: o.color ?? pick([C.white, C.terracotta, C.tealDeep], o.v), uv: 'cyl' });
  const soilY = potY + ph * 0.88;
  k.add('soil', cyl(r * 0.86, r * 0.86, 0.008, seg), { at: [0, soilY, 0], color: '#ffffff' });
  // trailing vines with heart-shaped leaves
  const vines = k.lod(5, 7, 9, 11);
  const leavesPer = k.lod(5, 7, 9, 11);
  for (let v = 0; v < vines; v++) {
    const a = (v / vines) * Math.PI * 2 + k.r(-0.2, 0.2);
    const out = Math.min(R - 0.04, r * k.r(1.1, 1.7));
    const len = (soilY - y0) * k.r(0.45, 0.98);
    const pts: V3[] = [
      [Math.cos(a) * r * 0.6, soilY + 0.01, Math.sin(a) * r * 0.6],
      [Math.cos(a) * r * 1.05, soilY + 0.02, Math.sin(a) * r * 1.05],
      [Math.cos(a) * out, soilY - len * 0.4, Math.sin(a) * out],
      [Math.cos(a + 0.3) * out * 0.95, soilY - len, Math.sin(a + 0.3) * out * 0.95],
    ];
    k.add('plastic', tube(pts, 0.0028, 4, 5), { color: '#5d7f3a', cast: k.smallCast });
    for (let i = 0; i < leavesPer; i++) {
      const t = (i + 0.5) / leavesPer;
      // sample the polyline (approx)
      const seg2 = Math.min(2, Math.floor(t * 3));
      const lt = t * 3 - seg2;
      const p0 = pts[seg2 + 1 > 3 ? 2 : seg2 + 0], p1 = pts[Math.min(3, seg2 + 1)];
      const pos: V3 = [p0[0] + (p1[0] - p0[0]) * lt, p0[1] + (p1[1] - p0[1]) * lt, p0[2] + (p1[2] - p0[2]) * lt];
      const ll = k.r(0.05, 0.08);
      const leaf = leafGeo(ll, ll * 0.85, 0.25, 0.4, 4, 0.3);
      orient(leaf, a + Math.PI + k.r(-1.2, 1.2), -k.r(0.6, 1.4), k.r(-0.4, 0.4), pos);
      k.add('leaf', leaf, { uv: 'keep', color: jitter(k, i % 3 === 0 ? '#7aa840' : '#4f8f3a', 0.12, 0.05) });
    }
  }
}
