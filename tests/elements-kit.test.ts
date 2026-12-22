/** The hard-surface kit of the gameplay elements: every shape is closed, faces outwards and has metric UVs. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { circlePath, Mesher, polyPath, rectPath, slab } from '../src/game/elements/kit';

/** Signed volume and the worst angle between a triangle and the normals of its corners. */
function measure(g: THREE.BufferGeometry): { volume: number; flipped: number; triangles: number; box: THREE.Box3 } {
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.index!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  let volume = 0, flipped = 0;
  for (let i = 0; i < I.count; i += 3) {
    const t = [I.getX(i), I.getX(i + 1), I.getX(i + 2)];
    a.fromBufferAttribute(P, t[0]); b.fromBufferAttribute(P, t[1]); c.fromBufferAttribute(P, t[2]);
    volume += a.dot(n.crossVectors(b, c)) / 6;
    n.crossVectors(b.sub(a), c.sub(a));
    m.set(0, 0, 0);
    for (const v of t) m.add(new THREE.Vector3().fromBufferAttribute(N, v));
    if (n.length() > 1e-12 && n.dot(m) < 0) flipped++;
  }
  g.computeBoundingBox();
  return { volume, flipped, triangles: I.count / 3, box: g.boundingBox! };
}

const shape = (fn: (k: Mesher) => void): ReturnType<typeof measure> => {
  const k = new Mesher();
  fn(k);
  return measure(k.geometry('x')!);
};

describe('element modelling kit', () => {
  it.each([0, 0.003, 0.02])('box with r = %d is closed and outward', (r) => {
    const m = shape((k) => k.box('x', [0.4, 0.2, 0.1], [0, 0, 0], { r }));
    expect(m.flipped).toBe(0);
    expect(m.volume).toBeGreaterThan(0.4 * 0.2 * 0.1 * 0.93);
    expect(m.volume).toBeLessThanOrEqual(0.4 * 0.2 * 0.1 + 1e-9);
    expect(m.box.max.toArray().map((v) => +v.toFixed(4))).toEqual([0.2, 0.1, 0.05]);
  });

  it('prisms, frames and turned parts are closed and outward', () => {
    const p = shape((k) => k.prism('x', rectPath(1, 0.5, 0.05), 0, 0.1, { edge: 0.01 }));
    expect(p.flipped).toBe(0);
    expect(p.volume).toBeGreaterThan(0.045);
    const notch = shape((k) => k.prism('x', polyPath([[0, 0], [1, 0], [1, 1], [0.5, 0.4], [0, 1]], 0.03), 0, 0.2));
    expect(notch.flipped).toBe(0);
    expect(notch.volume).toBeCloseTo(0.2 * 0.7, 2);
    // clockwise input is turned round
    expect(shape((k) => k.prism('x', polyPath([[0, 1], [1, 1], [1, 0], [0, 0]]), 0, 1)).volume).toBeCloseTo(1, 2);
    const can = shape((k) => k.sweep('x', circlePath(0.5, 64), slab(0, 1, 0.01), { front: true, back: true }));
    expect(can.volume).toBeCloseTo(Math.PI * 0.25, 1);
    expect(shape((k) => k.lathe('x', [[0.5, 0], [0.5, 1], [0, 1]], { seg: 32 })).flipped).toBe(0);
    expect(shape((k) => k.side('x', [[0, 0], [1, 0], [1, 1], [0, 1]], -0.5, 0.5)).box.max.toArray().map((v) => +v.toFixed(3))).toEqual([0.5, 1, 1]);
  });

  it('tubes face outwards', () => {
    const t = shape((k) => k.tube('x', [[0, 0, 0], [0.3, 0.2, 0], [0.6, 0, 0.2]], 0.02, { caps: true }));
    expect(t.flipped).toBe(0);
    expect(t.volume).toBeGreaterThan(0);
  });

  it('places parts with at() and keeps UVs in metres', () => {
    const k = new Mesher();
    k.at([1, 2, 1], [0, Math.PI / 2, 0], () => k.box('x', [2, 0.1, 0.1], [-2, 0, 0], { r: 0 }));
    const g = k.geometry('x')!;
    g.computeBoundingBox();
    expect(g.boundingBox!.min.toArray().map((v) => +v.toFixed(3))).toEqual([0.95, 1.95, 2]);
    const uv = g.getAttribute('uv');
    let span = 0;
    for (let i = 0; i < uv.count; i++) span = Math.max(span, uv.getX(i));
    expect(span).toBeCloseTo(1, 5);
  });
});
