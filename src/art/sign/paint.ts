/**
 * Canvas helpers of the printed signs: paper, printing and pen. All coordinates are metres on the sheet (origin top
 * left, y down); the caller has scaled the context.
 */
import { canvas2d, prng } from '../geom';
import { bend, canStroke, strokeLine } from './strokes';

export type Ctx = CanvasRenderingContext2D;
export type Rng = () => number;

let noiseCanvas: HTMLCanvasElement | null = null;
/** 256² grey noise tile, alpha = noise. */
function noiseTile(): HTMLCanvasElement | null {
  if (noiseCanvas) return noiseCanvas;
  const c = canvas2d(256, 256);
  if (!c) return null;
  const img = c.ctx.createImageData(256, 256);
  const r = prng(4711);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r();
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v < 0.5 ? 0 : 255;
    img.data[i + 3] = Math.abs(v - 0.5) * 2 * 255;
  }
  c.ctx.putImageData(img, 0, 0);
  return (noiseCanvas = c.canvas);
}

/** Pixel size of the current transform (metres per device pixel, x axis). */
export function pixel(c: Ctx): number {
  const m = c.getTransform();
  return 1 / Math.max(1e-6, Math.hypot(m.a, m.b));
}

/** Print grain / paper tooth over a rectangle. */
export function grain(c: Ctx, x: number, y: number, w: number, h: number, alpha: number): void {
  const t = noiseTile();
  if (!t) return;
  const p = c.createPattern(t, 'repeat');
  if (!p) return;
  const px = pixel(c);
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.globalAlpha *= alpha;
  c.scale(px, px);
  c.fillStyle = p;
  c.fillRect(x / px, y / px, w / px, h / px);
  c.restore();
}

export function linear(c: Ctx, x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  for (const [t, col] of stops) g.addColorStop(t, col);
  return g;
}

export function radial(c: Ctx, x: number, y: number, r: number, stops: Array<[number, string]>): CanvasGradient {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [t, col] of stops) g.addColorStop(t, col);
  return g;
}

/**
 * Airbrushed shadow in the manner of old screen prints: a gradient dissolved into grain. Fills the current path's
 * clip region (call inside save / clip), dark at (x0, y0), nothing at (x1, y1).
 */
export function stipple(c: Ctx, box: readonly [number, number, number, number], color: string, x0: number, y0: number, x1: number, y1: number, strength = 1): void {
  const px = pixel(c) * 1.4;
  const [bx, by, bw, bh] = box;
  const W = Math.min(1100, Math.max(2, Math.ceil(bw / px))), H = Math.min(1100, Math.max(2, Math.ceil(bh / px)));
  const s = canvas2d(W, H);
  if (!s) return;
  s.ctx.fillStyle = color;
  s.ctx.fillRect(0, 0, 1, 1);
  const col = s.ctx.getImageData(0, 0, 1, 1).data;
  const img = s.ctx.createImageData(W, H);
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  let seed = 0x9e3779b9;
  for (let j = 0, o = 0; j < H; j++) {
    const Y = by + ((j + 0.5) / H) * bh - y0;
    for (let i = 0; i < W; i++, o += 4) {
      const X = bx + ((i + 0.5) / W) * bw - x0;
      const t = 1 - (X * dx + Y * dy) / l2;
      if (t <= 0) continue;
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0;
      const n = ((seed ^ (seed >>> 13)) >>> 0) / 4294967296;
      const v = Math.min(1, t) * strength;
      if (n > v * v) continue;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 235;
    }
  }
  s.ctx.putImageData(img, 0, 0);
  c.drawImage(s.canvas, bx, by, bw, bh);
}

/** A sheet of paper: tone, tooth, light and dark along folds, fingers and time at the edges. */
export function paper(c: Ctx, w: number, h: number, color: string, r: Rng, o: { folds?: number; age?: number } = {}): void {
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  c.fillStyle = linear(c, 0, 0, w * 0.4, h, [[0, 'rgba(255,255,255,0.10)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(60,40,10,0.07)']]);
  c.fillRect(0, 0, w, h);
  grain(c, 0, 0, w, h, 0.045);
  const age = o.age ?? 0.5;
  const e = Math.min(w, h) * 0.09;
  for (const [x0, y0, x1, y1] of [[0, 0, e, 0], [w, 0, w - e, 0], [0, 0, 0, e], [0, h, 0, h - e]]) {
    c.fillStyle = linear(c, x0, y0, x1, y1, [[0, `rgba(96,62,20,${0.13 * age})`], [1, 'rgba(96,62,20,0)']]);
    c.fillRect(0, 0, w, h);
  }
  const n = o.folds ?? 0;
  for (let i = 1; i <= n; i++) {
    const y = (h * i) / (n + 1) + (r() - 0.5) * h * 0.01;
    c.fillStyle = linear(c, 0, y - 0.012, 0, y + 0.012, [[0, 'rgba(255,255,255,0)'], [0.42, 'rgba(255,255,255,0.32)'], [0.5, 'rgba(50,35,10,0.26)'], [0.62, 'rgba(50,35,10,0.07)'], [1, 'rgba(50,35,10,0)']]);
    c.fillRect(0, y - 0.012, w, 0.024);
  }
}

