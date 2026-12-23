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

/** Raw attributes of a mesh (copies: they travel to the worker) and how to cut it. */
export interface PlanJob {
  id: number;
  position: Float32Array;
  index: Uint16Array | Uint32Array;
  normal: Float32Array | null;
  color: Float32Array | null;
  /** Components per colour. */
  colorSize: number;
  /** Baked light, half floats × 4. */
  light: Uint16Array | null;
  cuts: readonly Cut[];
  /** Foliage, wire mesh: nothing printed on it, simplify freely. */
  loose: boolean;
}

/** A wall or a floor slab between two rooms: plane x, y or z = at, and what it covers of the other two axes. */
export interface Cut { axis: 0 | 1 | 2; at: number; u0: number; u1: number; v0: number; v1: number }

export interface PieceRange {
  /** Range of the original triangles in the index buffer (indices). */
  start: number;
  count: number;
  /** min x, y, z, max x, y, z */
  box: Float32Array;
}

/** Triangles sorted into compact pieces. */
export interface Split {
  id: number;
  index: Uint16Array | Uint32Array;
  pieces: PieceRange[];
}

/** The same index buffer with coarser versions of every piece behind it. */
export interface Lods {
  id: number;
  index: Uint16Array | Uint32Array;
  /** Per piece, finest first. */
  levels: Array<Array<{ start: number; count: number; error: number }>>;
}

export interface LodJob {
  id: number;
  /** All vertices of the mesh. */
  position: Float32Array;
  /** Interleaved, ATTRS floats per vertex: normal, √colour, log-luminance of the baked light. */
  attributes: Float32Array;
  /** Triangles, grouped by piece, and where each piece starts / how long it is (indices). */
  index: Uint32Array;
  pieces: ReadonlyArray<{ start: number; count: number }>;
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
const WEIGHTS = [0.35, 0.35, 0.35, 0.6, 0.6, 0.6, 1.6];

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
 * simplifier measures how far a surface moves, not how an outline in its own plane melts. A word has long and short strokes: the
 * limit is that of the short ones. Letters with a thickness are closed, but just as thin. Returns flags per vertex:
 * 1 = locked on the first level, 3 = on all.
 */
export function detailLock(index: Uint32Array, position: Float32Array): Uint8Array {
  const n = position.length / 3;
  const root = new Int32Array(n);
  for (let i = 0; i < n; i++) root[i] = i;
  const find = (a: number): number => {
    while (root[a] !== a) a = root[a] = root[root[a]];
    return a;
  };
  for (let t = 0; t < index.length; t += 3) {
    const r = find(index[t]);
    root[find(index[t + 1])] = r;
    root[find(index[t + 2])] = r;
  }
  // per island: box, area, sum of area normals (ten numbers each)
  const island = new Int32Array(n).fill(-1);
  let count = 0;
  for (let t = 0; t < index.length; t += 3) {
    const r = find(index[t]);
    if (island[r] < 0) island[r] = count++;
  }
  const E = new Float64Array(count * 10);
  for (let i = 0; i < count; i++) {
    E.fill(Infinity, i * 10, i * 10 + 3);
    E.fill(-Infinity, i * 10 + 3, i * 10 + 6);
  }
  const p = position;
  for (let t = 0; t < index.length; t += 3) {
    const e = island[find(index[t])] * 10;
    const a = index[t] * 3;
    const b = index[t + 1] * 3;
    const c = index[t + 2] * 3;
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(p[a + k], p[b + k], p[c + k]);
      const hi = Math.max(p[a + k], p[b + k], p[c + k]);
      if (lo < E[e + k]) E[e + k] = lo;
      if (hi > E[e + 3 + k]) E[e + 3 + k] = hi;
    }
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = (uy * vz - uz * vy) / 2, y = (uz * vx - ux * vz) / 2, z = (ux * vy - uy * vx) / 2;
    E[e + 6] += Math.sqrt(x * x + y * y + z * z);
    E[e + 7] += x;
    E[e + 8] += y;
    E[e + 9] += z;
  }
  const keep = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const e = i * 10;
    const area = E[e + 6];
    const d = Math.hypot(E[e + 3] - E[e], E[e + 4] - E[e + 1], E[e + 5] - E[e + 2]);
    const flat = Math.hypot(E[e + 7], E[e + 8], E[e + 9]) / area; // 1 = a plane, 0 = closed
    const stroke = d < 0.35 && flat > 0.85 && area / d < 0.012 && area < 0.3 * d * d;
    const label = d > 0.05 && d < 0.6 && flat > 0.75 && flat < 0.998;
    const print = d < 0.6 && flat > 0.985;
    const raised = d > 0.015 && d < 0.35 && flat < 0.75 && Math.min(E[e + 3] - E[e], E[e + 4] - E[e + 1], E[e + 5] - E[e + 2]) < 0.007;
    if ((print && d > 0.016) || (label && d > 0.1) || (raised && d > 0.06)) keep[i] = 3;
    else if (stroke || label || print || raised) keep[i] = 1;
  }
  const lock = new Uint8Array(n);
  for (const i of index) lock[i] = keep[island[find(i)]];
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

