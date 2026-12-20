import { describe, expect, it } from 'vitest';
import { MAX_STEP_RISE, box, doorFor, floor, pit, platform, prop, ramp, room, stairs, wall, wallSign, exitAt, facing, type RoomSpec } from '../src/levels/builders';
import { propHalfHeight } from '../src/catalog';
import type { SolidDef, Vec3 } from '../src/types';

const aabb = (s: SolidDef) => ({
  min: [s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2] as Vec3,
  max: [s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2] as Vec3,
});
/** Strict overlap (touching faces do not count). */
const overlaps = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }) =>
  [0, 1, 2].every((i) => a.min[i] < b.max[i] - 1e-6 && b.min[i] < a.max[i] - 1e-6);

describe('builders', () => {
  it('box / floor produce the requested extents', () => {
    expect(box([1, 2, 3], [4, 5, 6], 'wood')).toMatchObject({ pos: [1, 2, 3], size: [4, 5, 6], material: 'wood' });
    const f = floor(-2, -3, 2, 3, { y: 1 });
    expect(aabb(f).max[1]).toBeCloseTo(1);
    expect(aabb(f).min[0]).toBeCloseTo(-2);
    expect(f.material).toBe('carpet');
    expect(aabb(platform(0, 0, 1, 1, 1.5)).max[1]).toBeCloseTo(1.5);
  });

  it('room doorway gaps match doorFor exactly (all four sides)', () => {
    for (const side of ['n', 's', 'e', 'w'] as const) {
      const at = side === 'n' || side === 's' ? 1.5 : -4;
      const R: RoomSpec = { x0: -5, z0: -10, x1: 5, z1: 0, height: 4, doors: [{ side, at, width: 1.6, height: 2.5 }] };
      const solids = room(R).filter((s) => s.collide !== false);
      const d = doorFor(R, R.doors![0], { id: 'd', requires: [] });
      // The door slab volume (0.2 thick) must not intersect any colliding wall …
      const alongX = d.rotY === 0;
      const slab = {
        min: [d.pos[0] - (alongX ? d.width / 2 : 0.1), d.pos[1] + 0.001, d.pos[2] - (alongX ? 0.1 : d.width / 2)] as Vec3,
        max: [d.pos[0] + (alongX ? d.width / 2 : 0.1), d.pos[1] + d.height - 0.001, d.pos[2] + (alongX ? 0.1 : d.width / 2)] as Vec3,
      };
      const hits = solids.filter((s) => overlaps(aabb(s), slab) && aabb(s).max[1] > 0.001);
      expect(hits, `side ${side}`).toEqual([]);
      // … but walls must hug both jambs and the lintel (no light gaps around the door).
      const grow = (e: number) => ({ min: slab.min.map((v) => v - e) as Vec3, max: slab.max.map((v) => v + e) as Vec3 });
      const neighbours = solids.filter((s) => overlaps(aabb(s), grow(0.01)) && aabb(s).max[1] > 0.01);
      expect(neighbours.length, `side ${side} neighbours`).toBeGreaterThanOrEqual(3);
      // Door sits in the wall's centre plane.
      if (side === 'n') expect(d.pos[2]).toBeCloseTo(-10.1);
      if (side === 's') expect(d.pos[2]).toBeCloseTo(0.1);
      if (side === 'w') expect(d.pos[0]).toBeCloseTo(-5.1);
      if (side === 'e') expect(d.pos[0]).toBeCloseTo(5.1);
    }
  });

  it('omitted walls are not built and slabs do not extend under them', () => {
    const R: RoomSpec = { x0: 0, z0: 0, x1: 4, z1: 4, height: 3, omit: ['s'], lights: false, trim: false };
    const solids = room(R);
    const fl = solids.find((s) => s.material === 'carpet')!;
    expect(aabb(fl).max[2]).toBeCloseTo(4);
    expect(aabb(fl).min[2]).toBeCloseTo(-0.2);
    expect(solids.some((s) => s.material === 'wall' && aabb(s).min[2] >= 4 - 1e-6)).toBe(false);
  });

  it('wall openings leave sills, lintels and glass', () => {
    const parts = wall([0, 0], [10, 0], { height: 3, openings: [{ at: 5, width: 2, height: 1, sill: 1, glass: true }] });
    expect(parts.some((p) => p.material === 'glass')).toBe(true);
    expect(parts.length).toBe(5); // left, right, sill, lintel, glass
  });

  it('stairs respect the step height and rise to the top', () => {
    expect(() => stairs({ x: 0, z: 0, dir: 'n', width: 2, rise: 1.2, steps: 3 })).toThrow();
    // 0.2 m risers are never auto-stepped by the player: rejected (MAX_STEP_RISE = 0.18).
    expect(() => stairs({ x: 0, z: 0, dir: 'n', width: 2, rise: 1.2, steps: 6 })).toThrow();
    expect(MAX_STEP_RISE).toBeLessThanOrEqual(0.18);
    const s = stairs({ x: 0, z: 0, dir: 'n', width: 2, rise: 1.2, steps: 8, run: 0.4 });
    expect(s).toHaveLength(8);
    expect(Math.max(...s.map((b) => aabb(b).max[1]))).toBeCloseTo(1.2);
    expect(Math.min(...s.map((b) => aabb(b).min[2]))).toBeCloseTo(-3.2);
  });

  it('pit leaves the hole free of colliding geometry', () => {
    const hole = { x0: -1, z0: -3, x1: 1, z1: -1 };
    const parts = pit({ x0: -4, z0: -6, x1: 4, z1: 2, hole }).filter((p) => p.collide !== false);
    const column = { min: [-0.99, -7.9, -2.99] as Vec3, max: [0.99, 5, -1.01] as Vec3 };
    expect(parts.filter((p) => overlaps(aabb(p), column))).toEqual([]);
  });

  it('pit: each chasm face is ONE collider from the shaft bottom up to the floor top', () => {
    const hole = { x0: -1, z0: -3, x1: 1, z1: -1 };
    const parts = pit({ x0: -4, z0: -6, x1: 4, z1: 2, hole, depth: 8 }).filter((p) => p.collide !== false);
    const faces = [
      { axis: 0, at: hole.x0, side: 'max', span: [hole.z0, hole.z1], other: 2 },
      { axis: 0, at: hole.x1, side: 'min', span: [hole.z0, hole.z1], other: 2 },
      { axis: 2, at: hole.z0, side: 'max', span: [hole.x0, hole.x1], other: 0 },
      { axis: 2, at: hole.z1, side: 'min', span: [hole.x0, hole.x1], other: 0 },
    ] as const;
    for (const f of faces) {
      // colliders whose face lies in the chasm wall plane and covers part of the hole edge
      const onFace = parts.filter((p) => {
        const b = aabb(p);
        const plane = f.side === 'max' ? b.max[f.axis] : b.min[f.axis];
        return Math.abs(plane - f.at) < 1e-6 && b.max[f.other] > f.span[0] + 1e-6 && b.min[f.other] < f.span[1] - 1e-6 && b.max[1] > -8 + 1e-6;
      });
      expect(onFace, `face ${f.axis}@${f.at}`).toHaveLength(1);
      const b = aabb(onFace[0]);
      expect(b.min[1]).toBeCloseTo(-8);
      expect(b.max[1]).toBeCloseTo(0);
      expect(b.min[f.other]).toBeLessThanOrEqual(f.span[0] + 1e-6);
      expect(b.max[f.other]).toBeGreaterThanOrEqual(f.span[1] - 1e-6);
    }
    // The floor around the hole is still fully covered by colliders with their top at y = 0.
    const tops = parts.filter((p) => Math.abs(aabb(p).max[1]) < 1e-6);
    const area = tops.reduce((a, p) => a + p.size[0] * p.size[2], 0);
    expect(area).toBeCloseTo(8 * 8 - 2 * 2);
  });

  it('ramp top surface passes through the mid height', () => {
    const r = ramp({ x0: -1, z0: -4, x1: 1, z1: 0, y0: 0, y1: 1, dir: 'n' });
    const t = r.size[1];
    const theta = Math.atan2(1, 4);
    // centre + normal * t/2 = top-surface centre
    expect(r.pos[1] + Math.cos(theta) * t / 2).toBeCloseTo(0.5, 3);
    expect(r.rot![0]).toBeGreaterThan(0);
  });

  it('prop() rests props on the floor', () => {
    expect(prop('c', 'crate', 1, 2).pos[1]).toBeCloseTo(propHalfHeight('crate'), 2);
    expect(prop('c', 'crate', 1, 2, { scale: 3, y: 1 }).pos[1]).toBeCloseTo(1 + 3 * propHalfHeight('crate'), 2);
  });

  it('wallSign / exitAt / facing orientations', () => {
    const R = { x0: -2, z0: -2, x1: 2, z1: 2 };
    expect(wallSign(R, 'n', 0, 2, [1, 1], 'x').rotY).toBe(0);
    expect(wallSign(R, 's', 0, 2, [1, 1], 'x').rotY).toBe(180);
    expect(wallSign(R, 'w', 0, 2, [1, 1], 'x').rotY).toBe(90);
    expect(wallSign(R, 'e', 0, 2, [1, 1], 'x').rotY).toBe(-90);
    expect(exitAt(0, 0, 's').rotY).toBe(0);
    expect(exitAt(0, 0, 'n').rotY).toBe(180);
    expect(facing('w')).toBe(90);
  });
});
