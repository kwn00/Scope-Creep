/**
 * Baked lighting runtime (docs/GRAPHICS.md §3–§5).
 *
 * For the exporter (src/lighting/export.ts):
 *   import { getBakeReceivers } from './index';
 *   const r = getBakeReceivers();   // null until a level is loaded
 * Every mesh to export is in `r.receivers` or `r.occluders`; do not traverse the scene for more. World
 * positions = mesh.geometry.position × mesh.matrixWorld (InstancedMesh never appears here).
 */
import type { BakeReceivers } from './types';

export * from './types';

let current: (() => BakeReceivers) | null = null;
let made: BakeReceivers | null = null;

/** Receivers, occluders, light sources and layout of the level that is loaded now (null: none). */
export function getBakeReceivers(): BakeReceivers | null {
  return current && (made ??= current());
}

/** @internal set by LevelLighting; described on demand, players never need it */
export function setBakeReceivers(describe: (() => BakeReceivers) | null): void {
  current = describe;
  made = null;
}
