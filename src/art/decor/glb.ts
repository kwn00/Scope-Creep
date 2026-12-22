/**
 * Blender-built decor templates (docs/GRAPHICS.md §6): `public/gfx/decor/<levelId>.glb.gz` holds one node
 * per unique template of the level, written by scripts/gfx/decor.mjs. The file is preloaded per level; a
 * template that is missing (or a level without a file) falls back to the procedural model.
 *
 * File format: a standard GLB (KHR_mesh_quantization + EXT_meshopt_compression), gzipped because that halves
 * it once more (repeated hardware). Every attribute of the whole file lives in one compressed view, so the
 * reader below is much cheaper than a scene-graph loader.
 *  - node.extras   { key, accent: [r,g,b], … }   key = decorKey(def); node.scale undoes the position
 *                  quantisation
 *  - material name = slot (§7) or `atlas:<rect>` or `atlas:<rect>@<label style>`
 *  - primitive.extras { uv: [minU, minV, sizeU, sizeV], col: scale, accent: n }
 *                  TEXCOORD_0 is unorm16: uv0 + t·size. COLOR_0 is unorm8: linear colour =
 *                  rgb² · col · a (a = crevice shading). The first `accent` vertices are multiplied
 *                  by the accent colour (def.color)
 *
 * Vertices keep the order of the file: baked light is stored per vertex.
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { DecorDef, LevelDef } from '../../types';
import { hasAsset, loadBinary } from '../../assets';
import { atlasCell } from './atlas';
import { decorKey, decorVariant } from './key';
import type { Rect, Slot, TemplatePart } from './kit';
import { labelMaterial, slotMaterial } from './materials';

type LabelStyle = 'screen' | 'exit' | 'caption';

/** Views into the decoded file: position / normal have 4 components, colour 4, uv 2. */
interface RawPrim {
  slot: string;
  count: number;
  position: Int16Array;
  normal: Int16Array;
  uv: Uint16Array;
  color: Uint8Array;
  index: Uint16Array | Uint32Array;
  uv0: [number, number, number, number];
  col: number;
  accent: number;
}

interface RawTemplate {
  key: string;
  scale: number;
  accent: [number, number, number];
  prims: RawPrim[];
}

/** Levels whose templates are in memory (the current one and, during a switch, the next one). */
const levels = new Map<string, Map<string, RawTemplate>>();
let currentLevel = '';

/** Called with `has(key)` whenever the set of templates in memory changes. */
let onEvict: ((has: (key: string) => boolean) => void) | null = null;
export function onGlbEvict(fn: (has: (key: string) => boolean) => void): void {
  onEvict = fn;
}

function rawTemplate(key: string): RawTemplate | undefined {
  // every file that has the key holds identical data; prefer the level loaded last
  const cur = levels.get(currentLevel)?.get(key);
  if (cur) return cur;
  for (const m of levels.values()) {
    const t = m.get(key);
    if (t) return t;
  }
  return undefined;
}

interface GlbJson {
  nodes: Array<{ mesh: number; scale: number[]; extras: { key?: string; accent?: [number, number, number] } }>;
  meshes: Array<{ primitives: Array<{ attributes: Record<string, number>; indices: number; material: number; extras: { uv: RawPrim['uv0']; col: number; accent?: number } }> }>;
  materials: Array<{ name: string }>;
  accessors: Array<{ bufferView: number; byteOffset: number; componentType: number; count: number }>;
  bufferViews: Array<{ extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } } }>;
}

/** Undo the gzip layer (a server may already have done it: sniff the magic bytes). */
async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const h = new Uint8Array(buf, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;
  if (typeof DecompressionStream !== 'undefined') return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
  return gunzipSync(new Uint8Array(buf)).slice().buffer as ArrayBuffer;
}

/** Parse a decor file and make its templates available. Returns how many there are. */
export async function registerGlb(levelId: string, file: ArrayBuffer): Promise<number> {
  const buf = await gunzip(file);
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))) as GlbJson;
  const bin = new Uint8Array(buf, 28 + jl);
  await MeshoptDecoder.ready;
  const views = json.bufferViews.map((v) => {
    const x = v.extensions.EXT_meshopt_compression;
    const out = new Uint8Array(x.count * x.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, x.count, x.byteStride, bin.subarray(x.byteOffset, x.byteOffset + x.byteLength), x.mode, x.filter);
    return out.buffer;
  });
  const map = new Map<string, RawTemplate>();
  for (const n of json.nodes) {
    const key = n.extras?.key;
    if (!key) continue;
    const prims = json.meshes[n.mesh].primitives.map((p): RawPrim => {
      const at = (i: number) => json.accessors[i];
      const pos = at(p.attributes.POSITION);
      const nrm = at(p.attributes.NORMAL);
      const uv = at(p.attributes.TEXCOORD_0);
      const col = at(p.attributes.COLOR_0);
      const ix = at(p.indices);
      return {
        slot: json.materials[p.material].name,
        count: pos.count,
        position: new Int16Array(views[pos.bufferView], pos.byteOffset, pos.count * 4),
        normal: new Int16Array(views[nrm.bufferView], nrm.byteOffset, pos.count * 4),
        uv: new Uint16Array(views[uv.bufferView], uv.byteOffset, pos.count * 2),
        color: new Uint8Array(views[col.bufferView], col.byteOffset, pos.count * 4),
        index: ix.componentType === 5125 ? new Uint32Array(views[ix.bufferView], ix.byteOffset, ix.count) : new Uint16Array(views[ix.bufferView], ix.byteOffset, ix.count),
        uv0: p.extras.uv,
        col: p.extras.col,
        accent: p.extras.accent ?? 0,
      };
    });
    map.set(key, { key, scale: n.scale[0] / 32767, accent: n.extras.accent ?? [1, 1, 1], prims });
  }
  levels.set(levelId, map);
  notify();
  return map.size;
}

