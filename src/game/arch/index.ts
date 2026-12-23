/**
 * Architecture kit (docs/ARCH_KIT.md): turns `LevelDef.visual.arch` into static geometry on top of the solids.
 *
 *   solveArch(def)        pure step, cached per definition: geometry lists, skins for the faces of the solids, notes
 *                         for the automatic detail. Runs without WebGL (tests, tools).
 *   buildArch(def)        meshes: one per material and room.
 *
 * Meshes are called `detail:arch:<material>:<room>` and take vertex light from the bake; what lies flat on a face of
 * a solid (cladding, paint, inlays) is drawn by src/game/staticWorld.ts with the exact lightmap.
 *
 * Nothing here collides, moves or depends on the graphics tier. A piece that throws is skipped and reported.
 */
import * as THREE from 'three';
import { addSetProvider } from '../../art/materials';
import { run as finish, runInSlices, type Steps } from '../../render/slices';
import type { ArchBox, ArchDef, LevelDef, Vec3 } from '../../types';
import { analyzeLevel } from '../detail/analyze';
import * as ceilings from './ceilings';
import { ArchCtx, type Claims } from './ctx';
import * as floors from './floors';
import { graphic } from './graphic';
import * as lamps from './lamps';
import { bucketMaterial, setsOf } from './materials';
import { keyOf } from './mesh';
import * as openings from './openings';
import { run } from './services';
import type { Skins } from './skin';
import * as walls from './walls';

type Build = { [K in ArchDef['kind']]: (c: ArchCtx, d: Extract<ArchDef, { kind: K }>) => void };

const BUILD: Build = {
  field: walls.field, slats: walls.slats, panelling: walls.panelling, moulding: walls.mould, cove: walls.cove, piers: walls.piers, niche: walls.niche, tiles: walls.tiles, pegboard: walls.pegboard,
  surround: openings.surround, glazing: openings.glazing, grille: openings.grille, wallLight: openings.wallLight,
  graphic,
  coffers: ceilings.coffers, rafts: ceilings.rafts, ceilingSlats: ceilings.ceilingSlats, baffles: ceilings.baffles, cells: ceilings.cells, beams: ceilings.beams, trusses: ceilings.trusses,
  deck: ceilings.deck, crane: ceilings.crane,
  run,
  pendants: lamps.pendants, track: lamps.track, strip: lamps.strip,
  floor: floors.floor, inlay: floors.inlay, floorItem: floors.floorItem,
  corners: floors.corners, columns: floors.columns,
};

export interface ArchResult {
  ctx: ArchCtx;
  skins: Skins;
  claims: Claims;
  /** Triangles per kind of piece, and problems. */
  stats: Record<string, number>;
  warnings: string[];
}

/** Results of the last few levels: the one that runs, the next one while its textures load, and a spare. */
const KEEP = 3;
const cache = new Map<LevelDef, ArchResult>();

/** Everything the arch pieces of a level amount to, or null when it has none. 0.1–0.3 s for a rich room. */
export function solveArch(def: LevelDef): ArchResult | null {
  return finish(solveSteps(def));
}

/** On their way in slices (while a level's files load): whoever needs one waits for it instead of doing it again. */
const underWay = new Map<LevelDef, Promise<unknown>>();
export async function solveArchAhead(def: LevelDef): Promise<void> {
  if (!def.visual?.arch?.length || cache.has(def)) return;
  let p = underWay.get(def);
  if (!p) {
    p = runInSlices(solveSteps(def)).finally(() => underWay.delete(def));
    underWay.set(def, p);
  }
  await p;
}

function* solveSteps(def: LevelDef): Steps<ArchResult | null> {
  const list = def.visual?.arch;
  if (!list?.length) return null;
  let res = cache.get(def) ?? null;
  if (!res) {
    const a = analyzeLevel(def);
    const c = new ArchCtx(a, list);
    const stats: Record<string, number> = {};
    const rooms = roomsOf(list);
    for (const [i, d] of list.entries()) {
      yield;
      c.sink.room = 'box' in d ? rooms.of(d.box) : rooms.at(d.path);
      c.n = i;
      const t0 = c.sink.triangles;
      try {
        (BUILD[d.kind] as (c: ArchCtx, d: ArchDef) => void)(c, d);
      } catch (err) {
        c.warn(`${d.kind} #${i} failed: ${String(err)}`);
        console.error(`[arch] ${def.id}: piece ${i} (${d.kind}) failed`, err);
      }
      stats[d.kind] = (stats[d.kind] ?? 0) + c.sink.triangles - t0;
    }
    yield;
    hideSkirting(c);
    res = { ctx: c, skins: c.skins, claims: c.claims, stats, warnings: c.warnings };
  }
  // most recently used last
  cache.delete(def);
  cache.set(def, res);
  for (const old of cache.keys()) if (cache.size > KEEP) cache.delete(old);
  return res;
}

