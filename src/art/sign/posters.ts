/**
 * The company's motivational posters: original illustrations in the manner of mid-century screen prints (few inks,
 * flat shapes, airbrushed grain). A picture is chosen by what the English text talks about. Metres, origin top
 * left, y down; every picture composes itself for the format it gets.
 */
import { brandMark, type Ctx, grain, linear, radial, type Rng, stipple } from './paint';

const TAU = Math.PI * 2;

export interface Palette {
  /** Paper / caption field, caption ink, small print. */
  field: string;
  ink: string;
  accent: string;
}

interface Scene {
  match: RegExp;
  palette: Palette;
  draw(c: Ctx, w: number, h: number, r: Rng): void;
}

// ───────────────────────────── drawing vocabulary ─────────────────────────────

function poly(c: Ctx, pts: ReadonlyArray<readonly [number, number]>, fill: string | CanvasGradient): void {
  c.fillStyle = fill;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
}

/** Clip to the current path for the duration of fn. */
function inside(c: Ctx, path: () => void, fn: () => void): void {
  c.save();
  c.beginPath();
  path();
  c.clip();
  fn();
  c.restore();
}

function disc(c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

/** Ball with an airbrushed side; light from the upper left. */
function ball(c: Ctx, x: number, y: number, r: number, color: string, dark: string): void {
  disc(c, x, y, r, color);
  inside(c, () => c.arc(x, y, r, 0, TAU), () => stipple(c, [x - r, y - r, 2 * r, 2 * r], dark, x + r * 0.75, y + r * 0.8, x - r * 0.25, y - r * 0.3));
}

function rays(c: Ctx, x: number, y: number, r0: number, r1: number, n: number, color: string, turn = 0): void {
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU, b = a + (TAU / n) * 0.5;
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    c.lineTo(x + Math.cos(b) * r1, y + Math.sin(b) * r1);
    c.lineTo(x + Math.cos(b) * r0, y + Math.sin(b) * r0);
    c.fill();
  }
}

function mountain(c: Ctx, x: number, base: number, w: number, h: number, light: string, dark: string, snow?: string, r?: Rng): void {
  const peak: [number, number] = [x, base - h];
  const ridge: Array<[number, number]> = [peak];
  let side = 1;
  for (let i = 1; i <= 5; i++) {
    ridge.push([x + w * (0.03 * side + 0.035 * i), base - h * (1 - i / 5.4)]);
    side = -side;
  }
  ridge.push([x + w * 0.16, base]);
  poly(c, [peak, [x + w / 2, base], [x - w / 2, base]], light);
  poly(c, [...ridge, [x + w / 2, base]], dark);
  if (snow) {
    const s = 0.26;
    poly(c, [peak, [x + (w / 2) * s, base - h * (1 - s)], [x + w * 0.07, base - h * (1 - s * 0.72)], [x + w * 0.02, base - h * (1 - s * 1.12)], [x - w * 0.045, base - h * (1 - s * 0.78)], [x - (w / 2) * s, base - h * (1 - s)]], snow);
  }
  void r;
}

function hills(c: Ctx, w: number, y: number, amp: number, h: number, color: string, r: Rng): void {
  const k = [r() * 6, r() * 6];
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, h);
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    c.lineTo(w * t, y - amp * (0.6 * Math.sin(t * 5 + k[0]) + 0.4 * Math.sin(t * 11 + k[1])));
  }
  c.lineTo(w, h);
  c.closePath();
  c.fill();
}

function cloud(c: Ctx, x: number, y: number, s: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x - s, y - s * 0.16, 2 * s, s * 0.32, s * 0.16);
  c.roundRect(x - s * 0.55, y - s * 0.4, s * 1.0, s * 0.34, s * 0.17);
  c.roundRect(x - s * 0.1, y - s * 0.58, s * 0.6, s * 0.3, s * 0.15);
  c.fill();
}

/** Small office person: coat, head, briefcase. */
function person(c: Ctx, x: number, foot: number, h: number, coat: string, skin: string, dir = 1, arms: 'down' | 'up' | 'carry' = 'down'): void {
  c.fillStyle = coat;
  poly(c, [[x - h * 0.085, foot - h * 0.42], [x + h * 0.085, foot - h * 0.42], [x + h * 0.075, foot], [x + h * 0.015, foot], [x, foot - h * 0.34], [x - h * 0.015, foot], [x - h * 0.075, foot]], coat);
  c.beginPath();
  c.roundRect(x - h * 0.115, foot - h * 0.8, h * 0.23, h * 0.44, h * 0.07);
  c.fill();
  disc(c, x + dir * h * 0.01, foot - h * 0.89, h * 0.088, skin);
  c.strokeStyle = coat;
  c.lineWidth = h * 0.062;
  c.lineCap = 'round';
  const hand = (sx: number): [number, number] => arms === 'up' ? [x + sx * h * 0.2, foot - h * 1.02] : arms === 'carry' ? [x + dir * h * 0.25, foot - h * 0.62] : [x + sx * h * 0.16, foot - h * 0.42];
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.moveTo(x + sx * h * 0.09, foot - h * 0.74);
    c.lineTo(...hand(sx));
    c.stroke();
  }
  if (arms === 'down') {
    c.fillStyle = coat;
    c.fillRect(x + dir * h * 0.09, foot - h * 0.42, h * 0.19, h * 0.13);
  }
}

/** Cardboard box in two-point view: near corner at (x, y) on the ground, s = edge. */
function box3(c: Ctx, x: number, y: number, s: number, left: string, right: string, top: string, tape?: string): void {
  const a = s * 0.62, d = s * 0.24;
  poly(c, [[x, y], [x - a, y - d], [x - a, y - d - s * 0.8], [x, y - s * 0.8]], left);
  poly(c, [[x, y], [x + a, y - d], [x + a, y - d - s * 0.8], [x, y - s * 0.8]], right);
  poly(c, [[x, y - s * 0.8], [x + a, y - d - s * 0.8], [x, y - 2 * d - s * 0.8], [x - a, y - d - s * 0.8]], top);
  if (tape) {
    poly(c, [[x + a * 0.42, y - d * 0.42 - s * 0.8], [x + a * 0.58, y - d * 0.58 - s * 0.8], [x - a * 0.42, y - d * 1.58 - s * 0.8], [x - a * 0.58, y - d * 1.42 - s * 0.8]], tape);
    poly(c, [[x + a * 0.42, y - d * 0.42 - s * 0.8], [x + a * 0.58, y - d * 0.58 - s * 0.8], [x + a * 0.58, y - d * 0.58 - s * 0.62], [x + a * 0.42, y - d * 0.42 - s * 0.62]], tape);
  }
}

function skyline(c: Ctx, w: number, base: number, h: number, color: string, lit: string, r: Rng): void {
  let x = -w * 0.02;
  while (x < w) {
    const bw = w * (0.05 + r() * 0.08), bh = h * (0.35 + r() * 0.65);
    c.fillStyle = color;
    c.fillRect(x, base - bh, bw, bh + 0.02);
    c.fillStyle = lit;
    const n = Math.max(2, Math.floor(bw / (h * 0.09)));
    for (let i = 0; i < n; i++) for (let y = base - bh + h * 0.06; y < base - h * 0.05; y += h * 0.09) if (r() < 0.45) c.fillRect(x + (bw * (i + 0.28)) / n, y, (bw / n) * 0.42, h * 0.04);
    x += bw + w * 0.006;
  }
}

