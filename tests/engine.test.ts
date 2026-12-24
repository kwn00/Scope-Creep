/**
 * Deterministic engine regressions (node, real Rapier, no WebGL): art is mocked, everything else is
 * the shipping code. Covers the player controller on plate pads / kinematic bodies / seams, the
 * forced-perspective hold search vs. thin glass and fields, and plate mass counting.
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
import { GROUPS, initPhysics } from '../src/game/physics';
import { Player } from '../src/game/player';
import { PropSystem } from '../src/game/props';
import { GrabSystem } from '../src/game/grab';
import { PlateElement } from '../src/game/elements/plate';
import { DoorElement } from '../src/game/elements/door';
import { SignalBus, type ElementCtx } from '../src/game/elements/types';
import { DisposeBin, forwardFromYawPitch } from '../src/game/util';
import type { MoveInput } from '../src/game/input';
import type { PlateDef, PropDef } from '../src/types';

const DT = CONFIG.FIXED_DT;
const audio = { play() {}, setScaling() {} };
const ui = { toast() {}, setHoldInfo() {} };

beforeAll(async () => {
  // PlateElement draws its readout on a canvas; node has no DOM (getContext → null skips drawing).
  (globalThis as { document?: unknown }).document ??= {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  };
  await initPhysics();
});

interface Rig {
  world: RAPIER.World;
  props: PropSystem;
  player: Player;
  grab: GrabSystem;
  ctx: ElementCtx;
  elements: { update?(dt: number): void }[];
  step(input?: Partial<MoveInput>, jump?: boolean): void;
}

function rig(): Rig {
  const world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
  world.timestep = DT;
  const root = new THREE.Group();
  const props = new PropSystem(world, root, audio);
  const player = new Player(world, props, audio);
  const grab = new GrabSystem(world, props, player, { ui, audio });
  const ctx: ElementCtx = {
    world, root, signals: new SignalBus(), player, props, grab, bin: new DisposeBin(), ui, audio,
    complete() {}, isComplete: () => false,
  };
  const elements: Rig['elements'] = [];
  const r: Rig = {
    world, props, player, grab, ctx, elements,
    step(input = {}, jump = false) {
      player.step({ forward: input.forward ?? 0, right: input.right ?? 0, jump }, jump, DT);
      props.beforeStep();
      world.step();
      props.afterStep(DT);
      player.resolveOverlaps();
      for (const e of elements) e.update?.(DT);
    },
  };
  return r;
}

/** Fixed box collider from min/max corners (world group). */
function solid(world: RAPIER.World, a: [number, number, number], b: [number, number, number], groups: number = GROUPS.world): RAPIER.Collider {
  const h = [0, 1, 2].map((i) => Math.abs(b[i] - a[i]) / 2);
  const c = [0, 1, 2].map((i) => (a[i] + b[i]) / 2);
  return world.createCollider(RAPIER.ColliderDesc.cuboid(h[0], h[1], h[2]).setTranslation(c[0], c[1], c[2]).setCollisionGroups(groups));
}

/** Walk `n` steps; returns the longest run of steps with (almost) no horizontal motion after the run-up. */
function walk(r: Rig, n: number, input: Partial<MoveInput>, stopAt?: (p: THREE.Vector3) => boolean): number {
  let still = 0, worst = 0;
  const prev = r.player.feet.clone();
  for (let i = 0; i < n; i++) {
    r.step(input);
    const mv = Math.hypot(r.player.feet.x - prev.x, r.player.feet.z - prev.z);
    if (i > 8 && mv < 0.005) worst = Math.max(worst, ++still); else still = 0;
    prev.copy(r.player.feet);
    if (stopAt?.(r.player.feet)) break;
  }
  return worst;
}

function plateDef(over: Partial<PlateDef> = {}): PlateDef {
  return { type: 'plate', id: 'p', pos: [0, 0, -4], size: [2.4, 2.4], minMass: 400, signal: 's', ...over };
}

