/**
 * In-world signs: real objects with printed faces. A sign lies in the XY plane facing +Z, inside a box of w × h
 * metres; its size, text and place belong to the level, everything else is look:
 *
 *   memo    letter  printed sheet with a letterhead          legal  page of a yellow pad, handwritten
 *           sticky  sticky note, felt pen                    form   printed form on a clipboard
 *           tiled   poster-size printout taped together from A3 sheets
 *   poster  screen print in a frame: black, oak, walnut, brass, or bare on two clips
 *   label   engraved steel / brass / laminated plastic, vitreous enamel, or painted straight on the wall
 *   arrow   the same plates with a direction arrow (default enamel)
 *   ticket  printed index card
 *   neon    bent glass tubes on a smoked board or straight on the wall ('open'); they light the room in the bake
 *
 * `finish`, `mount` and `tint` (SignDef) choose; without them the choice follows from size and text. Letters are
 * never smaller than on the flat signs these replaced: paper is cut to fit the text, not the other way round.
 *
 * Optional inline directives at the start of `text`:
 *   `[teal]`, `[coral]`, `[green]`, … (see ACCENTS in util.ts) — accent colour (tube, paper, enamel…).
 *   arrow style only: a leading `←` `→` `↑` `↓` `↖` `↗` `↘` `↙` (or `<-` `->`) sets the arrow direction.
 *   ticket style: a first line like `SC-101` is used as the ticket key.
 *
 * A model is a few painted `Sheet`s (they go into one atlas per level) plus geometry; the level merges the signs of
 * a whole floor into a handful of draws (src/game/elements/sign.ts), `makeSign()` builds a single one.
 */
import * as THREE from 'three';
import { Mesher, polyPath, rectPath, type V3 } from '../game/elements/kit';
import { curly } from '../i18n';
import type { SignFinish, SignMount, SignStyle, Vec2 } from '../types';
import { slotMaterial } from './decor/materials';
import { canvas2d, prng, softRectTexture } from './geom';
import { barcode, brandMark, canPen, coffeeRing, type Ctx, grain, hole, paper, pen, penWidth, type Rng, scribble, stamp } from './sign/paint';
import { drawScene, posterScene } from './sign/posters';
import { bend, canStroke, strokeLine } from './sign/strokes';
import { run, type Steps } from '../render/slices';
import { ACCENTS, fitText, FONT_MONO, FONT_SANS, hashString, hexToRgb, mixHex, roundRect, setLetterSpacing, textWidth, toTexture, wrapText } from './util';

const TAU = Math.PI * 2;

export interface SignInput {
  text: string;
  style: SignStyle;
  size: Vec2;
  finish?: SignFinish;
  mount?: SignMount;
  tint?: string;
  /** The same text in every language (English first): the sheet is cut to fit all of them. */
  all?: readonly string[];
}

/** One painted surface. `paint` draws in metres, origin top left, y down. */
export interface Sheet {
  w: number;
  h: number;
  /** Longest side of the painting in pixels, at most. */
  px?: number;
  paint(c: Ctx): void;
}

/** Texture rectangle of a sheet: u0, v0 (bottom left), u1, v1. */
export type SheetUV = readonly [number, number, number, number];

export interface SignModel {
  sheets: Sheet[];
  build(k: Mesher, uv: readonly SheetUV[]): void;
}

// ───────────────────────────── text directives ─────────────────────────────

interface Parsed {
  text: string;
  accent: string | null;
  arrow: number | null; // radians, 0 = pointing right, CCW positive (screen-up = +π/2)
}

const ARROWS: Array<[string, number]> = [
  ['<-', Math.PI], ['->', 0], ['←', Math.PI], ['→', 0], ['↑', Math.PI / 2], ['↓', -Math.PI / 2],
  ['↖', (3 * Math.PI) / 4], ['↗', Math.PI / 4], ['↘', -Math.PI / 4], ['↙', (-3 * Math.PI) / 4],
];

export function parseSign(raw: string, style: SignStyle): Parsed {
  let text = raw.replace(/\r/g, '');
  let accent: string | null = null;
  const m = /^\s*\[([a-z]+)\]\s*/i.exec(text);
  if (m && ACCENTS[m[1].toLowerCase()]) {
    accent = ACCENTS[m[1].toLowerCase()];
    text = text.slice(m[0].length);
  }
  let arrow: number | null = null;
  if (style === 'arrow') {
    const t = text.trim();
    for (const [tok, ang] of ARROWS) {
      if (t.startsWith(tok)) {
        arrow = ang;
        text = t.slice(tok.length).trimStart();
        break;
      }
      if (t.endsWith(tok)) {
        arrow = ang;
        text = t.slice(0, t.length - tok.length).trimEnd();
        break;
      }
    }
    if (arrow === null) arrow = 0;
  }
  // neon is bent from strokes of its own
  return { text: style === 'neon' ? text : curly(text), accent, arrow };
}

// ───────────────────────────── measuring ─────────────────────────────

let scratch: Ctx | null | undefined;
function measureCtx(): Ctx | null {
  if (scratch === undefined) scratch = canvas2d(8, 8)?.ctx ?? null;
  return scratch;
}

/** Pixels per metre at which text sizes are worked out (font hinting makes tiny sizes unreliable). */
const PPM = 720;

interface Block {
  lines: string[];
  /** Font size and line height (m). */
  size: number;
  lead: number;
}

interface Fit { box: [number, number]; font: (px: number) => string; max: number; lead: number; maxLines?: number; tracking?: number }

/** Largest size at which the text fits a box (all in metres). */
function fit(text: string, o: Fit): Block {
  const c = measureCtx();
  if (!c) return { lines: text.split('\n'), size: o.max / 2, lead: (o.max / 2) * o.lead };
  const f = fitText(c, text, o.box[0] * PPM, o.box[1] * PPM, o.font, { maxPx: o.max * PPM, minPx: 4, lineHeight: o.lead, maxLines: o.maxLines, tracking: o.tracking });
  setLetterSpacing(c, 0);
  return { lines: f.lines, size: f.px / PPM, lead: f.lineHeight / PPM };
}

/** Canvas text at a size in metres: fonts below a pixel do not exist, so draw at 100 px and scale. */
function print(c: Ctx, text: string, x: number, y: number, size: number, font: (px: number) => string, align: CanvasTextAlign = 'left', tracking = 0): number {
  c.save();
  c.translate(x, y);
  c.scale(size / 100, size / 100);
  c.font = font(100);
  setLetterSpacing(c, tracking * 100);
  c.textAlign = align;
  c.textBaseline = 'middle';
  const w = c.measureText(text).width;
  c.fillText(text, align === 'center' ? tracking * 50 : 0, 0);
  setLetterSpacing(c, 0);
  c.restore();
  return (w * size) / 100;
}

function widthOf(text: string, size: number, font: (px: number) => string): number {
  const c = measureCtx();
  if (!c) return text.length * size * 0.6;
  c.font = font(100);
  return (textWidth(c, text) * size) / 100;
}

const sans = (weight: number) => (px: number): string => `${weight} ${px}px ${FONT_SANS}`;
const mono = (weight: number) => (px: number): string => `${weight} ${px}px ${FONT_MONO}`;

// ───────────────────────────── geometry helpers ─────────────────────────────

/** Roughness, metalness and strength of the crumple relief of a printed face. */
type Skin = V3;
const PAPER: Skin = [0.86, 0, 1];

/** Sheet of w × h centred at (cx, cy), turned by `turn`, bulging by z(u, v) (u right, v down, 0‥1). */
function sheet(k: Mesher, slot: string, w: number, h: number, uv: SheetUV, skin: Skin, o: { cx?: number; cy?: number; z?: number; turn?: number; bulge?: (u: number, v: number) => number } = {}): void {
  const nx = o.bulge ? 12 : 1, ny = o.bulge ? 10 : 1;
  const g = new THREE.PlaneGeometry(w, h, nx, ny);
  const P = g.getAttribute('position') as THREE.BufferAttribute, U = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    const u = U.getX(i), v = 1 - U.getY(i);
    if (o.bulge) P.setZ(i, o.bulge(u, v));
    U.setXY(i, uv[0] + (uv[2] - uv[0]) * u, uv[3] + (uv[1] - uv[3]) * v);
  }
  if (o.bulge) g.computeVertexNormals();
  k.at([o.cx ?? 0, o.cy ?? 0, o.z ?? 0], [0, 0, o.turn ?? 0], () => k.add(slot, g, { color: skin }));
  g.dispose();
}

/** Soft shadow behind something that stands off the wall. */
function shadow(k: Mesher, w: number, h: number, soft: number, o: { cx?: number; cy?: number; turn?: number; z?: number } = {}): void {
  k.at([(o.cx ?? 0) + soft * 0.1, (o.cy ?? 0) - soft * 0.35, o.z ?? 0.0006], [0, 0, o.turn ?? 0], () => {
    // the picture is a soft rectangle whose core is 55 % of it: nine-slice so that the penumbra has one width
    const xs = [-w / 2 - soft, -w / 2 + soft, w / 2 - soft, w / 2 + soft], ys = [-h / 2 - soft, -h / 2 + soft, h / 2 - soft, h / 2 + soft];
    const t = [0, 0.45, 0.55, 1];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const x0 = xs[i], x1 = xs[i + 1], y0 = ys[j], y1 = ys[j + 1];
      if (x1 <= x0 || y1 <= y0) continue;
      k.quad('sign:shadow', x1 - x0, y1 - y0, [(x0 + x1) / 2, (y0 + y1) / 2, 0], { uv: [t[i], t[j], t[i + 1], t[j + 1]] });
    }
  });
}

