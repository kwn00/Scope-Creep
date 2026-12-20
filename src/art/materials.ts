/**
 * World materials: cached PBR materials (albedo + normal + ORM maps generated procedurally by
 * ./pbr), tiled per metre, with quality tiers.
 *
 * UV convention (see applyBoxUVs): 1 UV unit = 1 metre. Each material knows how many metres one
 * texture repeat covers (its natural "tile").
 *
 * SolidDef.uvScale ("texture repeats per metre", absolute) is honoured when the SAME value is passed
 * to both calls, which is what the static world does:
 *   applyBoxUVs(geo, size, uvScale)            → UV = metres × uvScale
 *   getMaterial(name, { uvScale })             → texture repeat = 1 (one repeat per UV unit)
 * Without uvScale: UV = metres and repeat = 1 / tile (the material's natural density).
 *
 * Every textured material is a MeshPhysicalMaterial with albedo (sRGB) + tangent-space normal map +
 * ORM map (R ambient occlusion → aoMap, G roughness → roughnessMap, B metalness → metalnessMap),
 * generated once per session on the CPU (or on worker threads via preloadMaterialsAsync) and shared
 * by every material that uses the same set. Large surfaces get world-scale "macro" variation in the
 * shader (pbr/gpu.ts) so 20 m floors never show their texture period.
 *
 * Quality: `setMaterialQuality(q)` selects texture resolution and shading features (call it before
 * building a level; default 'high'). Switching tiers updates every cached material IN PLACE (same
 * object, new textures / features), so meshes that already use them follow along.
 *   low    — 256–512² maps, no clear-coat/sheen/anisotropy, no macro variation (cheapest)
 *   medium — 1024² floors/walls/ceilings, macro variation (≈ +2 texture fetches on big surfaces)
 *   high   — + 1024² metal, clear-coat wood & whiteboard, anisotropic brushed metal, carpet sheen
 *   ultra  — 2048² floors (carpet, tile, wood, concrete), 1024² small materials, 16× aniso filtering
 * Per-set sizes: pbr/sets.ts. Glass never uses a transmission pass (see makeGlass).
 */
import * as THREE from 'three';
import type { LevelDef, MaterialName, Quality, Vec3 } from '../types';
import { makeSkyWindow } from './exterior';
import { markShared } from './util';
import * as G from './pbr/generators';
import { downsample, type Img } from './pbr/maps';
import { addPatch, applyMacro, dataTexture, type MacroParams, textureBytes } from './pbr/gpu';
import { generateSet, SETS, type SetName } from './pbr/sets';
import { generateOnWorker } from './pbr/pool';

// ───────────────────────────── quality tiers ─────────────────────────────
interface Tier {
  quality: Quality;
  anisotropy: number;
  /** ORM maps at 1/ormDiv of the colour resolution (roughness/AO are low-frequency). */
  ormDiv: number;
  /** Clear-coat, sheen and anisotropic specular lobes. */
  physical: boolean;
  /** World-scale macro variation (anti-tiling). */
  macro: boolean;
}

// texture sizes per tier live with the sets (pbr/sets.ts)
const TIERS: Record<Quality, Tier> = {
  low: { quality: 'low', anisotropy: 4, ormDiv: 1, physical: false, macro: false },
  medium: { quality: 'medium', anisotropy: 8, ormDiv: 2, physical: false, macro: true },
  high: { quality: 'high', anisotropy: 8, ormDiv: 2, physical: true, macro: true },
  ultra: { quality: 'ultra', anisotropy: 16, ormDiv: 2, physical: true, macro: true },
};

let quality: Quality = 'high';

// ───────────────────────────── texture sets ─────────────────────────────
/** Base (repeat = 1) textures per `${set}@${size}.${image}`. */
const baseTex = new Map<string, THREE.Texture>();
const genStats = new Map<string, number>();

function setSize(set: SetName, tier: Tier): number {
  return SETS[set].size[tier.quality];
}

