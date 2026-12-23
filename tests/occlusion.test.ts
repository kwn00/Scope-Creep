/**
 * Occlusion culling must never hide anything visible: in every level, from random places with random views, whatever the depth picture calls
 * hidden is checked with exact rays against the solids.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/levels';
import { layoutStatic } from '../src/lighting/layout';
import { DepthPicture, minusHole, Occlusion, type OccluderBox } from '../src/render/occlusion';
import { niches } from '../src/game/staticWorld';
import type { LevelDef } from '../src/types';

const DEG = Math.PI / 180;
/** SHOW=1: how much is left out, and what it costs. */
const node = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const show = (s: string): void => { if (node.env.SHOW) node.stderr.write(`${s}\n`); };
let seed = 3;
const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

function wallsOf(def: LevelDef): OccluderBox[] {
  const m = new THREE.Matrix4();
  return def.solids.filter((s) => s.visible !== false && s.material !== 'glass' && s.material !== 'skyWindow' && Math.min(...s.size) > 0).map((s) => {
    const r = s.rot ?? [0, 0, 0];
    const e = m.makeRotationFromEuler(new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ')).elements;
    return { c: [...s.pos] as [number, number, number], h: s.size.map((v) => v / 2) as [number, number, number], r: r.some((v) => v !== 0) ? [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]] : null };
  });
}

/** Does a solid lie between the two points? */
function blocked(walls: readonly OccluderBox[], a: THREE.Vector3, b: THREE.Vector3): boolean {
  const d = [b.x - a.x, b.y - a.y, b.z - a.z];
  for (const w of walls) {
    const o = [a.x - w.c[0], a.y - w.c[1], a.z - w.c[2]];
    let t0 = 0, t1 = 1;
    for (let k = 0; k < 3 && t0 <= t1; k++) {
      const p = w.r ? o[0] * w.r[k] + o[1] * w.r[3 + k] + o[2] * w.r[6 + k] : o[k];
      const v = w.r ? d[0] * w.r[k] + d[1] * w.r[3 + k] + d[2] * w.r[6 + k] : d[k];
      const h = w.h[k] + 1e-4;
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(p) > h) t1 = -1;
        continue;
      }
      const s = (-h - p) / v, e = (h - p) / v;
      t0 = Math.max(t0, Math.min(s, e));
      t1 = Math.min(t1, Math.max(s, e));
    }
    if (t0 <= t1) return true;
  }
  return false;
}

