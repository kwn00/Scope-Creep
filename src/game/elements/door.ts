/**
 * Sliding (lift) door filling a doorway. Opens in 0.7 s (eased) when its requirements are met,
 * closes when not (unless latched). While not fully open its collider blocks the player, props and
 * held placement. A closing door stops if something is in the doorway (never crushes / softlocks).
 *
 * Look: a telescopic security door of two graphite leaves in front of each other. The lower one is as high as the
 * collider's free edge; it takes the upper one along at half its speed, both vanish into the lintel. LED profiles
 * in the jambs and a signal lamp with a pictogram above the opening show the state on both sides.
 */
import type { DoorBox, OccluderBox } from '../../render/occlusion';
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { slotMaterial } from '../../art/decor/materials';
import { canvas2d } from '../../art/geom';
import { liveLamp } from '../../render/gbuffer';
import type { DoorDef } from '../../types';
import { RAPIER, FLAGS, GROUPS, QUERY } from '../physics';
import { PLAYER_CENTER } from '../player';
import { DEG, easeInOutCubic, quatFromYaw } from '../util';
import { Mesher, polyPath, rectPath, type V2, type V3 } from './kit';
import { ledStrip, lightPools, OFF, ON, placement, StaticModel, type Led, type Pool } from './look';
import { Phase, type DoorState, type ElementCtx, type GameElement } from './types';

const OPEN_TIME = 0.7;
const THICK = 0.2;      // collider thickness
/** Emitted radiance of the jamb LEDs and the signal lamp; their light on wall and floor. */
const LED_HDR = 1.3;
const LAMP_HDR = 2;
const POOL_GAIN = 0.8;
const POOL_ADD = 0.26;
const POOL_VEIL = 0.4;
const _c = new THREE.Color();

/** One leaf: its meshes and their undeformed heights (what is above the lintel is folded onto it). */
interface Leaf {
  node: THREE.Group;
  /** Metres it has moved when the door is fully open. */
  travel: number;
  parts: Array<{ attr: THREE.BufferAttribute; y: Float32Array }>;
  at: number;
}

export class DoorElement implements GameElement, DoorState {
  readonly phase = Phase.Consume;
  readonly def: DoorDef;
  readonly id: string;
  /** Linear progress 0..1 (eased for display/position). */
  private progress = 0;
  private target = false;
  private latched = false;
  private readonly ctx: ElementCtx;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly leaves: Leaf[] = [];
  private readonly led: Led;
  private readonly lamp: { mat: THREE.MeshBasicMaterial; map: THREE.Texture | null };
  private readonly pool: Pool;
  private readonly model: StaticModel;
  private readonly rot: { x: number; y: number; z: number; w: number };
  private readonly cosY: number;
  private readonly sinY: number;
  private readonly next = { x: 0, y: 0, z: 0 };
  private readonly probe: RAPIER.Cuboid;
  private readonly probePos = { x: 0, y: 0, z: 0 };
  private colliderOn = true;
  /** Visible height the collider currently has (it is created full height, i.e. closed). */
  private lastVisH: number;
  /** Body is kinematic (panel moving) rather than fixed. */
  private moving = false;
  /** Drawing only: seconds since the signal changed and since the leaf touched the ground, brightness of the light spark. */
  private since = 99;
  private shut = 99;
  private heat = 0;
  private was = 0;

  constructor(ctx: ElementCtx, def: DoorDef) {
    this.ctx = ctx;
    this.def = def;
    this.id = def.id;
    for (const s of def.requires) ctx.signals.declare(s);
    const yaw = (def.rotY ?? 0) * DEG;
    this.rot = quatFromYaw(yaw, { x: 0, y: 0, z: 0, w: 1 });
    this.cosY = Math.cos(yaw);
    this.sinY = Math.sin(yaw);
    const { width: w, height: h } = def;
    const [x, y, z] = def.pos;

    // Fixed while idle, kinematic only while the panel moves: the character controller treats any
    // kinematic contact as a moving platform, which can pin a player sliding along a closed door.
    this.body = ctx.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(x, y + h / 2, z).setRotation(this.rot),
    );
    this.collider = ctx.world.createCollider(
      RAPIER.ColliderDesc.cuboid(w / 2, h / 2, THICK / 2).setFriction(0.6).setCollisionGroups(GROUPS.world),
      this.body,
    );
    this.probe = new RAPIER.Cuboid(w / 2 - 0.02, h / 2, THICK / 2 + 0.04);
    this.lastVisH = Math.max(0.0001, h);

