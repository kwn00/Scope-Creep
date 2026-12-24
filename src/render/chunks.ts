/**
 * Draws big static meshes in pieces: every piece is culled on its own and picks its own level of detail.
 *
 * Levels merge everything of one material into one mesh, which is good for draw calls but means that all of it
 * is drawn whenever any of it is visible: `low` used to push the same million triangles as `ultra`. Here the
 * triangles of such a mesh are sorted into compact pieces (along the walls of the level, then a k-d split, up to 4 k triangles),
 * each a range of one shared index buffer; coarser index lists from the simplifier (lod.ts) follow behind it when they are ready.
 *
 * Every frame picks the pieces that are in view and not behind a wall (occlusion.ts), at the level of detail nobody can tell from the
 * original, nearest first, and draws them with ONE set of uniforms: three draws the first range, the others follow in the same
 * state as a multi-draw. So pieces cost next to nothing, however many there are.
 *
 * Splitting and simplifying is worked out in workers (lod.worker.ts) and remembered: until a mesh's plan arrives the mesh is simply
 * drawn as it is. A restart, and the next visit to a level, have the plans at once.
 *
 * Nothing changes for the rest of the game: the original mesh stays where it is (hidden from cameras through its
 * layer mask), so shadows, light binding, exporters and disposal go on using it. Its own index buffer never reaches the GPU:
 * the shadow map draws the triangles from the pieces' buffer (`userData.scCaster`).
 */
import * as THREE from 'three';
import type { Quality } from '../types';
import { MIN_TRIS, lodReady, planLods, splitMesh, type Cut, type Lods, type PlanJob, type Split } from './lod';
import { inPlayerView, type DepthPicture, type OccluderBox } from './occlusion';

/** Pixels a surface may be off, per tier. */
const PIXELS: Record<Quality, number> = { low: 2.6, medium: 1.6, high: 0.9, ultra: 0.6 };

interface Piece {
  start: number;
  count: number;
  /** Ranges of the coarser levels. */
  lods: ReadonlyArray<{ start: number; count: number; error: number }>;
  level: number;
}

/** All pieces of one mesh, drawn by one object. */
interface Chunked {
  source: THREE.Mesh;
  mask: number;
  index: THREE.BufferAttribute;
  /** Indices of the original triangles. */
  total: number;
  pieces: Piece[];
  /** World-space boxes of the pieces (min, max). */
  boxes: Float32Array;
  mesh: THREE.Mesh;
  /** Ranges to draw in this frame, nearest first. */
  starts: Int32Array;
  counts: Int32Array;
  n: number;
  /** All original triangles, positions only: for the shadow map. */
  caster: THREE.BufferGeometry;
}

export interface ChunkStats {
  meshes: number;
  pieces: number;
  /** Triangles of the original and of the coarsest levels. */
  triangles: number;
  coarsest: number;
  /** Pieces drawn, and left out because a wall is in front, in the last frame. */
  drawn: number;
  hidden: number;
  /** Time spent on the main thread (ms), time until the pieces and until everything was there. */
  splitMs: number;
  piecesMs: number;
  lodMs: number;
  /** Meshes whose plan was known already. */
  recalled: number;
  ready: boolean;
}

const LAYER_OFF = 0;
/** Longest wait for the workers' pieces while a level loads (ms). */
const PATIENCE = 15000;

/** Plans of the current level: a restart uses them again. */
const kept = new Map<string, { split: Split; lods: Lods | null }>();
let keptFor = '';

/** Workers to run at once: the renderer and the GPU process need the other cores. */
const POOL = Math.max(1, Math.min(3, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 2));

interface MultiDraw {
  multiDrawElementsWEBGL(mode: number, counts: Int32Array, co: number, type: number, offsets: Int32Array, oo: number, n: number): void;
}

const inFrustum = THREE.Mesh.prototype.intersectsFrustum;