/** Upload-ready base textures of a generated set (cached). */
function adoptImages(set: SetName, size: number, images: Record<string, Img>, tier: Tier): Record<string, THREE.Texture> {
  const prefix = `${set}@${size}.`;
  const out: Record<string, THREE.Texture> = {};
  for (const [name, im] of Object.entries(images)) {
    const srgb = name.startsWith('albedo') || name === 'emissive';
    const div = (name === 'orm' && im.w >= 512 ? tier.ormDiv : 1) * (SETS[set].half?.includes(name) && im.w >= 1024 ? 2 : 1);
    const src = div > 1 ? downsample(im, Math.min(div, 4)) : im;
    const tex = dataTexture(src, { srgb, anisotropy: tier.anisotropy });
    tex.name = `sc:${set}.${name}@${size}`;
    baseTex.set(prefix + name, tex);
    out[name] = tex;
  }
  return out;
}

function cachedSet(set: SetName, size: number): Record<string, THREE.Texture> | null {
  const prefix = `${set}@${size}.`;
  let out: Record<string, THREE.Texture> | null = null;
  for (const [k, t] of baseTex) {
    if (k.startsWith(prefix)) (out ??= {})[k.slice(prefix.length)] = t;
  }
  return out;
}

function setTextures(set: SetName, tier: Tier): Record<string, THREE.Texture> {
  const size = setSize(set, tier);
  const hit = cachedSet(set, size);
  if (hit) return hit;
  const t0 = performance.now();
  const out = adoptImages(set, size, generateSet(set, size), tier);
  genStats.set(`${set}@${size}`, Math.round(performance.now() - t0));
  return out;
}

// ───────────────────────────── material specs ─────────────────────────────
interface MaterialSpec {
  /** Metres covered by one texture repeat. */
  tile: number;
  set?: SetName;
  /** Image names in the set for the colour / emissive maps (defaults 'albedo' / none). */
  albedo?: string;
  emissiveMap?: 'emissive' | 'albedo';
  metalMap?: boolean;
  /** Ignores uvScale (screen-space / untextured / tiny trims): a single shared instance. */
  fixed?: boolean;
  /** Tier-dependent scalar parameters (applied on creation and on every tier change). */
  params?: (tier: Tier) => THREE.MeshPhysicalMaterialParameters;
  macro?: Omit<MacroParams, 'metresPerUv'>;
  /** Non-PBR materials (built once, unaffected by tiers apart from their own logic). */
  custom?: () => THREE.Material;
}

const V2 = (x: number): THREE.Vector2 => new THREE.Vector2(x, x);

