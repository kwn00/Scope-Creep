/**
 * Decor element: visual-only furniture from src/art/decor (optionally with a fixed collider).
 *
 * Batching: every DecorElement of a level registers its template (shared geometry per material slot)
 * plus its world transform with ONE DecorBatch per level root. The batch is built lazily (on prime /
 * first render) and draws the whole level's decor in a handful of calls: everything is merged into one
 * geometry per (material, 48 m cell); the merged mesh casts shadows when most of its vertices come from
 * shadow-casting parts (decals ride along). Never instanced: baked light is stored per vertex, so every
 * placement needs its own vertices.
 * Animated bits use shared shader uniforms (LED blinking via `decorTime`) or tiny per-instance
 * objects (clock hands).
 */
import * as THREE from 'three';
import { applyDecorTier, buildDecorParts, decorBuildStats, decorTextureStats, decorTime, getDecorQuality, makeClockHands, partMaterial, type DecorDynamic, type DecorTemplate, type TemplatePart } from '../../art/decor';
import { run, type Steps } from '../../render/slices';
import type { DecorDef, Quality } from '../../types';
import { RAPIER, FLAGS, GROUPS, QUERY } from '../physics';
import { DEG } from '../util';
import { Phase, type ElementCtx, type GameElement } from './types';

/** Merge cells (m): keeps frustum culling useful in big levels without exploding draw calls. */
const CELL = 48;

interface Instance {
  tpl: { parts: TemplatePart[] };
  matrix: THREE.Matrix4;
}

export interface DecorBatchStats {
  items: number;
  /** CPU ms of the last batch rebuild. */
  buildMs: number;
  /** Cumulative template builds / ms (all levels so far) and templates cached. */
  templates: { templates: number; ms: number; cached: number };
  /** Decor textures created so far (shared across levels). */
  textures: { count: number; mb: number };
  drawCalls: number;
  merged: number;
  triangles: number;
  vertices: number;
}

/** Many static models of one level, drawn in a few calls (one per material). */
export class MergeBatch {
  readonly group = new THREE.Group();
  private readonly items = new Set<Instance>();
  private readonly name: string;
  private dirty = false;
  private owned: THREE.BufferGeometry[] = [];
  stats: DecorBatchStats = { items: 0, buildMs: 0, templates: { templates: 0, ms: 0, cached: 0 }, textures: { count: 0, mb: 0 }, drawCalls: 0, merged: 0, triangles: 0, vertices: 0 };

  /** `name:batch` holds meshes called `name:merged:<slot>` (the light bake keys on these names). */
  constructor(name: string) {
    this.name = name;
    this.group.name = `${name}:batch`;
    this.group.matrixAutoUpdate = false;
  }

  get size(): number {
    return this.items.size;
  }

  add(inst: Instance): void {
    this.items.add(inst);
    this.dirty = true;
  }

  remove(inst: Instance): void {
    if (this.items.delete(inst)) this.dirty = true;
  }

  /** Rebuild if instances were added / removed since the last build. */
  ensure(): void {
    if (this.dirty) this.rebuild();
  }

  private clear(): void {
    this.group.clear();
    for (const g of this.owned) g.dispose();
    this.owned = [];
  }

  rebuild(): void {
    run(this.rebuilding());
  }

  /** ensure() in steps. */
  *steps(): Steps {
    if (this.dirty) yield* this.rebuilding();
  }

