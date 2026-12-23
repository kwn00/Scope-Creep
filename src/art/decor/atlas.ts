/**
 * Two painted atlases shared by every decor model:
 *  - PRINT (2048²): book spines, binders, paper, labels, tape, dials, art, keyboard, snacks, server
 *    fronts, whiteboard drawing, pegboard… (lit, MeshStandardMaterial map)
 *  - SCREEN (2048×1024): glowing UIs — spreadsheet, kanban, dashboards, code, video call, TV slides,
 *    exit sign, small LCDs (unlit, blooms)
 * The layout is static so UVs can be generated without a canvas (unit tests); painting happens lazily
 * in the browser the first time a material needs the texture. Custom labels get their own small
 * canvases (cached per text).
 */
import * as THREE from 'three';
import { run, type Steps } from '../../render/slices';
import { FONT_HAND, FONT_MONO, FONT_SANS, FONT_SERIF, fbm, rng } from '../util';
import type { Rect } from './kit';
import { CAN_PAINT, texFromCanvas } from './textures';

const PS = 2048; // print atlas size
const SW = 2048, SH = 1024; // screen atlas size

type PxRect = readonly [number, number, number, number];

const P: Record<string, PxRect> = {
  white: [0, 0, 128, 128],
  sticky: [128, 0, 128, 128],
  arrows: [256, 0, 128, 128],
  gauge: [384, 0, 128, 128],
  panel: [512, 0, 256, 128],
  fragile: [768, 0, 256, 128],
  logo: [1024, 0, 512, 128],
  drawerTag: [1536, 0, 128, 64],
  paperEdge: [1536, 64, 128, 64],
  lockerTags: [1664, 0, 384, 128],
  paper: [0, 128, 256, 320],
  label: [256, 128, 256, 160],
  tape: [256, 288, 256, 32],
  tape2: [256, 320, 256, 32],
  extLabel: [256, 352, 256, 96],
  keyboard: [512, 128, 512, 320],
  server1: [1408, 288, 640, 64],
  server2: [1408, 352, 640, 96],
  clock0: [1408, 448, 320, 320],
  clock1: [1728, 448, 320, 320],
  notice: [1408, 768, 160, 192],
  calendar: [1568, 768, 160, 192],
  certificate: [1728, 768, 320, 192],
  artL0: [1536, 960, 512, 256],
  artL1: [1536, 1216, 512, 256],
  whiteboard: [0, 1472, 1024, 576],
  pegboard: [1024, 1472, 768, 576],
  poster: [1792, 1472, 256, 320],
  keyrow: [1792, 1792, 256, 64],
  vent: [1792, 1856, 128, 128],
  bezel: [1920, 1856, 128, 128],
};
for (let i = 0; i < 8; i++) P[`snack${i}`] = [1024 + i * 128, 128, 128, 160];
for (let i = 0; i < 3; i++) P[`mag${i}`] = [1024 + i * 128, 288, 128, 160];
for (let i = 0; i < 16; i++) P[`book${i}`] = [i * 64, 448, 64, 512];
for (let i = 0; i < 4; i++) P[`binder${i}`] = [1024 + i * 96, 448, 96, 512];
for (let i = 0; i < 4; i++) P[`art${i}`] = [i * 384, 960, 384, 512];
for (let i = 0; i < 8; i++) P[`locker${i}`] = [1664 + (i % 4) * 96, Math.floor(i / 4) * 64, 96, 64];

const S: Record<string, PxRect> = {
  sheet: [0, 0, 512, 320],
  kanban: [512, 0, 512, 320],
  dash: [1024, 0, 512, 320],
  code: [1536, 0, 512, 320],
  call: [0, 320, 512, 320],
  wallpaper: [512, 320, 512, 320],
  burndown: [1024, 320, 512, 288],
  allhands: [1536, 320, 512, 288],
  exit0: [0, 640, 512, 192],
  exit1: [0, 832, 512, 192],
  lcd0: [512, 640, 256, 96],
  lcd1: [512, 736, 256, 96],
  fridge: [512, 832, 128, 64],
  glowWhite: [640, 832, 128, 128],
  vend: [768, 640, 256, 384],
};

export type PrintCell = string;
export type ScreenCell = keyof typeof S;

function norm(r: PxRect, W: number, H: number, inset = 0.5): Rect {
  return [(r[0] + inset) / W, (r[1] + inset) / H, (r[2] - 2 * inset) / W, (r[3] - 2 * inset) / H];
}

/** Normalised rect of a print-atlas cell. */
export function pr(name: PrintCell): Rect {
  const r = P[name] ?? P.white;
  return norm(r, PS, PS);
}

/** Print cell cropped (centred) to a target aspect ratio (width / height). */
export function prCrop(name: PrintCell, aspect: number): Rect {
  const [x, y, w, h] = P[name] ?? P.white;
  const a = w / h;
  if (!(aspect > 0) || Math.abs(aspect - a) < 1e-3) return norm([x, y, w, h], PS, PS);
  if (aspect > a) {
    const nh = w / aspect;
    return norm([x, y + (h - nh) / 2, w, nh], PS, PS);
  }
  const nw = h * aspect;
  return norm([x + (w - nw) / 2, y, nw, h], PS, PS);
}

/** Normalised rect of a screen-atlas cell. */
export function sr(name: ScreenCell): Rect {
  return norm(S[name], SW, SH);
}

/** Every named cell: atlas, normalised rect (top-left origin) and aspect. Used by the Blender decor kit (`atlas:<name>`). */
export function atlasCell(name: string): { atlas: 'print' | 'screen'; rect: Rect; aspect: number } | null {
  const p = P[name];
  if (p) return { atlas: 'print', rect: pr(name), aspect: p[2] / p[3] };
  const s = S[name];
  return s ? { atlas: 'screen', rect: sr(name), aspect: s[2] / s[3] } : null;
}

export const ATLAS_CELLS: readonly string[] = [...Object.keys(P), ...Object.keys(S)];

/** Flat white texel (UV space) in the print atlas. */
export const PRINT_WHITE: readonly [number, number] = [64 / PS, 1 - 64 / PS];
/** Flat bright texel in the screen atlas. */
export const SCREEN_WHITE: readonly [number, number] = [(640 + 64) / SW, 1 - (832 + 64) / SH];

// ───────────────────────────── drawing helpers ─────────────────────────────
type Ctx = CanvasRenderingContext2D;

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + q, y);
  c.arcTo(x + w, y, x + w, y + h, q);
  c.arcTo(x + w, y + h, x, y + h, q);
  c.arcTo(x, y + h, x, y, q);
  c.arcTo(x, y, x + w, y, q);
  c.closePath();
}

function fillRR(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  rr(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
}

function text(c: Ctx, s: string, x: number, y: number, px: number, color: string, opts: { weight?: number | string; align?: CanvasTextAlign; font?: string; maxW?: number; base?: CanvasTextBaseline } = {}): void {
  c.font = `${opts.weight ?? 600} ${px}px ${opts.font ?? FONT_SANS}`;
  c.fillStyle = color;
  c.textAlign = opts.align ?? 'left';
  c.textBaseline = opts.base ?? 'middle';
  if (opts.maxW) {
    const w = c.measureText(s).width;
    if (w > opts.maxW) {
      c.save();
      c.translate(x, y);
      c.scale(opts.maxW / w, 1);
      c.fillText(s, 0, 0);
      c.restore();
      return;
    }
  }
  c.fillText(s, x, y);
}

function clip(c: Ctx, r: PxRect, fn: (x: number, y: number, w: number, h: number) => void): void {
  c.save();
  c.beginPath();
  c.rect(r[0], r[1], r[2], r[3]);
  c.clip();
  fn(r[0], r[1], r[2], r[3]);
  c.restore();
}

function noiseOverlay(c: Ctx, r: PxRect, seed: number, amt: number): void {
  const [x0, y0, w, h] = r;
  const img = c.getImageData(x0, y0, w, h);
  const n = fbm(w, h, Math.max(1, w / 4), Math.max(1, h / 4), 2, seed, 0.5);
  for (let i = 0; i < w * h; i++) {
    const k = 1 + (n[i] - 0.5) * amt;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
  }
  c.putImageData(img, x0, y0);
}

function lines(c: Ctx, x: number, y: number, w: number, n: number, gap: number, thick: number, color: string, seed: number, minFrac = 0.45): void {
  const r = rng(seed);
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const lw = w * (i % 5 === 4 ? minFrac + r() * 0.3 : 0.75 + r() * 0.25);
    c.fillRect(x, y + i * gap, lw, thick);
  }
}

