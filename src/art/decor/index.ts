/**
 * Decor library — detailed procedural furniture & set-dressing models (owned by the DECOR module).
 * STUB: returns a plain box fitted to `size`. Contract: the returned object is centred at the
 * origin, fitted inside size (x,y,z) with its front facing +Z, casts/receives shadows, and shares
 * geometry/materials across calls where possible (flag shared resources `userData.shared = true`).
 */
import * as THREE from 'three';
import type { DecorDef } from '../../types';

export function buildDecor(def: DecorDef): THREE.Object3D {
  const m = new THREE.Mesh(new THREE.BoxGeometry(def.size[0], def.size[1], def.size[2]), new THREE.MeshStandardMaterial({ color: def.color ?? '#b9b2a6' }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