describe('player controller', () => {
  it('can jump out of a slot that is too narrow to fall into', () => {
    // a low box half a metre from a wall: the round foot of the capsule hangs between two edges, both too steep to stand on
    const r = rig();
    solid(r.world, [-10, -1, -10], [10, 0, 10]);
    solid(r.world, [-3, 0, -3], [3, 0.8, -1]);
    solid(r.world, [-3, 0, -0.45], [3, 0.8, 2]);
    r.player.teleport(0, 1.0, -0.725, Math.PI / 2, 0);
    for (let i = 0; i < 90; i++) r.step();
    const y = r.player.feet.y;
    expect(y).toBeGreaterThan(0.3); // hangs
    let top = y;
    for (let i = 0; i < 60; i++) {
      r.step({}, i % 20 === 0);
      top = Math.max(top, r.player.feet.y);
    }
    expect(top).toBeGreaterThan(y + 0.8);
  });

  it('walks straight across a pressure plate (pad at rest and moving) without freezing', () => {
    for (const toggling of [false, true]) {
      const r = rig();
      solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
      const def = plateDef();
      const plate = new PlateElement(r.ctx, def, { x: 0, z: 0 });
      r.elements.push(plate);
      r.player.teleport(0.3, 0, -1, 0, 0); // yaw 0 = walk toward −z, across the plate at z ∈ [−5.2, −2.8]
      let still = 0, worst = 0;
      for (let i = 0; i < 150 && r.player.feet.z > -7; i++) {
        if (toggling && i % 9 === 0) plate.def.minMass = (i / 9) % 2 ? 0 : 400; // pad keeps sinking / rising
        const z0 = r.player.feet.z;
        r.step({ forward: 1 });
        if (i > 8 && Math.abs(r.player.feet.z - z0) < 0.005) worst = Math.max(worst, ++still); else still = 0;
      }
      expect(r.player.feet.z, `toggling=${toggling}`).toBeLessThan(-7);
      expect(worst, `toggling=${toggling}`).toBeLessThanOrEqual(1);
    }
  });

  it('walks across a raw kinematic slab that is re-driven every step (no toi-0 freeze)', () => {
    const r = rig();
    solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
    const body = r.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.03, -4));
    r.world.createCollider(RAPIER.ColliderDesc.cuboid(1.2, 0.03, 1.2).setCollisionGroups(GROUPS.world), body);
    r.elements.push({ update: () => body.setNextKinematicTranslation({ x: 0, y: 0.03, z: -4 }) });
    r.player.teleport(0, 0, -1, 0, 0);
    const worst = walk(r, 150, { forward: 1 }, (p) => p.z < -7);
    expect(r.player.feet.z).toBeLessThan(-7);
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('slides along a closed door (and a wall) while pushing into it, staying grounded', () => {
    const r = rig();
    solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
    solid(r.world, [-10, 0, -12.2], [-0.8, 3, -12]);
    solid(r.world, [0.8, 0, -12.2], [10, 3, -12]);
    const door = new DoorElement(r.ctx, { type: 'door', id: 'd', pos: [0, 0, -12.1], width: 1.6, height: 2.4, requires: ['never'] });
    door.prime();
    r.elements.push(door);
    r.player.teleport(-3, 0, -11.6, -90 * (Math.PI / 180), 0); // facing +x, the wall/door on the left
    for (let i = 0; i < 4; i++) r.step();
    let ungrounded = 0;
    const worst = walk(r, 110, { forward: 1, right: -0.4 }, (p) => { if (!r.player.grounded) ungrounded++; return p.x > 3; });
    expect(r.player.feet.x).toBeGreaterThan(3);
    expect(worst).toBeLessThanOrEqual(1);
    expect(ungrounded).toBe(0);
  });

  it('is never "grounded" on seams of a vertical face: no mid-air re-jumps across a chasm', () => {
    const r = rig();
    // Floors either side of a 4 m chasm (too wide for a running jump), x ∈ [0, 4].
    solid(r.world, [-20, -0.2, -6], [0, 0, 6]);
    solid(r.world, [4, -0.2, -6], [24, 0, 6]);
    // The wall the player hugs (z = −1 face) is three coplanar stacked boxes, like a room wall over
    // a floor strip over a shaft wall.
    solid(r.world, [-20, 0, -1.2], [24, 5, -1]);
    solid(r.world, [-20, -0.2, -1.2], [24, 0, -1]);
    solid(r.world, [-20, -9, -1.2], [24, -0.2, -1]);
    r.player.teleport(-4, 0, -0.69, -90 * (Math.PI / 180), 0); // facing +x, the wall on the left
    let midAirGround = 0, crossed = false;
    for (let i = 0; i < 300; i++) {
      const g = r.player.grounded;
      if (g && r.player.feet.y < -0.05) midAirGround++;
      r.step({ forward: 1, right: -0.3 }, g);
      if (r.player.feet.x > 4.3 && r.player.feet.y > -0.3) crossed = true;
    }
    expect(midAirGround).toBe(0);
    expect(crossed).toBe(false);
    expect(r.player.feet.y).toBeLessThan(-2);
  });

  it('still jumps onto a 1.2 m ledge and lands grounded on it', () => {
    const r = rig();
    solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
    solid(r.world, [-2, 0, -6], [2, 1.2, -3]);
    r.player.teleport(0, 0, -2.6, 0, 0);
    for (let i = 0; i < 4; i++) r.step();
    r.step({ forward: 1 }, true);
    for (let i = 0; i < 60; i++) r.step({ forward: 1 });
    expect(r.player.grounded).toBe(true);
    expect(r.player.feet.y).toBeCloseTo(1.2, 1);
  });
});