function notify(): void {
  onEvict?.((key) => rawTemplate(key) !== undefined);
}

/** Drop everything (tests, hot reload). */
export function clearGlb(): void {
  levels.clear();
  currentLevel = '';
  notify();
}

/** Load the level's file into memory if this build has one (called by the 'decor' preloader in index.ts). */
export async function preloadGlb(def: LevelDef): Promise<void> {
  if (!levels.has(def.id) && def.elements.some((e) => e.type === 'decor')) {
    const path = `decor/${def.id}.glb.gz`;
    const file = hasAsset(path) ? await loadBinary(path) : null;
    if (file) await registerGlb(def.id, file);
  }
  // keep this level and the one that is still on screen, forget older ones
  for (const id of [...levels.keys()]) if (id !== def.id && id !== currentLevel) levels.delete(id);
  currentLevel = def.id;
  notify();
}

// ───────────────────────────── slots ─────────────────────────────

/** Stand-ins until (or in case) a slot has no material of its own: [slot, linear tint]. */
const FALLBACK: Record<string, [Slot, [number, number, number]]> = {
  oak: ['wood', [1, 1, 1]],
  walnut: ['wood', [0.36, 0.25, 0.18]],
  birch: ['wood', [1.12, 1.08, 1]],
  ply: ['wood', [0.95, 0.85, 0.7]],
  steel: ['metal', [0.85, 0.87, 0.9]],
  brass: ['metal', [1, 1, 1]],
  rubber: ['plastic', [1, 1, 1]],
  boucle: ['fabric', [1, 1, 1]],
  velvet: ['fabric', [1, 1, 1]],
  felt: ['fabric', [1, 1, 1]],
  leather: ['paint', [1, 1, 1]],
  marble: ['stone', [1, 1, 1]],
  terrazzo: ['stone', [0.95, 0.93, 0.9]],
  concrete: ['stone', [0.55, 0.54, 0.52]],
  corrugated: ['cardboard', [0.85, 0.8, 0.75]],
  paper: ['plastic', [0.9, 0.89, 0.86]],
  cork: ['cardboard', [0.8, 0.65, 0.5]],
  mesh: ['fabric', [1, 1, 1]],
  frost: ['clear', [1, 1, 1]],
};

const resolved = new Map<string, { slot: Slot; tint: [number, number, number] | null }>();

/** The runtime slot that draws a kit slot: itself when materials.ts knows it, else a stand-in. */
function resolveSlot(name: string): { slot: Slot; tint: [number, number, number] | null } {
  let r = resolved.get(name);
  if (!r) {
    r = { slot: name as Slot, tint: null };
    let known = false;
    try {
      known = !!slotMaterial(name as Slot);
    } catch {
      /* not a slot of this build */
    }
    if (!known) {
      const f = FALLBACK[name] ?? (['plastic', [1, 1, 1]] as [Slot, [number, number, number]]);
      r = { slot: f[0], tint: f[1] };
    }
    resolved.set(name, r);
  }
  return r;
}

const NO_CAST: ReadonlySet<string> = new Set(['glow', 'screen', 'clear', 'frost', 'rug']);
const NO_RECEIVE: ReadonlySet<string> = new Set(['glow', 'screen']);

interface Target {
  slot: Slot;
  material?: THREE.Material;
  prims: Array<{ p: RawPrim; rect: Rect | null; tint: [number, number, number] | null; full: boolean }>;
}

const _c = new THREE.Color();

/**
 * Template parts of a decor definition from the GLB (merged per runtime slot, attributes exactly like
 * Kit.finish(): float position / normal / uv / color, indexed), or null when there is none.
 */
