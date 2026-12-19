/**
 * Art module — procedural materials, props, signs and lighting for Scope Creep.
 * Contract: docs/SPEC.md "Art exports". Everything is procedural (canvas textures + primitives).
 */
import * as THREE from 'three';

export { applyBoxUVs, defaultUvScale, getMaterial, materialCastsShadow, preloadMaterials } from './materials';
export { buildPropMesh } from './props';
export { makeSign } from './signs';
export { setupEnvironment } from './environment';
export type { EnvironmentHandle } from './environment';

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