function pushPin(k: Mesher, x: number, y: number, z: number, color: string): void {
  k.at([x, y, z], [0.22, 0.12, 0], () => {
    // these sheets are three times the size of real ones, their pins twice
    const S = 1.8, big = (p: Array<[number, number]>): Array<[number, number]> => p.map(([r, h]) => [r * S, h * S]);
    k.lathe('chrome', [[0.0011, -0.006], [0.0011, 0.006]], { seg: 6, color: '#e8ecef' });
    k.lathe('gloss', big([[0.0085, 0.004], [0.0088, 0.0062], [0.0054, 0.0085], [0.0045, 0.0145], [0.0062, 0.0182], [0.0072, 0.0195], [0.0066, 0.0222], [0.003, 0.0236], [0, 0.0238]]), { seg: 14, color, smooth: true });
  });
}

function magnet(k: Mesher, x: number, y: number, z: number, color: string): void {
  k.at([x, y, z], null, () => k.lathe('gloss', [[0.0165, 0], [0.0165, 0.006], [0.0135, 0.0085], [0.004, 0.0078], [0, 0.0076]], { seg: 20, color, bevel: 0.0045 }));
}

/** Strip of masking tape with torn ends. */
function tape(k: Mesher, x: number, y: number, z: number, len: number, wide: number, turn: number, r: Rng, color = '#e6d7a8'): void {
  const pts: Array<[number, number]> = [];
  const n = 5;
  for (let i = 0; i <= n; i++) pts.push([len / 2 + (r() - 0.5) * wide * 0.22, -wide / 2 + (wide * i) / n]);
  for (let i = n; i >= 0; i--) pts.push([-len / 2 + (r() - 0.5) * wide * 0.22, -wide / 2 + (wide * i) / n]);
  k.at([x, y, z], [0, 0, turn], () => k.prism('paper', polyPath(pts), 0, 0.0007, { edge: 0.0003, color: mixHex(color, '#ffffff', r() * 0.12), back: false }));
}

/** Spring clip hanging from a nail, jaws at (x, y). */
function bulldog(k: Mesher, x: number, y: number, z: number, w = 0.05): void {
  k.at([x, y, z], null, () => {
    k.side('metal', [[0, -0.011], [0.0025, -0.012], [0.008, 0.004], [0.0125, 0.012], [0.0115, 0.014], [0.0015, 0.012], [0, 0.008]], -w / 2, w / 2, { edge: 0.0006, color: '#2a2e33' });
    k.tube('chrome', [[-w * 0.2, 0.011, 0.006], [-w * 0.24, 0.026, 0.004], [0, 0.036, 0.0025], [w * 0.24, 0.026, 0.004], [w * 0.2, 0.011, 0.006]], 0.0013, { seg: 6, color: '#dfe3e7' });
    k.lathe('metal', [[0.0035, -0.002], [0.0035, 0.007], [0.0055, 0.008], [0.0055, 0.0095], [0, 0.0098]], { seg: 10, color: '#b9bfc5' });
  });
}

const wrapTurn = (r: Rng, w: number, h: number, W: number, H: number, max = 0.022): number => {
  // as far as the corners stay inside the sign's box
  const free = Math.min((W - w) / Math.max(h, 0.01), (H - h) / Math.max(w, 0.01));
  return (r() - 0.5) * 2 * Math.min(max, Math.max(0.004, free));
};

// ───────────────────────────── memo ─────────────────────────────

const PAPERS: Record<string, string> = {
  [ACCENTS.pink]: '#ffc2d6', [ACCENTS.coral]: '#ffb9a0', [ACCENTS.teal]: '#a9e4da', [ACCENTS.cyan]: '#b4e6f7', [ACCENTS.green]: '#c9eda8',
  [ACCENTS.lime]: '#dcf29c', [ACCENTS.blue]: '#bccffa', [ACCENTS.purple]: '#d5c4f7', [ACCENTS.amber]: '#ffd083', [ACCENTS.red]: '#ffb0ac',
};

const DEPARTMENTS: Array<[RegExp, string]> = [
  [/complian|audit/i, 'COMPLIANCE · 컴플라이언스팀'], [/secur|laser/i, 'SECURITY · 보안팀'], [/^IT |mainframe|firewall/i, 'IT · 정보시스템팀'],
  [/financ|budget/i, 'FINANCE · 재무팀'], [/legal/i, 'LEGAL · 법무팀'], [/onboard|welcome|laptop/i, 'PEOPLE & CULTURE · 인사팀'], [/shipping|freight|MVP/i, 'LOGISTICS · 물류팀'],
];

function memoFinish(p: Parsed, english: string, w: number, h: number, seed: number): SignFinish {
  if (w >= 2.05 || w * h > 2.9) return 'tiled';
  if (w < 0.85 || h < 0.45) return 'sticky';
  if (/^(FROM|RE|MEMO|.*(POLICY|NOTICE|UPDATE|GUIDE|KPI|ACCESS))/.test(english)) return 'letter';
  if (/(^|\n)\s*(\d\.|·|•)|: ?(BLOCKED|CLEAR)|SHEET/.test(english)) return 'form';
  return p.accent ? (['letter', 'sticky'] as const)[seed % 2] : (['legal', 'sticky', 'letter', 'legal'] as const)[seed % 4];
}

interface MemoText {
  lines: string[];
  /** So many lines from the top are the heading. */
  heading: number;
  /** Index of the line that is a signature, or −1. */
  sign: number;
  size: number;
  lead: number;
  width: number;
}

/** Old flat memo: what size its letters had. */
function memoReference(text: string, w: number, h: number): Block {
  const m = Math.min(w, h) * 0.07;
  const pw = w - m * 2, ph = h - m * 2, pad = Math.min(pw, ph) * 0.11;
  return fit(text, { box: [pw - pad * 2, ph - pad * 2.1], font: sans(600), max: ph * 0.3, lead: 1.22 });
}

function memoModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const r = prng(seed);
  const texts = (o.all ?? [o.text]).map((t) => parseSign(t, 'memo').text);
  const english = texts[0];
  const finish = (['letter', 'legal', 'sticky', 'form', 'tiled'] as SignFinish[]).includes(o.finish!) ? o.finish! : memoFinish(p, english, w, h, seed);
  const byHand = finish === 'legal' || finish === 'sticky';
  const first = english.split('\n')[0];
  const heading = english.split('\n').length > 1 && first.length <= 28 && (first === first.toUpperCase() || /[:!?]$/.test(first));

  const compose = (text: string): MemoText => {
    const ref = memoReference(text, w, h);
    const hand = byHand && canPen(text);
    const paras = text.split('\n');
    // width of a line at size 1 (pen letters are measured in cap heights)
    const unit = (l: string, head: boolean): number => (hand ? penWidth(l.trim()) * 0.735 : widthOf(l.trim(), 1, sans(head ? 800 : 600)));
    // keep the author's line breaks whenever that costs no size: the sheet may use what the old margins wasted
    const widest = Math.max(...paras.map((l, i) => unit(l, heading && i === 0)));
    const whole = Math.min((w * 0.985) / (widest + 0.8), (h * 0.985) / (paras.length * 1.22 + 0.7));
    let size = ref.size;
    let lines = paras;
    let head = heading ? 1 : 0;
    if (whole >= ref.size * 0.985) size = Math.min(whole, ref.size * 1.12);
    else {
      const c = measureCtx();
      if (c) {
        c.font = sans(600)(ref.size * PPM);
        // lines have to be broken anyway: let sentences run on instead of leaving orphans at the old breaks
        const flow = paras.reduce<string[]>((out, l, i) => {
          const prev = out[out.length - 1];
          const joins = i > 1 && !/^\s*[A-Z]/.test(l) && prev.trim() !== '' && l.trim() !== '' && !/[.!?:;)”"]\s*$/.test(prev) && !/^\s*([·•(—“"]|\d+[.)])/.test(l);
          if (joins) out[out.length - 1] = `${prev.trimEnd()} ${l.trim()}`;
          else out.push(l);
          return out;
        }, []);
        const parts = flow.map((l) => wrapText(c, l, (w - Math.min(w, h) * 0.14 - Math.min(w, h) * 0.19) * PPM + 0.5));
        lines = parts.flat();
        if (heading) head = parts[0].length;
      }
    }
    const width = Math.max(...lines.map((l, i) => unit(l, i < head) * size));
    return { lines, heading: head, sign: lines.findIndex((l) => /^\s*—/.test(l)), size, lead: size * 1.22, width: Math.min(width, w * 0.96) };
  };
  const all = texts.map(compose);
  const mine = all[Math.max(0, (o.all ?? [o.text]).indexOf(o.text))] ?? all[0];
  const size = Math.max(...all.map((t) => t.size));
  const blockW = Math.max(...all.map((t) => t.width));
  const blockH = Math.max(...all.map((t) => t.lines.length * t.lead));

  // cut the paper to the text
  const M = { letter: [1.15, 0.75, 0.8, 1.9], legal: [0.9, 0.9, 0.6, 1.0], sticky: [0.95, 0.95, 0.85, 0.75], form: [1.2, 0.8, 0.7, 1.7], tiled: [1.0, 1.0, 0.8, 0.8], black: [0, 0, 0, 0] }[finish as 'letter'] ?? [1, 1, 0.8, 0.8];
  const squeeze = (want: number, room: number): number => Math.max(0, Math.min(want, room));
  const [ml0, mr0, mb0, mt0] = M.map((x) => x * size);
  const freeW = w * 0.985 - blockW, freeH = h * 0.985 - blockH - (finish === 'form' ? size * 0.5 : 0);
  const ml = squeeze(ml0, (freeW * ml0) / (ml0 + mr0)), mr = squeeze(mr0, (freeW * mr0) / (ml0 + mr0));
  const mt = squeeze(mt0, (freeH * mt0) / (mt0 + mb0)), mb = squeeze(mb0, (freeH * mb0) / (mt0 + mb0));
  let W = blockW + ml + mr, H = blockH + mt + mb;
  if (finish === 'sticky') { // notes are squarish
    const s = Math.min(Math.max(W, H) * 0.82, w * 0.985, h * 0.985);
    W = Math.max(W, s);
    H = Math.max(H, s);
  }
  const x0 = ml + (W - blockW - ml - mr) / 2;
  const top = mt + (H - blockH - mt - mb) / 2;
  const tint = o.tint ?? (p.accent ? PAPERS[p.accent] ?? mixHex(p.accent, '#ffffff', 0.6) : { letter: '#fbe58c', legal: '#fbee9e', sticky: '#ffdc45', form: '#f8f3e4', tiled: '#f6e08a' }[finish as 'letter'] ?? '#fbe58c');

  const write = (c: Ctx, color: string): void => {
    const rr = prng(seed ^ 0x77);
    const t = mine;
    const hand = byHand && canPen(t.lines.join(' '));
    const cap = t.size * 0.735;
    let y = top + (blockH - t.lines.length * t.lead) / 2 + t.lead / 2;
    t.lines.forEach((raw, i) => {
      const line = raw.trim();
      const head = i < t.heading;
      const signature = i === t.sign;
      // indents typed with spaces stay
      const indent = /^\s+/.test(raw) ? t.size * 0.8 : 0;
      if (hand || (signature && canPen(line))) {
        const k = signature && !hand ? cap * 1.06 : cap;
        const lw = penWidth(line) * k;
        const x = signature ? x0 + blockW - lw - t.size * 0.2 : x0 + indent;
        pen(c, line, x, y + k * 0.5, k, { color: signature && !hand ? '#20338f' : head && finish === 'legal' ? '#b3261e' : color, weight: finish === 'sticky' ? 0.15 : head ? 0.145 : 0.12, slant: signature ? 0.2 : 0.07, rnd: rr });
        if (head && i === t.heading - 1) {
          const u = y + k * 0.86;
          scribble(c, [[x - t.size * 0.1, u + (rr() - 0.5) * 0.004], [x + lw + t.size * 0.15, u - t.size * 0.05]], t.size * 0.06, finish === 'legal' ? '#b3261e' : color, rr, t.size * 0.03);
        }
        if (signature) scribble(c, [[x + lw * 0.2, y + k * 0.95], [x + lw * 1.02, y + k * 0.72], [x + lw * 0.7, y + k * 1.05]], t.size * 0.035, '#20338f', rr, t.size * 0.03);
      } else {
        c.fillStyle = color;
        print(c, line, x0 + indent, y, t.size, sans(head ? 800 : 600));
      }
      y += t.lead;
    });
  };

  const dept = DEPARTMENTS.find(([re]) => re.test(english))?.[1] ?? 'FACILITIES · 시설관리팀';
  const paint = (c: Ctx): void => {
    const rr = prng(seed ^ 0x1234);
    if (finish === 'letter' || finish === 'tiled') {
      paper(c, W, H, tint, rr, { folds: finish === 'letter' ? 2 : 0, age: 0.6 });
      const hh = Math.min(top * 0.62, size * 0.95);
      if (finish === 'letter' && hh > size * 0.38) {
        // letterhead; the number at the right end needs its room
        c.fillStyle = '#1f2a33';
        brandMark(c, x0 + hh * 0.36, top * 0.42, hh * 0.72, '#1f2a33');
        print(c, dept, x0 + hh * 0.95, top * 0.43, Math.min(hh * 0.46, (blockW * 0.72) / (dept.length * 0.62), Math.max(blockW * 0.4, blockW - hh * 2.7) / (dept.length * 0.74)), sans(800), 'left', 0.05);
        print(c, `No. ${100 + (seed % 899)}`, x0 + blockW, top * 0.43, hh * 0.34, mono(600), 'right');
        c.fillStyle = '#c8452f';
        c.fillRect(x0, top * 0.8, blockW, Math.max(0.0016, size * 0.035));
      }
      write(c, '#22262b');
      if (seed % 3 === 0 && finish === 'letter') coffeeRing(c, W * (0.78 + 0.1 * rr()), H * (0.8 + 0.08 * rr()), 0.042, rr);
      if (finish === 'tiled') { // registration marks and page numbers of the plotter that made it
        c.strokeStyle = 'rgba(30,34,40,0.55)';
        c.lineWidth = 0.0012;
        for (const [a, b] of [[0.018, 0.018], [W - 0.018, 0.018], [0.018, H - 0.018], [W - 0.018, H - 0.018]]) { c.beginPath(); c.moveTo(a - 0.009, b); c.lineTo(a + 0.009, b); c.moveTo(a, b - 0.009); c.lineTo(a, b + 0.009); c.stroke(); }
      }
    } else if (finish === 'legal') {
      paper(c, W, H, tint, rr, { age: 0.8 });
      const step = mine.lead;
      c.fillStyle = 'rgba(70,120,190,0.42)';
      const y1 = top + (blockH - mine.lines.length * step) / 2 + step * 0.92;
      for (let y = y1 - Math.floor((y1 - size * 0.8) / step) * step; y < H - 0.006; y += step) c.fillRect(0, y, W, 0.0016);
      c.fillStyle = 'rgba(205,70,70,0.55)';
      for (const d of [0, 0.006]) c.fillRect(Math.max(0.012, x0 - size * 0.42) - d, 0, 0.0016, H);
      // remains of the binding along the torn edge
      c.fillStyle = '#8a2f2a';
      c.fillRect(0, 0, W, Math.min(0.02, top * 0.3));
      c.fillStyle = 'rgba(255,255,255,0.35)';
      for (let x = 0.006; x < W; x += 0.013) c.fillRect(x, Math.min(0.02, top * 0.3) - 0.0012, 0.007, 0.0012);
      write(c, '#1d2b6b');
    } else if (finish === 'sticky') {
      paper(c, W, H, tint, rr, { age: 0.15 });
      c.fillStyle = 'rgba(120,90,0,0.10)';
      c.fillRect(0, 0, W, H * 0.13);
      write(c, '#23252b');
    } else {
      // form
      paper(c, W, H, tint, rr, { age: 0.4 });
      const hh = Math.min(top * 0.58, size);
      c.strokeStyle = c.fillStyle = '#2f3a42';
      c.lineWidth = 0.0016;
      c.strokeRect(0.014, 0.014, W - 0.028, H - 0.028);
      if (hh > size * 0.4) {
        c.fillStyle = '#ffd84d';
        c.fillRect(0.0155, 0.0155, W - 0.031, hh);
        c.fillStyle = '#22262b';
        c.fillRect(0.0148, 0.0148 + hh, W - 0.0296, 0.0016);
        print(c, dept, 0.028, 0.0155 + hh / 2, Math.min(hh * 0.5, ((W - 0.06) * 0.68) / (dept.length * 0.66), Math.max(W * 0.4, W - 0.056 - hh * 2.5) / (dept.length * 0.74)), sans(800), 'left', 0.04);
        print(c, `FORM ${20 + (seed % 70)}-B`, W - 0.028, 0.0155 + hh / 2, hh * 0.42, mono(700), 'right');
      }
      write(c, '#22262b');
      // stamped where the text leaves room for it, or not at all
      const sh = size * 0.8, sy = H - size * 0.85;
      const end = Math.max(...mine.lines.map((l, i) => {
        const y = top + (blockH - mine.lines.length * mine.lead) / 2 + (i + 0.5) * mine.lead;
        return y + size * 0.5 > sy - sh * 0.85 ? x0 + widthOf(l.trimEnd(), size, sans(i < mine.heading ? 800 : 600)) : 0;
      }));
      for (const word of seed % 2 ? ['FILED', 'PP'] : ['PP']) {
        const half = widthOf(word, sh * 0.62, sans(900)) / 2 + sh * 0.35, sx = W - Math.max(size * 1.5, half + 0.024);
        if (sx - half < end + size * 0.15) continue;
        stamp(c, word, sx, sy, sh, -0.16, 'rgba(178,44,40,0.5)', FONT_SANS);
        break;
      }
    }
  };

  const turn = finish === 'form' || finish === 'tiled' ? 0 : wrapTurn(r, W, H, w, h);
  const cy = finish === 'form' ? -Math.min(size * 0.2, (h - H) / 2) : 0;
  const lift = Math.min(0.026, Math.min(W, H) * 0.05);
  const slack = (r() - 0.5) * 0.5;
  const mount = o.mount ?? ({ letter: seed % 3 === 1 ? 'tape' : 'pin', legal: 'pin', sticky: 'none', form: 'clip', tiled: 'tape' } as Record<string, SignMount>)[finish];
  return {
    sheets: [{ w: W, h: H, paint }],
    build(k, [uv]) {
      const rr = prng(seed ^ 0x99);
      const pinColor = ['#d8382f', '#2f6fd8', '#2a9d6a', '#f2b22e'][seed % 4];
      if (finish === 'form') {
        // a pressed board (dark and neutral: light trapped behind a brown one comes out red), a big spring clip, a nail
        const bw = W + 0.036, bh = H + 0.075;
        shadow(k, bw, bh, 0.03, { cy: cy + 0.0175 });
        k.at([0, cy + 0.0175, 0], null, () => {
          k.prism('paint', rectPath(bw, bh, 0.016), 0.003, 0.0075, { edge: 0.0012, color: '#3f3b36', turn: true });
          k.prism('metal', rectPath(0.15, 0.03, 0.006, 0, bh / 2 - 0.016), 0.0075, 0.013, { edge: 0.002, color: '#cfd5da', back: false });
          k.at([0, bh / 2 - 0.007, 0.016], [0, Math.PI / 2, 0], () => k.lathe('metal', [[0.0065, -0.055], [0.0065, 0.055]], { seg: 12, color: '#dfe4e8' }));
          k.box('metal', [0.1, 0.0035, 0.026], [0, bh / 2 + 0.008, 0.02], { r: 0.0012, color: '#cfd5da', rot: [0.5, 0, 0] });
        });
        sheet(k, 'sign:face', W, H, uv, [0.86, 0, 0.55], { cy, z: 0.0086, bulge: (u, v) => 0.0006 + lift * 0.5 * Math.max(0, v - 0.72) ** 1.6 * (0.6 + 0.8 * u) * 4 });
        return;
      }
      if (finish === 'tiled') {
        const nx = Math.max(2, Math.round(W / 0.46)), ny = Math.max(2, Math.round(H / 0.46));
        shadow(k, W, H, 0.022);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const a = [i / nx, j / ny, (i + 1) / nx, (j + 1) / ny];
          const s: SheetUV = [uv[0] + (uv[2] - uv[0]) * a[0], uv[3] + (uv[1] - uv[3]) * a[3], uv[0] + (uv[2] - uv[0]) * a[2], uv[3] + (uv[1] - uv[3]) * a[1]];
          const dz = 0.0012 + ((i + j) % 2) * 0.0012;
          const [c0, c1, c2] = [rr() * 0.004, rr() * 0.004, rr() * 0.003];
          sheet(k, 'sign:face', W / nx + 0.004, H / ny + 0.004, s, [0.84, 0, 0.7], {
            cx: -W / 2 + (W * (i + 0.5)) / nx + (rr() - 0.5) * 0.003, cy: H / 2 - (H * (j + 0.5)) / ny + (rr() - 0.5) * 0.003, z: dz, turn: (rr() - 0.5) * 0.006,
            bulge: (u, v) => c0 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + c1 * u * v * v + c2 * (1 - u) * v * v,
          });
        }
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
          const x = -W / 2 + (W * i) / nx, y = H / 2 - (H * j) / ny;
          const edge = i === 0 || i === nx || j === 0 || j === ny;
          if (!edge && rr() < 0.25) continue;
          tape(k, x, y, 0.0068, 0.075 + rr() * 0.03, 0.024, edge ? (i === 0 || i === nx ? (j === 0 || j === ny ? (i === 0) === (j === 0) ? 0.785 : -0.785 : 0) : Math.PI / 2) + (rr() - 0.5) * 0.2 : (rr() < 0.5 ? 0 : Math.PI / 2) + (rr() - 0.5) * 0.14, rr);
        }
        return;
      }
      if (finish === 'sticky') {
        shadow(k, W * 0.97, H * 0.97, 0.022 + lift * 0.4, { turn, cy: -lift * 0.35 });
        sheet(k, 'sign:face', W, H, uv, [0.8, 0, 0.35], { turn, z: 0.0018, bulge: (u, v) => lift * 1.25 * v ** 2.4 * (0.75 + 0.5 * (slack > 0 ? u : 1 - u)) });
        return;
      }
      const taped = mount === 'tape';
      shadow(k, W * 0.98, H * 0.98, taped ? 0.014 : 0.024, { turn, cy: taped ? 0 : -lift * 0.3 });
      sheet(k, 'sign:face', W, H, uv, PAPER, {
        turn, z: 0.0022,
        bulge: taped
          ? (u, v) => 0.006 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) + 0.0012 * Math.sin(u * 9 + slack * 5)
          : (u, v) => lift * Math.max(0, Math.abs(2 * u - 1) - 0.15) ** 1.8 * (0.12 + v ** 1.6) + 0.004 * Math.sin(Math.PI * v) + 0.006 * v * (0.5 + slack),
      });
      const at = (x: number, y: number): [number, number] => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
      if (taped) {
        for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
          const [x, y] = at(sx * (W / 2 - 0.006), sy * (H / 2 - 0.006));
          tape(k, x, y, 0.0048, 0.085, 0.026, turn + sx * sy * -0.785 + (rr() - 0.5) * 0.25, rr);
        }
      } else if (mount === 'magnet' || mount === 'pin') {
        const spots: Array<[number, number]> = W > 0.95 ? [[-W * 0.42, H / 2 - 0.022], [W * 0.42, H / 2 - 0.022]] : [[(rr() - 0.5) * 0.06, H / 2 - 0.022]];
        for (const s of spots) {
          const [x, y] = at(...s);
          if (mount === 'pin') pushPin(k, x, y, 0.0048, pinColor);
          else magnet(k, x, y, 0.0045, pinColor);
        }
      } else if (mount === 'clip') {
        for (const s of W > 0.95 ? [-0.3, 0.3] : [0]) { const [x, y] = at(W * s, H / 2 - 0.004); bulldog(k, x, y, 0.0035); }
      }
    },
  };
}