describe('forced-perspective hold search', () => {
  function holdRig(barrier: 'glass' | 'field') {
    const r = rig();
    solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
    // A thin pane (glass: world group; field: props-only group) whose near face is at z = −0.33.
    solid(r.world, [-5, 0, -0.37], [5, 4, -0.33], barrier === 'glass' ? GROUPS.world : GROUPS.field);
    solid(r.world, [1.2, 0, -0.3], [1.8, 1.25, 0.3]); // shelf under the crate
    const def: PropDef = { id: 'c', kind: 'crate', pos: [1.5, 1.25 + 0.25 + 0.002, 0] };
    const prop = r.props.add(def);
    r.player.teleport(0, -50, 0); // out of the way
    r.world.step();
    r.props.afterStep(DT);
    const eye = new THREE.Vector3(0, 1.6, 0);
    const toCrate = new THREE.Vector3(1.5, 1.502, 0).sub(eye).normalize();
    expect(r.grab.tryGrab(eye, toCrate, -Math.PI / 2, true)).toBe('ok');
    return { r, prop, eye };
  }

  for (const barrier of ['glass', 'field'] as const) {
    it(`never puts a held prop beyond the first crosshair hit (${barrier})`, () => {
      const { r, prop, eye } = holdRig(barrier);
      const dir = forwardFromYawPitch(0, 0, new THREE.Vector3()); // straight at the pane, T = 0.33
      for (const k of [r.grab.k, 0.2, 0.05]) { // as grabbed, and "shrunk" props (MIN_SCALE / k ≫ T)
        r.grab.k = k;
        r.grab.update(eye, dir, 0, DT);
        expect(prop.curPos.z, `k=${k}`).toBeGreaterThan(-0.33);
        expect(r.grab.placementFree, `k=${k}`).toBe(false);
        expect(r.grab.drop(eye, dir, 0), `k=${k}`).toBe(false); // "no room": still held
        expect(r.grab.held).toBe(prop);
      }
    });
  }

  it('drops normally in front of the pane from a distance', () => {
    const { r, prop } = holdRig('glass');
    const eye = new THREE.Vector3(0, 1.6, 3);
    const dir = forwardFromYawPitch(0, 0, new THREE.Vector3());
    r.grab.update(eye, dir, 0, DT);
    expect(r.grab.placementFree).toBe(true);
    expect(r.grab.drop(eye, dir, 0)).toBe(true);
    expect(prop.curPos.z).toBeGreaterThan(-0.33);
    expect(prop.scale).toBeGreaterThanOrEqual(CONFIG.MIN_SCALE);
  });
});

