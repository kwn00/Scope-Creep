/**
 * Gameplay elements beyond the engine regressions: the player-only blocker of decor, and visual parts that must
 * stay inside what the colliders allow. Real Rapier, no WebGL.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

vi.mock('../src/art', async () => {
  const T = await import('three');
  return {
    getMaterial: () => new T.MeshBasicMaterial(),
    applyBoxUVs: () => {},
    buildPropMesh: () => new T.Group(),
    makeSign: () => new T.Group(),
  };
});

import { CONFIG } from '../src/config';
import { FLAGS, GROUPS, initPhysics, QUERY } from '../src/game/physics';
import { Player } from '../src/game/player';
import { PropSystem } from '../src/game/props';
import { GrabSystem } from '../src/game/grab';
import { DecorElement, playerBlocker } from '../src/game/elements/decor';
import { DoorElement } from '../src/game/elements/door';
import { pitEdges } from '../src/game/elements/pits';
import { plateCover } from '../src/game/elements/plate';
import { mountFor, seatSign } from '../src/game/elements/sign';
import { signMaterials } from '../src/art/signs';
import { SignalBus, type ElementCtx } from '../src/game/elements/types';
import { DisposeBin, forwardFromYawPitch } from '../src/game/util';
import { DEV_LEVELS, LEVELS } from '../src/levels';
import type { DecorDef, LevelDef, SignDef } from '../src/types';

const DT = CONFIG.FIXED_DT;
vi.setConfig({ testTimeout: 60000 }); // the machine is shared, building decor templates takes seconds then
const audio = { play() {}, setScaling() {} };
const ui = { toast() {}, setHoldInfo() {} };

beforeAll(async () => {
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  await initPhysics();
});

function rig() {
  const world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
  world.timestep = DT;
  const root = new THREE.Group();
  const props = new PropSystem(world, root, audio);
  const player = new Player(world, props, audio);
  const grab = new GrabSystem(world, props, player, { ui, audio });
  const ctx: ElementCtx = { world, root, signals: new SignalBus(), player, props, grab, bin: new DisposeBin(), ui, audio, complete() {}, isComplete: () => false };
  const box = (a: number[], b: number[]) => world.createCollider(
    RAPIER.ColliderDesc.cuboid((b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2)
      .setTranslation((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2).setCollisionGroups(GROUPS.world),
  );
  const step = (forward = 0, right = 0, jump = false): void => {
    player.step({ forward, right, jump }, jump, DT);
    props.beforeStep();
    world.step();
    props.afterStep(DT);
    player.resolveOverlaps();
  };
  box([-20, -0.2, -20], [20, 0, 20]);
  return { world, props, player, grab, ctx, box, step };
}

const furniture = (over: Partial<DecorDef> = {}): DecorDef => ({ type: 'decor', kind: 'sofa', pos: [0, 0.4, -4], size: [2, 0.8, 0.9], blocksPlayer: true, ...over });

describe('DecorDef.blocksPlayer', () => {
  it('stops the player and lets them slide along it', () => {
    const r = rig();
    const el = new DecorElement(r.ctx, furniture());
    r.step();
    el.prime();
    r.player.teleport(0, 0, -1, 0, 0);
    for (let i = 0; i < 90; i++) r.step(1);
    expect(r.player.feet.z).toBeGreaterThan(-4 + 0.45 + 0.28);
    expect(r.player.feet.z).toBeLessThan(-4 + 0.45 + 0.35);
    // running at it at 45°: no sticking, the speed along it stays
    r.player.teleport(-0.9, 0, -3.1, (-45 * Math.PI) / 180, 0);
    let slowest = Infinity;
    for (let i = 0; i < 40; i++) {
      const x = r.player.feet.x;
      r.step(1);
      if (i > 12 && r.player.feet.x < 0.8) slowest = Math.min(slowest, (r.player.feet.x - x) / DT);
    }
    expect(slowest).toBeGreaterThan(CONFIG.WALK_SPEED * Math.SQRT1_2 * 0.9);
    expect(r.player.grounded).toBe(true);
  });

  it('reaches the ceiling, so nobody stands on it, and not the floor above', () => {
    const r = rig();
    const el = new DecorElement(r.ctx, furniture());
    r.step();
    el.prime();
    r.step();
    const hits = (y: number, z = 0): boolean => {
      let hit = false;
      r.world.intersectionsWithPoint({ x: 0, y, z: -4 + z }, () => { hit = true; return false; }, undefined, QUERY.playerMove);
      return hit;
    };
    expect(hits(2.45)).toBe(true);
    // arriving high up on something huge: still no way onto it, the player slides down its side
    r.player.teleport(0, 6, -2.6, 0, 0);
    for (let i = 0; i < 240; i++) r.step(1);
    expect(r.player.grounded).toBe(true);
    expect(r.player.feet.y).toBeLessThan(0.1);
    expect(r.player.feet.z).toBeGreaterThan(-3.3);

    const low = rig();
    low.box([-5, 2.8, -9], [5, 3, 1]);
    low.step();
    const c0 = playerBlocker(low.world, furniture());
    expect(c0.halfExtents()!.y * 2).toBeCloseTo(2.79, 2);
    low.step();
    let above = false;
    low.world.intersectionsWithPoint({ x: 0, y: 3.05, z: -4 }, (c) => { above ||= c.collisionGroups() === GROUPS.playerOnly; return true; });
    expect(above).toBe(false);
  });

  it('does not exist for props, the held prop, beams, plate sensors and the crosshair', () => {
    const run = (blocked: boolean): string => {
      const r = rig();
      const el = new DecorElement(r.ctx, furniture({ blocksPlayer: blocked }));
      r.props.add({ id: 'ball', kind: 'ball', pos: [0, 1.6, -2], scale: 2 });
      r.props.add({ id: 'crate', kind: 'crate', pos: [0.2, 3, -4] });
      r.step();
      el.prime();
      r.props.list[0].body.setLinvel({ x: 0.3, y: 0, z: -4 }, true);
      const log: number[] = [];
      for (let i = 0; i < 180; i++) {
        r.step();
        if (i % 20 === 0) for (const p of r.props.list) log.push(...p.curPos.toArray());
      }
      // what a held prop, the crosshair and a beam see when they look through it
      const eye = new THREE.Vector3(3, 1.6, 0), dir = forwardFromYawPitch((40 * Math.PI) / 180, -0.2, new THREE.Vector3());
      const ray = new RAPIER.Ray(eye, dir);
      for (const q of [QUERY.hold, QUERY.beam]) log.push(r.world.castRay(ray, 90, true, FLAGS.EXCLUDE_SENSORS, q)?.timeOfImpact ?? -1);
      const at = r.props.list[1].curPos.clone();
      r.player.teleport(at.x + 0.2, 0, at.z + 2.2, 0, 0);
      r.step();
      const e = r.player.eye(new THREE.Vector3());
      const look = at.clone().sub(e).normalize();
      log.push(r.grab.tryGrab(e, look, 0) === 'ok' ? 1 : 0);
      const through = forwardFromYawPitch(0.05, -0.08, new THREE.Vector3());
      for (let i = 0; i < 5; i++) r.grab.update(e, through, 0, DT);
      log.push(r.grab.scale);
      return log.map((v) => v.toFixed(5)).join();
    };
    expect(run(true)).toBe(run(false));
  });

  it('shares no group bit with anything but the two player queries', () => {
    const member = GROUPS.playerOnly >>> 16;
    for (const [name, g] of Object.entries({ ...GROUPS, ...QUERY })) {
      if (name === 'playerOnly' || name === 'playerMove' || name === 'playerWorld' || name === 'world') continue;
      expect([name, (g & 0xffff & member) !== 0 && ((g >>> 16) & GROUPS.playerOnly) !== 0]).toEqual([name, false]);
    }
    // a world solid's filter is everything, but fixed bodies never touch each other and it queries nothing
    expect((GROUPS.world >>> 16) & GROUPS.playerOnly & 0xffff).toBe(0);
  });

  it('never appears together with gameplay: decor that collides is frozen, blockers are not colliders', () => {
    for (const { level } of [...LEVELS, ...DEV_LEVELS]) {
      for (const e of level.elements) if (e.type === 'decor' && e.blocksPlayer) expect([level.id, e.kind, e.collide ?? false]).toEqual([level.id, e.kind, false]);
    }
  });
});

describe('element visuals', () => {
  it('a lifting door never shows above its lintel, and its free edge is the collider edge', () => {
    const r = rig();
    const door = new DoorElement(r.ctx, { type: 'door', id: 'd', pos: [0, 0, 0], width: 1.6, height: 2.6, requires: ['s'] });
    door.prime();
    const panels: THREE.Object3D[] = [];
    r.ctx.root.traverse((o) => { if (o.name === 'door-panel') panels.push(o); });
    expect(panels.length).toBe(2);
    r.ctx.signals.set('s', true);
    for (let i = 0; i < 30; i++) {
      door.update(DT);
      r.world.step();
      door.render(DT);
      r.ctx.root.updateMatrixWorld(true);
      const b = new THREE.Box3();
      for (const p of panels) p.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        b.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
      });
      expect(b.max.y).toBeLessThan(2.6);
      expect(b.min.y).toBeCloseTo(Math.min(2.596, 2.6 * door.openness), 1);
    }
  });

  it('signs are seated on the wall right behind them, and only there', () => {
    const wall = { pos: [0, 2, -1.1] as [number, number, number], size: [6, 4, 0.2] as [number, number, number], material: 'wall' as const };
    const sign = { type: 'sign' as const, pos: [1, 1.5, -0.98] as [number, number, number], size: [1, 1] as [number, number], text: 'x' };
    expect(seatSign(sign, [wall])[2]).toBeCloseTo(-1, 6);
    expect(seatSign({ ...sign, pos: [1, 1.5, -0.9] }, [wall])[2]).toBe(-0.9);
    expect(seatSign({ ...sign, rotY: 180 }, [wall])[2]).toBe(-0.98);
  });

  it('sheets hang on what suits the surface: magnets, tape, pins; a level can say otherwise', () => {
    const memo: SignDef = { type: 'sign', pos: [0, 1.5, 0.05], rotY: 0, size: [0.8, 0.5], text: 'memo' };
    const on = (material: string): Pick<LevelDef, 'solids' | 'elements'> => ({ solids: [{ pos: [0, 1.5, 0], size: [2, 1.2, 0.08], material }] as unknown as LevelDef['solids'], elements: [] });
    expect(mountFor(memo, on('whiteboard'))).toBe('magnet');
    expect(mountFor(memo, on('glass'))).toBe('tape');
    expect(mountFor(memo, on('cork'))).toBe('pin');
    expect(mountFor(memo, on('drywall'))).toBeUndefined();
    expect(mountFor({ ...memo, mount: 'clip' }, on('glass'))).toBe('clip');
    expect(mountFor({ ...memo, pos: [6, 1.5, 0.05] }, on('glass'))).toBeUndefined();
  });

  it('the soft shadow behind a sheet can never be pulled in front of it', () => {
    let shadow: THREE.Material | undefined;
    const kit = { material(slot: string, m: THREE.Material) { if (slot === 'sign:shadow') shadow = m; return kit; } };
    signMaterials(new THREE.Texture(), null).use(kit as unknown as Parameters<ReturnType<typeof signMaterials>['use']>[0]);
    // a slope factor moves it by millimetres when seen at an angle, more than the sheet stands off the wall
    expect(shadow?.depthWrite).toBe(false);
    expect(shadow?.polygonOffsetFactor).toBe(0);
  });

  it('pit edges are found where people can stand', () => {
    const of = (id: string) => pitEdges(LEVELS.find((l) => l.level.id === id)!.level.solids);
    const e = of('sc-104');
    expect(e.length).toBe(4); // two chasms with two landings each; the strips under the side walls do not count
    expect(e.every((x) => Math.abs(x.pos[1]) < 0.01)).toBe(true);
    expect(of('sc-110').length).toBe(2);
    expect(of('sc-101').length).toBe(0);
  });
});

describe('plates under an invisible slab', () => {
  it('are raised to the top of the slab, all others lie on the floor', () => {
    const lifted: string[] = [];
    for (const { level } of [...LEVELS, ...DEV_LEVELS]) for (const e of level.elements) {
      if (e.type !== 'plate') continue;
      const c = plateCover(e, level.solids);
      if (!c) continue;
      lifted.push(e.id);
      expect(c.top).toBeCloseTo(0.12, 5);
      // the tread has to reach the edge of what the feet and props stand on
      expect(c.size[0] - (e.size ?? [1.4, 1.4])[0]).toBeLessThan(0.1);
    }
    expect(lifted.sort()).toEqual(['p1', 'p2', 'p3', 'pBadge']);
  });
});
