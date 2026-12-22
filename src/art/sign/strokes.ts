/**
 * Single-stroke lettering (Latin, digits, Hangul), drawn for this game: neon tubes are bent along it and
 * handwritten notes are penned with it, so both look the same on every machine. Pure geometry, no DOM.
 *
 * Units: cap height = 1, baseline at y = 0, y up. Latin glyphs are SVG-like paths (M L Q, `O cx cy rx ry` = ellipse);
 * Hangul syllables are composed from jamo fitted into the boxes of six layouts.
 */
export type P2 = [number, number];
export type Stroke = P2[];

interface Glyph { w: number; s: Stroke[] }

const LATIN: Record<string, [number, string]> = {
  A: [0.68, 'M0,0 L.34,1 L.68,0 M.12,.33 L.56,.33'],
  B: [0.62, 'M0,0 L0,1 L.32,1 Q.56,1 .56,.77 Q.56,.54 .32,.54 L0,.54 M.32,.54 Q.62,.54 .62,.27 Q.62,0 .32,0 L0,0'],
  C: [0.66, 'M.66,.82 Q.56,1 .36,1 Q0,1 0,.5 Q0,0 .36,0 Q.56,0 .66,.18'],
  D: [0.66, 'M0,0 L0,1 L.25,1 Q.66,1 .66,.5 Q.66,0 .25,0 L0,0'],
  E: [0.54, 'M.54,1 L0,1 L0,0 L.54,0 M0,.52 L.46,.52'],
  F: [0.52, 'M.54,1 L0,1 L0,0 M0,.52 L.44,.52'],
  G: [0.68, 'M.66,.82 Q.56,1 .36,1 Q0,1 0,.5 Q0,0 .36,0 Q.68,0 .68,.34 L.68,.46 L.42,.46'],
  H: [0.6, 'M0,0 L0,1 M.6,0 L.6,1 M0,.52 L.6,.52'],
  I: [0.02, 'M.01,0 L.01,1'],
  J: [0.42, 'M.42,1 L.42,.26 Q.42,0 .2,0 Q.02,0 0,.2'],
  K: [0.6, 'M0,0 L0,1 M.56,1 L0,.42 M.2,.62 L.6,0'],
  L: [0.5, 'M0,1 L0,0 L.5,0'],
  M: [0.76, 'M0,0 L0,1 L.38,.32 L.76,1 L.76,0'],
  N: [0.6, 'M0,0 L0,1 L.6,0 L.6,1'],
  O: [0.72, 'O.36,.5,.36,.5'],
  P: [0.6, 'M0,0 L0,1 L.32,1 Q.6,1 .6,.74 Q.6,.47 .32,.47 L0,.47'],
  Q: [0.72, 'O.36,.5,.36,.5 M.46,.24 L.74,-.05'],
  R: [0.6, 'M0,0 L0,1 L.32,1 Q.6,1 .6,.74 Q.6,.47 .32,.47 L0,.47 M.3,.47 L.62,0'],
  S: [0.58, 'M.56,.82 Q.47,1 .28,1 Q.02,1 .02,.76 Q.02,.58 .28,.53 Q.58,.47 .58,.25 Q.58,0 .29,0 Q.08,0 0,.2'],
  T: [0.6, 'M0,1 L.6,1 M.3,1 L.3,0'],
  U: [0.6, 'M0,1 L0,.32 Q0,0 .3,0 Q.6,0 .6,.32 L.6,1'],
  V: [0.64, 'M0,1 L.32,0 L.64,1'],
  W: [0.88, 'M0,1 L.22,0 L.44,.8 L.66,0 L.88,1'],
  X: [0.6, 'M0,1 L.6,0 M.6,1 L0,0'],
  Y: [0.6, 'M0,1 L.3,.5 L.6,1 M.3,.5 L.3,0'],
  Z: [0.58, 'M0,1 L.56,1 L0,0 L.58,0'],
  a: [0.46, 'M.46,.66 L.46,0 M.46,.34 Q.46,.68 .23,.68 Q0,.68 0,.34 Q0,0 .23,0 Q.46,0 .46,.34'],
  b: [0.48, 'M0,1 L0,0 M0,.34 Q0,.68 .24,.68 Q.48,.68 .48,.34 Q.48,0 .24,0 Q0,0 0,.34'],
  c: [0.44, 'M.44,.54 Q.36,.68 .24,.68 Q0,.68 0,.34 Q0,0 .24,0 Q.36,0 .44,.14'],
  d: [0.48, 'M.48,1 L.48,0 M.48,.34 Q.48,.68 .24,.68 Q0,.68 0,.34 Q0,0 .24,0 Q.48,0 .48,.34'],
  e: [0.46, 'M.01,.36 L.46,.36 Q.46,.68 .23,.68 Q0,.68 0,.34 Q0,0 .25,0 Q.38,0 .44,.13'],
  f: [0.32, 'M.34,.98 Q.12,1.04 .12,.76 L.12,0 M0,.64 L.3,.64'],
  g: [0.46, 'M.46,.34 Q.46,.68 .23,.68 Q0,.68 0,.34 Q0,0 .23,0 Q.46,0 .46,.34 M.46,.66 L.46,-.05 Q.46,-.3 .23,-.3 Q.08,-.3 .02,-.18'],
  h: [0.44, 'M0,1 L0,0 M0,.4 Q.02,.68 .24,.68 Q.44,.68 .44,.42 L.44,0'],
  i: [0.02, 'M.01,.66 L.01,0 M.01,.9 L.01,.92'],
  j: [0.16, 'M.14,.66 L.14,-.1 Q.14,-.3 -.05,-.28 M.14,.9 L.14,.92'],
  k: [0.42, 'M0,1 L0,0 M.4,.66 L0,.26 M.14,.4 L.42,0'],
  l: [0.02, 'M.01,1 L.01,0'],
  m: [0.72, 'M0,.66 L0,0 M0,.42 Q.02,.68 .19,.68 Q.36,.68 .36,.42 L.36,0 M.36,.42 Q.38,.68 .55,.68 Q.72,.68 .72,.42 L.72,0'],
  n: [0.44, 'M0,.66 L0,0 M0,.4 Q.02,.68 .24,.68 Q.44,.68 .44,.42 L.44,0'],
  o: [0.48, 'O.24,.34,.24,.34'],
  p: [0.48, 'M0,.66 L0,-.3 M0,.34 Q0,.68 .24,.68 Q.48,.68 .48,.34 Q.48,0 .24,0 Q0,0 0,.34'],
  q: [0.48, 'M.48,.66 L.48,-.3 M.48,.34 Q.48,.68 .24,.68 Q0,.68 0,.34 Q0,0 .24,0 Q.48,0 .48,.34'],
  r: [0.3, 'M0,.66 L0,0 M0,.36 Q.04,.7 .3,.66'],
  s: [0.38, 'M.36,.56 Q.3,.68 .19,.68 Q.02,.68 .02,.52 Q.02,.4 .2,.36 Q.38,.32 .38,.17 Q.38,0 .19,0 Q.06,0 0,.12'],
  t: [0.3, 'M.13,.9 L.13,.17 Q.13,-.02 .32,.03 M0,.66 L.3,.66'],
  u: [0.44, 'M0,.66 L0,.26 Q0,0 .2,0 Q.42,0 .44,.28 M.44,.66 L.44,0'],
  v: [0.44, 'M0,.66 L.22,0 L.44,.66'],
  w: [0.66, 'M0,.66 L.16,0 L.33,.56 L.5,0 L.66,.66'],
  x: [0.42, 'M0,.66 L.42,0 M.42,.66 L0,0'],
  y: [0.46, 'M0,.66 L.23,.04 M.46,.66 L.23,.04 Q.12,-.3 -.02,-.28'],
  z: [0.42, 'M0,.66 L.4,.66 L0,0 L.42,0'],
  0: [0.6, 'O.3,.5,.3,.5'],
  1: [0.26, 'M0,.78 L.22,1 L.22,0'],
  2: [0.58, 'M.02,.78 Q.06,1 .3,1 Q.56,1 .56,.74 Q.56,.56 .3,.32 L0,0 L.58,0'],
  3: [0.58, 'M.03,.86 Q.12,1 .29,1 Q.54,1 .54,.77 Q.54,.55 .24,.55 Q.58,.55 .58,.27 Q.58,0 .29,0 Q.08,0 0,.16'],
  4: [0.6, 'M.44,0 L.44,1 L0,.3 L.6,.3'],
  5: [0.58, 'M.52,1 L.08,1 L.04,.55 Q.14,.64 .29,.64 Q.58,.64 .58,.32 Q.58,0 .28,0 Q.08,0 0,.15'],
  6: [0.58, 'M.5,.9 Q.42,1 .31,1 Q0,1 0,.42 Q0,0 .3,0 Q.58,0 .58,.31 Q.58,.6 .3,.6 Q.08,.6 .01,.36'],
  7: [0.56, 'M0,1 L.56,1 L.2,0'],
  8: [0.58, 'O.29,.77,.23,.23 O.29,.27,.29,.27'],
  9: [0.58, 'M.57,.62 Q.5,.4 .28,.4 Q0,.4 0,.69 Q0,1 .28,1 Q.58,1 .58,.58 Q.58,0 .26,0 Q.15,0 .08,.1'],
  '&': [0.72, 'M.72,0 L.2,.62 Q.08,.78 .13,.88 Q.18,1 .32,1 Q.48,1 .48,.84 Q.48,.72 .3,.6 Q0,.42 0,.22 Q0,0 .26,0 Q.56,0 .68,.4'],
  '-': [0.3, 'M0,.42 L.3,.42'],
  '–': [0.42, 'M0,.42 L.42,.42'],
  '—': [0.62, 'M0,.42 L.62,.42'],
  '·': [0.04, 'M.02,.47 L.02,.5'],
  '•': [0.1, 'M.05,.36 L.05,.42'],
  '.': [0.04, 'M.02,0 L.02,.02'],
  ',': [0.08, 'M.06,.04 L0,-.14'],
  ':': [0.04, 'M.02,.08 L.02,.1 M.02,.5 L.02,.52'],
  ';': [0.08, 'M.06,.04 L0,-.14 M.06,.5 L.06,.52'],
  '!': [0.04, 'M.02,1 L.02,.32 M.02,.02 L.02,.04'],
  '?': [0.5, 'M0,.8 Q.04,1 .26,1 Q.5,1 .5,.77 Q.5,.6 .32,.5 Q.24,.44 .24,.3 M.24,.02 L.24,.04'],
  "'": [0.04, 'M.03,1 L0,.8'],
  '"': [0.18, 'M.03,1 L0,.8 M.18,1 L.15,.8'],
  '(': [0.18, 'M.18,1.08 Q-.1,.5 .18,-.12'],
  ')': [0.18, 'M0,1.08 Q.28,.5 0,-.12'],
  '/': [0.42, 'M0,-.08 L.42,1.05'],
  '+': [0.44, 'M0,.44 L.44,.44 M.22,.66 L.22,.22'],
  '=': [0.42, 'M0,.56 L.42,.56 M0,.3 L.42,.3'],
  '%': [0.72, 'O.15,.82,.15,.18 O.57,.18,.15,.18 M.62,1 L.1,0'],
  '#': [0.6, 'M.2,1 L.1,0 M.5,1 L.4,0 M.04,.66 L.6,.66 M0,.34 L.56,.34'],
  '>': [0.42, 'M0,.7 L.42,.42 L0,.14'],
  '<': [0.42, 'M.42,.7 L0,.42 L.42,.14'],
  '→': [0.7, 'M0,.44 L.7,.44 M.46,.7 L.7,.44 L.46,.18'],
  '←': [0.7, 'M.7,.44 L0,.44 M.24,.7 L0,.44 L.24,.18'],
  '↓': [0.46, 'M.23,.95 L.23,0 M0,.26 L.23,0 L.46,.26'],
  '↑': [0.46, 'M.23,0 L.23,.95 M0,.7 L.23,.95 L.46,.7'],
  '~': [0.44, 'M0,.38 Q.11,.54 .22,.43 Q.33,.32 .44,.48'],
  '*': [0.34, 'M.17,.98 L.17,.62 M0,.9 L.34,.7 M.34,.9 L0,.7'],
  '×': [0.36, 'M0,.62 L.36,.24 M.36,.62 L0,.24'],
  '$': [0.58, 'M.56,.8 Q.47,.94 .28,.94 Q.02,.94 .02,.73 Q.02,.56 .28,.51 Q.58,.46 .58,.27 Q.58,.06 .29,.06 Q.08,.06 0,.22 M.29,1.1 L.29,-.1'],
};
const SAME: Record<string, string> = { '’': "'", '‘': "'", '“': '"', '”': '"', '−': '-', '…': '...' };

