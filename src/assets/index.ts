/**
 * Offline-built graphics assets (docs/GRAPHICS.md §2): URLs, shared loaders and the per-level
 * preloader registry. Nothing here ever rejects a level load: a failed file is logged once and its
 * owner stays on its procedural fallback.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { LevelDef, Quality } from '../types';

/** `path → content hash`, written by scripts/gfx/manifest.mjs. Empty until loaded (or in dev). */
let manifest: Record<string, string> = {};
let manifestPromise: Promise<void> | null = null;

/** Load the version manifest once. Never rejects. */
export function loadManifest(): Promise<void> {
  return (manifestPromise ??= (async () => {
    try {
      const res = await fetch('/gfx/manifest.json', { cache: 'no-cache' });
      if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) manifest = (await res.json()) as Record<string, string>;
    } catch {
      /* offline / not generated yet: unversioned URLs still work */
    }
  })());
}

/** Is this file part of the build? (Avoids 404 noise for optional files.) */
export function hasAsset(path: string): boolean {
  return Object.prototype.hasOwnProperty.call(manifest, path);
}

/** Versioned URL of a file under public/gfx (`path` is relative to it, e.g. 'tex/oak.albedo.ktx2'). */
export function assetUrl(path: string): string {
  const v = manifest[path];
  return v ? `/gfx/${path}?v=${v}` : `/gfx/${path}`;
}

// ───────────────────────────── loaders ─────────────────────────────

let ktx2: KTX2Loader | null = null;
let gltf: GLTFLoader | null = null;

/** Call once per renderer, before loading textures (picks the GPU's compressed format). */
export function initLoaders(renderer: THREE.WebGLRenderer): void {
  if (ktx2) return;
  ktx2 = new KTX2Loader().setTranscoderPath('/gfx/basis/').detectSupport(renderer);
  gltf = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
}

/** Load a KTX2 texture, or null when it is missing / unsupported. */
export async function loadKtx2(path: string): Promise<THREE.CompressedTexture | null> {
  if (!ktx2 || !hasAsset(path)) return null;
  try {
    const t = await ktx2.loadAsync(assetUrl(path));
    t.name = path;
    return t as THREE.CompressedTexture;
  } catch (err) {
    console.warn(`[assets] ${path} failed to load, using the fallback`, err);
    return null;
  }
}

export async function loadGltf(path: string): Promise<GLTF | null> {
  if (!gltf || !hasAsset(path)) return null;
  try {
    return await gltf.loadAsync(assetUrl(path));
  } catch (err) {
    console.warn(`[assets] ${path} failed to load, using the fallback`, err);
    return null;
  }
}

export function loadBinary(path: string): Promise<ArrayBuffer | null> {
  // who asks while it is on its way gets the same file (decor: its models and the list of its materials)
  let p = flying.get(path);
  if (!p) {
    p = fetchBinary(path).finally(() => flying.delete(path));
    flying.set(path, p);
  }
  return p;
}

const flying = new Map<string, Promise<ArrayBuffer | null>>();

async function fetchBinary(path: string): Promise<ArrayBuffer | null> {
  if (!hasAsset(path)) return null;
  try {
    const res = await fetch(assetUrl(path));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.arrayBuffer();
  } catch (err) {
    console.warn(`[assets] ${path} failed to load, using the fallback`, err);
    return null;
  }
}

// ───────────────────────────── per-level preloaders ─────────────────────────────

export type Preloader = (def: LevelDef, quality: Quality) => Promise<void>;

const preloaders = new Map<string, Preloader>();

/** Register what a module needs before `Game.load(def)` runs. Registering a name again replaces it. */
export function registerPreloader(name: string, fn: Preloader): void {
  preloaders.set(name, fn);
}

/** Run every preloader for a level. Resolves when all are done or have fallen back; never rejects. */
export async function prepareLevelAssets(def: LevelDef, quality: Quality, onProgress?: (f: number) => void): Promise<void> {
  await loadManifest();
  let done = 0;
  const total = preloaders.size;
  await Promise.all(
    [...preloaders].map(async ([name, fn]) => {
      try {
        await fn(def, quality);
      } catch (err) {
        console.warn(`[assets] preloader "${name}" failed`, err);
      }
      onProgress?.(total ? ++done / total : 1);
    }),
  );
}