  private *rebuilding(): Steps {
    this.dirty = false;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.clear();
    const stats: DecorBatchStats = { items: this.items.size, buildMs: 0, templates: decorBuildStats(), textures: decorTextureStats(), drawCalls: 0, merged: 0, triangles: 0, vertices: 0 };
    // gather placements per template part
    const byPart = new Map<TemplatePart, THREE.Matrix4[]>();
    for (const it of this.items) {
      for (const p of it.tpl.parts) {
        let list = byPart.get(p);
        if (!list) byPart.set(p, (list = []));
        list.push(it.matrix);
      }
    }
    interface MergeBucket { material: THREE.Material; part: TemplatePart; items: Array<[THREE.BufferGeometry, THREE.Matrix4]>; verts: number; idx: number; castVerts: number; recvVerts: number }
    const buckets = new Map<string, MergeBucket>();
    const tmp = new THREE.Vector3();
    // merge cells anchored at the decor's own min corner (a level straddling the origin stays 1 cell)
    let minX = Infinity, minZ = Infinity;
    for (const it of this.items) {
      tmp.setFromMatrixPosition(it.matrix);
      minX = Math.min(minX, tmp.x);
      minZ = Math.min(minZ, tmp.z);
    }
    for (const [part, mats] of byPart) {
      const material = partMaterial(part);
      const verts = part.geometry.getAttribute('position').count;
      for (const m of mats) {
        tmp.setFromMatrixPosition(m);
        const key = `${material.uuid}|${part.strict ? `s${part.cast ? 1 : 0}` : ''}|${Math.floor((tmp.x - minX) / CELL)},${Math.floor((tmp.z - minZ) / CELL)}`;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = { material, part, items: [], verts: 0, idx: 0, castVerts: 0, recvVerts: 0 }));
        b.items.push([part.geometry, m]);
        b.verts += verts;
        if (part.cast) b.castVerts += verts;
        if (part.receive) b.recvVerts += verts;
        b.idx += part.geometry.index?.count ?? verts;
      }
    }
    for (const b of buckets.values()) {
      const geo = yield* mergeBaked(b.items, b.verts, b.idx);
      this.owned.push(geo);
      const mesh = new THREE.Mesh(geo, b.material);
      mesh.castShadow = b.castVerts * 2 >= b.verts;
      mesh.receiveShadow = b.recvVerts * 2 >= b.verts;
      mesh.renderOrder = renderOrderOf(b.part);
      mesh.name = `${this.name}:merged:${b.part.slot}`;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      stats.drawCalls++;
      stats.merged++;
      stats.triangles += b.idx / 3;
      stats.vertices += b.verts;
    }
    stats.triangles = Math.round(stats.triangles);
    stats.templates = decorBuildStats();
    stats.textures = decorTextureStats();
    stats.buildMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) / 10;
    this.stats = stats;
    this.group.userData.stats = stats;
  }

  dispose(): void {
    this.clear();
    this.items.clear();
    this.group.removeFromParent();
  }
}

function renderOrderOf(p: TemplatePart): number {
  return p.slot === 'blob' ? -1 : p.slot === 'clear' ? 1 : p.material?.transparent ? 1 : 0;
}

/** Bake geometries (position / normal / uv / color, indexed) with world matrices into one geometry. */
function* mergeBaked(items: Array<[THREE.BufferGeometry, THREE.Matrix4]>, totalVerts: number, totalIdx: number): Steps<THREE.BufferGeometry> {
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const index = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);
  const nm = new THREE.Matrix3();
  let vo = 0;
  let io = 0;
  for (const [g, m] of items) {
    const e = m.elements;
    nm.getNormalMatrix(m);
    const n = nm.elements;
    const P = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const N = (g.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
    const U = (g.getAttribute('uv') as THREE.BufferAttribute).array as Float32Array;
    const Cc = (g.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    const count = P.length / 3;
    for (let i = 0; i < count; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const o = (vo + i) * 3;
      pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const a = N[i * 3], b = N[i * 3 + 1], c = N[i * 3 + 2];
      let nx = n[0] * a + n[3] * b + n[6] * c;
      let ny = n[1] * a + n[4] * b + n[7] * c;
      let nz = n[2] * a + n[5] * b + n[8] * c;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      nrm[o] = nx;
      nrm[o + 1] = ny;
      nrm[o + 2] = nz;
      col[o] = Cc[i * 3];
      col[o + 1] = Cc[i * 3 + 1];
      col[o + 2] = Cc[i * 3 + 2];
      uv[(vo + i) * 2] = U[i * 2];
      uv[(vo + i) * 2 + 1] = U[i * 2 + 1];
    }
    const idx = g.index;
    if (idx) {
      const A = idx.array;
      for (let i = 0; i < A.length; i++) index[io + i] = A[i] + vo;
      io += A.length;
    } else {
      for (let i = 0; i < count; i++) index[io + i] = vo + i;
      io += count;
    }
    vo += count;
    yield;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  // bounds from the transformed template boxes (no per-vertex scan)
  const bb = new THREE.Box3();
  const tb = new THREE.Box3();
  for (const [g, m] of items) {
    if (!g.boundingBox) g.computeBoundingBox();
    tb.copy(g.boundingBox!).applyMatrix4(m);
    bb.union(tb);
  }
  out.boundingBox = bb;
  out.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
  return out;
}

/** One batch per level root (WeakMap: dropped with the level). */
const batches = new WeakMap<THREE.Object3D, MergeBatch>();

/** The decor batch of a level root, if any (diagnostics / probes). */
export function decorBatchOf(root: THREE.Object3D): MergeBatch | undefined {
  return batches.get(root);
}

// ───────────────────────────── blocksPlayer ─────────────────────────────

/** Height of a blocker under the open sky (m). */
const BLOCKER_SKY = 40;

/**
 * The invisible obstacle of a decor item with `blocksPlayer`: its box, drawn up to the ceiling above it (2.5 m at
 * the very least, unless the room is lower). Its top is out of reach that way: a lid of any shape at 2.5 m would be
 * a platform for somebody who gets there on a huge prop. It ends below the ceiling, so it never reaches the
 * next floor. Only the player's own sweeps see it (GROUPS.playerOnly).
 */
export function playerBlocker(world: RAPIER.World, def: Pick<DecorDef, 'pos' | 'size' | 'rotY'>): RAPIER.Collider {
  const [w, h, d] = def.size;
  const [x, y, z] = def.pos;
  const foot = y - h / 2;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (def.rotY ?? 0) * DEG);
  const p = new THREE.Vector3();
  const START = 0.3;
  let room = BLOCKER_SKY;
  for (const [u, v] of [[0, 0], [-0.46, -0.46], [0.46, -0.46], [-0.46, 0.46], [0.46, 0.46]]) {
    p.set(u * w, 0, v * d).applyQuaternion(q);
    const ray = new RAPIER.Ray({ x: x + p.x, y: foot + START, z: z + p.z }, { x: 0, y: 1, z: 0 });
    const up = world.castRay(ray, BLOCKER_SKY, false, FLAGS.ONLY_FIXED | FLAGS.EXCLUDE_SENSORS, QUERY.beam, undefined, undefined, (c) => c.isEnabled());
    if (up) room = Math.min(room, up.timeOfImpact + START);
  }
  const top = Math.max(room - 0.01, Math.min(h, room), 0.4);
  return world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, top / 2, d / 2).setTranslation(x, foot + top / 2, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0).setCollisionGroups(GROUPS.playerOnly),
  );
}