    // Visuals, local frame: bottom centre of the doorway, door in the XY plane.
    const g = new THREE.Group();
    g.name = `door:${def.id}`;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const bin = ctx.bin;
    this.led = ledStrip(OFF.clone().multiplyScalar(LED_HDR), 0.32);
    bin.add(this.led.material);
    const mid = h / 2;
    this.leaves.push(this.leaf(g, lowerLeaf(w, mid + 0.03), h));
    this.leaves.push(this.leaf(g, upperLeaf(w, h - mid + 0.03, mid - 0.03), h / 2));

    const still = new Mesher();
    const strips = new Mesher();
    buildFrame(still, strips, w, h);
    const strip = new THREE.Mesh(bin.add(strips.geometry('led')!), this.led.material);
    g.add(strip);
    const map = signalMap(bin);
    this.lamp = { map, mat: bin.add(liveLamp(new THREE.MeshBasicMaterial({ map, color: OFF.clone().multiplyScalar(LAMP_HDR) }))) };
    const lens = new THREE.PlaneGeometry(LAMP_W, LAMP_H);
    const both = new Mesher();
    for (const sd of [1, -1]) both.at([0, h + LAMP_Y, sd * (WALL + 0.0475)], [0, sd > 0 ? 0 : Math.PI, 0], () => both.add('lamp', lens));
    lens.dispose();
    g.add(new THREE.Mesh(bin.add(both.geometry('lamp')!), this.lamp.mat));