/** Open edges longer than this keep their place (m). */
const LONG_EDGE = 0.25;

/**
 * Long open edges: where a skirting ends on the floor or a moulding on the wall. Their ends are few, and moving them by the error
 * that is allowed opens a gap as long as the room, with the bright wall in it.
 */
export function edgeLock(index: Uint32Array, position: Float32Array, lock: Uint8Array): Uint8Array {
  const out = lock.slice();
  const at = (i: number): string => `${Math.round(position[i * 3] * 2000)},${Math.round(position[i * 3 + 1] * 2000)},${Math.round(position[i * 3 + 2] * 2000)}`;
  const seen = new Map<string, number>(); // edge → index of its only corner so far, -1: shared
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + ((k + 1) % 3)];
    if (edge2(position, a * 3, b * 3) < LONG_EDGE * LONG_EDGE) continue;
    const p = at(a), q = at(b);
    const key = p < q ? `${p}|${q}` : `${q}|${p}`;
    seen.set(key, seen.has(key) ? -1 : t + k);
  }
  for (const c of seen.values()) if (c >= 0) out[index[c]] = out[index[c - (c % 3) + ((c % 3) + 1) % 3]] = 1;
  return out;
}

/**
 * The simplifier's error is an estimate: now and then it drops a thin face as a whole (the front of a rail, a label) and calls that
 * four millimetres. So every triangle of the original is looked up in the result: is there, within the error, a surface that faces
 * the same way? Those that are not covered come back as they were. Returns the triangles to draw.
 */
export function patched(P: Float32Array, whole: Uint32Array, coarse: Uint32Array, error: number): Uint32Array<ArrayBuffer> {
  const tol = error * 1.5 + 0.0005;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const i of whole) for (let k = 0; k < 3; k++) {
    const v = P[i * 3 + k];
    if (v < lo[k]) lo[k] = v;
    if (v > hi[k]) hi[k] = v;
  }
  // cells with the coarse triangles that come near them: a point only has to look into its own
  const cell = Math.max(0.05, tol * 2, (hi[0] - lo[0]) / 60, (hi[1] - lo[1]) / 60, (hi[2] - lo[2]) / 60);
  const nx = Math.floor((hi[0] - lo[0]) / cell) + 1, ny = Math.floor((hi[1] - lo[1]) / cell) + 1, nz = Math.floor((hi[2] - lo[2]) / cell) + 1;
  const head = new Int32Array(nx * ny * nz).fill(-1);
  let links = new Int32Array(coarse.length * 2); // triangle, next
  let used = 0;
  const T = coarse.length / 3;
  const N = new Float32Array(T * 3);
  const at = (v: number, k: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor((v - lo[k]) / cell)));
  for (let t = 0; t < T; t++) {
    const a = coarse[t * 3] * 3, b = coarse[t * 3 + 1] * 3, c = coarse[t * 3 + 2] * 3;
    normalOf(P, a, b, c, N, t * 3);
    const x0 = at(Math.min(P[a], P[b], P[c]) - tol, 0, nx), x1 = at(Math.max(P[a], P[b], P[c]) + tol, 0, nx);
    const y0 = at(Math.min(P[a + 1], P[b + 1], P[c + 1]) - tol, 1, ny), y1 = at(Math.max(P[a + 1], P[b + 1], P[c + 1]) + tol, 1, ny);
    const z0 = at(Math.min(P[a + 2], P[b + 2], P[c + 2]) - tol, 2, nz), z1 = at(Math.max(P[a + 2], P[b + 2], P[c + 2]) + tol, 2, nz);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (used + 2 > links.length) {
        const l = new Int32Array(links.length * 2);
        l.set(links);
        links = l;
      }
      const h = (z * ny + y) * nx + x;
      links[used] = t;
      links[used + 1] = head[h];
      head[h] = used;
      used += 2;
    }
  }
  const n = new Float32Array(3);
  const covered = (x: number, y: number, z: number): boolean => {
    for (let l = head[(at(z, 2, nz) * ny + at(y, 1, ny)) * nx + at(x, 0, nx)]; l >= 0; l = links[l + 1]) {
      const t = links[l] * 3;
      if (N[t] * n[0] + N[t + 1] * n[1] + N[t + 2] * n[2] < 0.3) continue;
      if (distance2(P, coarse[t] * 3, coarse[t + 1] * 3, coarse[t + 2] * 3, x, y, z) <= tol * tol) return true;
    }
    return false;
  };
  const lost: number[] = [];
  for (let i = 0; i < whole.length; i += 3) {
    const a = whole[i] * 3, b = whole[i + 1] * 3, c = whole[i + 2] * 3;
    if (normalOf(P, a, b, c, n, 0) < 1e-9) continue; // no area
    const long = Math.sqrt(Math.max(edge2(P, a, b), edge2(P, b, c), edge2(P, c, a)));
    // the middle; more places on a big one
    const m = long < 0.12 ? 1 : long < 0.4 ? 2 : 4;
    let gone = false;
    for (let u = 0; u < m && !gone; u++) for (let v = 0; v < m - u && !gone; v++) {
      const s = (u + 1 / 3) / m, r = (v + 1 / 3) / m, q = 1 - s - r;
      gone = !covered(P[a] * q + P[b] * s + P[c] * r, P[a + 1] * q + P[b + 1] * s + P[c + 1] * r, P[a + 2] * q + P[b + 2] * s + P[c + 2] * r);
    }
    if (gone) lost.push(whole[i], whole[i + 1], whole[i + 2]);
  }
  const out = new Uint32Array(coarse.length + lost.length);
  out.set(coarse);
  out.set(lost, coarse.length);
  return out;
}