const SPECS: Record<MaterialName, MaterialSpec> = {
  carpet: {
    tile: G.CARPET_TILE_M,
    set: 'carpet',
    params: (t) => ({
      color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1),
      sheen: t.physical ? 0.5 : 0, sheenRoughness: 0.55, sheenColor: new THREE.Color('#8f9fb3'),
    }),
    macro: { albedo: 0.11, rough: 0.04, grime: 0.45 },
  },
  carpetDark: {
    tile: G.CARPET_TILE_M,
    set: 'carpet',
    albedo: 'albedoDark',
    params: (t) => ({
      color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1),
      sheen: t.physical ? 0.5 : 0, sheenRoughness: 0.55, sheenColor: new THREE.Color('#4f5b6b'),
    }),
    macro: { albedo: 0.1, rough: 0.04, grime: 0.35 },
  },
  wall: {
    tile: G.WALL_TILE_M,
    set: 'paint',
    params: () => ({ color: '#efe8dc', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.045, rough: 0.12 },
  },
  wallAccent: {
    tile: G.WALL_TILE_M,
    set: 'paint',
    params: () => ({ color: '#5fa39d', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.05, rough: 0.12 },
  },
  ceiling: {
    tile: G.CEILING_TILE_M,
    set: 'ceiling',
    emissiveMap: 'emissive',
    // Downward faces only get the hemisphere's warm ground fill, which reads muddy taupe; real office
    // ceilings are lit by bounce light. A gentle self-lift (texture-modulated) keeps them bright white.
    params: () => ({
      color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1),
      emissive: new THREE.Color('#fffaf2'), emissiveIntensity: 0.32,
    }),
    macro: { albedo: 0.035, rough: 0 },
  },
  concrete: {
    tile: G.CONCRETE_TILE_M,
    set: 'concrete',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.14, rough: 0.12, grime: 0.55 },
  },
  tile: {
    tile: G.TILE_TILE_M,
    set: 'tile',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.03, rough: 0.35, grime: 0.3 },
  },
  wood: {
    tile: G.WOOD_TILE_M,
    set: 'wood',
    // lacquered oak: a clear coat over a satin base (standard tiers fake it with a glossier base)
    params: (t) => ({
      color: '#ffffff', roughness: t.physical ? 1 : 0.8, metalness: 0, normalScale: V2(1),
      clearcoat: t.physical ? 0.55 : 0, clearcoatRoughness: 0.14,
    }),
    macro: { albedo: 0.07, rough: 0.1 },
  },
  metal: {
    tile: G.METAL_TILE_M,
    set: 'metal',
    metalMap: true,
    params: (t) => ({
      color: '#ffffff', roughness: 1, metalness: 1, normalScale: V2(1),
      anisotropy: t.physical ? 0.55 : 0, anisotropyRotation: 0,
    }),
    macro: { albedo: 0.05, rough: 0.2 },
  },
  trim: {
    tile: G.WALL_TILE_M,
    set: 'paint',
    fixed: true,
    params: () => ({ color: '#39404a', roughness: 0.7, metalness: 0, normalScale: V2(0.7) }),
  },
  glass: {
    tile: 1,
    fixed: true,
    custom: () => makeGlass(),
  },
  hazard: {
    tile: G.HAZARD_TILE_M,
    set: 'hazard',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.06, rough: 0.1, grime: 0.3 },
  },
  whiteboard: {
    tile: G.WHITEBOARD_TILE_M,
    set: 'whiteboard',
    params: (t) => ({
      color: '#ffffff', roughness: t.physical ? 2.2 : 1.2, metalness: 0, normalScale: V2(1),
      clearcoat: t.physical ? 1 : 0, clearcoatRoughness: 0.035,
    }),
  },
  cork: {
    tile: G.CORK_TILE_M,
    set: 'cork',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.05, rough: 0 },
  },
  cardboard: {
    tile: G.CARDBOARD_TILE_M,
    set: 'cardboard',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.06, rough: 0.05 },
  },
  skyWindow: {
    tile: 1,
    fixed: true,
    custom: () => makeSkyWindow(),
  },
  void: {
    tile: 1,
    fixed: true,
    custom: () => new THREE.MeshBasicMaterial({ color: '#050608', fog: false }),
  },
  lightPanel: {
    tile: G.LIGHTPANEL_TILE_M,
    set: 'lightPanel',
    emissiveMap: 'emissive',
    // bright enough to bloom in the HDR pipeline (≈4× diffuse white at the centre of the lens)
    params: () => ({
      color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1),
      emissive: new THREE.Color('#fff3df'), emissiveIntensity: 4.2,
    }),
  },
  blueprint: {
    tile: G.BLUEPRINT_TILE_M,
    set: 'blueprint',
    emissiveMap: 'albedo',
    params: () => ({
      color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1),
      emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35,
    }),
  },
  grass: {
    tile: G.GRASS_TILE_M,
    set: 'grass',
    params: () => ({ color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1) }),
    macro: { albedo: 0.14, rough: 0.05 },
  },
};

/** Natural texture density of each material in repeats per metre (what uvScale overrides). */
export function defaultUvScale(name: MaterialName): number {
  return 1 / SPECS[name].tile;
}

/**
 * Whether solids made of this material should cast sun shadows. Ceilings, light panels, windows,
 * glass and void must NOT (the sun would otherwise shadow entire rooms / glass would look opaque).
 */
export function materialCastsShadow(name: MaterialName): boolean {
  return !(name === 'ceiling' || name === 'lightPanel' || name === 'skyWindow' || name === 'glass' || name === 'void');
}

