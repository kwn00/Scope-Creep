/** The title scene: a wordmark that lines up from one spot only, and a scene that is no level. */
// @ts-expect-error no node types in this project
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LEVELS, DEV_LEVELS } from '../src/levels';
import { readScbHeader } from '../src/lighting/codec';
import { layoutStatic } from '../src/lighting/layout';
import layout from '../src/title/layout.json';
import { level, TITLE_ID } from '../src/title/level';
import { KEYS, LOOP, halfFor, misalignment, poseAt } from '../src/title/path';
import { parseSet } from '../src/title/set';


describe('title scene', () => {
  it('is not a level', () => {
    expect([...LEVELS, ...DEV_LEVELS].some((m) => m.level.id === TITLE_ID)).toBe(false);
  });

  it('starts, rests and ends on the aligned spot, and leaves it in between', () => {
    expect(misalignment(poseAt(0).pos)).toBe(0);
    expect(misalignment(poseAt(KEYS[1].t).pos)).toBe(0);
    expect(misalignment(poseAt(LOOP - 0.01).pos)).toBeCloseTo(0, 5);
    expect(misalignment(poseAt(LOOP / 2).pos)).toBe(1);
  });

  it('moves smoothly: no jump and no jerk above what a crane would do', () => {
    const dt = 1 / 60;
    let last = poseAt(0).pos;
    let speed = 0;
    for (let t = dt; t < LOOP * 1.2; t += dt) {
      const p = poseAt(t).pos;
      const v = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) / dt;
      expect(v).toBeLessThan(1.3);
      expect(Math.abs(v - speed) / dt).toBeLessThan(1.5);
      last = p;
      speed = v;
    }
  });

  it('keeps the whole wordmark in the picture in every window', () => {
    for (const aspect of [1.2, 4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      const p = poseAt(0);
      const half = halfFor(p, aspect);
      expect(half * aspect + p.shift[0]).toBeGreaterThan(layout.x0 + layout.width + 0.02);
    }
  });

  it('each pair is the same drawing at another scale: same edges seen from the eye', async () => {
    const f = 'public/gfx/decor/sc-title.set.gz';
    if (!fs.existsSync(f)) return;
    const b = fs.readFileSync(f) as Uint8Array;
    const parts = await parseSet(b.slice().buffer as ArrayBuffer);
    // brass lines under the lower word: five bars, each ending where the next one begins
    const spans: Array<[number, number]> = [];
    const v = new THREE.Vector3();
    for (const [i, d] of layout.dist.entries()) {
      const name = i === 0 ? 'desk' : i < 3 ? 'gallery' : i === 3 ? 'signs' : 'giant';
      const g = parts.find((p) => p.name === name && p.slot === 'brass')!.geometry.getAttribute('position');
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < g.count; k++) {
        v.fromBufferAttribute(g, k);
        // front face of the bar at this distance, just above the base line
        const slope = (v.y - layout.eye[1]) / d;
        if (Math.abs(-v.z - d) > d * 0.02 || slope < layout.base - 0.002 || slope > layout.base + layout.plate + 0.002) continue;
        lo = Math.min(lo, v.x / -v.z);
        hi = Math.max(hi, v.x / -v.z);
      }
      expect(lo, name).toBeLessThan(hi);
      spans.push([lo, hi]);
    }
    for (let i = 1; i < spans.length; i++) expect(Math.abs(spans[i][0] - spans[i - 1][1]), `gap ${i}`).toBeLessThan(0.004);
    expect(spans[0][0]).toBeCloseTo(layout.x0, 1);
    expect(spans[4][1]).toBeCloseTo(layout.x0 + layout.width, 1);
  });

  it('its light belongs to this version of the room', () => {
    const f = 'public/gfx/bake/sc-title.scb';
    if (!fs.existsSync(f)) return;
    const b = fs.readFileSync(f) as Uint8Array;
    const { header } = readScbHeader(b.slice());
    expect(header.layoutHash, 'run node scripts/title/build.mjs --bake').toBe(layoutStatic(level).hash);
  });
});