const edge2 = (P: Float32Array, a: number, b: number): number => (P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2;

/** Unit normal of a triangle into `out`; returns twice its area. */
function normalOf(P: Float32Array, a: number, b: number, c: number, out: Float32Array, o: number): number {
  const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
  const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  const l = Math.sqrt(x * x + y * y + z * z);
  const k = l > 0 ? 1 / l : 0;
  out[o] = x * k;
  out[o + 1] = y * k;
  out[o + 2] = z * k;
  return l;
}

/** Squared distance from a point to a triangle. */
function distance2(P: Float32Array, a: number, b: number, c: number, x: number, y: number, z: number): number {
  const abx = P[b] - P[a], aby = P[b + 1] - P[a + 1], abz = P[b + 2] - P[a + 2];
  const acx = P[c] - P[a], acy = P[c + 1] - P[a + 1], acz = P[c + 2] - P[a + 2];
  const apx = x - P[a], apy = y - P[a + 1], apz = z - P[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u: number, v: number; // the nearest point is a + u · ab + v · ac
  if (d1 <= 0 && d2 <= 0) u = v = 0;
  else {
    const ab2 = abx * abx + aby * aby + abz * abz, ac2 = acx * acx + acy * acy + acz * acz, abac = abx * acx + aby * acy + abz * acz;
    const d3 = d1 - ab2, d4 = d2 - abac, d5 = d1 - abac, d6 = d2 - ac2; // the same for b and c
    const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
    if (d3 >= 0 && d4 <= d3) (u = 1), (v = 0);
    else if (d6 >= 0 && d5 <= d6) (u = 0), (v = 1);
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) (u = d1 / (d1 - d3)), (v = 0);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) (u = 0), (v = d2 / (d2 - d6));
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      v = (d4 - d3) / (d4 - d3 + (d5 - d6));
      u = 1 - v;
    } else {
      const k = 1 / (va + vb + vc);
      u = vb * k;
      v = vc * k;
    }
  }
  const dx = apx - u * abx - v * acx, dy = apy - u * aby - v * acy, dz = apz - u * abz - v * acz;
  return dx * dx + dy * dy + dz * dz;
}

