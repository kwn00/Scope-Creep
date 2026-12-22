/**
 * The offline-built texture sets (tools/textures → public/gfx/tex): which exist, which are in memory, and
 * their textures per quality tier. A set is `<name>.albedo | normal | orm .ktx2` plus a row of numbers in
 * tools/textures/sets.json (metres per tile, normal gain, roughness and occlusion ranges).
 *
 * Nothing here throws: a set that is not in the manifest, or fails to load, reports 'missing' and its
 * materials keep the procedural maps.
 */
import * as THREE from 'three';
import { hasAsset, loadKtx2, loadManifest } from '../../assets';
import table from '../../../tools/textures/sets.json';

export type SetId = keyof typeof table;

export interface SetInfo {
  /** Metres covered by one repeat (u, v). */
  metres: [number, number];
  size: [number, number];
  /** Mean linear colour. */
  mean: [number, number, number];
  /** Colour map: differences to the mean hue are stored times this. */
  chroma: number;
  /** Stored normal = xy × gain. */
  gain: number;
  /** Roughness = lo + span · texel. */
  rough: [number, number];
  /** Range of the second channel of the roughness map, null when it is constant 1. */
  ao: [number, number] | null;
  /** What that channel holds: ambient occlusion, or a tone that multiplies the material colour. */
  occ: 'ao' | 'tone';
  maps: Array<'albedo' | 'normal' | 'orm'>;
  metal: number;
  bytes: number;
}

export interface SetTextures {
  albedo: THREE.Texture | null;
  normal: THREE.Texture | null;
  orm: THREE.Texture | null;
}

const TABLE = table as unknown as Record<string, Partial<SetInfo>>;

export function setInfo(id: SetId): SetInfo {
  const t = TABLE[id] ?? {};
  return {
    metres: t.metres ?? [1, 1], size: t.size ?? [1024, 1024], mean: t.mean ?? [0.5, 0.5, 0.5], chroma: t.chroma ?? 1, gain: t.gain ?? 1, rough: t.rough ?? [0.6, 0],
    ao: t.ao ?? null, occ: t.occ ?? 'ao', maps: t.maps ?? [], metal: t.metal ?? 0, bytes: t.bytes ?? 0,
  };
}

export const SET_IDS = Object.keys(TABLE) as SetId[];
const file = (id: SetId, map: string): string => `tex/${id}.${map}.ktx2`;

interface Loaded {
  /** As decoded; never uploaded itself, the per-tier textures below share its mip data. */
  source: Record<'albedo' | 'normal' | 'orm', THREE.CompressedTexture | null>;
  /** Textures without the first `drop` mips. */
  byDrop: Map<number, SetTextures>;
}

const loaded = new Map<SetId, Loaded>();
const pending = new Map<SetId, Promise<boolean>>();
const missing = new Set<SetId>();
const listeners = new Set<(id: SetId) => void>();

/** Called when a set becomes usable, or turns out to be missing: owners rebind their materials. */
export function onSetChange(fn: (id: SetId) => void): void {
  listeners.add(fn);
}

export type SetState = 'ready' | 'loading' | 'missing';

/** State of a set. 'loading' = its files are part of this build but not in memory (yet): no fallback needed. */
export function setState(id: SetId): SetState {
  if (loaded.has(id)) return 'ready';
  return missing.has(id) || !available(id) ? 'missing' : 'loading';
}

/** Are all files of the set in the manifest? (False until the manifest is loaded.) */
export function available(id: SetId): boolean {
  const maps = setInfo(id).maps;
  return maps.length > 0 && maps.every((m) => hasAsset(file(id, m)));
}

/** Load a set; resolves to whether it is usable. Never rejects. */
export function requestSet(id: SetId): Promise<boolean> {
  if (loaded.has(id)) return Promise.resolve(true);
  let p = pending.get(id);
  if (!p) {
    p = (async () => {
      await loadManifest();
      let ok = false;
      if (available(id) && !missing.has(id)) {
        const maps = setInfo(id).maps;
        const tex = await Promise.all(maps.map((m) => loadKtx2(file(id, m))));
        if (tex.every((t) => t !== null)) {
          const source: Loaded['source'] = { albedo: null, normal: null, orm: null };
          maps.forEach((m, i) => (source[m] = tex[i]));
          loaded.set(id, { source, byDrop: new Map() });
          ok = true;
        }
      }
      if (!ok) missing.add(id);
      pending.delete(id);
      for (const fn of listeners) fn(id);
      return ok;
    })();
    pending.set(id, p);
  }
  return p;
}

let anisotropy = 8;
/** Leading mips dropped for a map of `size` texels (tier 'low' halves everything above 512). */
let maxSize = 4096;

/** Filtering and size limit of the current tier. Textures of another size are released. */
export function setTextureTier(aniso: number, max: number): void {
  anisotropy = aniso;
  if (max !== maxSize) {
    maxSize = max;
    for (const l of loaded.values()) {
      for (const t of l.byDrop.values()) for (const x of [t.albedo, t.normal, t.orm]) x?.dispose();
      l.byDrop.clear();
    }
  }
  for (const l of loaded.values()) for (const t of l.byDrop.values()) for (const x of [t.albedo, t.normal, t.orm]) if (x) x.anisotropy = aniso;
}

/** Base textures of a loaded set for the current tier (repeat wrapped, shared), or null. */
export function setTextures(id: SetId): SetTextures | null {
  const l = loaded.get(id);
  if (!l) return null;
  const size = Math.max(...setInfo(id).size);
  let drop = 0;
  while (size >> drop > maxSize) drop++;
  let t = l.byDrop.get(drop);
  if (!t) {
    const derive = (src: THREE.CompressedTexture | null, map: string): THREE.Texture | null => {
      if (!src) return null;
      const mips = src.mipmaps as THREE.CompressedTextureMipmap[];
      // the roughness map is often half size already: never go below 256
      let d = drop;
      while (d > 0 && mips[0].width >> d < 256) d--;
      const m = mips.slice(Math.min(d, mips.length - 1));
      const x = new THREE.CompressedTexture(m, m[0].width, m[0].height, src.format, src.type);
      x.colorSpace = map === 'albedo' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      x.wrapS = x.wrapT = THREE.RepeatWrapping;
      x.minFilter = m.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      x.magFilter = THREE.LinearFilter;
      x.generateMipmaps = false;
      x.anisotropy = anisotropy;
      x.name = `tex:${id}.${map}`;
      x.userData.shared = true;
      x.needsUpdate = true;
      return x;
    };
    t = { albedo: derive(l.source.albedo, 'albedo'), normal: derive(l.source.normal, 'normal'), orm: derive(l.source.orm, 'orm') };
    l.byDrop.set(drop, t);
  }
  return t;
}

/** Every texture of the current tier that is in memory (for uploads ahead of time and statistics). */
export function* residentTextures(): Generator<THREE.CompressedTexture> {
  for (const l of loaded.values()) for (const t of l.byDrop.values()) for (const x of [t.albedo, t.normal, t.orm]) if (x) yield x as THREE.CompressedTexture;
}

/** Forget everything (tests). */
export function resetLibrary(): void {
  loaded.clear();
  pending.clear();
  missing.clear();
}
