/**
 * Decides how every mesh of a level is lit (docs/GRAPHICS.md §3) and gives static ones their place in the
 * bake: `userData.gi`, `userData.scVertexOffset`, stable keys and signatures.
 *
 *   lightmap  static solids (uv1 from the atlas layout)
 *   vertex    everything else that never moves: decor, detail, signs, frames, housings. Refined so no edge
 *             is longer than ~0.5 m, then one slot per vertex in the level's vertex stream.
 *   volume    whatever moves (props, doors, clock hands, illusion fragments), and glass
 *   none      unlit
 */
import * as THREE from 'three';
import type { LevelDef, Vec3 } from '../types';
import { hashText, type StaticLayout } from './layout';
import type { BakeOccluder, BakeReceiver, BakeReceivers, BakeVolume, GiKind, ReceiverSignature } from './types';
import type { ResolvedLighting } from './presets';
import type { RefineCache } from './tessellate';
import type { Steps } from '../render/slices';

/** Longest edge of a vertex-lit triangle (m). Odd on purpose: no modelled edge has exactly this length. */
const MAX_EDGE = 0.4837;
/** Rugs lie where the shadows of all the furniture on them are: they need light at the scale of a table leg's shade. */
const RUG_EDGE = 0.1713;

/** How one mesh is handled, decided once per mesh. */
export interface TaggedMesh {
  mesh: THREE.Mesh;
  kind: GiKind;
  /** Baked receivers only. */
  key: string;
  offset: number;
  count: number;
  occluder: BakeOccluder['role'] | null;
  /** Moves: needs its own shadow caster update. */
  dynamic: boolean;
}

const DYNAMIC_ROOTS = /^(prop:|illusion:|door-panel$|decor:clockHands$|beam-impact$|exit-mirror$)/;
/** Elements whose lamps change state in play: their glow is realtime, never baked. */
const SIGNAL_ROOTS = /^(door:|plate:|beam:|field:)/;

type AnyMaterial = THREE.MeshStandardMaterial & { isShaderMaterial?: boolean; isRawShaderMaterial?: boolean; isMeshBasicMaterial?: boolean };

export function isLit(m: THREE.Material): boolean {
  return (m as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
}

/** Self-illumination that only imitated bounce light (white ceilings, readable signs): wrong with a bake. */
export function isFakeGlow(mesh: THREE.Mesh, m: THREE.Material): boolean {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial || !(s.emissiveIntensity > 0) || (s.emissive.r === 0 && s.emissive.g === 0 && s.emissive.b === 0)) return false;
  if (mesh.name === 'static:ceiling' || mesh.name === 'static:blueprint' || /^detail:ceilWhite/.test(mesh.name)) return true;
  return !!s.emissiveMap && s.emissiveMap === s.map && s.emissiveIntensity <= 0.5;
}

function mats(mesh: THREE.Mesh): AnyMaterial[] {
  return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as AnyMaterial[];
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;

const _v = new THREE.Vector3();

export function signatureOf(t: Pick<TaggedMesh, 'mesh' | 'key' | 'kind' | 'offset' | 'count'>): ReceiverSignature {
  const P = t.mesh.geometry.getAttribute('position');
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const sum = [0, 0, 0];
  for (let i = 0; i < P.count; i++) {
    _v.fromBufferAttribute(P, i).applyMatrix4(t.mesh.matrixWorld);
    const p = [_v.x, _v.y, _v.z];
    for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
      sum[k] += p[k];
    }
  }
  const n = Math.max(1, P.count);
  return {
    key: t.key,
    kind: t.kind as 'lightmap' | 'vertex',
    offset: t.offset,
    count: t.count,
    box: [r3(min[0]), r3(min[1]), r3(min[2]), r3(max[0]), r3(max[1]), r3(max[2])],
    mean: [r3(sum[0] / n), r3(sum[1] / n), r3(sum[2] / n)],
  };
}

/** Same geometry up to the rounding differences between browsers (2 mm; 5 mm for the mean). */
export function sameSignature(a: ReceiverSignature, b: ReceiverSignature): boolean {
  if (a.count !== b.count || a.kind !== b.kind) return false;
  for (let i = 0; i < 6; i++) if (Math.abs(a.box[i] - b.box[i]) > 0.0025) return false;
  for (let i = 0; i < 3; i++) if (Math.abs(a.mean[i] - b.mean[i]) > 0.005) return false;
  return true;
}

/** A mesh whose geometry was replaced by a refined copy. */
export interface Refined {
  mesh: THREE.Mesh;
  original: THREE.BufferGeometry;
  refined: THREE.BufferGeometry;
}

export interface TagOptions {
  /** Filled with every replaced geometry; the caller puts the originals back. */
  owned: Refined[];
  /** Makes and owns the replacements. */
  refine: RefineCache;
}

