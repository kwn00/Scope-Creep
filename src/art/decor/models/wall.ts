/** Wall / ceiling dressing: clock, picture frame, lamps, exit sign, vent grille, blinds. */
import * as THREE from 'three';
import { Kit, type Rect, type V3, cyl, lathe, plane, rbox, shade, sphere, torus } from '../kit';
import { prCrop, sr } from '../atlas';
import { labelMaterial } from '../materials';
import { C, type ModelOpts, accent, blob, pick } from './common';

// ───────────────────────────── wall clock ─────────────────────────────
function clockDims(k: { w: number; h: number; d: number }): { R: number; depth: number; faceZ: number } {
  const R = Math.min(k.w, k.h) / 2;
  const depth = Math.min(k.d, 0.06);
  return { R, depth, faceZ: -k.d / 2 + depth * 0.45 };
}

export function wallClock(k: Kit, o: ModelOpts): void {
  const { R, depth, faceZ } = clockDims(k);
  const seg = k.lod(24, 36, 48, 64);
  const style = o.v % 3;
  const rimCol = accent(o, [C.black, C.white, C.walnut as unknown as string]);
  // rim: lathe ring profile around Z
  const rim = lathe([[R * 0.9, 0], [R, 0.004], [R, depth * 0.85], [R * 0.97, depth], [R * 0.9, depth * 0.95], [R * 0.9, depth * 0.5]], seg);
  rim.rotateX(Math.PI / 2);
  k.add(style === 2 ? 'wood' : 'paint', rim, { at: [0, 0, -k.d / 2 + depth], color: style === 2 ? C.walnut : rimCol, grain: 'x' });
  k.add('paint', cyl(R * 0.92, R * 0.92, 0.004, seg), { at: [0, 0, -k.d / 2 + 0.002], rot: [Math.PI / 2, 0, 0], color: C.charcoal, cast: false });
  const face = new THREE.CircleGeometry(R * 0.9, seg);
  k.add('print', face, { at: [0, 0, faceZ], uv: 'keep', rect: prCrop(style === 1 ? 'clock1' : 'clock0', 1), cast: false });
  // glass dome
  if (k.q >= 1) {
    const dome = sphere(R * 2.2, seg, 6, 0, Math.PI * 2, 0, Math.asin(Math.min(0.999, (R * 0.9) / (R * 2.2))));
    dome.rotateX(Math.PI / 2);
    dome.translate(0, 0, -R * 2.2 * Math.cos(Math.asin(Math.min(0.999, (R * 0.9) / (R * 2.2)))));
    k.add('clear', dome, { at: [0, 0, faceZ + depth * 0.45], color: [0.06, 0.07, 0.08], cast: false });
  }
}

/** Clock hands as a separate kit (hour, minute, second) — each pivots at the dial centre. */
export function clockHands(w: number, h: number, d: number, q: number, v: number): { hour: Kit; minute: Kit; second: Kit; faceZ: number } {
  const { R, faceZ } = clockDims({ w, h, d });
  const mk = (len: number, wid: number, z: number, col: string): Kit => {
    const k = new Kit(w, h, d, q, 1);
    const g = rbox(wid, len + wid, 0.002, wid * 0.45, 1);
    g.translate(0, len / 2 - wid * 0.6, z);
    k.add('paint', g, { color: col, cast: false });
    return k;
  };
  const dark = v % 3 === 1 ? '#26364d' : '#1b1f24';
  const hour = mk(R * 0.5, R * 0.065, faceZ + 0.003, dark);
  const minute = mk(R * 0.76, R * 0.045, faceZ + 0.006, dark);
  const second = mk(R * 0.8, R * 0.014, faceZ + 0.009, v % 3 === 1 ? '#3fa7a0' : '#d23a2f');
  second.add('paint', cyl(R * 0.04, R * 0.04, 0.004, 12), { at: [0, 0, faceZ + 0.01], rot: [Math.PI / 2, 0, 0], color: v % 3 === 1 ? '#3fa7a0' : '#d23a2f', cast: false });
  return { hour, minute, second, faceZ };
}

