/**
 * Crack-free refinement for meshes that store light per vertex: every edge longer than `maxEdge` is
 * split at its midpoint until none is left. The decision depends on the edge alone, so neighbouring
 * triangles always agree. Pure and deterministic.
 */
import * as THREE from 'three';

const MAX_PASSES = 7;

/**
 * Returns `geo` itself when it is fine already, else a new geometry with every attribute interpolated.
 * `maxEdge` is in the units of the geometry (metres: level geometry is not scaled).
 */
export function tessellate(geo: THREE.BufferGeometry, maxEdge: number): THREE.BufferGeometry {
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
  const data = src.map((a) => Array.from(a.array as Float32Array));
  const pos = data[names.indexOf('position')];
  let count = count0;
  const mid = (cache: Map<number, number>, a: number, b: number): number => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = lo * 4194304 + hi;
    let m = cache.get(key);
    if (m === undefined) {
      m = count++;
      cache.set(key, m);
      for (let k = 0; k < data.length; k++) {
        const s = src[k].itemSize;
        const d = data[k];
        for (let c = 0; c < s; c++) d[m * s + c] = (d[lo * s + c] + d[hi * s + c]) / 2;
      }
    }
    return m;
  };
  let tris: number[] = Array.from(index);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const cache = new Map<number, number>();
    const next: number[] = [];
    let split = false;
    for (let i = 0; i < tris.length; i += 3) {
      const a = tris[i], b = tris[i + 1], c = tris[i + 2];
      const ab = d2(pos, a, b) > limit, bc = d2(pos, b, c) > limit, ca = d2(pos, c, a) > limit;
      const n = (ab ? 1 : 0) + (bc ? 1 : 0) + (ca ? 1 : 0);
      if (n === 0) {
        next.push(a, b, c);
        continue;
      }
      split = true;
      if (n === 3) {
        const x = mid(cache, a, b), y = mid(cache, b, c), z = mid(cache, c, a);
        next.push(a, x, z, x, b, y, z, y, c, x, y, z);
      } else if (n === 1) {
        if (ab) { const x = mid(cache, a, b); next.push(a, x, c, x, b, c); }
        else if (bc) { const y = mid(cache, b, c); next.push(b, y, a, y, c, a); }
        else { const z = mid(cache, c, a); next.push(c, z, b, z, a, b); }
      } else {
        // two long edges meet in one corner: cut it off, split the rest along the shorter diagonal
        const [p, q, r] = !ab ? [c, a, b] : !bc ? [a, b, c] : [b, c, a]; // p = corner shared by the long edges
        const x = mid(cache, p, q), y = mid(cache, p, r);
        next.push(p, x, y);
        if (d2(pos, x, r) <= d2(pos, y, q)) next.push(x, q, r, x, r, y);
        else next.push(x, q, y, q, r, y);
      }
    }
    tris = next;
    if (!split) break;
  }

  const out = new THREE.BufferGeometry();
  for (let k = 0; k < names.length; k++) {
    const a = src[k];
    const C = (a.array as Float32Array).constructor as new (d: number[]) => THREE.TypedArray;
    const arr = new C(data[k]);
    if (names[k] === 'normal') {
      const f = arr as Float32Array;
      for (let i = count0; i < count; i++) {
        const l = Math.hypot(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]) || 1;
        f[i * 3] /= l;
        f[i * 3 + 1] /= l;
        f[i * 3 + 2] /= l;
      }
    }
    out.setAttribute(names[k], new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(count > 65535 ? new Uint32Array(tris) : new Uint16Array(tris), 1));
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
  get(geo: THREE.BufferGeometry, maxEdge: number): THREE.BufferGeometry {
    const key = contentKey(geo);
    if (this.fine.has(key)) return geo;
    let g = this.made.get(key);
    if (!g) {
      g = tessellate(geo, maxEdge);
      if (g === geo) this.fine.add(key);
      else this.made.set(key, g);
    }
    return g;
  }
}
