/**
 * "Parallax Display": the vector typeface of the supergraphics. Letters are single lines with a weight, drawn on a
 * grid of 1 (width) × 1 (cap height) with rounded turns, in the tradition of engraved and stencilled signage. Drawn
 * for this game. A glyph is a list of strokes; a stroke is a list of points, the third number rounds the turn.
 */
import type { V2 } from './mesh';

type P = [number, number, number?];
interface Glyph { w: number; s: P[][] }

const R = 0.36; // turn radius of the round letters
const loop = (x0: number, y0: number, x1: number, y1: number, r = R): P[] => [[(x0 + x1) / 2, y0], [x1, y0, r], [x1, y1, r], [x0, y1, r], [x0, y0, r], [(x0 + x1) / 2, y0]];
const W = 0.56;

const G: Record<string, Glyph> = {
  A: { w: 0.62, s: [[[0, 0], [0.31, 1], [0.62, 0]], [[0.12, 0.3], [0.5, 0.3]]] },
  B: { w: W, s: [[[0, 0], [0, 1], [0.5, 1, 0.24], [0.5, 0.53, 0.24], [0, 0.53]], [[0, 0.53], [W, 0.53, 0.26], [W, 0, 0.26], [0, 0]]] },
  C: { w: W, s: [[[W, 0.7], [W, 1, R], [0, 1, R], [0, 0, R], [W, 0, R], [W, 0.3]]] },
  D: { w: W, s: [[[0, 0], [0, 1], [W, 1, R], [W, 0, R], [0, 0], [0, 0.1]]] },
  E: { w: 0.48, s: [[[0.48, 1], [0, 1], [0, 0], [0.48, 0]], [[0, 0.52], [0.42, 0.52]]] },
  F: { w: 0.46, s: [[[0.46, 1], [0, 1], [0, 0]], [[0, 0.5], [0.4, 0.5]]] },
  G: { w: 0.58, s: [[[0.58, 0.8], [0.58, 1, R], [0, 1, R], [0, 0, R], [0.58, 0, R], [0.58, 0.4], [0.34, 0.4]]] }, // a wide mouth: it must stay open in stencil letters
  H: { w: W, s: [[[0, 0], [0, 1]], [[W, 0], [W, 1]], [[0, 0.51], [W, 0.51]]] },
  I: { w: 0, s: [[[0, 0], [0, 1]]] },
  J: { w: 0.44, s: [[[0.44, 1], [0.44, 0, R], [0, 0, 0.3], [0, 0.26]]] },
  K: { w: 0.56, s: [[[0, 0], [0, 1]], [[0.54, 1], [0.02, 0.44]], [[0.2, 0.62], [0.56, 0]]] },
  L: { w: 0.46, s: [[[0, 1], [0, 0], [0.46, 0]]] },
  M: { w: 0.74, s: [[[0, 0], [0, 1], [0.37, 0.32], [0.74, 1], [0.74, 0]]] },
  N: { w: 0.58, s: [[[0, 0], [0, 1], [0.58, 0], [0.58, 1]]] },
  O: { w: 0.58, s: [loop(0, 0, 0.58, 1)] },
  P: { w: 0.54, s: [[[0, 0], [0, 1], [0.54, 1, 0.28], [0.54, 0.44, 0.28], [0, 0.44]]] },
  Q: { w: 0.58, s: [loop(0, 0, 0.58, 1), [[0.34, 0.24], [0.62, -0.08]]] },
  R: { w: 0.56, s: [[[0, 0], [0, 1], [0.54, 1, 0.27], [0.54, 0.47, 0.27], [0, 0.47]], [[0.28, 0.47], [0.57, 0]]] },
  S: { w: 0.54, s: [[[0.53, 0.72], [0.53, 1, 0.3], [0, 1, 0.3], [0, 0.53, 0.26], [0.54, 0.5, 0.26], [0.54, 0, 0.3], [0, 0, 0.3], [0, 0.29]]] },
  T: { w: 0.56, s: [[[0, 1], [0.56, 1]], [[0.28, 1], [0.28, 0]]] },
  U: { w: W, s: [[[0, 1], [0, 0, R], [W, 0, R], [W, 1]]] },
  V: { w: 0.6, s: [[[0, 1], [0.3, 0], [0.6, 1]]] },
  W: { w: 0.86, s: [[[0, 1], [0.2, 0], [0.43, 0.8], [0.66, 0], [0.86, 1]]] },
  X: { w: 0.58, s: [[[0, 0], [0.58, 1]], [[0, 1], [0.58, 0]]] },
  Y: { w: 0.58, s: [[[0, 1], [0.29, 0.44], [0.58, 1]], [[0.29, 0.46], [0.29, 0]]] },
  Z: { w: 0.52, s: [[[0, 1], [0.52, 1], [0, 0], [0.52, 0]]] },
  0: { w: 0.56, s: [loop(0, 0, 0.56, 1)] },
  1: { w: 0.26, s: [[[0, 0.76], [0.26, 1], [0.26, 0]]] },
  2: { w: 0.54, s: [[[0, 0.72], [0, 1, 0.3], [0.54, 1, 0.3], [0.54, 0.53, 0.27], [0, 0.47, 0.27], [0, 0], [0.54, 0]]] },
  3: { w: 0.54, s: [[[0, 0.76], [0, 1, 0.28], [0.52, 1, 0.26], [0.52, 0.53, 0.26], [0.2, 0.53]], [[0.2, 0.53], [0.54, 0.53, 0.27], [0.54, 0, 0.27], [0, 0, 0.28], [0, 0.25]]] },
  4: { w: 0.58, s: [[[0.42, 0], [0.42, 1], [0, 0.27], [0.58, 0.27]]] },
  5: { w: 0.54, s: [[[0.5, 1], [0.04, 1], [0.02, 0.55], [0.54, 0.62, 0.28], [0.54, 0, 0.3], [0, 0, 0.3], [0, 0.22]]] },
  6: { w: 0.55, s: [[[0.5, 1], [0, 1, 0.42], [0, 0, 0.3], [0.55, 0, 0.28], [0.55, 0.58, 0.28], [0, 0.58, 0.28], [0, 0.3]]] },
  7: { w: 0.52, s: [[[0, 1], [0.52, 1], [0.16, 0]]] },
  8: { w: 0.55, s: [loop(0.02, 0.53, 0.53, 1, 0.24), loop(0, 0, 0.55, 0.53, 0.27)] },
  9: { w: 0.55, s: [[[0.05, 0], [0.55, 0, 0.42], [0.55, 1, 0.3], [0, 1, 0.28], [0, 0.42, 0.28], [0.55, 0.42, 0.28], [0.55, 0.7]]] },
  '.': { w: 0, s: [[[0, 0], [0, 0.002]]] },
  ',': { w: 0.02, s: [[[0.02, 0.02], [-0.03, -0.14]]] },
  ':': { w: 0, s: [[[0, 0.1], [0, 0.102]], [[0, 0.6], [0, 0.602]]] },
  '-': { w: 0.28, s: [[[0, 0.45], [0.28, 0.45]]] },
  '+': { w: 0.44, s: [[[0, 0.48], [0.44, 0.48]], [[0.22, 0.26], [0.22, 0.7]]] },
  '=': { w: 0.42, s: [[[0, 0.34], [0.42, 0.34]], [[0, 0.62], [0.42, 0.62]]] },
  '/': { w: 0.36, s: [[[0, -0.06], [0.36, 1.06]]] },
  '%': { w: 0.74, s: [loop(0, 0.58, 0.26, 1, 0.13), loop(0.48, 0, 0.74, 0.42, 0.13), [[0.14, 0], [0.6, 1]]] },
  '&': { w: 0.62, s: [[[0.62, 0], [0.1, 0.72, 0.16], [0.1, 1, 0.16], [0.44, 1, 0.17], [0.44, 0.66, 0.17], [0, 0.42, 0.2], [0, 0, 0.22], [0.58, 0, 0.24], [0.6, 0.42]]] },
  '!': { w: 0, s: [[[0, 0.32], [0, 1]], [[0, 0], [0, 0.002]]] },
  '?': { w: 0.5, s: [[[0, 0.74], [0, 1, 0.27], [0.5, 1, 0.27], [0.5, 0.56, 0.2], [0.25, 0.48, 0.12], [0.25, 0.3]], [[0.25, 0], [0.25, 0.002]]] },
  '#': { w: 0.58, s: [[[0.14, 0], [0.22, 1]], [[0.38, 0], [0.46, 1]], [[0, 0.32], [0.55, 0.32]], [[0.04, 0.68], [0.6, 0.68]]] },
  '×': { w: 0.4, s: [[[0, 0.2], [0.4, 0.62]], [[0, 0.62], [0.4, 0.2]]] },
  '°': { w: 0.2, s: [loop(0, 0.78, 0.2, 1, 0.1)] },
  '→': { w: 0.8, s: [[[0, 0.48], [0.76, 0.48]], [[0.46, 0.8], [0.78, 0.48], [0.46, 0.16]]] },
  '←': { w: 0.8, s: [[[0.04, 0.48], [0.8, 0.48]], [[0.34, 0.8], [0.02, 0.48], [0.34, 0.16]]] },
  '↑': { w: 0.64, s: [[[0.32, 0], [0.32, 0.96]], [[0, 0.64], [0.32, 0.98], [0.64, 0.64]]] },
  '↓': { w: 0.64, s: [[[0.32, 1], [0.32, 0.04]], [[0, 0.36], [0.32, 0.02], [0.64, 0.36]]] },
};