    const wall = { w: LAMP_W, h: LAMP_H, soft: 0.13, reach: 0.95 };
    this.pool = lightPools([
      { ...wall, pos: [0, h + LAMP_Y, WALL + 0.0015] },
      { ...wall, pos: [0, h + LAMP_Y, -WALL - 0.0015], rot: [0, Math.PI, 0] },
      { w, h: 2 * WALL, soft: 0.12, reach: 0.9, inside: 0.6, pos: [0, 0.0075, 0], rot: [-Math.PI / 2, 0, 0] },
    ], bin);
    g.add(this.pool.group);
    ctx.root.add(g);
    this.model = new StaticModel(ctx.root, still, placement([x, y, z], yaw));
    this.layout();
  }

  private leaf(parent: THREE.Group, k: Mesher, travel: number): Leaf {
    const node = new THREE.Group();
    node.name = 'door-panel';
    const out: Leaf = { node, travel, parts: [], at: 0 };
    for (const p of k.parts()) {
      const mesh = new THREE.Mesh(this.ctx.bin.add(p.geometry), p.material ?? slotMaterial(p.slot));
      mesh.castShadow = p.cast;
      mesh.receiveShadow = true;
      if (p.slot as string === 'clear') mesh.renderOrder = 1;
      node.add(mesh);
      const attr = p.geometry.getAttribute('position') as THREE.BufferAttribute;
      out.parts.push({ attr, y: Float32Array.from({ length: attr.count }, (_, i) => attr.getY(i)) });
    }
    parent.add(node);
    return out;
  }

  /** What a shut door hides: everything but its window. */
  get occluders(): DoorBox[] {
    const { width: w, height: h, pos } = this.def;
    const { cosY: c, sinY: s } = this;
    const W = w - 0.034;
    const mid = h / 2;
    const upper = h - mid + 0.03;
    const glass = upper * 0.56;
    // leaf heights as in lowerLeaf() / upperLeaf()
    const part = (y0: number, y1: number, z: number): OccluderBox => ({
      c: [pos[0] + s * z, pos[1] + (y0 + y1) / 2, pos[2] + c * z], h: [W / 2, (y1 - y0) / 2, LEAF / 2 - 0.002], r: [c, 0, s, 0, 1, 0, -s, 0, c],
    });
    const shut = (): boolean => this.progress === 0;
    return [part(0.012, mid + 0.03, 0.026), part(mid - 0.03, h - 0.13 - glass, -0.026)].map((box) => ({ box, shut }));
  }

  get openness(): number {
    return easeInOutCubic(this.progress);
  }

  private wantsOpen(): boolean {
    const req = this.def.requires;
    if (req.length === 0) return true;
    const s = this.ctx.signals;
    return this.def.mode === 'any' ? req.some((r) => s.get(r)) : req.every((r) => s.get(r));
  }

  prime(): void {
    this.model.ensure();
    this.target = this.wantsOpen();
    if (this.target && this.def.latch) this.latched = true;
    this.progress = this.target ? 1 : 0;
    this.layoutPhysics();
    this.layout();
  }

  update(dt: number): void {
    const open = this.latched || this.wantsOpen();
    if (open && this.def.latch) this.latched = true;
    if (open !== this.target) {
      this.target = open;
      this.since = 0;
      this.ctx.audio.play(open ? 'doorOpen' : 'doorClose');
    }
    const step = dt / OPEN_TIME;
    if (open) {
      this.progress = Math.min(1, this.progress + step);
    } else if (this.progress > 0) {
      // Don't close onto the player or a prop.
      if (!this.doorwayBlocked()) this.progress = Math.max(0, this.progress - step);
    }
    this.layoutPhysics();
  }

  private doorwayBlocked(): boolean {
    const d = this.def;
    const [x, y, z] = d.pos;
    // Player (capsule vs door-local box test)
    const f = this.ctx.player.feet;
    const dx = f.x - x, dz = f.z - z;
    const lx = dx * this.cosY - dz * this.sinY;
    const lz = dx * this.sinY + dz * this.cosY;
    const r = CONFIG.PLAYER_RADIUS;
    if (Math.abs(lx) < d.width / 2 + r && Math.abs(lz) < THICK / 2 + r + 0.02 && f.y < y + d.height && f.y + PLAYER_CENTER * 2 > y) return true;
    // Props
    this.probePos.x = x; this.probePos.y = y + d.height / 2; this.probePos.z = z;
    return this.ctx.world.intersectionWithShape(this.probePos, this.rot, this.probe, FLAGS.EXCLUDE_SENSORS, QUERY.sensorProps) !== null;
  }

  /** Visible panel = the part of the opening below the lintel that is still covered. */
  private layoutPhysics(): void {
    const d = this.def;
    const f = this.openness;
    const visH = Math.max(0.0001, d.height * (1 - f));
    const fullyOpen = f >= 0.999;
    if (fullyOpen === this.colliderOn) {
      this.colliderOn = !fullyOpen;
      this.collider.setEnabled(!fullyOpen);
    }
    if (!fullyOpen && visH !== this.lastVisH) {
      this.lastVisH = visH;
      if (!this.moving) {
        this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
        this.moving = true;
      }
      this.collider.setHalfExtents({ x: d.width / 2, y: visH / 2, z: THICK / 2 });
      this.next.x = d.pos[0];
      this.next.y = d.pos[1] + d.height - visH / 2;
      this.next.z = d.pos[2];
      this.body.setNextKinematicTranslation(this.next);
    } else if (this.moving) {
      // Arrived (the last kinematic target was applied by the world step that just ran).
      this.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
      this.moving = false;
    }
  }

  private layout(): void {
    const f = this.openness;
    const lintel = this.def.height - 0.004;
    // the latch: a short dip before it lifts; coming down: a bounce on the seal
    const t = this.since, u = this.shut;
    const jolt = this.target && t < 0.1 ? -0.009 * Math.sin((t / 0.1) * Math.PI) : !this.target && u < 0.35 ? 0.016 * Math.abs(Math.sin(u * 17)) * Math.exp(-u * 11) : 0;
    for (const l of this.leaves) {
      const dy = l.travel * f + jolt * (l === this.leaves[0] ? 1 : 0.5);
      l.node.position.y = dy;
      l.node.visible = f < 0.999;
      if (dy === l.at) continue;
      l.at = dy;
      // there is no pocket above most doorways: whatever has passed the lintel is folded onto its line
      const top = lintel - dy;
      for (const p of l.parts) {
        for (let i = 0; i < p.y.length; i++) p.attr.setY(i, Math.min(p.y[i], top));
        p.attr.needsUpdate = true;
      }
    }
  }

  render(dt: number): void {
    const f = this.openness;
    if (dt > 0) {
      this.since += dt;
      this.shut += dt;
      if (f <= 0 && this.was > 0) this.shut = 0;
    } else this.since = this.shut = 99; // a still picture shows where everything ends up
    this.layout();
    // the jambs follow the edge of the leaf: green where the way is free, red dashes where it is not
    const { led } = this;
    led.material.color.copy(ON).multiplyScalar(LED_HDR);
    led.from.value.copy(OFF).multiplyScalar(LED_HDR);
    led.dash.value = 0;
    led.fromDash.value = 1;
    led.wipe.value = f <= 0 ? -1 : f >= 1 ? 2 : f;
    const speed = dt > 0 ? Math.min(1, Math.abs(f - this.was) / dt / 1.6) : 0;
    this.heat += (speed - this.heat) * Math.min(1, dt * 20);
    led.spark.value = 1.7 * this.heat;
    if (!this.target && f > 0) led.run.value -= dt * 0.6;
    this.was = f;

    // the lamp speaks first: out, on in the new colour, a flash that settles
    const t = this.since;
    const go = this.target;
    const lit = t < 0.05 ? 0.12 : 1 + 1.4 * Math.exp(-(t - 0.05) * 9);
    _c.copy(go ? ON : OFF);
    this.lamp.mat.color.copy(_c).multiplyScalar(LAMP_HDR * lit);
    if (this.lamp.map) this.lamp.map.offset.y = go ? 0 : 0.5;
    const glow = Math.min(1.8, lit);
    this.pool.set(_c, POOL_GAIN * glow, POOL_ADD * glow, POOL_VEIL * Math.min(1, lit));
  }

  /** Width of the doorway in the world, for what comes through it (src/ui/world). */
  get frame(): { pos: readonly [number, number, number]; width: number; height: number; cos: number; sin: number } {
    const { pos, width, height } = this.def;
    return { pos, width, height, cos: this.cosY, sin: this.sinY };
  }

  dispose(): void {
    this.model.dispose();
  }

  /** The doorway's centre line (for debug / tests). */
  get openFraction(): number {
    return this.openness;
  }
}

