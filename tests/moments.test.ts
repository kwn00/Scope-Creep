/**
 * The effects around the moments of play only look: the same scene, simulated with everything drawn and with nothing
 * drawn, ends bit for bit in the same place. Real Rapier, no WebGL.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

vi.mock('../src/art', async () => {
  const T = await import('three');
  return { getMaterial: () => new T.MeshBasicMaterial(), applyBoxUVs: () => {}, buildPropMesh: () => new T.Group(), makeSign: () => new T.Group() };
});

import { CONFIG } from '../src/config';
import { GROUPS, initPhysics } from '../src/game/physics';
import { Player } from '../src/game/player';
import { PropSystem } from '../src/game/props';
import { GrabSystem } from '../src/game/grab';
import { BeamElement } from '../src/game/elements/beam';
import { DoorElement } from '../src/game/elements/door';
import { ExitElement } from '../src/game/elements/exit';
import { PlateElement } from '../src/game/elements/plate';
import { SignalBus, type ElementCtx, type GameElement } from '../src/game/elements/types';
import { DisposeBin, forwardFromYawPitch } from '../src/game/util';
import type { Game } from '../src/game/Game';
import { sizeText } from '../src/ui/world/guide';
import { WorldFx } from '../src/ui/world/fx';

const DT = CONFIG.FIXED_DT;
const audio = { play() {}, setScaling() {} };
const ui = { toast() {}, setHoldInfo() {} };

beforeAll(async () => {
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  await initPhysics();
});

function scene() {
  const world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
  world.timestep = DT;
  world.numSolverIterations = 8;
  const root = new THREE.Group();
  const props = new PropSystem(world, root, audio);
  const player = new Player(world, props, audio);
  const grab = new GrabSystem(world, props, player, { ui, audio });
  let done = false;
  const ctx: ElementCtx = { world, root, signals: new SignalBus(), player, props, grab, bin: new DisposeBin(), ui, audio, complete() { done = true; }, isComplete: () => done };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setCollisionGroups(GROUPS.world));
  box(0, -0.1, 0, 60, 0.2, 60);
  box(0, 4, -12, 20, 8, 0.4);
  const crate = props.add({ id: 'c', kind: 'crate', pos: [0, 0.25, -1.6] });
  const ball = props.add({ id: 'b', kind: 'ball', pos: [2.5, 0.12, -9] });
  const plate = new PlateElement(ctx, { type: 'plate', id: 'p', pos: [0, 0, -10], size: [3, 3], minMass: 300, signal: 's' }, { x: 0, z: 0 });
  const door = new DoorElement(ctx, { type: 'door', id: 'd', pos: [6, 0, -6], width: 1.6, height: 2.6, requires: ['s'] });
  const beam = new BeamElement(ctx, { type: 'beam', id: 'l', from: [-6, 1, -10], to: [6, 1, -10], signal: 'cut', activeWhen: 'blocked' });
  const exit = new ExitElement(ctx, { type: 'exit', pos: [0, 0, 6], rotY: 180 });
  player.teleport(0, 0, 0, 0, 0);
  const elements: GameElement[] = [plate, beam, door, exit];
  return { world, props, player, grab, elements, crate, ball, plate, door, beam, exit, root };
}

/** Pick the box up, make it large against the far wall, drop it on the plate, walk into the lift. */
function play(draw: boolean) {
  const s = scene();
  const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
  // as much of the game as the effects look at
  const game = {
    scene: new THREE.Scene(), camera: cam, mode: 'playing', toScreen: false, decorate: null as ((dt: number) => void) | null,
    runtime: { ...s, env: { grade: { exposure: 1 } }, doors: [s.door], lighting: { ambientAt: () => false } },
  };
  const fx = draw ? new WorldFx(game as unknown as Game) : null;
  fx?.play(true);
  fx?.arrive();
  let airborne = 0, contradictions = 0;
  const opened: number[] = [];
  const eye = new THREE.Vector3(), dir = new THREE.Vector3();
  const log: number[] = [];
  let time = 0;
  const step = (forward = 0): void => {
    const p = s.player;
    p.step({ forward, right: 0, jump: false }, false, DT);
    p.eye(eye);
    forwardFromYawPitch(p.yaw, p.pitch, dir);
    s.grab.update(eye, dir, p.yaw, DT);
    s.props.beforeStep();
    s.world.step();
    s.props.afterStep(DT);
    p.resolveOverlaps();
    for (const e of s.elements) e.update?.(DT);
    if (draw) {
      time += DT;
      s.props.render(1);
      s.grab.render(eye, dir, p.yaw, 1);
      for (const e of s.elements) e.render?.(DT, time);
      // the dial may lag behind while it counts, but it never says the opposite of the light
      const shown = parseInt(s.plate.readoutText, 10);
      if (s.plate.active ? shown < 300 : shown >= 300 && s.plate.total < 300) contradictions++;
      const [x, , z] = s.player.feet.toArray();
      if (z > 6 - 0.8 - 0.45 && Math.abs(x) < 0.8) opened.push(s.exit.doorsOpen);
      cam.position.copy(eye);
      cam.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      cam.updateMatrixWorld();
      game.decorate!(DT);
      airborne = Math.max(airborne, fx!.airborne);
    }
    for (const b of [s.crate.body, s.ball.body, p.body]) {
      const t = b.translation(), r = b.rotation();
      log.push(t.x, t.y, t.z, r.x, r.y, r.z, r.w);
    }
    log.push(s.plate.total, s.plate.active ? 1 : 0, s.door.openness, s.beam.blocked ? 1 : 0);
  };
  s.world.step();
  for (const e of s.elements) e.prime?.();
  for (let i = 0; i < 10; i++) step();
  s.player.setLook(0, -0.72);
  s.player.eye(eye);
  expect(s.grab.tryGrab(eye, forwardFromYawPitch(0, -0.72, dir), 0)).toBe('ok');
  for (let i = 0; i < 40; i++) {
    s.player.setLook(0, -0.72 + 0.74 * (i / 39));
    step();
  }
  s.player.eye(eye);
  expect(s.grab.drop(eye, forwardFromYawPitch(0, s.player.pitch, dir), 0)).toBe(true);
  for (let i = 0; i < 120; i++) step();
  s.player.setLook(Math.PI, 0);
  for (let i = 0; i < 110; i++) step(1);
  expect(draw === (game.decorate !== null)).toBe(true); // an error would have switched them off
  return { ...s, log, airborne, fx, contradictions, opened };
}