describe('occlusion', () => {
  it('leaves out nothing that can be seen', () => {
    const share: string[] = [];
    for (const { level } of LEVELS) {
      const walls = wallsOf(level);
      const layout = layoutStatic(level);
      const big = (new Occlusion(walls, []) as unknown as { walls: OccluderBox[] }).walls;
      const things = level.elements.flatMap((e) => {
        if (e.type !== 'decor') return [];
        const r = Math.max(e.size[0], e.size[2]) / 2;
        return [new THREE.Box3(new THREE.Vector3(e.pos[0] - r, e.pos[1], e.pos[2] - r), new THREE.Vector3(e.pos[0] + r, e.pos[1] + e.size[1], e.pos[2] + r))];
      });
      const pic = new DepthPicture();
      const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
      cam.rotation.order = 'YXZ';
      let tested = 0, hidden = 0, ahead = 0, wrong = 0;
      for (let n = 0; n < 60; n++) {
        const { min, max } = layout;
        do cam.position.set(min[0] + rnd() * (max[0] - min[0]), min[1] + rnd() * (max[1] - min[1]), min[2] + rnd() * (max[2] - min[2]));
        while (!layout.indoorAir(cam.position.x, cam.position.y, cam.position.z));
        cam.rotation.set((rnd() - 0.5) * 1.6, rnd() * 6.3, 0);
        cam.updateMatrixWorld();
        const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        pic.begin(cam);
        for (const w of big) pic.box(w);
        for (const b of things) {
          tested++;
          const inView = f.intersectsBox(b);
          if (inView) ahead++;
          if (!pic.hides(new Float32Array([...b.min.toArray(), ...b.max.toArray()]))) continue;
          if (inView) hidden++;
          for (let k = 0; k < 40; k++) {
            const p = new THREE.Vector3(b.min.x + rnd() * (b.max.x - b.min.x), b.min.y + rnd() * (b.max.y - b.min.y), b.min.z + rnd() * (b.max.z - b.min.z));
            p.setComponent(k % 3, k % 2 ? b.min.getComponent(k % 3) : b.max.getComponent(k % 3));
            if (f.containsPoint(p) && !blocked(walls, cam.position, p)) wrong++;
          }
        }
      }
      share.push(`${level.id} ${Math.round((100 * hidden) / Math.max(1, ahead))}% of ${Math.round(ahead / 60)}`);
      expect(wrong, level.id).toBe(0);
      expect(tested).toBeGreaterThan(0);
    }
    show(share.join('\n'));
  }, 60_000); // a lot of rays: more than the default five seconds on a busy machine
  it('looks into the niches of a wall', () => {
    let count = 0;
    for (const { level } of LEVELS) {
      for (const n of niches(level)) {
        count++;
        const mid = n.lo.map((v, k) => (v + n.hi[k]) / 2);
        const left = niches(level).reduce<OccluderBox[]>((all, h) => all.flatMap((w) => minusHole(w, h.lo, h.hi)), wallsOf(level));
        expect(left.some((w) => !w.r && w.c.every((c, k) => Math.abs(mid[k] - c) < w.h[k])), `${level.id}: the niche at ${mid.map((v) => v.toFixed(2)).join(', ')} is walled up`).toBe(false);
        // it is cut into a wall, and what is behind it still hides
        expect(wallsOf(level).some((w) => !w.r && w.c.every((c, k) => Math.abs(mid[k] - c) < w.h[k])), `${level.id}: niche beside its wall`).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(5);
    const box: OccluderBox = { c: [0, 0, 0], h: [2, 1, 0.2], r: null };
    const rest = minusHole(box, [-0.5, -0.5, -0.05], [0.5, 0.5, 0.3]);
    const volume = (l: readonly OccluderBox[]): number => l.reduce((s, w) => s + 8 * w.h[0] * w.h[1] * w.h[2], 0);
    expect(volume(rest)).toBeCloseTo(volume([box]) - 0.25, 6);
    expect(minusHole(box, [3, 0, 0], [4, 1, 1])).toEqual([box]);
  });

  it('sees through narrow slits and past walls that end just inside the picture', () => {
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
    cam.updateMatrixWorld();
    const pic = new DepthPicture();
    const half = Math.tan((75 / 2) * (Math.PI / 180)) * 2; // half the height of the picture 2 m away
    const wide = (half * 16) / 9;
    const behind = new Float32Array([-9, -9, -6, 9, 9, -5]);
    const wall = (x0: number, x1: number, y0: number, y1: number): OccluderBox => ({ c: [(x0 + x1) / 2, (y0 + y1) / 2, -2], h: [(x1 - x0) / 2, (y1 - y0) / 2, 1e-4], r: null }); // thin: its side must not close a slit
    const hidden = (...walls: OccluderBox[]): boolean => {
      pic.begin(cam);
      for (const w of walls) pic.box(w);
      return pic.look(behind, 0) === 1;
    };
    const px = wide / 960; // a pixel of a 1920 wide picture on the walls
    expect(hidden(wall(-9, 9, -9, 9))).toBe(true);
    // two pixels are free at one side of the picture
    expect(hidden(wall(-9, wide - 2 * px, -9, 9))).toBe(false);
    expect(hidden(wall(-wide + 2 * px, 9, -9, 9))).toBe(false);
    expect(hidden(wall(-9, 9, -half + 2 * px, 9))).toBe(false);
    expect(hidden(wall(-9, 9, -9, half - 2 * px))).toBe(false);
    // or two between two walls, anywhere
    for (let x = -1; x < 1; x += 0.0137) {
      expect(hidden(wall(-9, x, -9, 9), wall(x + 2 * px, 9, -9, 9)), `upright ${x}`).toBe(false);
      expect(hidden(wall(-9, 9, -9, x), wall(-9, 9, x + 2 * px, 9)), `level ${x}`).toBe(false);
    }
  });

  it('is cheap', () => {
    const def = LEVELS[0].level;
    const pic = new DepthPicture();
    const walls = wallsOf(def);
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
    cam.position.set(0, 1.6, -4);
    cam.updateMatrixWorld();
    const t = performance.now();
    for (let i = 0; i < 200; i++) {
      cam.rotation.y = i * 0.03;
      cam.updateMatrixWorld();
      pic.begin(cam);
      for (const w of walls) pic.box(w);
    }
    const ms = (performance.now() - t) / 200;
    show(`${walls.length} walls: ${ms.toFixed(3)} ms`);
    expect(ms).toBeLessThan(5);
  });
});
