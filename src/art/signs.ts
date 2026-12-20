/**
 * In-world signs: a plane facing +Z (size w×h metres) with a crisp canvas-rendered face.
 *
 * Optional inline directives at the start of `text`:
 *   `[teal]`, `[coral]`, `[green]`, … (see ACCENTS in util.ts) — accent colour (neon tube colour,
 *       memo paper tint, arrow panel colour, ticket stripe/status, poster accent).
 *   arrow style only: a leading `←` `→` `↑` `↓` `↖` `↗` `↘` `↙` (or `<-` `->`) sets the arrow direction.
 *   ticket style: a first line like `SC-101` is used as the ticket key.
 */
import * as THREE from 'three';
import { tx } from '../i18n';
import type { SignStyle, Vec2 } from '../types';
import {
  ACCENTS,
  type Canvas2D,
  drawLines,
  type FitResult,
  fbm,
  fitText,
  FONT_HAND,
  FONT_MONO,
  FONT_ROUND,
  FONT_SANS,
  FONT_SERIF,
  hashString,
  makeCanvas,
  mixHex,
  PALETTE,
  rng,
  roundRect,
  setLetterSpacing,
  textWidth,
  toTexture,
} from './util';

const TAU = Math.PI * 2;

interface Parsed {
  text: string;
  accent: string | null;
  arrow: number | null; // radians, 0 = pointing right, CCW positive (screen-up = +π/2)
}

const ARROWS: Array<[string, number]> = [
  ['<-', Math.PI],
  ['->', 0],
  ['←', Math.PI],
  ['→', 0],
  ['↑', Math.PI / 2],
  ['↓', -Math.PI / 2],
  ['↖', (3 * Math.PI) / 4],
  ['↗', Math.PI / 4],
  ['↘', -Math.PI / 4],
  ['↙', (-3 * Math.PI) / 4],
];

function parse(raw: string, style: SignStyle): Parsed {
  let text = raw.replace(/\r/g, '');
  let accent: string | null = null;
  const m = /^\s*\[([a-z]+)\]\s*/i.exec(text);
  if (m && ACCENTS[m[1].toLowerCase()]) {
    accent = ACCENTS[m[1].toLowerCase()];
    text = text.slice(m[0].length);
  }
  let arrow: number | null = null;
  if (style === 'arrow') {
    const t = text.trimStart();
    for (const [tok, ang] of ARROWS) {
      if (t.startsWith(tok)) {
        arrow = ang;
        text = t.slice(tok.length).trimStart();
        break;
      }
      const tt = t.trimEnd();
      if (tt.endsWith(tok)) {
        arrow = ang;
        text = tt.slice(0, tt.length - tok.length).trimEnd();
        break;
      }
    }
    if (arrow === null) arrow = 0;
  }
  return { text, accent, arrow };
}

/** Canvas pixel size for a sign of w×h metres: ≤ 1024 px on the long side, ≥ 512 where possible. */
function canvasSize(w: number, h: number): [number, number] {
  const longest = Math.max(w, h, 0.01);
  const ppm = Math.min(1024 / longest, Math.max(512 / longest, 720));
  return [Math.max(16, Math.round(w * ppm)), Math.max(16, Math.round(h * ppm))];
}

/**
 * Build a sign. Returns a Group whose front face is the XY plane at z = 0 facing +Z.
 * Resources are unique to this sign (dispose with disposeArtObject when the level unloads).
 */
