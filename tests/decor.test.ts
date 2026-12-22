/**
 * Decor library (node, no WebGL / canvas — textures are skipped, geometry is real):
 * every DecorKind builds, fits its box, shares geometry/materials across instances, scales detail
 * with the quality tier, and a level's worth of decor batches into a handful of draw calls.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { DECOR_KINDS, DECOR_PROUD, buildDecor, buildDecorParts, decorTemplate, setDecorQuality } from '../src/art/decor';
import { DecorBatch, DecorElement, decorBatchOf } from '../src/game/elements/decor';
import { DECOR_SIZE, decor, dress, onFloor, box } from '../src/levels/builders';
import type { DecorDef, DecorKind, Vec3 } from '../src/types';
import type { ElementCtx } from '../src/game/elements/types';
import { DisposeBin } from '../src/game/util';

/** Compile-time completeness: adding a DecorKind without updating this list fails tsc. */
const ALL: Record<DecorKind, true> = {
  desk: true, officeChair: true, monitor: true, laptop: true, deskLamp: true, paperStack: true, deskClutter: true,
  cubicleWall: true, filingCabinet: true, bookshelf: true, shelfUnit: true, locker: true, printer: true,
  sofa: true, armchair: true, coffeeTable: true, meetingTable: true, counter: true, barStool: true, waterCooler: true,
  coffeeMachine: true, vendingMachine: true, fridge: true, tvScreen: true, whiteboardStand: true, rug: true,
  plant: true, tallPlant: true, planter: true, hangingPlant: true,
  serverRack: true, workbench: true, toolPegboard: true, pallet: true, boxStack: true, trolley: true, trashBin: true,
  fireExtinguisher: true, ductPipe: true, column: true, railing: true, bench: true, reception: true,
  wallClock: true, pictureFrame: true, pendantLamp: true, floorLamp: true, exitSign: true, ventGrille: true, blinds: true,
  coatRack: true, projector: true, plotter: true, easel: true, paintCans: true, handTruck: true, conveyor: true,
  parcelCage: true, ladder: true, cableSpool: true, breakerPanel: true, boiler: true, pump: true, gasCylinders: true,
  oilDrum: true, workLight: true, floorFan: true, coolingUnit: true, labBench: true, warningBeacon: true, cctvCamera: true,
  stanchion: true, bodyScanner: true, xrayMachine: true, sideTable: true, pouf: true, phoneBooth: true, magazineRack: true,
  wallSconce: true, curtain: true, banner: true, tree: true, greenWall: true, sculpture: true, mobile: true,
  cardCatalog: true, libraryLadder: true, globe: true, typewriter: true, trophyCase: true, podium: true, infoTotem: true,
  fountain: true, mannequin: true, filmLight: true, scaffold: true, landmark: true,
};
const KINDS = Object.keys(ALL) as DecorKind[];

function bounds(o: THREE.Object3D): THREE.Box3 {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3();
  o.traverse((c) => { if (!/:blob$/.test(c.name) && (c as THREE.Mesh).isMesh) b.expandByObject(c); }); // painted shadows spread
  return b;
}

function within(b: THREE.Box3, size: Vec3, tol = 0.03, proud: { top?: number; front?: number } = {}): boolean {
  const half = size.map((s) => s / 2);
  const over = [0, proud.top ?? 0, proud.front ?? 0];
  return [b.min, b.max].every((c, side) => c.toArray().every((v, i) => (side ? v - over[i] : -v) <= half[i] * (1 + tol) + 0.002));
}