export interface TextStroke { pts: V2[]; closed: boolean; /** Cut at the base line and the cap height (false: tails that hang below). */ cut: boolean }

/** Points of a stroke with its turns rounded. */
function smooth(s: P[], sx: number, h: number): V2[] {
  const q = s.map(([x, y, r]): [number, number, number] => [x * sx, y * h, (r ?? 0) * Math.min(sx, h)]);
  const out: V2[] = [[q[0][0], q[0][1]]];
  for (let i = 1; i + 1 < q.length; i++) {
    const [bx, by, r] = q[i];
    if (!(r > 0)) { out.push([bx, by]); continue; }
    const a = q[i - 1], c = q[i + 1];
    const l1 = Math.hypot(a[0] - bx, a[1] - by), l2 = Math.hypot(c[0] - bx, c[1] - by);
    const d1: V2 = [(a[0] - bx) / l1, (a[1] - by) / l1], d2: V2 = [(c[0] - bx) / l2, (c[1] - by) / l2];
    // room for both turns on a shared side
    const t = Math.min(r, l1 * (i === 1 ? 1 : 0.5), l2 * (i + 2 === q.length ? 1 : 0.5));
    const n = Math.max(3, Math.min(10, Math.round(t / (0.05 * h)) + 3));
    // superelliptic turn: a little squarer than a circle
    for (let k = 0; k <= n; k++) {
      const a0 = (k / n) * Math.PI / 2;
      const u = 1 - Math.pow(Math.sin(a0), 0.94), v = 1 - Math.pow(Math.cos(a0), 0.94);
      out.push([bx + d1[0] * t * u + d2[0] * t * v, by + d1[1] * t * u + d2[1] * t * v]);
    }
  }
  const e = q[q.length - 1];
  out.push([e[0], e[1]]);
  return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-5);
}

