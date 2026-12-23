/**
 * Entropy coding of the integer streams in an .scb file (codec.ts): an adaptive binary range coder. Deflate treats
 * the values as text; here every value is coded with what its neighbours say about it (how large the values
 * before it were, the same vertex in another channel, the same frequency in the blocks to the left and above), which takes a
 * quarter off the files without changing a single value.
 *
 * Pure and exact: integers only, no three.js, no DOM, erasable TypeScript only (Node reads it too).
 */

/** Probabilities have 15 bits; every bit model learns fast at first and then ever slower. */
const ONE = 32768;
const RATE = new Int32Array(256);
for (let n = 0; n < 256; n++) RATE[n] = Math.round(65536 / (Math.min(n, 56) + 1.6));

/** Size classes of a magnitude. */
const CLASS = new Uint8Array(256);
for (let m = 0; m < 256; m++) CLASS[m] = m < 3 ? m : m < 5 ? 3 : m < 10 ? 4 : m < 24 ? 5 : 6;
const CLASSES = 7;
const cls = (m: number): number => CLASS[m > 255 ? 255 : m];

/** Adaptive bits. `range` keeps the interval, `low` / `code` the position. */
abstract class BitCoder {
  protected range = 0xffffffff;
  protected readonly p: Uint16Array;
  protected readonly n: Uint8Array;

  constructor(models: number) {
    this.p = new Uint16Array(models).fill(ONE / 2);
    this.n = new Uint8Array(models);
  }

  protected learn(i: number, bit: number): void {
    const n = this.n[i];
    const p = this.p[i];
    const d = bit ? ONE - p : -p;
    let q = p + ((d * RATE[n]) >> 16);
    if (q < 24) q = 24;
    else if (q > ONE - 24) q = ONE - 24;
    this.p[i] = q;
    if (n < 255) this.n[i] = n + 1;
  }

  /** p = probability of a 1. The argument is ignored by the decoder. */
  abstract bit(i: number, bit: number): number;
  abstract flat(bit: number): number;
}

class Encoder extends BitCoder {
  private low = 0; // up to 2^40: exact in a double
  private cache = 0;
  private pending = 1;
  private out = new Uint8Array(1 << 16);
  private size = 0;

  private push(b: number): void {
    if (this.size === this.out.length) {
      const o = new Uint8Array(this.size * 2);
      o.set(this.out);
      this.out = o;
    }
    this.out[this.size++] = b;
  }

  private shift(): void {
    if (this.low < 0xff000000 || this.low >= 0x100000000) {
      const carry = this.low >= 0x100000000 ? 1 : 0;
      let c = this.cache;
      do {
        this.push((c + carry) & 255);
        c = 255;
      } while (--this.pending);
      this.cache = Math.floor(this.low / 0x1000000) & 255;
    }
    this.pending++;
    this.low = (this.low % 0x1000000) * 256;
  }

  bit(i: number, bit: number): number {
    const bound = (this.range >>> 15) * this.p[i];
    if (bit) this.range = bound;
    else {
      this.low += bound;
      this.range = (this.range - bound) >>> 0;
    }
    this.learn(i, bit);
    while (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0;
      this.shift();
    }
    return bit;
  }

  flat(bit: number): number {
    this.range = this.range >>> 1;
    if (bit) this.low += this.range;
    while (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0;
      this.shift();
    }
    return bit;
  }

  finish(): Uint8Array {
    for (let i = 0; i < 5; i++) this.shift();
    return this.out.slice(0, this.size);
  }
}

class Decoder extends BitCoder {
  private code = 0;
  private at = 0;
  private readonly data: Uint8Array;

  constructor(models: number, data: Uint8Array) {
    super(models);
    this.data = data;
    for (let i = 0; i < 5; i++) this.code = ((this.code << 8) | this.next()) >>> 0;
  }

  private next(): number {
    return this.at < this.data.length ? this.data[this.at++] : 0;
  }

  bit(i: number): number {
    const p = this.p[i];
    const bound = (this.range >>> 15) * p;
    let bit: number;
    if (this.code < bound) {
      this.range = bound;
      bit = 1;
    } else {
      this.code = (this.code - bound) >>> 0;
      this.range = (this.range - bound) >>> 0;
      bit = 0;
    }
    this.learn(i, bit);
    while (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.next()) >>> 0;
    }
    return bit;
  }

  flat(): number {
    this.range = this.range >>> 1;
    let bit = 0;
    if (this.code >= this.range) {
      this.code = (this.code - this.range) >>> 0;
      bit = 1;
    }
    while (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.next()) >>> 0;
    }
    return bit;
  }
}

// ───────────────────────────── values ─────────────────────────────