describe('decor library', () => {
  beforeAll(() => setDecorQuality('high'));

  it('registry covers every DecorKind', () => {
    expect([...DECOR_KINDS].sort()).toEqual([...KINDS].sort());
    for (const k of KINDS) expect(DECOR_SIZE[k], k).toHaveLength(3);
  });

  it('every kind builds, has geometry and fits its box (default size, 2 variants, odd sizes)', () => {
    for (const kind of KINDS) {
      const base = DECOR_SIZE[kind];
      const sizes: Vec3[] = [base, [base[0] * 1.6, base[1], base[2] * 1.2], [base[0] * 0.7, base[1] * 0.85, base[2] * 0.8]];
      for (const size of sizes) {
        for (const variant of [0, 1, 2]) {
          const def: DecorDef = { type: 'decor', kind, pos: [0, 0, 0], size, variant, label: kind === 'pictureFrame' ? 'Q4' : undefined };
          const o = buildDecor(def);
          let meshes = 0;
          o.traverse((c) => { if ((c as THREE.Mesh).isMesh) meshes++; });
          expect(meshes, `${kind} v${variant}`).toBeGreaterThan(0);
          const b = bounds(o);
          expect(b.isEmpty(), kind).toBe(false);
          expect(within(b, size, 0.03, DECOR_PROUD[kind]), `${kind} v${variant} size ${size.map((s) => s.toFixed(2))} bounds ${b.min.toArray().map((v) => v.toFixed(3))} ${b.max.toArray().map((v) => v.toFixed(3))}`).toBe(true);
        }
      }
    }
  }, 120_000);

  it('odd / extreme sizes never throw, stay finite and fit (robustness)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const kind of KINDS) {
      for (let i = 0; i < 6; i++) {
        const size: Vec3 = [0.08 + rnd() * 3, 0.03 + rnd() * 3, 0.03 + rnd() * 3];
        const o = buildDecor({ type: 'decor', kind, pos: [0, 0, 0], size, variant: i });
        const b = bounds(o);
        const finite = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].every(Number.isFinite);
        expect(finite, `${kind} ${size}`).toBe(true);
        expect(within(b, size, 0.03, DECOR_PROUD[kind]), `${kind} ${size.map((v) => v.toFixed(2))}`).toBe(true);
      }
    }
  }, 120_000);

  it('long-axis kinds follow the longest horizontal axis', () => {
    for (const kind of ['railing', 'ductPipe', 'bench', 'planter'] as DecorKind[]) {
      const size: Vec3 = [0.3, 1, 4];
      const b = bounds(buildDecor({ type: 'decor', kind, pos: [0, 0, 0], size }));
      expect(b.max.z - b.min.z, kind).toBeGreaterThan(3.5);
      expect(within(b, size), kind).toBe(true);
    }
  });

  it('instances share geometry and materials (template cache)', () => {
    const def: DecorDef = { type: 'decor', kind: 'officeChair', pos: [0, 0, 0], size: [0.66, 1.1, 0.66] };
    const a = buildDecor(def);
    const b = buildDecor({ ...def, pos: [5, 0, 2], size: [0.661, 1.1, 0.659] }); // same 1 cm bucket
    const ma = a.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
    const mb = b.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
    expect(ma.length).toBe(mb.length);
    for (let i = 0; i < ma.length; i++) {
      expect(ma[i].geometry).toBe(mb[i].geometry);
      expect(ma[i].material).toBe(mb[i].material);
      expect(ma[i].geometry.userData.shared).toBe(true);
      expect((ma[i].material as THREE.Material).userData.shared).toBe(true);
    }
    // the slot materials are shared across different kinds too
    const desk = buildDecor({ type: 'decor', kind: 'desk', pos: [0, 0, 0], size: [1.6, 0.75, 0.8] });
    const mats = new Set<THREE.Material>();
    for (const o of [a, desk]) o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) mats.add(m.material as THREE.Material); });
    expect(mats.size).toBeLessThan(ma.length + desk.children.length);
  });

  it('variants are deterministic and differ', () => {
    const def: DecorDef = { type: 'decor', kind: 'bookshelf', pos: [0, 0, 0], size: [0.9, 1.8, 0.32], variant: 1 };
    const t1 = decorTemplate(def, 'high');
    const t2 = decorTemplate({ ...def }, 'high');
    expect(t1).toBe(t2);
    const t3 = decorTemplate({ ...def, variant: 2 }, 'high');
    expect(t3).not.toBe(t1);
  });

  it('detail scales with quality and stays within a per-item triangle budget', () => {
    let lo = 0, hi = 0;
    for (const kind of KINDS) {
      const def: DecorDef = { type: 'decor', kind, pos: [0, 0, 0], size: DECOR_SIZE[kind] };
      const tl = decorTemplate(def, 'low');
      const th = decorTemplate(def, 'high');
      const tu = decorTemplate(def, 'ultra');
      expect(tl.triangles, kind).toBeLessThanOrEqual(th.triangles * 1.1);
      expect(th.triangles, `${kind} high`).toBeLessThan(14000);
      expect(tu.triangles, `${kind} ultra`).toBeLessThan(20000);
      lo += tl.triangles;
      hi += th.triangles;
      if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.DECOR_TRIS) console.log(`${kind.padEnd(18)} low ${String(tl.triangles).padStart(6)}  high ${String(th.triangles).padStart(6)}  ultra ${String(tu.triangles).padStart(6)}  parts ${th.parts.length}`);
    }
    expect(lo).toBeLessThan(hi);
  }, 120_000);
});