// ───────────────────────────── print atlas ─────────────────────────────
let printTex: THREE.Texture | null = null;

export function printTexture(): THREE.Texture | null {
  return printTex ?? run(printSteps());
}
/** The same in slices (boot). */
export function* printSteps(): Steps<THREE.Texture | null> {
  if (!CAN_PAINT || printTex) return printTex;
  const cv = document.createElement('canvas');
  cv.width = PS;
  cv.height = PS;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, PS, PS);
  yield* paintPrint(c);
  if (printTex) return printTex; // someone could not wait
  printTex = texFromCanvas(cv, true, null, 8);
  return printTex;
}

const SPINE_COLS = ['#2a4d6e', '#b5432f', '#e7dcc4', '#3f7f6b', '#f0b43c', '#1f2a3a', '#8b5a8c', '#d9663f', '#5e8fb0', '#a99a7c', '#2f6f74', '#c9c2b4', '#7b2c36', '#e8865e', '#4e5d6c', '#6d8b3e'];
const SPINE_TITLES = ['SCOPE', 'AGILE', 'Q3 PLAN', 'METRICS', 'ROADMAP', 'KPIs', 'SPRINT', 'BACKLOG', 'SYNERGY', 'PIVOT', 'OKRs', 'STANDUP', 'LEAN', 'RETRO', 'VISION', 'DELIVERY'];