// ───────────────────────────── Hangul ─────────────────────────────

const CONS: Record<string, string> = {
  ㄱ: 'M.04,.93 L.94,.93 Q.95,.45 .8,.02',
  ㄴ: 'M.07,1 L.07,.07 L.97,.07',
  ㄷ: 'M.95,.94 L.07,.94 L.07,.06 L.97,.06',
  ㄹ: 'M.05,.96 L.93,.96 L.93,.52 L.07,.52 L.07,.05 L.97,.05',
  ㅁ: 'M.08,.94 L.92,.94 L.92,.05 L.08,.05 L.08,.94',
  ㅂ: 'M.08,1 L.08,.04 L.92,.04 L.92,1 M.08,.52 L.92,.52',
  ㅅ: 'M.5,1 Q.48,.42 .02,.03 M.5,.68 Q.6,.28 .98,.03',
  ㅇ: 'O.5,.5,.46,.48',
  ㅈ: 'M.07,.94 L.93,.94 M.5,.94 Q.47,.4 .02,.03 M.52,.6 Q.62,.26 .98,.03',
  ㅊ: 'M.36,1.05 L.64,1.05 M.07,.78 L.93,.78 M.5,.78 Q.47,.34 .02,.02 M.52,.5 Q.62,.22 .98,.02',
  ㅋ: 'M.04,.93 L.94,.93 Q.95,.45 .8,.02 M.06,.5 L.92,.5',
  ㅌ: 'M.95,.95 L.07,.95 L.07,.05 L.97,.05 M.07,.5 L.9,.5',
  ㅍ: 'M.03,.93 L.97,.93 M.03,.06 L.97,.06 M.3,.93 L.34,.06 M.7,.93 L.66,.06',
  ㅎ: 'M.34,1.05 L.66,1.05 M.04,.8 L.96,.8 O.5,.32,.38,.32',
};
/** ㄱ and ㅋ in front of an upright vowel sweep down to the left. */
const SWEPT: Record<string, string> = {
  ㄱ: 'M.04,.93 L.93,.93 Q.9,.36 .2,.0',
  ㅋ: 'M.04,.93 L.93,.93 Q.9,.36 .2,.0 M.08,.54 L.84,.52',
};
const DOUBLE: Record<string, [string, string]> = {
  ㄲ: ['ㄱ', 'ㄱ'], ㄸ: ['ㄷ', 'ㄷ'], ㅃ: ['ㅂ', 'ㅂ'], ㅆ: ['ㅅ', 'ㅅ'], ㅉ: ['ㅈ', 'ㅈ'],
  ㄳ: ['ㄱ', 'ㅅ'], ㄵ: ['ㄴ', 'ㅈ'], ㄶ: ['ㄴ', 'ㅎ'], ㄺ: ['ㄹ', 'ㄱ'], ㄻ: ['ㄹ', 'ㅁ'], ㄼ: ['ㄹ', 'ㅂ'], ㄽ: ['ㄹ', 'ㅅ'],
  ㄾ: ['ㄹ', 'ㅌ'], ㄿ: ['ㄹ', 'ㅍ'], ㅀ: ['ㄹ', 'ㅎ'], ㅄ: ['ㅂ', 'ㅅ'],
};
const UPRIGHT: Record<string, string> = {
  ㅏ: 'M.4,1 L.4,0 M.4,.52 L1,.52',
  ㅑ: 'M.4,1 L.4,0 M.4,.66 L1,.66 M.4,.38 L1,.38',
  ㅓ: 'M.8,1 L.8,0 M.1,.52 L.8,.52',
  ㅕ: 'M.8,1 L.8,0 M.1,.66 L.8,.66 M.1,.38 L.8,.38',
  ㅣ: 'M.6,1 L.6,0',
  ㅐ: 'M.22,.97 L.22,.03 M.86,1 L.86,0 M.22,.52 L.86,.52',
  ㅒ: 'M.22,.97 L.22,.03 M.86,1 L.86,0 M.22,.66 L.86,.66 M.22,.38 L.86,.38',
  ㅔ: 'M.46,.97 L.46,.03 M.95,1 L.95,0 M0,.52 L.46,.52',
  ㅖ: 'M.46,.97 L.46,.03 M.95,1 L.95,0 M0,.66 L.46,.66 M0,.38 L.46,.38',
};
const LYING: Record<string, string> = {
  ㅗ: 'M0,.12 L1,.12 M.5,.12 L.5,.95',
  ㅛ: 'M0,.12 L1,.12 M.33,.12 L.33,.95 M.67,.12 L.67,.95',
  ㅜ: 'M0,.88 L1,.88 M.5,.88 L.5,.02',
  ㅠ: 'M0,.88 L1,.88 M.33,.88 L.33,.02 M.67,.88 L.67,.02',
  ㅡ: 'M0,.5 L1,.5',
};
const MIXED: Record<string, [string, string]> = { ㅘ: ['ㅗ', 'ㅏ'], ㅙ: ['ㅗ', 'ㅐ'], ㅚ: ['ㅗ', 'ㅣ'], ㅝ: ['ㅜ', 'ㅓ'], ㅞ: ['ㅜ', 'ㅔ'], ㅟ: ['ㅜ', 'ㅣ'], ㅢ: ['ㅡ', 'ㅣ'] };
const INITIAL = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const MEDIAL = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const FINAL = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

