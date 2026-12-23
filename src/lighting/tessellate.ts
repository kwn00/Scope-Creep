/**
 * Crack-free refinement for meshes that store light per vertex: every edge longer than `maxEdge` is
 * split at its midpoint until none is left. The decision depends on the edge alone, so neighbouring
 * triangles always agree. Pure and deterministic.
 */
import * as THREE from 'three';
import { run, type Steps } from '../render/slices';

const MAX_PASSES = 7;

/** Edge (lower vertex, higher vertex) → vertex in its middle, for one pass. */
class EdgeTable {
  private keys = new Uint32Array(0);
  private values = new Int32Array(0);
  private mask = 0;

  /** Empty it, with room for `n` edges. */
  begin(n: number): void {
    let size = 1024;
    while (size < n * 2) size *= 2;
    if (size > this.values.length) {
      this.keys = new Uint32Array(size * 2);
      this.values = new Int32Array(size);
    }
    this.mask = this.values.length - 1;
    this.values.fill(-1);
  }

  private slot(lo: number, hi: number): number {
    let h = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) >>> 0;
    h = (h ^ (h >>> 15)) & this.mask;
    while (this.values[h] >= 0 && (this.keys[h * 2] !== lo || this.keys[h * 2 + 1] !== hi)) h = (h + 1) & this.mask;
    return h;
  }

  find(lo: number, hi: number): number {
    return this.values[this.slot(lo, hi)];
  }

  put(lo: number, hi: number, v: number): void {
    const h = this.slot(lo, hi);
    this.keys[h * 2] = lo;
    this.keys[h * 2 + 1] = hi;
    this.values[h] = v;
  }
}

/**
 * Returns `geo` itself when it is fine already, else a new geometry with every attribute interpolated.
 * `maxEdge` is in the units of the geometry (metres: level geometry is not scaled).
 */
export function tessellate(geo: THREE.BufferGeometry, maxEdge: number): THREE.BufferGeometry {
  return run(tessellateSteps(geo, maxEdge));
}

/** Triangles between two places where the work may be interrupted. */
const STRIDE = 16384;