function* paintPrint(c: Ctx): Steps {
  // sticky note (white base, tinted per note)
  yield;
  clip(c, P.sticky, (x, y, w, h) => {
    c.fillStyle = '#fffdf6';
    c.fillRect(x, y, w, h);
    const g = c.createLinearGradient(0, y + h * 0.7, 0, y + h);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(90,70,20,0.12)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.strokeStyle = 'rgba(40,40,60,0.75)';
    c.lineWidth = 2.2;
    c.lineCap = 'round';
    const r = rng(5);
    for (let i = 0; i < 4; i++) {
      const ly = y + 26 + i * 22;
      c.beginPath();
      c.moveTo(x + 14, ly);
      let px = x + 14;
      while (px < x + w - 18 - (i === 3 ? 40 : 0)) {
        px += 6 + r() * 6;
        c.lineTo(px, ly + (r() - 0.5) * 7);
      }
      c.stroke();
    }
  });

  // arrows sticker
  yield;
  clip(c, P.arrows, (x, y, w, h) => {
    c.fillStyle = '#f7f3ea';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#c6362c';
    c.lineWidth = 4;
    c.strokeRect(x + 6, y + 6, w - 12, h - 12);
    c.fillStyle = '#c6362c';
    for (const ox of [-22, 22]) {
      const cx = x + w / 2 + ox;
      c.beginPath();
      c.moveTo(cx, y + 20);
      c.lineTo(cx + 16, y + 46);
      c.lineTo(cx + 6, y + 46);
      c.lineTo(cx + 6, y + 92);
      c.lineTo(cx - 6, y + 92);
      c.lineTo(cx - 6, y + 46);
      c.lineTo(cx - 16, y + 46);
      c.closePath();
      c.fill();
    }
    c.fillRect(x + 28, y + 100, w - 56, 8);
  });

  // pressure gauge
  yield;
  clip(c, P.gauge, (x, y, w, h) => {
    const cx = x + w / 2, cy = y + h / 2, R = w / 2 - 4;
    c.fillStyle = '#d9dde2';
    c.fillRect(x, y, w, h);
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.fillStyle = '#fafafa';
    c.fill();
    c.lineWidth = 10;
    c.strokeStyle = '#d23a2f';
    c.beginPath();
    c.arc(cx, cy, R - 14, Math.PI * 0.75, Math.PI * 1.1);
    c.stroke();
    c.strokeStyle = '#2fa35b';
    c.beginPath();
    c.arc(cx, cy, R - 14, Math.PI * 1.2, Math.PI * 1.8);
    c.stroke();
    c.strokeStyle = '#d23a2f';
    c.beginPath();
    c.arc(cx, cy, R - 14, Math.PI * 1.9, Math.PI * 2.25);
    c.stroke();
    c.strokeStyle = '#222';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(Math.PI * 1.55) * (R - 10), cy + Math.sin(Math.PI * 1.55) * (R - 10));
    c.stroke();
    c.beginPath();
    c.arc(cx, cy, 6, 0, Math.PI * 2);
    c.fillStyle = '#222';
    c.fill();
  });

  // control panel (printer / coffee machine): buttons on dark plastic
  yield;
  clip(c, P.panel, (x, y, w, h) => {
    c.fillStyle = '#2b3038';
    c.fillRect(x, y, w, h);
    fillRR(c, x + 10, y + 14, 120, 60, 8, '#11161c');
    const cols = ['#5b6573', '#5b6573', '#5b6573', '#3fa7a0', '#5b6573', '#5b6573', '#e65a3f', '#5b6573', '#5b6573'];
    for (let i = 0; i < 9; i++) {
      const bx = x + 146 + (i % 3) * 34, by = y + 14 + Math.floor(i / 3) * 34;
      fillRR(c, bx, by, 26, 26, 6, cols[i]);
      c.fillStyle = 'rgba(255,255,255,0.22)';
      c.fillRect(bx + 4, by + 3, 18, 3);
    }
    c.beginPath();
    c.arc(x + 40, y + 102, 15, 0, Math.PI * 2);
    c.fillStyle = '#2fa35b';
    c.fill();
    c.beginPath();
    c.arc(x + 90, y + 102, 15, 0, Math.PI * 2);
    c.fillStyle = '#c44036';
    c.fill();
  });

  // FRAGILE label
  yield;
  clip(c, P.fragile, (x, y, w, h) => {
    c.fillStyle = '#fbf6ec';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#c7322b';
    c.lineWidth = 6;
    c.strokeRect(x + 6, y + 6, w - 12, h - 12);
    text(c, 'FRAGILE', x + 150, y + 52, 40, '#c7322b', { weight: 900, align: 'center', maxW: 180 });
    text(c, 'HANDLE WITH CARE', x + 150, y + 92, 15, '#c7322b', { weight: 700, align: 'center', maxW: 180 });
    // wine glass icon
    c.strokeStyle = '#c7322b';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x + 26, y + 26);
    c.quadraticCurveTo(x + 30, y + 70, x + 44, y + 70);
    c.quadraticCurveTo(x + 58, y + 70, x + 62, y + 26);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.moveTo(x + 44, y + 70);
    c.lineTo(x + 44, y + 100);
    c.moveTo(x + 30, y + 102);
    c.lineTo(x + 58, y + 102);
    c.stroke();
  });

  // company logo plate (white on navy)
  yield;
  clip(c, P.logo, (x, y, w, h) => {
    c.fillStyle = '#1f2a3a';
    c.fillRect(x, y, w, h);
    // parallax mark: two offset rounded squares
    c.lineWidth = 7;
    c.strokeStyle = '#3fc7bd';
    rr(c, x + 26, y + 28, 58, 58, 10);
    c.stroke();
    c.strokeStyle = '#ff8a6a';
    rr(c, x + 46, y + 44, 58, 58, 10);
    c.stroke();
    text(c, 'PARALLAX', x + 128, y + 52, 46, '#f4f1ea', { weight: 800, maxW: 360 });
    text(c, '& PARTNERS', x + 130, y + 94, 24, '#9fb3c8', { weight: 600, maxW: 360 });
  });

  // drawer label card
  yield;
  clip(c, P.drawerTag, (x, y, w, h) => {
    c.fillStyle = '#f6f2e8';
    c.fillRect(x, y, w, h);
    text(c, 'Q3 · 2024', x + w / 2, y + h / 2 + 1, 22, '#3a4350', { weight: 600, align: 'center', font: FONT_HAND, maxW: w - 16 });
  });

  // page edges
  yield;
  clip(c, P.paperEdge, (x, y, w, h) => {
    c.fillStyle = '#f3efe6';
    c.fillRect(x, y, w, h);
    const r = rng(17);
    for (let i = 0; i < h; i += 2) {
      c.fillStyle = `rgba(120,110,95,${0.08 + r() * 0.12})`;
      c.fillRect(x, y + i, w, 1);
    }
  });

  // locker number plates
  for (let i = 0; i < 8; i++) {
    clip(c, P[`locker${i}`], (x, y, w, h) => {
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#d9dde1');
      g.addColorStop(1, '#a9b0b8');
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
      c.strokeStyle = 'rgba(0,0,0,0.25)';
      c.lineWidth = 2;
      c.strokeRect(x + 3, y + 3, w - 6, h - 6);
      text(c, String(i + 1).padStart(2, '0'), x + w / 2, y + h / 2 + 2, 36, '#1f2a3a', { weight: 800, align: 'center' });
    });
  }

  // printed page
  yield;
  clip(c, P.paper, (x, y, w, h) => {
    c.fillStyle = '#fbfaf6';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#2f6f74';
    c.fillRect(x + 18, y + 20, w * 0.5, 12);
    lines(c, x + 18, y + 48, w - 36, 7, 12, 4, '#9aa0a8', 21);
    // little bar chart
    const bx = x + 22, by = y + 210;
    for (let i = 0; i < 7; i++) {
      const bh = 18 + ((i * 37) % 50);
      c.fillStyle = i === 5 ? '#e65a3f' : '#7fa8c9';
      c.fillRect(bx + i * 22, by - bh, 14, bh);
    }
    c.fillStyle = '#b7bcc3';
    c.fillRect(bx - 4, by, 160, 2);
    lines(c, x + 18, y + 232, w - 36, 6, 12, 4, '#a9afb6', 22);
  });

  // shipping label
  yield;
  clip(c, P.label, (x, y, w, h) => {
    c.fillStyle = '#fcfbf7';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#1b1f24';
    c.lineWidth = 3;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
    text(c, 'PARALLAX & PARTNERS', x + 16, y + 24, 16, '#1b1f24', { weight: 800, maxW: w - 32 });
    lines(c, x + 16, y + 42, 150, 3, 11, 4, '#59606a', 31);
    const r = rng(33);
    let bx = x + 16;
    while (bx < x + w - 18) {
      const bw = 1 + Math.floor(r() * 4);
      c.fillStyle = '#111';
      c.fillRect(bx, y + 88, bw, 46);
      bx += bw + 1 + Math.floor(r() * 3);
    }
    text(c, 'FLOOR 3 · SC-1' + '04', x + w - 16, y + 146, 12, '#1b1f24', { weight: 700, align: 'right' });
  });

  // packing tape (kraft)
  yield;
  clip(c, P.tape, (x, y, w, h) => {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#b58a55');
    g.addColorStop(0.5, '#c99d66');
    g.addColorStop(1, '#a87c49');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.12)';
    for (let i = 0; i < w; i += 9) c.fillRect(x + i, y, 2, h);
  });
  // branded tape (teal)
  yield;
  clip(c, P.tape2, (x, y, w, h) => {
    c.fillStyle = '#3fa7a0';
    c.fillRect(x, y, w, h);
    text(c, 'PARALLAX · HANDLE WITH CARE ·', x + 4, y + h / 2 + 1, 15, '#f6fffd', { weight: 800, maxW: w - 8 });
  });
  // extinguisher label
  yield;
  clip(c, P.extLabel, (x, y, w, h) => {
    c.fillStyle = '#f6f1e6';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#c62f25';
    c.fillRect(x, y, w, 22);
    text(c, 'FIRE EXTINGUISHER', x + w / 2, y + 12, 14, '#fff', { weight: 800, align: 'center' });
    for (let i = 0; i < 3; i++) {
      c.strokeStyle = '#333';
      c.lineWidth = 2;
      c.strokeRect(x + 12 + i * 80, y + 30, 64, 40);
      c.fillStyle = '#333';
      c.fillRect(x + 22 + i * 80, y + 40, 30, 4);
      c.fillRect(x + 22 + i * 80, y + 52, 40, 4);
    }
    text(c, 'P.A.S.S.', x + w / 2, y + 84, 12, '#333', { weight: 700, align: 'center' });
  });

  // laptop keyboard + trackpad (silver deck, dark keys)
  yield;
  clip(c, P.keyboard, (x, y, w, h) => {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#c9ccd1');
    g.addColorStop(1, '#b7bbc1');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    const kx = x + 30, ky = y + 22, kw = w - 60;
    const rows = [14, 14, 13, 12, 11];
    const unit = kw / 14.6;
    for (let r = 0; r < 5; r++) {
      const n = rows[r];
      const scale = 14.6 / (n + (r === 4 ? 3.2 : 0.6));
      let px = kx;
      for (let k = 0; k < n; k++) {
        let kwid = unit * scale * 0.9;
        if (r === 4 && k === 5) kwid *= 4.8;
        fillRR(c, px, ky + r * unit * 0.92, kwid, unit * 0.78, 4, '#2a2d33');
        c.fillStyle = 'rgba(255,255,255,0.08)';
        c.fillRect(px + 3, ky + r * unit * 0.92 + 2, kwid - 6, 2);
        px += kwid + unit * 0.1 * scale;
      }
    }
    // trackpad
    rr(c, x + w / 2 - 80, y + h - 108, 160, 96, 10);
    c.fillStyle = '#c2c6cc';
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.18)';
    c.lineWidth = 2;
    c.stroke();
  });

  // server fronts
  const serverFront = (r: PxRect, bays: number, rows: number): void =>
    clip(c, r, (x, y, w, h) => {
      c.fillStyle = '#23272d';
      c.fillRect(x, y, w, h);
      // ears
      c.fillStyle = '#3a4048';
      c.fillRect(x, y, 26, h);
      c.fillRect(x + w - 26, y, 26, h);
      // vent dots
      c.fillStyle = '#0c0e11';
      for (let vy = y + 8; vy < y + h - 6; vy += 7) for (let vx = x + 36; vx < x + 180; vx += 7) c.fillRect(vx, vy, 4, 4);
      // drive bays
      const bw = (w - 260) / bays;
      const bh = (h - 12) / rows;
      for (let ry = 0; ry < rows; ry++) {
        for (let b = 0; b < bays; b++) {
          const bx = x + 196 + b * bw, by = y + 6 + ry * bh;
          fillRR(c, bx, by, bw - 4, bh - 4, 3, '#353b44');
          c.fillStyle = '#5b6470';
          c.fillRect(bx + 4, by + bh / 2 - 3, bw * 0.55, 3);
        }
      }
    });
  serverFront(P.server1, 8, 1);
  serverFront(P.server2, 6, 2);

  // snacks
  const snackNames = ['KPI', 'SYNERGY', 'PIVOT', 'SPRINT', 'Q4', 'LEAN', 'AGILE', 'BURN'];
  const snackCols = [['#e65a3f', '#ffd25c'], ['#3fa7a0', '#f6f1e6'], ['#6b4fbf', '#ffb238'], ['#1f7ac2', '#fff'], ['#d43b54', '#fff2c2'], ['#2fa35b', '#fff'], ['#f2b638', '#1f2a3a'], ['#1f2a3a', '#ff7a5c']];
  for (let i = 0; i < 8; i++) {
    clip(c, P[`snack${i}`], (x, y, w, h) => {
      const [bg, fg] = snackCols[i];
      c.fillStyle = bg;
      c.fillRect(x, y, w, h);
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.25)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.7, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.25)');
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
      c.beginPath();
      c.ellipse(x + w / 2, y + h * 0.62, w * 0.32, h * 0.18, 0, 0, Math.PI * 2);
      c.fillStyle = fg;
      c.globalAlpha = 0.85;
      c.fill();
      c.globalAlpha = 1;
      text(c, snackNames[i], x + w / 2, y + h * 0.3, 30, fg, { weight: 900, align: 'center', maxW: w - 14 });
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(x, y, w, 8);
      c.fillRect(x, y + h - 8, w, 8);
    });
  }
  // magazines
  const mags = ['BACKLOG', 'SYNERGY', 'Q4 WEEKLY'];
  const magCols = ['#e65a3f', '#2f6f74', '#26364d'];
  for (let i = 0; i < 3; i++) {
    clip(c, P[`mag${i}`], (x, y, w, h) => {
      c.fillStyle = '#f4efe6';
      c.fillRect(x, y, w, h);
      c.fillStyle = magCols[i];
      c.fillRect(x + 8, y + 40, w - 16, h - 60);
      c.beginPath();
      c.arc(x + w / 2, y + 95, 26, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.fill();
      text(c, mags[i], x + w / 2, y + 20, 22, '#1f2a3a', { weight: 900, align: 'center', font: FONT_SERIF, maxW: w - 12 });
      lines(c, x + 12, y + h - 14, w - 24, 1, 6, 4, '#6c737d', 40 + i);
    });
  }

  // book spines (full colour)
  for (let i = 0; i < 16; i++) {
    clip(c, P[`book${i}`], (x, y, w, h) => {
      const col = SPINE_COLS[i];
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
      const light = i === 2 || i === 4 || i === 9 || i === 11;
      const ink = light ? '#1f2a3a' : '#f1e7cf';
      const style = i % 4;
      c.fillStyle = ink;
      if (style === 0) {
        c.fillRect(x, y + 34, w, 6);
        c.fillRect(x, y + h - 40, w, 6);
      } else if (style === 1) {
        c.globalAlpha = 0.85;
        c.fillRect(x + 8, y + 70, w - 16, 150);
        c.globalAlpha = 1;
      } else if (style === 2) {
        c.fillRect(x, y + 20, w, 3);
        c.fillRect(x, y + 28, w, 3);
        c.fillRect(x, y + h - 31, w, 3);
        c.fillRect(x, y + h - 23, w, 3);
      } else {
        c.beginPath();
        c.arc(x + w / 2, y + h - 70, 14, 0, Math.PI * 2);
        c.fill();
      }
      c.save();
      c.translate(x + w / 2, y + h * 0.48);
      c.rotate(Math.PI / 2);
      text(c, SPINE_TITLES[i], 0, 0, 28, style === 1 ? col : ink, { weight: 800, align: 'center', font: i % 3 === 0 ? FONT_SERIF : FONT_SANS, maxW: style === 1 ? 140 : 300 });
      c.restore();
      // cloth / wear
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.28)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.08)');
      g.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.32)');
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
    });
  }
  // binders
  const binderCols = ['#2a4d6e', '#3fa7a0', '#e65a3f', '#4e5d6c'];
  for (let i = 0; i < 4; i++) {
    clip(c, P[`binder${i}`], (x, y, w, h) => {
      c.fillStyle = binderCols[i];
      c.fillRect(x, y, w, h);
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.3)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.1)');
      g.addColorStop(1, 'rgba(0,0,0,0.3)');
      c.fillStyle = g;
      c.fillRect(x, y, w, h);
      fillRR(c, x + 14, y + 40, w - 28, 210, 6, '#f8f5ee');
      text(c, ['SPECS', 'Q3', 'TPS', 'LEGAL'][i], x + w / 2, y + 80, 26, '#1f2a3a', { weight: 800, align: 'center', maxW: w - 36 });
      lines(c, x + 22, y + 110, w - 44, 6, 18, 4, '#8d949d', 50 + i);
      // finger hole
      c.beginPath();
      c.ellipse(x + w / 2, y + h - 90, 16, 30, 0, 0, Math.PI * 2);
      c.fillStyle = 'rgba(0,0,0,0.55)';
      c.fill();
      c.beginPath();
      c.ellipse(x + w / 2, y + h - 90, 20, 34, 0, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(255,255,255,0.3)';
      c.lineWidth = 3;
      c.stroke();
    });
  }

  // clock dials
  const dial = (r: PxRect, modern: boolean): void =>
    clip(c, r, (x, y, w, h) => {
      const cx = x + w / 2, cy = y + h / 2, R = w / 2;
      c.fillStyle = modern ? '#f4f1ea' : '#fbfaf5';
      c.fillRect(x, y, w, h);
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        const big = i % 5 === 0;
        if (modern && !big) continue;
        const r0 = R * (big ? 0.78 : 0.86), r1 = R * 0.92;
        c.strokeStyle = modern ? '#26364d' : '#1b1f24';
        c.lineWidth = big ? (modern ? 9 : 6) : 2;
        c.lineCap = modern ? 'round' : 'butt';
        c.beginPath();
        c.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0);
        c.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1);
        c.stroke();
      }
      if (!modern) {
        for (let i = 1; i <= 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          text(c, String(i), cx + Math.sin(a) * R * 0.64, cy - Math.cos(a) * R * 0.64 + 2, 30, '#1b1f24', { weight: 600, align: 'center' });
        }
        text(c, 'PARALLAX', cx, cy + R * 0.3, 13, '#7a828c', { weight: 700, align: 'center' });
      } else {
        text(c, 'P&P', cx, cy + R * 0.34, 18, '#3fa7a0', { weight: 800, align: 'center' });
      }
    });
  dial(P.clock0, false);
  dial(P.clock1, true);

  // fridge notice + calendar + certificate
  yield;
  clip(c, P.notice, (x, y, w, h) => {
    c.fillStyle = '#fbfaf6';
    c.fillRect(x, y, w, h);
    text(c, 'PLEASE', x + w / 2, y + 26, 22, '#c7322b', { weight: 900, align: 'center' });
    text(c, 'label your', x + w / 2, y + 54, 17, '#26364d', { weight: 600, align: 'center', font: FONT_HAND });
    text(c, 'lunch!!', x + w / 2, y + 78, 17, '#26364d', { weight: 600, align: 'center', font: FONT_HAND });
    lines(c, x + 16, y + 110, w - 32, 5, 14, 3, '#9aa0a8', 61);
  });
  yield;
  clip(c, P.calendar, (x, y, w, h) => {
    c.fillStyle = '#fbfaf6';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#e65a3f';
    c.fillRect(x, y, w, 34);
    text(c, 'SPRINT 42', x + w / 2, y + 18, 18, '#fff', { weight: 800, align: 'center' });
    for (let r = 0; r < 5; r++) {
      for (let k = 0; k < 7; k++) {
        c.strokeStyle = '#c9ccd2';
        c.lineWidth = 1;
        c.strokeRect(x + 6 + k * 21, y + 44 + r * 28, 21, 28);
        if ((r * 7 + k) % 9 === 3) {
          c.fillStyle = 'rgba(63,167,160,0.5)';
          c.fillRect(x + 7 + k * 21, y + 45 + r * 28, 19, 26);
        }
      }
    }
  });
  yield;
  clip(c, P.certificate, (x, y, w, h) => {
    c.fillStyle = '#fbf7ec';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#b8954a';
    c.lineWidth = 5;
    c.strokeRect(x + 10, y + 10, w - 20, h - 20);
    text(c, 'EMPLOYEE OF THE SPRINT', x + w / 2, y + 48, 20, '#26364d', { weight: 800, align: 'center', font: FONT_SERIF, maxW: w - 40 });
    text(c, 'for heroic scope management', x + w / 2, y + 84, 15, '#4e5d6c', { weight: 500, align: 'center', font: FONT_SERIF, maxW: w - 40 });
    c.beginPath();
    c.arc(x + w / 2, y + 134, 24, 0, Math.PI * 2);
    c.fillStyle = '#d9a63c';
    c.fill();
    text(c, '★', x + w / 2, y + 135, 26, '#fff7da', { align: 'center' });
  });

  // abstract art (portrait)
  const art = (r: PxRect, i: number): void =>
    clip(c, r, (x, y, w, h) => {
      const rnd = rng(700 + i);
      const bgs = ['#efe8dc', '#22313f', '#f3e3d3', '#dfe9e6'];
      c.fillStyle = bgs[i % 4];
      c.fillRect(x, y, w, h);
      if (i === 0) {
        // Bauhaus circles & bars
        const cs = ['#e65a3f', '#f2b638', '#2f6f74', '#26364d'];
        c.fillStyle = cs[0];
        c.beginPath();
        c.arc(x + w * 0.38, y + h * 0.36, w * 0.26, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = cs[2];
        c.fillRect(x + w * 0.5, y + h * 0.45, w * 0.36, h * 0.36);
        c.fillStyle = cs[1];
        c.beginPath();
        c.arc(x + w * 0.5, y + h * 0.45, w * 0.18, Math.PI, Math.PI * 1.5);
        c.lineTo(x + w * 0.5, y + h * 0.45);
        c.fill();
        c.fillStyle = cs[3];
        c.fillRect(x + w * 0.12, y + h * 0.78, w * 0.6, 10);
      } else if (i === 1) {
        // night horizon gradient stripes
        for (let k = 0; k < 9; k++) {
          const t = k / 8;
          c.fillStyle = `hsl(${200 + t * 160}, ${50 + t * 20}%, ${18 + t * 42}%)`;
          c.fillRect(x, y + h * (0.1 + t * 0.6), w, h * 0.08);
        }
        c.fillStyle = '#ffd27a';
        c.beginPath();
        c.arc(x + w * 0.62, y + h * 0.42, w * 0.1, 0, Math.PI * 2);
        c.fill();
      } else if (i === 2) {
        // soft hills
        const cs = ['#e8b89a', '#d98a6a', '#b85c4a', '#7e3f3a'];
        for (let k = 0; k < 4; k++) {
          c.fillStyle = cs[k];
          c.beginPath();
          c.moveTo(x, y + h);
          const base = y + h * (0.45 + k * 0.13);
          for (let px = 0; px <= w; px += 8) c.lineTo(x + px, base - Math.sin(px / w * Math.PI * (1.2 + k * 0.4) + k) * h * 0.06);
          c.lineTo(x + w, y + h);
          c.fill();
        }
        c.fillStyle = '#fff3df';
        c.beginPath();
        c.arc(x + w * 0.3, y + h * 0.28, w * 0.09, 0, Math.PI * 2);
        c.fill();
      } else {
        // brush strokes
        for (let k = 0; k < 14; k++) {
          c.strokeStyle = ['#2f6f74', '#3fa7a0', '#ff7a5c', '#26364d', '#f2b638'][k % 5];
          c.globalAlpha = 0.65 + rnd() * 0.3;
          c.lineWidth = 10 + rnd() * 30;
          c.lineCap = 'round';
          c.beginPath();
          const sx = x + rnd() * w, sy = y + rnd() * h;
          c.moveTo(sx, sy);
          c.bezierCurveTo(sx + (rnd() - 0.5) * 300, sy + (rnd() - 0.5) * 300, sx + (rnd() - 0.5) * 300, sy + (rnd() - 0.5) * 300, x + rnd() * w, y + rnd() * h);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      noiseOverlay(c, r, 800 + i, 0.08);
    });
  for (let i = 0; i < 4; i++) art(P[`art${i}`], i);
  // landscape art
  yield;
  clip(c, P.artL0, (x, y, w, h) => {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#9cc7d9');
    g.addColorStop(0.6, '#f1dcc0');
    g.addColorStop(1, '#e8b48d');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = '#5c7f8f';
    c.beginPath();
    c.moveTo(x, y + h * 0.7);
    c.lineTo(x + w * 0.25, y + h * 0.35);
    c.lineTo(x + w * 0.45, y + h * 0.6);
    c.lineTo(x + w * 0.7, y + h * 0.25);
    c.lineTo(x + w, y + h * 0.65);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.fill();
    c.fillStyle = '#3d5a66';
    c.fillRect(x, y + h * 0.82, w, h * 0.18);
    noiseOverlay(c, P.artL0, 901, 0.06);
  });
  yield;
  clip(c, P.artL1, (x, y, w, h) => {
    c.fillStyle = '#f4efe6';
    c.fillRect(x, y, w, h);
    const cs = ['#3fa7a0', '#ff7a5c', '#f2b638', '#26364d', '#8fb6d9'];
    for (let k = 0; k < 6; k++) {
      c.fillStyle = cs[k % 5];
      c.fillRect(x + 30 + k * 76, y + 40 + (k % 2) * 40, 60, h - 80 - (k % 2) * 40);
    }
    noiseOverlay(c, P.artL1, 902, 0.06);
  });
  // motivational poster
  yield;
  clip(c, P.poster, (x, y, w, h) => {
    c.fillStyle = '#0f1216';
    c.fillRect(x, y, w, h);
    const g = c.createLinearGradient(0, y + 20, 0, y + 200);
    g.addColorStop(0, '#f6a35c');
    g.addColorStop(1, '#6b3f6e');
    c.fillStyle = g;
    c.fillRect(x + 20, y + 20, w - 40, 180);
    c.fillStyle = '#1c1420';
    c.beginPath();
    c.moveTo(x + 20, y + 200);
    c.lineTo(x + 90, y + 120);
    c.lineTo(x + 130, y + 160);
    c.lineTo(x + 180, y + 100);
    c.lineTo(x + w - 20, y + 200);
    c.fill();
    text(c, 'SCOPE', x + w / 2, y + 236, 34, '#f4f1ea', { weight: 500, align: 'center', font: FONT_SERIF });
    text(c, 'It only looks small from here.', x + w / 2, y + 272, 13, '#c9c2b4', { weight: 400, align: 'center', font: FONT_SERIF, maxW: w - 30 });
  });

  // whiteboard drawing
  yield;
  clip(c, P.whiteboard, (x, y, w, h) => {
    c.fillStyle = '#fbfcfd';
    c.fillRect(x, y, w, h);
    // ghosting
    c.globalAlpha = 0.06;
    c.strokeStyle = '#555';
    c.lineWidth = 6;
    for (let k = 0; k < 6; k++) {
      c.beginPath();
      c.moveTo(x + 80 + k * 140, y + 90);
      c.lineTo(x + 200 + k * 120, y + 480);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // axes + scope curve
    c.strokeStyle = '#26364d';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(x + 70, y + 80);
    c.lineTo(x + 70, y + 470);
    c.lineTo(x + 560, y + 470);
    c.stroke();
    c.strokeStyle = '#d43b3b';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(x + 80, y + 440);
    c.bezierCurveTo(x + 260, y + 430, x + 380, y + 380, x + 540, y + 100);
    c.stroke();
    c.strokeStyle = '#2f7fc1';
    c.setLineDash([18, 14]);
    c.beginPath();
    c.moveTo(x + 80, y + 440);
    c.lineTo(x + 540, y + 330);
    c.stroke();
    c.setLineDash([]);
    text(c, 'SCOPE', x + 560, y + 90, 40, '#d43b3b', { weight: 700, font: FONT_HAND });
    text(c, 'plan', x + 556, y + 326, 30, '#2f7fc1', { weight: 700, font: FONT_HAND });
    text(c, 'time →', x + 470, y + 506, 30, '#26364d', { weight: 600, font: FONT_HAND });
    // boxes and arrows
    c.strokeStyle = '#1f8a5a';
    c.lineWidth = 5;
    const bx = [660, 800, 660, 800];
    const by = [120, 120, 260, 260];
    const lab = ['MVP', 'v2', 'v3', '???'];
    for (let k = 0; k < 4; k++) {
      rr(c, x + bx[k], y + by[k], 110, 70, 10);
      c.stroke();
      text(c, lab[k], x + bx[k] + 55, y + by[k] + 37, 30, '#1f8a5a', { weight: 700, align: 'center', font: FONT_HAND });
    }
    c.beginPath();
    c.moveTo(x + 770, y + 155);
    c.lineTo(x + 800, y + 155);
    c.moveTo(x + 855, y + 190);
    c.lineTo(x + 770, y + 270);
    c.moveTo(x + 770, y + 295);
    c.lineTo(x + 800, y + 295);
    c.stroke();
    // sticky notes stuck on the board
    const sc = ['#ffe36e', '#ff9ec4', '#9fe3d8', '#ffe36e'];
    for (let k = 0; k < 4; k++) {
      const sx = x + 640 + (k % 2) * 150 + (k === 3 ? 20 : 0), sy = y + 380 + Math.floor(k / 2) * 0 + (k % 2) * 20;
      c.save();
      c.translate(sx + 50, sy + 50);
      c.rotate((k - 1.5) * 0.06);
      c.fillStyle = sc[k];
      c.fillRect(-50, -50, 100, 100);
      c.fillStyle = 'rgba(0,0,0,0.08)';
      c.fillRect(-50, 40, 100, 10);
      c.strokeStyle = 'rgba(30,30,40,0.7)';
      c.lineWidth = 3;
      for (let l = 0; l < 3; l++) {
        c.beginPath();
        c.moveTo(-36, -24 + l * 22);
        c.lineTo(24 - l * 10, -24 + l * 22);
        c.stroke();
      }
      c.restore();
    }
  });

  // pegboard with tool outlines
  yield;
  clip(c, P.pegboard, (x, y, w, h) => {
    c.fillStyle = '#e9e4da';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#5b5348';
    const pitch = w / 48;
    for (let py = pitch / 2; py < h; py += pitch) for (let px = pitch / 2; px < w; px += pitch) {
      c.beginPath();
      c.arc(x + px, y + py, pitch * 0.17, 0, Math.PI * 2);
      c.fill();
    }
    // tool silhouettes (outlines)
    c.strokeStyle = '#e65a3f';
    c.lineWidth = 4;
    c.lineJoin = 'round';
    const out = (fn: () => void): void => {
      c.beginPath();
      fn();
      c.stroke();
    };
    // hammer
    out(() => {
      rr(c, x + 70, y + 90, 26, 300, 10);
      rr(c, x + 30, y + 60, 110, 44, 10);
    });
    // wrench
    out(() => {
      rr(c, x + 190, y + 110, 30, 280, 12);
      c.moveTo(x + 245, y + 95);
      c.arc(x + 205, y + 90, 40, 0, Math.PI * 2);
    });
    // screwdrivers
    for (let k = 0; k < 3; k++) out(() => {
      rr(c, x + 300 + k * 60, y + 80, 34, 110, 12);
      rr(c, x + 312 + k * 60, y + 190, 10, 150 - k * 20, 4);
    });
    // pliers
    out(() => {
      c.moveTo(x + 520, y + 90);
      c.lineTo(x + 560, y + 230);
      c.lineTo(x + 530, y + 380);
      c.moveTo(x + 600, y + 90);
      c.lineTo(x + 560, y + 230);
      c.lineTo(x + 590, y + 380);
    });
    // tape measure
    out(() => {
      rr(c, x + 640, y + 90, 100, 100, 18);
    });
    // saw
    out(() => {
      c.moveTo(x + 60, y + 470);
      c.lineTo(x + 520, y + 440);
      c.lineTo(x + 520, y + 520);
      c.lineTo(x + 60, y + 520);
      c.closePath();
      rr(c, x + 520, y + 430, 90, 100, 20);
    });
    noiseOverlay(c, P.pegboard, 1001, 0.07);
  });

  // keyboard row strip (desktop keyboard top)
  yield;
  clip(c, P.keyrow, (x, y, w, h) => {
    c.fillStyle = '#e8e9ec';
    c.fillRect(x, y, w, h);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 16; k++) {
      fillRR(c, x + 3 + k * 15.8, y + 3 + r * 15, 13, 12, 2, '#fafafa');
      c.fillStyle = 'rgba(0,0,0,0.12)';
      c.fillRect(x + 3 + k * 15.8, y + 13 + r * 15, 13, 2);
    }
  });
  // vent slots (dark)
  yield;
  clip(c, P.vent, (x, y, w, h) => {
    c.fillStyle = '#d7dbe0';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#20242a';
    for (let k = 0; k < 8; k++) fillRR(c, x + 12, y + 10 + k * 14, w - 24, 7, 3, '#20242a');
  });
  // glossy black bezel with logo dot
  yield;
  clip(c, P.bezel, (x, y, w, h) => {
    c.fillStyle = '#121418';
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.fillRect(x + w / 2 - 10, y + h / 2 - 2, 20, 4);
  });
}

// ───────────────────────────── screen atlas ─────────────────────────────
let screenTex: THREE.Texture | null = null;

export function screenTexture(): THREE.Texture | null {
  if (!CAN_PAINT) return null;
  if (screenTex) return screenTex;
  const cv = document.createElement('canvas');
  cv.width = SW;
  cv.height = SH;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, SW, SH);
  paintScreens(c);
  screenTex = texFromCanvas(cv, true, null, 8);
  return screenTex;
}

function appChrome(c: Ctx, x: number, y: number, w: number, dark: boolean, title: string, accent: string): void {
  c.fillStyle = dark ? '#1b1f27' : '#eef1f5';
  c.fillRect(x, y, w, 24);
  for (let k = 0; k < 3; k++) {
    c.beginPath();
    c.arc(x + 14 + k * 14, y + 12, 4.5, 0, Math.PI * 2);
    c.fillStyle = ['#ff6058', '#ffbd2e', '#28c941'][k];
    c.fill();
  }
  text(c, title, x + w / 2, y + 13, 12, dark ? '#aab3c0' : '#5a6472', { weight: 600, align: 'center' });
  c.fillStyle = accent;
  c.fillRect(x, y + 24, w, 3);
}

function paintScreens(c: Ctx): void {
  // spreadsheet
  clip(c, S.sheet, (x, y, w, h) => {
    c.fillStyle = '#ffffff';
    c.fillRect(x, y, w, h);
    appChrome(c, x, y, w, false, 'Scope_Tracker_FINAL_v7.xlsx', '#1f8a5a');
    c.fillStyle = '#e8f3ec';
    c.fillRect(x, y + 27, w, 26);
    for (let k = 0; k < 8; k++) fillRR(c, x + 8 + k * 30, y + 33, 22, 14, 3, '#9cc7ad');
    const top = y + 58, rh = 17, cw = 58;
    for (let r = 0; r < 15; r++) {
      if (r === 0) {
        c.fillStyle = '#2f8f5f';
        c.fillRect(x + 30, top, w - 30, rh);
      } else if (r % 2 === 0) {
        c.fillStyle = '#f5f8f6';
        c.fillRect(x + 30, top + r * rh, w - 30, rh);
      }
      c.fillStyle = '#eef0f2';
      c.fillRect(x, top + r * rh, 30, rh);
      text(c, String(r + 1), x + 15, top + r * rh + 9, 9, '#7d8590', { align: 'center', weight: 500 });
      for (let k = 0; k < 8; k++) {
        const cx = x + 34 + k * cw;
        if (r === 0) {
          c.fillStyle = '#ffffff';
          c.fillRect(cx + 4, top + 6, 26 + (k % 3) * 6, 5);
        } else {
          const v = (r * 31 + k * 17) % 11;
          c.fillStyle = v === 3 ? '#e65a3f' : k === 0 ? '#3b4450' : '#8b939c';
          c.fillRect(cx + (k === 0 ? 4 : cw - 14 - v * 3), top + r * rh + 6, k === 0 ? 34 : 10 + v * 3, 5);
          if ((r * 3 + k) % 13 === 5) {
            c.fillStyle = 'rgba(242,182,56,0.35)';
            c.fillRect(cx, top + r * rh, cw, rh);
          }
        }
      }
    }
    c.strokeStyle = '#dfe3e7';
    c.lineWidth = 1;
    for (let k = 0; k <= 8; k++) {
      c.beginPath();
      c.moveTo(x + 30 + k * cw + 0.5, top);
      c.lineTo(x + 30 + k * cw + 0.5, top + 15 * rh);
      c.stroke();
    }
    // selected cell
    c.strokeStyle = '#1f8a5a';
    c.lineWidth = 2.5;
    c.strokeRect(x + 30 + 3 * cw, top + 6 * rh, cw, rh);
  });

  // kanban
  clip(c, S.kanban, (x, y, w, h) => {
    c.fillStyle = '#f2f4f8';
    c.fillRect(x, y, w, h);
    appChrome(c, x, y, w, false, 'Sprint 42 — Board', '#3f7fd9');
    const cols = ['TO DO', 'DOING', 'REVIEW', 'DONE'];
    const cw = (w - 20) / 4;
    const r = rng(11);
    for (let k = 0; k < 4; k++) {
      const cx = x + 8 + k * cw;
      fillRR(c, cx, y + 36, cw - 6, h - 44, 6, '#e3e7ee');
      text(c, cols[k], cx + 10, y + 50, 11, '#4a5563', { weight: 800 });
      const n = [5, 3, 2, 4][k];
      for (let j = 0; j < n; j++) {
        const cy = y + 64 + j * 46;
        if (cy + 40 > y + h - 8) break;
        fillRR(c, cx + 6, cy, cw - 18, 40, 5, '#ffffff');
        c.fillStyle = ['#3fa7a0', '#e65a3f', '#f2b638', '#7b61d1', '#3f7fd9'][Math.floor(r() * 5)];
        c.fillRect(cx + 6, cy, 4, 40);
        c.fillStyle = '#5a6472';
        c.fillRect(cx + 16, cy + 9, (cw - 40) * (0.5 + r() * 0.45), 5);
        c.fillStyle = '#b4bcc6';
        c.fillRect(cx + 16, cy + 20, (cw - 40) * (0.3 + r() * 0.4), 4);
        c.beginPath();
        c.arc(cx + cw - 26, cy + 30, 6, 0, Math.PI * 2);
        c.fillStyle = ['#ffb238', '#3fa7a0', '#ff7a5c'][j % 3];
        c.fill();
      }
    }
  });

  // dashboard
  clip(c, S.dash, (x, y, w, h) => {
    c.fillStyle = '#121826';
    c.fillRect(x, y, w, h);
    appChrome(c, x, y, w, true, 'Velocity Dashboard', '#35c7bd');
    const kpis = [['VELOCITY', '42', '#35c7bd'], ['SCOPE', '+318%', '#ff7a5c'], ['MORALE', 'OK', '#ffd25c']];
    for (let k = 0; k < 3; k++) {
      const kx = x + 10 + k * ((w - 20) / 3);
      fillRR(c, kx, y + 36, (w - 20) / 3 - 8, 62, 6, '#1c2436');
      text(c, kpis[k][0], kx + 12, y + 52, 10, '#8b97ab', { weight: 700 });
      text(c, kpis[k][1], kx + 12, y + 78, 26, kpis[k][2], { weight: 800 });
    }
    fillRR(c, x + 10, y + 108, w * 0.62, h - 118, 6, '#1c2436');
    c.strokeStyle = '#35c7bd';
    c.lineWidth = 3;
    c.beginPath();
    const r = rng(12);
    for (let k = 0; k <= 20; k++) {
      const px = x + 22 + k * ((w * 0.62 - 24) / 20);
      const py = y + h - 30 - k * 5 - r() * 30;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
    c.strokeStyle = '#ff7a5c';
    c.beginPath();
    for (let k = 0; k <= 20; k++) {
      const px = x + 22 + k * ((w * 0.62 - 24) / 20);
      const py = y + h - 26 - Math.pow(k / 20, 2.4) * (h - 160) - r() * 8;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
    // donut
    const dx = x + w * 0.82, dy = y + 108 + (h - 118) / 2;
    fillRR(c, x + w * 0.65, y + 108, w * 0.33, h - 118, 6, '#1c2436');
    const seg = [0.45, 0.3, 0.25];
    const cl = ['#35c7bd', '#ffd25c', '#ff7a5c'];
    let a0 = -Math.PI / 2;
    c.lineWidth = 18;
    for (let k = 0; k < 3; k++) {
      c.strokeStyle = cl[k];
      c.beginPath();
      c.arc(dx, dy, 48, a0, a0 + seg[k] * Math.PI * 2 - 0.05);
      c.stroke();
      a0 += seg[k] * Math.PI * 2;
    }
  });

  // code editor
  clip(c, S.code, (x, y, w, h) => {
    c.fillStyle = '#1b1e26';
    c.fillRect(x, y, w, h);
    appChrome(c, x, y, w, true, 'scope.ts — creep', '#a67bff');
    c.fillStyle = '#20242e';
    c.fillRect(x, y + 27, 110, h - 27);
    const r = rng(13);
    for (let k = 0; k < 14; k++) {
      c.fillStyle = k === 3 ? '#35c7bd' : '#6b7486';
      c.fillRect(x + 14 + (k % 4 === 0 ? 0 : 12), y + 40 + k * 18, 40 + r() * 40, 6);
    }
    const pal = ['#c792ea', '#82aaff', '#c3e88d', '#f78c6c', '#89ddff', '#ffcb6b', '#a6accd'];
    for (let l = 0; l < 16; l++) {
      const ly = y + 38 + l * 17;
      text(c, String(l + 1), x + 132, ly + 3, 10, '#4b5263', { align: 'right', font: FONT_MONO, weight: 400 });
      let px = x + 146 + (l % 5 === 0 ? 0 : (l % 3) * 18);
      const n = 2 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) {
        const lw = 18 + r() * 70;
        c.fillStyle = pal[Math.floor(r() * pal.length)];
        c.fillRect(px, ly, lw, 6);
        px += lw + 8;
      }
    }
    c.fillStyle = '#ffffff';
    c.fillRect(x + 300, y + 38 + 9 * 17 - 3, 2, 12);
  });

  // video call
  clip(c, S.call, (x, y, w, h) => {
    c.fillStyle = '#16181d';
    c.fillRect(x, y, w, h);
    const tiles = [['#3a5f7d', '#f2c9a8'], ['#5d4a6e', '#c98d6b'], ['#4e6b4e', '#8a5a3c'], ['#7d5a3a', '#f0d0b0']];
    const tw = (w - 24) / 2, th = (h - 56) / 2;
    for (let k = 0; k < 4; k++) {
      const tx = x + 8 + (k % 2) * (tw + 8), ty = y + 8 + Math.floor(k / 2) * (th + 8);
      const g = c.createLinearGradient(tx, ty, tx, ty + th);
      g.addColorStop(0, tiles[k][0]);
      g.addColorStop(1, '#1d2026');
      fillRR(c, tx, ty, tw, th, 8, '#000');
      c.save();
      rr(c, tx, ty, tw, th, 8);
      c.clip();
      c.fillStyle = g;
      c.fillRect(tx, ty, tw, th);
      c.fillStyle = tiles[k][1];
      c.beginPath();
      c.arc(tx + tw / 2, ty + th * 0.45, th * 0.18, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(tx + tw / 2, ty + th * 1.02, th * 0.36, th * 0.36, 0, Math.PI, 0);
      c.fill();
      c.restore();
      if (k === 1) {
        c.strokeStyle = '#35c7bd';
        c.lineWidth = 3;
        rr(c, tx, ty, tw, th, 8);
        c.stroke();
      }
    }
    for (let k = 0; k < 5; k++) {
      c.beginPath();
      c.arc(x + w / 2 - 80 + k * 40, y + h - 22, 13, 0, Math.PI * 2);
      c.fillStyle = k === 4 ? '#e5484d' : '#3a3f4a';
      c.fill();
    }
  });

  // wallpaper / lock screen
  clip(c, S.wallpaper, (x, y, w, h) => {
    const g = c.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#2a7c78');
    g.addColorStop(0.5, '#5a6fb0');
    g.addColorStop(1, '#ff8a6a');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.beginPath();
    c.arc(x + w * 0.75, y + h * 0.3, h * 0.45, 0, Math.PI * 2);
    c.fill();
    text(c, '9:41', x + w / 2, y + h * 0.42, 84, '#ffffff', { weight: 300, align: 'center' });
    text(c, 'Monday, Sprint Planning', x + w / 2, y + h * 0.62, 18, 'rgba(255,255,255,0.85)', { weight: 500, align: 'center' });
  });

  // burndown (TV) — scope keeps going up
  clip(c, S.burndown, (x, y, w, h) => {
    c.fillStyle = '#0f1724';
    c.fillRect(x, y, w, h);
    text(c, 'SPRINT 42 · BURNDOWN', x + 20, y + 26, 18, '#e8edf5', { weight: 800 });
    text(c, 'LIVE', x + w - 20, y + 26, 13, '#ff5a5a', { weight: 800, align: 'right' });
    c.strokeStyle = '#2a3548';
    c.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      c.beginPath();
      c.moveTo(x + 40, y + 60 + k * 36);
      c.lineTo(x + w - 20, y + 60 + k * 36);
      c.stroke();
    }
    c.strokeStyle = '#5b8def';
    c.setLineDash([10, 8]);
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x + 40, y + 70);
    c.lineTo(x + w - 30, y + h - 30);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = '#ff7a5c';
    c.lineWidth = 5;
    c.beginPath();
    const r = rng(14);
    for (let k = 0; k <= 12; k++) {
      const px = x + 40 + k * ((w - 70) / 12);
      const py = y + 80 + k * 4 - (k > 5 ? (k - 5) * 14 : 0) + r() * 10;
      if (k === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.stroke();
    text(c, 'scope', x + w - 60, y + 60, 15, '#ff7a5c', { weight: 700 });
  });

  // all-hands slide
  clip(c, S.allhands, (x, y, w, h) => {
    const g = c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#26364d');
    g.addColorStop(1, '#1a2333');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = '#3fa7a0';
    c.fillRect(x + 30, y + 60, 6, 110);
    text(c, 'Q4 ALL-HANDS', x + 50, y + 84, 34, '#ffffff', { weight: 800 });
    text(c, 'Doing more with more scope', x + 50, y + 124, 18, '#9fb3c8', { weight: 500 });
    text(c, 'Parallax & Partners', x + 50, y + 156, 14, '#3fc7bd', { weight: 700 });
    c.fillStyle = 'rgba(255,138,106,0.85)';
    c.beginPath();
    c.arc(x + w - 90, y + h - 80, 46, 0, Math.PI * 2);
    c.fill();
  });

  // exit signs (green panel, generic running figure toward a doorway + arrow)
  const exitSign = (r: PxRect, dir: 1 | -1): void =>
    clip(c, r, (x, y, w, h) => {
      c.fillStyle = '#12a150';
      c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255,255,255,0.08)';
      c.fillRect(x, y, w, h * 0.5);
      const ink = '#f4fff6';
      // doorway on the far side
      const dx = dir > 0 ? x + w * 0.42 : x + w * 0.08;
      c.strokeStyle = ink;
      c.lineWidth = 7;
      c.strokeRect(dx, y + 26, 44, h - 52);
      // running figure (own stylisation): head + thick limbs
      const fx = dir > 0 ? x + w * 0.24 : x + w * 0.34;
      const fy = y + h * 0.5;
      c.save();
      c.translate(fx, fy);
      c.scale(dir, 1);
      c.fillStyle = ink;
      c.beginPath();
      c.arc(14, -52, 12, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = 13;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(6, -34);
      c.lineTo(-6, 2);
      c.stroke();
      c.beginPath();
      c.moveTo(-6, 2);
      c.lineTo(14, 22);
      c.lineTo(10, 48);
      c.moveTo(-6, 2);
      c.lineTo(-24, 24);
      c.lineTo(-44, 22);
      c.moveTo(4, -28);
      c.lineTo(26, -16);
      c.lineTo(38, -30);
      c.moveTo(2, -28);
      c.lineTo(-18, -18);
      c.lineTo(-30, -2);
      c.stroke();
      c.restore();
      // arrow
      const ax = dir > 0 ? x + w * 0.66 : x + w * 0.2;
      c.save();
      c.translate(ax + 40, y + h / 2);
      c.scale(dir, 1);
      c.fillStyle = ink;
      c.beginPath();
      c.moveTo(-40, -10);
      c.lineTo(6, -10);
      c.lineTo(6, -30);
      c.lineTo(40, 0);
      c.lineTo(6, 30);
      c.lineTo(6, 10);
      c.lineTo(-40, 10);
      c.closePath();
      c.fill();
      c.restore();
      text(c, 'EXIT', dir > 0 ? x + w * 0.92 : x + w * 0.62, y + h / 2 + 2, 40, ink, { weight: 900, align: dir > 0 ? 'right' : 'left' });
    });
  exitSign(S.exit0, 1);
  exitSign(S.exit1, -1);

  // LCDs
  clip(c, S.lcd0, (x, y, w, h) => {
    c.fillStyle = '#0f2a2a';
    c.fillRect(x, y, w, h);
    text(c, 'READY', x + 16, y + 34, 26, '#5ff0d8', { weight: 700, font: FONT_MONO });
    text(c, 'Tray 1 · A4 · 312 pages', x + 16, y + 66, 13, '#3fb5a5', { weight: 500, font: FONT_MONO });
  });
  clip(c, S.lcd1, (x, y, w, h) => {
    c.fillStyle = '#14110e';
    c.fillRect(x, y, w, h);
    text(c, 'ESPRESSO', x + 16, y + 34, 24, '#ffb86a', { weight: 700, font: FONT_MONO });
    for (let k = 0; k < 5; k++) fillRR(c, x + 16 + k * 26, y + 58, 18, 18, 3, k < 3 ? '#ffb86a' : '#4a3a28');
  });
  clip(c, S.fridge, (x, y, w, h) => {
    c.fillStyle = '#0d1418';
    c.fillRect(x, y, w, h);
    text(c, '3°C', x + w / 2, y + h / 2 + 2, 30, '#7fd3ff', { weight: 700, align: 'center', font: FONT_MONO });
  });
  clip(c, S.glowWhite, (x, y, w, h) => {
    c.fillStyle = '#ffffff';
    c.fillRect(x, y, w, h);
  });
  // vending backlight panel: brand header + soft light gradient
  clip(c, S.vend, (x, y, w, h) => {
    const g = c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#dfeaf2');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = '#e65a3f';
    c.fillRect(x, y, w, 70);
    text(c, 'SNACK OVERFLOW', x + w / 2, y + 36, 30, '#fff7ef', { weight: 900, align: 'center', maxW: w - 20 });
  });
}

// ───────────────────────────── custom labels ─────────────────────────────
const labelCache = new Map<string, THREE.Texture>();

/**
 * A small canvas texture for a custom label: 'screen' (title slide), 'exit' (green sign with given
 * text), 'caption' (art caption card, dark text on paper). Cached per (style, text).
 */
export function labelTexture(style: 'screen' | 'exit' | 'caption', text_: string, variant = 0): THREE.Texture | null {
  if (!CAN_PAINT) return null;
  const key = `${style}|${variant}|${text_}`;
  const hit = labelCache.get(key);
  if (hit) return hit;
  const W = style === 'caption' ? 512 : 512;
  const H = style === 'caption' ? 128 : style === 'exit' ? 192 : 288;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const fit = (s: string, maxW: number, maxPx: number, weight: number, font = FONT_SANS): number => {
    let px = maxPx;
    c.font = `${weight} ${px}px ${font}`;
    while (px > 10 && c.measureText(s).width > maxW) {
      px -= 2;
      c.font = `${weight} ${px}px ${font}`;
    }
    return px;
  };
  if (style === 'screen') {
    const bgs = [['#26364d', '#1a2333'], ['#2a7c78', '#1d4f4c'], ['#5a3d6e', '#2b2140']];
    const [a, b] = bgs[variant % bgs.length];
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#ff8a6a';
    c.fillRect(28, H / 2 - 50, 6, 100);
    const px = fit(text_, W - 80, 64, 800);
    text(c, text_, 48, H / 2 - 8, px, '#ffffff', { weight: 800, maxW: W - 80 });
    text(c, 'Parallax & Partners', 48, H / 2 + px * 0.5 + 14, 16, '#9fb3c8', { weight: 600 });
  } else if (style === 'exit') {
    c.fillStyle = '#12a150';
    c.fillRect(0, 0, W, H);
    const px = fit(text_, W - 60, 96, 900);
    text(c, text_, W / 2, H / 2 + 4, px, '#f4fff6', { weight: 900, align: 'center' });
  } else {
    c.fillStyle = '#f6f2ea';
    c.fillRect(0, 0, W, H);
    const px = fit(text_, W - 40, 44, 600, FONT_SERIF);
    text(c, text_, W / 2, H / 2 + 2, px, '#26364d', { weight: 600, align: 'center', font: FONT_SERIF });
  }
  const t = texFromCanvas(cv, true, null, 4);
  labelCache.set(key, t);
  return t;
}
