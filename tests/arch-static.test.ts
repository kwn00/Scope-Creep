/**
 * Finishes and skins in the static world: which mesh a face ends up in, and that nothing about the colliders changes.
 * Materials are stand-ins: only the geometry counts here.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

vi.mock('../src/art', async () => {
  const T = await import('three');
  const make = new Map<string, unknown>();
  const get = (k: string): unknown => { if (!make.has(k)) make.set(k, new T.MeshStandardMaterial({ name: k })); return make.get(k); };
  return { getMaterial: (n: string) => get(n) };
});
vi.mock('../src/game/arch/materials', async () => {
  const T = await import('three');
  return { bucketMaterial: (k: string) => new T.MeshStandardMaterial({ name: k }), paintMaterial: (k: string) => new T.MeshStandardMaterial({ name: `coat:${k}` }), setsOf: () => [] };
});

import { solveArch } from '../src/game/arch';
import { GALLERY } from '../src/game/arch/gallery';
import { generateDetail } from '../src/game/detail';
import { initPhysics } from '../src/game/physics';
import { buildStaticWorld } from '../src/game/staticWorld';
import { arch, archRoom, finishRoom } from '../src/levels/arch';
import { box, room, type RoomSpec } from '../src/levels/builders';
import type { LevelDef } from '../src/types';

const SPEC: RoomSpec = { x0: -3, z0: -6, x1: 3, z1: 0, height: 3 };
const level = (o: Partial<LevelDef>): LevelDef => ({
  id: 'sc-990', order: 0, ticket: '', title: '', objective: '', spawn: { pos: [0, 0, -1], yaw: 0 }, solids: room(SPEC), props: [], elements: [], ...o,
});
const areaOf = (m: THREE.Mesh): number => {
  const p = m.geometry.getAttribute('position'), i = m.geometry.index!;
  let a = 0;
  const v = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(p, i.getX(k));
  for (let t = 0; t < i.count; t += 3) a += v(t + 1).sub(v(t)).cross(v(t + 2).sub(v(t))).length() / 2;
  return a;
};
const build = (def: LevelDef): { meshes: Map<string, THREE.Mesh>; colliders: number; area: number } => {
  const world = new RAPIER.World({ x: 0, y: -9, z: 0 });
  const w = buildStaticWorld(world, def);
  const meshes = new Map((w.group.children as THREE.Mesh[]).map((m) => [m.name, m]));
  return { meshes, colliders: w.colliders.length, area: [...meshes.values()].reduce((s, m) => s + areaOf(m), 0) };
};

describe('static world', () => {
  beforeAll(initPhysics);

  it('dresses single faces and leaves the others', () => {
    const plain = build(level({}));
    const solids = room(SPEC);
    const n = solids.findIndex((s) => s.material === 'wall' && s.pos[2] < -6);
    solids[n] = { ...solids[n], finish: { pz: { name: 'brick' } } };
    const r = build(level({ solids }));
    const brick = r.meshes.get('static:f:brick')!;
    expect(brick).toBeTruthy();
    expect(areaOf(brick)).toBeCloseTo(6.4 * 3, 1); // ends behind the side walls included
    expect(r.meshes.get('static:wall')).toBeTruthy();
    expect(brick.geometry.getAttribute('uv1')).toBeTruthy();
    expect(brick.geometry.getAttribute('color')).toBeTruthy();
    expect(r.colliders).toBe(plain.colliders);
    expect(r.area).toBeCloseTo(plain.area, 1);
  });

  it('keeps the look of glass and hazard stripes', () => {
    const solids = [...room(SPEC), box([0, 1, -3], [1, 1, 0.04], 'glass', { finish: 'brick' }), box([0, 0.01, -2], [1, 0.02, 0.2], 'hazard', { finish: 'brick' })];
    const r = build(level({ solids }));
    expect(r.meshes.has('static:glass')).toBe(true);
    expect(r.meshes.has('static:hazard')).toBe(true);
    expect(r.meshes.has('static:f:brick')).toBe(false);
  });

  it('finishRoom() and skin() cover the same faces', () => {
    const A = archRoom(SPEC);
    const skin = { floor: 'terrazzo', walls: 'limewash', ceiling: 'smoothCeiling' } as const;
    const a = build(level({ solids: finishRoom(room(SPEC), A, skin) }));
    const b = build(level({ visual: { arch: arch(A.skin(skin)) } }));
    for (const k of ['static:f:terrazzo', 'static:f:limewash', 'static:f:smoothCeiling']) {
      // the finish of a solid also covers the parts of its face that other solids stand on
      expect(areaOf(a.meshes.get(k)!)).toBeGreaterThanOrEqual(areaOf(b.meshes.get(k)!) - 0.05);
      expect(areaOf(b.meshes.get(k)!)).toBeGreaterThan(17);
    }
    expect(a.colliders).toBe(b.colliders);
  });

  it('a skirting piece replaces the trim of the level', () => {
    const A = archRoom(SPEC);
    const r = build(level({ visual: { arch: arch(A.wall('all', { kind: 'moulding', profile: 'skirtTall', mat: 'oak' })) } }));
    expect(r.meshes.has('static:trim')).toBe(false);
    expect(build(level({})).meshes.has('static:trim')).toBe(true);
  });

  it('paint is a mesh of its own that throws no shadow', () => {
    const A = archRoom(SPEC);
    const r = build(level({ visual: { arch: arch(A.paint('n', [0, 1], [{ t: 'circle', x: 0, y: 0, r: 0.5, color: '#ff0000' }])) } }));
    const coat = [...r.meshes.values()].find((m) => m.name.startsWith('static:coat:'))!;
    expect(areaOf(coat)).toBeCloseTo(Math.PI * 0.25, 1);
    expect(coat.castShadow).toBe(false);
    expect(coat.position.z).toBe(0);
  });

  it('coats keep their order, and those of one material share a mesh', () => {
    const A = archRoom(SPEC);
    const paint = (color: string, r: number, mat?: 'brass') => A.paint('n', [0, 1.5], [{ t: 'circle', x: 0, y: 0, r, color, mat }], { wear: 0 });
    const coats = (parts: ReturnType<typeof paint>[]): THREE.Mesh[] => [...build(level({ visual: { arch: arch(...parts) } })).meshes.values()].filter((m) => m.name.startsWith('static:coat:')).sort((p, q) => p.renderOrder - q.renderOrder);
    expect(coats([paint('#ff0000', 1), paint('#00ff00', 0.7), paint('#0000ff', 0.4)])).toHaveLength(1);
    // red, brass over it, green over the brass: green must not go down to the red
    const mixed = coats([paint('#ff0000', 1), paint('#ffffff', 0.7, 'brass'), paint('#00ff00', 0.4)]);
    expect(mixed.map((m) => m.name.split('|')[0].slice(12))).toEqual([mixed[0].name.split('|')[0].slice(12), 'brass', mixed[0].name.split('|')[0].slice(12)]);
    const orders = mixed.map((m) => m.renderOrder);
    expect(orders).toEqual([orders[0], orders[0] + 1, orders[0] + 2]);
    // coats write no depth: a wall drawn after its paint would cover it
    const shell = [...build(level({ visual: { arch: arch(paint('#ff0000', 1)) } })).meshes.values()].filter((m) => !m.name.startsWith('static:coat:') && !(m.material as THREE.Material).transparent);
    expect(shell.length).toBeGreaterThan(0);
    expect(orders[0]).toBeGreaterThan(Math.max(...shell.map((m) => m.renderOrder)));
  });

  it.each(GALLERY.map((d) => [d.id, d] as const))('%s: at most 12 more meshes than the bare room', (_, def) => {
    const count = (d: LevelDef): number => build(d).meshes.size + Object.keys(generateDetail(d, 'high').B.summary()).length
      + [...(solveArch(d)?.ctx.sink.buckets.values() ?? [])].filter((b) => b.key !== 'emit').length;
    const bare = count({ ...def, visual: undefined }), full = count(def);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.ARCH_STATS) console.log(def.id, 'meshes', bare, '->', full);
    expect(full - bare).toBeLessThanOrEqual(12);
  });
});
