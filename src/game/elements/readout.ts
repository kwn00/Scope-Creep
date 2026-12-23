/**
 * Face of the scale terminal: seven-segment value and target, a state pictogram (▲ more, ▼ less, ✓ right), a
 * 32-step load bar and the small print of a real weighing indicator. Language-neutral, drawn on black: the canvas
 * is the emission of a glass surface.
 */
export const INDICATOR_ASPECT = 2.72;

export interface Reading {
  value: number;
  lo: number;
  hi: number | null;
  active: boolean;
  /** The number is still running. */
  settling?: boolean;
}

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd',
  '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g',
};

/** One seven-segment digit in the box (x, y, w, h), leaning 5°; unlit segments stay faintly visible. */
function seg7(c: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number, lit: string, ghost: string): void {
  const t = w * 0.225;
  const g = t * 0.13;
  const lean = 0.085;
  const poly = (pts: Array<[number, number]>): void => {
    c.beginPath();
    pts.forEach(([px, py], i) => {
      const X = x + px + (h - py) * lean, Y = y + py;
      if (i === 0) c.moveTo(X, Y);
      else c.lineTo(X, Y);
    });
    c.closePath();
    c.fill();
  };
  const hs = (yy: number): Array<[number, number]> => [
    [t / 2 + g, yy], [t + g, yy - t / 2], [w - t - g, yy - t / 2], [w - t / 2 - g, yy], [w - t - g, yy + t / 2], [t + g, yy + t / 2],
  ];
  const vs = (xx: number, y0: number, y1: number): Array<[number, number]> => [
    [xx, y0 + g + t / 2], [xx + t / 2, y0 + g + t], [xx + t / 2, y1 - g - t], [xx, y1 - g - t / 2], [xx - t / 2, y1 - g - t], [xx - t / 2, y0 + g + t],
  ];
  const segs: Record<string, Array<[number, number]>> = {
    a: hs(t / 2), g: hs(h / 2), d: hs(h - t / 2),
    f: vs(t / 2, 0, h / 2), b: vs(w - t / 2, 0, h / 2), e: vs(t / 2, h / 2, h), c: vs(w - t / 2, h / 2, h),
  };
  const on = SEGMENTS[ch] ?? '';
  c.fillStyle = ghost;
  for (const k of 'abcdefg') if (!on.includes(k)) poly(segs[k]);
  c.fillStyle = lit;
  for (const k of on) poly(segs[k]);
}

const SMALL = "600 {px}px 'Helvetica Neue','Inter','Noto Sans KR',Arial,sans-serif";

