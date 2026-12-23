/**
 * Runtime print for the hero props: labels, pictograms and forms painted as spot-colour separations.
 *
 * Each colour channel of the canvas is the coverage of one ink (R = first, G = second, B = third ink of
 * the `Print`); src/art/heroProps.ts turns the coverage back into crisp edges in the shader. Channels are
 * drawn with additive blending, so inks can overlap; later inks print over earlier ones.
 */
import * as THREE from 'three';
import { getLang, tx } from '../i18n';
import type { PropKind } from '../types';
import { canvas2d, type Canvas2DSafe, prng, shared } from './geom';
import type { HeroAsset, InkDef, InkRegion, Print } from './heroProps';
import { drawLines, fitText, FONT_MONO, FONT_SANS, hashString, setLetterSpacing } from './util';

const TAU = Math.PI * 2;
const CH = ['#ff0000', '#00ff00', '#0000ff'] as const;
/** Multiply with these to clear one channel only. */
const CLEAR = ['#00ffff', '#ff00ff', '#ffff00'] as const;
const FONT_STENCIL = "'Stardos Stencil','Black Ops One','Impact','Haettenschweiler','Arial Black'," + FONT_SANS;
const isLatin = (s: string): boolean => /^[\x20-\x7e\u2013\u2014\u2019]*$/.test(s);
const caps = (s: string): string => (isLatin(s) ? s.toUpperCase() : s);

/** Hand-drawn capitals: strokes in a 1-high box (x right, y down), `w` = advance. */
const HAND: Record<string, { w: number; s: Array<Array<[number, number]>> }> = {
  T: { w: 0.66, s: [[[0, 0.06], [0.3, 0.02], [0.68, 0.0]], [[0.35, 0.03], [0.31, 0.5], [0.33, 1.02]]] },
  B: { w: 0.58, s: [[[0.06, 0.02], [0.03, 0.5], [0.05, 1.0]], [[0.04, 0.05], [0.5, -0.04], [0.52, 0.42], [0.1, 0.48]], [[0.1, 0.48], [0.62, 0.46], [0.62, 1.0], [0.04, 0.99]]] },
  D: { w: 0.62, s: [[[0.07, 0.03], [0.03, 0.55], [0.06, 1.0]], [[0.0, 0.05], [0.62, 0.0], [0.72, 0.85], [0.03, 1.0]]] },
  '?': { w: 0.46, s: [[[0.0, 0.2], [0.06, -0.06], [0.52, -0.02], [0.44, 0.4], [0.2, 0.5], [0.22, 0.72]], [[0.21, 0.96], [0.23, 0.98]]] },
  '!': { w: 0.2, s: [[[0.14, -0.04], [0.09, 0.4], [0.08, 0.7]], [[0.06, 0.97], [0.08, 0.99]]] },
};