// ───────────────────────────── pictures ─────────────────────────────

const SCENES: Scene[] = [
  {
    // two rowers, one boat, opposite directions
    match: /synergy|align|team/i,
    palette: { field: '#efe3c8', ink: '#1e3a4a', accent: '#d9583b' },
    draw(c, w, h, r) {
      c.fillStyle = linear(c, 0, 0, 0, h * 0.6, [[0, '#f2a65a'], [0.6, '#f6c981'], [1, '#fbe3b0']]);
      c.fillRect(0, 0, w, h);
      const s = Math.min(w, h);
      const sx = w * 0.5, sy = h * 0.56, R = s * 0.27;
      rays(c, sx, sy, R * 1.12, Math.max(w, h), 22, 'rgba(255,240,205,0.34)', 0.07);
      disc(c, sx, sy, R, '#e4583a');
      inside(c, () => c.arc(sx, sy, R, 0, TAU), () => stipple(c, [sx - R, sy - R, 2 * R, 2 * R], '#a93224', sx, sy + R, sx, sy - R * 0.2));
      for (const [x, y, k] of [[0.14, 0.2, 0.1], [0.84, 0.13, 0.13], [0.72, 0.3, 0.07]]) cloud(c, w * x, h * y, s * k, '#fdf0d2');
      // sea
      const y0 = h * 0.62;
      c.fillStyle = linear(c, 0, y0, 0, h, [[0, '#2f7c86'], [1, '#143f52']]);
      c.fillRect(0, y0, w, h - y0);
      for (let i = 0; i < 26; i++) {
        const t = i / 26, y = y0 + (h - y0) * t * t + 0.004;
        const ww = s * (0.1 + 0.5 * t) * (0.5 + r());
        c.fillStyle = i % 3 ? 'rgba(248,214,150,0.55)' : 'rgba(18,60,78,0.7)';
        c.fillRect(sx - ww / 2 + (r() - 0.5) * s * 0.3, y, ww, s * (0.003 + 0.007 * t));
      }
      // the boat
      const by = h * 0.79, L = s * 0.36;
      stippleShape(c, () => { c.moveTo(sx - L, by); c.quadraticCurveTo(sx, by + s * 0.025, sx + L, by); c.quadraticCurveTo(sx + L * 0.8, by + s * 0.13, sx, by + s * 0.13); c.quadraticCurveTo(sx - L * 0.8, by + s * 0.13, sx - L, by); }, '#f3ead2', '#8d8468', [sx - L, by, 2 * L, s * 0.14], 0, 1);
      c.fillStyle = '#d9583b';
      c.fillRect(sx - L * 0.9, by + s * 0.035, L * 1.8, s * 0.016);
      for (const d of [-1, 1]) {
        const px = sx + d * L * 0.42;
        rower(c, px, by + s * 0.02, s * 0.26, d, d < 0 ? '#1e3a4a' : '#6b2f3c', '#f0b98f');
        c.strokeStyle = '#7b4a24';
        c.lineWidth = s * 0.012;
        c.beginPath();
        c.moveTo(px + d * s * 0.09, by - s * 0.075);
        c.lineTo(px + d * s * 0.3, by + s * 0.11);
        c.stroke();
        poly(c, [[px + d * s * 0.27, by + s * 0.075], [px + d * s * 0.36, by + s * 0.14], [px + d * s * 0.33, by + s * 0.165], [px + d * s * 0.245, by + s * 0.1]], '#e9c07a');
        c.strokeStyle = 'rgba(255,255,255,0.7)';
        c.lineWidth = s * 0.004;
        for (let i = 1; i < 4; i++) { c.beginPath(); c.ellipse(px + d * s * 0.33, by + s * 0.15, s * 0.03 * i, s * 0.008 * i, 0, 0, TAU); c.stroke(); }
      }
    },
  },
  {
    // a hand that picks the moon off the mountains
    match: /vision|look up|see it|far away/i,
    palette: { field: '#17233b', ink: '#f7e7c6', accent: '#f0a03c' },
    draw(c, w, h, r) {
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#101a34'], [0.45, '#2e3f6b'], [0.75, '#b8637a'], [1, '#f0a267']]);
      c.fillRect(0, 0, w, h);
      const s = Math.min(w, h);
      for (let i = 0; i < 90; i++) disc(c, r() * w, r() * r() * h * 0.55, s * (0.0012 + r() * 0.0026), 'rgba(255,244,214,0.9)');
      mountain(c, w * 0.2, h * 0.93, w * 0.75, h * 0.36, '#7a5a86', '#59406e', '#f5d3c4');
      mountain(c, w * 0.86, h * 0.95, w * 0.8, h * 0.46, '#8f5f80', '#64456f', '#f5d3c4');
      mountain(c, w * 0.52, h, w * 0.95, h * 0.33, '#3c3158', '#2a2344');
      hills(c, w, h * 0.92, h * 0.02, h, '#1b1730', r);
      const mx = w * 0.5, my = h * 0.34, R = s * 0.115;
      disc(c, mx, my, R * 2.6, radial(c, mx, my, R * 2.6, [[0, 'rgba(255,232,180,0.55)'], [1, 'rgba(255,232,180,0)']]));
      disc(c, mx, my, R, '#fbeabf');
      inside(c, () => c.arc(mx, my, R, 0, TAU), () => {
        for (const [x, y, k] of [[-0.3, -0.2, 0.24], [0.35, 0.15, 0.3], [-0.1, 0.5, 0.18], [0.2, -0.55, 0.14]]) disc(c, mx + x * R, my + y * R, k * R, '#ecd092');
        stipple(c, [mx - R, my - R, 2 * R, 2 * R], '#c99a4f', mx + R, my + R, mx - R * 0.2, my - R * 0.1);
      });
      // thumb and finger from the right, sleeve with a cuff
      const finger = (pts: Array<[number, number]>, t: number): void => {
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(mx + x * s, my + y * s) : c.moveTo(mx + x * s, my + y * s)));
        c.lineWidth = t * s;
        c.stroke();
      };
      c.strokeStyle = '#e7a679';
      finger([[0.06, 0.142], [0.17, 0.17], [0.3, 0.13]], 0.066);
      finger([[0.03, -0.148], [0.14, -0.185], [0.28, -0.1], [0.34, 0.03]], 0.062);
      c.strokeStyle = '#d18d62';
      finger([[0.26, -0.04], [0.36, 0.0], [0.42, 0.06]], 0.1);
      finger([[0.29, 0.06], [0.38, 0.09], [0.5, 0.13]], 0.13);
      c.strokeStyle = '#f7efe0';
      finger([[0.44, 0.105], [0.49, 0.125]], 0.15);
      c.strokeStyle = '#c2482f';
      finger([[0.52, 0.135], [1.1, 0.34]], 0.17);
      disc(c, mx + 0.485 * s, my + 0.155 * s, s * 0.011, '#c9a24b');
    },
  },
  {
    // roundabout of arrows seen from above
    match: /agil|pivot|circle/i,
    palette: { field: '#f2ead7', ink: '#17363c', accent: '#e0572f' },
    draw(c, w, h, r) {
      c.fillStyle = '#1f6f6b';
      c.fillRect(0, 0, w, h);
      const s = Math.min(w, h), x = w / 2, y = h * 0.52;
      stipple(c, [0, 0, w, h], '#0f4448', w, h, w * 0.2, h * 0.1, 0.9);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.4;
        c.save();
        c.translate(x, y);
        c.rotate(a);
        c.fillStyle = '#28343a';
        c.fillRect(0, -s * 0.085, Math.max(w, h), s * 0.17);
        c.fillStyle = '#f2ead7';
        for (let k = 0; k < 20; k++) c.fillRect(s * (0.44 + k * 0.075), -s * 0.006, s * 0.04, s * 0.012);
        c.restore();
      }
      disc(c, x, y, s * 0.4, '#f2ead7');
      disc(c, x, y, s * 0.388, '#28343a');
      disc(c, x, y, s * 0.142, '#f2ead7');
      disc(c, x, y, s * 0.13, '#7fae5c');
      inside(c, () => c.arc(x, y, s * 0.13, 0, TAU), () => stipple(c, [x - s * 0.13, y - s * 0.13, s * 0.26, s * 0.26], '#2f6a45', x + s * 0.1, y + s * 0.13, x - s * 0.05, y - s * 0.05));
      // three arrows that chase each other
      const cols = ['#e0572f', '#f2b134', '#f2ead7'];
      for (let i = 0; i < 3; i++) {
        const a0 = (i / 3) * TAU + 0.2, a1 = a0 + 1.55, R = s * 0.265, t = s * 0.05;
        c.strokeStyle = cols[i];
        c.lineWidth = t;
        c.lineCap = 'butt';
        c.beginPath();
        c.arc(x, y, R, a0, a1);
        c.stroke();
        const tip = a1 + 0.3;
        poly(c, [[x + Math.cos(a1) * (R - t), y + Math.sin(a1) * (R - t)], [x + Math.cos(a1) * (R + t), y + Math.sin(a1) * (R + t)], [x + Math.cos(tip) * R, y + Math.sin(tip) * R]], cols[i]);
      }
      // somebody with a briefcase runs along
      for (let i = 0; i < 5; i++) {
        const a = -0.9 - i * 0.26;
        c.globalAlpha = 1 - i * 0.18;
        disc(c, x + Math.cos(a) * s * 0.352, y + Math.sin(a) * s * 0.352, s * 0.017, '#f0b98f');
        c.fillStyle = '#17363c';
        c.save();
        c.translate(x + Math.cos(a) * s * 0.352, y + Math.sin(a) * s * 0.352);
        c.rotate(a);
        c.fillRect(-s * 0.03, -s * 0.004, s * 0.06, s * 0.018);
        c.restore();
      }
      c.globalAlpha = 1;
      for (let i = 0; i < 9; i++) {
        const a = r() * TAU, d = s * (0.5 + r() * 0.4);
        ball(c, x + Math.cos(a) * d, y + Math.sin(a) * d, s * (0.022 + r() * 0.02), '#6fa257', '#2c5f41');
      }
    },
  },
  {
    // a small duck with a very large shadow
    match: /leader|think/i,
    palette: { field: '#232a3d', ink: '#f6ead0', accent: '#f2b134' },
    draw(c, w, h) {
      const s = Math.min(w, h);
      c.fillStyle = '#d9663f';
      c.fillRect(0, 0, w, h);
      stipple(c, [0, 0, w, h], '#8f2f2b', w, 0, w * 0.1, h * 0.9, 0.95);
      const fy = h * 0.8;
      // light from low on the left
      poly(c, [[-0.02, fy - s * 0.01], [w * 1.02, -h * 0.1], [w * 1.02, fy]], 'rgba(255,214,140,0.42)');
      duck(c, w * 0.6, fy, s * 0.72, () => '#3a1d2c', true);
      c.fillStyle = '#3b2233';
      c.fillRect(0, fy, w, h - fy);
      poly(c, [[0, fy], [w, fy], [w, h], [0, h]], linear(c, 0, fy, w, h, [[0, '#a4483a'], [1, '#4a2334']]));
      duck(c, w * 0.2, fy + s * 0.055, s * 0.15, (k) => (k === 'beak' ? '#e0572f' : '#f5bf3e'), false);
      c.fillStyle = 'rgba(40,16,30,0.45)';
      c.beginPath();
      c.ellipse(w * 0.24, fy + s * 0.058, s * 0.1, s * 0.012, 0, 0, TAU);
      c.fill();
    },
  },
  {
    // the bar that somebody keeps lifting
    match: /raise|bar\b/i,
    palette: { field: '#f4ead2', ink: '#5a1f22', accent: '#d9972b' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#f0b548'], [1, '#f7dc9c']]);
      c.fillRect(0, 0, w, h);
      rays(c, w * 0.5, h * 0.9, 0, Math.max(w, h) * 1.2, 26, 'rgba(255,246,214,0.5)', 0.05);
      const by = h * 0.24;
      for (const x of [0.2, 0.8]) {
        c.fillStyle = '#5a1f22';
        c.fillRect(w * x - s * 0.013, by - s * 0.14, s * 0.026, h);
        for (let y = by - s * 0.1; y < h; y += s * 0.05) { c.fillStyle = '#f7dc9c'; c.fillRect(w * x - s * 0.013, y, s * 0.013, s * 0.006); }
        cloud(c, w * x + s * 0.02, by + s * 0.16, s * 0.1, '#fdf3da');
      }
      c.fillStyle = '#c23b2c';
      c.fillRect(w * 0.13, by - s * 0.018, w * 0.74, s * 0.036);
      c.fillStyle = '#f7ead0';
      for (let i = 0; i < 9; i += 2) c.fillRect(w * (0.13 + (0.74 * i) / 9), by - s * 0.018, (w * 0.74) / 9, s * 0.036);
      // a stack that nearly reaches it
      const base = h * 0.97;
      let y = base;
      for (let i = 0; i < 6; i++) {
        const k = s * (0.19 - i * 0.017);
        box3(c, w * 0.5 + (r() - 0.5) * s * 0.03, y, k, '#b9773a', '#8c5427', '#d99a55', '#efd9a8');
        y -= k * 0.8;
      }
      person(c, w * 0.5, y - s * 0.02, s * 0.15, '#2a2f45', '#f0b98f', 1, 'up');
      hills(c, w, h * 0.985, s * 0.01, h, '#5a1f22', r);
    },
  },
  {
    // a ladder with a reorganised middle
    match: /ladder|career|rung/i,
    palette: { field: '#eef0e4', ink: '#1d3557', accent: '#e2643e' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#2a5f93'], [0.55, '#7db4c9'], [1, '#e9e3c9']]);
      c.fillRect(0, 0, w, h);
      disc(c, w * 0.76, h * 0.17, s * 0.1, '#f7d774');
      rays(c, w * 0.76, h * 0.17, s * 0.13, s * 0.19, 16, '#f7d774');
      const at = (t: number): [number, number] => [w * (0.3 + 0.24 * t), h * (0.98 - 0.93 * t)];
      const width = (t: number): number => s * (0.17 - 0.1 * t);
      for (const sd of [-1, 1]) {
        const a = at(0), b = at(1);
        poly(c, [[a[0] + sd * width(0) - s * 0.014, a[1]], [a[0] + sd * width(0) + s * 0.014, a[1]], [b[0] + sd * width(1) + s * 0.007, b[1]], [b[0] + sd * width(1) - s * 0.007, b[1]]], sd < 0 ? '#e2643e' : '#a83c28');
      }
      for (let i = 1; i < 17; i++) {
        const t = i / 17;
        const [x, y] = at(t), k = width(t);
        if ([4, 5, 7, 10, 11, 12].includes(i)) {
          // stumps where a rung used to be
          for (const sd of [-1, 1]) { c.fillStyle = '#f4d9a4'; c.fillRect(x + sd * k - (sd > 0 ? k * 0.22 : 0), y, k * 0.22, s * 0.012 * (1.1 - t * 0.5)); }
          continue;
        }
        c.fillStyle = '#f4d9a4';
        c.fillRect(x - k, y, 2 * k, s * 0.02 * (1.1 - t * 0.5));
      }
      for (const [x, y, k] of [[0.16, 0.34, 0.16], [0.82, 0.44, 0.2], [0.3, 0.13, 0.12], [0.66, 0.27, 0.1]]) cloud(c, w * x, h * y, s * k, '#fbf7e6');
      const p = at(3 / 17);
      person(c, p[0], p[1] + s * 0.004, s * 0.22, '#1d3557', '#f0b98f', 1, 'up');
      // the missing rungs, on their way down
      for (let i = 0; i < 4; i++) {
        c.save();
        c.translate(w * (0.64 + r() * 0.26), h * (0.58 + i * 0.1));
        c.rotate(r() * 3);
        c.fillStyle = '#f4d9a4';
        c.fillRect(-s * 0.06, -s * 0.007, s * 0.12, s * 0.014);
        c.restore();
      }
      hills(c, w, h * 0.97, s * 0.012, h, '#2f5d4c', r);
    },
  },
  {
    // boxes inside boxes
    match: /siz|small\.|metaphor|weight/i,
    palette: { field: '#f0b53c', ink: '#4a1f3b', accent: '#c23b2c' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#5d2a4d';
      c.fillRect(0, 0, w, h);
      stipple(c, [0, 0, w, h], '#2e1230', 0, 0, w, h * 0.9, 0.9);
      const gy = h * 0.9;
      poly(c, [[0, gy - s * 0.12], [w, gy - s * 0.3], [w, h], [0, h]], '#e2643e');
      let x = w * 0.2, k = s * 0.74;
      const sets: Array<[string, string, string]> = [['#d98b46', '#9c5426', '#f0b878'], ['#4fa39a', '#24615f', '#8fd0c4'], ['#e9c25a', '#a8792a', '#f7e2a0'], ['#d9583b', '#8f2f2b', '#f09a7c'], ['#efe3c8', '#a89a7c', '#fffaf0']];
      for (let i = 0; i < 6; i++) {
        const y = gy - s * 0.12 * (x / w) + s * 0.04;
        c.fillStyle = 'rgba(46,18,48,0.4)';
        c.beginPath();
        c.ellipse(x + k * 0.3, y - k * 0.1, k * 0.75, k * 0.17, -0.12, 0, TAU);
        c.fill();
        box3(c, x, y, k, ...sets[i % sets.length], '#f7ead0');
        x += k * 0.78 + s * 0.02;
        k *= 0.56;
      }
      void r;
    },
  },
  {
    // a ruler longer than the world
    match: /measure|ruler|rulers|enlarge/i,
    palette: { field: '#17394a', ink: '#f6e6bf', accent: '#e8743b' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, w, h, [[0, '#ef8f4a'], [0.55, '#e05e3d'], [1, '#8e2f3e']]);
      c.fillRect(0, 0, w, h);
      disc(c, w * 0.2, h * 0.36, s * 0.2, '#fbd68a');
      hills(c, w, h * 0.72, s * 0.05, h, '#a13a45', r);
      hills(c, w, h * 0.86, s * 0.04, h, '#5b2440', r);
      // the ruler runs into the distance
      const n = 46;
      const A: [number, number] = [w * 0.02, h * 0.99], B: [number, number] = [w * 0.92, h * 0.25];
      const P = (t: number): [number, number, number] => { const q = 1 - (1 - t) ** 1; const z = 1 / (1 + 5.5 * q); const u = (1 - z) / (1 - 1 / 6.5); return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, s * 0.3 * z]; };
      const edge0: Array<[number, number]> = [], edge1: Array<[number, number]> = [];
      for (let i = 0; i <= n; i++) { const [x, y, k] = P(i / n); edge0.push([x, y]); edge1.push([x + k * 0.72, y + k * 0.18]); }
      poly(c, [...edge0, ...edge1.slice().reverse()], '#f2c84b');
      const low = edge0.map(([x, y], i) => [x, y + P(i / n)[2] * 0.16] as [number, number]);
      poly(c, [...edge0, ...low.slice().reverse()], '#a8792a');
      c.strokeStyle = '#4a1f2e';
      for (let i = 0; i < n * 2; i++) {
        const [x, y, k] = P(i / (n * 2));
        const l = i % 10 === 0 ? 0.62 : i % 5 === 0 ? 0.42 : 0.26;
        c.lineWidth = Math.max(0.0006, k * 0.018);
        c.beginPath();
        c.moveTo(x + k * 0.72, y + k * 0.18);
        c.lineTo(x + k * 0.72 * (1 - l), y + k * 0.18 * (1 - l));
        c.stroke();
      }
      const q = P(0.5);
      person(c, q[0] + q[2] * 0.36, q[1] + q[2] * 0.09, s * 0.17, '#17394a', '#fbd6a8', 1, 'down');
    },
  },
  {
    // the tower of forms and the tube that feeds it
    match: /intake|form|archive|file/i,
    palette: { field: '#e9e4cf', ink: '#29463d', accent: '#b5452e' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#6f9b83';
      c.fillRect(0, 0, w, h);
      stipple(c, [0, 0, w, h], '#2f5a4c', w, h, w * 0.1, 0, 0.9);
      for (let i = 0; i < 3; i++) {
        const x = w * (0.2 + 0.3 * i);
        c.strokeStyle = '#d8c46f';
        c.lineWidth = s * 0.075;
        c.beginPath();
        c.moveTo(x, -0.1);
        c.lineTo(x, h * 0.16);
        c.stroke();
        c.fillStyle = '#a8892f';
        c.fillRect(x - s * 0.055, h * 0.14, s * 0.11, s * 0.04);
      }
      const cx = w * 0.5;
      let y = h * 0.98;
      for (let i = 0; i < 46; i++) {
        const k = s * (0.34 - i * 0.002), t = s * 0.0125, o = (r() - 0.5) * s * 0.05;
        poly(c, [[cx - k + o, y], [cx + k + o, y], [cx + k + o, y - t * 0.8], [cx - k + o, y - t * 0.8]], i % 7 === 3 ? '#e8743b' : i % 2 ? '#f6f0dc' : '#dcd3b4');
        y -= t;
      }
      for (let i = 0; i < 9; i++) {
        c.save();
        c.translate(w * (0.12 + r() * 0.76), h * (0.24 + r() * 0.22));
        c.rotate((r() - 0.5) * 1.4);
        c.fillStyle = '#f6f0dc';
        c.fillRect(-s * 0.04, -s * 0.052, s * 0.08, s * 0.104);
        c.fillStyle = '#9fb0a4';
        for (let j = 0; j < 5; j++) c.fillRect(-s * 0.029, -s * 0.034 + j * s * 0.015, s * (0.035 + 0.023 * r()), s * 0.004);
        c.restore();
      }
      person(c, cx, y, s * 0.17, '#29463d', '#f0b98f', 1, 'up');
    },
  },
  {
    // curtain up: lasers
    match: /theater|theatre|showing/i,
    palette: { field: '#1a1420', ink: '#f6e3b4', accent: '#e23a2e' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#1c1730'], [1, '#3b2a55']]);
      c.fillRect(0, 0, w, h);
      const fy = h * 0.86;
      poly(c, [[w * 0.5 - s * 0.03, h * 0.05], [w * 0.5 + s * 0.03, h * 0.05], [w * 0.5 + s * 0.27, fy], [w * 0.5 - s * 0.27, fy]], 'rgba(255,236,180,0.30)');
      c.fillStyle = '#7a4a2c';
      c.fillRect(0, fy, w, h - fy);
      for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#8a5633' : '#6c4026'; c.fillRect((w * i) / 16, fy, w / 16, h); }
      c.fillStyle = 'rgba(255,236,180,0.5)';
      c.beginPath();
      c.ellipse(w * 0.5, fy + s * 0.02, s * 0.27, s * 0.035, 0, 0, TAU);
      c.fill();
      // the star of the show ducks under a beam
      person(c, w * 0.5, fy + s * 0.025, s * 0.36, '#17131c', '#f0b98f', 1, 'up');
      for (const [y0, y1] of [[0.34, 0.62], [0.72, 0.4], [0.5, 0.52]]) {
        for (const [lw, col] of [[0.022, 'rgba(255,60,40,0.28)'], [0.010, 'rgba(255,80,60,0.7)'], [0.0035, '#ffe0d0']] as Array<[number, string]>) {
          c.strokeStyle = col;
          c.lineWidth = s * lw;
          c.beginPath();
          c.moveTo(w * 0.1, h * y0);
          c.lineTo(w * 0.9, h * y1);
          c.stroke();
        }
      }
      // velvet
      const side = (d: 1 | -1): void => {
        const X = (t: number): number => (d > 0 ? t : w - t);
        const n = 7, W = w * 0.27;
        for (let i = 0; i < n; i++) {
          const a = (W * i) / n, b = (W * (i + 1)) / n;
          c.beginPath();
          c.moveTo(X(a), 0);
          c.lineTo(X(b), 0);
          c.quadraticCurveTo(X(b * 0.9), h * 0.55, X(b * 0.42), h * 0.62);
          c.quadraticCurveTo(X(b * 0.62), h * 0.8, X(b * 0.8), fy + s * 0.03);
          c.lineTo(X(a * 0.8), fy + s * 0.03);
          c.quadraticCurveTo(X(a * 0.62), h * 0.8, X(a * 0.42), h * 0.62);
          c.quadraticCurveTo(X(a * 0.9), h * 0.55, X(a), 0);
          c.closePath();
          c.fillStyle = linear(c, X(a * 0.8), 0, X(b * 0.8), 0, [[0, '#6f1220'], [0.45, '#d23a3a'], [1, '#7f1626']]);
          c.fill();
        }
        c.fillStyle = '#e0ae3f';
        c.beginPath();
        c.ellipse(X(w * 0.055), h * 0.62, w * 0.062, s * 0.02, 0, 0, TAU);
        c.fill();
      };
      side(1);
      side(-1);
      const nv = 9;
      for (let i = 0; i < nv; i++) {
        const a = (w * i) / nv, b = (w * (i + 1)) / nv;
        c.fillStyle = linear(c, a, 0, b, 0, [[0, '#7f1626'], [0.5, '#e04a44'], [1, '#6f1220']]);
        c.beginPath();
        c.moveTo(a, 0);
        c.lineTo(b, 0);
        c.lineTo(b, h * 0.09);
        c.quadraticCurveTo((a + b) / 2, h * 0.17, a, h * 0.09);
        c.fill();
        c.strokeStyle = '#e0ae3f';
        c.lineWidth = s * 0.009;
        c.beginPath();
        c.moveTo(b, h * 0.09);
        c.quadraticCurveTo((a + b) / 2, h * 0.17, a, h * 0.09);
        c.stroke();
      }
      void r;
    },
  },
  {
    // it came for one small extra request
    match: /feed|creep/i,
    palette: { field: '#f3e7c4', ink: '#2c2540', accent: '#d9583b' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#f2a93b';
      c.fillRect(0, 0, w, h);
      rays(c, w * 0.42, h * 0.62, s * 0.2, Math.max(w, h) * 1.3, 24, '#f7c667', 0.1);
      const gy = h * 0.93;
      c.fillStyle = '#2c2540';
      c.fillRect(0, gy, w, h);
      // the creature: a friendly heap that outgrew its box
      const x = w * 0.42, R = Math.min(s * 0.42, w * 0.28);
      const body = (): void => {
        c.moveTo(x - R * 1.15, gy);
        c.bezierCurveTo(x - R * 1.35, gy - R * 1.0, x - R * 0.95, gy - R * 1.75, x - R * 0.35, gy - R * 1.8);
        c.bezierCurveTo(x - R * 0.2, gy - R * 2.1, x + R * 0.35, gy - R * 2.05, x + R * 0.45, gy - R * 1.72);
        c.bezierCurveTo(x + R * 1.15, gy - R * 1.6, x + R * 1.3, gy - R * 0.7, x + R * 1.12, gy);
        c.closePath();
      };
      c.beginPath();
      body();
      c.fillStyle = '#5b4aa0';
      c.fill();
      inside(c, body, () => {
        stipple(c, [x - R * 1.4, gy - R * 2.2, R * 2.8, R * 2.2], '#2c2460', x + R * 1.2, gy, x - R * 0.3, gy - R * 1.3, 1);
        for (let i = 0; i < 40; i++) { const a = x + (r() - 0.5) * 2.4 * R, b = gy - r() * 1.9 * R; c.strokeStyle = '#8474cf'; c.lineWidth = s * 0.004; c.beginPath(); c.moveTo(a, b); c.lineTo(a + s * 0.008, b + s * 0.02); c.stroke(); }
      });
      const eye = (ex: number, ey: number, k: number, lx: number, ly: number): void => {
        disc(c, x + ex * R, gy + ey * R, k * R, '#fbf6e4');
        disc(c, x + (ex + lx * k * 0.45) * R, gy + (ey + ly * k * 0.45) * R, k * R * 0.48, '#1d1730');
        disc(c, x + (ex + lx * k * 0.45 - k * 0.14) * R, gy + (ey + ly * k * 0.45 - k * 0.16) * R, k * R * 0.14, '#ffffff');
      };
      eye(-0.42, -1.32, 0.24, 1, 0.3);
      eye(0.14, -1.5, 0.3, 1, 0.45);
      eye(0.6, -1.18, 0.17, 1, 0.3);
      eye(-0.05, -0.98, 0.12, 1, 0.1);
      c.fillStyle = '#1d1730';
      c.beginPath();
      c.moveTo(x - R * 0.62, gy - R * 0.78);
      c.quadraticCurveTo(x + R * 0.15, gy - R * 0.05, x + R * 0.88, gy - R * 0.74);
      c.quadraticCurveTo(x + R * 0.1, gy - R * 0.56, x - R * 0.62, gy - R * 0.78);
      c.fill();
      for (const t of [0.18, 0.36, 0.56, 0.76]) { const tx = x + R * (-0.62 + 1.5 * t), ty = gy - R * (0.76 - 0.36 * Math.sin(Math.PI * t) + 0.06); poly(c, [[tx - R * 0.07, ty], [tx + R * 0.07, ty], [tx, ty + R * 0.13]], '#fbf6e4'); }
      // a long arm takes the sheet somebody holds out
      c.strokeStyle = '#4a3b8c';
      c.lineWidth = R * 0.2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(x + R * 1.0, gy - R * 0.85);
      c.quadraticCurveTo(x + R * 1.5, gy - R * 1.25, x + R * 1.78, gy - R * 0.82);
      c.stroke();
      c.save();
      c.translate(x + R * 1.86, gy - R * 0.78);
      c.rotate(0.2);
      c.fillStyle = '#fbf6e4';
      c.fillRect(-R * 0.13, -R * 0.2, R * 0.3, R * 0.4);
      c.fillStyle = '#d9583b';
      c.fillRect(-R * 0.07, -R * 0.12, R * 0.18, R * 0.035);
      c.fillStyle = '#b9ae93';
      for (let i = 0; i < 4; i++) c.fillRect(-R * 0.07, -R * 0.05 + i * R * 0.05, R * 0.17, R * 0.014);
      c.restore();
      person(c, x + R * 2.3, gy + s * 0.005, R * 0.95, '#b5452e', '#f0b98f', -1, 'carry');
      // what is left of the box
      box3(c, x - R * 1.42, gy + s * 0.03, R * 0.36, '#c98a4b', '#8c5427', '#3a2438');
    },
  },
  {
    // everything is watched
    match: /complian|audit|everyone/i,
    palette: { field: '#efe6cf', ink: '#3a2230', accent: '#c23b2c' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#c94f3a';
      c.fillRect(0, 0, w, h);
      stipple(c, [0, 0, w, h], '#7c2530', w * 0.5, h, w * 0.5, h * 0.15, 0.9);
      const x = w / 2, y = h * 0.35, R = s * 0.3;
      rays(c, x, y, R * 0.98, Math.max(w, h), 30, 'rgba(255,214,150,0.22)', 0.02);
      c.fillStyle = '#f7ecd2';
      c.beginPath();
      c.moveTo(x - R * 1.35, y);
      c.quadraticCurveTo(x, y - R * 1.35, x + R * 1.35, y);
      c.quadraticCurveTo(x, y + R * 1.35, x - R * 1.35, y);
      c.fill();
      ball(c, x, y, R * 0.6, '#2f8f8a', '#0f4448');
      for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; c.strokeStyle = 'rgba(190,235,225,0.6)'; c.lineWidth = s * 0.003; c.beginPath(); c.moveTo(x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3); c.lineTo(x + Math.cos(a) * R * 0.55, y + Math.sin(a) * R * 0.55); c.stroke(); }
      disc(c, x, y, R * 0.27, '#1d1420');
      // a tick in the pupil
      c.strokeStyle = '#f7ecd2';
      c.lineWidth = s * 0.018;
      c.lineCap = c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(x - R * 0.12, y);
      c.lineTo(x - R * 0.03, y + R * 0.1);
      c.lineTo(x + R * 0.14, y - R * 0.12);
      c.stroke();
      // cabinets in rank and file
      const rows = 3;
      for (let j = 0; j < rows; j++) {
        const k = s * (0.12 + j * 0.055), y0 = h * (0.74 + j * 0.13) + k * 0.2, n = Math.ceil(w / k) + 1;
        for (let i = -1; i < n; i++) {
          const X = i * k * 1.06 + (j % 2) * k * 0.5;
          c.fillStyle = ['#8f9d86', '#6f8070', '#4a5c55'][j];
          c.fillRect(X, y0 - k * 1.1, k, k * 2.4);
          c.fillStyle = 'rgba(20,20,24,0.35)';
          for (let d = 0; d < 3; d++) { c.fillRect(X + k * 0.06, y0 - k * 1.02 + d * k * 0.5, k * 0.88, k * 0.012); c.fillRect(X + k * 0.36, y0 - k * 0.84 + d * k * 0.5, k * 0.28, k * 0.05); }
          c.fillStyle = '#f1e6c8';
          for (let d = 0; d < 3; d++) c.fillRect(X + k * 0.38, y0 - k * 0.72 + d * k * 0.5, k * 0.24, k * 0.09);
        }
      }
      void r;
    },
  },
  {
    // cliff, cliff, ruler
    match: /gap|bridge/i,
    palette: { field: '#1f2f3f', ink: '#f7e9c8', accent: '#f0a03c' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#e8a34e'], [0.6, '#f5d69a'], [1, '#d98a63']]);
      c.fillRect(0, 0, w, h);
      disc(c, w * 0.5, h * 0.36, s * 0.17, '#fbeecb');
      hills(c, w, h * 0.74, s * 0.04, h, '#c97b5c', r);
      hills(c, w, h * 0.86, s * 0.03, h, '#8f4b4d', r);
      const top = h * 0.56;
      const cliff = (d: 1 | -1, edge: number): void => {
        const X = (t: number): number => (d > 0 ? t : w - t);
        const pts: Array<[number, number]> = [[X(-0.02), top], [X(edge), top], [X(edge * 0.93), h * 0.68], [X(edge * 1.0), h * 0.78], [X(edge * 0.84), h * 0.9], [X(edge * 0.88), h * 1.02], [X(-0.02), h * 1.02]];
        poly(c, pts, '#2f4a55');
        inside(c, () => pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))), () => stipple(c, [d > 0 ? 0 : w - edge, top, edge, h - top], '#14222c', X(0), h, X(edge), top, 1));
        c.fillStyle = '#6d8f5c';
        c.fillRect(d > 0 ? -0.02 : w - edge, top - s * 0.012, edge + 0.02, s * 0.024);
      };
      cliff(1, w * 0.31);
      cliff(-1, w * 0.33);
      // the ruler, slightly too short on purpose
      const x0 = w * 0.22, x1 = w * 0.665, y = top - s * 0.028;
      c.fillStyle = '#f2c84b';
      c.fillRect(x0, y - s * 0.014, x1 - x0, s * 0.032);
      c.fillStyle = '#5a3a14';
      for (let i = 1; i < 34; i++) c.fillRect(x0 + ((x1 - x0) * i) / 34, y - s * 0.014, s * 0.0028, s * (i % 5 ? 0.009 : 0.017));
      person(c, w * 0.45, y - s * 0.012, s * 0.18, '#7a2b33', '#fbd6a8', 1, 'down');
      for (const [bx, by] of [[0.16, 0.2], [0.23, 0.16], [0.8, 0.26]]) { c.strokeStyle = '#5a3440'; c.lineWidth = s * 0.006; c.beginPath(); c.arc(w * bx - s * 0.02, h * by, s * 0.02, Math.PI * 1.15, Math.PI * 1.9); c.arc(w * bx + s * 0.02, h * by, s * 0.02, Math.PI * 1.1, Math.PI * 1.85); c.stroke(); }
    },
  },
  {
    // loose pieces that are the company mark from the right angle
    match: /brand|angle|come[s]? together/i,
    palette: { field: '#f7efe2', ink: '#2a2350', accent: '#ef5da0' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#f39ac0';
      c.fillRect(0, 0, w, h);
      poly(c, [[0, h * 0.62], [w, h * 0.38], [w, h], [0, h]], '#2f4fc4');
      stipple(c, [0, h * 0.38, w, h * 0.62], '#1a2a80', w, h, 0, h * 0.5, 0.9);
      disc(c, w * 0.17, h * 0.24, s * 0.15, '#f7b52f');
      disc(c, w * 0.86, h * 0.78, s * 0.2, '#6fd0b4');
      const x = w * 0.52, y = h * 0.5, R = s * 0.34;
      const corners: Array<[number, number]> = [[x - R, y - R * 0.92], [x + R * 0.92, y - R * 0.55], [x + R * 0.92, y + R * 0.55], [x - R, y + R * 0.92]];
      const inner = corners.map(([a, b]) => [x + (a - x) * 0.66, y + (b - y) * 0.62] as [number, number]);
      const cols = ['#ff7a3c', '#fff6e6', '#ffd23c', '#22c0a8'];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, parts = 3;
        for (let k = 0; k < parts; k++) {
          const L = (p: [number, number], q: [number, number], t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          const o: [number, number] = [(r() - 0.5) * s * 0.022, (r() - 0.5) * s * 0.022];
          const quad = [L(corners[i], corners[j], k / parts + 0.008), L(corners[i], corners[j], (k + 1) / parts - 0.008), L(inner[i], inner[j], (k + 1) / parts - 0.008), L(inner[i], inner[j], k / parts + 0.008)].map(([a, b]) => [a + o[0], b + o[1]] as [number, number]);
          poly(c, quad.map(([a, b]) => [a + s * 0.016, b + s * 0.02] as [number, number]), 'rgba(24,18,60,0.45)');
          poly(c, quad, cols[(i + k) % 4]);
        }
      }
      c.strokeStyle = 'rgba(255,255,255,0.65)';
      c.lineWidth = s * 0.003;
      for (const p of corners) { c.beginPath(); c.moveTo(w * 0.02, h * 0.97); c.lineTo(p[0], p[1]); c.stroke(); }
      // the eye they come together for
      c.fillStyle = '#fff6e6';
      c.beginPath();
      c.ellipse(w * 0.05, h * 0.94, s * 0.075, s * 0.04, -0.3, 0, TAU);
      c.fill();
      disc(c, w * 0.056, h * 0.936, s * 0.026, '#2a2350');
    },
  },
  {
    // the pipeline, up and to the right
    match: /pipeline|q[1-4]|growth/i,
    palette: { field: '#f4e9cf', ink: '#17363c', accent: '#e0572f' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = '#f5cf7a';
      c.fillRect(0, 0, w, h);
      stipple(c, [0, 0, w, h], '#d98a3f', 0, h, w * 0.8, 0, 0.9);
      skyline(c, w, h * 0.96, h * 0.38, '#c9743a', '#f7dc9c', r);
      const pts: Array<[number, number]> = [[-0.05, 0.86], [0.2, 0.86], [0.2, 0.64], [0.42, 0.64], [0.42, 0.72], [0.6, 0.72], [0.6, 0.38], [0.8, 0.38], [0.8, 0.2]];
      const path = (dx: number, dy: number): void => { c.beginPath(); pts.forEach(([a, b], i) => (i ? c.lineTo(w * a + dx, h * b + dy) : c.moveTo(w * a + dx, h * b + dy))); };
      c.lineJoin = 'round';
      c.lineCap = 'butt';
      for (const [lw, col, d] of [[0.13, '#0f3d42', 0], [0.115, '#1f7a78', 0], [0.05, '#58b3a6', -0.022], [0.012, '#d6f0e4', -0.034]] as Array<[number, string, number]>) { path(s * d, s * d); c.strokeStyle = col; c.lineWidth = s * lw; c.stroke(); }
      for (const [a, b, v] of [[0.1, 0.86, 1], [0.31, 0.64, 1], [0.51, 0.72, 1], [0.6, 0.55, 0], [0.7, 0.38, 1]]) { c.fillStyle = '#0f3d42'; if (v) c.fillRect(w * a - s * 0.018, h * b - s * 0.082, s * 0.036, s * 0.164); else c.fillRect(w * a - s * 0.082, h * b - s * 0.018, s * 0.164, s * 0.036); }
      poly(c, [[w * 0.8 - s * 0.15, h * 0.22], [w * 0.8, h * 0.22 - s * 0.19], [w * 0.8 + s * 0.15, h * 0.22]], '#e0572f');
      // drips
      for (let i = 0; i < 3; i++) { const x = w * (0.32 + i * 0.012), y = h * (0.76 + i * 0.05); c.fillStyle = '#e0572f'; c.beginPath(); c.arc(x, y, s * 0.011, 0, Math.PI); c.lineTo(x, y - s * 0.03); c.fill(); }
      person(c, w * 0.33, h * 0.985, s * 0.18, '#17363c', '#f0b98f', -1, 'up');
    },
  },
  {
    // a mug the size of a balloon
    match: /dream|bigger|big/i,
    palette: { field: '#22305c', ink: '#fbeccb', accent: '#f2764b' },
    draw(c, w, h, r) {
      const s = Math.min(w, h);
      c.fillStyle = linear(c, 0, 0, 0, h, [[0, '#24386e'], [0.5, '#6a6fae'], [0.85, '#f0a07a'], [1, '#f8cf96']]);
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) disc(c, r() * w, r() * r() * h * 0.5, s * (0.001 + r() * 0.0025), 'rgba(255,246,220,0.9)');
      for (const [x, y, k] of [[0.15, 0.6, 0.16], [0.86, 0.5, 0.2], [0.75, 0.76, 0.15], [0.2, 0.22, 0.1]]) cloud(c, w * x, h * y, s * k, 'rgba(255,240,214,0.9)');
      skyline(c, w, h, h * 0.16, '#2a2350', '#f8cf96', r);
      const x = w * 0.5, y = h * 0.36, R = s * 0.3;
      const mug = (): void => { c.moveTo(x - R, y - R * 0.8); c.lineTo(x + R, y - R * 0.8); c.lineTo(x + R * 0.9, y + R * 0.75); c.quadraticCurveTo(x + R * 0.86, y + R * 0.98, x + R * 0.6, y + R * 0.98); c.lineTo(x - R * 0.6, y + R * 0.98); c.quadraticCurveTo(x - R * 0.86, y + R * 0.98, x - R * 0.9, y + R * 0.75); c.closePath(); };
      c.strokeStyle = '#c94f3a';
      c.lineWidth = R * 0.2;
      c.beginPath();
      c.arc(x + R * 1.02, y + R * 0.02, R * 0.42, -1.45, 1.45);
      c.stroke();
      c.beginPath();
      mug();
      c.fillStyle = '#f2764b';
      c.fill();
      inside(c, mug, () => {
        for (let i = 0; i < 4; i++) { c.fillStyle = '#fbeccb'; c.fillRect(x - R + i * R * 0.56, y - R, R * 0.27, R * 2.2); }
        stipple(c, [x - R, y - R, 2 * R, 2 * R], '#8f2f3e', x + R * 1.05, y + R * 0.4, x - R * 0.2, y, 1);
      });
      c.fillStyle = '#8f3a32';
      c.beginPath();
      c.ellipse(x, y - R * 0.8, R, R * 0.17, 0, 0, TAU);
      c.fill();
      c.fillStyle = '#4a2320';
      c.beginPath();
      c.ellipse(x, y - R * 0.77, R * 0.9, R * 0.12, 0, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(255,246,226,0.75)';
      c.lineWidth = R * 0.05;
      c.lineCap = 'round';
      for (const d of [-0.35, 0, 0.35]) { c.beginPath(); c.moveTo(x + d * R, y - R * 1.02); c.bezierCurveTo(x + (d + 0.16) * R, y - R * 1.2, x + (d - 0.16) * R, y - R * 1.35, x + d * R, y - R * 1.55); c.stroke(); }
      // ropes and basket
      c.strokeStyle = '#2a2350';
      c.lineWidth = s * 0.004;
      for (const d of [-0.55, -0.2, 0.2, 0.55]) { c.beginPath(); c.moveTo(x + d * R, y + R * 0.98); c.lineTo(x + d * R * 0.36, y + R * 1.62); c.stroke(); }
      c.fillStyle = '#a8653a';
      c.fillRect(x - R * 0.24, y + R * 1.62, R * 0.48, R * 0.26);
      c.fillStyle = '#6d3b22';
      for (let i = 0; i < 4; i++) c.fillRect(x - R * 0.24, y + R * (1.66 + i * 0.06), R * 0.48, R * 0.016);
      person(c, x, y + R * 1.7, R * 0.42, '#22305c', '#fbd6a8', 1, 'up');
    },
  },
];

