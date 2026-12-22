/**
 * Draws big static meshes in pieces: every piece is culled on its own and picks its own level of detail.
 *
 * Levels merge everything of one material into one mesh, which is good for draw calls but means that all of it
 * is drawn whenever any of it is visible: `low` used to push the same million triangles as `ultra`. Here the
 * triangles of such a mesh are sorted into compact pieces (a k-d split, 4–12 k triangles), each piece becomes a
 * mesh that borrows the vertex buffers and owns a range of one shared index buffer, and coarser index lists
 * from the simplifier (lod.ts) are appended behind it when the worker has them.
 *
 * Nothing changes for the rest of the game: the original mesh stays where it is (hidden from cameras through its
 * layer mask), so shadows, light binding, exporters and disposal go on using it.
 */
import * as THREE from 'three';
import type { Quality } from '../types';
import { ATTRS, buildLods, lodReady, type LodJob, type LodResult } from './lod';

/** Meshes with fewer triangles than this are left alone. */
const MIN_TRIS = 4000;
const PIECE_TRIS = 12000;
/** Pieces are not split below this edge length (m). */
const PIECE_SIZE = 5;
/** Room for coarser levels behind the original indices. */
const SPARE = 0.7;

/** Pixels a surface may be off, per tier. */
const PIXELS: Record<Quality, number> = { low: 2.6, medium: 1.6, high: 0.9, ultra: 0.6 };

interface Piece {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  start: number;
  count: number;
  /** Ranges of the coarser levels. */
  lods: Array<{ start: number; count: number; error: number }>;
  level: number;
}

interface Chunked {
  source: THREE.Mesh;
  mask: number;
  index: THREE.BufferAttribute;
  used: number;
  pieces: Piece[];
  geometries: THREE.BufferGeometry[];
}

export interface ChunkStats {
  meshes: number;
  pieces: number;
  /** Triangles of the original and of the coarsest levels. */
  triangles: number;
  coarsest: number;
  /** Time spent on the main thread / in the simplifier (ms). */
  splitMs: number;
  lodMs: number;
  ready: boolean;
}

const LAYER_OFF = 0;

export class MeshChunks {
  readonly stats: ChunkStats = { meshes: 0, pieces: 0, triangles: 0, coarsest: 0, splitMs: 0, lodMs: 0, ready: false };
  private list: Chunked[] = [];
  private worker: Worker | null = null;
  private pixels: number;
  private disposed = false;
  private readonly inverse = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();

  /** `sync`: simplify on the main thread right away (test mode); needs `await lodReady()` before. */
  constructor(meshes: readonly THREE.Mesh[], quality: Quality, sync: boolean) {
    this.pixels = PIXELS[quality];
    const t0 = performance.now();
    for (const m of meshes) {
      const c = split(m);
      if (!c) continue;
      this.list.push(c);
      this.stats.meshes++;
      this.stats.pieces += c.pieces.length;
      this.stats.triangles += c.pieces.reduce((s, p) => s + p.count, 0) / 3;
    }
    this.stats.splitMs = Math.round(performance.now() - t0);
    this.stats.coarsest = this.stats.triangles;
    if (!this.list.length) {
      this.stats.ready = true;
      return;
    }
    if (sync) {
      const t1 = performance.now();
      try {
        this.list.forEach((c, id) => this.receive(buildLods(jobOf(c, id))));
      } catch (err) {
        console.warn('[render] no levels of detail', err);
      }
      this.stats.lodMs = Math.round(performance.now() - t1);
      this.stats.ready = true;
    } else this.simplify();
  }

  setQuality(q: Quality): void {
    this.pixels = PIXELS[q];
  }

