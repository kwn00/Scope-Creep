/**
 * Automatic architectural detail: runs the pure generator (no WebGL, no materials) over every level
 * and tier and checks budgets, determinism and gameplay keep-out zones.
 */
import { describe, expect, it } from 'vitest';
import { DEV_LEVELS, LEVELS } from '../../levels';
import type { Quality } from '../../types';
import { overlaps } from './analyze';
import { generateDetail } from './index';

const ALL = [...LEVELS, ...DEV_LEVELS];
const TIERS: Quality[] = ['low', 'medium', 'high', 'ultra'];
/** Fixture tags that must never sit inside a gameplay keep-out zone. */
const FIXTURE_TAGS = new Set(['wallFixture', 'ceilFixture', 'cornerGuard']);

describe('detail generator', () => {
  for (const m of ALL) {
    const def = m.level;
    it(`${def.id}: stays within budget on every tier`, () => {
      let prevTris = -1;
      for (const q of TIERS) {
        const ctx = generateDetail(def, q);
        const buckets = Object.keys(ctx.B.summary()).length;
        expect(buckets).toBeLessThanOrEqual(30);
        expect(ctx.B.triangles).toBeLessThan(80_000);
        if (q === 'low' || q === 'high') {
          expect(ctx.B.triangles).toBeGreaterThan(prevTris);
          prevTris = ctx.B.triangles;
        }
      }
    });

    it(`${def.id}: is deterministic`, () => {
      const a = generateDetail(def, 'high');
      const b = generateDetail(def, 'high');
      expect(b.B.summary()).toEqual(a.B.summary());
      expect(b.stats).toEqual(a.stats);
    });

    it(`${def.id}: frames every door and keeps fixtures out of gameplay zones`, () => {
      const ctx = generateDetail(def, 'ultra');
      const doors = def.elements.filter((e) => e.type === 'door').length;
      // a level with casings of the architecture kit gets none here
      if (doors > 0 && !def.visual?.arch?.some((p) => p.kind === 'surround' && p.to !== 'windows')) expect(ctx.stats.casing ?? ctx.stats.storefront ?? 0).toBeGreaterThan(0);
      const zones = ctx.a.zones.filter((z) => z.why !== 'prop');
      for (const p of ctx.placed) {
        if (!FIXTURE_TAGS.has(p.tag)) continue;
        const hit = zones.find((z) => overlaps(z, p, 0));
        expect(hit, `${p.tag} at ${p.x0.toFixed(2)},${p.y0.toFixed(2)},${p.z0.toFixed(2)} in ${hit?.why} zone`).toBeUndefined();
      }
    });
  }
});
