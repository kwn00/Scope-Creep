/**
 * Low-level helpers for the procedural art pipeline: deterministic PRNG, tileable noise,
 * canvas creation, height → normal conversion and texture finishing.
 *
 * Nothing here touches the DOM at import time (the test runner imports level modules in Node).
 */
import * as THREE from 'three';

// ───────────────────────────── fonts ─────────────────────────────
/** Main UI/sign font stack. Korean-capable fallbacks included. */
export const FONT_SANS =
  "'Pretendard','Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic','Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
/** Handwritten-ish stack for sticky notes (falls back to the sans stack, which still reads fine). */
export const FONT_HAND =
  "'Segoe Print','Bradley Hand','Chalkboard SE','Comic Sans MS','Nanum Pen Script','Gaegu'," + FONT_SANS;
export const FONT_SERIF =
  "'Didot','Bodoni 72','Georgia','Times New Roman','Noto Serif KR','AppleMyungjo',serif," + FONT_SANS;
export const FONT_MONO = "'JetBrains Mono','SF Mono','Menlo','Consolas','D2Coding',monospace";
export const FONT_ROUND =
  "'Arial Rounded MT Bold','Varela Round','Nunito','Quicksand'," + FONT_SANS;

// ───────────────────────────── palette ─────────────────────────────
export const PALETTE = {
  teal: '#3fa7a0',
  tealDeep: '#2a7c78',
  coral: '#ff7a5c',
  coralDeep: '#e65a3f',
  mustard: '#f2b638',
  navy: '#26364d',
  ink: '#1f2a3a',
  paper: '#fbfaf6',
  offWhite: '#ece6dc',
} as const;

/** Named accents usable in sign text via a leading `[name]` tag. */
export const ACCENTS: Record<string, string> = {
  teal: '#35c7bd',
  cyan: '#38d9ff',
  coral: '#ff7a5c',
  red: '#ff4d5e',
  pink: '#ff5fa2',
  amber: '#ffb238',
  yellow: '#ffe14d',
  lime: '#9cf05a',
  green: '#3ee07a',
  blue: '#4d8bff',
  purple: '#a67bff',
  white: '#f4f4f4',
};

// ───────────────────────────── PRNG / hashing ─────────────────────────────
/** Small, fast, deterministic PRNG (mulberry32). Returns floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a string hash → uint32. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ───────────────────────────── tileable noise ─────────────────────────────
/**
 * Fractal value noise that tiles seamlessly over a w×h canvas.
 * `cellsX/cellsY` = lattice cells across the canvas for the first octave (integers ⇒ seamless).
 * Returns values roughly in [0, 1].
 */