const MAG_BITS = 16;
/** Bit models of one context: zero, sign after (0, −, +), length of the magnitude. */
const PER_CONTEXT = 4 + MAG_BITS;
/** Shared by all contexts of a stream: the leading bits of the magnitude, per length. */
const MANTISSA = MAG_BITS * 8;

const modelsFor = (contexts: number): number => contexts * PER_CONTEXT + MANTISSA;

/** Codes `v` (ignored when decoding) in context `ctx`; `last` = 0, 1 (negative), 2 (positive): sign of the value before. */
function value(c: BitCoder, contexts: number, base: number, v: number, ctx: number, last: number): number {
  const m0 = base + ctx * PER_CONTEXT;
  if (!c.bit(m0, v !== 0 ? 1 : 0)) return 0;
  const neg = c.bit(m0 + 1 + last, v < 0 ? 1 : 0);
  const a = v < 0 ? -v : v;
  const len = a ? 31 - Math.clz32(a) : 0;
  let e = 0;
  while (e < MAG_BITS - 1 && c.bit(m0 + 4 + e, e < len ? 1 : 0)) e++;
  let m = 1;
  const man = base + contexts * PER_CONTEXT + e * 8;
  for (let i = e - 1, t = 1; i >= 0; i--) {
    const b = (a >> i) & 1;
    if (t < 8) {
      const r = c.bit(man + t, b);
      m = m * 2 + r;
      t = t * 2 + r;
    } else m = m * 2 + c.flat(b);
  }
  return neg ? -m : m;
}

const abs = (v: number): number => (v < 0 ? -v : v);

/** What a stream is made of; decides which neighbours a value is compared with. */
export type StreamKind =
  /** DCT coefficients, one frequency after the other: blocks per row, number of blocks. */
  | { kind: 'plane'; across: number; blocks: number }
  /** Vertex to vertex differences; `along` = channels of the same vertices that are known already. */
  | { kind: 'chain'; along: readonly Int32Array[] }
  /** Prediction errors of a grid. */
  | { kind: 'grid'; nx: number; ny: number };

function walk(c: BitCoder, k: StreamKind, v: Int32Array): void {
  const n = v.length;
  if (k.kind === 'plane') {
    const { across: bw, blocks } = k;
    const contexts = CLASSES * CLASSES;
    const busy = new Int32Array(blocks); // how much the finished frequencies of a block had to say
    for (let f = 0, o = 0; o < n; f++, o += blocks) {
      const base = f * modelsFor(contexts);
      for (let i = 0; i < blocks; i++) {
        const l = i % bw ? abs(v[o + i - 1]) : 0;
        const u = i >= bw ? abs(v[o + i - bw]) : 0;
        const r = i >= bw && (i + 1) % bw ? abs(v[o + i - bw + 1]) : 0;
        const x = (v[o + i] = value(c, contexts, base, v[o + i], cls((l * 2 + u * 2 + r) >> 2) * CLASSES + cls(busy[i]), 0));
        busy[i] = (busy[i] + abs(x) * 2) >> 1;
      }
    }
  } else if (k.kind === 'chain') {
    const contexts = CLASSES * CLASSES * CLASSES;
    const a = k.along[0] ?? null;
    const b = k.along[1] ?? null;
    let p = 0, q = 0, s = 0;
    for (let i = 0; i < n; i++) {
      const ctx = (cls((p * 3 + q * 2 + 1) >> 2) * CLASSES + (a ? cls(abs(a[i])) : 0)) * CLASSES + (b ? cls(abs(b[i])) : 0);
      const x = (v[i] = value(c, contexts, 0, v[i], ctx, s));
      q = (q + p) >> 1;
      p = abs(x);
      s = x === 0 ? 0 : x < 0 ? 1 : 2;
    }
  } else {
    const contexts = CLASSES * CLASSES;
    const { nx } = k;
    const nxy = nx * k.ny;
    for (let i = 0; i < n; i++) {
      const l = i ? abs(v[i - 1]) : 0;
      const u = i >= nx ? abs(v[i - nx]) : 0;
      const d = i >= nxy ? abs(v[i - nxy]) : 0;
      v[i] = value(c, contexts, 0, v[i], cls((l + u) >> 1) * CLASSES + cls(d), 0);
    }
  }
}

const modelCount = (k: StreamKind, n: number): number =>
  k.kind === 'plane' ? Math.ceil(n / k.blocks) * modelsFor(CLASSES * CLASSES) : modelsFor(k.kind === 'chain' ? CLASSES ** 3 : CLASSES * CLASSES);

export function encodeValues(v: Int32Array, k: StreamKind): Uint8Array {
  const c = new Encoder(modelCount(k, v.length));
  walk(c, k, v);
  return c.finish();
}

export function decodeValues(data: Uint8Array, count: number, k: StreamKind): Int32Array {
  const v = new Int32Array(count);
  walk(new Decoder(modelCount(k, count), data), k, v);
  return v;
}
