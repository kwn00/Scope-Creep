/**
 * Art module — procedural materials, props, signs and lighting for Scope Creep.
 * Contract: docs/SPEC.md "Art exports". Everything is procedural (canvas textures + primitives).
 */
import * as THREE from 'three';

import type { PropKind, Quality } from '../types';
import { PROP_CATALOG } from '../catalog';
import { setArtQuality, warmArtCaches } from './geom';
import { preloadMaterialsAsync, setMaterialQuality } from './materials';
import { warmPropTemplates } from './props';
import { preloadDecorMaterials, setDecorQuality } from './decor';
import { driftSteps } from './pbr/surface';
import { runInSlices, type Steps } from '../render/slices';

export {
  applyBoxUVs, defaultUvScale, getMaterial, getMaterialQuality, levelMaterials, levelTextureSets, materialCastsShadow, materialStats,
  preloadMaterials, preloadMaterialsAsync, setMaterialQuality,
  collectFinishes, faceFinish, finishMaterial, finishTextureSets, releaseTextures,
} from './materials';
export { setTextureLodBias } from './pbr/surface';
export { buildPropMesh, warmPropTemplates } from './props';
export { makeSign } from './signs';
export { setupEnvironment } from './environment';
export type { EnvironmentHandle } from './environment';
export { artQuality, setArtQuality, warmArtCaches } from './geom';
export { preloadDecorMaterials, setDecorQuality } from './decor';

/**
 * Select the graphics tier of every art module at once: world materials (texture sizes / shading
 * lobes, updated in place), props / elements / signs and decor templates (used by everything built
 * from now on). Call before a level is built and again on a settings change.
 */
export function setArtTier(q: Quality): void {
  setArtQuality(q);
  setDecorQuality(q);
  setMaterialQuality(q);
}

const nextTask = (): Promise<void> => new Promise((res) => setTimeout(res, 0));

/**
 * One-time art warm-up behind the boot loading bar (current tier): the world-material texture sets
 * are generated on worker threads while the main thread paints the shared canvases (element
 * textures, prop templates, decor atlases). Afterwards level loads do no texture generation.
 * `onProgress` gets 0‥1. Never throws (anything left over is generated lazily on first use).
 */
export async function warmArt(onProgress?: (f: number) => void): Promise<void> {
  let matDone = 0;
  let mainDone = 0;
  const steps: Array<() => void | Steps<unknown>> = [
    driftSteps, // the first materials of a level want it
    warmArtCaches,
    ...(Object.keys(PROP_CATALOG) as PropKind[]).map((k) => () => warmPropTemplates([k])),
    preloadDecorMaterials,
  ];
  const report = () => onProgress?.(0.6 * matDone + 0.4 * (mainDone / steps.length));
  const mats = preloadMaterialsAsync(undefined, (d, t) => {
    matDone = t > 0 ? d / t : 1;
    report();
  }).catch((err) => console.warn('[art] material preload failed', err));
  for (const step of steps) {
    await nextTask();
    try {
      const s = step();
      if (s) await runInSlices(s);
    } catch (err) {
      console.warn('[art] warm-up step failed', err);
    }
    mainDone++;
    report();
  }
  await mats;
  matDone = 1;
  report();
}

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
] as const;

/**
 * Dispose the GPU resources of an object tree EXCEPT cached/shared ones (getMaterial materials,
 * prop templates' geometry/materials/textures — all flagged `userData.shared`). Use it on level
 * unload for anything built with makeSign / buildPropMesh / getMaterial. Cloned materials (e.g. the
 * illusion's clipping clones) are not flagged and are disposed, but their shared textures are kept.
 */
export function disposeArtObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m.userData.shared) continue;
      const rec = m as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const t = rec[slot] as THREE.Texture | null | undefined;
        if (t && t.isTexture && !t.userData.shared) t.dispose();
      }
      m.dispose();
    }
  });
}