describe('decor batching (level)', () => {
  beforeAll(async () => {
    await RAPIER.init();
    setDecorQuality('high');
  });

  function ctxFor(world: RAPIER.World, root: THREE.Group): ElementCtx {
    return { world, root, bin: new DisposeBin() } as unknown as ElementCtx;
  }

  it('300 decor items draw in tens of calls and clean up', () => {
    const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
    const root = new THREE.Group();
    const ctx = ctxFor(world, root);
    const els: DecorElement[] = [];
    for (let i = 0; i < 300; i++) {
      const kind = KINDS[i % KINDS.length];
      const size = DECOR_SIZE[kind];
      els.push(new DecorElement(ctx, { type: 'decor', kind, pos: [(i % 20) * 2.5 - 25, size[1] / 2, Math.floor(i / 20) * 2.5 - 18], size, variant: i % 3, rotY: (i * 37) % 360 }));
    }
    for (const e of els) e.prime();
    const batch = decorBatchOf(root) as DecorBatch;
    expect(batch).toBeDefined();
    expect(batch.stats.items).toBe(300);
    expect(batch.stats.drawCalls).toBeLessThan(120);
    expect(batch.stats.triangles).toBeGreaterThan(10000);
    // everything is under the level root, once
    expect(root.children.includes(batch.group)).toBe(true);
    for (const e of els) e.dispose();
    expect(decorBatchOf(root)).toBeUndefined();
    expect(root.children.includes(batch.group)).toBe(false);
    world.free();
  }, 120_000);

  it('collide adds a fixed world collider of the box size', () => {
    const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
    const root = new THREE.Group();
    const e = new DecorElement(ctxFor(world, root), { type: 'decor', kind: 'desk', pos: [1, 0.375, 2], size: [1.6, 0.75, 0.8], collide: true, rotY: 90 });
    world.step();
    let n = 0;
    world.forEachCollider((c) => {
      n++;
      const he = (c.shape as RAPIER.Cuboid).halfExtents;
      expect(he.x).toBeCloseTo(0.8);
      expect(he.y).toBeCloseTo(0.375);
    });
    expect(n).toBe(1);
    e.dispose();
    let after = 0;
    world.forEachCollider(() => after++);
    expect(after).toBe(0);
    world.free();
  });
});

describe('builders decor helpers', () => {
  it('decor() defaults size and floor-standing y', () => {
    const d = decor('desk', [2, 0, 3]);
    expect(d.size).toEqual(DECOR_SIZE.desk);
    expect(d.pos[1]).toBeCloseTo(DECOR_SIZE.desk[1] / 2);
    const w = decor('wallClock', [0, 2.4, -4.9], { rotY: 0, onFloor: false });
    expect(w.pos[1]).toBeCloseTo(2.4);
    expect(onFloor('plant', 1, 2, 0.5).pos[1]).toBeCloseTo(0.5 + DECOR_SIZE.plant[1] / 2);
  });

  it('dress() hides a solid and adds a matching decor', () => {
    const s = box([1, 0.4, 2], [1.6, 0.8, 0.8], 'wood');
    const { solid, decor: dd } = dress(s, 'desk', { variant: 1 });
    expect(solid.visible).toBe(false);
    expect(solid.collide).not.toBe(false);
    expect(dd.pos).toEqual(s.pos);
    expect(dd.size).toEqual(s.size);
    expect(dd.kind).toBe('desk');
    expect(buildDecorParts(dd).parts.length).toBeGreaterThan(0);
  });
});
