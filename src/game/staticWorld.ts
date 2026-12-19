/**
 * Static level geometry: SolidDef boxes → merged meshes (one draw call per material) + fixed
 * cuboid colliders.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyBoxUVs, getMaterial, materialCastsShadow } from '../art';
import type { MaterialName, SolidDef } from '../types';
import { RAPIER, GROUPS } from './physics';
import { DEG } from './util';

/** Materials that should never cast shadows (emissive / transparent / backdrop surfaces). */
const NO_SHADOW_CAST = new Set<MaterialName>(['glass', 'skyWindow', 'lightPanel', 'void', 'ceiling']);

/** A roof slab higher than this (bottom face, m) with nothing above it never casts shadows. */
const ROOF_MIN_BOTTOM = 2.1;

/**
 * Indoor levels are lit by a directional "sun": any roof that casts would put whole rooms in shadow.
 * The art module keeps the `ceiling` material out of the shadow map; this catches roofs built from
 * other materials (concrete basements, wood lofts…): horizontal slabs high up with no other solid
 * above them. A balcony under an atrium roof still casts (the roof is above it).
 */
function roofFlags(solids: readonly SolidDef[], boxes: readonly THREE.Box3[]): boolean[] {
  const flags = solids.map(() => false);
  for (let i = 0; i < solids.length; i++) {
    const b = boxes[i];
    if (solids[i].visible === false || b.isEmpty()) continue;
    const h = b.max.y - b.min.y;
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    if (b.min.y < ROOF_MIN_BOTTOM || h > 0.6 || w < 1 || d < 1 || h > 0.5 * Math.min(w, d)) continue;
    let covered = false;
    for (let j = 0; j < solids.length && !covered; j++) {
      if (j === i || solids[j].visible === false) continue;
      const o = boxes[j];
      if (o.min.y >= b.max.y - 0.01 && o.max.x > b.min.x + 0.05 && o.min.x < b.max.x - 0.05 && o.max.z > b.min.z + 0.05 && o.min.z < b.max.z - 0.05) {
        // Only something substantial counts as "above" (not trims / light panels on top).
        covered = (o.max.x - o.min.x) * (o.max.z - o.min.z) > 0.25 * w * d;
      }
    }
    flags[i] = !covered;
  }
  return flags;
}

export interface StaticWorld {
  group: THREE.Group;
  colliders: RAPIER.Collider[];
  bounds: THREE.Box3;
  dispose(): void;
}

export function buildStaticWorld(world: RAPIER.World, solids: SolidDef[]): StaticWorld {
  const group = new THREE.Group();
  group.name = 'static';
  const colliders: RAPIER.Collider[] = [];
  const bounds = new THREE.Box3();
  const buckets = new Map<string, { material: MaterialName; uvScale: number | undefined; cast: boolean; geos: THREE.BufferGeometry[] }>();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  // World-space AABB of every solid (empty for degenerate ones).
  const boxes = solids.map((s) => {
    const box = new THREE.Box3();
    const [sx, sy, sz] = s.size;
    if (!(sx > 0 && sy > 0 && sz > 0)) return box;
    const r = s.rot ?? [0, 0, 0];
    euler.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ');
    quat.setFromEuler(euler);
    pos.set(s.pos[0], s.pos[1], s.pos[2]);
    mat4.compose(pos, quat, one);
    box.min.set(-sx / 2, -sy / 2, -sz / 2);
    box.max.set(sx / 2, sy / 2, sz / 2);
    return box.applyMatrix4(mat4);
  });
  const roof = roofFlags(solids, boxes);

  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    const [sx, sy, sz] = s.size;
    if (!(sx > 0 && sy > 0 && sz > 0)) continue;
    const r = s.rot ?? [0, 0, 0];
    euler.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ');
    quat.setFromEuler(euler);
    pos.set(s.pos[0], s.pos[1], s.pos[2]);
    mat4.compose(pos, quat, one);
    bounds.union(boxes[i]);

    if (s.visible !== false) {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      // Unrotated boxes get world-aligned UVs so adjacent pieces (wall segments around a doorway,
      // floor strips around a pit) continue each other's pattern without visible seams.
      const unrotated = !s.rot || (s.rot[0] === 0 && s.rot[1] === 0 && s.rot[2] === 0);
      applyBoxUVs(geo, s.size, s.uvScale, unrotated ? s.pos : undefined);
      geo.applyMatrix4(mat4);
      const cast = !roof[i] && !NO_SHADOW_CAST.has(s.material) && materialCastsShadow(s.material);
      const key = `${s.material}|${s.uvScale ?? ''}|${cast ? 1 : 0}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { material: s.material, uvScale: s.uvScale, cast, geos: [] }));
      b.geos.push(geo);
    }

    if (s.collide !== false) {
      const desc = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
        .setTranslation(s.pos[0], s.pos[1], s.pos[2])
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setFriction(0.9)
        .setCollisionGroups(s.layer === 'propsOnly' ? GROUPS.propsOnly : GROUPS.world);
      colliders.push(world.createCollider(desc));
    }
  }

  const owned: THREE.BufferGeometry[] = [];
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (b.geos.length > 1) for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    owned.push(merged);
    const mesh = new THREE.Mesh(merged, getMaterial(b.material, b.uvScale !== undefined ? { uvScale: b.uvScale } : undefined));
    mesh.name = `static:${b.material}`;
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.material !== 'lightPanel' && b.material !== 'skyWindow';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }

  return {
    group,
    colliders,
    bounds,
    dispose() {
      for (const g of owned) g.dispose();
      group.clear();
    },
  };
}