// ───────────────────────────── model ─────────────────────────────

/** Half the thickness of the wall a door stands in. */
const WALL = 0.1;
const LAMP_W = 0.4;
const LAMP_H = 0.1;
/** Centre of the signal lamp above the opening. */
const LAMP_Y = 0.155;
const GRAPHITE = '#4b5660';
const DARK = '#1b1f23';
const LEAF = 0.044;

/** Both faces of a leaf from one description (drawn facing +Z, z = 0 on the surface). */
function faces(k: Mesher, z: number, fn: () => void): void {
  k.at([0, 0, z + LEAF / 2], null, fn);
  k.at([0, 0, z - LEAF / 2], [0, Math.PI, 0], fn);
}

function lowerLeaf(w: number, h: number): Mesher {
  const k = new Mesher();
  const z = 0.026;
  const W = w - 0.034;
  k.box('paint', [W, h - 0.012, LEAF], [0, 0.012 + (h - 0.012) / 2, z], { r: 0.003, color: GRAPHITE, grain: 'x' });
  // the brush that sweeps the floor, the seal on the free edge
  k.box('paint', [W, 0.014, 0.022], [0, 0.007, z], { r: 0.003, color: '#0d0f11' });
  faces(k, z, () => {
    // warning stripes along the edge that moves towards people
    const sh = 0.05, y0 = 0.02;
    k.box('paint', [W - 0.012, sh + 0.008, 0.002], [0, y0 + sh / 2, 0.0006], { r: 0.0006, color: '#17191c' });
    const step = 0.1, n = Math.floor((W - 0.03) / step);
    for (let i = 0; i < n; i++) {
      const x = -((n - 1) * step) / 2 + i * step - 0.035;
      k.prism('paint', polyPath([[x - 0.012, y0], [x + 0.036, y0], [x + 0.086, y0 + sh], [x + 0.038, y0 + sh]]), 0.001, 0.0022, { edge: 0.0003, color: '#f0b21e', back: false });
    }
    // brushed kick plate
    const ky = 0.085, kh = Math.min(0.3, h * 0.27);
    k.prism('metal', rectPath(W - 0.05, kh, 0.01, 0, ky + kh / 2), 0, 0.0028, { edge: 0.0012, color: '#c6ccd1', back: false });
    for (const sx of [-1, 0, 1]) for (const sy of [0.022, kh - 0.022]) k.screw([sx * (W / 2 - 0.048), ky + sy, 0.0026], 0.0052);
    // pressed ribs
    const r0 = ky + kh + 0.075, r1 = h - 0.13;
    const ribs = Math.max(2, Math.round((r1 - r0) / 0.13));
    for (let i = 0; i < ribs; i++) {
      const y = r0 + ((r1 - r0) * i) / (ribs - 1);
      k.frame('paint', W - 0.2, 0.052, [[0, 0], [0.007, 0.0065], [0.012, 0.0072]], { r: 0.024, color: GRAPHITE, bevel: 0.02, front: true }, 0, y);
    }
    // rail with a seal where the leaves overlap
    k.prism('metal', rectPath(W, 0.05, 0.002, 0, h - 0.025), 0, 0.005, { edge: 0.002, color: '#aab1b7', back: false });
    k.box('paint', [W, 0.01, 0.007], [0, h - 0.055, 0.0025], { r: 0.002, color: '#0d0f11' });
  });
  return k;
}

