/** The range coder of the baked light files: exact, for anything a stream can hold. */
import { describe, expect, it } from 'vitest';
import { decodeValues, encodeValues, type StreamKind } from '../src/lighting/entropy';
import { decodeScb, encodeScb, recodeScb, type ScbSource } from '../src/lighting/codec';

let seed = 9;
const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const noisy = (n: number, big: number): Int32Array => Int32Array.from({ length: n }, (_, i) => Math.round((rnd() - 0.5) * (i % 97 === 0 ? 65534 : rnd() * rnd() * big)));

describe('entropy coder', () => {
  it('gives back exactly what went in', () => {
    const kinds: StreamKind[] = [
      { kind: 'plane', across: 7, blocks: 35 },
      { kind: 'chain', along: [] },
      { kind: 'chain', along: [noisy(35 * 64, 40), noisy(35 * 64, 3)] },
      { kind: 'grid', nx: 8, ny: 5 },
    ];
    for (const k of kinds) for (const big of [0, 2, 60, 5000]) {
      const v = noisy(35 * 64, big);
      const z = encodeValues(v.slice(), k);
      expect(decodeValues(z, v.length, k)).toEqual(v);
    }
  });
  it('handles the extremes and nothing at all', () => {
    for (const v of [new Int32Array(0), new Int32Array(5000), Int32Array.from([32767, -32768, 0, 1, -1, 32767, -32768])]) {
      expect(decodeValues(encodeValues(v.slice(), { kind: 'chain', along: [] }), v.length, { kind: 'chain', along: [] })).toEqual(v);
    }
    // runs that make carries travel through the output
    const long = Int32Array.from({ length: 200000 }, (_, i) => (i % 5000 < 4990 ? 0 : -1));
    expect(decodeValues(encodeValues(long.slice(), { kind: 'grid', nx: 50, ny: 40 }), long.length, { kind: 'grid', nx: 50, ny: 40 })).toEqual(long);
  });
  it('writes files that are current, and leaves those alone', () => {
    const w = 40, h = 24, n = 500, dims = [6, 5, 4];
    const f = (k: number): Float32Array => Float32Array.from({ length: k }, () => rnd() * 2);
    const src: ScbSource = {
      levelId: 'x', geomHash: 'g', layoutHash: 'l', defHash: 'd', lightmap: { width: w, height: h }, vertexCount: n, volume: { min: [0, 0, 0], max: [3, 2, 2], dims }, meta: {},
      lmL0: f(w * h * 3), lmL1: f(w * h * 3), lmValid: new Uint8Array(w * h).fill(1), vtxL0: f(n * 3), vtxL1: f(n * 3), volL0: f(120 * 3), volL1: f(120 * 3), volValid: new Uint8Array(120).fill(1),
    };
    const file = encodeScb(src);
    expect(recodeScb(file)).toBeNull();
    const d = decodeScb(file);
    expect(d.vtx0.length).toBe(n * 4);
    expect(d.header.sections.every((s) => s.n! > 0)).toBe(true);
  });
});
