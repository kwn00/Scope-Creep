/** A prop that joins a running level (the reward of a solved illusion) is lit by the bake like all others. */
// @ts-expect-error this project has no node types
import fs from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { OccluderProp } from '../src/lighting/occluders';

const file = new URL('../public/gfx/bake/sc-110.scb', import.meta.url);

vi.mock('../src/lighting/store', async (load) => {
  const store = await load<typeof import('../src/lighting/store')>();
  const { decodeScb } = await import('../src/lighting/codec');
  return { ...store, bakeOf: () => new store.Bake(decodeScb(new Uint8Array(fs.readFileSync(file)))) };
});

it.skipIf(!fs.existsSync(file))('a prop added after bind() gets the baked-light material', async () => {
  const { LevelLighting } = await import('../src/lighting/level');
  const { layoutStatic } = await import('../src/lighting/layout');
  const { baseMaterial } = await import('../src/lighting/shader');
  const { LEVELS } = await import('../src/levels');
  const def = LEVELS.find((l) => l.level.id === 'sc-110')!.level;
  const root = new THREE.Group();
  const prop = (): { prop: OccluderProp; mesh: THREE.Mesh; own: THREE.Material } => {
    const group = new THREE.Group();
    group.name = 'prop:test';
    const own = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), own);
    group.add(mesh);
    root.add(group);
    return { prop: { mesh: group, held: false, spec: { collider: { shape: 'box', half: [0.5, 0.5, 0.5] } } } as unknown as OccluderProp, mesh, own };
  };
  const lighting = new LevelLighting(def, root, layoutStatic(def), {} as THREE.WebGLRenderer, new THREE.Scene(), 'high');
  expect(lighting.baked).toBe(true);
  const list: OccluderProp[] = [];
  const first = prop();
  list.push(first.prop);
  lighting.bind();
  (lighting as unknown as { props: OccluderProp[] }).props = list; // what start() does, without a GPU
  const camera = new THREE.PerspectiveCamera();
  lighting.update(camera);
  const late = prop();
  list.push(late.prop);
  lighting.update(camera);
  for (const p of [first, late]) {
    expect(p.mesh.material).not.toBe(p.own);
    expect(baseMaterial(p.mesh.material as THREE.Material)).toBe(p.own);
  }
  const lit = late.mesh.material;
  lighting.update(camera);
  expect(late.mesh.material).toBe(lit);
  lighting.dispose();
  for (const p of [first, late]) expect(p.mesh.material).toBe(p.own);
}, 20_000); // mostly imports of the whole renderer and all levels: 2 s alone, more on a busy machine