/**
 * Classify and prepare every mesh under `root`. Meshes that were tagged before keep their slot (they
 * carry `userData.scTag`); new ones get the next free one, in traversal order.
 */
export function* tagLevel(root: THREE.Object3D, lighting: ResolvedLighting, opts: TagOptions): Steps<TaggedMesh[]> {
  root.updateMatrixWorld(true);
  const out: TaggedMesh[] = [];
  const keys = new Map<string, number>();
  let next = 0;

  const visit = function* (o: THREE.Object3D, top: THREE.Object3D, path: string, dynamic: boolean, signal: boolean): Steps {
    const dyn = dynamic || DYNAMIC_ROOTS.test(o.name) || o.userData.side !== undefined;
    const sig = signal || SIGNAL_ROOTS.test(o.name);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      const t = classify(mesh, dyn, sig, lighting);
      if (t.kind === 'vertex') {
        const g = yield* opts.refine.get(mesh.geometry, /:rug$/.test(mesh.name) ? RUG_EDGE : MAX_EDGE);
        if (g !== mesh.geometry) {
          opts.owned.push({ mesh, original: mesh.geometry, refined: g });
          mesh.geometry = g;
        }
      }
      if (t.kind === 'vertex' || t.kind === 'lightmap') {
        const p = _v.setFromMatrixPosition(top.matrixWorld);
        const base = mesh.name.startsWith('static:') || mesh.name.startsWith('decor:') || mesh.name.startsWith('detail:')
          ? mesh.name
          : `${top.name || 'element'}@${r3(p.x)},${r3(p.y)},${r3(p.z)}${path}`;
        const nth = keys.get(base) ?? 0;
        keys.set(base, nth + 1);
        t.key = nth ? `${base}#${nth}` : base;
        t.count = mesh.geometry.getAttribute('position').count;
        if (t.kind === 'vertex') {
          t.offset = next;
          next += t.count;
          mesh.userData.scVertexOffset = t.offset;
        }
      }
      mesh.userData.gi = t.kind;
      out.push(t);
    }
    for (let i = 0; i < o.children.length; i++) yield* visit(o.children[i], top, `${path}/${i}`, dyn, sig);
  };
  for (const c of root.children) {
    yield* visit(c, c, '', false, false);
    yield;
  }
  return out;
}

/** Classify one object that moves and was not there when the level was tagged. */
export function tagDynamic(root: THREE.Object3D, lighting: ResolvedLighting): TaggedMesh[] {
  const out: TaggedMesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const t = classify(mesh, true, false, lighting);
    mesh.userData.gi = t.kind;
    out.push(t);
  });
  return out;
}

function classify(mesh: THREE.Mesh, dynamic: boolean, signal: boolean, L: ResolvedLighting): TaggedMesh {
  const t: TaggedMesh = { mesh, kind: 'none', key: '', offset: -1, count: 0, occluder: null, dynamic };
  const m = mats(mesh)[0];
  if (!m || (mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) {
    t.kind = m && isLit(m) ? 'volume' : 'none';
    return t;
  }
  const lit = isLit(m);
  const U = mesh.userData;
  if (mesh.name === 'static:skyWindow') {
    t.occluder = 'portal';
    return t;
  }
  if (mesh.name === 'static:lightPanel') {
    // the lens is baked as a uniform emitter; its own look stays emissive + reflections
    t.kind = 'none';
    t.occluder = 'emitter';
    U.giEmissive = [...(U.panel === 'off' ? L.panelOff : L.panelOn)] as Vec3;
    return t;
  }
  if (mesh.name === 'static:glass') {
    t.kind = 'volume';
    t.occluder = 'glass';
    return t;
  }
  if (!lit) {
    // neon, screens, LEDs, lamps glow; decals, halos and shader effects do not take part
    const solid = m.isMeshBasicMaterial === true && !m.transparent && m.blending === THREE.NormalBlending && m.depthWrite;
    const glow = m.isMeshBasicMaterial === true && m.blending === THREE.AdditiveBlending;
    if (solid && !dynamic) {
      t.occluder = 'emitter';
      if (signal) U.giEmissive = [0, 0, 0];
    } else {
      U.giSkip = true;
      void glow;
    }
    return t;
  }
  if (dynamic) {
    t.kind = 'volume';
    // a closed door separates the light of two rooms; everything else that moves is not in the bake
    t.occluder = isUnder(mesh, 'door-panel') && !m.transparent ? 'opaque' : null;
    if (!t.occluder) U.giSkip = true;
    if (t.occluder) U.giEmissive = [0, 0, 0];
    return t;
  }
  if (m.transparent && !m.alphaTest) {
    t.kind = 'volume';
    U.giSkip = true; // small panes and bottles: too thin to matter for the light in the room
    return t;
  }
  t.kind = mesh.name.startsWith('static:') && mesh.geometry.getAttribute('uv1') && mesh.name !== 'static:void' ? 'lightmap' : 'vertex';
  t.occluder = m.transparent || m.alphaTest > 0 ? null : 'opaque';
  if (mesh.name === 'static:ceiling') t.occluder = 'opaque';
  if (signal || isFakeGlow(mesh, m)) U.giEmissive = [0, 0, 0];
  return t;
}

function isUnder(o: THREE.Object3D, name: string): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
  return false;
}