export function buildLods(job: LodJob): LodResult {
  const levels: LodLevel[][] = [];
  // foliage, meshes and perforated sheet are made of thousands of small islands: locking them would keep everything
  const none = new Uint8Array(job.position.length / 3);
  const seams = job.loose ? none : edgeLock(job.index, job.position, seamLock(job.position, job.attributes, none));
  const detail = job.loose ? none : detailLock(job.index, job.position);
  const fine = detail.map((d, i) => (d || seams[i] ? 1 : 0));
  const coarse = detail.map((d, i) => (d > 1 || seams[i] ? 1 : 0));
  // Every piece with its own vertices only: the simplifier copies whatever it is given into its memory, on every call.
  const local = new Int32Array(job.position.length / 3).fill(-1);
  for (const p of job.pieces) {
    const out: LodLevel[] = [];
    levels.push(out);
    if (p.count < 600) continue;
    const back: number[] = [];
    let cur = new Uint32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const v = job.index[p.start + i];
      if (local[v] < 0) {
        local[v] = back.length;
        back.push(v);
      }
      cur[i] = local[v];
    }
    const n = back.length;
    const position = new Float32Array(n * 3);
    const attributes = new Float32Array(n * ATTRS);
    const lock = [new Uint8Array(n), new Uint8Array(n)];
    for (let i = 0; i < n; i++) {
      const v = back[i];
      for (let k = 0; k < 3; k++) position[i * 3 + k] = job.position[v * 3 + k];
      for (let k = 0; k < ATTRS; k++) attributes[i * ATTRS + k] = job.attributes[v * ATTRS + k];
      lock[0][i] = fine[v];
      lock[1][i] = coarse[v];
      local[v] = -1;
    }
    let total = 0;
    const whole = cur;
    for (const e of LOD_ERRORS) {
      if (cur.length < 600) break;
      const [next] = MeshoptSimplifier.simplifyWithAttributes(
        cur, position, 3, attributes, ATTRS, WEIGHTS, e === LOD_ERRORS[0] ? lock[0] : lock[1],
        Math.max(3, Math.floor(cur.length * 0.12 / 3) * 3), e, ['ErrorAbsolute'],
      );
      total += e;
      // a level that saves less than a quarter is not worth a switch
      if (next.length > cur.length * 0.75) continue;
      const kept = job.loose ? (next as Uint32Array<ArrayBuffer>) : patched(position, whole, next as Uint32Array, total);
      if (kept.length > cur.length * 0.75) continue;
      // leaves do not move, they vanish: a plant thins out long before its outline is a pixel off
      out.push({ index: Uint32Array.from(kept, (i) => back[i]), error: job.loose ? total * 2.5 : total });
      cur = kept;
    }
  }
  return { id: job.id, levels };
}

// ───────────────────────────── pieces ─────────────────────────────

/** Meshes with fewer triangles than this are left alone. */
export const MIN_TRIS = 1200;
/** Pieces are split while they are bigger than this … */
const PIECE_TRIS = 4000;
const PIECE_REACH = 8;
/** … but not below this edge length (m), nor into crumbs. */
const PIECE_SIZE = 2.2;
const CRUMB = 500;
/** Fewer triangles than this are not worth a piece of their own on the other side of a wall. */
const MIN_ROOM = 120;

/**
 * Sort the triangles of a mesh into pieces: first along the walls that run through it, so that what one room hides is
 * a piece of its own, then by size (a k-d split).
 */