// ───────────────────────────── caches ─────────────────────────────
interface Entry {
  name: MaterialName;
  uvScale: number | undefined;
  mat: THREE.Material;
  /** Per-material repeat clones of the base textures (share the base's GPU upload). */
  clones: THREE.Texture[];
}

const materialCache = new Map<string, Entry>();

const MAP_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const;

/** (Re)bind textures and tier-dependent parameters of a cached PBR material. */
function configure(e: Entry, tier: Tier): void {
  const spec = SPECS[e.name];
  const m = e.mat as THREE.MeshPhysicalMaterial;
  for (const c of e.clones) c.dispose();
  e.clones = [];
  if (spec.set) {
    const tx = setTextures(spec.set, tier);
    const repeat = e.uvScale !== undefined ? 1 : 1 / spec.tile;
    const clone = (t: THREE.Texture | undefined): THREE.Texture | null => {
      if (!t) return null;
      const c = t.clone();
      c.repeat.set(repeat, repeat);
      markShared(c);
      e.clones.push(c);
      return c;
    };
    const map = clone(tx[spec.albedo ?? 'albedo']);
    const orm = clone(tx.orm);
    m.map = map;
    m.normalMap = clone(tx.normal);
    m.roughnessMap = orm;
    m.aoMap = orm;
    m.metalnessMap = spec.metalMap ? orm : null;
    m.emissiveMap = spec.emissiveMap === 'albedo' ? map : spec.emissiveMap ? clone(tx[spec.emissiveMap]) : null;
  }
  if (spec.params) m.setValues(spec.params(tier));
  m.defines = m.defines ?? {};
  if (tier.macro && spec.macro) m.defines.SC_MACRO = '';
  else delete m.defines.SC_MACRO;
  m.needsUpdate = true;
}

function createEntry(name: MaterialName, uvScale: number | undefined): Entry {
  const spec = SPECS[name];
  const tier = TIERS[quality];
  if (spec.custom) return { name, uvScale, mat: spec.custom(), clones: [] };
  const mat = new THREE.MeshPhysicalMaterial();
  const e: Entry = { name, uvScale, mat, clones: [] };
  if (spec.macro) applyMacro(mat, { ...spec.macro, metresPerUv: uvScale !== undefined ? 1 / uvScale : 1 });
  configure(e, tier);
  return e;
}

/**
 * Cached world material. Pass a SolidDef's `uvScale` here AND to applyBoxUVs (see header).
 * Returned instances are SHARED (userData.shared) — clone before mutating.
 */
export function getMaterial(name: MaterialName, opts?: { uvScale?: number }): THREE.Material {
  const spec = SPECS[name] ?? SPECS.wall;
  if (!SPECS[name]) name = 'wall';
  const uv = spec.fixed ? undefined : opts?.uvScale;
  const key = spec.fixed ? name : `${name}|${uv === undefined ? 'd' : uv.toFixed(4)}`;
  const hit = materialCache.get(key);
  if (hit) return hit.mat;
  const e = createEntry(name, uv);
  const mat = e.mat;
  mat.name = `sc:${name}`;
  if (name === 'ceiling' || name === 'lightPanel') makeShadowProof(mat as THREE.MeshStandardMaterial);
  markShared(mat);
  materialCache.set(key, e);
  return mat;
}

/**
 * Select the texture resolution / shading features of every world material (see header). Cached
 * materials are updated in place; textures of the previous tier are released (CPU + GPU).
 * Call before building a level; also safe mid-level (the visible materials regenerate at once).
 */
export function setMaterialQuality(q: Quality): void {
  if (!TIERS[q] || q === quality) return;
  quality = q;
  const tier = TIERS[q];
  const keep = new Set<string>();
  for (const s of Object.keys(SETS) as SetName[]) keep.add(`${s}@${setSize(s, tier)}.`);
  for (const e of materialCache.values()) if (!SPECS[e.name].custom) configure(e, tier);
  for (const [k, t] of [...baseTex]) {
    const prefix = k.slice(0, k.indexOf('.') + 1);
    if (!keep.has(prefix)) {
      t.dispose();
      baseTex.delete(k);
    }
  }
}

export function getMaterialQuality(): Quality {
  return quality;
}