describe('effects', () => {
  it('leave every mesh as they found it', () => {
    const s = play(true);
    s.fx!.play(false);
    s.props.render(1);
    for (const p of [s.crate, s.ball]) {
      expect(p.mesh.scale.toArray()).toEqual([p.scale, p.scale, p.scale]);
      expect(p.mesh.position.distanceTo(p.curPos)).toBeLessThan(1e-9);
    }
  });

  it('never change what happens', () => {
    const seen = play(true), blind = play(false);
    expect(seen.plate.active).toBe(true);
    expect(seen.door.openness).toBe(1);
    expect(seen.beam.blocked).toBe(true);
    expect(seen.airborne).toBeGreaterThan(40);
    expect(seen.contradictions).toBe(0);
    // whoever walks up to the lift finds it open
    expect(seen.exit.car.yaw).toBeCloseTo(Math.PI, 6);
    expect(seen.opened.length).toBeGreaterThan(3);
    expect(Math.min(...seen.opened)).toBe(1);
    expect(seen.log.length).toBe(blind.log.length);
    expect(seen.log.every((v, i) => Object.is(v, blind.log[i]))).toBe(true);
  });

  it('a still picture shows where everything ends up', () => {
    const s = play(true);
    for (const e of s.elements) e.render?.(0, 30);
    const pad = s.root.getObjectByName('plate:p')!.children[0];
    expect(pad.position.y).toBeCloseTo(-0.02, 6);
    expect(s.plate.readoutText).toBe(`${Math.round(s.crate.mass)} / 300 kg`);
  });

  it('what rests on a plate is drawn where the pad is drawn', () => {
    const s = play(true);
    s.props.render(1);
    for (const e of s.elements) e.render?.(DT, 30);
    const pad = s.root.getObjectByName('plate:p')!.children[0].position.y;
    const half = 0.25 * s.crate.scale;
    // pad top 6 cm above its origin, 4 mm for the solver's contact
    expect(Math.abs(s.crate.mesh.position.y - half - (pad + 0.06))).toBeLessThan(0.004);
  });

  it('writes sizes the way a drawing does', () => {
    expect([0.004, 0.06, 0.854, 0.996, 1.724, 9.96, 12.44].map(sizeText)).toEqual(['1 cm', '6 cm', '85 cm', '1.00 m', '1.72 m', '10.0 m', '12.4 m']);
  });
});