export function splitMesh(job: Pick<PlanJob, 'id' | 'position' | 'index' | 'cuts'>): Split {
  const { position: P, index: I, cuts } = job;
  const n = I.length / 3;
  // centroids (× 3)
  const cx = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) cx[t * 3 + k] = P[I[t * 3] * 3 + k] + P[I[t * 3 + 1] * 3 + k] + P[I[t * 3 + 2] * 3 + k];
  const order = new Uint32Array(n);
  for (let t = 0; t < n; t++) order[t] = t;
  const leaves: Array<[number, number]> = [];
  const lo = [0, 0, 0];
  const hi = [0, 0, 0];
  const divide = (a: number, b: number): void => {
    lo.fill(Infinity);
    hi.fill(-Infinity);
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) {
      const v = cx[order[i] * 3 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
    const part = (axis: number, cut: number): number => {
      let i = a;
      let j = b - 1;
      while (i <= j) {
        if (cx[order[i] * 3 + axis] < cut) i++;
        else {
          const s = order[i];
          order[i] = order[j];
          order[j--] = s;
        }
      }
      return i;
    };
    // a wall that runs through: the one that covers most of this box, if it is most of it
    if (b - a >= MIN_ROOM * 2) {
      let best = 0.55;
      let wall: Cut | null = null;
      const over = (x0: number, x1: number, w: number): number => Math.max(0, Math.min(x1 * 3, hi[w]) - Math.max(x0 * 3, lo[w]) + 0.01) / (hi[w] - lo[w] + 0.01);
      for (const c of cuts) {
        const k = c.axis;
        if (c.at * 3 < lo[k] + 0.6 || c.at * 3 > hi[k] - 0.6) continue;
        const cover = over(c.u0, c.u1, (k + 1) % 3) * over(c.v0, c.v1, (k + 2) % 3);
        if (cover > best) {
          best = cover;
          wall = c;
        }
      }
      if (wall) {
        const i = part(wall.axis, wall.at * 3);
        if (i - a >= MIN_ROOM && b - i >= MIN_ROOM) {
          divide(a, i);
          divide(i, b);
          return;
        }
      }
    }
    const ext = [hi[0] - lo[0], (hi[1] - lo[1]) * 0.7, hi[2] - lo[2]].map((e) => e / 3);
    const axis = ext[0] >= ext[2] ? (ext[0] >= ext[1] ? 0 : 1) : ext[2] >= ext[1] ? 2 : 1;
    if ((b - a <= PIECE_TRIS && ext[axis] < PIECE_REACH) || ext[axis] < PIECE_SIZE || b - a < CRUMB) {
      leaves.push([a, b]);
      return;
    }
    const i = part(axis, (lo[axis] + hi[axis]) / 2);
    if (i === a || i === b) {
      leaves.push([a, b]);
      return;
    }
    divide(a, i);
    divide(i, b);
  };
  divide(0, n);

  const index = P.length / 3 > 65535 ? new Uint32Array(n * 3) : new Uint16Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) index[t * 3 + k] = I[order[t] * 3 + k];
  const pieces = leaves.map(([a, b]): PieceRange => {
    const box = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let i = a * 3; i < b * 3; i++) for (let k = 0; k < 3; k++) {
      const v = P[index[i] * 3 + k];
      if (v < box[k]) box[k] = v;
      if (v > box[3 + k]) box[3 + k] = v;
    }
    return { start: a * 3, count: (b - a) * 3, box };
  });
  return { id: job.id, index, pieces };
}

const halfToFloat = (h: number): number => {
  const e = (h >>> 10) & 31;
  const f = h & 1023;
  return (h & 0x8000 ? -1 : 1) * (e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15));
};

/** What the simplifier has to respect, per vertex. */
function attributesOf(job: PlanJob): Float32Array {
  const n = job.position.length / 3;
  const out = new Float32Array(n * ATTRS);
  const { normal, color, colorSize: c, light } = job;
  for (let i = 0; i < n; i++) {
    const o = i * ATTRS;
    if (normal) {
      out[o] = normal[i * 3];
      out[o + 1] = normal[i * 3 + 1];
      out[o + 2] = normal[i * 3 + 2];
    }
    if (color) {
      out[o + 3] = Math.sqrt(Math.max(0, color[i * c]));
      out[o + 4] = Math.sqrt(Math.max(0, color[i * c + 1]));
      out[o + 5] = Math.sqrt(Math.max(0, color[i * c + 2]));
    }
    if (light) out[o + 6] = Math.log2(0.004 + 0.2126 * halfToFloat(light[i * 4]) + 0.7152 * halfToFloat(light[i * 4 + 1]) + 0.0722 * halfToFloat(light[i * 4 + 2])) * 0.25;
  }
  return out;
}

/** Coarser versions of every piece, appended to its index buffer. */
export function planLods(job: PlanJob, s: Split): Lods {
  const r = buildLods({ id: job.id, position: job.position, attributes: attributesOf(job), index: Uint32Array.from(s.index), pieces: s.pieces, loose: job.loose });
  const total = r.levels.reduce((n, l) => n + l.reduce((m, x) => m + x.index.length, 0), s.index.length);
  const index = s.index instanceof Uint32Array ? new Uint32Array(total) : new Uint16Array(total);
  index.set(s.index);
  let at = s.index.length;
  const levels = r.levels.map((l) => l.map(({ index: ix, error }) => {
    index.set(ix, at);
    const range = { start: at, count: ix.length, error };
    at += ix.length;
    return range;
  }));
  return { id: job.id, index, levels };
}
