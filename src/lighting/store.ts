/**
 * Baked light of the levels: download, decode (worker, else main thread) and GPU textures. The last few
 * levels stay in memory, so a restart or a step back costs nothing. A level without a file, or with a
 * broken one, simply has no bake.
 */
import * as THREE from 'three';
import { assetUrl, hasAsset, loadBinary, registerPreloader } from '../assets';
import { decodeScb, type ScbData } from './codec';

const KEEP = 3;

/** Decoded bake with its textures (created on first use, uploaded by three when first rendered). */
export class Bake {
  readonly data: ScbData;
  private tex: { lm0: THREE.DataTexture; lm1: THREE.DataTexture; vol0: THREE.Data3DTexture; vol1: THREE.Data3DTexture } | null = null;

  constructor(data: ScbData) {
    this.data = data;
  }

  get textures(): NonNullable<Bake['tex']> {
    if (this.tex) return this.tex;
    const { width, height } = this.data.header.lightmap;
    const [nx, ny, nz] = this.data.header.volume.dims;
    const setup = <T extends THREE.Texture>(t: T, name: string): T => {
      t.name = name;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.generateMipmaps = false;
      t.colorSpace = THREE.NoColorSpace;
      t.unpackAlignment = 4;
      t.needsUpdate = true;
      return t;
    };
    const hdr = (d: Uint32Array): Uint32Array<ArrayBuffer> => d as Uint32Array<ArrayBuffer>;
    const lm0 = setup(new THREE.DataTexture(hdr(this.data.lm0), width, height, THREE.RGBFormat, THREE.UnsignedInt5999Type), 'sc:lightmap');
    const lm1 = setup(new THREE.DataTexture(this.data.lm1 as Uint8Array<ArrayBuffer>, width, height), 'sc:lightmapDir');
    const vol0 = setup(new THREE.Data3DTexture(hdr(this.data.vol0), nx, ny, nz), 'sc:lightVolume');
    vol0.format = THREE.RGBFormat;
    vol0.type = THREE.UnsignedInt5999Type;
    const vol1 = setup(new THREE.Data3DTexture(this.data.vol1 as Uint8Array<ArrayBuffer>, nx, ny, nz), 'sc:lightVolumeDir');
    vol0.wrapR = vol1.wrapR = THREE.ClampToEdgeWrapping;
    return (this.tex = { lm0, lm1, vol0, vol1 });
  }

  dispose(): void {
    if (!this.tex) return;
    for (const t of Object.values(this.tex)) t.dispose();
    this.tex = null;
  }
}

const cache = new Map<string, Bake>(); // most recently used last
const pending = new Map<string, Promise<void>>();
/** Files that failed: do not try again on every restart. */
const failed = new Set<string>();

const pathOf = (levelId: string): string => `bake/${levelId}.scb`;

/** The bake of a level if it is in memory. */
export function bakeOf(levelId: string): Bake | null {
  const b = cache.get(levelId);
  if (!b) return null;
  cache.delete(levelId);
  cache.set(levelId, b);
  return b;
}

function put(levelId: string, b: Bake): void {
  cache.set(levelId, b);
  while (cache.size > KEEP) {
    const [id, old] = cache.entries().next().value as [string, Bake];
    cache.delete(id);
    // a texture that is still shown is simply uploaded again
    old.dispose();
  }
}

/** Load a level's bake into memory. Never rejects. */
export function loadBake(levelId: string): Promise<void> {
  if (cache.has(levelId) || failed.has(levelId) || !hasAsset(pathOf(levelId))) return Promise.resolve();
  let p = pending.get(levelId);
  if (!p) {
    p = (async () => {
      const file = await loadBinary(pathOf(levelId));
      if (!file) return;
      try {
        put(levelId, new Bake(await decode(file)));
      } catch (err) {
        failed.add(levelId);
        console.warn(`[lighting] ${assetUrl(pathOf(levelId))} cannot be decoded, using dynamic lights`, err);
      }
    })().finally(() => pending.delete(levelId));
    pending.set(levelId, p);
  }
  return p;
}

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { resolve(d: ScbData): void; reject(e: unknown): void }>();

function decode(file: ArrayBuffer): Promise<ScbData> {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; data?: ScbData; error?: string }>) => {
        const w = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.data) w?.resolve(e.data.data);
        else w?.reject(new Error(e.data.error ?? 'decode failed'));
      };
      worker.onerror = () => {
        worker = null;
        for (const w of waiting.values()) w.reject(new Error('worker failed'));
        waiting.clear();
      };
    } catch {
      worker = null;
    }
  }
  if (!worker) return Promise.resolve().then(() => decodeScb(new Uint8Array(file)));
  const w = worker;
  return new Promise<ScbData>((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, file }); // copied, so the fallback below still has it
  }).catch(() => decodeScb(new Uint8Array(file)));
}

registerPreloader('lighting', (def) => loadBake(def.id));