export function glbParts(def: DecorDef, label: string): TemplatePart[] | null {
  const raw = rawTemplate(decorKey(def));
  if (!raw) return null;
  let accent = raw.accent;
  if (def.color) {
    _c.set(def.color);
    accent = [_c.r, _c.g, _c.b];
  }
  const v = decorVariant(def);
  const targets = new Map<string, Target>();
  for (const p of raw.prims) {
    let slot: Slot;
    let material: THREE.Material | undefined;
    let rect: Rect | null = null;
    let tint: [number, number, number] | null = null;
    if (p.slot.startsWith('atlas:')) {
      const [name, style] = p.slot.slice(6).split('@') as [string, LabelStyle | undefined];
      if (style && label) {
        slot = style === 'caption' ? 'print' : 'screen';
        material = labelMaterial(style, label, v);
      } else {
        const cell = atlasCell(name);
        if (!cell) continue; // label-only decal without a label, or a rect this build does not have
        slot = cell.atlas;
        rect = cell.rect;
      }
    } else {
      const r = resolveSlot(p.slot);
      slot = r.slot;
      tint = r.tint;
    }
    const k = `${slot}|${material?.uuid ?? ''}`;
    let t = targets.get(k);
    if (!t) targets.set(k, (t = { slot, material, prims: [] }));
    t.prims.push({ p, rect, tint, full: material !== undefined });
  }
  const parts: TemplatePart[] = [];
  for (const t of targets.values()) parts.push(buildPart(t, raw.scale, accent));
  if (!OFF_THE_FLOOR.has(def.kind)) {
    const b = contactShadow(raw);
    if (b) parts.push(b);
  }
  return parts;
}

/** Kinds without a painted contact shadow: they hang, or lie flat. */
const OFF_THE_FLOOR: ReadonlySet<DecorDef['kind']> = new Set<DecorDef['kind']>([
  'wallClock', 'pictureFrame', 'tvScreen', 'exitSign', 'ventGrille', 'blinds', 'pendantLamp', 'hangingPlant', 'ductPipe', 'toolPegboard', 'rug',
]);

/**
 * Soft contact shadow under the footprint (everything within 6 cm of the floor). Only seen when a level has no
 * baked light: the lighting hides `blob` meshes as soon as the real thing is there.
 */
function contactShadow(raw: RawTemplate): TemplatePart | null {
  let floor = Infinity;
  for (const p of raw.prims) for (let i = 0; i < p.count; i++) floor = Math.min(floor, p.position[i * 4 + 1]);
  const top = floor + 0.06 / raw.scale;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of raw.prims) {
    for (let i = 0; i < p.count; i++) {
      if (p.position[i * 4 + 1] > top) continue;
      const x = p.position[i * 4];
      const z = p.position[i * 4 + 2];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  }
  if (!(x1 > x0 && z1 > z0)) return null;
  const grow = 0.02;
  const [ax, bx, az, bz] = [x0 * raw.scale - grow, x1 * raw.scale + grow, z0 * raw.scale - grow, z1 * raw.scale + grow];
  const y = floor * raw.scale + 0.003;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([ax, y, bz, bx, y, bz, bx, y, az, ax, y, az]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return { slot: 'blob', geometry: g, cast: false, receive: false };
}

function buildPart(t: Target, scale: number, accent: [number, number, number]): TemplatePart {
  let nv = 0;
  let ni = 0;
  for (const { p } of t.prims) {
    nv += p.count;
    ni += p.index.length;
  }
  const pos = new Float32Array(nv * 3);
  const nrm = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const col = new Float32Array(nv * 3);
  const idx = new Uint32Array(ni);
  let vo = 0;
  let io = 0;
  for (const { p, rect, tint, full } of t.prims) {
    const { count: n, position: P, normal: N, uv: T, color: C } = p;
    const [u0, v0, su, sv] = full ? [0, 0, 1, 1] : p.uv0; // label textures always fill their decal
    for (let i = 0; i < n; i++) {
      const o = (vo + i) * 3;
      const q = i * 4;
      pos[o] = P[q] * scale;
      pos[o + 1] = P[q + 1] * scale;
      pos[o + 2] = P[q + 2] * scale;
      const x = N[q];
      const y = N[q + 1];
      const z = N[q + 2];
      const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      nrm[o] = x * l;
      nrm[o + 1] = y * l;
      nrm[o + 2] = z * l;
      let u = u0 + (T[i * 2] / 65535) * su;
      let w = v0 + (T[i * 2 + 1] / 65535) * sv;
      if (rect) {
        u = rect[0] + Math.min(1, Math.max(0, u)) * rect[2];
        w = 1 - (rect[1] + (1 - Math.min(1, Math.max(0, w))) * rect[3]);
      }
      uv[(vo + i) * 2] = u;
      uv[(vo + i) * 2 + 1] = w;
      const k = (C[q + 3] * p.col) / (255 * 255 * 255);
      let r = C[q] * C[q] * k;
      let g = C[q + 1] * C[q + 1] * k;
      let b = C[q + 2] * C[q + 2] * k;
      if (i < p.accent) {
        r *= accent[0];
        g *= accent[1];
        b *= accent[2];
      }
      if (tint) {
        r *= tint[0];
        g *= tint[1];
        b *= tint[2];
      }
      col[o] = r;
      col[o + 1] = g;
      col[o + 2] = b;
    }
    for (let i = 0; i < p.index.length; i++) idx[io + i] = p.index[i] + vo;
    vo += n;
    io += p.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return { slot: t.slot, material: t.material, geometry: g, cast: !NO_CAST.has(t.slot), receive: !NO_RECEIVE.has(t.slot) };
}

/** Is there a Blender-built template for this definition right now? (diagnostics, tests) */
export function hasGlb(def: DecorDef): boolean {
  return rawTemplate(decorKey(def)) !== undefined;
}