// ───────────────────────────── picture frame ─────────────────────────────
export function pictureFrame(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const fw = Math.min(w, h) * 0.055;
  const depth = Math.min(d, 0.035);
  const z0 = -d / 2;
  const style = o.v % 3;
  const frameSlot = style === 1 ? 'wood' : 'paint';
  const frameCol = style === 0 ? C.black : style === 1 ? C.oak : C.white;
  // four bars (mitred look via slight bevel)
  k.add(frameSlot, rbox(w, fw, depth, fw * 0.25, 1), { at: [0, h / 2 - fw / 2, z0 + depth / 2], color: frameCol, grain: 'x' });
  k.add(frameSlot, rbox(w, fw, depth, fw * 0.25, 1), { at: [0, -h / 2 + fw / 2, z0 + depth / 2], color: frameCol, grain: 'x' });
  for (const sx of [-1, 1]) k.add(frameSlot, rbox(fw, h - 2 * fw + 0.002, depth, fw * 0.25, 1), { at: [sx * (w / 2 - fw / 2), 0, z0 + depth / 2], color: frameCol, grain: 'y' });
  // mat
  const iw = w - 2 * fw, ih = h - 2 * fw;
  k.add('print', plane(iw, ih), { at: [0, 0, z0 + depth * 0.35], uv: 'keep', rect: prCrop('white', 1), color: '#f6f2ea', cast: false });
  const mat = Math.min(iw, ih) * 0.1;
  const caption = o.label ? Math.min(ih * 0.16, 0.1) : 0;
  const aw = iw - 2 * mat, ah = ih - 2 * mat - caption;
  const aspect = aw / ah;
  let cell: string;
  if (style === 2 && o.v % 4 === 2) cell = 'poster';
  else if (aspect > 1.25) cell = pick(['artL0', 'artL1', 'certificate'], o.v);
  else cell = pick(['art0', 'art1', 'art2', 'art3'], o.v);
  k.add('print', plane(aw, ah), { at: [0, caption / 2, z0 + depth * 0.35 + 0.001], uv: 'keep', rect: prCrop(cell, aspect), cast: false });
  if (o.label) {
    k.add('print', plane(aw, caption * 0.8), { at: [0, -ih / 2 + mat * 0.7 + caption * 0.4, z0 + depth * 0.35 + 0.001], uv: 'keep', rect: [0, 0, 1, 1], material: labelMaterial('caption', o.label), cast: false });
  }
  // glass
  if (k.q >= 1) k.add('clear', plane(iw, ih), { at: [0, 0, z0 + depth * 0.8], color: [0.04, 0.045, 0.05], cast: false });
}

// ───────────────────────────── pendant lamp ─────────────────────────────
export function pendantLamp(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const top = h / 2;
  const W = Math.min(w, d);
  const style = o.v % 3;
  const shell = accent(o, [C.black, C.tealDeep, C.white, C.mustard]);
  const seg = k.lod(18, 28, 36, 48);
  // canopy + cord
  k.add('paint', cyl(0.06, 0.065, 0.025, 20), { at: [0, top - 0.0125, 0], color: C.white });
  const shadeH = Math.min(h * 0.6, style === 2 ? W * 0.7 : W * 0.5);
  const shadeTop = -h / 2 + shadeH;
  k.add('plastic', cyl(0.003, 0.003, top - shadeTop - 0.02, 6), { at: [0, (top + shadeTop) / 2, 0], color: C.black, cast: false });
  k.add('paint', cyl(0.018, 0.022, 0.05, 12), { at: [0, shadeTop + 0.015, 0], color: shell });
  const R = W / 2;
  let outer: [number, number][];
  let inner: [number, number][];
  if (style === 0) {
    // dome
    outer = [];
    inner = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * (Math.PI / 2);
      outer.push([R * Math.sin(a), shadeH * Math.cos(a)]);
      inner.push([R * 0.97 * Math.sin(a), shadeH * 0.97 * Math.cos(a)]);
    }
    outer.reverse();
  } else if (style === 1) {
    // cone
    outer = [[R, 0], [R * 0.98, 0.01], [0.03, shadeH], [0, shadeH]];
    inner = [[0.02, shadeH * 0.97], [R * 0.96, 0.008]];
  } else {
    // drum
    outer = [[R, 0], [R, shadeH], [0.02, shadeH]];
    inner = [[0.02, shadeH * 0.97], [R * 0.97, shadeH * 0.97], [R * 0.97, 0.004]];
  }
  const y0s = -h / 2;
  k.add('paint', lathe(outer, seg), { at: [0, y0s, 0], color: shell, uv: 'cyl' });
  // glowing interior + bulb (blooms)
  const inn = lathe(inner.slice().sort((a, b) => b[1] - a[1]), seg);
  k.add('glow', inn, { at: [0, y0s, 0], color: [2.0, 1.75, 1.35] });
  k.add('glow', sphere(Math.min(0.05, R * 0.3), 14, 10), { at: [0, y0s + shadeH * 0.45, 0], color: [9, 7.6, 5.6] });
  // rim ring
  k.add('chrome', torus(R * 0.99, 0.004, 4, seg), { at: [0, y0s + 0.002, 0], rot: [Math.PI / 2, 0, 0], color: [1.15, 0.95, 0.65], cast: false });
}