/**
 * Meshes are split by room so that rooms out of sight are not drawn. A box inside another one of the same height (half a
 * ceiling, a corner of a hall) belongs to the bigger room; runs, which have no box, to the one most of their path lies in.
 */
function roomsOf(list: readonly ArchDef[]): { of(b: ArchBox): number; at(path: readonly Vec3[]): number } {
  const volume = (b: ArchBox): number => (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]);
  const boxes = [...new Map(list.flatMap((d) => ('box' in d ? [[d.box.join(), d.box] as const] : []))).values()].sort((a, b) => volume(b) - volume(a));
  const e = 0.06;
  const holds = (a: ArchBox, p: readonly number[]): boolean => [0, 1, 2].every((k) => p[k] >= a[k] - e && p[k] <= a[k + 3] + e);
  const of = (b: ArchBox): number => boxes.findIndex((a) => holds(a, b.slice(0, 3)) && holds(a, b.slice(3)) && Math.abs(a[1] - b[1]) < e && Math.abs(a[4] - b[4]) < e) + 1;
  return {
    of,
    at(path) {
      const mid = path.slice(1).map((p, i) => [0, 1, 2].map((k) => (p[k] + path[i][k]) / 2));
      const votes = boxes.map((b) => [...mid, ...path].filter((p) => holds(b, p)).length);
      const best = votes.indexOf(Math.max(0, ...votes));
      return votes[best] > 0 ? of(boxes[best]) : 0;
    },
  };
}

/** The levels' own 10 cm skirting solids disappear where a piece takes over. */
function hideSkirting(c: ArchCtx): void {
  for (const s of c.a.solids) {
    if (s.mat !== 'trim' || !s.visible || s.collide || s.rotated) continue;
    const b = s.b;
    if (b.y1 - b.y0 > 0.16 || Math.min(b.x1 - b.x0, b.z1 - b.z0) > 0.04) continue;
    const m = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2];
    const L = Math.max(b.x1 - b.x0, b.z1 - b.z0);
    // covered at the middle or over a good part of its length
    const n = 9;
    let on = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      const p = b.x1 - b.x0 > b.z1 - b.z0 ? [m[0] + t * L, m[1], m[2]] : [m[0], m[1], m[2] + t * L];
      if (c.claims.skirting.some((q) => p[0] > q.x0 - 0.02 && p[0] < q.x1 + 0.02 && p[1] > q.y0 - 0.02 && p[1] < q.y1 && p[2] > q.z0 - 0.02 && p[2] < q.z1 + 0.02)) on++;
    }
    if (on > n / 2) c.skins.hidden.add(s.i);
  }
}

export interface ArchHandle { group: THREE.Group; triangles: number; drawCalls: number; dispose(): void }

/** Meshes of the modelled parts. Never throws. */
export function buildArch(def: LevelDef): ArchHandle {
  const group = new THREE.Group();
  group.name = 'arch';
  const owned: THREE.BufferGeometry[] = [];
  let triangles = 0;
  try {
    const r = solveArch(def);
    if (r) for (const b of r.ctx.sink.buckets.values()) {
      if (!b.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      // slot 'glow' reads a blink speed from u
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.key === 'glow' ? new Float32Array(b.uv.length) : b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      owned.push(g);
      const m = new THREE.Mesh(g, bucketMaterial(b.key));
      m.name = `detail:arch:${b.key}:${b.room}${b.shadow ? '' : ':n'}`;
      m.castShadow = b.shadow;
      m.receiveShadow = b.key !== 'glow' && b.key !== 'enamel' && b.key !== 'emit' && b.key !== 'stain';
      if (b.key === 'emit') m.visible = false; // seen by the baker only
      if (b.key === 'glow' || b.key === 'enamel') m.userData.giEmissive = [0, 0, 0];
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      group.add(m);
      triangles += b.idx.length / 3;
    }
    if (r?.warnings.length) console.info(`[arch] ${def.id}: ${r.warnings.join('; ')}`);
  } catch (err) {
    console.error('[arch] failed', err);
  }
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  return {
    group, triangles, drawCalls: group.children.filter((o) => o.visible).length,
    dispose() {
      for (const g of owned) g.dispose();
      owned.length = 0;
      group.clear();
    },
  };
}

// ───────────────────────────── textures ─────────────────────────────

/** Keys of everything the arch pieces of a level are made of (skins included). */
export function archMaterials(def: LevelDef): Set<string> {
  const out = new Set<string>();
  const r = solveArch(def);
  if (r) {
    for (const b of r.ctx.sink.buckets.values()) out.add(b.key);
    for (const p of [...r.skins.patches, ...r.skins.overlays]) out.add(keyOf(p.mat));
  }
  out.delete('emit');
  out.delete('stain');
  out.delete('glow');
  out.delete('enamel');
  return out;
}

addSetProvider(async (def) => {
  if (!def.visual?.arch?.length) return [];
  await solveArchAhead(def);
  return setsOf(archMaterials(def));
});