// ───────────────────────────── shadow-proof materials ─────────────────────────────
let grey40: THREE.DataTexture | null = null;

/**
 * Make a material invisible to shadow maps while rendering normally: three's shadow depth material
 * copies alphaMap + alphaTest but NOT opacity, and opaque materials output alpha = 1. So with
 * alphaMap = 0.4, opacity = 2, alphaTest = 0.5 the main pass keeps every fragment (0.8 ≥ 0.5) while
 * the depth pass discards them all (0.4 < 0.5). Used for ceilings so the key light never blacks out
 * a whole room even if a caller sets castShadow on a merged ceiling mesh. (Verified on three r187.)
 */
function makeShadowProof(m: THREE.MeshStandardMaterial): void {
  if (!grey40) {
    grey40 = new THREE.DataTexture(new Uint8Array([102, 102, 102, 255]), 1, 1);
    grey40.needsUpdate = true;
    markShared(grey40);
  }
  m.alphaMap = grey40;
  m.opacity = 2;
  m.alphaTest = 0.5;
  m.transparent = false;
}

/** Build (and upload lazily) the given materials ahead of time, e.g. during a loading screen. */
export function preloadMaterials(names?: MaterialName[]): void {
  for (const n of names ?? (Object.keys(SPECS) as MaterialName[])) getMaterial(n);
}

/**
 * Generate the texture sets of `names` (default: every material) in parallel on worker threads —
 * call it behind a loading screen (boot, level load). Main thread stays responsive; falls back to
 * main-thread generation (yielding between sets) where workers are unavailable. Afterwards
 * getMaterial() for those names is instant. `onProgress(done, total)` counts texture sets.
 */
export async function preloadMaterialsAsync(names?: MaterialName[], onProgress?: (done: number, total: number) => void): Promise<void> {
  const list = names ?? (Object.keys(SPECS) as MaterialName[]);
  const tier = TIERS[quality];
  const q0 = quality;
  const sets = [...new Set(list.map((n) => SPECS[n]?.set).filter((s): s is SetName => !!s))].filter((s) => !cachedSet(s, setSize(s, tier)));
  let done = 0;
  onProgress?.(0, sets.length);
  // biggest first so the pool stays busy
  sets.sort((a, b) => setSize(b, tier) - setSize(a, tier));
  await Promise.all(
    sets.map(async (set) => {
      const size = setSize(set, tier);
      try {
        const r = await generateOnWorker(set, size);
        if (quality === q0 && !cachedSet(set, size)) {
          adoptImages(set, size, r.images, tier);
          genStats.set(`${set}@${size}`, Math.round(r.ms));
        }
      } catch {
        // no workers: generate here, one set per macrotask
        await new Promise<void>((res) => setTimeout(res, 0));
        if (quality === q0) setTextures(set, tier);
      }
      onProgress?.(++done, sets.length);
    }),
  );
  for (const n of list) getMaterial(n);
}

/** Materials every level uses through its elements / auto-detail (doors, plates, exits, trims…). */
const ALWAYS: readonly MaterialName[] = ['metal', 'hazard', 'trim', 'lightPanel', 'wall', 'wood', 'ceiling', 'carpet'];

/**
 * The world materials a level will request (its solids + the ones elements always use) — e.g.
 * `await preloadMaterialsAsync(levelMaterials(def))` before `game.load(def)` makes the load itself
 * generation-free.
 */
export function levelMaterials(def: Pick<LevelDef, 'solids'>): MaterialName[] {
  const set = new Set<MaterialName>(ALWAYS);
  for (const s of def.solids) if (SPECS[s.material]) set.add(s.material);
  return [...set];
}

/** Upload every cached material's textures to the GPU now (avoids first-frame hitches). */
export function uploadMaterialTextures(renderer: THREE.WebGLRenderer): void {
  for (const t of baseTex.values()) renderer.initTexture(t);
}

/** Diagnostics: generated texture sets, their CPU generation time and GPU bytes. */
export function materialStats(): { quality: Quality; textures: number; bytes: number; genMs: Record<string, number> } {
  let bytes = 0;
  for (const t of baseTex.values()) bytes += textureBytes(t);
  return { quality, textures: baseTex.size, bytes, genMs: Object.fromEntries(genStats) };
}