export class MeshChunks {
  readonly stats: ChunkStats = { meshes: 0, pieces: 0, triangles: 0, coarsest: 0, drawn: 0, hidden: 0, splitMs: 0, piecesMs: 0, lodMs: 0, recalled: 0, ready: false };
  /** Resolves when every mesh is in pieces (or stays whole). */
  readonly settled: Promise<void>;
  /** Called when meshes were replaced by pieces after the constructor. */
  onChange: (() => void) | null = null;
  /** Check of the culling (scripts/gfx/compare.mjs): draw what was left out, and only that. */
  inverted = false;
  private list: Chunked[] = [];
  private readonly meshes: THREE.Mesh[];
  private readonly keys: string[];
  private readonly made = new Map<number, Chunked>();
  private workers: Worker[] = [];
  private toSplit = 0;
  private toSimplify = 0;
  private settle: () => void = () => {};
  private pixels: number;
  private disposed = false;
  private readonly began = performance.now();

  /**
   * `owner`: the level (its plans are kept for a restart). `sync`: work everything out on the main thread right away (test mode); needs
   * `await lodReady()` before. `walls`: pieces end at them.
   */
  constructor(owner: string, meshes: readonly THREE.Mesh[], quality: Quality, sync: boolean, walls: readonly OccluderBox[] = []) {
    this.pixels = PIXELS[quality];
    this.settled = new Promise((r) => { this.settle = r; });
    if (owner !== keptFor) {
      kept.clear();
      keptFor = owner;
    }
    const cuts = cutsOf(walls);
    this.meshes = meshes.filter(suitable);
    this.keys = this.meshes.map(keyOf);
    const jobs: number[] = [];
    this.meshes.forEach((m, id) => {
      const plan = kept.get(this.keys[id]);
      if (plan) {
        this.stats.recalled++;
        this.adopt(id, plan.split, plan.lods);
        if (plan.lods) return;
      }
      jobs.push(id);
    });
    if (sync) {
      const t1 = performance.now();
      try {
        for (const id of jobs) {
          const job = jobOf(this.meshes[id], id, cuts, false);
          const split = splitMesh(job);
          this.adopt(id, split, planLods(job, split));
        }
      } catch (err) {
        console.warn('[render] no levels of detail', err);
      }
      this.stats.lodMs = Math.round(performance.now() - t1);
      jobs.length = 0;
    }
    if (jobs.length) this.send(jobs, cuts);
    this.stats.splitMs = Math.round(performance.now() - this.began);
    this.check();
  }

  setQuality(q: Quality): void {
    this.pixels = PIXELS[q];
  }

  /** Meshes that are, or will be, in pieces. */
  get size(): number { return this.meshes.length; }

  /** The meshes that are drawn in pieces. */
  get sources(): THREE.Mesh[] { return this.list.map((c) => c.source); }

