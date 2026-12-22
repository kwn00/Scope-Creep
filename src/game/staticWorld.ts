/**
 * Static level geometry: SolidDef boxes → merged meshes (one draw call per material) + fixed
 * cuboid colliders.
 *
 * The visible geometry comes from the lightmap layout (src/lighting/layout.ts): box faces split into the
 * parts somebody can see and the parts nobody can, with a second UV set (`uv1`) into the level's
 * lightmap atlas. Tags for the baked lighting: `userData.gi` ('lightmap' | 'none') and, for the ceiling
 * luminaires, `userData.panel` ('on' | 'off': the evening and basement presets switch some of them off).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyBoxUVs, getMaterial } from '../art';
import { layoutStatic, type LayoutSolid, type StaticLayout } from '../lighting/layout';
import { panelIsOn, resolveLighting } from '../lighting/presets';
import type { LevelDef, MaterialName } from '../types';
import { RAPIER, GROUPS } from './physics';
import { DEG } from './util';

/** Sunlight passes through these; everything else casts shadows, roofs included. */
const NO_SHADOW_CAST = new Set<MaterialName>(['glass', 'skyWindow']);

export interface StaticWorld {
  group: THREE.Group;
  colliders: RAPIER.Collider[];
  bounds: THREE.Box3;
  /** Lightmap atlas the geometry was built for. */
  layout: StaticLayout;
  dispose(): void;
}

/** Box geometry of one solid from its atlas layout (relative to the solid's centre, unrotated). */
function solidGeometry(l: LayoutSolid): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(l.position.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(l.normal.slice(), 3));
  geo.setAttribute('uv1', new THREE.BufferAttribute(l.uv1.slice(), 2));
  geo.setIndex(new THREE.BufferAttribute(l.indices, 1));
  return geo;
}

export function buildStaticWorld(world: RAPIER.World, def: LevelDef): StaticWorld {
  const solids = def.solids;
  const layout = layoutStatic(def);
  const bySolid = new Map(layout.solids.map((l) => [l.index, l]));
  const panelShare = resolveLighting(def).panelShare;
  const group = new THREE.Group();
  group.name = 'static';
  const colliders: RAPIER.Collider[] = [];
  const bounds = new THREE.Box3();
  const buckets = new Map<string, { material: MaterialName; uvScale: number | undefined; panel: 'on' | 'off' | undefined; geos: THREE.BufferGeometry[] }>();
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

    const placed = bySolid.get(i);
    if (s.visible !== false && placed) {
      const geo = solidGeometry(placed);
      // Unrotated boxes get world-aligned UVs so adjacent pieces (wall segments around a doorway,
      // floor strips around a pit) continue each other's pattern without visible seams.
      const unrotated = !s.rot || (s.rot[0] === 0 && s.rot[1] === 0 && s.rot[2] === 0);
      // (Luminaires start at their own corner: the lens frame belongs to each fitting.)
      applyBoxUVs(geo, s.size, s.uvScale, unrotated && s.material !== 'lightPanel' ? s.pos : undefined);
      geo.applyMatrix4(mat4);
      const panel = s.material === 'lightPanel' ? (panelIsOn(i, panelShare) ? 'on' : 'off') : undefined;
      const key = `${s.material}|${s.uvScale ?? ''}|${panel ?? ''}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { material: s.material, uvScale: s.uvScale, panel, geos: [] }));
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
    mesh.castShadow = !NO_SHADOW_CAST.has(b.material);
    mesh.receiveShadow = b.material !== 'lightPanel' && b.material !== 'skyWindow';
    mesh.userData.gi = !['glass', 'skyWindow', 'lightPanel', 'void'].includes(b.material) ? 'lightmap' : 'none';
    if (b.panel) mesh.userData.panel = b.panel;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
  }

  return {
    group,
    colliders,
    bounds,
    layout,
    dispose() {
      for (const g of owned) g.dispose();
      group.clear();
    },
  };
}
