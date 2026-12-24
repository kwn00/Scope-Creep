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
/** We know what this build has (or that it has no list). */
let listed = false;

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Pauses before the second and the third try of a download (ms). */
const AGAIN = [400, 1500];

/** Load the version manifest. Once; only when the network failed the next one who asks tries again. Never rejects. */
export function loadManifest(): Promise<void> {
  return (manifestPromise ??= (async () => {
    for (let i = 0; ; i++) {
      try {
        const res = await fetch('/gfx/manifest.json', { cache: 'no-cache' });
        if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
        // anything else: not generated yet (development), unversioned URLs still work
        if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) manifest = (await res.json()) as Record<string, string>;
        listed = true;
        return;
      } catch (err) {
        if (i < AGAIN.length) {
          await pause(AGAIN[i]);
          continue;
        }
        console.warn('[assets] no list of files, using the fallbacks', err);
        manifestPromise = null;
        return;
      }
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
  const loader = ktx2;
  if (!loader || !hasAsset(path)) return null;
  const file = await counted(path);
  if (!file) return null;
  try {
    const t = await new Promise<THREE.Texture>((resolve, reject) => loader.parse(file, resolve, reject));
    t.name = path;
    return t as THREE.CompressedTexture;
  } catch (err) {
    console.warn(`[assets] ${path} cannot be decoded, using the fallback`, err);
    return null;
  }
}

export async function loadGltf(path: string): Promise<GLTF | null> {
  if (!gltf || !hasAsset(path)) return null;
  const file = await counted(path);
  if (!file) return null;
  try {
    return await gltf.parseAsync(file, '/gfx/');
  } catch (err) {
    console.warn(`[assets] ${path} cannot be decoded, using the fallback`, err);
    return null;
  }
}

/** Downloads that the loading bar counts one by one (Game.prepare listens to three's manager). */
async function counted(path: string): Promise<ArrayBuffer | null> {
  const m = THREE.DefaultLoadingManager;
  m.itemStart(path);
  try {
    return await loadBinary(path);
  } finally {
    m.itemEnd(path);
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

/** Files the network did not deliver. Nothing is wrong with them: whoever remembers failures must not remember these. */
const undelivered = new Set<string>();
export const wasUndelivered = (path: string): boolean => undelivered.has(path) || !listed;

async function fetchBinary(path: string): Promise<ArrayBuffer | null> {
  if (!hasAsset(path)) return null;
  try {
    let file = await download(path, 'default');
    if (CHECKED.test(path) && !(await isRight(path, file))) {
      // Hosting ignores the version in the address. An old copy of ours may be stored under it, or the site has been
      // updated while this page was open: then even a fresh download is another file than the one this page was made for.
      file = await download(path, 'reload');
      if (!(await isRight(path, file))) outdated = true;
    }
    undelivered.delete(path);
    return file;
  } catch (err) {
    undelivered.add(path);
    console.warn(`[assets] ${path} failed to load, using the fallback`, err);
    return null;
  }
}

/** One file, with a second and a third try when the network stumbles. */
async function download(path: string, cache: RequestCache): Promise<ArrayBuffer> {
  for (let i = 0; ; i++) {
    let gone = false;
    try {
      const res = await fetch(assetUrl(path), { cache });
      if (res.ok) return await res.arrayBuffer();
      gone = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (gone || i >= AGAIN.length) throw err;
      await pause(AGAIN[i]);
    }
  }
}

/** Belong together with the code of this page: light and models of the levels. Textures fit any version. */
const CHECKED = /^(bake|decor)\//;
let outdated = false;
/** The site was updated since this page was opened: its files no longer fit, a reload gets the new version. */
export const pageOutdated = (): boolean => outdated;

/** Is this the file that the manifest means? (First ten digits of its SHA-256; true where the browser cannot tell.) */
async function isRight(path: string, file: ArrayBuffer): Promise<boolean> {
  const want = manifest[path];
  if (!want || !globalThis.crypto?.subtle) return true;
  const [a, b] = new Uint8Array(file, 0, Math.min(2, file.byteLength));
  if (path.endsWith('.gz') && !(a === 0x1f && b === 0x8b)) return true; // unpacked on its way here by server or browser
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
  return Array.from(d.subarray(0, 5), (b) => b.toString(16).padStart(2, '0')).join('') === want;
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
