/** Refining a mesh for baked light: fast, and vertex for vertex what the bakes were made for. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { tessellate } from '../src/lighting/tessellate';
import { tessellate as reference } from './fixtures/tessellateReference';

let seed = 11;
const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

/** Boxes, slivers and loose triangles of all sizes, some sharing vertices. */
function soup(n: number, big: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let k = 0; k < n; k++) {
    const g = k % 3 ? new THREE.BoxGeometry(rnd() * big + 0.01, rnd() * big * 0.4 + 0.01, rnd() * big + 0.01, 1 + (k % 2), 1, 1) : new THREE.CylinderGeometry(rnd() * 0.6 + 0.02, rnd() * 0.6 + 0.02, rnd() * big + 0.05, 9);
    g.rotateX(rnd() * 6).rotateY(rnd() * 6).translate(rnd() * 20 - 10, rnd() * 5, rnd() * 20 - 10);
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    uv.push(...(g.getAttribute('uv').array as Float32Array));
    for (let i = 0; i < g.getAttribute('position').count; i++) col.push(rnd(), rnd(), rnd());
    for (const i of g.index!.array) idx.push(i + base);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  return g;
}

describe('tessellate', () => {
  it('makes the same vertices in the same order as the version the bakes were made with', () => {
    for (const [n, big, edge] of [[12, 3, 0.4837], [40, 6, 0.4837], [30, 1.2, 0.1713], [5, 14, 0.4837], [60, 0.3, 0.4837]] as const) {
      const g = soup(n, big);
      const a = reference(g, edge);
      const b = tessellate(g, edge);
      expect(Array.from(b.index!.array)).toEqual(Array.from(a.index!.array));
      expect(b.getAttribute('position').array).toEqual(a.getAttribute('position').array);
      for (const k of ['normal', 'uv', 'color']) {
        const x = a.getAttribute(k).array, y = b.getAttribute(k).array;
        expect(y.length).toBe(x.length);
        let worst = 0;
        for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i]));
        expect(worst, k).toBeLessThan(2e-6);
      }
    }
  });
  it('returns fine meshes untouched', () => {
    const g = new THREE.SphereGeometry(0.4, 24, 16);
    expect(tessellate(g, 0.4837)).toBe(g);
  });
  it('works without an index', () => {
    const g = new THREE.BoxGeometry(2, 1, 3).toNonIndexed();
    const a = reference(g, 0.4837), b = tessellate(g, 0.4837);
    expect(b.getAttribute('position').array).toEqual(a.getAttribute('position').array);
    expect(Array.from(b.index!.array)).toEqual(Array.from(a.index!.array));
  });
});