/** Shape filled and airbrushed towards one of its sides (dx, dy = where the shadow lies). */
function stippleShape(c: Ctx, path: () => void, fill: string, dark: string, b: [number, number, number, number], dx: number, dy: number): void {
  c.beginPath();
  path();
  c.fillStyle = fill;
  c.fill();
  inside(c, path, () => stipple(c, b, dark, b[0] + b[2] * (0.5 + dx / 2), b[1] + b[3] * (0.5 + dy / 2), b[0] + b[2] * (0.5 - dx / 2), b[1] + b[3] * (0.5 - dy / 2)));
}

/** Seated figure leaning into the oar, looking in direction d. */
function rower(c: Ctx, x: number, y: number, h: number, d: number, coat: string, skin: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(-d * 0.22);
  c.fillStyle = coat;
  c.beginPath();
  c.roundRect(-h * 0.15, -h * 0.62, h * 0.3, h * 0.62, h * 0.12);
  c.fill();
  disc(c, d * h * 0.03, -h * 0.76, h * 0.125, skin);
  c.beginPath();
  c.arc(d * h * 0.03, -h * 0.79, h * 0.13, Math.PI, 0);
  c.fillStyle = coat;
  c.fill();
  c.strokeStyle = coat;
  c.lineWidth = h * 0.1;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0, -h * 0.48);
  c.lineTo(d * h * 0.38, -h * 0.36);
  c.stroke();
  disc(c, d * h * 0.4, -h * 0.355, h * 0.05, skin);
  c.restore();
}

