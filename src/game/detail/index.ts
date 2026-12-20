/**
 * Automatic architectural detailing (owned by the DETAIL module): door/window frames, ceiling
 * fixtures, outlets, corner guards… derived deterministically from the level data. Visual only.
 * STUB: adds nothing.
 */
import * as THREE from 'three';
import type { LevelDef, Quality } from '../../types';

export interface DetailHandle {
  group: THREE.Group;
  dispose(): void;
}

export function buildDetail(def: LevelDef, quality: Quality): DetailHandle {
  void def; void quality;
  const group = new THREE.Group();
  group.name = 'detail';
  return { group, dispose() { group.clear(); } };
}
