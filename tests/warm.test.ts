/** Shader programs built ahead (src/render/warm.ts), with a renderer that only takes notes. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { compileSteps, firstUseSteps, linked } from '../src/render/warm';
import { runInSlices } from '../src/render/slices';

function fakeRenderer(parallel: boolean) {
  const log: Array<{ name: string; target: unknown; tone: number; scene: unknown }> = [];
  const programs = Array.from({ length: 3 }, (_, i) => {
    let polls = 0;
    return { used: 0, isReady: () => ++polls > i, getUniforms() { this.used++; }, getAttributes() {}, get polls() { return polls; } };
  });
  let target: unknown = 'before';
  const r = {
    toneMapping: THREE.NoToneMapping as number,
    info: { programs },
    extensions: { has: () => parallel },
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: (t: unknown) => { target = t; },
    compile(o: THREE.Object3D, _c: unknown, scene: unknown) { log.push({ name: o.name, target, tone: r.toneMapping, scene }); },
    getContext: () => ({ fenceSync: () => null }),
  };
  return { r: r as unknown as THREE.WebGLRenderer, log, programs, state: () => ({ target, tone: r.toneMapping }) };
}

const mesh = (name: string, m: THREE.Material, colour = false): THREE.Mesh => {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  if (colour) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9), 3));
  const o = new THREE.Mesh(g, m);
  o.name = name;
  return o;
};

describe('programs ahead of time', () => {
  it('asks for every kind of program once and leaves the renderer alone between two of them', () => {
    const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshBasicMaterial();
    const scene = new THREE.Scene();
    const shadowed = mesh('shadowed', a);
    shadowed.receiveShadow = true;
    scene.add(mesh('one', a), mesh('same', a), mesh('coloured', a, true), shadowed, mesh('other', b), new THREE.InstancedMesh(mesh('', a).geometry, a, 2));
    const { r, log, state } = fakeRenderer(true);
    const target = new THREE.WebGLRenderTarget(4, 4);
    for (const _ of compileSteps(r, { root: scene, camera: new THREE.PerspectiveCamera(), target, toneMapping: THREE.CustomToneMapping })) {
      expect(state()).toEqual({ target: 'before', tone: THREE.NoToneMapping });
    }
    expect(log.map((l) => l.name)).toEqual(['one', 'coloured', 'shadowed', 'other', '']);
    for (const l of log) expect(l).toMatchObject({ target, tone: THREE.CustomToneMapping, scene });
  });

  it('waits until the driver is done, with the extension and without', async () => {
    const p = fakeRenderer(true);
    await linked(p.r);
    expect(p.programs.map((x) => x.polls)).toEqual([1, 2, 3]);
    const f = fakeRenderer(false);
    await linked(f.r); // nothing to ask: must not wait for ever
    expect(f.programs.map((x) => x.polls)).toEqual([0, 0, 0]);
    await runInSlices(firstUseSteps(f.r));
    expect(f.programs.map((x) => x.used)).toEqual([1, 1, 1]);
  });
});