/** One printed area with metric coordinates: x right, y DOWN, origin top-left, metres. */
class Plate {
  readonly ctx: CanvasRenderingContext2D;
  readonly k: number; // px per metre
  private i = 0;
  constructor(c: Canvas2DSafe, r: InkRegion, readonly w: number, readonly h: number) {
    this.ctx = c.ctx;
    const x = r[0] * c.w, y = r[1] * c.h, pw = r[2] * c.w, ph = r[3] * c.h;
    this.k = pw / w;
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, pw - 2, ph - 2);
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(this.k, ph / h);
    ctx.globalCompositeOperation = 'lighter';
    this.ink(0);
  }
  end(): void {
    this.ctx.restore();
  }
  ink(i: 0 | 1 | 2): this {
    this.i = i;
    this.ctx.globalCompositeOperation = 'lighter';
    this.ctx.fillStyle = this.ctx.strokeStyle = CH[i];
    return this;
  }
  /** Following shapes remove ink `i` instead of adding it. */
  knock(i: number = this.i): this {
    this.ctx.globalCompositeOperation = 'multiply';
    this.ctx.fillStyle = this.ctx.strokeStyle = CLEAR[i];
    return this;
  }
  /** Draw text in px space for proper glyph hinting: sizes and boxes in metres. */
  private px(fn: (ctx: CanvasRenderingContext2D, k: number) => void): void {
    const { ctx, k } = this;
    ctx.save();
    ctx.scale(1 / k, 1 / k);
    fn(ctx, k);
    setLetterSpacing(ctx, 0);
    ctx.restore();
  }
  text(s: string, x: number, y: number, size: number, o: { weight?: number; font?: string; align?: CanvasTextAlign; track?: number; maxW?: number } = {}): void {
    this.px((ctx, k) => {
      const f = fitText(ctx, s, (o.maxW ?? 10) * k, size * 1.3 * k, (px) => `${o.weight ?? 700} ${px}px ${o.font ?? FONT_SANS}`, {
        maxPx: size * k, lineHeight: 1, maxLines: 1, tracking: o.track ?? 0,
      });
      drawLines(ctx, f, x * k, y * k, o.align ?? 'left');
    });
  }
  block(s: string, cx: number, cy: number, w: number, h: number, o: { weight?: number; font?: string; maxSize?: number; lines?: number; lh?: number; track?: number } = {}): void {
    this.px((ctx, k) => {
      const f = fitText(ctx, s, w * k, h * k, (px) => `${o.weight ?? 900} ${px}px ${o.font ?? FONT_SANS}`, {
        maxPx: (o.maxSize ?? h) * k, lineHeight: o.lh ?? 1.05, maxLines: o.lines ?? 2, tracking: o.track,
      });
      drawLines(ctx, f, cx * k, cy * k, 'center');
    });
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.ctx.fillRect(x, y, w, h);
  }
  frame(x: number, y: number, w: number, h: number, t: number, r = 0): void {
    const { ctx } = this;
    ctx.lineWidth = t;
    ctx.beginPath();
    this.rr(x + t / 2, y + t / 2, w - t, h - t, Math.max(0, r - t / 2));
    ctx.stroke();
  }
  rr(x: number, y: number, w: number, h: number, r: number): void {
    const { ctx } = this;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  poly(pts: Array<[number, number]>, stroke = 0): void {
    const { ctx } = this;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (stroke) {
      ctx.lineWidth = stroke;
      ctx.stroke();
    } else {
      ctx.closePath();
      ctx.fill();
    }
  }
  /** Felt-tip line: smooth curve through the points, round ends. */
  stroke(pts: Array<[number, number]>, t: number): void {
    const { ctx } = this;
    ctx.lineWidth = t;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    }
    const l = pts[pts.length - 1];
    ctx.lineTo(l[0], l[1]);
    ctx.stroke();
  }
  /** Marker handwriting from a tiny stroke font (no system font needed): `size` = letter height. */
  marker(s: string, x: number, cy: number, size: number, t: number): void {
    let cx = x;
    for (const c of s) {
      const g = HAND[c];
      if (!g) {
        cx += size * 0.4;
        continue;
      }
      for (const line of g.s) this.stroke(line.map(([a, b]) => [cx + a * size, cy + (b - 0.5) * size]), t);
      cx += (g.w + 0.16) * size;
    }
  }
  circle(x: number, y: number, r: number, stroke = 0): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (stroke) {
      ctx.lineWidth = stroke;
      ctx.stroke();
    } else ctx.fill();
  }
  /** Text around a circle (centre angle in radians, 0 = top, clockwise). */
  arc(s: string, x: number, y: number, r: number, size: number, from: number, inside = false, weight = 700): void {
    this.px((ctx, k) => {
      ctx.font = `${weight} ${size * k}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = Array.from(s).map((c) => ctx.measureText(c).width + size * k * 0.08);
      const total = w.reduce((a, b) => a + b, 0) / (r * k);
      const dir = inside ? -1 : 1;
      let a = from - (dir * total) / 2;
      Array.from(s).forEach((c, i) => {
        const half = (dir * w[i]) / (2 * r * k);
        a += half;
        ctx.save();
        ctx.translate(x * k + Math.sin(a) * r * k, y * k - Math.cos(a) * r * k);
        ctx.rotate(a + (inside ? Math.PI : 0));
        ctx.fillText(c, 0, 0);
        ctx.restore();
        a += half;
      });
    });
  }
}

// ───────────────────────────── pictograms (ISO 780 style, drawn from scratch) ─────────────────────────────
function iconUp(p: Plate, cx: number, cy: number, s: number): void {
  for (const dx of [-0.24, 0.24]) {
    const x = cx + dx * s;
    p.poly([[x, cy - 0.46 * s], [x + 0.17 * s, cy - 0.18 * s], [x + 0.06 * s, cy - 0.18 * s], [x + 0.06 * s, cy + 0.3 * s], [x - 0.06 * s, cy + 0.3 * s], [x - 0.06 * s, cy - 0.18 * s], [x - 0.17 * s, cy - 0.18 * s]]);
  }
  p.rect(cx - 0.44 * s, cy + 0.38 * s, 0.88 * s, 0.075 * s);
}
function iconGlass(p: Plate, cx: number, cy: number, s: number): void {
  const { ctx } = p;
  ctx.beginPath();
  ctx.moveTo(cx - 0.25 * s, cy - 0.47 * s);
  ctx.lineTo(cx - 0.02 * s, cy - 0.47 * s);
  ctx.lineTo(cx - 0.1 * s, cy - 0.33 * s);
  ctx.lineTo(cx + 0.02 * s, cy - 0.25 * s);
  ctx.lineTo(cx - 0.04 * s, cy - 0.1 * s);
  ctx.lineTo(cx + 0.09 * s, cy - 0.27 * s);
  ctx.lineTo(cx - 0.02 * s, cy - 0.35 * s);
  ctx.lineTo(cx + 0.05 * s, cy - 0.47 * s);
  ctx.lineTo(cx + 0.25 * s, cy - 0.47 * s);
  ctx.quadraticCurveTo(cx + 0.27 * s, cy - 0.02 * s, cx + 0.035 * s, cy + 0.03 * s);
  ctx.lineTo(cx + 0.035 * s, cy + 0.36 * s);
  ctx.lineTo(cx + 0.2 * s, cy + 0.4 * s);
  ctx.lineTo(cx + 0.2 * s, cy + 0.455 * s);
  ctx.lineTo(cx - 0.2 * s, cy + 0.455 * s);
  ctx.lineTo(cx - 0.2 * s, cy + 0.4 * s);
  ctx.lineTo(cx - 0.035 * s, cy + 0.36 * s);
  ctx.lineTo(cx - 0.035 * s, cy + 0.03 * s);
  ctx.quadraticCurveTo(cx - 0.27 * s, cy - 0.02 * s, cx - 0.25 * s, cy - 0.47 * s);
  ctx.fill();
}
function iconUmbrella(p: Plate, cx: number, cy: number, s: number): void {
  const { ctx } = p;
  ctx.beginPath();
  ctx.moveTo(cx - 0.42 * s, cy - 0.02 * s);
  ctx.arc(cx, cy - 0.02 * s, 0.42 * s, Math.PI, 0);
  for (let i = 0; i < 3; i++) {
    const x1 = cx + (0.42 - 0.28 * i) * s;
    ctx.quadraticCurveTo(x1 - 0.14 * s, cy - 0.13 * s, x1 - 0.28 * s, cy - 0.02 * s);
  }
  ctx.fill();
  ctx.lineWidth = 0.05 * s;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 0.02 * s);
  ctx.lineTo(cx, cy + 0.36 * s);
  ctx.arc(cx + 0.08 * s, cy + 0.36 * s, 0.08 * s, Math.PI, 0.1, true);
  ctx.stroke();
  for (const [dx, dy] of [[-0.34, 0.14], [-0.22, 0.28], [0.24, 0.16], [0.36, 0.26]] as const) p.rect(cx + dx * s, cy + dy * s, 0.03 * s, 0.1 * s);
}
function iconStack(p: Plate, cx: number, cy: number, s: number, n: string): void {
  p.frame(cx - 0.22 * s, cy + 0.12 * s, 0.44 * s, 0.32 * s, 0.045 * s);
  p.rect(cx - 0.36 * s, cy - 0.32 * s, 0.72 * s, 0.05 * s);
  p.poly([[cx, cy + 0.08 * s], [cx - 0.09 * s, cy - 0.06 * s], [cx - 0.025 * s, cy - 0.06 * s], [cx - 0.025 * s, cy - 0.24 * s], [cx + 0.025 * s, cy - 0.24 * s], [cx + 0.025 * s, cy - 0.06 * s], [cx + 0.09 * s, cy - 0.06 * s]]);
  p.text(n, cx, cy - 0.42 * s, 0.17 * s, { align: 'center', weight: 800 });
}
function iconRecycle(p: Plate, cx: number, cy: number, s: number): void {
  const { ctx } = p;
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(cx, cy + 0.05 * s);
    ctx.rotate((i * TAU) / 3);
    p.poly([[-0.17 * s, -0.42 * s], [0.13 * s, -0.42 * s], [0.25 * s, -0.22 * s], [0.33 * s, -0.27 * s], [0.25 * s, 0.03 * s], [-0.03 * s, -0.05 * s], [0.06 * s, -0.11 * s], [-0.03 * s, -0.27 * s], [-0.09 * s, -0.27 * s], [-0.13 * s, -0.2 * s], [-0.26 * s, -0.27 * s]]);
    ctx.restore();
  }
}
/** Round box-maker's certificate. */
function makerSeal(p: Plate, cx: number, cy: number, r: number): void {
  p.circle(cx, cy, r, r * 0.05);
  p.circle(cx, cy, r * 0.62, r * 0.03);
  p.arc('CORRUGATED · SINGLE WALL', cx, cy, r * 0.8, r * 0.17, 0);
  p.arc('EDGE CRUSH 5.6 kN/m', cx, cy, r * 0.8, r * 0.17, Math.PI, true);
  p.text('32', cx, cy - r * 0.16, r * 0.5, { align: 'center', weight: 900 });
  p.text('ECT', cx, cy + r * 0.24, r * 0.24, { align: 'center', weight: 800, track: 0.1 });
}
function barcode(p: Plate, x: number, y: number, w: number, h: number, seed: number): void {
  const r = prng(seed);
  const n = 95;
  const u = w / n;
  let i = 0;
  while (i < n) {
    const bw = 1 + Math.floor(r() * 3);
    if (i + bw > n) break;
    p.rect(x + i * u, y, bw * u, h);
    i += bw + 1 + Math.floor(r() * 2.4);
  }
}
/** Dense 2D code (decorative, not decodable). */
function matrix(p: Plate, x: number, y: number, s: number, seed: number, n = 21): void {
  const r = prng(seed);
  const u = s / n;
  const finder = (a: number, b: number): boolean => (a < 8 && b < 8) || (a >= n - 8 && b < 8) || (a < 8 && b >= n - 8);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (!finder(a, b) && r() < 0.48) p.rect(x + a * u, y + b * u, u * 1.04, u * 1.04);
  for (const [a, b] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    p.frame(x + a * u, y + b * u, 7 * u, 7 * u, u);
    p.rect(x + (a + 2) * u, y + (b + 2) * u, 3 * u, 3 * u);
  }
}

// ───────────────────────────── artwork per prop ─────────────────────────────
interface Art {
  inks: [InkDef, InkDef?, InkDef?];
  localised?: boolean;
  /** Colour of the tinted slots. */
  tint?(label: string | undefined): string;
  draw(plate: (name: string, w: number, h: number) => Plate, label: string | undefined): void;
}

const crateArt: Art = {
  inks: [
    { color: '#33200f', rough: 0.72, opacity: 0.88 },
    { color: '#b3261c', rough: 0.55, opacity: 0.92 },
    { color: '#15120f', rough: 0.5, opacity: 0.95 },
  ],
  draw(plate, label = 'SCOPE') {
    const seed = hashString(label);
    const nr = String((seed % 900) + 100);
    // ── long side
    let p = plate('faceZ', 0.5, 0.5);
    p.text('PARALLAX & PARTNERS', 0.045, 0.052, 0.0205, { weight: 800, track: 0.2, maxW: 0.33 });
    p.text('OFFICE RELOCATION KIT  ·  CARTON TYPE C', 0.0455, 0.077, 0.0102, { weight: 600, track: 0.08, maxW: 0.33 });
    iconUp(p, 0.418, 0.066, 0.062);
    p.frame(0.042, 0.128, 0.416, 0.198, 0.0072, 0.011);
    p.frame(0.0525, 0.1385, 0.395, 0.177, 0.0018, 0.006);
    p.block(caps(label), 0.25, 0.228, 0.365, 0.15, { font: FONT_STENCIL, maxSize: 0.108, lines: 2 });
    p.text(`Nº ${nr}`, 0.045, 0.367, 0.029, { weight: 900 });
    p.text('CONTENTS MAY EXPAND IN PROGRESS', 0.045, 0.3945, 0.0104, { weight: 700, track: 0.05, maxW: 0.24 });
    p.text('0.125 m³   ·   MAX 25 kg   ·   DOUBLE-CHECK SCOPE BEFORE LIFTING', 0.045, 0.411, 0.0074, { weight: 600, track: 0.04, maxW: 0.26 });
    const y = 0.448;
    iconGlass(p, 0.064, y, 0.042);
    iconUmbrella(p, 0.118, y, 0.042);
    iconStack(p, 0.172, y + 0.003, 0.042, '3');
    iconRecycle(p, 0.226, y, 0.042);
    makerSeal(p, 0.403, 0.41, 0.049);
    p.end();
    // ── hand-hole side
    p = plate('faceX', 0.5, 0.5);
    iconUp(p, 0.416, 0.312, 0.07);
    iconGlass(p, 0.416, 0.405, 0.062);
    p.text(`Nº ${nr}`, 0.045, 0.062, 0.026, { weight: 900 });
    p.text('P&P', 0.42, 0.064, 0.036, { weight: 900, align: 'center' });
    p.end();
    // ── shipping label
    p = plate('label', 0.19, 0.125);
    p.ink(1);
    p.rect(0.004, 0.004, 0.182, 0.0205);
    p.knock(1);
    p.text('PRIORITY', 0.0085, 0.0146, 0.0135, { weight: 900, track: 0.04 });
    p.text('HANDLE WITH CARE', 0.1815, 0.0146, 0.0072, { weight: 700, track: 0.06, align: 'right' });
    p.ink(2);
    p.frame(0.004, 0.004, 0.182, 0.117, 0.0007);
    p.rect(0.004, 0.0535, 0.182, 0.0006);
    p.rect(0.112, 0.0245, 0.0006, 0.0296);
    p.text('FROM', 0.0075, 0.0292, 0.0036, { weight: 600 });
    p.text('Product Dept., Desk 7', 0.0075, 0.0344, 0.0058, { weight: 700 });
    p.text('TO', 0.0075, 0.0412, 0.0036, { weight: 600 });
    p.text('BACKLOG, FLOOR 4', 0.0075, 0.0474, 0.0074, { weight: 800 });
    p.text('ROUTE', 0.1155, 0.0292, 0.0036, { weight: 600 });
    p.text(`${(seed % 7) + 1}F–${String.fromCharCode(65 + (seed % 19))}${(seed >> 5) % 10}`, 0.149, 0.0418, 0.0195, { weight: 900, align: 'center', maxW: 0.066 });
    barcode(p, 0.012, 0.059, 0.112, 0.036, seed);
    p.text(`PP  ${nr}  ${String(seed % 9000 + 1000)}  ${String((seed >> 7) % 9000 + 1000)}`, 0.068, 0.0995, 0.0056, { weight: 600, align: 'center', font: FONT_MONO });
    matrix(p, 0.137, 0.0595, 0.04, seed);
    p.rect(0.004, 0.1055, 0.182, 0.0005);
    p.text(`REF  ${caps(label).slice(0, 26)}`, 0.0075, 0.1115, 0.0058, { weight: 700, maxW: 0.11 });
    p.text('1/1   24.9 kg', 0.1825, 0.1115, 0.0066, { weight: 800, align: 'right' });
    p.end();
    // ── top: stamp and marker
    p = plate('top', 0.5, 0.5);
    p.ink(1);
    p.ctx.save();
    p.ctx.translate(0.118, 0.118);
    p.ctx.rotate(-0.3);
    p.circle(0, 0, 0.055, 0.0042);
    p.circle(0, 0, 0.0395, 0.002);
    p.arc('INSPECTED · TWICE', 0, 0, 0.0468, 0.0085, 0);
    p.arc('PROBABLY FINE', 0, 0, 0.0468, 0.0085, Math.PI, true);
    p.text('IN SCOPE', 0, -0.005, 0.0148, { weight: 900, align: 'center' });
    p.text('Q.A.', 0, 0.0125, 0.0105, { weight: 700, align: 'center', track: 0.1 });
    p.ctx.restore();
    p.ink(2);
    p.ctx.save();
    p.ctx.translate(0.31, 0.155);
    p.ctx.rotate(-0.09);
    p.marker('TBD?!', 0, 0, 0.056, 0.0042);
    p.stroke([[0.0, 0.041], [0.05, 0.0365], [0.1, 0.0385], [0.156, 0.033]], 0.0042);
    p.ctx.restore();
    p.end();
  },
};

/** Five-pointed star. */
function star(p: Plate, cx: number, cy: number, r: number): void {
  p.poly(Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const q = i % 2 ? r * 0.46 : r;
    return [cx + Math.cos(a) * q, cy + Math.sin(a) * q] as [number, number];
  }));
}

const mvpArt: Art = {
  inks: [
    { color: '#fff7ef', rough: 0.5, opacity: 0.96 },
    { color: '#ffd07a', rough: 0.34, metal: 0.42 },
  ],
  localised: true,
  draw(plate, label) {
    // side field: lid on the upper 78 mm, base below
    let p = plate('side', 0.2, 0.3);
    p.ink(1);
    star(p, 0.026, 0.0385, 0.0135);
    p.rect(0.014, 0.2015, 0.172, 0.0016);
    p.ink(0);
    p.text('PARALLAX & PARTNERS', 0.046, 0.0345, 0.0092, { weight: 800, track: 0.14, maxW: 0.14 });
    p.text('PRODUCT DEPT. · FLOOR 4', 0.046, 0.0455, 0.0062, { weight: 600, track: 0.1, maxW: 0.14 });
    p.block(caps(label ?? 'MVP'), 0.1, 0.1445, 0.176, 0.094, { weight: 900, maxSize: 0.096, lines: 2, lh: 0.98 });
    p.text(tx({ en: 'MINIMUM VIABLE PRODUCT', ko: '최소 기능 제품' }), 0.014, 0.2165, 0.0112, { weight: 800, track: 0.08, maxW: 0.172 });
    p.text('RELEASE 0.1  ·  BATCH 001  ·  SHIP IT', 0.014, 0.232, 0.0062, { weight: 600, track: 0.1, maxW: 0.172 });
    p.text('Some features sold separately. Contents may differ from the roadmap.', 0.014, 0.284, 0.0045, { weight: 500, maxW: 0.17 });
    p.end();
    // lid seal
    p = plate('top', 0.1, 0.1);
    p.ink(1);
    p.circle(0.05, 0.05, 0.036, 0.0016);
    p.circle(0.05, 0.05, 0.0255, 0.0007);
    p.arc('MINIMUM VIABLE PRODUCT', 0.05, 0.05, 0.0308, 0.0062, 0);
    p.arc('SHIP IT', 0.05, 0.05, 0.0308, 0.0062, Math.PI, true);
    star(p, 0.05, 0.0365, 0.0052);
    p.text('v0.1', 0.05, 0.0525, 0.0158, { weight: 900, align: 'center' });
    p.end();
  },
};

/** Scale of the wooden ruler (tools/blender/props/plank.py engraves the same ticks). */
const rulerArt: Art = {
  inks: [
    { color: '#241811', rough: 0.55, opacity: 0.93 },
    { color: '#d8512f', rough: 0.5, opacity: 0.9 },
  ],
  draw(plate) {
    for (const side of ['left', 'right'] as const) {
      const p = plate(side, 0.6, 0.2);
      const { ctx } = p;
      if (side === 'right') ctx.translate(-0.6, 0);
      const e = 0.2 - 0.0092 - 0.0012;
      for (let c = 1; c < 120; c++) {
        const [l, w] = c % 10 === 0 ? [0.026, 0.0016] : c % 5 === 0 ? [0.0185, 0.0012] : [0.0115, 0.0009];
        p.rect(c * 0.01 - w / 2, e - l, w, l);
        if (c % 10 === 0) p.text(String(c), c * 0.01, e - l - 0.0135, 0.0205, { weight: 800, align: 'center' });
        else if (c % 5 === 0) p.text(String(c), c * 0.01, e - l - 0.0062, 0.0088, { weight: 700, align: 'center' });
      }
      p.text('cm', 0.0235, e - 0.0395, 0.0125, { weight: 700, align: 'center' });
      for (let k = 1; k < 95; k++) {
        const [l, w] = k % 2 === 0 ? [0.0125, 0.0011] : [0.0075, 0.0009];
        p.rect(k * 0.0127 - w / 2, 0.0045, w, l);
        if (k % 2 === 0) p.text(String(k / 2), k * 0.0127, 0.0232, k % 24 === 0 ? 0.0135 : 0.0082, { weight: k % 24 === 0 ? 800 : 600, align: 'center' });
      }
      p.text('in', 0.0125, 0.0232, 0.0082, { weight: 700, align: 'center' });
      p.text('PARALLAX & PARTNERS', 0.6, 0.0885, 0.0225, { weight: 900, align: 'center', track: 0.3, maxW: 0.52 });
      p.text('1200 mm   ·   20 °C   ·   CLASS II   ·   MEASURE TWICE, SHIP ONCE', 0.6, 0.1105, 0.0092, { weight: 700, align: 'center', track: 0.18, maxW: 0.52 });
      p.ink(1);
      p.rect(0.262, 0.0795, 0.034, 0.0345);
      p.knock(1);
      p.text('P&P', 0.279, 0.097, 0.0125, { weight: 900, align: 'center' });
      p.ink(1);
      p.rect(0.904, 0.0795, 0.034, 0.0045);
      p.rect(0.904, 0.0945, 0.034, 0.0045);
      p.rect(0.904, 0.1095, 0.034, 0.0045);
      p.end();
    }
  },
};

const cabinetArt: Art = {
  inks: [
    { color: '#1d2733', rough: 0.6, opacity: 0.95 },
    { color: '#c8432f', rough: 0.6, opacity: 0.85 },
  ],
  localised: true,
  draw(plate) {
    const names = [tx({ en: 'BACKLOG', ko: '백로그' }), tx({ en: 'ICEBOX', ko: '보류함' }), tx({ en: "WON'T FIX", ko: '수정 안 함' })];
    const range = ['A – F', 'G – M', 'N – Z'];
    names.forEach((n, i) => {
      const p = plate(`card${i}`, 0.08, 0.036);
      p.ink(1);
      p.rect(0.004, 0.0042, 0.072, 0.0011);
      p.ink(0);
      p.block(n, 0.04, 0.0172, 0.068, 0.019, { weight: 900, maxSize: 0.0152, lines: 1 });
      p.rect(0.004, 0.0268, 0.072, 0.0004);
      p.text('PARALLAX & PARTNERS', 0.0045, 0.0302, 0.0031, { weight: 700, track: 0.06 });
      p.text(range[i], 0.0755, 0.0302, 0.0042, { weight: 800, align: 'right' });
      p.end();
    });
  },
};

/** Mug wrap: the canvas covers the circumference (0.314 m) × half of it, seam at the back (−Z), handle at +X. */
const mugArt: Art = {
  inks: [
    { color: '#1c2a33', rough: 0.2, opacity: 0.96 },
    { color: '#e4613f', rough: 0.2, opacity: 0.96 },
    { color: '#1f857b', rough: 0.2, opacity: 0.96 },
  ],
  draw(plate, label) {
    const C = 0.1 * Math.PI;
    const p = plate('wrap', C, C / 2);
    const mid = C / 4 - 0.0135; // print centre: 13.5 mm above the middle of the mug
    // two prints, left and right of the handle
    for (const cx of [C * 0.5, C * 0.02, C * 1.02]) {
      if (label) {
        p.ink(0);
        p.block(caps(label), cx, mid, 0.066, 0.05, { weight: 900, maxSize: 0.024, lines: 3, lh: 1.0 });
      } else {
        p.ink(1);
        p.rect(cx - 0.0125, mid - 0.0235, 0.0165, 0.0165);
        p.ink(2);
        p.rect(cx - 0.004, mid - 0.0165, 0.0165, 0.0165);
        p.ink(0);
        p.text('P&P', cx, mid + 0.0115, 0.0175, { weight: 900, align: 'center' });
        p.text('PARALLAX & PARTNERS', cx, mid + 0.0235, 0.0038, { weight: 700, align: 'center', track: 0.16 });
      }
    }
    p.end();
  },
};

const ballArt: Art = {
  inks: [
    { color: '#2a1c10', rough: 0.45, opacity: 0.95 },
    { color: '#ff6f45', rough: 0.55, opacity: 0.5 },
    { color: '#1f7f77', rough: 0.45, opacity: 0.95 },
  ],
  draw(plate) {
    let p = plate('face', 0.19, 0.19);
    const c = 0.095;
    const { ctx } = p;
    for (const s of [-1, 1]) {
      p.ink(0);
      ctx.beginPath();
      ctx.ellipse(c + s * 0.0262, c - 0.0215, 0.0078, 0.0148, 0, 0, TAU);
      ctx.fill();
      p.knock(0);
      p.circle(c + s * 0.0262 + 0.0022, c - 0.0275, 0.0028);
      p.ink(1);
      ctx.beginPath();
      ctx.ellipse(c + s * 0.0505, c + 0.0085, 0.0115, 0.0072, 0, 0, TAU);
      ctx.fill();
    }
    p.ink(0);
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.0068;
    ctx.beginPath();
    ctx.arc(c, c - 0.006, 0.0445, Math.PI * 0.17, Math.PI * 0.83);
    ctx.stroke();
    p.end();
    p = plate('back', 0.19, 0.19);
    p.ink(2);
    p.text('P&P', c, c - 0.006, 0.043, { weight: 900, align: 'center' });
    p.text('SQUEEZE BEFORE DEADLINE', c, c + 0.0235, 0.0076, { weight: 800, align: 'center', track: 0.08 });
    p.circle(c, c, 0.066, 0.0018);
    p.end();
  },
};

const BINDER_TINTS = ['#2f74a8', '#e05c4c', '#2fa294', '#e8ab30', '#6f5ea6', '#40536a'];
const binderArt: Art = {
  inks: [
    { color: '#1c2631', rough: 0.55, opacity: 0.95 },
    { color: '#f6f2e8', rough: 0.45, opacity: 0.9 },
    { color: '#d9553c', rough: 0.55, opacity: 0.92 },
  ],
  tint: (label) => BINDER_TINTS[hashString(label ?? 'SPECS') % BINDER_TINTS.length],
  draw(plate, label = 'SPECS') {
    let p = plate('card', 0.05, 0.186);
    p.ink(2);
    p.rect(0.004, 0.0045, 0.042, 0.0105);
    p.knock(2);
    p.text('P&P', 0.025, 0.0099, 0.0075, { weight: 900, align: 'center', track: 0.08 });
    p.ink(0);
    p.ctx.save();
    p.ctx.translate(0.025, 0.09);
    p.ctx.rotate(-Math.PI / 2);
    p.block(caps(label), 0, 0, 0.134, 0.034, { weight: 900, maxSize: 0.026, lines: 2, lh: 1.0 });
    p.ctx.restore();
    p.rect(0.004, 0.1625, 0.042, 0.0005);
    p.text('v2.3 FINAL', 0.025, 0.1682, 0.0052, { weight: 800, align: 'center' });
    p.text('(final) (2)', 0.025, 0.1752, 0.0052, { weight: 600, align: 'center' });
    p.end();
    p = plate('cover', 0.24, 0.192);
    p.ink(1);
    p.block(caps(label), 0.12, 0.045, 0.15, 0.05, { weight: 900, maxSize: 0.03, lines: 2, lh: 1.0 });
    p.rect(0.045, 0.082, 0.15, 0.0012);
    p.text('PARALLAX & PARTNERS', 0.12, 0.0945, 0.0078, { weight: 800, align: 'center', track: 0.16 });
    p.text('READ BEFORE ASKING', 0.12, 0.1085, 0.0056, { weight: 600, align: 'center', track: 0.12 });
    p.end();
  },
};

const ART: Partial<Record<PropKind, Art>> = { crate: crateArt, mvp: mvpArt, plank: rulerArt, cabinet: cabinetArt, mug: mugArt, ball: ballArt, binder: binderArt };

// ───────────────────────────── cache ─────────────────────────────
const CACHE_MAX = 14;
const cache = new Map<string, Print>();

/** Does the print of this kind change with the UI language (beyond the label itself)? */
export const printLocalised = (kind: PropKind): boolean => !!ART[kind]?.localised;

/** Print for a prop, or null when the kind has none / no 2D canvas is available. */
export function heroPrint(asset: HeroAsset, label: string | undefined, tier: number): Print | null {
  const art = ART[asset.kind];
  const def = asset.info.ink;
  if (!art || !def) return null;
  const h = [512, 768, 1024, 1024][tier] ?? 1024;
  const key = `${asset.kind}|${label ?? ''}|${art.localised ? getLang() : ''}|${h}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const w = Math.round(h * def.aspect);
  const c = canvas2d(w, h);
  if (!c) return null;
  c.ctx.fillStyle = '#000000';
  c.ctx.fillRect(0, 0, w, h);
  art.draw((name, mw, mh) => {
    const r = def.regions[name];
    if (!r) throw new Error(`hero print: no region ${name}`);
    return new Plate(c, r, mw, mh);
  }, label);
  // keep the pixels, not the canvas. They say how much of each of the three inks there is: 32 steps are plenty for the edge of a
  // letter, and half the memory (5 MB instead of 11 per printed thing; Direct3D stores it in full all the same)
  const px = c.ctx.getImageData(0, 0, w, h).data;
  const cover = new Uint16Array(w * h);
  const five = (v: number): number => Math.round((v * 31) / 255);
  for (let i = 0, o = 0; i < cover.length; i++, o += 4) cover[i] = (five(px[o]) << 11) | (five(px[o + 1]) << 6) | (five(px[o + 2]) << 1) | 1;
  const tex = new THREE.DataTexture(cover, w, h, THREE.RGBAFormat, THREE.UnsignedShort5551Type);
  tex.name = `print:${key}`;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.flipY = false;
  tex.needsUpdate = true;
  c.canvas.width = c.canvas.height = 1;
  const print: Print = { texture: shared(tex), size: [w, h], inks: art.inks, tint: art.tint?.(label) };
  cache.set(key, print);
  if (cache.size > CACHE_MAX) {
    // GPU copy only: a prop still using it simply uploads again
    const [oldKey, old] = cache.entries().next().value as [string, Print];
    cache.delete(oldKey);
    old.texture.dispose();
  }
  return print;
}