export function fbm(
  w: number,
  h: number,
  cellsX: number,
  cellsY: number,
  octaves: number,
  seed: number,
  gain = 0.5,
): Float32Array {
  const out = new Float32Array(w * h);
  const rand = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cx = Math.max(1, Math.round(cellsX * 2 ** o));
    const cy = Math.max(1, Math.round(cellsY * 2 ** o));
    const lattice = new Float32Array(cx * cy);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
    const sx = cx / w;
    const sy = cy / h;
    for (let y = 0; y < h; y++) {
      const fy = y * sy;
      const iy = Math.floor(fy);
      let ty = fy - iy;
      ty = ty * ty * (3 - 2 * ty);
      const r0 = (iy % cy) * cx;
      const r1 = ((iy + 1) % cy) * cx;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const fx = x * sx;
        const ix = Math.floor(fx);
        let tx = fx - ix;
        tx = tx * tx * (3 - 2 * tx);
        const x0 = ix % cx;
        const x1 = (ix + 1) % cx;
        const a = lattice[r0 + x0];
        const b = lattice[r0 + x1];
        const c = lattice[r1 + x0];
        const d = lattice[r1 + x1];
        const top = a + (b - a) * tx;
        const bot = c + (d - c) * tx;
        out[row + x] += (top + (bot - top) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  const inv = 1 / total;
  for (let i = 0; i < out.length; i++) out[i] *= inv;
  return out;
}

/** Stretch a [0,1] field's contrast around 0.5 and clamp. */
export function contrast(field: Float32Array, k: number): Float32Array {
  for (let i = 0; i < field.length; i++) {
    const v = (field[i] - 0.5) * k + 0.5;
    field[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return field;
}

// ───────────────────────────── canvas ─────────────────────────────
export interface Canvas2D {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

export function makeCanvas(w: number, h: number): Canvas2D {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('2D canvas not available');
  return { canvas, ctx, w: canvas.width, h: canvas.height };
}

export function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  // THREE.Color stores linear values when ColorManagement is on; we want sRGB bytes.
  const s = c.getStyle(THREE.SRGBColorSpace); // "rgb(r,g,b)"
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(s.replace(/\s/g, ''));
  if (!m) return [128, 128, 128];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Mix two sRGB hex colours (simple per-channel lerp in sRGB space, good enough for paint). */
export function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const r = Math.round(A[0] + (B[0] - A[0]) * t);
  const g = Math.round(A[1] + (B[1] - A[1]) * t);
  const bl = Math.round(A[2] + (B[2] - A[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

/**
 * Paint a canvas pixel-by-pixel from a colour callback. `fn(x, y, i)` must write r,g,b(,a) into `px`
 * (0‥255). Used for noise-heavy materials where path drawing would be too slow.
 */
export function paintPixels(
  c: Canvas2D,
  fn: (x: number, y: number, i: number, px: Uint8ClampedArray, o: number) => void,
): void {
  const img = c.ctx.createImageData(c.w, c.h);
  const px = img.data;
  for (let y = 0, i = 0; y < c.h; y++) {
    for (let x = 0; x < c.w; x++, i++) {
      const o = i * 4;
      px[o + 3] = 255;
      fn(x, y, i, px, o);
    }
  }
  c.ctx.putImageData(img, 0, 0);
}

/**
 * Convert a tileable height field into a tangent-space normal map canvas (OpenGL convention,
 * green = +v, matching three.js). `strength` ≈ slope multiplier.
 */
export function heightToNormal(height: Float32Array, w: number, h: number, strength: number): Canvas2D {
  const c = makeCanvas(w, h);
  paintPixels(c, (x, y, i, px, o) => {
    const xl = x === 0 ? w - 1 : x - 1;
    const xr = x === w - 1 ? 0 : x + 1;
    const yu = y === 0 ? h - 1 : y - 1;
    const yd = y === h - 1 ? 0 : y + 1;
    const row = y * w;
    const dx = (height[row + xr] - height[row + xl]) * 0.5;
    // canvas y grows downward, texture v grows upward
    const dy = (height[yd * w + x] - height[yu * w + x]) * 0.5;
    let nx = -dx * strength;
    let ny = dy * strength;
    let nz = 1;
    const inv = 1 / Math.hypot(nx, ny, nz);
    nx *= inv;
    ny *= inv;
    nz *= inv;
    px[o] = (nx * 0.5 + 0.5) * 255;
    px[o + 1] = (ny * 0.5 + 0.5) * 255;
    px[o + 2] = (nz * 0.5 + 0.5) * 255;
    void i;
  });
  return c;
}

/** Read back a canvas' luminance (0‥1) as a height field (e.g. from vector-drawn grooves). */
export function canvasToHeight(c: Canvas2D): Float32Array {
  const data = c.ctx.getImageData(0, 0, c.w, c.h).data;
  const out = new Float32Array(c.w * c.h);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = (data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114) / 255;
  }
  return out;
}

// ───────────────────────────── textures ─────────────────────────────
export const MAX_ANISOTROPY = 8; // three clamps to the GPU's limit

export interface TexOpts {
  srgb?: boolean;          // colour data (default true)
  repeat?: boolean;        // RepeatWrapping (default true)
  mipmaps?: boolean;       // default true
  anisotropy?: number;
}

export function toTexture(source: Canvas2D | HTMLCanvasElement, opts: TexOpts = {}): THREE.CanvasTexture {
  const canvas = source instanceof HTMLCanvasElement ? source : source.canvas;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  const wrap = opts.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapS = wrap;
  t.wrapT = wrap;
  const mips = opts.mipmaps !== false;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = opts.anisotropy ?? MAX_ANISOTROPY;
  t.needsUpdate = true;
  return t;
}

// ───────────────────────────── canvas drawing helpers ─────────────────────────────
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/** Sprinkle `n` soft speckles of a colour (fibres, pores, dust). */
export function speckle(
  c: Canvas2D,
  n: number,
  color: string,
  minR: number,
  maxR: number,
  alpha: number,
  seed: number,
): void {
  const r = rng(seed);
  const { ctx } = c;
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = r() * c.w;
    const y = r() * c.h;
    const rad = minR + (maxR - minR) * r() ** 2;
    ctx.globalAlpha = alpha * (0.4 + 0.6 * r());
    // draw wrapped copies near edges so the texture stays seamless
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * c.w;
        const py = y + oy * c.h;
        if (px < -rad || px > c.w + rad || py < -rad || py > c.h + rad) continue;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

type SpacedCtx = CanvasRenderingContext2D & { letterSpacing?: string };

/**
 * Set canvas letter spacing in px (Chromium ≥ 99, Safari ≥ 17; a no-op where `ctx.letterSpacing` is
 * unsupported). measureText() includes the spacing, so measure AFTER setting it — fitText's
 * `tracking` option does this for you.
 */
export function setLetterSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  const c = ctx as SpacedCtx;
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

/** Current canvas letter spacing in px (0 when unset/unsupported). */
export function getLetterSpacing(ctx: CanvasRenderingContext2D): number {
  const v = parseFloat((ctx as SpacedCtx).letterSpacing ?? '');
  return Number.isFinite(v) ? v : 0;
}

/**
 * Spacing the browser appends AFTER the last glyph of a run (Chromium counts it in measureText and in
 * text alignment, so centred spaced text sits left by half of it). 0 without letter spacing.
 */
function trailingSpacing(ctx: CanvasRenderingContext2D): number {
  const c = ctx as SpacedCtx;
  const cur = c.letterSpacing;
  if (!cur || parseFloat(cur) === 0) return 0;
  const spaced = ctx.measureText('i').width;
  c.letterSpacing = '0px';
  const plain = ctx.measureText('i').width;
  c.letterSpacing = cur;
  return spaced - plain;
}

/**
 * Width a line of text occupies at the current ctx font + letter spacing: the advance width, or the
 * ink extent where glyphs overhang their advance (bold/italic edges).
 */
export function textWidth(ctx: CanvasRenderingContext2D, s: string): number {
  const m = ctx.measureText(s);
  const ink = (m.actualBoundingBoxLeft ?? 0) + (m.actualBoundingBoxRight ?? 0);
  return Math.max(m.width, Number.isFinite(ink) ? ink : 0);
}

// ───────────────────────────── text layout ─────────────────────────────
export interface FitResult {
  lines: string[];
  px: number;
  lineHeight: number;
  /** Letter spacing (px) the lines were measured with — left set on ctx by fitText. */
  spacing: number;
  /** false ⇒ nothing fitted at ≥ minPx, so the text was shrunk further (still inside the box). */
  ok: boolean;
}

/**
 * Word-wrap text to `maxW` at the current ctx font. With `breakWords`, words wider than the line are
 * hard-broken by character; without it they overflow (so fitText can shrink the font instead).
 */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, breakWords = true): string[] {
  const out: string[] = [];
  const width = (s: string): number => textWidth(ctx, s);
  for (const para of text.split('\n')) {
    const tokens = para.split(/(\s+)/).filter((w) => w.length > 0);
    let line = '';
    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        if (line !== '') line += ' ';
        continue;
      }
      if (width(line + token) <= maxW) {
        line += token;
        continue;
      }
      if (line.trim() !== '') {
        out.push(line.trimEnd());
        line = '';
      }
      if (width(token) <= maxW || !breakWords) {
        line = token;
        continue;
      }
      // a single word wider than the box: hard-break by character
      for (const ch of Array.from(token)) {
        if (line !== '' && width(line + ch) > maxW) {
          out.push(line);
          line = ch;
        } else line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  // drop trailing empty lines but keep intentional blank lines in the middle
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}

/**
 * Find the largest font size (≤ maxPx) at which `text` wraps into a box of maxW × maxH.
 * `font(px)` returns the CSS font string for a given pixel size.
 * `tracking` = letter spacing in em (fraction of the font size); it is applied while measuring, so
 * spaced text fits too. Without it, whatever letter spacing ctx already has is measured as-is.
 * On return ctx.font (and letter spacing) are set for the result — reset spacing after drawing.
 * The result always fits the box: if nothing fits at ≥ minPx within maxLines, the text is shrunk
 * below minPx and/or allowed more lines than maxLines (`ok: false`) rather than overflowing.
 */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxH: number,
  font: (px: number) => string,
  opts: { maxPx?: number; minPx?: number; lineHeight?: number; maxLines?: number; tracking?: number } = {},
): FitResult {
  const lh = opts.lineHeight ?? 1.18;
  const minPx = opts.minPx ?? 6;
  const tracking = opts.tracking;
  const apply = (px: number): void => {
    ctx.font = font(px);
    if (tracking !== undefined) setLetterSpacing(ctx, px * tracking);
  };
  // ok = the strict pass (≥ minPx, ≤ maxLines); the fallback pass only has to fit the box
  const attempt = (px: number, breakWords: boolean, ok: boolean): FitResult | null => {
    apply(px);
    const lines = wrapText(ctx, text, maxW, breakWords);
    let widest = 0;
    for (const l of lines) widest = Math.max(widest, textWidth(ctx, l));
    const capOk = !ok || !opts.maxLines || lines.length <= opts.maxLines;
    const fits = lines.length * px * lh <= maxH + 0.5 && widest <= maxW + 0.5 && capOk;
    return fits ? { lines, px, lineHeight: px * lh, spacing: getLetterSpacing(ctx), ok } : null;
  };
  const search = (lo: number, hiPx: number, breakWords: boolean, ok: boolean): FitResult | null => {
    let hi = Math.max(lo, hiPx);
    let best = attempt(lo, breakWords, ok);
    if (!best) return null; // even the smallest size overflows
    const top = attempt(hi, breakWords, ok);
    if (top) return top;
    for (let iter = 0; iter < 14 && hi - lo > 0.5; iter++) {
      const mid = (lo + hi) / 2;
      const r = attempt(mid, breakWords, ok);
      if (r) {
        best = r;
        lo = mid;
      } else hi = mid;
    }
    return best;
  };
  const hiPx = opts.maxPx ?? maxH;
  // prefer shrinking the font over splitting words; only hard-break when nothing else fits; never
  // overflow: last resort ignores minPx/maxLines (tiny text beats spilling off the sign)
  let best =
    search(minPx, hiPx, false, true) ??
    search(minPx, hiPx, true, true) ??
    search(0.5, hiPx, true, false);
  if (!best) {
    apply(0.5);
    best = { lines: wrapText(ctx, text, maxW, true), px: 0.5, lineHeight: 0.5 * lh, spacing: getLetterSpacing(ctx), ok: false };
  }
  apply(best.px);
  return best;
}

/** Draw pre-wrapped lines centred vertically around cy. */
export function drawLines(
  ctx: CanvasRenderingContext2D,
  fit: FitResult,
  x: number,
  cy: number,
  align: CanvasTextAlign = 'center',
  stroke = false,
): void {
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  // letter spacing trails the last glyph: shift so the visible ink is centred / flush right
  const trail = trailingSpacing(ctx);
  const dx = align === 'center' ? trail / 2 : align === 'right' || align === 'end' ? trail : 0;
  const total = fit.lines.length * fit.lineHeight;
  let y = cy - total / 2 + fit.lineHeight / 2;
  for (const line of fit.lines) {
    if (stroke) ctx.strokeText(line, x + dx, y);
    else ctx.fillText(line, x + dx, y);
    y += fit.lineHeight;
  }
}

// ───────────────────────────── shared resource marking ─────────────────────────────
/** Marks GPU resources as shared/cached so `disposeArtObject` (and well-behaved callers) leave them alone. */
export function markShared<T extends { userData: Record<string, unknown> }>(o: T): T {
  o.userData.shared = true;
  return o;
}