function upperLeaf(w: number, h: number, y0: number): Mesher {
  const k = new Mesher();
  const z = -0.026;
  const W = w - 0.034;
  const ww = W - 0.3, wh = h * 0.56;
  const wy = y0 + h - 0.13 - wh / 2;
  const side = (W - ww) / 2, below = wy - wh / 2 - y0, above = y0 + h - (wy + wh / 2);
  const P = { r: 0, color: GRAPHITE, grain: 'x' as const };
  for (const s of [-1, 1]) k.box('paint', [side, h, LEAF], [s * (ww / 2 + side / 2), y0 + h / 2, z], P);
  k.box('paint', [ww, below, LEAF], [0, y0 + below / 2, z], { ...P, skip: 'pxnx' });
  k.box('paint', [ww, above, LEAF], [0, y0 + h - above / 2, z], { ...P, skip: 'pxnx' });
  // insulating glass in a rubber gasket under a steel trim
  k.box('clear', [ww, wh, 0.016], [0, wy, z], { r: 0, color: '#1c2b31' });
  faces(k, z, () => {
    k.frame('metal', ww + 0.07, wh + 0.07, [[0, 0], [0, 0.0035], [0.003, 0.0062], [0.028, 0.0062], [0.034, 0.003], [0.034, -0.004]], { r: 0.05, color: '#cdd3d8', bevel: 0.008 }, 0, wy);
    k.frame('paint', ww + 0.004, wh + 0.004, [[0, -0.004], [0.004, -0.0015], [0.012, -0.0035], [0.014, -LEAF / 2 + 0.008]], { r: 0.018, color: '#0c0e10', bevel: 0.012 }, 0, wy);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.screw([sx * (ww / 2 + 0.0175), wy + sy * (wh / 2 - 0.07), 0.0058], 0.0042);
    // frosted band with the company mark, so nobody walks into the pane
    k.quad('frost', ww - 0.024, 0.052, [0, wy - wh * 0.16, -LEAF / 2 + 0.0085], { color: '#dfe9ec' });
    k.quad('frost', ww - 0.024, 0.012, [0, wy - wh * 0.16 - 0.045, -LEAF / 2 + 0.0085], { color: '#dfe9ec' });
    // the mark: a square seen in perspective
    const my = y0 + below * 0.52, m = Math.min(0.05, below * 0.24);
    const mark: V2[] = [[-m, my - m], [m * 0.92, my - m * 0.58], [m * 0.92, my + m * 0.58], [-m, my + m]];
    k.sweep('metal', polyPath(mark), [[0, 0], [0, 0.0022], [0.0012, 0.0032], [m * 0.3, 0.0032], [m * 0.3 + 0.0012, 0.0022], [m * 0.3 + 0.0012, 0]], { color: '#dde2e6', bevel: 0.003 });
  });
  return k;
}

