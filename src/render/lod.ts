/**
 * Levels of detail for one piece of a static mesh: index lists over the ORIGINAL vertices (meshoptimizer), so
 * baked light, colours and uvs stay where they are and a level costs nothing but its indices.
 *
 * The simplifier keeps normals, vertex colours and baked light as well as the shape: a wide tessellated table top
 * that carries a light gradient only loses the triangles the gradient does not need.
 *
 * Pure; runs in a worker (lod.worker.ts) or on the main thread (test mode, no worker).
 */
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

export interface LodJob {
  id: number;
  /** All vertices of the mesh. */
  position: Float32Array;
  /** Interleaved, ATTRS floats per vertex: normal, √colour, log-luminance of the baked light. */
  attributes: Float32Array;
  /** Triangles, grouped by piece, and where each piece starts / how long it is (indices). */
  index: Uint32Array;
  pieces: Array<{ start: number; count: number }>;
  /** Foliage, wire mesh: nothing printed on it, simplify freely. */
  loose?: boolean;
}

export interface LodLevel {
  index: Uint32Array;
  /** How far the surface may be off (m). */
  error: number;
}

export interface LodResult {
  id: number;
  /** Per piece: coarser and coarser levels (the original is not repeated). */
  levels: LodLevel[][];
}

export const ATTRS = 7;
const WEIGHTS = [0.35, 0.35, 0.35, 0.6, 0.6, 0.6, 1.1];

/** Error allowed per level (m): each is used once it is smaller than about a pixel. */
export const LOD_ERRORS = [0.004, 0.015, 0.05] as const;

export async function lodReady(): Promise<boolean> {
  if (!MeshoptSimplifier.supported) return false;
  await MeshoptSimplifier.ready;
  return true;
}

/**
 * What is painted on things: lettering, dial marks, curved labels. These are open islands of triangles, thinner than
 * the first level's error or lying closer than that to the surface behind them. The error allows the simplifier to move
 * their vertices by 4 mm, which turns words into crumbs and lets labels sink into bottles and drums. The first level keeps
 * them as they are. Flat pieces (letters, signs, printed shapes) keep their outline on every level unless they are tiny: the
 * simplifier measures how far a surface moves, not how an outline in its own plane melts. Returns flags per vertex:
 * 1 = locked on the first level, 3 = on all.
 */
export function detailLock(index: Uint32Array, position: Float32Array): Uint8Array {
  const n = position.length / 3;
  const root = new Int32Array(n).map((_, i) => i);
  const find = (a: number): number => {
    while (root[a] !== a) a = root[a] = root[root[a]];
    return a;
  };
  for (let t = 0; t < index.length; t += 3) {
    const r = find(index[t]);
    root[find(index[t + 1])] = r;
    root[find(index[t + 2])] = r;
  }
  // per island: box, area, sum of area normals
  const at = new Map<number, Float64Array>();
  const p = position;
  for (let t = 0; t < index.length; t += 3) {
    const r = find(index[t]);
    let e = at.get(r);
    if (!e) at.set(r, (e = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 0, 0, 0, 0])));
    const a = index[t] * 3;
    const b = index[t + 1] * 3;
    const c = index[t + 2] * 3;
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) {
      if (p[v + k] < e[k]) e[k] = p[v + k];
      if (p[v + k] > e[3 + k]) e[3 + k] = p[v + k];
    }
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = (uy * vz - uz * vy) / 2, y = (uz * vx - ux * vz) / 2, z = (ux * vy - uy * vx) / 2;
    e[6] += Math.hypot(x, y, z);
    e[7] += x;
    e[8] += y;
    e[9] += z;
  }
  const keep = new Map<number, number>();
  for (const [r, e] of at) {
    const d = Math.hypot(e[3] - e[0], e[4] - e[1], e[5] - e[2]);
    const flat = Math.hypot(e[7], e[8], e[9]) / e[6]; // 1 = a plane, 0 = closed
    const stroke = d < 0.35 && flat > 0.85 && e[6] / d < 0.012 && e[6] < 0.3 * d * d;
    const label = d > 0.05 && d < 0.6 && flat > 0.75 && flat < 0.998;
    const print = d < 0.6 && flat > 0.985;
    if (print && d > 0.05) keep.set(r, 3);
    else if (stroke || label || print) keep.set(r, 1);
  }
  const lock = new Uint8Array(n);
  if (keep.size) for (const i of index) lock[i] = keep.get(find(i)) ?? 0;
  return lock;
}

/**
 * Where two colours meet: vertices that share their place with one of another colour (flat prints, lettering cut into a
 * surface, stripes). The simplifier treats such a seam as free to move and melts the drawing, so they stay on every level.
 */
export function seamLock(position: Float32Array, attributes: Float32Array, lock: Uint8Array): Uint8Array {
  const n = position.length / 3;
  const out = lock.slice();
  const bits = new Uint32Array(position.buffer, position.byteOffset, position.length);
  let size = 1024;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const next = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const x = bits[i * 3], y = bits[i * 3 + 1], z = bits[i * 3 + 2];
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    for (let j = table[h]; j >= 0; j = next[j]) {
      if (bits[j * 3] !== x || bits[j * 3 + 1] !== y || bits[j * 3 + 2] !== z) continue;
      const a = i * ATTRS, b = j * ATTRS;
      if (Math.abs(attributes[a + 3] - attributes[b + 3]) + Math.abs(attributes[a + 4] - attributes[b + 4]) + Math.abs(attributes[a + 5] - attributes[b + 5]) > 0.09) out[i] = out[j] = 1;
    }
    next[i] = table[h];
    table[h] = i;
  }
  return out;
}

export function buildLods(job: LodJob): LodResult {
  const levels: LodLevel[][] = [];
  // foliage, meshes and perforated sheet are made of thousands of small islands: locking them would keep everything
  const none = new Uint8Array(job.position.length / 3);
  const seams = job.loose ? none : seamLock(job.position, job.attributes, none);
  const detail = job.loose ? none : detailLock(job.index, job.position);
  const fine = detail.map((d, i) => (d || seams[i] ? 1 : 0));
  const coarse = detail.map((d, i) => (d > 1 || seams[i] ? 1 : 0));
  for (const p of job.pieces) {
    const out: LodLevel[] = [];
    let cur: Uint32Array = job.index.slice(p.start, p.start + p.count);
    let total = 0;
    for (const e of LOD_ERRORS) {
      if (cur.length < 600) break;
      const [next] = MeshoptSimplifier.simplifyWithAttributes(
        cur, job.position, 3, job.attributes, ATTRS, WEIGHTS, e === LOD_ERRORS[0] ? fine : coarse,
        Math.max(3, Math.floor(cur.length * 0.12 / 3) * 3), e, ['Sparse', 'ErrorAbsolute'],
      );
      total += e;
      // a level that saves less than a quarter is not worth a switch
      if (next.length > cur.length * 0.75) continue;
      out.push({ index: next, error: total });
      cur = next;
    }
    levels.push(out);
  }
  return { id: job.id, levels };
}