/**
 * Strokes of a line of text with its baseline at y = 0, starting at x = 0. `weight` = line width in cap heights;
 * strokes are inset so that the letters keep the height `h`.
 */
export function layoutText(text: string, h: number, o: { weight?: number; width?: number; track?: number } = {}): { strokes: TextStroke[]; width: number; line: number } {
  const w = (o.weight ?? 0.17) * h;
  const sx = h * (o.width ?? 1);
  const inner = h - w;
  const gap = (o.track ?? 0.1) * h;
  const strokes: TextStroke[] = [];
  let x = 0;
  for (const ch of text.toUpperCase()) {
    if (ch === ' ') { x += h * 0.34 * (o.width ?? 1) + gap; continue; }
    const g = G[ch];
    if (!g) continue;
    for (const s of g.s) {
      const pts = smooth(s, sx, inner).map((p): V2 => [x + w / 2 + p[0], w / 2 + p[1]]);
      const a = pts[0], b = pts[pts.length - 1];
      const closed = pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4;
      const cut = !'Q,/'.includes(ch);
      if (closed) strokes.push({ pts: pts.slice(0, -1), closed, cut });
      else {
        // ends reach the line they stand on; slanted ones run past it and are cut off level
        const end = (p: V2, q: V2, y: number): V2 => {
          const l = Math.hypot(p[0] - q[0], p[1] - q[1]);
          if (l < 1e-6) return p;
          const d: V2 = [(p[0] - q[0]) / l, (p[1] - q[1]) / l];
          const straight = Math.abs(d[0]) < 0.02 || Math.abs(d[1]) < 0.02;
          const k = straight ? w / 2 : y < 0.001 || y > 0.999 ? w * 1.1 : 0;
          return [p[0] + d[0] * k, p[1] + d[1] * k];
        };
        const o = pts.slice();
        const dot = pts.length === 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < w * 0.05;
        if (!dot) {
          o[0] = end(pts[0], pts[1], s[0][1]);
          o[o.length - 1] = end(b, pts[pts.length - 2], s[s.length - 1][1]);
        }
        strokes.push({ pts: o, closed, cut: cut && !dot });
      }
    }
    x += g.w * sx + w + gap;
  }
  return { strokes, width: Math.max(0, x - gap), line: w };
}