export function makeSign(opts: { text: string; style: SignStyle; size: Vec2 }): THREE.Object3D {
  const [w, h] = opts.size;
  const style: SignStyle = opts.style ?? 'memo';
  const p = parse(opts.text ?? '', style);
  const [cw, ch] = canvasSize(w, h);
  const c = makeCanvas(cw, ch);
  const seed = hashString(`${style}|${opts.text}`);
  switch (style) {
    case 'memo': drawMemo(c, p, seed); break;
    case 'poster': drawPoster(c, p, seed); break;
    case 'ticket': drawTicket(c, p, seed); break;
    case 'arrow': drawArrowSign(c, p); break;
    case 'label': drawLabel(c, p, seed); break;
    case 'neon': drawNeon(c, p, seed); break;
    default: drawMemo(c, p, seed);
  }
  const tex = toTexture(c, { repeat: false });
  const group = new THREE.Group();
  group.name = `sign:${style}`;
  const plane = new THREE.PlaneGeometry(w, h);
  let mat: THREE.Material;
  if (style === 'neon') {
    // unlit + not tone-mapped so the tubes stay saturated; the canvas carries its own dark board
    mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.02,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  } else {
    const opaque = style === 'poster' || style === 'label';
    mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: style === 'arrow' ? 0.45 : 0.24,
      roughness: style === 'label' ? 0.38 : style === 'poster' ? 0.5 : 0.85,
      metalness: style === 'label' ? 0.45 : 0,
      transparent: !opaque,
      alphaTest: opaque ? 0 : 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  }
  const face = new THREE.Mesh(plane, mat);
  face.name = 'sign-face';
  face.receiveShadow = style !== 'neon';
  face.castShadow = false;
  group.add(face);
  // thin backing for rigid signs so they read as objects (and look right from behind)
  if (style === 'poster' || style === 'label') {
    const depth = style === 'poster' ? 0.014 : 0.008;
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, depth).translate(0, 0, -depth / 2 - 0.0006),
      new THREE.MeshStandardMaterial({
        color: style === 'poster' ? '#15171b' : '#8f979f',
        roughness: style === 'poster' ? 0.6 : 0.35,
        metalness: style === 'label' ? 0.6 : 0,
      }),
    );
    back.name = 'sign-back';
    back.castShadow = true;
    back.receiveShadow = true;
    group.add(back);
  }
  group.userData = { sign: true, style };
  return group;
}

// ───────────────────────────── memo (sticky note) ─────────────────────────────
const MEMO_PAPER: Record<string, string> = {
  [ACCENTS.pink]: '#ffc2d6',
  [ACCENTS.coral]: '#ffc0a8',
  [ACCENTS.teal]: '#b4ece4',
  [ACCENTS.cyan]: '#b8ecff',
  [ACCENTS.green]: '#cdf5a8',
  [ACCENTS.lime]: '#dcf7a0',
  [ACCENTS.blue]: '#c3d6ff',
  [ACCENTS.purple]: '#dccbff',
  [ACCENTS.amber]: '#ffd998',
};

function drawMemo(c: Canvas2D, p: Parsed, seed: number): void {
  const { ctx, w, h } = c;
  const r = rng(seed);
  const paper = (p.accent && MEMO_PAPER[p.accent]) || '#ffe873';
  const m = Math.min(w, h) * 0.07; // margin for rotation + shadow
  // slight tilt, limited so the far corners of long/tall notes stay inside the margin
  const maxTilt = Math.atan2(m * 0.8, Math.max(w, h) / 2);
  const angle = Math.max(-maxTilt, Math.min(maxTilt, (r() - 0.5) * 0.07));
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(angle);
  const pw = w - m * 2;
  const ph = h - m * 2;
  // soft contact shadow
  ctx.shadowColor = 'rgba(40,30,10,0.35)';
  ctx.shadowBlur = m * 0.7;
  ctx.shadowOffsetY = m * 0.25;
  ctx.fillStyle = paper;
  // paper with a lifted (curled) bottom-right corner
  const curl = Math.min(pw, ph) * 0.12;
  ctx.beginPath();
  ctx.moveTo(-pw / 2, -ph / 2);
  ctx.lineTo(pw / 2, -ph / 2);
  ctx.lineTo(pw / 2, ph / 2 - curl);
  ctx.quadraticCurveTo(pw / 2 - curl * 0.2, ph / 2 - curl * 0.2, pw / 2 - curl, ph / 2);
  ctx.lineTo(-pw / 2, ph / 2);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // subtle gradient: adhesive strip at top, slight shading toward the curl
  const g = ctx.createLinearGradient(0, -ph / 2, 0, ph / 2);
  g.addColorStop(0, 'rgba(120,90,0,0.10)');
  g.addColorStop(0.12, 'rgba(120,90,0,0.0)');
  g.addColorStop(0.85, 'rgba(255,255,255,0.0)');
  g.addColorStop(1, 'rgba(90,70,0,0.08)');
  ctx.fillStyle = g;
  ctx.fill();
  // curl highlight
  ctx.beginPath();
  ctx.moveTo(pw / 2, ph / 2 - curl);
  ctx.quadraticCurveTo(pw / 2 - curl * 0.55, ph / 2 - curl * 0.55, pw / 2 - curl, ph / 2);
  ctx.lineTo(pw / 2 - curl * 0.15, ph / 2 - curl * 0.15);
  ctx.closePath();
  ctx.fillStyle = mixHex(paper, '#ffffff', 0.45);
  ctx.fill();
  // paper fibre noise
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = i % 2 ? '#000000' : '#ffffff';
    ctx.fillRect(-pw / 2 + r() * pw, -ph / 2 + r() * ph, 1 + r() * 2, 1 + r() * 2);
  }
  ctx.globalAlpha = 1;
  // handwriting
  const pad = Math.min(pw, ph) * 0.11;
  ctx.fillStyle = '#25324a';
  const fit = fitText(ctx, p.text, pw - pad * 2, ph - pad * 2.1, (px) => `600 ${px}px ${FONT_HAND}`, {
    maxPx: ph * 0.3,
    lineHeight: 1.22,
  });
  ctx.translate(0, pad * 0.1);
  let y = -((fit.lines.length - 1) * fit.lineHeight) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const line of fit.lines) {
    ctx.save();
    ctx.translate((r() - 0.5) * pad * 0.25, y);
    ctx.rotate((r() - 0.5) * 0.025);
    ctx.fillText(line, 0, 0);
    ctx.restore();
    y += fit.lineHeight;
  }
  ctx.restore();
}

