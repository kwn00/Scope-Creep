/** Scene export for the light baker: the parts that need no GPU. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bakeLights, BinWriter, decodeHue, emissiveClusters, exportScene, Palette, TextureMean, type Ref } from '../src/lighting/export';
import type { BakeOccluder, BakeReceiver, BakeReceivers } from '../src/lighting/types';
import type { LevelDef } from '../src/types';

describe('TextureMean', () => {
  // left half red, right half blue, the blue half drawn at 50 %
  const n = 8;
  const px = new Float32Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) px.set(x < n / 2 ? [1, 0, 0, 1] : [0, 0, 1, 0.5], (y * n + x) * 4);

  it('averages any uv box', () => {
    const m = new TextureMean(n, px);
    expect(m.mean(0, 0, 0.5, 1)).toEqual([1, 0, 0, 1]);
    expect(m.mean(0.5, 0.2, 1, 0.3)).toEqual([0, 0, 1, 0.5]);
    const all = m.mean(0, 0, 1, 1);
    expect(all[3]).toBeCloseTo(0.75);
    expect(all[0]).toBeCloseTo(2 / 3); // weighted by what is drawn
  });

  it('repeats like the sampler does', () => {
    const m = new TextureMean(n, px);
    expect(m.mean(3, -2, 3.5, -1)).toEqual([1, 0, 0, 1]);
    const wrapped = m.mean(0.75, 0, 1.25, 1);
    expect(wrapped[3]).toBeCloseTo(0.75);
    const tiled = m.mean(-4, -4, 9, 9);
    expect(tiled[0]).toBeCloseTo(2 / 3);
  });
});

describe('Palette', () => {
  it('merges colours nobody can tell apart and keeps the others', () => {
    const p = new Palette();
    const a = p.add('x', [0.5, 0.5, 0.5], [0, 0, 0], [0, 0, 0], false);
    expect(p.add('x', [0.502, 0.499, 0.5], [0, 0, 0], [0, 0, 0], false)).toBe(a);
    expect(p.add('x', [0.6, 0.5, 0.5], [0, 0, 0], [0, 0, 0], false)).not.toBe(a);
    expect(p.add('x', [0.5, 0.5, 0.5], [4, 4, 4], [0, 0, 0], false)).not.toBe(a);
    expect(p.add('x', [0.5, 0.5, 0.5], [0, 0, 0], [0, 0, 0], true)).not.toBe(a);
    for (let k = 0; k < 3; k++) expect(p.entries[a].albedo[k]).toBeCloseTo(0.5, 1);
  });
});

describe('BinWriter', () => {
  it('counts offsets in elements of each type', () => {
    const w = new BinWriter();
    const a = w.put(new Uint16Array([1, 2, 3]));
    const b = w.put(new Float32Array([1.5, 2.5]));
    const c = w.put(new Uint16Array([7]));
    const d = w.put(new Uint32Array([9]));
    const bytes = w.finish();
    expect(a).toEqual({ offset: 0, count: 3 });
    expect(b).toEqual({ offset: 2, count: 2 });
    expect(c).toEqual({ offset: 8, count: 1 });
    expect(new Float32Array(bytes.buffer, b.offset * 4, 2)[1]).toBe(2.5);
    expect(new Uint32Array(bytes.buffer, d.offset * 4, 1)[0]).toBe(9);
  });
});

describe('emissiveClusters', () => {
  it('finds separate bulbs and their flux', () => {
    const quad = (x: number): number[] => [x, 0, 0, x + 0.1, 0, 0, x + 0.1, 0, 0.1, x, 0, 0.1];
    const P = new Float32Array([...quad(0), ...quad(5)]);
    const idx = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const c = emissiveClusters(P, idx, (t) => (t < 2 ? 10 : 20), false).sort((a, b) => a.flux - b.flux);
    expect(c).toHaveLength(2);
    expect(c[0].flux).toBeCloseTo(Math.PI * 10 * 0.01, 5);
    expect(c[1].flux).toBeCloseTo(Math.PI * 20 * 0.01, 5);
  });
});

describe('bakeLights', () => {
  const base = { kind: 'point' as const, color: '#ffffff', intensity: 9 };
  it('turns points right below a ceiling into soft boxes of the same candela', () => {
    const [near, free] = bakeLights([{ ...base, pos: [0, 2.5, 0] }, { ...base, pos: [5, 1, 0] }], (p) => (p[0] === 0 ? 0.5 : Infinity));
    expect(near.kind).toBe('rect');
    expect(near.dir).toEqual([0, -1, 0]);
    expect(near.intensity * near.size![0] * near.size![1]).toBeCloseTo(9);
    expect(near.pos[1]).toBeLessThan(3);
    expect(free.kind).toBe('point');
    expect(free.color).toEqual([1, 1, 1]);
  });
});

describe('exportScene', () => {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.25, 0.25, 0.25), name: 'sc:tile' }));
  floor.geometry.setAttribute('uv1', floor.geometry.getAttribute('uv').clone());
  // ceilings use alphaTest with opacity 2 to stay out of the shadow map: still solid
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(Math.PI / 2).translate(0, 3, 0), new THREE.MeshStandardMaterial({ name: 'sc:ceiling', alphaTest: 0.5, opacity: 0.8, emissive: '#ffffff', emissiveIntensity: 0.3 }));
  ceiling.geometry.setAttribute('uv1', ceiling.geometry.getAttribute('uv').clone());
  ceiling.userData.giEmissive = [0, 0, 0];
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 1.2).translate(0, 2.9, 0), new THREE.MeshStandardMaterial({ name: 'sc:lightPanel' }));
  panel.name = 'static:lightPanel';
  panel.userData.giEmissive = [7, 6, 5];
  const sky = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1), new THREE.ShaderMaterial());
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.02), new THREE.MeshStandardMaterial({ name: 'sc:glass', transparent: true, opacity: 0.2 }));
  const decor = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'decor:paint', vertexColors: true }));
  const nv = decor.geometry.getAttribute('position').count;
  decor.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nv * 3).fill(0.5), 3));
  decor.scale.x = -1; // mirrored placement: the winding must be repaired
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.02 }));

  const receiver = (mesh: THREE.Mesh, kind: 'lightmap' | 'vertex', key: string, vertexOffset: number, occludes = true): BakeReceiver => ({ mesh, kind, key, vertexOffset, vertexCount: mesh.geometry.getAttribute('position').count, occludes });
  const occ = (mesh: THREE.Mesh, role: BakeOccluder['role']): BakeOccluder => ({ mesh, role });
  const r: BakeReceivers = {
    levelId: 'sc-test', geomHash: 'g', layoutHash: 'l', defHash: 'd', bounds: { min: [-2, 0, -2], max: [2, 3, 2] },
    lightmap: { width: 64, height: 64, texelsPerMetre: 16 }, vertexCount: nv + 4,
    receivers: [receiver(floor, 'lightmap', 'floor', -1), receiver(ceiling, 'lightmap', 'ceiling', -1), receiver(decor, 'vertex', 'decor', 0), receiver(decal, 'vertex', 'decal', nv, false)],
    occluders: [occ(panel, 'emitter'), occ(sky, 'portal'), occ(pane, 'glass')],
    lighting: { sun: { toSun: [0, 1, 0], irradiance: [1, 1, 1], angularRadius: 0.01 }, sky: { zenith: [1, 1, 1], horizon: [1, 1, 1], ground: [0, 0, 0] }, lights: [{ kind: 'point', pos: [0, 1, 0], intensity: 3 }] },
    volume: { min: [-2, 0, -2], max: [2, 3, 2], dims: [4, 3, 4] }, table: [],
  };
  const out = exportScene(r, null as unknown as THREE.WebGLRenderer, { id: 'sc-test', solids: [], elements: [] } as unknown as LevelDef);
  const js = JSON.parse(out.json) as {
    materials: Array<{ name: string; albedo: number[]; emissive: number[]; transmission: number[]; twoSided: boolean }>;
    meshes: Array<{ name: string; role: string; position: Ref; normal: Ref; index: Ref; material: Ref; uv1?: Ref; vertexOffset?: number }>;
    receivers: { layoutHash: string; defHash: string }; vertexCount: number;
  };
  const mesh = (name: string) => js.meshes.find((m) => m.name === name)!;
  const matsOf = (m: { material: Ref }) => [...new Uint16Array(out.bin.buffer, m.material.offset * 2, m.material.count)].map((i) => js.materials[i]);

  it('keeps roles, offsets and hashes', () => {
    expect(js.meshes.map((m) => m.role)).toEqual(['lightmap', 'lightmap', 'vertex', 'vertex', 'occluder', 'occluder', 'occluder']);
    expect(mesh('decal').vertexOffset).toBe(nv);
    expect(js.vertexCount).toBe(nv + 4);
    expect(js.receivers).toMatchObject({ layoutHash: 'l', defHash: 'd' });
    expect(mesh('floor').uv1!.count).toBe(8);
    expect(out.bin.length).toBe(out.info.binBytes);
  });

  it('knows what is solid, clear, a window or painted on', () => {
    expect(matsOf(mesh('floor'))[0].transmission).toEqual([0, 0, 0]);
    expect(matsOf(mesh('floor'))[0].albedo[0]).toBeCloseTo(0.25, 1);
    expect(matsOf(mesh('ceiling'))[0]).toMatchObject({ transmission: [0, 0, 0], emissive: [0, 0, 0] });
    expect(matsOf(mesh('decal'))[0].transmission[0]).toBeGreaterThan(0.95);
    expect(matsOf(js.meshes[5])[0].name).toBe('skyWindow');
    const glass = matsOf(js.meshes[6])[0];
    expect(glass.transmission[1]).toBeGreaterThan(0.8);
    expect(glass.twoSided).toBe(false);
    // vertex colour × white
    expect(matsOf(mesh('decor'))[0].albedo[0]).toBeCloseTo(0.5, 1);
  });

  it('lets ceiling panels shine downwards only', () => {
    const m = js.meshes[4];
    const N = new Float32Array(out.bin.buffer, m.normal.offset * 4, m.normal.count);
    const I = new Uint32Array(out.bin.buffer, m.index.offset * 4, m.index.count);
    matsOf(m).forEach((mat, t) => {
      const down = N[I[t * 3] * 3 + 1] < -0.5;
      expect(mat.emissive[0] > 1).toBe(down);
    });
  });

  it('repairs the winding of mirrored meshes', () => {
    const m = mesh('decor');
    const P = new Float32Array(out.bin.buffer, m.position.offset * 4, m.position.count);
    const N = new Float32Array(out.bin.buffer, m.normal.offset * 4, m.normal.count);
    const I = new Uint32Array(out.bin.buffer, m.index.offset * 4, m.index.count);
    const v = (i: number) => new THREE.Vector3().fromArray(P, i * 3);
    for (let t = 0; t < I.length; t += 3) {
      const a = v(I[t]);
      const g = v(I[t + 1]).sub(a).cross(v(I[t + 2]).sub(a));
      expect(g.dot(new THREE.Vector3().fromArray(N, I[t] * 3))).toBeGreaterThan(0);
    }
  });
});

describe('packed texture sets', () => {
  it('undoes the chroma gain of a colour map', () => {
    // a set with mean colour m stores m + gain · (c − hue(m) · lum(c)) around the hue of its mean
    const mean = [0.5, 0.3, 0.1];
    const lum = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const k = { x: mean[0] / lum(mean), y: mean[1] / lum(mean), z: mean[2] / lum(mean), w: 1 / 3 };
    const real = [0.42, 0.33, 0.12];
    const l = lum(real);
    const stored = real.map((v, i) => [k.x, k.y, k.z][i] * l + (v - [k.x, k.y, k.z][i] * l) * 3);
    decodeHue(stored, k);
    stored.forEach((v, i) => expect(v).toBeCloseTo(real[i], 6));
  });
});