/** Parts that stay: LED profiles in the jambs, threshold, signal lamps. `leds` gets the glowing faces. */
function buildFrame(k: Mesher, leds: Mesher, w: number, h: number): void {
  const IN = 0.014; // the guide lips of the casing
  const led = (len: number, wide: number, pos: V3, rot: V3, along: number): void => {
    // uv: on the ground (nothing of a change of state is seen here before the leaf moves), metres along the strip
    leds.quad('led', len, wide, pos, { rot, uv: [0, along, 0, along + len] });
  };
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - IN - 0.012);
    for (const f of [-1, 1]) {
      const z = f * (WALL - 0.012);
      k.box('metal', [0.024, h - 0.012, 0.024], [x, h / 2, z - f * 0.003], { r: 0.0025, color: '#8d959c', grain: 'y' });
      // two faces of the diffuser: towards the room and towards the opening
      const g = new THREE.PlaneGeometry(0.018, h - 0.09);
      const U = g.getAttribute('uv') as THREE.BufferAttribute, P = g.getAttribute('position');
      for (let i = 0; i < U.count; i++) U.setXY(i, (P.getY(i) + h / 2) / h, P.getY(i) + h / 2); // how far up, metres along
      leds.at([x + s * 0.002, h / 2 + 0.02, z + f * 0.0094], [0, f > 0 ? 0 : Math.PI, 0], () => leds.add('led', g));
      leds.at([x - s * 0.0124, h / 2 + 0.02, z - f * 0.001], [0, (-s * Math.PI) / 2, 0], () => leds.add('led', g));
      g.dispose();
      // brush seal next to the leaves
      k.box('rubber', [0.012, h - 0.01, 0.012], [s * (w / 2 - IN - 0.007), h / 2, f * 0.058], { r: 0.002, color: '#0e1012', grain: 'y' });
    }
  }
  // threshold: ribbed steel with a light line on either side
  k.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => {
    k.prism('metal', rectPath(w - 2 * IN, 0.2 - 0.01), 0, 0.006, { edge: 0.002, color: '#b4babf', back: false });
    for (const y of [-0.026, 0.026]) k.quad('paint', w - 0.04, 0.012, [0, y, 0.0063], { color: '#101214' });
    for (const y of [-0.056, 0.056]) k.prism('metal', rectPath(w - 0.07, 0.007, 0.003, 0, y), 0.005, 0.0074, { edge: 0.001, color: '#dadfe3', back: false });
  });
  for (const f of [-1, 1]) led(w - 0.1, 0.009, [0, 0.0066, f * 0.081], [-Math.PI / 2, 0, 0], 0);
  // signal lamps
  for (const f of [1, -1]) {
    k.at([0, h + LAMP_Y, f * WALL], [0, f > 0 ? 0 : Math.PI, 0], () => {
      k.prism('paint', rectPath(LAMP_W + 0.05, LAMP_H + 0.05, 0.014), 0, 0.044, { edge: 0.005, edgeBack: 0, color: DARK, back: false });
      k.frame('metal', LAMP_W + 0.034, LAMP_H + 0.034, [[0, 0.043], [0, 0.049], [0.0025, 0.051], [0.012, 0.051], [0.017, 0.0472]], { r: 0.008, color: '#aeb5bb', bevel: 0.0075 });
      // hood against the ceiling light, movement sensor below
      k.box('paint', [LAMP_W + 0.06, 0.006, 0.075], [0, LAMP_H / 2 + 0.031, 0.036], { r: 0.002, color: DARK });
      k.at([0, -LAMP_H / 2 - 0.036, 0.004], null, () => {
        k.box('paint', [0.09, 0.022, 0.02], [0, 0, 0.004], { r: 0.005, color: DARK });
        k.lathe('gloss', [[0.0085, 0.013], [0.008, 0.0175], [0.005, 0.0205], [0, 0.0215]], { seg: 12, color: '#0a0b0d', smooth: true });
      });
    });
  }
}

/** Pictograms of the signal lamp: a closed padlock between bars (upper half), an arrow up with an open one (lower). */
function signalMap(bin: { add<T extends { dispose(): void }>(x: T): T }): THREE.Texture | null {
  const c = canvas2d(512, 256);
  if (!c) return null;
  const { ctx: g } = c;
  g.fillStyle = '#464646';
  g.fillRect(0, 0, 512, 256);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const lock = (x: number, y: number, open: boolean): void => {
    g.fillRect(x - 36, y - 8, 72, 52);
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(x - 21, y - 10);
    g.lineTo(x - 21, y - 26);
    g.arc(x, y - 26, 21, Math.PI, open ? Math.PI * 1.85 : 0);
    if (!open) g.lineTo(x + 21, y - 10);
    g.stroke();
  };
  // soft hot spots of the lamps behind the lens
  for (const y of [64, 192]) for (let i = 0; i < 6; i++) {
    const x = 43 + i * 85;
    const r = g.createRadialGradient(x, y, 4, x, y, 60);
    r.addColorStop(0, 'rgba(255,255,255,0.16)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(x - 60, y - 64, 120, 128);
  }
  g.fillStyle = g.strokeStyle = '#ffffff';
  // closed: a padlock between two solid bars · open: arrows pointing up through the door
  lock(256, 58, false);
  for (const sd of [-1, 1]) g.fillRect(256 + sd * 145 - 62, 44, 124, 36);
  lock(256, 186, true);
  g.lineWidth = 24;
  for (const sd of [-1, 1]) for (const i of [0, 1]) {
    const x = 256 + sd * (108 + i * 82);
    g.beginPath();
    g.moveTo(x - 30, 210);
    g.lineTo(x, 174);
    g.lineTo(x + 30, 210);
    g.stroke();
  }
  const t = bin.add(new THREE.CanvasTexture(c.canvas));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(1, 0.5);
  t.offset.set(0, 0.5);
  return t;
}