// ───────────────────────────── poster ─────────────────────────────
function drawPoster(c: Canvas2D, p: Parsed, seed: number): void {
  const { ctx, w, h } = c;
  const r = rng(seed);
  const accent = p.accent ?? [PALETTE.coral, ACCENTS.amber, ACCENTS.teal][seed % 3];
  ctx.fillStyle = '#0f1114';
  ctx.fillRect(0, 0, w, h);
  const [title, ...rest] = p.text.split('\n');
  const body = rest.join('\n').trim();
  const portrait = h >= w * 0.9;
  const m = Math.min(w, h) * 0.07;
  // picture area
  const imgX = m;
  const imgY = m;
  const imgW = w - m * 2;
  const imgH = portrait ? h * 0.55 : h * 0.56;
  ctx.save();
  ctx.beginPath();
  ctx.rect(imgX, imgY, imgW, imgH);
  ctx.clip();
  drawPosterArt(ctx, imgX, imgY, imgW, imgH, seed % 3, accent, r);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.005);
  ctx.strokeRect(imgX - ctx.lineWidth * 2, imgY - ctx.lineWidth * 2, imgW + ctx.lineWidth * 4, imgH + ctx.lineWidth * 4);
  // title (spaced serif caps) + body (sans)
  const textTop = imgY + imgH + m * 0.75;
  const textBottom = h - m * 0.9;
  const avail = textBottom - textTop;
  const titleH = body ? avail * 0.52 : avail * 0.85;
  ctx.fillStyle = '#ffffff';
  const caps = /^[\x20-\x7e]*$/.test(title) ? title.toUpperCase() : title;
  const tfit = fitText(ctx, caps, imgW * 0.96, titleH, (px) => `600 ${px}px ${FONT_SERIF}`, {
    maxPx: h * 0.11,
    lineHeight: 1.08,
    maxLines: 3,
    tracking: 0.1,
  });
  drawLines(ctx, tfit, w / 2, textTop + titleH / 2);
  setLetterSpacing(ctx, 0);
  if (body) {
    ctx.fillStyle = 'rgba(232,232,236,0.85)';
    const bfit = fitText(ctx, body, imgW * 0.9, avail - titleH - m * 0.2, (px) => `400 ${px}px ${FONT_SANS}`, {
      maxPx: Math.min(h * 0.045, w * 0.07),
      lineHeight: 1.3,
    });
    drawLines(ctx, bfit, w / 2, textTop + titleH + m * 0.2 + (avail - titleH - m * 0.2) / 2);
  }
  // tiny corporate footer in the bottom margin (dropped when the margin is too small to hold it)
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.8;
  const s = Math.min(w, h);
  const ffit = fitText(ctx, 'PARALLAX & PARTNERS', imgW, m * 0.8, (px) => `700 ${px}px ${FONT_SANS}`, {
    maxPx: Math.min(Math.max(8, s * 0.022), m * 0.7),
    minPx: 4,
    lineHeight: 1,
    maxLines: 1,
    tracking: 0.36,
  });
  if (ffit.ok) drawLines(ctx, ffit, w / 2, h - m * 0.45);
  setLetterSpacing(ctx, 0);
  ctx.globalAlpha = 1;
}