/** The same work with pauses. */
export function* tessellateSteps(geo: THREE.BufferGeometry, maxEdge: number): Steps<THREE.BufferGeometry> {
  const P = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!P || !(P.array instanceof Float32Array) || (P as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) return geo;
  const limit = maxEdge * maxEdge;
  const count0 = P.count;
  let index: number[] | Uint32Array | Uint16Array;
  if (geo.index) index = geo.index.array as Uint32Array;
  else {
    const seq = new Uint32Array(count0);
    for (let i = 0; i < count0; i++) seq[i] = i;
    index = seq;
  }
  const px = P.array as Float32Array;
  let long = false;
  const d2 = (pos: ArrayLike<number>, a: number, b: number): number => {
    const x = pos[a * 3] - pos[b * 3];
    const y = pos[a * 3 + 1] - pos[b * 3 + 1];
    const z = pos[a * 3 + 2] - pos[b * 3 + 2];
    return x * x + y * y + z * z;
  };
  for (let i = 0; i < index.length && !long; i += 3) {
    long = d2(px, index[i], index[i + 1]) > limit || d2(px, index[i + 1], index[i + 2]) > limit || d2(px, index[i + 2], index[i]) > limit;
  }
  if (!long) return geo;

  const names = Object.keys(geo.attributes);
  const src = names.map((n) => geo.attributes[n] as THREE.BufferAttribute);
  if (src.some((a) => (a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute)) return geo;
  // Positions decide which edges are split: they are kept in full precision, everything else follows from the two ends
  // of the edge a vertex sits on, in the order the vertices were made.
  let pos = new Float64Array(Math.ceil(px.length * 1.5));
  pos.set(px);
  let ends = new Uint32Array(count0 + 1024);
  let count = count0;
  const table = new EdgeTable();
  const mid = (a: number, b: number): number => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const found = table.find(lo, hi);
    if (found >= 0) return found;
    const m = count++;
    table.put(lo, hi, m);
    if (m * 3 + 3 > pos.length) {
      const p = new Float64Array(pos.length * 2);
      p.set(pos);
      pos = p;
    }
    const e = (m - count0) * 2;
    if (e + 2 > ends.length) {
      const q = new Uint32Array(ends.length * 2);
      q.set(ends);
      ends = q;
    }
    ends[e] = lo;
    ends[e + 1] = hi;
    for (let c = 0; c < 3; c++) pos[m * 3 + c] = (pos[lo * 3 + c] + pos[hi * 3 + c]) / 2;
    return m;
  };
  let tris: Uint32Array = Uint32Array.from(index);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    // how long are the three edges of every triangle?
    const flags = new Uint8Array(tris.length / 3);
    let cuts = 0;
    let size = 0;
    for (let t = 0; t < flags.length; t++) {
      const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
      const ab = d2(pos, a, b) > limit ? 1 : 0, bc = d2(pos, b, c) > limit ? 1 : 0, ca = d2(pos, c, a) > limit ? 1 : 0;
      flags[t] = ab | (bc << 1) | (ca << 2);
      if (t % STRIDE === STRIDE - 1) yield;
      cuts += ab + bc + ca;
      size += 1 + ab + bc + ca;
    }
    if (!cuts) break;
    table.begin(cuts);
    const next = new Uint32Array(size * 3);
    let o = 0;
    const push = (a: number, b: number, c: number): void => {
      next[o++] = a;
      next[o++] = b;
      next[o++] = c;
    };
    for (let t = 0; t < flags.length; t++) {
      const a = tris[t * 3], b = tris[t * 3 + 1], c = tris[t * 3 + 2];
      const f = flags[t];
      if (t % STRIDE === STRIDE - 1) yield;
      if (f === 0) push(a, b, c);
      else if (f === 7) {
        const x = mid(a, b), y = mid(b, c), z = mid(c, a);
        push(a, x, z);
        push(x, b, y);
        push(z, y, c);
        push(x, y, z);
      } else if (f === 1) {
        const x = mid(a, b);
        push(a, x, c);
        push(x, b, c);
      } else if (f === 2) {
        const y = mid(b, c);
        push(b, y, a);
        push(y, c, a);
      } else if (f === 4) {
        const z = mid(c, a);
        push(c, z, b);
        push(z, a, b);
      } else {
        // two long edges meet in one corner: cut it off, split the rest along the shorter diagonal
        const p = !(f & 1) ? c : !(f & 2) ? a : b; // corner shared by the long edges
        const q = !(f & 1) ? a : !(f & 2) ? b : c;
        const r = !(f & 1) ? b : !(f & 2) ? c : a;
        const x = mid(p, q), y = mid(p, r);
        push(p, x, y);
        if (d2(pos, x, r) <= d2(pos, y, q)) {
          push(x, q, r);
          push(x, r, y);
        } else {
          push(x, q, y);
          push(q, r, y);
        }
      }
    }
    tris = next;
    yield;
  }

  const out = new THREE.BufferGeometry();
  for (let k = 0; k < names.length; k++) {
    const a = src[k];
    const size = a.itemSize;
    const from = a.array as Float32Array;
    const arr = new (from.constructor as new (n: number) => Float32Array)(count * size);
    if (names[k] === 'position') for (let i = 0; i < count * 3; i++) arr[i] = pos[i];
    else {
      arr.set(from);
      const whole = !(from instanceof Float32Array);
      for (let m = count0, e = 0; m < count; m++, e += 2) {
        const lo = ends[e] * size, hi = ends[e + 1] * size;
        for (let c = 0; c < size; c++) {
          const v = (arr[lo + c] + arr[hi + c]) / 2;
          arr[m * size + c] = whole ? Math.trunc(v) : v;
        }
      }
    }
    if (names[k] === 'normal') {
      for (let i = count0; i < count; i++) {
        const l = Math.hypot(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]) || 1;
        arr[i * 3] /= l;
        arr[i * 3 + 1] /= l;
        arr[i * 3 + 2] /= l;
      }
    }
    out.setAttribute(names[k], new THREE.BufferAttribute(arr, size, a.normalized));
    yield;
  }
  out.setIndex(new THREE.BufferAttribute(count > 65535 ? tris : new Uint16Array(tris), 1));
  out.boundingBox = geo.boundingBox ? geo.boundingBox.clone() : null;
  out.boundingSphere = geo.boundingSphere ? geo.boundingSphere.clone() : null;
  return out;
}

/** Fingerprint of a geometry: all positions, a sample of the rest (which level code derives from the same inputs). */
function contentKey(geo: THREE.BufferGeometry): string {
  let h = 0x811c9dc5;
  const eat = (a: THREE.TypedArray, stride: number): void => {
    if (a.byteOffset % 4 === 0) {
      const w = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2);
      for (let i = 0; i < w.length; i += stride) h = Math.imul(h ^ w[i], 0x01000193) + (h >>> 15) | 0;
    }
    h = Math.imul(h ^ a.byteLength, 0x01000193);
  };
  const names = Object.keys(geo.attributes);
  for (const n of names) eat((geo.attributes[n] as THREE.BufferAttribute).array as THREE.TypedArray, n === 'position' ? 1 : 13);
  if (geo.index) eat(geo.index.array as THREE.TypedArray, 13);
  return `${names.join()}|${geo.getAttribute('position')?.count ?? 0}|${geo.index?.count ?? 0}|${(h >>> 0).toString(36)}`;
}

/** Refined geometry of the current level, kept (GPU buffers included) so that a restart does not redo it. */
export class RefineCache {
  private readonly made = new Map<string, THREE.BufferGeometry>();
  private readonly fine = new Set<string>();
  private owner = '';

  /** Entries belong to `owner`; those of another one are thrown away. Nothing may use them any more. */
  begin(owner: string): void {
    if (owner === this.owner) return;
    this.owner = owner;
    for (const g of this.made.values()) g.dispose();
    this.made.clear();
    this.fine.clear();
  }

  /** Like tessellate(). The result belongs to the cache: do not dispose or change it. */
  *get(geo: THREE.BufferGeometry, maxEdge: number): Steps<THREE.BufferGeometry> {
    const key = contentKey(geo);
    if (this.fine.has(key)) return geo;
    let g = this.made.get(key);
    if (!g) {
      g = yield* tessellateSteps(geo, maxEdge);
      if (g === geo) this.fine.add(key);
      else this.made.set(key, g);
    }
    return g;
  }
}