// ───────────────────────────── poster ─────────────────────────────

function posterModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const english = parseSign(o.all?.[0] ?? o.text, 'poster').text;
  const scene = posterScene(english, seed);
  const s = Math.min(w, h);
  const finish = (['black', 'oak', 'walnut', 'brass', 'bare'] as SignFinish[]).includes(o.finish!) ? o.finish! : (['oak', 'black', 'walnut', 'brass'] as const)[seed % 4];
  const bare = finish === 'bare';
  const fw = bare ? 0 : Math.max(0.02, Math.min(0.055, s * 0.032));
  const lap = fw * 0.72; // how much of the sheet the frame covers
  // caption: at least as big as it always was
  const m = s * 0.07;
  const [title, ...rest] = p.text.split('\n');
  const body = rest.join('\n').trim();
  const caps = /^[\x20-\x7e\u2019]*$/.test(title) ? title.toUpperCase() : title;
  const artH = m + h * 0.55 + m * 0.35;
  const avail = h - m * 0.9 - (m + h * 0.55 + m * 0.75);
  const titleH = body ? avail * 0.52 : avail * 0.85;
  const T = fit(caps, { box: [(w - 2 * m) * 0.98, titleH], font: sans(900), max: h * 0.12, lead: 1.06, maxLines: 3, tracking: 0.02 });
  const B = body ? fit(body, { box: [(w - 2 * m) * 0.96, avail - titleH - m * 0.1], font: sans(500), max: Math.min(h * 0.05, w * 0.08), lead: 1.26 }) : null;
  const field = o.tint ?? scene.palette.field;
  const ink = o.tint ? (lum(o.tint) > 0.45 ? '#1f2430' : '#f7ecd2') : scene.palette.ink;
  const accent = p.accent ?? scene.palette.accent;

  const paint = (c: Ctx): void => {
    const r = prng(seed ^ 0x5151);
    c.fillStyle = field;
    c.fillRect(0, 0, w, h);
    drawScene(c, scene, w, artH, r);
    c.fillStyle = accent;
    c.fillRect(0, artH, w, s * 0.012);
    c.fillStyle = ink;
    const ty0 = m + h * 0.55 + m * 0.75;
    let y = ty0 + titleH / 2 - ((T.lines.length - 1) * T.lead) / 2 + s * 0.006;
    for (const line of T.lines) { print(c, line, w / 2, y, T.size, sans(900), 'center', 0.02); y += T.lead; }
    if (B) {
      y = ty0 + titleH + m * 0.1 + (avail - titleH - m * 0.1) / 2 - ((B.lines.length - 1) * B.lead) / 2;
      for (const line of B.lines) { print(c, line, w / 2, y, B.size, sans(500), 'center'); y += B.lead; }
    }
    const f = Math.min(s * 0.024, m * 0.42);
    brandMark(c, w / 2 - f * 7.6, h - lap - m * 0.36, f * 1.05, accent);
    c.fillStyle = accent;
    print(c, 'PARALLAX & PARTNERS', w / 2 + f * 0.6, h - lap - m * 0.36, f * 0.82, sans(800), 'center', 0.22);
    grain(c, 0, 0, w, h, 0.03);
    if (bare) paperWear(c, w, h);
  };
  return {
    sheets: [{ w, h, px: 1280, paint }],
    build(k, [uv]) {
      if (bare) {
        shadow(k, w * 0.99, h * 0.99, 0.026, { cy: -0.006 });
        sheet(k, 'sign:face', w, h, uv, [0.62, 0, 0.35], { z: 0.003, bulge: (u, v) => 0.022 * v ** 1.8 * (0.35 + Math.abs(2 * u - 1) ** 1.6) });
        for (const x of w > 0.9 ? [-0.38, 0.38] : [0]) bulldog(k, x * w, h / 2 - 0.004, 0.004, 0.06);
        return;
      }
      const slot = finish === 'black' ? 'paint' : finish === 'brass' ? 'brass' : finish;
      const color = { black: '#15171a', oak: '#f0dcc0', walnut: '#b98f6c', brass: '#dcb163' }[finish as 'black'];
      shadow(k, w, h, 0.05, { cy: -0.012 });
      const D = Math.min(0.03, fw * 0.75);
      k.frame(slot, w, h, finish === 'brass'
        ? [[0, 0], [0, D - 0.002], [0.002, D], [fw * 0.5, D], [fw * 0.5 + 0.002, D - 0.002], [fw * 0.5 + 0.002, 0.007]]
        : [[0, 0], [0, D - 0.004], [0.004, D], [fw * 0.62, D], [fw * 0.7, D - 0.004], [fw * 0.94, D - 0.008], [fw, D - 0.011], [fw, 0.007]], { color, bevel: 0.0062 });
      sheet(k, 'sign:face', w, h, uv, [0.55, 0, 0.12], { z: 0.0075 });
      // glazing: a clear pane whose reflections are the only thing to see of it
      k.quad('sign:glazing', w - fw * 1.6, h - fw * 1.6, [0, 0, 0.0115], { color: '#0c1214' });
    },
  };
}