// ───────────────────────────── box UVs ─────────────────────────────
const _bbSize = new THREE.Vector3();

/**
 * Rewrite a box's UVs so 1 UV unit = 1 metre × uvScale on every face, oriented so textures read
 * upright from outside. Works for any geometry by box-projecting along each vertex normal.
 * Geometry may be built at full size (BoxGeometry(...size)) or unit-sized and scaled by the mesh;
 * positions are rescaled to `size` either way.
 *
 * `worldCentre` (optional, extension): pass the box's world-space centre (unrotated boxes) to make
 * UVs world-aligned, so adjacent floor/wall boxes continue each other's tile pattern seamlessly.
 * Without it, the pattern starts at the box's min corner.
 */
export function applyBoxUVs(geo: THREE.BufferGeometry, size: Vec3, uvScale = 1, worldCentre?: Vec3): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  bb.getSize(_bbSize);
  const kx = _bbSize.x > 1e-9 ? size[0] / _bbSize.x : 1;
  const ky = _bbSize.y > 1e-9 ? size[1] / _bbSize.y : 1;
  const kz = _bbSize.z > 1e-9 ? size[2] / _bbSize.z : 1;
  // origin of the metric frame: min corner (local) or world-aligned
  const ox = worldCentre ? worldCentre[0] - size[0] / 2 : 0;
  const oy = worldCentre ? worldCentre[1] - size[1] / 2 : 0;
  const oz = worldCentre ? worldCentre[2] - size[2] / 2 : 0;
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv || uv.count !== pos.count || uv.itemSize !== 2) {
    uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  const s = uvScale;
  for (let i = 0; i < pos.count; i++) {
    const X = (pos.getX(i) - bb.min.x) * kx + ox;
    const Y = (pos.getY(i) - bb.min.y) * ky + oy;
    const Z = (pos.getZ(i) - bb.min.z) * kz + oz;
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = nx > 0 ? -Z : Z;
      v = Y;
    } else if (ay >= az) {
      u = X;
      v = ny > 0 ? -Z : Z;
    } else {
      u = nz > 0 ? X : -X;
      v = Y;
    }
    uv.setXY(i, u * s, v * s);
  }
  uv.needsUpdate = true;
}

// ───────────────────────────── glass ─────────────────────────────
/**
 * Thin architectural glass: a clear, faintly green-blue dielectric (ior 1.5, near-mirror finish).
 * Reflections (sun glint, environment) keep full strength while only the body tint is attenuated by
 * opacity: the shader folds the specular term into a "specular-weighted" alpha, so ordinary alpha
 * blending composites `tint·a + reflection + behind·(1 − a')` — correct with in-shader tone mapping
 * (low tier) and in the linear HDR pipeline alike. Panes get more opaque toward grazing angles
 * (Fresnel) with a faint cool rim, so the player always sees the glass is there. No transmission
 * pass (cheap on every tier).
 */
function makeGlass(): THREE.Material {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#d3ecee',
    roughness: 0.035,
    metalness: 0,
    ior: 1.5,
    specularIntensity: 1,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
  });
  addPatch(m, 'glass', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
        `float scNV = saturate( abs( dot( normalize( vViewPosition ), normal ) ) );
	float scFres = pow( 1.0 - scNV, 4.0 );
	float scA = clamp( diffuseColor.a + scFres * 0.5, 0.0, 0.9 );
	vec3 scSpec = totalSpecular * ( 1.0 + scFres * 1.5 ) + vec3( 0.55, 0.72, 0.78 ) * scFres * 0.16;
	vec3 scPre = totalDiffuse * scA + scSpec + totalEmissiveRadiance;
	float scA2 = clamp( max( scA, dot( scSpec, vec3( 0.2126, 0.7152, 0.0722 ) ) ), scA, 0.96 );
	vec3 outgoingLight = scPre / scA2;`,
      )
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4( outgoingLight, scA2 );');
  });
  return m;
}