/** Bath duck, feet at (x, y), s = height. */
function duck(c: Ctx, x: number, y: number, s: number, color: (part: 'body' | 'beak') => string, flat: boolean): void {
  c.fillStyle = color('body');
  c.beginPath();
  c.moveTo(x - s * 0.5, y - s * 0.44);
  c.quadraticCurveTo(x - s * 0.56, y - s * 0.02, x - s * 0.1, y);
  c.lineTo(x + s * 0.16, y);
  c.quadraticCurveTo(x + s * 0.5, y - s * 0.03, x + s * 0.44, y - s * 0.36);
  c.quadraticCurveTo(x + s * 0.4, y - s * 0.46, x + s * 0.3, y - s * 0.5);
  c.arc(x + s * 0.18, y - s * 0.73, s * 0.245, 1.05, 2.4, true);
  c.quadraticCurveTo(x - s * 0.1, y - s * 0.46, x - s * 0.26, y - s * 0.4);
  c.quadraticCurveTo(x - s * 0.42, y - s * 0.38, x - s * 0.5, y - s * 0.44);
  c.fill();
  c.fillStyle = color('beak');
  c.beginPath();
  c.ellipse(x + s * 0.47, y - s * 0.7, s * 0.13, s * 0.055, 0.06, 0, TAU);
  c.fill();
  if (flat) return;
  disc(c, x + s * 0.25, y - s * 0.79, s * 0.034, '#2a1720');
  inside(c, () => c.rect(x - s * 0.6, y - s * 0.5, s * 1.2, s * 0.5), () => stipple(c, [x - s * 0.5, y - s * 0.44, s * 0.95, s * 0.44], '#c07a1e', x, y, x, y - s * 0.4, 0.8));
}

/** The picture for a text, and the colours of the sheet it is printed on. */
export function posterScene(english: string, seed: number): Scene {
  return SCENES.find((s) => s.match.test(english)) ?? SCENES[seed % SCENES.length];
}

/** Paint picture + print texture into (0, 0, w, h). */
export function drawScene(c: Ctx, scene: Scene, w: number, h: number, r: Rng): void {
  c.save();
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  scene.draw(c, w, h, r);
  c.restore();
  grain(c, 0, 0, w, h, 0.05);
}

export { brandMark };
export type { Scene };