  private send(jobs: number[], cuts: Cut[]): void {
    // big ones first, each to the worker with the least to do
    const size = (id: number): number => this.meshes[id].geometry.index!.count;
    jobs.sort((a, b) => size(b) - size(a));
    try {
      const n = Math.min(POOL, jobs.length);
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./lod.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<{ id: number; split?: Split; lods?: Lods; error?: string }>) => this.receive(e.data);
        w.onerror = () => this.give();
        this.workers.push(w);
      }
    } catch {
      this.give(); // full detail everywhere: only slower
      return;
    }
    const load = this.workers.map(() => 0);
    const work = this.workers.map((): { jobs: PlanJob[]; own: ArrayBuffer[] } => ({ jobs: [], own: [] }));
    this.toSplit = jobs.filter((id) => !this.made.has(id)).length;
    this.toSimplify = jobs.length;
    for (const id of jobs) {
      const k = load.indexOf(Math.min(...load));
      load[k] += size(id);
      const job = jobOf(this.meshes[id], id, cuts, true);
      work[k].jobs.push(job);
      for (const a of [job.position, job.index, job.normal, job.color, job.light]) if (a) work[k].own.push(a.buffer as ArrayBuffer);
    }
    work.forEach((w, k) => this.workers[k].postMessage(w.jobs, w.own));
    // the level waits for the pieces: not for ever. The workers go on, their pieces take the place of the whole meshes when they come.
    setTimeout(() => {
      if (this.toSplit > 0) this.settle();
    }, PATIENCE);
  }

  /** No worker, or it broke: go on without what is missing. */
  private give(): void {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.toSplit = this.toSimplify = 0;
    this.check();
  }

  private receive(r: { id: number; split?: Split; lods?: Lods; error?: string }): void {
    if (this.disposed) return;
    if (r.error) console.warn('[render] simplifier:', r.error);
    if (r.split && r.lods && r.split.index.length === 0) {
      // from the database: the original triangles are the start of the full list
      r.split.index = r.lods.index.slice(0, r.split.pieces.reduce((n, p) => n + p.count, 0));
      this.stats.recalled++;
    }
    const first = !this.made.has(r.id);
    if (r.split && first) this.adopt(r.id, r.split, r.lods ?? null);
    else if (r.lods) this.refine(r.id, r.lods);
    if (r.split || r.error) this.toSplit = Math.max(0, this.toSplit - (first ? 1 : 0));
    if (r.lods || r.error) this.toSimplify--;
    if (r.split && first) this.onChange?.();
    this.check();
  }

  private check(): void {
    if (this.toSplit <= 0) {
      this.stats.piecesMs ||= Math.round(performance.now() - this.began);
      this.settle();
    }
    if (this.toSimplify <= 0 && !this.stats.ready) {
      this.stats.ready = true;
      this.stats.lodMs ||= Math.round(performance.now() - this.began);
      for (const w of this.workers) w.terminate();
      this.workers = [];
    }
  }

  /** Put pieces in the place of a mesh. */
  private adopt(id: number, split: Split, lods: Lods | null): void {
    const m = this.meshes[id];
    kept.set(this.keys[id], { split, lods });
    const g = m.geometry;
    const index = new THREE.BufferAttribute(lods?.index ?? split.index, 1);
    const caster = new THREE.BufferGeometry();
    caster.setAttribute('position', g.getAttribute('position'));
    caster.setIndex(index);
    caster.setDrawRange(0, split.index.length);
    caster.boundingSphere = g.boundingSphere;
    caster.boundingBox = g.boundingBox;
    const q = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) q.setAttribute(name, attr);
    q.setIndex(index);
    q.setDrawRange(0, split.index.length);
    if (!g.boundingSphere) g.computeBoundingSphere();
    q.boundingSphere = g.boundingSphere;
    q.boundingBox = g.boundingBox;
    const mesh = new THREE.Mesh(q, m.material);
    mesh.name = `${m.name}~`;
    mesh.userData.scPiece = true;
    mesh.receiveShadow = m.receiveShadow;
    mesh.castShadow = false; // the source casts
    mesh.renderOrder = m.renderOrder;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorld.copy(m.matrixWorld);
    m.add(mesh);
    makeRoom(split.pieces.length);
    const boxes = new Float32Array(split.pieces.length * 6);
    const pieces = split.pieces.map(({ start, count, box: b }, i): Piece => {
      const w = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])).applyMatrix4(m.matrixWorld);
      w.min.toArray(boxes, i * 6);
      w.max.toArray(boxes, i * 6 + 3);
      return { start, count, lods: lods?.levels[i] ?? [], level: 0 };
    });
    const c: Chunked = { source: m, mask: m.layers.mask, index, total: split.index.length, pieces, boxes, mesh, starts: new Int32Array(pieces.length), counts: new Int32Array(pieces.length), n: 1, caster };
    this.whole(c);
    mesh.intersectsFrustum = (f) => (inPlayerView() ? c.n > 0 : inFrustum.call(mesh, f));
    mesh.onBeforeRender = () => {
      if (inPlayerView()) q.setDrawRange(c.starts[0], c.counts[0]);
      else q.setDrawRange(0, c.total); // another camera: everything, as it is
    };
    mesh.onAfterRender = (r) => {
      if (c.n > 1 && inPlayerView()) more(r, c);
    };
    m.layers.mask = LAYER_OFF;
    m.userData.scCaster = caster;
    this.list.push(c);
    this.made.set(id, c);
    const tris = split.index.length / 3;
    this.stats.meshes++;
    this.stats.pieces += c.pieces.length;
    this.stats.triangles += tris;
    this.stats.coarsest += tris - saved(c);
  }

  /** Until the first update(): one range with everything. */
  private whole(c: Chunked): void {
    c.n = 1;
    c.starts[0] = 0;
    c.counts[0] = c.total;
  }

  /** Levels of detail for pieces that are drawn already: another index buffer, same triangles in front. */
  private refine(id: number, lods: Lods): void {
    const c = this.made.get(id);
    const plan = kept.get(this.keys[id]);
    if (!c || !plan) return;
    plan.lods = lods;
    freeIndex(c);
    c.index = new THREE.BufferAttribute(lods.index, 1);
    c.caster.setIndex(c.index);
    c.mesh.geometry.setIndex(c.index);
    c.pieces.forEach((p, i) => {
      p.lods = lods.levels[i] ?? [];
      p.level = 0;
    });
    this.whole(c);
    this.stats.coarsest -= saved(c);
  }

  /**
   * Before drawing: which pieces show, and how coarse may they be? `picture`: what the walls cover in this very view (null: only
   * the edges of the picture count). `height`: of the picture in pixels.
   */
  update(camera: THREE.PerspectiveCamera, height: number, picture: DepthPicture): void {
    // pixels per metre at one metre
    const k = 0.5 * height * camera.projectionMatrix.elements[5];
    const e = camera.matrixWorld.elements;
    const x = e[12], y = e[13], z = e[14];
    let drawn = 0;
    let hidden = 0;
    for (const c of this.list) {
      let n = 0;
      const { starts, counts, pieces, boxes: B } = c;
      for (let q = 0, o = 0; q < pieces.length; q++, o += 6) {
        const p = pieces[q];
        const see = picture.look(B, o);
        if (see === 1) hidden++;
        if (see === 0 ? this.inverted : see === 2 || !this.inverted) continue;
        const dx = Math.max(B[o] - x, 0, x - B[o + 3]), dy = Math.max(B[o + 1] - y, 0, y - B[o + 4]), dz = Math.max(B[o + 2] - z, 0, z - B[o + 5]);
        const d = Math.max(0.05, Math.sqrt(dx * dx + dy * dy + dz * dz));
        let level = 0;
        for (let i = 0; i < p.lods.length; i++) {
          // going back to a finer level needs a clear margin, so nothing flickers at the border
          const limit = this.pixels * (p.level > i ? 1.25 : 1);
          if ((p.lods[i].error * k) / d < limit) level = i + 1;
        }
        p.level = level;
        const r = level ? p.lods[level - 1] : p;
        // nearest first: what is behind it fails the depth test before it is shaded
        let j = n++;
        while (j > 0 && order[j - 1] > d) {
          order[j] = order[j - 1];
          starts[j] = starts[j - 1];
          counts[j] = counts[j - 1];
          j--;
        }
        order[j] = d;
        starts[j] = r.start;
        counts[j] = r.count;
      }
      c.n = n;
      drawn += n;
    }
    this.stats.drawn = drawn;
    this.stats.hidden = hidden;
  }

  /** Triangles of the ranges picked by the last update() (tests). */
  picked(): Array<{ source: THREE.Mesh; index: THREE.BufferAttribute; ranges: Array<[number, number]> }> {
    return this.list.map((c) => ({ source: c.source, index: c.index, ranges: Array.from({ length: c.n }, (_, i): [number, number] => [c.starts[i], c.counts[i]]) }));
  }

  dispose(): void {
    this.disposed = true;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.settle();
    for (const c of this.list) {
      c.source.layers.mask = c.mask;
      delete c.source.userData.scCaster;
      // with the vertex buffers: the source was never drawn, so nobody else would free them. (Should it be drawn again they are sent again.)
      c.mesh.geometry.dispose();
      c.caster.dispose();
      c.mesh.removeFromParent();
    }
    this.list = [];
    this.made.clear();
  }
}