export function drawIndicator(c: CanvasRenderingContext2D, W: number, H: number, s: Reading): void {
  const k = H / 376;
  const lit = s.active ? '#66ffa6' : '#ff7a4a';
  const dim = s.active ? '#2f9c62' : '#b4522f';
  const ghost = s.active ? '#0a1f14' : '#22100a';
  c.globalAlpha = 1;
  c.fillStyle = '#020303';
  c.fillRect(0, 0, W, H);

  // small print along the top
  const small = (px: number): string => SMALL.replace('{px}', String(px * k));
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = small(19);
  c.fillStyle = dim;
  c.fillText('P&P  SCALE-O-MATIC 40', 30 * k, 26 * k);
  c.textAlign = 'right';
  const under = s.value < s.lo;
  const flags: Array<[string, boolean]> = [['NET', true], ['STABLE', !s.settling], ['LOW', !s.active && under], ['HIGH', !s.active && !under], ['OK', s.active]];
  let fx = W - 30 * k;
  for (const [t, on] of [...flags].reverse()) {
    c.fillStyle = on ? lit : ghost;
    c.fillText(t, fx, 26 * k);
    fx -= c.measureText(t).width + 26 * k;
  }
  c.fillStyle = ghost;
  c.fillRect(30 * k, 47 * k, W - 60 * k, 2 * k);

  // pictogram
  const cx = 92 * k, cy = 178 * k, r = 56 * k;
  c.strokeStyle = c.fillStyle = lit;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  if (s.active) {
    c.lineWidth = 9 * k;
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.lineWidth = 15 * k;
    c.moveTo(cx - r * 0.46, cy + r * 0.02);
    c.lineTo(cx - r * 0.1, cy + r * 0.38);
    c.lineTo(cx + r * 0.48, cy - r * 0.34);
    c.stroke();
  } else {
    const d = under ? 1 : -1;
    c.moveTo(cx, cy - d * r * 0.95);
    c.lineTo(cx + r * 0.92, cy + d * r * 0.02);
    c.lineTo(cx + r * 0.36, cy + d * r * 0.02);
    c.lineTo(cx + r * 0.36, cy + d * r * 0.92);
    c.lineTo(cx - r * 0.36, cy + d * r * 0.92);
    c.lineTo(cx - r * 0.36, cy + d * r * 0.02);
    c.lineTo(cx - r * 0.92, cy + d * r * 0.02);
    c.closePath();
    c.fill();
  }

  // VALUE / TARGET kg   (window plates: VALUE kg  LO–HI)
  const val = String(Math.max(0, Math.round(s.value)));
  const tgt = s.hi !== null ? [String(s.lo), String(s.hi)] : [String(s.lo)];
  const unitW = 0.78, sepW = 0.6, tScale = 0.72;
  const nTgt = tgt.reduce((n, t) => n + t.length, 0) + (tgt.length - 1) * sepW;
  const units = val.length + 0.3 + (s.hi !== null ? unitW + 0.35 + nTgt * tScale : sepW * tScale + 0.2 + nTgt * tScale + 0.1 + 0.88);
  const x0 = 178 * k;
  const avail = W - x0 - 34 * k;
  const pitch = Math.min(138 * k, avail / units);
  const dh = Math.min(218 * k, pitch / 0.54);
  const dw = pitch * 0.82;
  const top = 178 * k - dh / 2;
  const tp = pitch * tScale, tdh = dh * tScale, tdw = dw * tScale, ty = top + dh - tdh;
  let x = x0 + Math.max(0, avail - units * pitch) / 2;
  for (const ch of val) { seg7(c, ch, x, top, dw, dh, lit, ghost); x += pitch; }
  x += pitch * 0.3;
  const unit = (ux: number, h: number): void => {
    c.fillStyle = lit;
    c.font = small((h * 0.52) / k).replace('600', '800');
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillText('kg', ux, top + dh);
  };
  const slash = (sx: number): void => {
    const w = tp * sepW * 0.8, t = tp * 0.13;
    c.fillStyle = dim;
    c.beginPath();
    c.moveTo(sx + w, ty);
    c.lineTo(sx + w + t, ty);
    c.lineTo(sx + t, ty + tdh);
    c.lineTo(sx, ty + tdh);
    c.closePath();
    c.fill();
  };
  if (s.hi === null) {
    slash(x);
    x += tp * sepW + pitch * 0.2;
    for (const ch of tgt[0]) { seg7(c, ch, x, ty, tdw, tdh, dim, ghost); x += tp; }
    unit(x + pitch * 0.1, tdh);
  } else {
    unit(x, tdh);
    x += pitch * (unitW + 0.35);
    tgt.forEach((t, i) => {
      if (i > 0) {
        c.fillStyle = dim;
        c.fillRect(x + tp * 0.08, ty + tdh * 0.46, tp * sepW * 0.7, tdh * 0.08);
        x += tp * sepW;
      }
      for (const ch of t) { seg7(c, ch, x, ty, tdw, tdh, dim, ghost); x += tp; }
    });
  }

  // load bar: progress towards the minimum, or where the load is on a scale that shows the allowed window
  const n = 32, bx = 30 * k, bw = W - 60 * k, by = 316 * k, bh = 30 * k;
  const cell = bw / n;
  const span = s.hi === null ? Math.max(1, s.lo) : Math.max(1, s.hi * 1.25);
  for (let i = 0; i < n; i++) {
    const at = ((i + 0.5) / n) * span;
    const on = s.value > 0 && at <= s.value;
    const inside = s.hi !== null && at >= s.lo && at <= s.hi;
    c.fillStyle = on ? lit : inside ? dim : ghost;
    c.fillRect(bx + i * cell + 2.5 * k, by + (inside || s.hi === null ? 0 : bh * 0.3), cell - 5 * k, inside || s.hi === null ? bh : bh * 0.7);
  }
  if (s.hi !== null) {
    c.fillStyle = lit;
    const mx = bx + bw * Math.max(0, Math.min(1, s.value / span));
    c.beginPath();
    c.moveTo(mx, by - 4 * k);
    c.lineTo(mx - 9 * k, by - 20 * k);
    c.lineTo(mx + 9 * k, by - 20 * k);
    c.closePath();
    c.fill();
  }
}