// ───────────────────────────── description for the exporter ─────────────────────────────

/** Volume cells ≈ 0.5 m, coarser in huge levels. */
export function volumeOf(min: Vec3, max: Vec3): BakeVolume {
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  let cell = 0.5;
  const dims = (): [number, number, number] => size.map((s) => Math.max(2, Math.ceil(s / cell - 1e-6))) as [number, number, number];
  while (dims().reduce((a, b) => a * b, 1) > 110000) cell *= 1.05;
  return { min: [...min], max: [...max], dims: dims() };
}

/**
 * Hash of everything the bake of a level depends on that is in its definition: no texts, nothing that is only
 * the look of the picture (exposure, haze, grade, visible beams). `legacy`: as bakes before inputs.ts had it.
 */
export function defHash(def: LevelDef, legacy = false): string {
  const pick = (e: LevelDef['elements'][number]): unknown => {
    if (e.type === 'hint') return null;
    if (e.type === 'sign') return ['sign', e.pos, e.rotY ?? 0, e.size, e.style ?? 'memo'];
    if (e.type === 'decor') return ['decor', e.kind, e.pos, e.rotY ?? 0, e.size, e.variant ?? 0, e.color ?? ''];
    return e;
  };
  let visual: unknown = def.visual ?? null;
  if (!legacy && def.visual) {
    const { exposure: _e, volumetric: _v, grade: _g, zones: _z, ...baked } = def.visual;
    visual = { ...baked, lights: baked.lights?.map(({ beam: _b, ...l }) => l) };
  }
  // sines and roots differ in their last digits from one engine to the next: 0.01 mm is close enough
  const round = (_k: string, v: unknown): unknown => (typeof v === 'number' && !legacy ? Math.round(v * 1e5) / 1e5 + 0 : v);
  return hashText(JSON.stringify([
    def.solids.map((s) => [s.pos, s.size, s.rot ?? 0, s.material, s.visible === false ? 0 : 1, ...(legacy || !s.finish ? [] : [s.finish])]),
    def.elements.map(pick), def.spawn.pos, def.lighting ?? 'office', visual,
  ], round));
}

export function describe(def: LevelDef, tagged: TaggedMesh[], layout: StaticLayout, L: ResolvedLighting): BakeReceivers {
  const receivers: BakeReceiver[] = [];
  const occluders: BakeOccluder[] = [];
  const table: ReceiverSignature[] = [];
  let vertexCount = 0;
  for (const t of tagged) {
    if (t.kind === 'lightmap' || t.kind === 'vertex') {
      receivers.push({ mesh: t.mesh, kind: t.kind, key: t.key, vertexOffset: t.offset, vertexCount: t.count, occludes: t.occluder !== null });
      table.push(signatureOf(t));
      if (t.kind === 'vertex') vertexCount = Math.max(vertexCount, t.offset + t.count);
    } else if (t.occluder) {
      occluders.push({ mesh: t.mesh, role: t.occluder });
    }
  }
  const min = layout.min as Vec3;
  const max = layout.max as Vec3;
  return {
    levelId: def.id,
    geomHash: `${layout.hash}-${hashText(JSON.stringify(table.map((s) => [s.key, s.kind, s.offset, s.count, s.box.map((v) => Math.round(v * 50)), s.mean.map((v) => Math.round(v * 50))])))}`,
    layoutHash: layout.hash,
    defHash: defHash(def),
    bounds: { min: [...min], max: [...max] },
    lightmap: { width: layout.width, height: layout.height, texelsPerMetre: layout.texelsPerMetre },
    vertexCount,
    receivers,
    occluders,
    lighting: {
      sun: { toSun: L.toSun, irradiance: L.sunlit ? L.sun : [0, 0, 0], angularRadius: L.sunRadius },
      sky: L.sky,
      lights: [
        ...(def.visual?.lights ?? []),
        ...def.elements.flatMap((e) => (e.type === 'light' ? [{ kind: 'point' as const, pos: e.pos, color: e.color ?? '#fff3e0', intensity: e.intensity ?? 8, radius: 0.08 }] : [])),
      ],
    },
    volume: volumeOf(min, max),
    table,
  };
}