// ───────────────────────────── floor lamp ─────────────────────────────
export function floorLamp(k: Kit, o: ModelOpts): void {
  const { w, h, d, y0 } = k;
  const R = Math.min(w, d) / 2;
  const seg = k.lod(18, 24, 32, 40);
  const shadeH = Math.min(0.34, h * 0.22);
  const shadeR = R * 0.95;
  const shadeY = h / 2 - shadeH / 2;
  if (o.v % 2 === 0) {
    k.add('paint', lathe([[0, 0], [R * 0.6, 0], [R * 0.6, 0.02], [R * 0.4, 0.035], [0, 0.04]], seg), { at: [0, y0, 0], color: C.black });
    k.add('chrome', cyl(0.012, 0.012, h - shadeH - 0.03, 10), { at: [0, y0 + 0.03 + (h - shadeH - 0.03) / 2, 0], color: [1.1, 0.95, 0.7] });
  } else {
    // wooden tripod
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = cyl(0.014, 0.01, h - shadeH * 0.6, 8);
      leg.translate(0, (h - shadeH * 0.6) / 2, 0);
      const tilt = Math.atan2(R * 0.7, h - shadeH);
      leg.rotateZ(tilt);
      leg.rotateY(a);
      k.add('wood', leg, { at: [Math.cos(a) * R * 0.75, y0, -Math.sin(a) * R * 0.75], color: C.walnut, grain: 'y' });
    }
  }
  // drum shade: lit fabric (unlit glow material, soft) + brighter inner
  const shade = cyl(shadeR, shadeR * 1.0, shadeH, seg, true);
  k.add('glow', shade, { at: [0, shadeY, 0], color: o.color ? [1.3, 1.1, 0.85] : [1.55, 1.35, 1.05] });
  k.add('glow', cyl(shadeR * 0.98, shadeR * 0.98, 0.004, seg), { at: [0, shadeY - shadeH / 2 + 0.02, 0], color: [5, 4.2, 3.1] });
  k.add('chrome', torus(shadeR, 0.003, 4, seg), { at: [0, shadeY + shadeH / 2, 0], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
  k.add('chrome', torus(shadeR, 0.003, 4, seg), { at: [0, shadeY - shadeH / 2, 0], rot: [Math.PI / 2, 0, 0], color: C.steel, cast: false });
  blob(k, R * 1.6, R * 1.6);
}

// ───────────────────────────── exit sign ─────────────────────────────
export function exitSign(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const depth = Math.min(d, 0.06);
  const z0 = -d / 2;
  k.add('paint', rbox(w, h, depth, Math.min(0.01, h * 0.08), 2), { at: [0, 0, z0 + depth / 2], color: C.white });
  const fw = w - 0.024, fh = h - 0.024;
  const face = plane(fw, fh);
  if (o.label) k.add('screen', face, { at: [0, 0, z0 + depth + 0.0008], uv: 'keep', rect: [0, 0, 1, 1], color: [2.4, 2.4, 2.4], material: labelMaterial('exit', o.label) });
  else k.add('screen', face, { at: [0, 0, z0 + depth + 0.0008], uv: 'keep', rect: sr(o.v % 2 === 0 ? 'exit0' : 'exit1'), color: [2.4, 2.4, 2.4] });
  // glow spill on the housing edges
  k.add('glow', rbox(w - 0.004, 0.004, depth * 0.6), { at: [0, -h / 2 - 0.0005, z0 + depth * 0.6], color: [0.2, 1.8, 0.7] });
}

// ───────────────────────────── vent grille ─────────────────────────────
/** Ceiling diffuser (box flattest along Y) or wall return grille (flattest along Z; the caller rotates X-flat boxes). */
export function ventGrille(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const col = o.color ?? C.white;
  if (h <= d && h <= w) {
    // ceiling diffuser facing down (-Y), top at +h/2
    const t = Math.min(h, 0.04);
    const top = h / 2;
    k.add('paint', rbox(w, 0.012, d, 0.003), { at: [0, top - 0.006, 0], color: col });
    k.add('plastic', rbox(w * 0.9, 0.002, d * 0.9), { at: [0, top - 0.011, 0], color: '#2a2e33', cast: false });
    const rings = 4;
    for (let i = 0; i < rings; i++) {
      const f = 0.86 - i * 0.2;
      const rw = w * f, rd = d * f, bw = Math.min(w, d) * 0.06;
      const y = top - 0.012 - (t - 0.012) * (0.35 + i * 0.18);
      for (const s of [-1, 1]) {
        k.add('paint', rbox(rw, 0.003, bw, 0.001), { at: [0, y, s * (rd / 2 - bw / 2)], rot: [s * 0.6, 0, 0], color: col, cast: false });
        k.add('paint', rbox(bw, 0.003, rd, 0.001), { at: [s * (rw / 2 - bw / 2), y, 0], rot: [0, 0, -s * 0.6], color: col, cast: false });
      }
    }
    k.add('paint', rbox(Math.min(w, d) * 0.12, 0.004, Math.min(w, d) * 0.12, 0.002), { at: [0, -h / 2 + 0.004, 0], color: col, cast: false });
    return;
  }
  // wall grille facing +Z
  const depth = Math.min(d, 0.03);
  const z0 = -d / 2;
  const fr = Math.min(w, h) * 0.06;
  k.add('paint', rbox(w, fr, depth, 0.003), { at: [0, h / 2 - fr / 2, z0 + depth / 2], color: col });
  k.add('paint', rbox(w, fr, depth, 0.003), { at: [0, -h / 2 + fr / 2, z0 + depth / 2], color: col });
  for (const sx of [-1, 1]) k.add('paint', rbox(fr, h - 2 * fr, depth, 0.003), { at: [sx * (w / 2 - fr / 2), 0, z0 + depth / 2], color: col });
  k.add('plastic', plane(w - 2 * fr, h - 2 * fr), { at: [0, 0, z0 + 0.002], color: '#1d2024', cast: false });
  const n = Math.max(3, Math.round((h - 2 * fr) / 0.022));
  for (let i = 0; i < n; i++) {
    const y = -h / 2 + fr + (i + 0.5) * ((h - 2 * fr) / n);
    k.add('paint', rbox(w - 2 * fr, 0.002, depth * 0.8), { at: [0, y, z0 + depth * 0.5], rot: [0.75, 0, 0], color: col, cast: false });
  }
}

// ───────────────────────────── blinds ─────────────────────────────
export function blinds(k: Kit, o: ModelOpts): void {
  const { w, h, d } = k;
  const style = o.v % 3;
  const slotS = style === 1 ? 'wood' : 'paint';
  const col: string | V3 = style === 1 ? C.oak : style === 2 ? C.alu : (o.color ?? C.white);
  const railH = 0.05;
  const depth = Math.min(d, 0.07);
  const z = -d / 2 + depth / 2;
  k.add('paint', rbox(w, railH, depth, 0.008), { at: [0, h / 2 - railH / 2, z], color: style === 1 ? C.white : col });
  const slatD = Math.min(depth * 0.85, style === 1 ? 0.05 : 0.025);
  const pitch = slatD * 0.88;
  const bottomRail = 0.03;
  const span = h - railH - bottomRail - 0.01;
  const n = Math.max(2, Math.floor(span / pitch));
  // The slats are ONE band textured with the 'louver' slat profile (one slat per v unit): real 2 mm
  // slat geometry 2–4 cm apart shimmers into moiré a few metres away (sub-pixel stripes), the
  // mipmapped texture resolves to a calm tone instead.
  const bw = w - 0.016;
  const band = plane(bw, span);
  const buv = band.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < buv.count; i++) buv.setXY(i, buv.getX(i) * bw, buv.getY(i) * n);
  // (C.oak is "world wood as-is"; the untextured louver band needs the wood's own honey tone)
  const bandCol: string | V3 = style === 1 ? '#c99a66' : col;
  k.add('louver', band, { at: [0, h / 2 - railH - 0.01 - span / 2, z + slatD * 0.3], uv: 'keep', color: bandCol, cast: true });
  // a closed backing band behind it (no see-through gaps at the window side)
  const back = plane(bw, span);
  back.rotateY(Math.PI);
  k.add(slotS, back, { at: [0, h / 2 - railH - 0.01 - span / 2, z - slatD * 0.3], color: shade(col, 0.8), cast: false });
  k.add(slotS, rbox(w - 0.01, bottomRail, slatD * 0.9, 0.006), { at: [0, -h / 2 + bottomRail / 2, z], color: col, grain: 'x' });
  // ladder strings
  const strings = Math.max(2, Math.round(w / 0.5));
  for (let i = 0; i < strings; i++) {
    const x = -w / 2 + 0.08 + i * ((w - 0.16) / (strings - 1));
    for (const sz of [-1, 1]) k.add('fabric', rbox(0.006, h - railH, 0.0015), { at: [x, -railH / 2, z + sz * slatD * 0.42], color: '#e8e4da', cast: false });
  }
  // tilt wand + pull cord
  k.add('clear', cyl(0.005, 0.005, Math.min(h * 0.6, 0.9), 8), { at: [w / 2 - 0.04, h / 2 - railH - Math.min(h * 0.6, 0.9) / 2, z + depth / 2], color: [0.5, 0.55, 0.6] });
  k.add('fabric', cyl(0.0015, 0.0015, h * 0.7, 4), { at: [-w / 2 + 0.04, h / 2 - railH - h * 0.35, z + depth / 2 - 0.004], color: '#e8e4da', cast: false });
  k.add('plastic', cyl(0.006, 0.01, 0.04, 8), { at: [-w / 2 + 0.04, h / 2 - railH - h * 0.7 - 0.02, z + depth / 2 - 0.004], color: C.white, cast: false });
}

export type { Rect };