/** Stroke → triangles (corner lists), flat ends, corners mitred up to `miter` line widths. */
export function strokeTriangles(pts: V2[], w: number, closed: boolean, out: V2[], miter = 1.5): void {
  const n = pts.length;
  if (n === 1 || (n === 2 && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < w * 0.05)) {
    // a dot
    const [x, y] = pts[0];
    const r = w * 0.56;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2;
      out.push([x, y], [x + r * Math.cos(a), y + r * Math.sin(a)], [x + r * Math.cos(b), y + r * Math.sin(b)]);
    }
    return;
  }
  const m = closed ? n : n - 1;
  const D: V2[] = [];
  for (let i = 0; i < m; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    D.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
  }
  const L: V2[] = [], Q: V2[] = [];
  for (let i = 0; i < n; i++) {
    const a = D[i > 0 ? i - 1 : closed ? m - 1 : 0], b = D[i < m ? i : closed ? 0 : m - 1];
    const na: V2 = [-a[1], a[0]], nb: V2 = [-b[1], b[0]];
    let mx = na[0] + nb[0], my = na[1] + nb[1];
    const l = Math.hypot(mx, my);
    if (l < 1e-6) { mx = nb[0]; my = nb[1]; } else { mx /= l; my /= l; }
    const k = Math.min(miter, 1 / Math.max(0.05, mx * nb[0] + my * nb[1]));
    L.push([pts[i][0] + (mx * k * w) / 2, pts[i][1] + (my * k * w) / 2]);
    Q.push([pts[i][0] - (mx * k * w) / 2, pts[i][1] - (my * k * w) / 2]);
  }
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n;
    out.push(Q[i], Q[j], L[j], Q[i], L[j], L[i]);
  }
}
