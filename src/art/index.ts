// STUB — replaced by the Art owner. Signatures are the contract (see docs/SPEC.md).
import * as THREE from 'three';
import type { LightingPreset, MaterialName, PropKind, SignStyle, Vec2, Vec3 } from '../types';

export interface EnvironmentHandle { sun: THREE.DirectionalLight; update(focus: THREE.Vector3): void; dispose(): void }

export function getMaterial(name: MaterialName, opts?: { uvScale?: number }): THREE.Material {
  void name; void opts; return new THREE.MeshStandardMaterial({ color: 0xcccccc });
}
export function applyBoxUVs(geo: THREE.BufferGeometry, size: Vec3, uvScale?: number): void { void geo; void size; void uvScale; }
export function buildPropMesh(kind: PropKind, label?: string): THREE.Object3D { void kind; void label; return new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial()); }
export function makeSign(opts: { text: string; style: SignStyle; size: Vec2 }): THREE.Object3D { return new THREE.Mesh(new THREE.PlaneGeometry(opts.size[0], opts.size[1]), new THREE.MeshBasicMaterial()); }
export function setupEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, preset: LightingPreset, quality: 'low' | 'high'): EnvironmentHandle {
  void renderer; void preset; void quality;
  const sun = new THREE.DirectionalLight(0xffffff, 2); scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x444444, 1));
  return { sun, update() {}, dispose() { scene.remove(sun); } };
}