function drawPosterArt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: number,
  accent: string,
  r: () => number,
): void {
  if (variant === 0) {
    // lone summit at sunrise
    const sky = ctx.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, '#26315e');
    sky.addColorStop(0.55, '#d9707a');
    sky.addColorStop(1, '#ffc178');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,240,200,0.9)';
    ctx.beginPath();
    ctx.arc(x + w * 0.68, y + h * 0.62, Math.min(w, h) * 0.09, 0, TAU);
    ctx.fill();
    const ridge = (base: number, amp: number, col: string, peak: number): void => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      const n = 14;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const d = Math.abs(t - peak);
        const yy = y + h * (base - amp * Math.max(0, 1 - d * 2.4) - r() * 0.03);
        ctx.lineTo(x + w * t, yy);
      }
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fill();
    };
    ridge(0.86, 0.2, '#5b4a73', 0.3);
    ridge(0.95, 0.55, '#2b2744', 0.45);
    // flag on the summit
    ctx.fillStyle = accent;
    ctx.fillRect(x + w * 0.45, y + h * 0.36, Math.max(2, w * 0.006), h * 0.08);
    ctx.beginPath();
    ctx.moveTo(x + w * 0.45 + Math.max(2, w * 0.006), y + h * 0.36);
    ctx.lineTo(x + w * 0.5, y + h * 0.38);
    ctx.lineTo(x + w * 0.45 + Math.max(2, w * 0.006), y + h * 0.4);
    ctx.fill();
  } else if (variant === 1) {
    // bar chart that keeps on growing
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, '#16324a');
    bg.addColorStop(1, '#0d1a26');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(x, y + (h * i) / 8);
      ctx.lineTo(x + w, y + (h * i) / 8);
      ctx.stroke();
    }
    const n = 7;
    const bw = (w * 0.8) / n;
    for (let i = 0; i < n; i++) {
      const v = Math.pow(1.45, i) / Math.pow(1.45, n - 1);
      const bh = h * 0.78 * v + h * 0.04;
      ctx.fillStyle = i === n - 1 ? accent : 'rgba(120,200,210,0.75)';
      ctx.fillRect(x + w * 0.1 + i * bw + bw * 0.15, y + h * 0.92 - bh, bw * 0.7, bh);
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, w * 0.01);
    ctx.beginPath();
    ctx.moveTo(x + w * 0.12, y + h * 0.8);
    ctx.quadraticCurveTo(x + w * 0.6, y + h * 0.75, x + w * 0.86, y + h * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + w * 0.86, y + h * 0.08);
    ctx.lineTo(x + w * 0.9, y + h * 0.2);
    ctx.lineTo(x + w * 0.8, y + h * 0.16);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  } else {
    // calm horizon: sea, sun, tiny rowing boat
    const sky = ctx.createLinearGradient(0, y, 0, y + h * 0.62);
    sky.addColorStop(0, '#8fc7e0');
    sky.addColorStop(1, '#f5e6c8');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h * 0.62);
    const sea = ctx.createLinearGradient(0, y + h * 0.62, 0, y + h);
    sea.addColorStop(0, '#3d8ca3');
    sea.addColorStop(1, '#1f4f66');
    ctx.fillStyle = sea;
    ctx.fillRect(x, y + h * 0.62, w, h * 0.38);
    ctx.fillStyle = 'rgba(255,250,230,0.95)';
    ctx.beginPath();
    ctx.arc(x + w * 0.3, y + h * 0.5, Math.min(w, h) * 0.08, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 12; i++) {
      const yy = y + h * (0.66 + r() * 0.3);
      const xx = x + r() * w;
      ctx.lineWidth = 1 + r() * 2;
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx + w * (0.05 + r() * 0.1), yy);
      ctx.stroke();
    }
    ctx.fillStyle = '#1b2530';
    const bx = x + w * 0.62;
    const by = y + h * 0.7;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.06, by);
    ctx.lineTo(bx + w * 0.06, by);
    ctx.lineTo(bx + w * 0.045, by + h * 0.025);
    ctx.lineTo(bx - w * 0.045, by + h * 0.025);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(bx - w * 0.005, by - h * 0.05, w * 0.01, h * 0.05);
  }
}