function paperWear(c: Ctx, w: number, h: number): void {
  c.strokeStyle = 'rgba(255,255,255,0.35)';
  c.lineWidth = 0.0016;
  c.strokeRect(0.001, 0.001, w - 0.002, h - 0.002);
  for (const f of [0.5]) {
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.fillRect(0, h * f, w, 0.0015);
    c.fillRect(w * f, 0, 0.0015, h);
  }
}

function lum(css: string): number {
  const [r, g, b] = hexToRgb(css);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// ───────────────────────────── plates: labels and arrows ─────────────────────────────

type Draw = (c: Ctx, ink: string, second: string) => void;

function plateModel(o: SignInput, p: Parsed, seed: number, fallback: SignFinish, draw: Draw, screws: Array<[number, number]>, sr: number): SignModel {
  const [w, h] = o.size;
  const s = Math.min(w, h);
  const finish = (['steel', 'brass', 'enamel', 'plastic', 'painted'] as SignFinish[]).includes(o.finish!) ? o.finish! : fallback;
  const tint = o.tint ?? (p.accent ? mixHex(p.accent, '#0c1418', finish === 'painted' ? 0.1 : 0.42) : null);
  const R = Math.min(s * (finish === 'enamel' ? 0.14 : 0.05), 0.03);
  const put = (c: Ctx, sheetInk: string, second: string): void => draw(c, sheetInk, second);
  if (finish === 'painted') {
    const ink = o.tint ?? p.accent ?? '#1f2b33';
    return {
      sheets: [{
        w, h,
        paint: (c) => {
          put(c, ink, ink);
          // brush and stencil leave gaps, the wall shows through
          c.globalCompositeOperation = 'destination-out';
          grain(c, 0, 0, w, h, 0.34);
          const r = prng(seed);
          for (let i = 0; i < 40 * w; i++) { c.globalAlpha = 0.35 * r(); c.beginPath(); c.arc(r() * w, r() * h, 0.002 + 0.006 * r() * r(), 0, TAU); c.fill(); }
        },
      }],
      build(k, [uv]) { sheet(k, 'sign:ink', w, h, uv, [0.72, 0, 0], { z: 0.0016 }); },
    };
  }
  if (finish === 'enamel') {
    const base = tint ?? '#17465a';
    const light = lum(base) > 0.55;
    const ink = light ? '#17232b' : '#fbf7ea', second = light ? '#c23b2c' : '#ffd54a';
    return {
      sheets: [{
        w, h,
        paint: (c) => {
          c.fillStyle = base;
          c.fillRect(0, 0, w, h);
          c.fillStyle = c.createLinearGradient(0, 0, 0, h);
          (c.fillStyle as CanvasGradient).addColorStop(0, 'rgba(255,255,255,0.10)');
          (c.fillStyle as CanvasGradient).addColorStop(1, 'rgba(0,0,0,0.16)');
          c.fillRect(0, 0, w, h);
          c.strokeStyle = ink;
          c.lineWidth = Math.max(0.002, s * 0.022);
          roundRect(c, s * 0.055, s * 0.055, w - s * 0.11, h - s * 0.11, R * 0.8);
          c.stroke();
          put(c, ink, second);
          // chips down to the iron, rust round the screws
          const r = prng(seed ^ 0xe);
          for (let i = 0; i < 5; i++) {
            const side = Math.floor(r() * 4), t = r();
            const x = side < 2 ? t * w : side === 2 ? 0 : w, y = side < 2 ? (side ? h : 0) : t * h;
            c.fillStyle = '#2b2320';
            c.beginPath();
            c.ellipse(x, y, 0.004 + r() * 0.009, 0.003 + r() * 0.006, r() * 3, 0, TAU);
            c.fill();
          }
          for (const [x, y] of screws) {
            const g = c.createRadialGradient(x, y, sr * 0.6, x, y, sr * 2.1);
            g.addColorStop(0, 'rgba(30,16,8,0.55)');
            g.addColorStop(1, 'rgba(90,48,20,0)');
            c.fillStyle = g;
            c.fillRect(x - sr * 2.2, y - sr * 2.2, sr * 4.4, sr * 4.4);
          }
        },
      }],
      build(k, [uv]) {
        shadow(k, w, h, 0.02);
        k.prism('gloss', rectPath(w, h, R), 0.002, 0.0075, { edge: 0.0035, edgeBack: 0, color: base, back: false, front: false, bevel: 0.006 });
        plateFace(k, w, h, R, 0.0035, uv, 0.0076, [0.14, 0, 0.05]);
        bolts(k, w, h, screws, sr, 0.0072, '#c9ced3');
      },
    };
  }
  const look = {
    steel: { slot: 'metal', color: tint ? mixHex('#c6cdd3', tint, 0.35) : '#c6cdd3', ink: '#0e1114', deep: 0.004 },
    brass: { slot: 'brass', color: tint ?? '#cdb88f', ink: '#2a1a0c', deep: 0.004 }, // paler than one expects: warm light does the rest
    plastic: { slot: 'plastic', color: tint ?? ['#1d2226', '#7a1f1f', '#173a4a'][seed % 3], ink: '#f4f1e8', deep: 0.003 },
  }[finish as 'steel'];
  return {
    sheets: [{
      w, h,
      paint: (c) => {
        // engraving: the lower lip of every cut catches the light
        // (thin and faint: seen from afar it averages with the ink and would wash the letters out)
        const off = Math.max(0.0006, s * 0.004);
        c.save();
        c.translate(off, off);
        const lip = finish === 'plastic' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.22)';
        put(c, lip, lip);
        c.restore();
        put(c, look.ink, look.ink);
        c.strokeStyle = look.ink;
        c.globalAlpha = 0.75;
        c.lineWidth = Math.max(0.0012, s * 0.011);
        if (s > 0.16) {
          roundRect(c, s * 0.05, s * 0.05, w - s * 0.1, h - s * 0.1, R * 0.7);
          c.stroke();
        }
        c.globalAlpha = 1;
      },
    }],
    build(k, [uv]) {
      shadow(k, w, h, 0.013);
      k.prism(look.slot, rectPath(w, h, R), 0.0005, 0.0005 + look.deep, { edge: 0.0014, edgeBack: 0, color: look.color, back: false });
      sheet(k, 'sign:ink', w, h, uv, [finish === 'plastic' ? 0.5 : 0.62, 0, 0], { z: look.deep + 0.0009 });
      bolts(k, w, h, screws, sr, look.deep, finish === 'brass' ? '#f0cc86' : '#eef1f4', finish === 'brass' ? 'brass' : 'metal');
    },
  };
}

/** Printed front of a plate with round corners (uv = position). */
function plateFace(k: Mesher, w: number, h: number, r: number, inset: number, uv: SheetUV, z: number, skin: Skin): void {
  const path = rectPath(w, h, r);
  const pts = path.map((q) => new THREE.Vector2(q.x + q.mx * inset, q.y + q.my * inset));
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts));
  const P = g.getAttribute('position'), U = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) U.setXY(i, uv[0] + (uv[2] - uv[0]) * (P.getX(i) / w + 0.5), uv[1] + (uv[3] - uv[1]) * (P.getY(i) / h + 0.5));
  k.at([0, 0, z], null, () => k.add('sign:face', g, { color: skin }));
  g.dispose();
}

function bolts(k: Mesher, w: number, h: number, screws: Array<[number, number]>, sr: number, z: number, color: string, slot = 'metal'): void {
  for (const [x, y] of screws) {
    k.at([x - w / 2, h / 2 - y, z], [0, 0, x * 7.3], () => {
      k.lathe(slot, [[sr, 0], [sr * 0.94, sr * 0.2], [sr * 0.6, sr * 0.36], [0, sr * 0.42]], { seg: 14, color, smooth: true });
      k.box('paint', [sr * 1.5, sr * 0.2, sr * 0.1], [0, 0, sr * 0.38], { r: 0, color: '#1a1d20' });
    });
  }
}

function labelModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const s = Math.min(w, h);
  const sr0 = s * 0.07, inset = s * 0.16;
  const four = w <= h * 2.2;
  const screws: Array<[number, number]> = four ? [[inset, inset], [w - inset, inset], [inset, h - inset], [w - inset, h - inset]] : [[inset, h / 2], [w - inset, h / 2]];
  const bv = s * 0.05, gap = s * 0.05, clear = inset + sr0 + gap;
  const font = sans(700);
  const base = { font, max: h * 0.5, lead: 1.12, tracking: 0.06 };
  const english = parseSign(o.all?.[0] ?? o.text, 'label').text;
  const measure = (t: string): Block => {
    let b = fit(t, { ...base, box: [w - clear * 2, Math.min(h * 0.66, h - (bv + gap) * 2)] });
    if (four) {
      const band = fit(t, { ...base, box: [w - (bv + gap) * 2, h - clear * 2] });
      if (band.size > b.size) b = band;
    }
    return b;
  };
  const T = measure(p.text);
  const draw: Draw = (c, ink) => {
    c.fillStyle = ink;
    let y = h / 2 - ((T.lines.length - 1) * T.lead) / 2;
    for (const line of T.lines) { print(c, line, w / 2, y, T.size, font, 'center', 0.06); y += T.lead; }
  };
  const fallback: SignFinish = /CEO|EXECUTIVE|BOARD|FINANCE|LEGAL/.test(english) ? 'brass' : h < 0.2 ? 'plastic' : w >= 1.95 || h >= 0.45 ? 'enamel' : 'steel';
  return plateModel(o, p, seed, fallback, draw, screws, Math.min(sr0, 0.011));
}

function arrowModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const s = Math.min(w, h);
  const ang = p.arrow ?? 0;
  const hasText = p.text.trim().length > 0;
  const pointsLeft = Math.cos(ang) < -0.3;
  interface Lay { ax: number; ay: number; size: number; tx: number; ty: number; tw: number; th: number; side: boolean }
  const beside = (k = 1): Lay => {
    const size = Math.min(h * 0.62, w * 0.3 * k), margin = s * 0.16;
    const tw = Math.max(0.01, w - margin * 2 - size - s * 0.12);
    return { size, ax: pointsLeft ? margin + size / 2 : w - margin - size / 2, ay: h / 2, tx: pointsLeft ? margin + size + s * 0.12 : margin, tw, ty: s * 0.14, th: Math.max(0.01, h - s * 0.28), side: true };
  };
  const above = (): Lay => {
    const size = Math.min(w * 0.6, h * 0.4), ay = s * 0.14 + size / 2, ty = ay + size / 2 + s * 0.08;
    return { size, ax: w / 2, ay, tx: s * 0.14, tw: Math.max(0.01, w - s * 0.28), ty, th: Math.max(0.01, h - ty - s * 0.15), side: false };
  };
  const font = sans(800);
  const fitIn = (l: Lay, maxLines?: number): Block => fit(p.text, { box: [l.tw, l.th], font, max: l.th * 0.75, lead: 1.12, maxLines });
  let lay: Lay = { ax: w / 2, ay: h / 2, size: s * 0.7, tx: 0, ty: 0, tw: 0, th: 0, side: false };
  let T: Block | null = null;
  if (hasText) {
    if (w >= h * 2) lay = beside();
    else if (w < h) lay = above();
    else {
      const a = beside(), b = above();
      lay = fitIn(b).size > fitIn(a).size * 1.1 ? b : a;
    }
    T = fitIn(lay);
    // a list of destinations: one line each, if that costs little size. The arrow gives way
    const rows = p.text.trim().split('\n').length;
    if (rows > 1 && T.lines.length > rows) {
      const slim = beside(0.7), t = fitIn(slim, rows);
      if (t.lines.length <= rows && t.size > T.size * 0.7) [lay, T] = [slim, t];
    }
  }
  const draw: Draw = (c, ink, second) => {
    c.save();
    c.translate(lay.ax, lay.ay);
    c.rotate(-ang);
    c.fillStyle = second;
    const a = lay.size / 2;
    c.beginPath();
    for (const [i, [x, y]] of ([[1, 0], [0.05, -0.82], [0.05, -0.34], [-0.95, -0.34], [-0.95, 0.34], [0.05, 0.34], [0.05, 0.82]] as Array<[number, number]>).entries()) i ? c.lineTo(x * a, y * a) : c.moveTo(x * a, y * a);
    c.closePath();
    c.fill();
    c.restore();
    if (!T) return;
    c.fillStyle = ink;
    const align: CanvasTextAlign = lay.side ? (pointsLeft ? 'left' : 'right') : 'center';
    const x = align === 'left' ? lay.tx : align === 'right' ? lay.tx + lay.tw : lay.tx + lay.tw / 2;
    let y = lay.ty + lay.th / 2 - ((T.lines.length - 1) * T.lead) / 2;
    for (const line of T.lines) { print(c, line, x, y, T.size, font, align); y += T.lead; }
  };
  const i = s * 0.1;
  return plateModel(o, p, seed, 'enamel', draw, [[i, i], [w - i, i], [i, h - i], [w - i, h - i]], Math.min(s * 0.03, 0.009));
}

// ───────────────────────────── ticket (printed card) ─────────────────────────────

function ticketModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const s = Math.min(w, h);
  const lines = p.text.split('\n');
  let key = `SC-${(seed % 900) + 100}`;
  if (/^[A-Z][A-Z0-9]*-\d+$/.test(lines[0]?.trim() ?? '')) key = lines.shift()!.trim();
  const title = lines.join('\n').trim() || '…';
  const done = p.accent === ACCENTS.green || p.accent === ACCENTS.lime;
  const accent = o.tint ?? p.accent ?? '#2f6fd8';
  const r0 = prng(seed);
  const W = w * 0.975, H = h * 0.965;
  const pad = s * 0.085;
  const band = Math.min(H * 0.2, s * 0.2);
  const foot = Math.min(H * 0.19, s * 0.17);
  const T = fit(title, { box: [W - pad * 2, H - band - foot - pad * 0.7], font: sans(800), max: s * 0.18, lead: 1.18 });
  const paint = (c: Ctx): void => {
    const r = prng(seed ^ 0x3);
    paper(c, W, H, '#fbf8ef', r, { age: 0.35 });
    // header band with key and a punched hole, rule, red margin of an index card
    c.fillStyle = accent;
    c.fillRect(0, 0, W, band);
    grain(c, 0, 0, W, band, 0.09);
    c.fillStyle = '#ffffff';
    print(c, key, pad, band * 0.54, band * 0.6, mono(800));
    brandMark(c, W - pad - band * 0.25, band * 0.5, band * 0.52, '#ffffff');
    c.fillStyle = 'rgba(80,120,170,0.28)';
    for (let y = band + T.lead * 0.98 + pad * 0.3; y < H - foot; y += T.lead) c.fillRect(pad * 0.6, y, W - pad * 1.2, 0.0014);
    c.fillStyle = '#1b2430';
    let y = band + pad * 0.42 + T.lead / 2 + Math.max(0, H - band - foot - pad * 0.7 - T.lines.length * T.lead) * 0.35;
    for (const line of T.lines) { print(c, line, pad, y, T.size, sans(800)); y += T.lead; }
    // footer: story points, priority, barcode, status stamp
    const fy = H - foot * 0.6;
    c.strokeStyle = c.fillStyle = '#3b4756';
    c.lineWidth = s * 0.008;
    c.beginPath();
    c.arc(pad + foot * 0.36, fy, foot * 0.4, 0, TAU);
    c.stroke();
    print(c, ['1', '2', '3', '5', '8', '13'][seed % 6], pad + foot * 0.36, fy + foot * 0.02, foot * 0.44, sans(800), 'center');
    c.strokeStyle = '#d8482f';
    c.lineWidth = foot * 0.1;
    c.lineCap = c.lineJoin = 'round';
    for (let i = 0; i < 2; i++) { c.beginPath(); c.moveTo(pad + foot * 1.05, fy + foot * (0.12 - i * 0.24)); c.lineTo(pad + foot * 1.27, fy + foot * (-0.08 - i * 0.24)); c.lineTo(pad + foot * 1.49, fy + foot * (0.12 - i * 0.24)); c.stroke(); }
    c.lineCap = 'butt';
    barcode(c, W - pad - s * 0.3, fy - foot * 0.36, s * 0.3, foot * 0.62, r);
    const latin = !/[\uac00-\ud7a3]/.test(p.text);
    const status = done ? (latin ? 'DONE' : '완료') : latin ? 'IN PROGRESS' : '진행 중';
    // between the chevrons and the bar code, as large as fits there
    const x0 = pad + foot * 1.75, x1 = W - pad - s * 0.33;
    const sh = Math.min(foot * 0.78, ((x1 - x0) * 100) / (widthOf(status, 62, sans(900)) + 52));
    stamp(c, status, (x0 + x1) / 2, fy - foot * 0.02, sh, -0.05, done ? '#1f8a55' : '#2451a8', FONT_SANS);
    hole(c, W / 2, band * 0.5, Math.min(0.012, band * 0.2));
  };
  const turn = wrapTurn(r0, W, H, w, h, 0.03);
  const lift = Math.min(0.016, s * 0.03);
  return {
    sheets: [{ w: W, h: H, paint }],
    build(k, [uv]) {
      shadow(k, W * 0.98, H * 0.98, 0.018, { turn, cy: -lift * 0.3 });
      sheet(k, 'sign:face', W, H, uv, [0.7, 0, 0.18], { turn, z: 0.0025, bulge: (u, v) => lift * v ** 2 * (0.55 + 0.45 * Math.abs(2 * u - 1)) });
      const mount = o.mount ?? 'pin';
      const y = H / 2 - band * 0.5, x = -y * Math.sin(turn);
      if (mount === 'magnet') magnet(k, x, y, 0.004, accent);
      else if (mount === 'tape') tape(k, x, H / 2 - 0.004, 0.0045, 0.09, 0.026, turn, prng(seed));
      else if (mount === 'clip') bulldog(k, x, H / 2 - 0.004, 0.004);
      else if (mount !== 'none') pushPin(k, x, y, 0.0035, ['#d8382f', '#f2b22e', '#2a9d6a'][seed % 3]);
    },
  };
}

// ───────────────────────────── neon ─────────────────────────────

const NEON_DEFAULTS = [ACCENTS.pink, ACCENTS.cyan, ACCENTS.amber, ACCENTS.lime, ACCENTS.coral];
/** Radiance of the tubes (what the bake gets, and what blooms). */
const NEON_HDR = 3.3;

