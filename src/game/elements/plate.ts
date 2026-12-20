/**
 * Pressure plate: kinematic pad + sensor volume. Active while the total mass resting on it is
 * within [minMass, maxMass]. Shows a live in-world readout ("812 / 500 kg").
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { applyBoxUVs, getMaterial } from '../../art';
import type { PlateDef } from '../../types';
import { RAPIER, FLAGS, GROUPS, QUERY, IDENTITY_ROT, halfExtentY } from '../physics';
import { clamp, yawToward } from '../util';
import type { Prop } from '../props';
import type { ColliderSpec } from '../../catalog';
import { Phase, type ElementCtx, type GameElement } from './types';

const SLAB = 0.06;
const SINK = 0.02;
const RIM_H = SLAB - SINK - 0.012;
// Tall column: stacks count however high they go (the stack rule below filters out anything that
// isn't actually resting on the pad or on a counted prop, e.g. props on a shelf above the plate).
const SENSOR_H = 40;
/** Steps a new on/off state must persist before the plate switches (≈0.15 s). */
const DEBOUNCE_STEPS = 9;
/** A prop counts only while its vertical speed is below this (m/s), i.e. at rest. */
const REST_VY = 0.3;
/** A prop rests on the pad if its bottom is within [padTop − PAD_BELOW, padTop + PAD_ABOVE]. */
const PAD_BELOW = 0.03;
/** (generous above: levels may lay a 12 cm static cover over a pad; props resting on it count.) */
const PAD_ABOVE = 0.09;
/** Stacked: bottom within this of a counted prop's top. */
const STACK_TOL = 0.05;

const COL_OFF = new THREE.Color('#ff4a3d');
const COL_ON = new THREE.Color('#38e07b');

export class PlateElement implements GameElement {
  readonly phase = Phase.Produce;
  readonly def: PlateDef;
  /** Current measured mass (kg). */
  total = 0;
  active = false;

  private readonly ctx: ElementCtx;
  private readonly sx: number;
  private readonly sz: number;
  private readonly floorY: number;
  private readonly body: RAPIER.RigidBody;
  private readonly pad: THREE.Mesh;
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly sensor: RAPIER.Cuboid;
  private readonly sensorPos: { x: number; y: number; z: number };
  private readonly next = { x: 0, y: 0, z: 0 };
  private sink = 0;
  /** Pad body is kinematic (moving) rather than fixed. */
  private moving = false;
  private pending = false;
  private pendingSteps = 0;
  private glow = 0;

  // readout
  private readonly canvas: HTMLCanvasElement;
  private readonly tex: THREE.CanvasTexture;