/** Distances while the ranges of one mesh are sorted, and their byte offsets: as long as the mesh with the most pieces needs. */
let order = new Float64Array(256);
let offsets = new Int32Array(256);
function makeRoom(pieces: number): void {
  if (pieces <= order.length) return;
  order = new Float64Array(pieces * 2);
  offsets = new Int32Array(pieces * 2);
}

/** The other ranges, right behind the first: program, uniforms, textures and vertex array are all in place. */
function more(r: THREE.WebGLRenderer, c: Chunked): void {
  const gl = r.getContext() as WebGL2RenderingContext;
  const wide = c.index.array instanceof Uint32Array;
  const type = wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  const size = wide ? 4 : 2;
  const ext = r.extensions.get('WEBGL_multi_draw') as MultiDraw | null;
  let tris = 0;
  for (let i = 1; i < c.n; i++) {
    tris += c.counts[i];
    if (ext) offsets[i] = c.starts[i] * size;
    else gl.drawElements(gl.TRIANGLES, c.counts[i], type, c.starts[i] * size);
  }
  if (ext) ext.multiDrawElementsWEBGL(gl.TRIANGLES, c.counts, 1, type, offsets, 1, c.n - 1);
  const info = r.info.render;
  info.calls += ext ? 1 : c.n - 1;
  info.triangles += tris / 3;
}