type Box = readonly [number, number, number, number];

function hangul(code: number): Glyph {
  const n = code - 0xac00;
  const ini = INITIAL[Math.floor(n / 588)], med = MEDIAL[Math.floor((n % 588) / 28)], fin = FINAL[n % 28];
  const closed = fin !== ' ';
  const s: Stroke[] = [];
  const put = (path: string, [x0, y0, x1, y1]: Box): void => {
    for (const st of parse(path)) s.push(st.map(([x, y]) => [x0 + x * (x1 - x0), y0 + y * (y1 - y0)] as P2));
  };
  const cons = (j: string, b: Box, swept: boolean): void => {
    const d = DOUBLE[j];
    if (!d) {
      put((swept && SWEPT[j]) || CONS[j], b);
      return;
    }
    const m = (b[2] - b[0]) * 0.46;
    put((swept && SWEPT[d[0]]) || CONS[d[0]], [b[0], b[1], b[0] + m, b[3]]);
    put((swept && SWEPT[d[1]]) || CONS[d[1]], [b[2] - m, b[1], b[2], b[3]]);
  };
  const wide = !!DOUBLE[ini];
  if (UPRIGHT[med]) {
    const two = 'ㅐㅒㅔㅖ'.includes(med) ? 0.05 : 0;
    cons(ini, closed ? [0.03, 0.47, 0.5 - two + (wide ? 0.03 : 0), 0.97] : [0.03, 0.1, 0.52 - two + (wide ? 0.03 : 0), 0.93], true);
    put(UPRIGHT[med], closed ? [0.56 - two, 0.38, 0.93, 1.03] : [0.58 - two, -0.08, 0.95, 1.03]);
  } else if (LYING[med]) {
    cons(ini, closed ? [0.17, 0.64, 0.83, 1.02] : [0.15, 0.44, 0.85, 1.0], false);
    put(LYING[med], closed ? [0.0, 0.34, 0.96, 0.6] : med === 'ㅡ' ? [0.0, 0.0, 0.96, 0.3] : [0.0, -0.06, 0.96, 0.36]);
  } else {
    const [h, v] = MIXED[med];
    const two = v === 'ㅐ' || v === 'ㅔ' ? 0.05 : 0;
    cons(ini, closed ? [0.05, 0.64, 0.5 - two, 1.02] : [0.05, 0.47, 0.52 - two, 0.98], false);
    put(LYING[h], closed ? [0.0, 0.37, 0.56 - two, 0.6] : [0.0, 0.08, 0.58 - two, 0.4]);
    put(UPRIGHT[v], closed ? [0.63 - two, 0.34, 0.95, 1.03] : [0.64 - two, -0.08, 0.96, 1.03]);
  }
  if (closed) cons(fin, [0.16, -0.08, 0.86, 0.27], false);
  return { w: 0.96, s };
}

