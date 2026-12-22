/**
 * The props as shapes for the analytic occlusion in the baked shaders: exact boxes, spheres, upright
 * cylinders. At most eight matter at a time; the rest fade out before they are dropped, so nothing pops.
 */
import * as THREE from 'three';
import type { ColliderSpec } from '../catalog';
import { GI, MAX_OCCLUDERS } from './shader';

export interface OccluderProp {
  spec: { collider: ColliderSpec };
  /** Origin = centre of the collider; uniform scale. World matrix must be up to date. */
  mesh: THREE.Object3D;
  held: boolean;
}

interface Slot {
  prop: OccluderProp;
  weight: number;
}

const slots: Slot[] = [];
const byWeight = (a: Slot, b: Slot): number => b.weight - a.weight;

/** Radius of the sphere around a collider at scale 1. */
function radiusOf(c: ColliderSpec): number {
  if (c.shape === 'box') return Math.hypot(c.half[0], c.half[1], c.half[2]);
  return c.shape === 'ball' ? c.radius : Math.hypot(c.radius, c.halfHeight);
}

/** Forget the props of a level that is unloaded. */
export function clearOccluders(): void {
  slots.length = 0;
  GI.scOccCount.value = 0;
}

export function updateOccluders(props: readonly OccluderProp[], eye: THREE.Vector3, forward: THREE.Vector3): void {
  while (slots.length < props.length) slots.push({ prop: props[0], weight: 0 });
  const n = props.length;
  for (let i = 0; i < n; i++) {
    const p = props[i];
    const e = p.mesh.matrixWorld.elements;
    const s = Math.hypot(e[0], e[1], e[2]);
    const R = radiusOf(p.spec.collider) * s;
    const x = e[12] - eye.x;
    const y = e[13] - eye.y;
    const z = e[14] - eye.z;
    const d = Math.max(Math.hypot(x, y, z) - R, 0.05);
    // what is behind the player only matters when its shadow reaches into view
    const behind = x * forward.x + y * forward.y + z * forward.z < -4 * R ? 0.1 : 1;
    slots[i].prop = p;
    slots[i].weight = p.held ? Infinity : p.mesh.visible ? (behind * R * R) / (d * d) : 0;
  }
  for (let i = n; i < slots.length; i++) slots[i].weight = -1;
  if (n > MAX_OCCLUDERS) slots.sort(byWeight);
  const cut = n > MAX_OCCLUDERS ? slots[MAX_OCCLUDERS].weight : 0;
  const M = GI.scOcc.value;
  const R4 = GI.scOccR.value;
  let k = 0;
  for (let i = 0; i < n && k < MAX_OCCLUDERS; i++) {
    const { prop, weight } = slots[i];
    if (weight <= 0) continue;
    const c = prop.spec.collider;
    const e = prop.mesh.matrixWorld.elements;
    const s = Math.hypot(e[0], e[1], e[2]) || 1;
    const o = k * 16;
    for (let r = 0; r < 3; r++) {
      const a = e[r * 4] / s;
      const b = e[r * 4 + 1] / s;
      const d = e[r * 4 + 2] / s;
      M[o + r * 4] = a;
      M[o + r * 4 + 1] = b;
      M[o + r * 4 + 2] = d;
      M[o + r * 4 + 3] = -(a * e[12] + b * e[13] + d * e[14]);
    }
    if (c.shape === 'box') {
      M[o + 12] = c.half[0] * s;
      M[o + 13] = c.half[1] * s;
      M[o + 14] = c.half[2] * s;
      M[o + 15] = 0;
    } else if (c.shape === 'cylinder') {
      M[o + 12] = M[o + 14] = c.radius * s;
      M[o + 13] = c.halfHeight * s;
      M[o + 15] = 1;
    } else {
      M[o + 12] = M[o + 13] = M[o + 14] = c.radius * s;
      M[o + 15] = 2;
    }
    R4[k * 4] = radiusOf(c) * s;
    R4[k * 4 + 1] = weight === Infinity ? 1 : Math.min(1, Math.max(0, (weight - cut) / (cut * 0.6 + 1e-9)));
    k++;
  }
  GI.scOccCount.value = k;
}