/** Ring left by a mug. */
export function coffeeRing(c: Ctx, x: number, y: number, r: number, rnd: Rng): void {
  c.save();
  c.strokeStyle = '#6b3d16';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    c.globalAlpha = 0.05 + 0.13 * Math.max(0, Math.sin(a * 1.5 + 0.6)) + 0.05 * rnd();
    c.lineWidth = r * (0.03 + 0.05 * rnd());
    c.beginPath();
    c.arc(x, y, r * (1 + (rnd() - 0.5) * 0.02), a, a + 0.13);
    c.stroke();
  }
  c.globalAlpha = 0.04;
  c.fillStyle = '#6b3d16';
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** Rubber stamp: framed text. */
export function stamp(c: Ctx, text: string, x: number, y: number, h: number, angle: number, color: string, font: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(h / 100, h / 100);
  c.font = `900 62px ${font}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const w = c.measureText(text).width + 46;
  c.globalAlpha = 0.72;
  c.fillStyle = c.strokeStyle = color;
  c.lineWidth = 7;
  c.strokeRect(-w / 2, -50, w, 100);
  c.lineWidth = 2;
  c.strokeRect(-w / 2 + 9, -41, w - 18, 82);
  c.fillText(text, 0, 4);
  c.restore();
}

/** Width of text written by pen, in cap heights. */
export function penWidth(text: string): number {
  return strokeLine(text, 0.2).width;
}
export const canPen = canStroke;

/**
 * Text written by hand: baseline start (x, y), cap height `cap`. Letters wobble a little; `weight` = stroke width
 * in cap heights.
 */
export function pen(c: Ctx, text: string, x: number, y: number, cap: number, o: { color: string; weight?: number; slant?: number; wobble?: number; rnd: Rng }): void {
  const { strokes } = strokeLine(text, 0.2);
  const hangul = /[\uac00-\ud7a3]/.test(text);
  const weight = (o.weight ?? 0.125) * (hangul ? 0.78 : 1);
  const slant = o.slant ?? 0.06;
  const wob = (o.wobble ?? 1) * 0.022;
  const { rnd } = o;
  c.save();
  c.strokeStyle = o.color;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const drift = rnd() * 6;
  for (const s0 of strokes) {
    const ox = (rnd() - 0.5) * wob, oy = (rnd() - 0.5) * wob;
    const s = bend(s0, 0.09);
    c.lineWidth = cap * weight * (0.92 + rnd() * 0.16);
    c.beginPath();
    s.forEach(([px, py], i) => {
      const base = Math.sin(px * 0.35 + drift) * wob * 1.2;
      const X = x + (px + ox + py * slant) * cap, Y = y - (py + oy + base) * cap;
      if (i) c.lineTo(X, Y);
      else c.moveTo(X, Y);
    });
    c.stroke();
  }
  c.restore();
}

/** A quick line drawn by hand from a to b (underlines, arrows, boxes). */
export function scribble(c: Ctx, pts: Array<[number, number]>, width: number, color: string, r: Rng, wobble = 0.004): void {
  c.save();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
    if (i === 0) c.moveTo(a[0], a[1]);
    for (let j = 1; j <= n; j++) c.lineTo(a[0] + ((b[0] - a[0]) * j) / n + (r() - 0.5) * wobble, a[1] + ((b[1] - a[1]) * j) / n + (r() - 0.5) * wobble);
  }
  c.stroke();
  c.restore();
}

/** The mark: a square seen in perspective. (x, y) = centre, s = height of the near side. */
export function brandMark(c: Ctx, x: number, y: number, s: number, color: string): void {
  c.save();
  c.strokeStyle = color;
  c.lineWidth = s * 0.17;
  c.lineJoin = 'miter';
  c.beginPath();
  c.moveTo(x - s * 0.46, y - s * 0.42);
  c.lineTo(x + s * 0.42, y - s * 0.24);
  c.lineTo(x + s * 0.42, y + s * 0.24);
  c.lineTo(x - s * 0.46, y + s * 0.42);
  c.closePath();
  c.stroke();
  c.restore();
}

export function barcode(c: Ctx, x: number, y: number, w: number, h: number, r: Rng, color = '#20242a'): void {
  c.fillStyle = color;
  let t = 0;
  while (t < 1) {
    const b = 0.008 + r() * 0.022;
    c.fillRect(x + t * w, y, Math.min(b, 1 - t) * w, h);
    t += b + 0.008 + r() * 0.018;
  }
}

/** Punched or torn holes show what is behind: painted as dark dots with a lit lower rim. */
export function hole(c: Ctx, x: number, y: number, r: number): void {
  c.fillStyle = 'rgba(38,30,20,0.78)';
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.5)';
  c.lineWidth = r * 0.16;
  c.beginPath();
  c.arc(x, y, r, 0.2, Math.PI - 0.2);
  c.stroke();
}