describe('pressure plate mass', () => {
  function plateRig() {
    const r = rig();
    solid(r.world, [-20, -0.2, -20], [20, 0, 20]);
    const plate = new PlateElement(r.ctx, plateDef(), { x: 0, z: 0 });
    r.elements.push(plate);
    r.player.teleport(10, 0, 10);
    return { r, plate };
  }
  const id = new THREE.Quaternion();

  it('ignores a heavy prop falling past the plate edge (it never latches)', () => {
    const { r, plate } = plateRig();
    const c = r.props.add({ id: 'c', kind: 'crate', pos: [0, 0, 0] });
    // ×4 crate (≈1200 kg), centre just outside the pad edge (x = 1.2), dropped from 4 m.
    r.props.place(c, new THREE.Vector3(1.45, 4.5, -4), id, 4);
    let everActive = false, maxCounted = 0;
    for (let i = 0; i < 300; i++) { r.step(); everActive ||= plate.active; maxCounted = Math.max(maxCounted, plate.total); }
    expect(everActive).toBe(false);
    expect(maxCounted).toBe(0);
  });

  it('counts a prop at rest on the pad and props stacked on it', () => {
    const { r, plate } = plateRig();
    const a = r.props.add({ id: 'a', kind: 'crate', pos: [0, 0, 0] });
    const b = r.props.add({ id: 'b', kind: 'crate', pos: [3, 0, 3] });
    const d = r.props.add({ id: 'd', kind: 'die', pos: [5, 0, 5] });
    // (the sensor reaches 1.2 m above the pad: stacks are counted up to there, as before)
    r.props.place(a, new THREE.Vector3(0, 0.06 + 0.5 + 0.005, -4), id, 2);           // 150 kg on the pad
    r.props.place(b, new THREE.Vector3(0.15, 0.06 + 1.0 + 0.25 + 0.01, -4.1), id, 1); // on top of a
    r.props.place(d, new THREE.Vector3(-0.35, 0.06 + 1.0 + 0.08 + 0.01, -3.7), id, 1); // also on a
    for (let i = 0; i < 120; i++) r.step();
    expect(plate.total).toBeCloseTo(a.mass + b.mass + d.mass, 3);
    expect(plate.total).toBeLessThan(400);
    plate.def.minMass = 160; // needs the stacked ones too
    for (let i = 0; i < 20; i++) r.step();
    expect(plate.active).toBe(true);
  });

  it('gives a prop back that has come to rest inside a wall or a floor', () => {
    const r = rig();
    solid(r.world, [-10, -1, -10], [10, 0, 10]);
    const d = r.props.add({ id: 'd', kind: 'die', pos: [3, 1, 3], scale: 0.24 });
    for (let i = 0; i < 200; i++) r.step();
    expect(d.body.isSleeping()).toBe(true);
    // squeezed into the seam: put there asleep, as the solver leaves it
    r.props.place(d, new THREE.Vector3(0, -0.3, 0), id, 0.24);
    r.step();
    d.curPos.set(0, -0.3, 0);
    d.body.sleep();
    d.sleeping = false;
    r.props.afterStep(DT);
    expect(d.curPos.y).toBeCloseTo(1, 3);
  });

  it('does not count a prop standing on the floor beside the pad', () => {
    const { r, plate } = plateRig();
    const c = r.props.add({ id: 'c', kind: 'crate', pos: [0, 0, 0] });
    r.props.place(c, new THREE.Vector3(1.2 + 0.75 - 0.3, 0.75 + 0.002, -4), id, 3); // overlaps the sensor
    for (let i = 0; i < 90; i++) r.step();
    expect(plate.total).toBe(0);
  });
});