function neonModel(o: SignInput, p: Parsed, seed: number): SignModel {
  const [w, h] = o.size;
  const color = o.tint ?? p.accent ?? NEON_DEFAULTS[seed % NEON_DEFAULTS.length];
  const open = o.finish === 'open';
  const s = Math.min(w, h);
  const text = canStroke(p.text) ? p.text : p.text.replace(/[^\x20-\x7e\uac00-\ud7a3]/g, ' ');
  const rows = text.split('\n').map((t) => strokeLine(t.trim(), 0.26));
  const hangul = /[\uac00-\ud7a3]/.test(text);
  const weight = hangul ? 0.044 : 0.062; // tube radius in cap heights
  const mx = s * 0.13, my = s * 0.16;
  const wide = Math.max(...rows.map((l) => l.width), 0.1);
  const lead = 1.5;
  const cap = Math.min((w - 2 * mx) / (wide + 2 * weight), (h - 2 * my) / (1 + (rows.length - 1) * lead + (hangul ? 0.16 : 0.04)), h * 0.56);
  const rad = Math.min(0.022, Math.max(0.0042, cap * weight));
  const z = open ? 0.052 : 0.046;
  // strokes in metres, centred
  const tubes: Array<Array<[number, number]>> = [];
  rows.forEach((l, i) => {
    const x = (-l.width * cap) / 2, y = ((rows.length - 1) * lead * cap) / 2 - i * lead * cap - cap / 2;
    for (const st of l.strokes) tubes.push(bend(st, 0.085).map(([a, b]) => [x + a * cap, y + b * cap]));
  });
  const [cr, cg, cb] = new THREE.Color(color).toArray();

  // Light on the board / wall behind the tubes. On a wall it goes a little beyond the sign and fades out there: no straight edge.
  const pad = open ? s * 0.12 : 0;
  const hw = w + 2 * pad, hh = h + 2 * pad;
  const halo: Sheet = {
    w: hw, h: hh, px: 512,
    paint: (c) => {
      c.save();
      c.translate(hw / 2, hh / 2);
      c.scale(1, -1);
      c.lineCap = c.lineJoin = 'round';
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = '#ffffff';
      // Falloff of a line light at distance z from a plane, as a stack of strokes: each adds what the light gains from its rim to
      // the next one. It begins at nothing, or the outermost stroke would show as a contour.
      const n = 26, reach = Math.min(z * 5, s * 0.36);
      const light = (u: number): number => 1.4 * u ** 2.3;
      for (let i = 0; i < n; i++) {
        const d = reach * ((n - i) / n) ** 1.7;
        c.lineWidth = 2 * d + 2 * rad;
        c.globalAlpha = light((i + 1) / n) - light(i / n);
        for (const t of tubes) {
          c.beginPath();
          t.forEach(([a, b], j) => (j ? c.lineTo(a, b) : c.moveTo(a, b)));
          c.stroke();
        }
      }
      c.restore();
      if (!open) return;
      c.save();
      c.globalCompositeOperation = 'destination-out'; // the sheet is transparent where there is no light
      const f = 2 * pad;
      for (const [x0, y0, x1, y1] of [[0, 0, f, 0], [hw, 0, hw - f, 0], [0, 0, 0, f], [0, hh, 0, hh - f]]) {
        const g = c.createLinearGradient(x0, y0, x1, y1);
        for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `rgba(0,0,0,${(0.5 + 0.5 * Math.cos((Math.PI * i) / 6)).toFixed(3)})`);
        c.fillStyle = g;
        c.fillRect(0, 0, hw, hh);
      }
      c.restore();
    },
  };
  return {
    sheets: [halo],
    build(k, [uv]) {
      const back = open ? 0.001 : 0.0245;
      const R = Math.min(0.05, s * 0.09);
      if (!open) {
        shadow(k, w * 0.98, h * 0.98, 0.05, { cy: -0.01 });
        // smoked acrylic on four spacers, polished edge
        k.at([0, 0, 0.0145], null, () => k.prism('paint', rectPath(w, h, R), 0, 0.0095, { edge: 0.0016, color: '#0b0d12', back: false }));
        k.sweep('metal', rectPath(w, h, R), [[0.0004, 0.0152], [-0.0012, 0.0168], [-0.0012, 0.0216], [0.0004, 0.0232]], { color: '#6b7680', bevel: 0.003 });
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.at([sx * (w / 2 - s * 0.085), sy * (h / 2 - s * 0.085), 0], null, () => {
          k.lathe('metal', [[0.007, 0], [0.007, 0.0145]], { seg: 12, color: '#c9ced3' });
          k.lathe('metal', [[0.0115, 0.024], [0.0115, 0.0295], [0.0095, 0.0315], [0, 0.0315]], { seg: 18, color: '#e4e8eb', bevel: 0.003 });
        });
      }
      // glow on what is behind
      k.quad('sign:halo', hw, hh, [0, 0, back + 0.0006], { color: [cr, cg, cb], uv });
      const hot: V3 = [cr * NEON_HDR, cg * NEON_HDR, cb * NEON_HDR];
      const dead: V3 = [0.004, 0.004, 0.005];
      for (const t of tubes) {
        const closed = Math.hypot(t[0][0] - t[t.length - 1][0], t[0][1] - t[t.length - 1][1]) < 1e-5;
        const line: THREE.Vector3[] = t.map(([a, b]) => new THREE.Vector3(a, b, z));
        const n = line.length;
        if (n >= 2 && !closed) {
          // both ends are bent back through the board and blacked out
          const e = rad * 1.7;
          for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
            const d = line[i].clone().sub(line[j]).normalize();
            const tail = [line[i].clone().addScaledVector(d, e * 0.55).setZ(z - e * 0.45), line[i].clone().addScaledVector(d, e * 0.8).setZ(z - e * 1.3), line[i].clone().addScaledVector(d, e * 0.8).setZ(back)];
            if (i === 0) line.unshift(...tail.reverse());
            else line.push(...tail);
          }
        } else if (closed && n > 3) line.push(line[1].clone());
        const last = line.length - 1;
        k.pipe('sign:neon', line, rad, { seg: 8, colors: (i) => (!closed && (i <= 1 || i >= last - 1) ? dead : hot) });
        // glass posts that hold the tube
        const len = t.reduce((sum, q, i) => (i ? sum + Math.hypot(q[0] - t[i - 1][0], q[1] - t[i - 1][1]) : 0), 0);
        if (len > cap * 0.7) {
          const q = t[Math.floor(t.length * 0.45)];
          k.pipe('sign:neon', [new THREE.Vector3(q[0], q[1], back), new THREE.Vector3(q[0], q[1], z - rad * 0.8)], rad * 0.34, { seg: 6, colors: () => [cr * 0.12, cg * 0.12, cb * 0.12] });
        }
      }
      // transformer on the lower edge, high-voltage lead to the first tube, mains cable out of sight
      const tx = w / 2 - Math.min(0.2, w * 0.12), ty = -h / 2 + (open ? 0 : -0.004);
      const bw = Math.min(0.17, w * 0.1), bh = Math.min(0.044, h * 0.085);
      k.at([tx, ty, 0], null, () => {
        k.box('paint', [bw, bh, 0.036], [0, 0, 0.019], { r: 0.005, color: '#dadde0' });
        for (let i = -2; i <= 2; i++) k.box('rubber', [bw * 0.045, bh * 0.5, 0.003], [i * bw * 0.1, 0, 0.0365], { r: 0.0008, color: '#1a1c1f' });
        k.box('gloss', [bw * 0.08, bw * 0.08, 0.004], [-bw * 0.4, bh * 0.2, 0.0372], { r: 0.001, color: '#d8382f' });
        k.tube('rubber', [[-bw / 2 + 0.004, 0, 0.016], [-bw / 2 - 0.02, 0.002, 0.018], [-bw / 2 - 0.05, bh * 0.9, back + 0.006], [-bw / 2 - 0.045, Math.min(h * 0.16, bh + my * 0.6), back + 0.004]], 0.0032, { seg: 6, color: '#101214' });
      });
    },
  };
}

// ───────────────────────────── public API ─────────────────────────────

/** Sheets and geometry of a sign (null without a canvas: tests in Node). */
export function signModel(o: SignInput): SignModel | null {
  if (!measureCtx()) return null;
  const p = parseSign(o.text ?? '', o.style);
  const seed = hashString(`${o.style}|${o.all?.[0] ?? o.text}|${o.size.join()}`);
  switch (o.style) {
    case 'poster': return posterModel(o, p, seed);
    case 'ticket': return ticketModel(o, p, seed);
    case 'arrow': return arrowModel(o, p, seed);
    case 'label': return labelModel(o, p, seed);
    case 'neon': return neonModel(o, p, seed);
    default: return memoModel(o, p, seed);
  }
}

/** Size of a level's painting: uncompressed, 5.3 bytes per texel with its mip levels (33 MB). */
const MAX_TEXELS = 6.3e6;

/** Largest texture side of this GPU, as far as atlases are concerned. */
let atlasSide = 4096;
export function setAtlasLimit(maxTextureSize: number): void {
  atlasSide = Math.max(1024, Math.min(4096, maxTextureSize));
}

/** Paints sheets side by side into one canvas texture. */
export class SignAtlas {
  texture: THREE.CanvasTexture | null = null;
  readonly uv: SheetUV[] = [];
  readonly size: [number, number] = [0, 0];

  constructor(sheets: readonly Sheet[], max = atlasSide) {
    run(this.paint(sheets, max));
  }

  /** The same, sheet by sheet: a floor full of paper takes a second or more to paint. */
  static *steps(sheets: readonly Sheet[]): Steps<SignAtlas> {
    const a = new SignAtlas([]);
    yield* a.paint(sheets, atlasSide);
    return a;
  }

