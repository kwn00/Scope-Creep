/**
 * Static level geometry: SolidDef boxes → merged meshes (one draw call per material) + fixed
 * cuboid colliders.
 *
 * What a face looks like, first match wins: a patch of the architecture kit (src/game/arch/skin.ts) that covers it,
 * `SolidDef.finish` (per face), the `material`. Glass, sky windows, light panels, voids and hazard stripes always
 * keep their material. Paint of the kit (supergraphics, inlays) follows as meshes of its own.
 *
 * The visible geometry comes from the lightmap layout (src/lighting/layout.ts): box faces split into the
 * parts somebody can see and the parts nobody can, with a second UV set (`uv1`) into the level's
 * lightmap atlas. Tags for the baked lighting: `userData.gi` ('lightmap' | 'none') and, for the ceiling
 * luminaires, `userData.panel` ('on' | 'off': the evening and basement presets switch some of them off).
 */
import * as THREE from 'three';
import { getMaterial } from '../art';
import { faceFinish } from '../art/materials';
import { layoutStatic, type StaticLayout } from '../lighting/layout';
import { panelIsOn, resolveLighting } from '../lighting/presets';
import type { Face, LevelDef, MaterialName } from '../types';
import { solveArch } from './arch';
import { matOf } from './arch/ctx';
import { bucketMaterial, paintMaterial } from './arch/materials';
import { keyOf, type MatRef, type V3 } from './arch/mesh';
import { atlasRects, newSkin, paintFace, skinFace, skinGeometry, type AtlasRect, type Skin, type Skins } from './arch/skin';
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

/** These never take a finish: their look is part of the gameplay. */
const FIXED_LOOK = new Set<MaterialName>(['glass', 'skyWindow', 'lightPanel', 'void', 'hazard']);
const FACES: Record<string, Face> = { '0|1': 'px', '0|-1': 'nx', '1|1': 'py', '1|-1': 'ny', '2|1': 'pz', '2|-1': 'nz' };

/** The light baker wants the colours of painted things but no second set of texels under them. */
const baking = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has('bake');

function skinsOf(def: LevelDef): Skins | null {
  try {
    return solveArch(def)?.skins ?? null;
  } catch (err) {
    console.error('[arch] failed', err);
    return null;
  }
}

function transform(s: Skin, from: number, m: THREE.Matrix4): void {
  const v = new THREE.Vector3();
  for (let i = from; i < s.pos.length; i += 3) {
    v.set(s.pos[i], s.pos[i + 1], s.pos[i + 2]).applyMatrix4(m).toArray(s.pos, i);
    v.set(s.nrm[i], s.nrm[i + 1], s.nrm[i + 2]).transformDirection(m).toArray(s.nrm, i);
  }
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
  const buckets = new Map<string, { name: string; material: () => THREE.Material; solid: MaterialName | null; panel: 'on' | 'off' | undefined; skin: Skin }>();
  const bucket = (key: string, make: () => Omit<NonNullable<ReturnType<typeof buckets.get>>, 'skin'> & { colours: boolean }): Skin => {
    let b = buckets.get(key);
    if (!b) {
      const { colours, ...rest } = make();
      buckets.set(key, (b = { ...rest, skin: newSkin(colours) }));
    }
    return b.skin;
  };
  const arch = skinsOf(def);
  const patches = arch?.patches ?? [];
  const painted: AtlasRect[] = [];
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
    if (s.visible !== false && placed && !arch?.hidden.has(i)) {
      const unrotated = !s.rot || (s.rot[0] === 0 && s.rot[1] === 0 && s.rot[2] === 0);
      const panel = s.material === 'lightPanel' ? (panelIsOn(i, panelShare) ? 'on' : 'off') : undefined;
      // Unrotated boxes get world-aligned UVs so adjacent pieces (wall segments around a doorway, floor strips around
      // a pit) continue each other's pattern. The others, and luminaires (their lens frame), start at a corner.
      const shift: V3 = unrotated && !panel ? [0, 0, 0] : [sx / 2 - (unrotated ? s.pos[0] : 0), sy / 2 - (unrotated ? s.pos[1] : 0), sz / 2 - (unrotated ? s.pos[2] : 0)];
      const own = (): Skin => bucket(`${s.material}|${s.uvScale ?? ''}|${panel ?? ''}`, () => ({
        name: `static:${s.material}`, solid: s.material, panel, colours: false,
        material: () => getMaterial(s.material, s.uvScale !== undefined ? { uvScale: s.uvScale } : undefined),
      }));
      const into = (m: MatRef | null): Skin => (m ? bucket(keyOf(m), () => ({ name: `static:${m.finish ? 'f' : 's'}:${m.name}`, solid: null, panel: undefined, colours: true, material: () => bucketMaterial(keyOf(m)) })) : own());
      const start = unrotated ? null : new Map([...buckets.values()].map((b) => [b.skin, b.skin.pos.length]));
      for (const r of atlasRects(placed, unrotated ? s.pos : [0, 0, 0])) {
        const f = FIXED_LOOK.has(s.material) ? undefined : faceFinish(s.finish, FACES[`${r.axis}|${r.sign}`]);
        skinFace(r, unrotated && !FIXED_LOOK.has(s.material) ? patches : [], f ? matOf(f) : null, s.uvScale ?? 1, into, shift);
        if (unrotated && placed.lightmapped && !r.dark) painted.push(r);
      }
      if (start) for (const b of buckets.values()) transform(b.skin, start.get(b.skin) ?? 0, mat4);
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
  const mesh = (skin: Skin, material: THREE.Material, name: string): THREE.Mesh => {
    const g = skinGeometry(skin);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    owned.push(g);
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    group.add(m);
    return m;
  };
  for (const b of buckets.values()) {
    if (!b.skin.idx.length) continue;
    const m = mesh(b.skin, b.material(), b.name);
    m.castShadow = !b.solid || !NO_SHADOW_CAST.has(b.solid);
    m.receiveShadow = b.solid !== 'lightPanel' && b.solid !== 'skyWindow';
    m.userData.gi = !b.solid || !['glass', 'skyWindow', 'lightPanel', 'void'].includes(b.solid) ? 'lightmap' : 'none';
    if (b.panel) m.userData.panel = b.panel;
  }
  if (arch?.overlays.length) {
    // Paint is drawn after the walls, coat after coat, and writes no depth: coats a tenth of a millimetre apart would
    // fight. So the order is all that counts, and coats of one material share a mesh unless another one lies between.
    const coats: Array<{ skin: Skin; key: string; wear: number; low: number }> = [];
    const flat = baking();
    for (const o of arch.overlays.slice().sort((p, q) => p.layer - q.layer)) {
      const key = keyOf(o.mat);
      const wear = Math.round(o.wear * 10) / 10;
      let i = coats.length - 1;
      while (i >= 0 && !(coats[i].key === key && coats[i].wear === wear)) i = coats[i].low < o.layer ? -1 : i - 1;
      const c = i >= 0 ? coats[i] : { skin: newSkin(true), key, wear, low: o.layer };
      if (i < 0) coats.push(c);
      for (const r of painted) paintFace(r, o, patches, c.skin, flat);
    }
    coats.forEach((c, i) => {
      if (!c.skin.idx.length) return;
      const m = mesh(c.skin, paintMaterial(c.key, c.wear), `static:coat:${c.key}|${c.wear}|${i}`);
      m.castShadow = false;
      m.receiveShadow = true;
      m.renderOrder = i + 1;
      m.userData.gi = 'lightmap';
    });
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