/** Triangles saved when everything of a mesh is drawn at its coarsest. */
function saved(c: Chunked): number {
  return c.pieces.reduce((n, p) => n + (p.lods.length ? p.count - p.lods[p.lods.length - 1].count : 0), 0) / 3;
}

/**
 * Give the GPU copy of the shared index buffer back. three frees what a geometry holds when it is disposed: the
 * borrowed vertex buffers are taken out for that moment, they belong to the source.
 */
function freeIndex(c: Chunked): void {
  for (const g of [c.mesh.geometry, c.caster]) {
    const attrs = Object.entries(g.attributes);
    for (const [n] of attrs) g.deleteAttribute(n);
    g.dispose();
    for (const [n, a] of attrs) g.setAttribute(n, a);
  }
}

/** Partitions of the level. Pieces end at them, so that a wall can hide the pieces behind it as a whole. */
function cutsOf(walls: readonly OccluderBox[]): Cut[] {
  const out: Cut[] = [];
  for (const { c, h, r } of walls) {
    if (r) continue;
    const k = h[0] <= h[1] && h[0] <= h[2] ? 0 : h[2] <= h[1] ? 2 : 1;
    const i = (k + 1) % 3, j = (k + 2) % 3;
    if (h[k] > 0.5 || h[i] < 0.6 || h[j] < 0.6) continue;
    out.push({ axis: k, at: c[k], u0: c[i] - h[i], u1: c[i] + h[i], v0: c[j] - h[j], v1: c[j] + h[j] });
  }
  return out;
}

/** Can this mesh be drawn in pieces? */
function suitable(m: THREE.Mesh): boolean {
  const g = m.geometry;
  if (Array.isArray(m.material) || !m.visible || !g.index || g.groups.length > 0 || m.layers.mask === LAYER_OFF) return false;
  if ((m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh || g.morphAttributes.position) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (m.material.transparent) return false; // blended surfaces are sorted by object
  if (!m.material.depthWrite) return false; // coats of paint: only the order of their triangles says what is on top
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeRender')) return false;
  return g.index.count / 3 >= MIN_TRIS && (g.getAttribute('position') as THREE.BufferAttribute).array instanceof Float32Array;
}

/** Recognises a mesh after a restart: the same level code makes the same buffers, a sample of them is enough. */
function keyOf(m: THREE.Mesh): string {
  const g = m.geometry;
  const p = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  const x = g.index!.array;
  let h = 0;
  for (let k = 0; k < 256; k++) {
    h = (Math.imul(h, 31) + Math.round(p[Math.floor((k * (p.length - 1)) / 255)] * 4096)) | 0;
    h = (Math.imul(h, 31) + x[Math.floor((k * (x.length - 1)) / 255)]) | 0;
  }
  return `${m.name}|${p.length}|${x.length}|${h}`;
}

/** Everything the simplifier needs to know about a mesh. `copy`: it goes to a worker. */
function jobOf(m: THREE.Mesh, id: number, cuts: readonly Cut[], copy: boolean): PlanJob {
  const g = m.geometry;
  const raw = <T extends THREE.TypedArray>(name: string, kind: new (n: number) => T): T | null => {
    const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a || !(a.array instanceof kind)) return null;
    return (copy ? a.array.slice() : a.array) as T;
  };
  const index = g.index!.array as Uint16Array | Uint32Array;
  return {
    id, cuts,
    position: raw('position', Float32Array)!,
    index: copy ? index.slice() : index,
    normal: raw('normal', Float32Array),
    color: raw('color', Float32Array),
    colorSize: (g.getAttribute('color') as THREE.BufferAttribute | undefined)?.itemSize ?? 3,
    light: raw('scL0', Uint16Array),
    loose: /\b(leaf|mesh|perf)\b/i.test((m.material as THREE.Material).name),
  };
}

export { lodReady };