export class DecorElement implements GameElement {
  readonly phase = Phase.Static;
  private readonly ctx: ElementCtx;
  private readonly def: DecorDef;
  private readonly batch: MergeBatch;
  private inst: { tpl: DecorTemplate; matrix: THREE.Matrix4 };
  private dyn: DecorDynamic | null = null;
  private readonly colliders: RAPIER.Collider[] = [];
  private blocked = false;
  private readonly quality: Quality;

  constructor(ctx: ElementCtx, def: DecorDef) {
    this.ctx = ctx;
    this.def = def;
    this.quality = (ctx as ElementCtx & { quality?: Quality }).quality ?? getDecorQuality();
    let batch = batches.get(ctx.root);
    if (!batch) {
      applyDecorTier(this.quality);
      batch = new MergeBatch('decor');
      batches.set(ctx.root, batch);
      ctx.root.add(batch.group);
    }
    this.batch = batch;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (def.rotY ?? 0) * DEG);
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]), q, new THREE.Vector3(1, 1, 1));
    this.inst = { tpl: buildDecorParts(def, this.quality), matrix };
    batch.add(this.inst);
    this.attachDynamic();
    if (def.collide) {
      const desc = RAPIER.ColliderDesc.cuboid(def.size[0] / 2, def.size[1] / 2, def.size[2] / 2)
        .setTranslation(def.pos[0], def.pos[1], def.pos[2])
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setFriction(0.9)
        .setCollisionGroups(GROUPS.world);
      this.colliders.push(ctx.world.createCollider(desc));
    }
  }

  private attachDynamic(): void {
    if (this.dyn) {
      this.dyn.object.removeFromParent();
      this.dyn = null;
    }
    const dyn = makeClockHands(this.inst.tpl);
    if (!dyn) return;
    dyn.object.matrixAutoUpdate = true;
    dyn.object.position.set(this.def.pos[0], this.def.pos[1], this.def.pos[2]);
    dyn.object.rotation.y = (this.def.rotY ?? 0) * DEG;
    dyn.update(0);
    this.ctx.root.add(dyn.object);
    this.dyn = dyn;
  }

  *primeSteps(): Steps {
    yield* this.batch.steps();
    this.prime();
  }

  prime(): void {
    this.batch.ensure();
    // now, because the room above has to be visible to queries (prime() runs again on a language change)
    if (this.def.blocksPlayer && !this.blocked) {
      this.blocked = true;
      this.colliders.push(playerBlocker(this.ctx.world, this.def));
    }
  }

  render(_dt: number, time: number): void {
    decorTime.value = time;
    this.batch.ensure();
    this.dyn?.update(time);
  }

  refreshText(): void {
    // only bilingual labels change with the language
    const l = this.def.label;
    if (!l || typeof l === 'string') return;
    const tpl = buildDecorParts(this.def, this.quality);
    if (tpl === this.inst.tpl) return;
    this.batch.remove(this.inst);
    this.inst = { tpl, matrix: this.inst.matrix };
    this.batch.add(this.inst);
  }

  dispose(): void {
    this.batch.remove(this.inst);
    if (this.batch.size === 0) {
      this.batch.dispose();
      batches.delete(this.ctx.root);
    }
    if (this.dyn) {
      this.dyn.object.removeFromParent();
      this.dyn = null;
    }
    for (const c of this.colliders.splice(0)) {
      try {
        this.ctx.world.removeCollider(c, false);
      } catch {
        /* world already freed */
      }
    }
  }
}

/** Former name of the batch. */
export { MergeBatch as DecorBatch };