  private *paint(sheets: readonly Sheet[], max: number): Steps {
    const PAD = 10;
    const place = (k: number): { at: Array<[number, number, number, number]>; w: number; h: number } => {
      const items = sheets.map((s, i) => {
        const ppm = Math.min(PPM + 60, (s.px ?? 1024) / Math.max(s.w, s.h)) * k;
        return { i, w: Math.max(4, Math.round(s.w * ppm)), h: Math.max(4, Math.round(s.h * ppm)) };
      }).sort((a, b) => b.h - a.h);
      const area = items.reduce((n, q) => n + (q.w + 2 * PAD) * (q.h + 2 * PAD), 0);
      const widest = Math.max(1, ...items.map((q) => q.w + 2 * PAD));
      const W = Math.min(max, Math.max(widest, area > 3.6e6 ? 4096 : area > 0.9e6 ? 2048 : Math.ceil(Math.sqrt(area) * 1.15)));
      // shelves, each item on the first one with room
      const shelves: Array<{ y: number; h: number; x: number }> = [];
      const at: Array<[number, number, number, number]> = [];
      let H = 0;
      for (const q of items) {
        const w = q.w + 2 * PAD, h = q.h + 2 * PAD;
        let sh = shelves.find((t) => t.x + w <= W && h <= t.h);
        if (!sh) {
          sh = { y: H, h, x: 0 };
          shelves.push(sh);
          H += h;
        }
        at[q.i] = [sh.x + PAD, sh.y + PAD, q.w, q.h];
        sh.x += w;
      }
      return { at, w: W, h: H };
    };
    // beyond MAX_TEXELS all sheets get a little smaller instead (packing wastes some: checked again below)
    const texels = sheets.reduce((n, s) => { const d = Math.min(PPM + 60, (s.px ?? 1024) / Math.max(s.w, s.h)); return n + (s.w * d + 2 * PAD) * (s.h * d + 2 * PAD); }, 0);
    let k = Math.min(1, Math.sqrt(MAX_TEXELS / Math.max(1, texels)));
    let p = place(k);
    while ((p.h > max || p.w * p.h > MAX_TEXELS * 1.02) && k > 0.2) p = place((k *= 0.94));
    const c = sheets.length ? canvas2d(p.w, p.h) : null;
    this.size[0] = p.w;
    this.size[1] = p.h;
    if (!c) return;
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i];
      const [x, y, w, h] = p.at[i];
      const g = c.ctx;
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.translate(x, y);
      g.scale(w / s.w, h / s.h);
      try {
        s.paint(g);
      } catch (err) {
        console.warn('[signs] a sheet could not be painted', err);
      }
      g.restore();
      this.uv[i] = [x / p.w, 1 - (y + h) / p.h, (x + w) / p.w, 1 - y / p.h];
      yield;
    }
    // Repeat the border pixels in the gutter, so that no mip level mixes neighbours. From a copy: a canvas that is drawn onto itself
    // is copied as a whole every time, a hundred times twenty megabytes.
    const from = canvas2d(p.w, p.h);
    if (from) {
      from.ctx.drawImage(c.canvas, 0, 0);
      const g = c.ctx;
      const edge = (sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number): void => g.drawImage(from.canvas, sx, sy, sw, sh, x, y, w, h);
      for (const [x, y, w, h] of p.at) {
        const r = x + w, b = y + h;
        edge(x, y, 1, h, x - PAD, y, PAD, h);
        edge(r - 1, y, 1, h, r, y, PAD, h);
        edge(x, y, w, 1, x, y - PAD, w, PAD);
        edge(x, b - 1, w, 1, x, b, w, PAD);
        edge(x, y, 1, 1, x - PAD, y - PAD, PAD, PAD);
        edge(r - 1, y, 1, 1, r, y - PAD, PAD, PAD);
        edge(x, b - 1, 1, 1, x - PAD, b, PAD, PAD);
        edge(r - 1, b - 1, 1, 1, r, b, PAD, PAD);
      }
      from.canvas.width = from.canvas.height = 1; // its memory goes now, not some day
    }
    this.texture = toTexture(c.canvas, { repeat: false });
    this.texture.name = 'signs';
  }

  dispose(): void {
    this.texture?.dispose();
  }
}

/** Slots with materials of their own, and how the mesher is told about them. */
export interface SignMaterials {
  use(k: Mesher): void;
  dispose(): void;
}

let neonMat: THREE.MeshBasicMaterial | null = null;
let glazingMat: THREE.MeshStandardMaterial | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;

/** Glass tubes full of light: saturated at the rim, paler where the eye looks through more gas. Shared. */
export function neonMaterial(): THREE.MeshBasicMaterial {
  if (neonMat) return neonMat;
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.name = 'sign:neon';
  m.userData.shared = true;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNeonN;\nvarying vec3 vNeonV;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvNeonN = normalMatrix * normal;\nvNeonV = - mvPosition.xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNeonN;\nvarying vec3 vNeonV;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      {
        float f = clamp( dot( normalize( vNeonN ), normalize( vNeonV ) ), 0.0, 1.0 );
        float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        float core = f * f * f;
        diffuseColor.rgb *= 0.42 + 0.95 * f;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( max( l * 1.6, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) * 0.72 ) ), 0.42 * core );
        // a lamp above draws a fine line on the glass
        vec3 h = normalize( normalize( vNeonV ) + vec3( 0.2, 0.9, 0.4 ) );
        diffuseColor.rgb += 0.22 * pow( max( dot( normalize( vNeonN ), h ), 0.0 ), 90.0 );
      }`);
  };
  m.customProgramCacheKey = () => 'sign-neon';
  return (neonMat = m);
}

/**
 * Picture glass: like clear glass, but etched as frames for museums are. It keeps the soft reflection of the room; the mirror of
 * render/passes/glass.ts leaves it out (too rough), whose rays find only half of a room from the side: the patches covered the print.
 */
function glazingMaterial(): THREE.MeshStandardMaterial {
  if (glazingMat) return glazingMat;
  const clear = slotMaterial('clear') as THREE.MeshStandardMaterial;
  const m = clear.clone();
  m.onBeforeCompile = clear.onBeforeCompile;
  m.customProgramCacheKey = clear.customProgramCacheKey;
  m.roughness = 0.16;
  m.side = THREE.FrontSide;
  m.name = 'sign:glazing';
  m.userData.shared = true;
  return (glazingMat = m);
}

function shadowMaterial(): THREE.MeshBasicMaterial {
  if (shadowMat) return shadowMat;
  shadowMat = new THREE.MeshBasicMaterial({ map: softRectTexture(), color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false,
    // no slope factor: seen at an angle it would come out in front of the sheet that casts it
    polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -1 });
  shadowMat.name = 'sign:shadow';
  shadowMat.userData.shared = true;
  return shadowMat;
}

/**
 * Lit print. The vertex colour does not tint: it carries roughness, metalness and how crumpled the sheet is, so
 * paper, enamel and card share a draw. Direct sun is compressed towards the light of the room, or print would
 * clip to white in a sun patch.
 */
function printMaterial(map: THREE.Texture, relief: THREE.Texture | null, ink: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: ink ? null : relief, roughness: 1, metalness: 0 });
  if (ink) {
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -2;
  }
  m.name = ink ? 'sign:ink-decal' : 'sign:face';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n#ifndef USE_COLOR\nattribute vec3 color;\n#endif\nvarying vec3 vSkin;')
      .replace('#include <uv_vertex>', /* glsl */ `#include <uv_vertex>
      vSkin = color;
      #ifdef USE_NORMALMAP
        // the relief is laid out in metres along the wall, whatever the atlas does
        vNormalMapUv = vec2( dot( position, normalize( vec3( normal.z, 0.0, - normal.x ) + 1e-5 ) ), - position.y ) / 0.6;
      #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkin;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSkin.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSkin.y;')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(/normalScale/g, '( normalScale * vSkin.z )'))
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      {
        const vec3 signLum = vec3( 0.2126, 0.7152, 0.0722 );
        float signRoom = 1.1 * dot( reflectedLight.indirectDiffuse, signLum ) + 1e-4;
        float signSun = signRoom / ( signRoom + dot( reflectedLight.directDiffuse, signLum ) );
        reflectedLight.directDiffuse *= signSun;
        reflectedLight.directSpecular *= signSun;
      }`);
  };
  m.customProgramCacheKey = () => `sign-print${ink ? 'i' : 'f'}`;
  return m;
}

export function signMaterials(map: THREE.Texture, relief: THREE.Texture | null): SignMaterials {
  const face = printMaterial(map, relief, false);
  const ink = printMaterial(map, null, true);
  const halo = new THREE.MeshBasicMaterial({ map, vertexColors: true, color: new THREE.Color(0.42, 0.42, 0.42), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 });
  halo.name = 'sign:halo';
  return {
    use(k) {
      k.material('sign:face', face, true).material('sign:ink', ink).material('sign:halo', halo).material('sign:neon', neonMaterial()).material('sign:shadow', shadowMaterial()).material('sign:glazing', glazingMaterial());
    },
    dispose() {
      face.dispose();
      ink.dispose();
      halo.dispose();
    },
  };
}

/** Material names of kit slots a sign may draw with (texture sets to preload). */
export const SIGN_SLOTS = ['paint', 'plastic', 'rubber', 'metal', 'brass', 'gloss', 'paper', 'oak', 'walnut'];

/**
 * A single sign as an object of its own: a Group whose back is the XY plane at z = 0, facing +Z. Dispose with
 * disposeArtObject when the level unloads. Levels use src/game/elements/sign.ts, which merges all of theirs.
 */
export function makeSign(opts: SignInput): THREE.Object3D {
  const group = new THREE.Group();
  group.name = `sign:${opts.style}`;
  group.userData = { sign: true, style: opts.style };
  const model = signModel(opts);
  if (!model) return group;
  const atlas = new SignAtlas(model.sheets);
  if (!atlas.texture) return group;
  const mats = signMaterials(atlas.texture, null);
  const k = new Mesher();
  mats.use(k);
  model.build(k, atlas.uv);
  for (const p of k.parts()) {
    const mesh = new THREE.Mesh(p.geometry, p.material ?? slotMaterial(p.slot));
    mesh.castShadow = p.cast;
    mesh.receiveShadow = p.receive;
    if (mesh.material instanceof THREE.Material && mesh.material.transparent) mesh.renderOrder = p.slot as string === 'sign:shadow' ? 0 : 1;
    mesh.name = p.slot as string === 'sign:face' ? 'sign-face' : `sign:${p.slot}`;
    group.add(mesh);
  }
  return group;
}