  constructor(ctx: ElementCtx, def: PlateDef, spawn: { x: number; z: number }) {
    this.ctx = ctx;
    this.def = def;
    ctx.signals.declare(def.signal);
    const [sx, sz] = def.size ?? [1.4, 1.4];
    this.sx = sx;
    this.sz = sz;
    const [px, py, pz] = def.pos;
    this.floorY = py;

    // Physics: the pad is a fixed body at rest and becomes kinematic only while it sinks / rises (so
    // resting props ride along). The character controller treats every kinematic contact as a moving
    // platform and matches its normal velocity, which keeps re-zeroing the controller's separation
    // nudge — a player standing on a kinematic pad could get frozen in place.
    this.body = ctx.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(px, py + SLAB / 2, pz));
    ctx.world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, SLAB / 2, sz / 2).setFriction(0.9).setCollisionGroups(GROUPS.world), this.body);
    this.sensor = new RAPIER.Cuboid(sx / 2, SENSOR_H / 2, sz / 2);
    this.sensorPos = { x: px, y: py + SLAB + SENSOR_H / 2, z: pz };

    // Visuals
    const group = new THREE.Group();
    group.name = `plate:${def.id}`;
    group.position.set(px, py, pz);
    this.rimMat = ctx.bin.add(new THREE.MeshStandardMaterial({ color: 0x2a2f36, emissive: COL_OFF.clone(), emissiveIntensity: 1.6, roughness: 0.5, metalness: 0.2 }));
    // The rim must stay below the pad's top even when the pad has sunk (SLAB - SINK), otherwise its
    // top face covers the whole plate; it then reads as a glowing 4 cm border.
    const rimGeo = ctx.bin.add(new THREE.BoxGeometry(sx, RIM_H, sz));
    const rim = new THREE.Mesh(rimGeo, this.rimMat);
    rim.position.y = RIM_H / 2;
    rim.receiveShadow = true;
    group.add(rim);
    const padGeo = ctx.bin.add(new THREE.BoxGeometry(sx - 0.08, SLAB, sz - 0.08));
    applyBoxUVs(padGeo, [sx - 0.08, SLAB, sz - 0.08]);
    this.pad = new THREE.Mesh(padGeo, getMaterial('metal'));
    this.pad.position.y = SLAB / 2 + 0.001;
    this.pad.castShadow = false;
    this.pad.receiveShadow = true;
    group.add(this.pad);

    // Readout console on the side of the plate that faces the spawn point.
    const yaw = yawToward(px, pz, spawn.x, spawn.z);
    const snapped = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    const faceX = -Math.sin(snapped);
    const faceZ = -Math.cos(snapped);
    const halfAlong = Math.abs(faceX) > 0.5 ? sx / 2 : sz / 2;
    const console_ = new THREE.Group();
    console_.position.set(faceX * (halfAlong + 0.32), 0, faceZ * (halfAlong + 0.32));
    // Console faces away from the plate (toward the spawn side): local +Z = facing direction.
    console_.rotation.y = Math.atan2(faceX, faceZ);
    const baseGeo = ctx.bin.add(new THREE.BoxGeometry(0.62, 0.3, 0.22));
    applyBoxUVs(baseGeo, [0.62, 0.3, 0.22]);
    const base = new THREE.Mesh(baseGeo, getMaterial('metal'));
    base.position.set(0, 0.15, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    console_.add(base);
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 192;
    this.tex = ctx.bin.add(new THREE.CanvasTexture(this.canvas));
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const screenMat = ctx.bin.add(new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    const screenGeo = ctx.bin.add(new THREE.PlaneGeometry(0.56, 0.21));
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(0, 0.37, 0.0);
    screen.rotation.x = -0.95; // tilted toward the viewer
    console_.add(screen);
    const bezelGeo = ctx.bin.add(new THREE.BoxGeometry(0.62, 0.25, 0.03));
    applyBoxUVs(bezelGeo, [0.62, 0.25, 0.03]);
    const bezel = new THREE.Mesh(bezelGeo, getMaterial('trim'));
    bezel.position.set(0, 0.354, -0.012); // 2 cm behind the screen along its normal
    bezel.rotation.x = -0.95;
    bezel.castShadow = true;
    console_.add(bezel);
    group.add(console_);
    ctx.root.add(group);
    this.drawReadout(true);
  }

  // Props overlapping the sensor this step (scratch, reused).
  private readonly cand: Prop[] = [];
  private readonly candBottom: number[] = [];
  private readonly candTop: number[] = [];
  private readonly candR: number[] = [];
  private readonly candOn: boolean[] = [];
  private readonly onSensor = (col: RAPIER.Collider): boolean => {
    const prop = this.ctx.props.byCollider(col);
    if (!prop || prop.held) return true;
    const cy = prop.curPos.y;
    if (cy <= this.floorY + SLAB - this.sink) return true;
    // Only props at rest count: falling / tumbling / bouncing props are ignored (a heavy prop
    // dropping past the plate's edge used to latch doors).
    if (!prop.body.isSleeping() && Math.abs(prop.body.linvel().y) > REST_VY) return true;
    const he = halfExtentY(prop.spec.collider, prop.scale, prop.curQuat);
    this.cand.push(prop);
    this.candBottom.push(cy - he);
    this.candTop.push(cy + he);
    this.candR.push(horizontalRadius(prop.spec.collider, prop.scale));
    this.candOn.push(false);
    return true;
  };

  /**
   * Mass resting on the pad: props at rest whose bottom sits on the pad top (within a few cm — a
   * static cover slab over the pad counts as the pad) with their centre over the pad, plus props
   * stacked on those (bottom on a counted prop's top, centre over it). Props on the floor beside the
   * plate, falling through the sensor or teetering on its edge don't count.
   */
  private restingMass(): number {
    const cand = this.cand, bot = this.candBottom, top = this.candTop, rad = this.candR, on = this.candOn;
    cand.length = 0; bot.length = 0; top.length = 0; rad.length = 0; on.length = 0;
    this.ctx.world.intersectionsWithShape(this.sensorPos, IDENTITY_ROT, this.sensor, this.onSensor, FLAGS.EXCLUDE_SENSORS, QUERY.sensorProps);
    const padTop = this.floorY + SLAB - this.sink;
    const [px, , pz] = this.def.pos;
    let total = 0;
    for (let i = 0; i < cand.length; i++) {
      // Its centre of mass must be over the pad: a prop teetering on the pad's edge with its
      // centre outside is not carried by the pad (it tips off onto the floor).
      const c = cand[i].curPos;
      if (Math.abs(c.x - px) > this.sx / 2 || Math.abs(c.z - pz) > this.sz / 2) continue;
      if (bot[i] >= padTop - PAD_BELOW && bot[i] <= padTop + PAD_ABOVE) {
        on[i] = true;
        total += cand[i].mass;
      }
    }
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 0; i < cand.length; i++) {
        if (on[i]) continue;
        const pi = cand[i].curPos;
        for (let j = 0; j < cand.length; j++) {
          if (!on[j] || Math.abs(bot[i] - top[j]) > STACK_TOL) continue;
          const pj = cand[j].curPos;
          // centre of mass over the supporting prop (bounding radius)
          if (Math.hypot(pi.x - pj.x, pi.z - pj.z) >= rad[j]) continue;
          on[i] = true;
          total += cand[i].mass;
          changed = true;
          break;
        }
      }
    }
    cand.length = 0; // don't keep props alive past the step
    return total;
  }

  update(dt: number): void {
    const d = this.def;
    let total = this.restingMass();

    if (d.acceptsPlayer) {
      const f = this.ctx.player.feet;
      const [px, , pz] = d.pos;
      const m = CONFIG.PLAYER_RADIUS * 0.5;
      if (
        this.ctx.player.grounded &&
        Math.abs(f.x - px) <= this.sx / 2 + m && Math.abs(f.z - pz) <= this.sz / 2 + m &&
        f.y >= this.floorY + SLAB - 0.06 && f.y <= this.floorY + SLAB + 0.08
      ) total += CONFIG.PLAYER_MASS;
    }
    this.total = total;

    const want = total >= d.minMass && (d.maxMass === undefined || total <= d.maxMass);
    if (want !== this.active) {
      if (want === this.pending) this.pendingSteps++;
      else { this.pending = want; this.pendingSteps = 1; }
      if (this.pendingSteps >= DEBOUNCE_STEPS) {
        this.active = want;
        this.ctx.audio.play(want ? 'plateOn' : 'plateOff');
      }
    } else {
      this.pending = want;
      this.pendingSteps = 0;
    }
    this.ctx.signals.set(d.signal, this.active);

    // Sink the pad (kinematic ⇒ props ride along).
    const target = this.active ? SINK : 0;
    const rate = SINK / 0.12;
    const sink = this.sink < target ? Math.min(target, this.sink + rate * dt) : Math.max(target, this.sink - rate * dt);
    // Only drive the kinematic pad while it actually moves (a pad "moved" to the same spot every
    // step is a moving platform with zero velocity as far as the character controller cares).
    if (sink !== this.sink) {
      if (!this.moving) {
        this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
        this.moving = true;
      }
      this.sink = sink;
      this.next.x = d.pos[0];
      this.next.y = this.floorY + SLAB / 2 - sink;
      this.next.z = d.pos[2];
      this.body.setNextKinematicTranslation(this.next);
    } else if (this.moving) {
      // Arrived (the last kinematic target was reached in the world step that just ran).
      this.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
      this.moving = false;
    }
    // Rim colour eases with simulation time (so deterministic stepping shows the right state too).
    this.glow += ((this.active ? 1 : 0) - this.glow) * clamp(dt * 10, 0, 1);
  }

  render(): void {
    this.pad.position.y = SLAB / 2 + 0.001 - this.sink;
    this.rimMat.emissive.copy(COL_OFF).lerp(COL_ON, this.glow);
    this.drawReadout(false);
  }

  private shownTotal = NaN;
  private shownActive = false;

  private drawReadout(force: boolean): void {
    const d = this.def;
    // Whole-kg display that never contradicts the plate's state: below the minimum round down, above
    // the maximum round up, inside the window clamp to the displayed bounds (no red "400 / 400 kg").
    const lo = Math.ceil(d.minMass - 1e-6);
    const hi = d.maxMass !== undefined ? Math.floor(d.maxMass + 1e-6) : Infinity;
    const raw = this.total;
    const t = raw < d.minMass ? Math.min(Math.floor(raw), lo - 1 < 0 ? 0 : lo - 1)
      : d.maxMass !== undefined && raw > d.maxMass ? Math.max(Math.ceil(raw), hi + 1)
      : Math.min(Math.max(Math.round(raw), lo), hi);
    if (!force && t === this.shownTotal && this.active === this.shownActive) return;
    this.shownTotal = t;
    this.shownActive = this.active;
    const text = d.maxMass !== undefined
      ? `${t} kg (${lo}–${hi})`
      : `${t} / ${lo} kg`;
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const w = this.canvas.width, h = this.canvas.height;
    c.fillStyle = '#0d1418';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = this.active ? '#38e07b' : '#ff6a4d';
    c.lineWidth = 10;
    c.strokeRect(5, 5, w - 10, h - 10);
    c.fillStyle = this.active ? '#7dffb0' : '#ffb59e';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let size = 92;
    c.font = `700 ${size}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    while (c.measureText(text).width > w - 40 && size > 30) {
      size -= 4;
      c.font = `700 ${size}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    }
    c.fillText(text, w / 2, h / 2 + 4);
    this.tex.needsUpdate = true;
  }
}

/** Upper bound of a prop's horizontal extent from its centre (any orientation). */
function horizontalRadius(spec: ColliderSpec, scale: number): number {
  switch (spec.shape) {
    case 'box': return scale * Math.hypot(spec.half[0], spec.half[1], spec.half[2]);
    case 'ball': return scale * spec.radius;
    case 'cylinder': return scale * Math.hypot(spec.halfHeight, spec.radius);
  }
}