  /** Off the main thread, one mesh after the other; the level is playable meanwhile. */
  private simplify(): void {
    let w: Worker;
    try {
      w = new Worker(new URL('./lod.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return; // full detail everywhere: only slower
    }
    this.worker = w;
    let next = 0;
    let t = 0;
    const send = (): void => {
      if (next >= this.list.length) {
        this.stats.ready = true;
        w.terminate();
        this.worker = null;
        return;
      }
      const job = jobOf(this.list[next], next);
      next++;
      t = performance.now();
      w.postMessage(job, [job.position.buffer as ArrayBuffer, job.attributes.buffer as ArrayBuffer, job.index.buffer as ArrayBuffer]);
    };
    w.onmessage = (e: MessageEvent<LodResult & { error?: string }>) => {
      if (this.disposed) return;
      this.stats.lodMs += Math.round(performance.now() - t);
      if (e.data.error) console.warn('[render] simplifier:', e.data.error);
      else this.receive(e.data);
      send();
    };
    w.onerror = () => {
      w.terminate();
      this.worker = null;
    };
    send();
  }

  private receive(r: LodResult): void {
    const c = this.list[r.id];
    const A = c.index.array as Uint32Array;
    r.levels.forEach((levels, i) => {
      const p = c.pieces[i];
      let last = p.count;
      for (const l of levels) {
        if (c.used + l.index.length > A.length) return; // out of room: the finer levels stay
        A.set(l.index, c.used);
        c.index.addUpdateRange(c.used, l.index.length);
        p.lods.push({ start: c.used, count: l.index.length, error: l.error });
        c.used += l.index.length;
        this.stats.coarsest -= (last - l.index.length) / 3;
        last = l.index.length;
      }
    });
    c.index.needsUpdate = true;
  }

  /** Before drawing: every piece picks the coarsest level nobody can tell from the original. */
  update(camera: THREE.PerspectiveCamera, height: number): void {
    // pixels per metre at one metre
    const k = 0.5 * height * camera.projectionMatrix.elements[5];
    for (const c of this.list) {
      this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse.copy(c.source.matrixWorld).invert());
      for (const p of c.pieces) {
        if (!p.lods.length) continue;
        const d = Math.max(0.05, p.box.distanceToPoint(this.eye));
        let level = 0;
        for (let i = 0; i < p.lods.length; i++) {
          // going back to a finer level needs a clear margin, so nothing flickers at the border
          const limit = this.pixels * (p.level > i ? 1.25 : 1);
          if ((p.lods[i].error * k) / d < limit) level = i + 1;
        }
        if (level === p.level) continue;
        p.level = level;
        const r = level ? p.lods[level - 1] : p;
        p.mesh.geometry.setDrawRange(r.start, r.count);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    for (const c of this.list) {
      c.source.layers.mask = c.mask;
      for (const p of c.pieces) p.mesh.removeFromParent();
      // the first geometry takes the shared index with it; the borrowed vertex buffers belong to the source
      c.geometries.forEach((g, i) => {
        for (const n of Object.keys(g.attributes)) g.deleteAttribute(n);
        if (i > 0) g.setIndex(null);
        g.dispose();
      });
    }
    this.list = [];
  }
}

/** Can this mesh be drawn in pieces? */
function suitable(m: THREE.Mesh): boolean {
  const g = m.geometry;
  if (Array.isArray(m.material) || !m.visible || !g.index || g.groups.length > 0 || m.layers.mask === LAYER_OFF) return false;
  if ((m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh || g.morphAttributes.position) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (m.material.transparent) return false; // blended surfaces are sorted by object
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeRender')) return false;
  return g.index.count / 3 >= MIN_TRIS && (g.getAttribute('position') as THREE.BufferAttribute).array instanceof Float32Array;
}

function split(m: THREE.Mesh): Chunked | null {
  if (!suitable(m)) return null;
  const g = m.geometry;
  const P = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  const I = g.index!.array;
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
    const ext = [hi[0] - lo[0], (hi[1] - lo[1]) * 0.7, hi[2] - lo[2]].map((e) => e / 3);
    const axis = ext[0] >= ext[2] ? (ext[0] >= ext[1] ? 0 : 1) : ext[2] >= ext[1] ? 2 : 1;
    if (b - a <= PIECE_TRIS && ext[axis] < 24 || ext[axis] < PIECE_SIZE || b - a < MIN_TRIS) {
      leaves.push([a, b]);
      return;
    }
    const cut = (lo[axis] + hi[axis]) / 2;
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
    if (i === a || i === b) {
      leaves.push([a, b]);
      return;
    }
    divide(a, i);
    divide(i, b);
  };
  divide(0, n);

  const total = n * 3;
  const Big = P.length / 3 > 65535 ? Uint32Array : Uint16Array;
  const array = new Big(Math.ceil((total * (1 + SPARE)) / 3) * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) array[t * 3 + k] = I[order[t] * 3 + k];
  const index = new THREE.BufferAttribute(array, 1);
  index.setUsage(THREE.StaticDrawUsage);
  const c: Chunked = { source: m, mask: m.layers.mask, index, used: total, pieces: [], geometries: [] };
  const v = new THREE.Vector3();
  for (const [a, b] of leaves) {
    const q = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) q.setAttribute(name, attr);
    q.setIndex(index);
    q.setDrawRange(a * 3, (b - a) * 3);
    const box = new THREE.Box3();
    for (let i = a * 3; i < b * 3; i++) box.expandByPoint(v.fromArray(P, array[i] * 3));
    q.boundingBox = box;
    q.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(q, m.material);
    mesh.name = `${m.name}~${c.pieces.length}`;
    mesh.userData.scPiece = true;
    mesh.receiveShadow = m.receiveShadow;
    mesh.castShadow = false; // the source casts
    mesh.renderOrder = m.renderOrder;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorld.copy(m.matrixWorld);
    m.add(mesh);
    c.geometries.push(q);
    c.pieces.push({ mesh, box, start: a * 3, count: (b - a) * 3, lods: [], level: 0 });
  }
  m.layers.mask = LAYER_OFF;
  return c;
}

/** Everything the simplifier needs to know about a mesh, copied. */
function jobOf(c: Chunked, id: number): LodJob {
  const g = c.source.geometry;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  const l0 = g.getAttribute('scL0') as THREE.BufferAttribute | undefined;
  const n = pos.count;
  const attributes = new Float32Array(n * ATTRS);
  for (let i = 0; i < n; i++) {
    const o = i * ATTRS;
    if (nor) {
      attributes[o] = nor.getX(i);
      attributes[o + 1] = nor.getY(i);
      attributes[o + 2] = nor.getZ(i);
    }
    if (col) {
      attributes[o + 3] = Math.sqrt(Math.max(0, col.getX(i)));
      attributes[o + 4] = Math.sqrt(Math.max(0, col.getY(i)));
      attributes[o + 5] = Math.sqrt(Math.max(0, col.getZ(i)));
    }
    // half floats: getX() decodes them
    if (l0) attributes[o + 6] = Math.log2(0.004 + 0.2126 * l0.getX(i) + 0.7152 * l0.getY(i) + 0.0722 * l0.getZ(i)) * 0.25;
  }
  const last = c.pieces[c.pieces.length - 1];
  const end = last.start + last.count;
  return {
    id, attributes,
    position: new Float32Array(pos.array as Float32Array),
    index: Uint32Array.from((c.index.array as Uint32Array).subarray(0, end)),
    pieces: c.pieces.map((p) => ({ start: p.start, count: p.count })),
    loose: /\b(leaf|mesh|perf)\b/i.test((c.source.material as THREE.Material).name),
  };
}

export { lodReady };