// ───────────────────────────── paths ─────────────────────────────

function parse(d: string): Stroke[] {
  const out: Stroke[] = [];
  let cur: Stroke = [];
  for (const m of d.matchAll(/([MLQO])([^MLQO]*)/g)) {
    const n = (m[2].match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (m[1] === 'M') out.push((cur = [[n[0], n[1]]]));
    else if (m[1] === 'L') cur.push([n[0], n[1]]);
    else if (m[1] === 'Q') {
      const [x0, y0] = cur[cur.length - 1];
      for (let i = 1; i <= 7; i++) {
        const t = i / 7, u = 1 - t;
        cur.push([u * u * x0 + 2 * u * t * n[0] + t * t * n[2], u * u * y0 + 2 * u * t * n[1] + t * t * n[3]]);
      }
    } else {
      const ring: Stroke = [];
      for (let i = 0; i <= 26; i++) {
        const a = Math.PI / 2 + (i / 26) * Math.PI * 2;
        ring.push([n[0] + Math.cos(a) * n[2], n[1] + Math.sin(a) * n[3]]);
      }
      out.push(ring);
      cur = ring;
    }
  }
  return out;
}

const cache = new Map<string, Glyph | null>();

function glyph(ch: string): Glyph | null {
  let g = cache.get(ch);
  if (g !== undefined) return g;
  const code = ch.codePointAt(0)!;
  if (code >= 0xac00 && code <= 0xd7a3) g = hangul(code);
  else {
    const l = LATIN[ch];
    g = l ? { w: l[0], s: parse(l[1]) } : null;
  }
  cache.set(ch, g);
  return g;
}

/** Can the whole text be written with these letters? */
export function canStroke(text: string): boolean {
  return [...text].every((c) => /\s/.test(c) || (SAME[c] !== undefined && [...SAME[c]].every((x) => !!glyph(x))) || !!glyph(c));
}

const SPACE = 0.36;
const isHangul = (c: string): boolean => c >= '\uac00' && c <= '\ud7a3';

export interface StrokeLine {
  strokes: Stroke[];
  width: number;
}

/** One line of text, starting at x = 0. `tracking` = gap between letters (cap heights). */
export function strokeLine(text: string, tracking = 0.2): StrokeLine {
  const strokes: Stroke[] = [];
  let x = 0;
  let width = 0;
  for (const raw of text) {
    for (const ch of SAME[raw] ?? raw) {
      if (/\s/.test(ch)) {
        x += SPACE;
        continue;
      }
      const g = glyph(ch);
      if (!g) continue;
      for (const s of g.s) strokes.push(s.map(([px, py]) => [px + x, py] as P2));
      width = x + g.w;
      x += g.w + (isHangul(ch) ? tracking * 0.55 : tracking);
    }
  }
  return { strokes, width };
}

/** Rounds the corners of a polyline (glass cannot be bent sharply): each one becomes a small curve of size r. */
export function bend(s: Stroke, r: number): Stroke {
  const closed = s.length > 3 && Math.hypot(s[0][0] - s[s.length - 1][0], s[0][1] - s[s.length - 1][1]) < 1e-6;
  const out: Stroke = [];
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const p = s[i];
    const a = i > 0 ? s[i - 1] : closed ? s[n - 2] : null;
    const b = i < n - 1 ? s[i + 1] : closed ? s[1] : null;
    if (!a || !b) {
      out.push(p);
      continue;
    }
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const dot = ((p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1])) / Math.max(1e-9, la * lb);
    if (dot > 0.86) {
      out.push(p);
      continue;
    }
    const q = Math.min(r, la * 0.45, lb * 0.45);
    const p0: P2 = [p[0] - ((p[0] - a[0]) / la) * q, p[1] - ((p[1] - a[1]) / la) * q];
    const p1: P2 = [p[0] + ((b[0] - p[0]) / lb) * q, p[1] + ((b[1] - p[1]) / lb) * q];
    for (let j = 0; j <= 4; j++) {
      const t = j / 4, u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * p[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * p[1] + t * t * p1[1]]);
    }
  }
  if (closed) out[out.length - 1] = out[0];
  return out;
}