// ───────────────────────────── ticket (JIRA-like card) ─────────────────────────────
function drawTicket(c: Canvas2D, p: Parsed, seed: number): void {
  const { ctx, w, h } = c;
  const s = Math.min(w, h);
  const lines = p.text.split('\n');
  let key = `SC-${(seed % 900) + 100}`;
  if (/^[A-Z][A-Z0-9]*-\d+$/.test(lines[0]?.trim() ?? '')) key = lines.shift()!.trim();
  const title = lines.join('\n').trim() || '…';
  const accent = p.accent ?? '#2f80ed';
  const done = p.accent === ACCENTS.green || p.accent === ACCENTS.lime;
  const pad = s * 0.08;
  // card with shadow
  ctx.save();
  ctx.shadowColor = 'rgba(9,30,66,0.28)';
  ctx.shadowBlur = s * 0.05;
  ctx.shadowOffsetY = s * 0.015;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, s * 0.035, s * 0.03, w - s * 0.07, h - s * 0.07, s * 0.045);
  ctx.fill();
  ctx.restore();
  // left accent stripe
  ctx.save();
  roundRect(ctx, s * 0.035, s * 0.03, w - s * 0.07, h - s * 0.07, s * 0.045);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(s * 0.035, s * 0.03, s * 0.03, h);
  ctx.restore();
  const left = s * 0.035 + pad;
  const right = w - s * 0.035 - pad;
  const top = s * 0.03 + pad * 0.9;
  const bottom = h - s * 0.04 - pad * 0.9;
  const rowH = Math.min(h * 0.12, s * 0.12);
  // header: type icon + key, avatar on the right
  ctx.fillStyle = '#36b37e';
  roundRect(ctx, left, top, rowH * 0.8, rowH * 0.8, rowH * 0.15);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(left + rowH * 0.22, top + rowH * 0.2);
  ctx.lineTo(left + rowH * 0.58, top + rowH * 0.2);
  ctx.lineTo(left + rowH * 0.58, top + rowH * 0.62);
  ctx.lineTo(left + rowH * 0.4, top + rowH * 0.5);
  ctx.lineTo(left + rowH * 0.22, top + rowH * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5e6c84';
  const keyX = left + rowH * 1.05;
  const kfit = fitText(ctx, key, right - rowH * 1.0 - keyX, rowH * 0.8, (px) => `700 ${px}px ${FONT_MONO}`, {
    maxPx: rowH * 0.62,
    minPx: 3,
    lineHeight: 1,
    maxLines: 1,
  });
  drawLines(ctx, kfit, keyX, top + rowH * 0.42, 'left');
  ctx.beginPath();
  ctx.arc(right - rowH * 0.45, top + rowH * 0.4, rowH * 0.45, 0, TAU);
  ctx.fillStyle = PALETTE.coral;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${rowH * 0.36}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('PP', right - rowH * 0.45, top + rowH * 0.42);
  // title
  const titleTop = top + rowH * 1.3;
  const titleBottom = bottom - rowH * 1.35;
  ctx.fillStyle = '#172b4d';
  const fit = fitText(ctx, title, right - left, titleBottom - titleTop, (px) => `700 ${px}px ${FONT_SANS}`, {
    maxPx: s * 0.16,
    lineHeight: 1.22,
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let y = titleTop + fit.lineHeight / 2;
  for (const line of fit.lines) {
    ctx.fillText(line, left, y);
    y += fit.lineHeight;
  }
  // footer: status pill, priority, story points
  const fy = bottom - rowH * 0.5;
  const status = done ? tx({ en: 'DONE', ko: '완료' }) : tx({ en: 'IN PROGRESS', ko: '진행 중' });
  // pill + chevrons (≈1.05 rowH) + points bubble (0.95 rowH) must share the footer row
  fitText(ctx, status, Math.max(1, right - left - rowH * 2.75), rowH * 0.6, (px) => `800 ${px}px ${FONT_SANS}`, {
    maxPx: rowH * 0.42,
    minPx: 3,
    lineHeight: 1,
    maxLines: 1,
  });
  const sw = textWidth(ctx, status) + rowH * 0.6;
  ctx.fillStyle = done ? '#e3fcef' : '#deebff';
  roundRect(ctx, left, fy - rowH * 0.38, sw, rowH * 0.76, rowH * 0.15);
  ctx.fill();
  ctx.fillStyle = done ? '#006644' : '#0747a6';
  ctx.textAlign = 'center';
  ctx.fillText(status, left + sw / 2, fy + 1);
  // priority chevrons
  const px0 = left + sw + rowH * 0.55;
  ctx.strokeStyle = '#ff7452';
  ctx.lineWidth = rowH * 0.11;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let k = 0; k < 2; k++) {
    const yy = fy + rowH * (0.12 - k * 0.24);
    ctx.beginPath();
    ctx.moveTo(px0, yy + rowH * 0.1);
    ctx.lineTo(px0 + rowH * 0.22, yy - rowH * 0.1);
    ctx.lineTo(px0 + rowH * 0.44, yy + rowH * 0.1);
    ctx.stroke();
  }
  // story points bubble
  const sp = ['1', '2', '3', '5', '8', '13'][seed % 6];
  ctx.fillStyle = '#dfe1e6';
  roundRect(ctx, right - rowH * 0.95, fy - rowH * 0.38, rowH * 0.95, rowH * 0.76, rowH * 0.38);
  ctx.fill();
  ctx.fillStyle = '#42526e';
  ctx.font = `800 ${rowH * 0.44}px ${FONT_SANS}`;
  ctx.fillText(sp, right - rowH * 0.475, fy + 1);
}

// ───────────────────────────── arrow (wayfinding) ─────────────────────────────
function drawArrowSign(c: Canvas2D, p: Parsed): void {
  const { ctx, w, h } = c;
  const s = Math.min(w, h);
  const bg = p.accent ? mixHex(p.accent, '#101820', 0.35) : '#1f3b4d';
  const r = s * 0.12;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = s * 0.04;
  ctx.shadowOffsetY = s * 0.015;
  ctx.fillStyle = bg;
  roundRect(ctx, s * 0.03, s * 0.03, w - s * 0.06, h - s * 0.07, r);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = s * 0.02;
  roundRect(ctx, s * 0.07, s * 0.07, w - s * 0.14, h - s * 0.15, r * 0.75);
  ctx.stroke();
  const ang = p.arrow ?? 0;
  const hasText = p.text.trim().length > 0;
  // arrow box: left/right of the text on wide signs, above it on tall ones
  const pointsLeft = Math.cos(ang) < -0.3;
  interface ArrowLayout { ax: number; ay: number; asz: number; tx0: number; ty0: number; tw: number; th: number; side: boolean }
  const sideBySide = (): ArrowLayout => {
    const asz = Math.min(h * 0.62, w * 0.3);
    const margin = s * 0.16;
    const tw = Math.max(1, w - margin * 2 - asz - s * 0.12);
    return {
      asz,
      ax: pointsLeft ? margin + asz / 2 : w - margin - asz / 2,
      ay: h / 2 - s * 0.005,
      tx0: pointsLeft ? margin + asz + s * 0.12 : margin,
      tw,
      ty0: s * 0.14,
      th: Math.max(1, h - s * 0.3),
      side: true,
    };
  };
  const stacked = (): ArrowLayout => {
    const asz = Math.min(w * 0.6, h * 0.4);
    const ay = s * 0.14 + asz / 2;
    const ty0 = ay + asz / 2 + s * 0.08;
    return { asz, ax: w / 2, ay, tx0: s * 0.14, tw: Math.max(1, w - s * 0.28), ty0, th: Math.max(1, h - ty0 - s * 0.16), side: false };
  };
  const textFont = (px: number): string => `800 ${px}px ${FONT_SANS}`;
  const fitIn = (l: ArrowLayout): FitResult => fitText(ctx, p.text, l.tw, l.th, textFont, { maxPx: l.th * 0.75, lineHeight: 1.12 });
  let lay: ArrowLayout;
  let fit: FitResult | null = null;
  if (!hasText) {
    lay = { ax: w / 2, ay: h / 2, asz: s * 0.7, tx0: 0, ty0: 0, tw: 0, th: 0, side: false };
  } else if (w >= h * 2) {
    lay = sideBySide();
  } else if (w < h) {
    lay = stacked();
  } else {
    // in between: whichever layout lets the text be bigger
    const a = sideBySide();
    const b = stacked();
    const fa = fitIn(a);
    const fb = fitIn(b);
    [lay, fit] = fb.px > fa.px * 1.1 ? [b, fb] : [a, fa];
  }
  const { ax, ay, asz, tx0, ty0, tw, th } = lay;
  // arrow glyph (drawn pointing right, rotated)
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(-ang);
  ctx.fillStyle = p.accent ?? '#ffd84d';
  const a = asz / 2;
  ctx.beginPath();
  ctx.moveTo(a, 0);
  ctx.lineTo(a * 0.05, -a * 0.82);
  ctx.lineTo(a * 0.05, -a * 0.34);
  ctx.lineTo(-a * 0.95, -a * 0.34);
  ctx.lineTo(-a * 0.95, a * 0.34);
  ctx.lineTo(a * 0.05, a * 0.34);
  ctx.lineTo(a * 0.05, a * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (hasText) {
    ctx.fillStyle = '#ffffff';
    fit ??= fitIn(lay);
    ctx.font = textFont(fit.px);
    const wide = lay.side;
    const alignLeft = wide && pointsLeft;
    drawLines(ctx, fit, wide ? (alignLeft ? tx0 : tx0 + tw) : tx0 + tw / 2, ty0 + th / 2, wide ? (alignLeft ? 'left' : 'right') : 'center');
  }
}

// ───────────────────────────── label (engraved plate) ─────────────────────────────
function drawLabel(c: Canvas2D, p: Parsed, seed: number): void {
  const { ctx, w, h } = c;
  const s = Math.min(w, h);
  // brushed metal: base gradient + per-row streaks
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#d9dee3');
  base.addColorStop(0.5, '#b9c0c7');
  base.addColorStop(1, '#a3abb3');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const streak = fbm(256, h, 1, Math.max(2, Math.round(h / 3)), 2, seed, 0.6);
  for (let y = 0; y < h; y++) {
    const v = streak[y * 256] - 0.5;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v * 0.3})` : `rgba(0,0,0,${-v * 0.2})`;
    ctx.fillRect(0, y, w, 1);
  }
  if (p.accent) {
    ctx.fillStyle = p.accent;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
  // bevel
  const bv = Math.max(2, s * 0.05);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(0, 0, w, bv);
  ctx.fillRect(0, 0, bv, h);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, h - bv, w, bv);
  ctx.fillRect(w - bv, 0, bv, h);
  // screws
  const sr = s * 0.07;
  const inset = s * 0.16;
  const screws = w > h * 2.2 ? [[inset, h / 2], [w - inset, h / 2]] : [[inset, inset], [w - inset, inset], [inset, h - inset], [w - inset, h - inset]];
  for (const [sx, sy] of screws) {
    const g = ctx.createRadialGradient(sx - sr * 0.3, sy - sr * 0.3, sr * 0.1, sx, sy, sr);
    g.addColorStop(0, '#f2f4f6');
    g.addColorStop(1, '#7d858d');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,45,50,0.7)';
    ctx.lineWidth = Math.max(1, sr * 0.25);
    ctx.beginPath();
    ctx.moveTo(sx - sr * 0.6, sy - sr * 0.2);
    ctx.lineTo(sx + sr * 0.6, sy + sr * 0.2);
    ctx.stroke();
  }
  // engraved text (letter-spaced 0.06 em — included in the fit), clear of the bevel and screw heads
  const font = (px: number): string => `700 ${px}px ${FONT_SANS}`;
  const fitOpts = { maxPx: h * 0.5, lineHeight: 1.12, tracking: 0.06 };
  const gap = s * 0.05;
  const clearX = inset + sr + gap; // inner edge of the screw columns
  let fit = fitText(ctx, p.text, w - clearX * 2, Math.min(h * 0.66, h - (bv + gap) * 2), font, fitOpts);
  if (screws.length === 4) {
    // corner screws also leave a full-width band between the screw rows: use it if text gets bigger
    const band = fitText(ctx, p.text, w - (bv + gap) * 2, h - clearX * 2, font, fitOpts);
    if (band.px > fit.px) fit = band;
    ctx.font = font(fit.px);
    setLetterSpacing(ctx, fit.spacing);
  }
  ctx.save();
  ctx.translate(Math.max(1, fit.px * 0.035), Math.max(1, fit.px * 0.035));
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  drawLines(ctx, fit, w / 2, h / 2);
  ctx.restore();
  ctx.fillStyle = '#2a2f35';
  drawLines(ctx, fit, w / 2, h / 2);
  setLetterSpacing(ctx, 0);
}

// ───────────────────────────── neon ─────────────────────────────
const NEON_DEFAULTS = [ACCENTS.pink, ACCENTS.cyan, ACCENTS.amber, ACCENTS.lime, ACCENTS.coral];

function drawNeon(c: Canvas2D, p: Parsed, seed: number): void {
  const { ctx, w, h } = c;
  const col = p.accent ?? NEON_DEFAULTS[seed % NEON_DEFAULTS.length];
  const s = Math.min(w, h);
  ctx.clearRect(0, 0, w, h);
  // smoked-acrylic backboard so the tubes read on bright walls too
  const r = s * 0.1;
  ctx.fillStyle = 'rgba(14,16,24,0.92)';
  roundRect(ctx, s * 0.02, s * 0.02, w - s * 0.04, h - s * 0.04, r);
  ctx.fill();
  ctx.save();
  roundRect(ctx, s * 0.02, s * 0.02, w - s * 0.04, h - s * 0.04, r);
  ctx.clip();
  // faint coloured spill on the board
  const spill = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.6);
  spill.addColorStop(0, mixHex(col, '#0e1018', 0.72));
  spill.addColorStop(1, 'rgba(14,16,24,0)');
  ctx.fillStyle = spill;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = Math.max(1.5, s * 0.012);
  roundRect(ctx, s * 0.035, s * 0.035, w - s * 0.07, h - s * 0.07, r * 0.85);
  ctx.stroke();
  // standoff screws
  ctx.fillStyle = 'rgba(200,205,215,0.55)';
  for (const [x, y] of [[s * 0.09, s * 0.09], [w - s * 0.09, s * 0.09], [s * 0.09, h - s * 0.09], [w - s * 0.09, h - s * 0.09]]) {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.022, 0, TAU);
    ctx.fill();
  }
  const pad = s * 0.17;
  const neonFont = (px: number): string => `700 ${px}px ${FONT_ROUND}`;
  const neonOpts = { maxPx: h * 0.62, lineHeight: 1.15 };
  // the bloom stroke reaches ≈0.0825 em past the glyph outline: refit with that room (it can only shrink)
  let fit = fitText(ctx, p.text, w - pad * 2, h - pad * 2, neonFont, neonOpts);
  const glow = Math.max(2.2, fit.px * 0.0825) * 2;
  fit = fitText(ctx, p.text, Math.max(1, w - pad * 2 - glow), Math.max(1, h - pad * 2 - glow), neonFont, neonOpts);
  const lw = Math.max(2, fit.px * 0.075);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // wide bloom
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = fit.px * 0.55;
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = lw * 2.2;
  drawLines(ctx, fit, w / 2, h / 2, 'center', true);
  ctx.restore();
  // tube
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = fit.px * 0.18;
  ctx.strokeStyle = mixHex(col, '#ffffff', 0.25);
  ctx.lineWidth = lw * 1.15;
  drawLines(ctx, fit, w / 2, h / 2, 'center', true);
  ctx.restore();
  // hot core
  ctx.strokeStyle = mixHex(col, '#ffffff', 0.7);
  ctx.lineWidth = lw * 0.42;
  drawLines(ctx, fit, w / 2, h / 2, 'center', true);
}
