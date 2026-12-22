/**
 * Pressure plate: kinematic pad + sensor volume. Active while the total mass resting on it is
 * within [minMass, maxMass]. Shows a live in-world readout ("812 / 500 kg").
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { getMaterial } from '../../art';
import { canvas2d, diamondPlateMaps, makeContactShadow, merge, metricBox, qualityLevel } from '../../art/geom';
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
/** HDR multipliers (> 1 ⇒ picked up by bloom; ACES keeps them saturated without it). */
const LED_HDR = 3.2;
const BAR_HDR = 2.6;
const SPILL_HDR = 1.4;
const _col = new THREE.Color();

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
  private readonly ledMat: THREE.MeshBasicMaterial;
  private readonly barMat: THREE.MeshBasicMaterial;
  private spillMat: THREE.MeshBasicMaterial | null = null;
  private readonly quality: number;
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

    // ── Visuals: industrial weighing platform (visual only — the collider above is unchanged)
    const q = qualityLevel();
    this.quality = q;
    const group = new THREE.Group();
    group.name = `plate:${def.id}`;
    group.position.set(px, py, pz);
    const bin = ctx.bin;
    // Dark steel frame ring (hazard-striped top) + an inner LED channel that glows red/green. Both
    // stay below the pad's top even when the pad has sunk (SLAB − SINK).
    const FW = 0.028; // outer frame width
    const LW = 0.012; // LED channel width (FW + LW = the 4 cm border around the pad)
    const ring = (h: number, inset: number, width: number, y: number, r: number, perM: number): THREE.BufferGeometry[] => [
      metricBox(sx - 2 * inset, h, width, r, perM).translate(0, y, sz / 2 - inset - width / 2),
      metricBox(sx - 2 * inset, h, width, r, perM).translate(0, y, -(sz / 2 - inset - width / 2)),
      metricBox(width, h, sz - 2 * inset - 2 * width, r, perM).translate(sx / 2 - inset - width / 2, y, 0),
      metricBox(width, h, sz - 2 * inset - 2 * width, r, perM).translate(-(sx / 2 - inset - width / 2), y, 0),
    ];
    const frameMat = bin.add(new THREE.MeshStandardMaterial({ color: 0x2d333a, roughness: 0.5, metalness: 0.55 }));
    const frame = new THREE.Mesh(bin.add(merge(ring(RIM_H, 0, FW, RIM_H / 2, 0.003, 1))), frameMat);
    frame.receiveShadow = true;
    frame.castShadow = q >= 1;
    group.add(frame);
    const hazard = new THREE.Mesh(bin.add(merge(ring(0.002, 0.003, FW - 0.006, RIM_H + 0.001, 0, 1))), getMaterial('hazard'));
    hazard.receiveShadow = true;
    group.add(hazard);
    this.ledMat = bin.add(new THREE.MeshBasicMaterial({ color: COL_OFF.clone().multiplyScalar(LED_HDR), toneMapped: false }));
    const led = new THREE.Mesh(bin.add(merge(ring(RIM_H - 0.004, FW, LW, (RIM_H - 0.004) / 2, 0, 1))), this.ledMat);
    group.add(led);
    // Diamond-plate pad (+ corner bolts) — sinks 2 cm when active.
    const tread = q >= 1 ? diamondPlateMaps() : { normal: null, roughness: null };
    const padMat = bin.add(new THREE.MeshStandardMaterial({
      color: 0xa9b1b8,
      metalness: 0.85,
      roughness: tread.roughness ? 1 : 0.4,
      roughnessMap: tread.roughness ?? null,
      normalMap: tread.normal ?? null,
      normalScale: new THREE.Vector2(1, 1),
    }));
    const padGeo = bin.add(metricBox(sx - 0.08, SLAB, sz - 0.08, 0.004, 1 / 0.24));
    this.pad = new THREE.Mesh(padGeo, padMat);
    this.pad.position.y = SLAB / 2 + 0.001;
    this.pad.castShadow = false;
    this.pad.receiveShadow = true;
    const bolts: THREE.BufferGeometry[] = [];
    for (const bx of [-1, 1]) for (const bz of [-1, 1]) {
      bolts.push(new THREE.CylinderGeometry(0.014, 0.014, 0.005, 6).translate(bx * (sx / 2 - 0.1), SLAB / 2 + 0.002, bz * (sz / 2 - 0.1)));
    }
    const boltMesh = new THREE.Mesh(bin.add(merge(bolts)), padMat);
    boltMesh.receiveShadow = true;
    this.pad.add(boltMesh);
    group.add(this.pad);
    // Light spill of the rim on the surrounding floor (medium+).
    if (q >= 1) {
      const spill = rectGlowTexture(sx, sz, 0.5);
      if (spill) {
        bin.add(spill);
        this.spillMat = bin.add(new THREE.MeshBasicMaterial({
          map: spill, color: COL_OFF.clone().multiplyScalar(SPILL_HDR), transparent: true, opacity: 0.55,
          blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        }));
        const sp = new THREE.Mesh(bin.add(frameGeometry(sx + 1, sz + 1, sx - 0.04, sz - 0.04)), this.spillMat);
        sp.rotation.x = -Math.PI / 2;
        sp.position.y = 0.004;
        sp.renderOrder = 3;
        group.add(sp);
      }
    }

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
    // Bevelled pedestal with a sloped top (low front, high back) carrying the display.
    const prof = new THREE.Shape();
    prof.moveTo(-0.1, 0.01);
    prof.lineTo(0.1, 0.01);
    prof.lineTo(0.1, 0.19);
    prof.lineTo(-0.1, 0.36);
    prof.closePath();
    const shell = new THREE.ExtrudeGeometry(prof, { depth: 0.58, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2, curveSegments: 1 });
    shell.rotateY(-Math.PI / 2);
    shell.translate(0.29, 0, 0);
    const slope = Math.atan2(0.17, 0.2);
    const nY = Math.cos(slope), nZ = Math.sin(slope);
    const midY = (0.19 + 0.36) / 2, midZ = 0;
    // shell + kick plate + recessed bezel around the display: one mesh
    const houseGeo = bin.add(merge([
      shell,
      new THREE.BoxGeometry(0.6, 0.03, 0.2).translate(0, 0.015, 0),
      new THREE.BoxGeometry(0.54, 0.228, 0.01).rotateX(-(Math.PI / 2 - slope)).translate(0, midY + nY * 0.017, midZ + nZ * 0.017),
    ]));
    const houseMat = bin.add(new THREE.MeshStandardMaterial({ color: 0x23282e, roughness: 0.4, metalness: 0.45 }));
    const house = new THREE.Mesh(houseGeo, houseMat);
    house.castShadow = true;
    house.receiveShadow = true;
    console_.add(house);
    // front status bar (state colour, readable from afar)
    this.barMat = bin.add(new THREE.MeshBasicMaterial({ color: COL_OFF.clone().multiplyScalar(BAR_HDR), toneMapped: false }));
    const bar = new THREE.Mesh(bin.add(new THREE.BoxGeometry(0.44, 0.022, 0.006)), this.barMat);
    bar.position.set(0, 0.13, 0.112);
    console_.add(bar);
    // display on the slope (rise 0.17 over 0.2 ⇒ ≈ 40° tilt toward the viewer)
    this.canvas = document.createElement('canvas');
    const hiRes = q >= 2;
    this.canvas.width = hiRes ? 768 : 512;
    this.canvas.height = hiRes ? 288 : 192;
    this.tex = ctx.bin.add(new THREE.CanvasTexture(this.canvas));
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const screenMat = ctx.bin.add(new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false, color: new THREE.Color(1.15, 1.15, 1.15) }));
    const screen = new THREE.Mesh(ctx.bin.add(new THREE.PlaneGeometry(0.5, 0.188)), screenMat);
    screen.position.set(0, midY + nY * 0.0235, midZ + nZ * 0.0235);
    screen.rotation.x = -(Math.PI / 2 - slope);
    console_.add(screen);
    if (q >= 2) {
      // glass cover: additive black glossy plane ⇒ only adds environment reflections over the LCD
      const glass = new THREE.Mesh(screen.geometry, bin.add(new THREE.MeshStandardMaterial({
        color: 0x000000, roughness: 0.06, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      })));
      glass.position.set(0, midY + nY * 0.026, midZ + nZ * 0.026);
      glass.rotation.x = screen.rotation.x;
      glass.renderOrder = 2;
      console_.add(glass);
    }
    if (q >= 1) {
      const cs = makeContactShadow(0.82, 0.42, 0.5);
      if (cs) {
        bin.add(cs.geometry);
        bin.add(cs.material as THREE.Material);
        cs.rotation.x = -Math.PI / 2;
        cs.position.y = 0.003;
        console_.add(cs);
      }
    }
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
    _col.copy(COL_OFF).lerp(COL_ON, this.glow);
    this.ledMat.color.copy(_col).multiplyScalar(LED_HDR);
    this.barMat.color.copy(_col).multiplyScalar(BAR_HDR);
    if (this.spillMat) this.spillMat.color.copy(_col).multiplyScalar(SPILL_HDR);
    this.drawReadout(false);
  }

  private shownTotal = NaN;
  private shownActive = false;
  /** The readout's semantic text (`812 / 500 kg` or `48 kg (40–60)`), as rendered on the LCD. */
  readoutText = '';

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
    this.readoutText = text;
    const c = this.canvas.getContext('2d');
    if (!c) return;
    drawLcd(c, this.canvas.width, this.canvas.height, {
      value: t,
      lo,
      hi: d.maxMass !== undefined ? hi : null,
      active: this.active,
    });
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

// ───────────────────────────── visual helpers ─────────────────────────────
/**
 * Additive spill texture for the floor around an sx × sz plate drawn on an (sx + 2m) × (sz + 2m)
 * quad: bright at the plate edge, exponential falloff outward. Null without a canvas (Node).
 */
function rectGlowTexture(sx: number, sz: number, m: number): THREE.CanvasTexture | null {
  const W = 128, H = 128;
  const c = canvas2d(W, H);
  if (!c) return null;
  const img = c.ctx.createImageData(W, H);
  const tw = sx + 2 * m, th = sz + 2 * m;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const mx = Math.max(0, Math.abs(((x + 0.5) / W - 0.5) * tw) - sx / 2);
      const mz = Math.max(0, Math.abs(((y + 0.5) / H - 0.5) * th) - sz / 2);
      const d = Math.hypot(mx, mz);
      const a = d <= 0 ? 1 : Math.exp(-d / 0.12) * (1 - Math.min(1, d / m));
      const o = (y * W + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = a * 255;
    }
  }
  c.ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c.canvas);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Flat w × h quad (uv 0‥1, facing +z) without its w0 × h0 middle: nothing to shine through the plate. */
function frameGeometry(w: number, h: number, w0: number, h0: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [a, b] of [[w, h], [w0, h0]]) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push((x * a) / 2, (y * b) / 2, 0);
      uv.push(0.5 + (x * a) / (2 * w), 0.5 + (y * b) / (2 * h));
    }
  }
  const index: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    index.push(i, j, 4 + j, i, 4 + j, 4 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(8).fill([0, 0, 1]).flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd',
  '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g',
};

/** One seven-segment digit in the box (x, y, w, h); unlit segments drawn as faint "ghosts". */
function seg7(c: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number, lit: string, ghost: string): void {
  const t = w * 0.19;
  const g = t * 0.14;
  const sk = 0.07; // italic lean
  const P = (px: number, py: number): [number, number] => [x + px + (h - py) * sk, y + py];
  const poly = (pts: Array<[number, number]>): void => {
    c.beginPath();
    pts.forEach(([px, py], i) => { const [X, Y] = P(px, py); if (i === 0) c.moveTo(X, Y); else c.lineTo(X, Y); });
    c.closePath();
    c.fill();
  };
  const hs = (yy: number): Array<[number, number]> => [
    [t / 2 + g, yy], [t + g, yy - t / 2], [w - t - g, yy - t / 2], [w - t / 2 - g, yy], [w - t - g, yy + t / 2], [t + g, yy + t / 2],
  ];
  const vs = (xx: number, y0: number, y1: number): Array<[number, number]> => [
    [xx, y0 + g + t / 2], [xx + t / 2, y0 + g + t], [xx + t / 2, y1 - g - t], [xx, y1 - g - t / 2], [xx - t / 2, y1 - g - t], [xx - t / 2, y0 + g + t],
  ];
  const segs: Record<string, Array<[number, number]>> = {
    a: hs(t / 2), g: hs(h / 2), d: hs(h - t / 2),
    f: vs(t / 2, 0, h / 2), b: vs(w - t / 2, 0, h / 2), e: vs(t / 2, h / 2, h), c: vs(w - t / 2, h / 2, h),
  };
  const on = SEGMENTS[ch] ?? '';
  c.save();
  c.fillStyle = ghost;
  for (const k of 'abcdefg') if (!on.includes(k)) poly(segs[k]);
  c.fillStyle = lit;
  c.shadowColor = lit;
  c.shadowBlur = w * 0.25;
  for (const k of on) poly(segs[k]);
  c.restore();
}

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/**
 * LCD readout: big seven-segment total, the target (or window) beside it, a ▲ / ✓ / ▼ cue
 * (language-neutral) and a fill bar. Same information as the classic `812 / 500 kg` text.
 */
function drawLcd(c: CanvasRenderingContext2D, W: number, H: number, s: { value: number; lo: number; hi: number | null; active: boolean }): void {
  const k = H / 192;
  const lit = s.active ? '#6dffab' : '#ffb27a';
  const accent = s.active ? '#38e07b' : '#ff5a3d';
  const ghost = s.active ? 'rgba(80,255,160,0.07)' : 'rgba(255,150,100,0.07)';
  // glass background with a faint vignette + scanlines
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0c1a1d');
  bg.addColorStop(1, '#050b0d');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  const vg = c.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.6);
  vg.addColorStop(0, s.active ? 'rgba(40,255,140,0.07)' : 'rgba(255,110,60,0.07)');
  vg.addColorStop(1, 'rgba(0,0,0,0.25)');
  c.fillStyle = vg;
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < H; y += 3 * k) c.fillRect(0, y, W, k);
  // frame line in the state colour
  c.strokeStyle = accent;
  c.globalAlpha = 0.85;
  c.lineWidth = 5 * k;
  c.strokeRect(4 * k, 4 * k, W - 8 * k, H - 8 * k);
  c.globalAlpha = 1;
  // One line, all big: VALUE / TARGET kg   (window plates: VALUE kg  LO–HI)
  // Value digits full size; target digits 72 %, slightly dimmer; ▲ / ✓ / ▼ cue on the left.
  const val = String(Math.max(0, Math.round(s.value)));
  const tgt = s.hi !== null ? [String(s.lo), String(s.hi)] : [String(s.lo)];
  const margin = 14 * k;
  const iconW = 40 * k;
  const unitW = 0.62; // "kg" width in digit pitches
  const sepW = 0.55;  // "/" or "–" width in target pitches
  const tScale = 0.72;
  const nTgt = tgt.reduce((n, t) => n + t.length, 0) + (tgt.length - 1) * sepW;
  const units = val.length + 0.35 + (s.hi !== null ? unitW + 0.4 + nTgt * tScale : sepW + 0.2 + nTgt * tScale + 0.25 + unitW * tScale);
  const avail = W - 2 * margin - iconW - 10 * k;
  const pitch = Math.min(64 * k, avail / units);
  const dh = Math.min(118 * k, pitch / 0.56);
  const dw = pitch * 0.84;
  const top = (H - 26 * k - dh) / 2;
  let x = margin + iconW + 10 * k + Math.max(0, (avail - units * pitch) / 2);
  for (const ch of val) { seg7(c, ch, x, top, dw, dh, lit, ghost); x += pitch; }
  x += pitch * 0.35;
  const dim = s.active ? 'rgba(160,255,200,0.85)' : 'rgba(255,205,170,0.85)';
  const tp = pitch * tScale, tdh = dh * tScale, tdw = dw * tScale;
  const ty = top + dh - tdh; // bottom-aligned with the value
  const unit = (ux: number, uh: number): void => {
    c.save();
    c.fillStyle = lit;
    c.shadowColor = lit;
    c.shadowBlur = 6 * k;
    c.font = `800 ${uh * 0.5}px ${MONO}`;
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillText('kg', ux, top + dh);
    c.restore();
  };
  const slash = (sx: number, color: string, dash: boolean): void => {
    c.save();
    c.fillStyle = color;
    c.beginPath();
    if (dash) {
      c.rect(sx + tp * 0.08, ty + tdh * 0.46, tp * sepW * 0.7, tdh * 0.09);
    } else {
      const sw = tp * 0.14;
      c.moveTo(sx + tp * sepW * 0.75, ty);
      c.lineTo(sx + tp * sepW * 0.75 + sw, ty);
      c.lineTo(sx + sw * 0.2, ty + tdh);
      c.lineTo(sx - sw * 0.8, ty + tdh);
      c.closePath();
    }
    c.fill();
    c.restore();
  };
  if (s.hi === null) {
    slash(x, dim, false);
    x += tp * sepW + pitch * 0.2;
    for (const ch of tgt[0]) { seg7(c, ch, x, ty, tdw, tdh, dim, ghost); x += tp; }
    x += pitch * 0.25;
    unit(x, tdh);
  } else {
    unit(x, dh * 0.85);
    x += pitch * (unitW + 0.4);
    tgt.forEach((t, i) => {
      if (i > 0) { slash(x, dim, true); x += tp * sepW; }
      for (const ch of t) { seg7(c, ch, x, ty, tdw, tdh, dim, ghost); x += tp; }
    });
  }
  // cue: ▲ needs more, ▼ too much, ✓ within target
  const under = s.value < s.lo;
  const iconX = margin + iconW / 2, iconY = top + dh / 2, r = 15 * k;
  c.fillStyle = lit;
  c.strokeStyle = lit;
  c.lineWidth = 6 * k;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  if (s.active) {
    c.moveTo(iconX - r, iconY);
    c.lineTo(iconX - r * 0.3, iconY + r * 0.7);
    c.lineTo(iconX + r, iconY - r * 0.75);
    c.stroke();
  } else if (under) {
    c.moveTo(iconX, iconY - r);
    c.lineTo(iconX + r, iconY + r * 0.75);
    c.lineTo(iconX - r, iconY + r * 0.75);
    c.closePath();
    c.fill();
  } else {
    c.moveTo(iconX, iconY + r);
    c.lineTo(iconX + r, iconY - r * 0.75);
    c.lineTo(iconX - r, iconY - r * 0.75);
    c.closePath();
    c.fill();
  }
  // fill bar: progress toward the minimum, or the window on a 0 … 1.25·hi scale
  const bx = 16 * k, by = H - 26 * k, bw = W - 32 * k, bh = 10 * k;
  c.fillStyle = 'rgba(255,255,255,0.08)';
  c.fillRect(bx, by, bw, bh);
  if (s.hi === null) {
    const f = Math.max(0, Math.min(1, s.lo > 0 ? s.value / s.lo : 1));
    c.fillStyle = accent;
    c.shadowColor = accent;
    c.shadowBlur = 10 * k;
    c.fillRect(bx, by, bw * f, bh);
  } else {
    const span = Math.max(1, s.hi * 1.25);
    const x0 = bx + (bw * s.lo) / span, x1 = bx + (bw * s.hi) / span;
    c.fillStyle = 'rgba(56,224,123,0.35)';
    c.fillRect(x0, by, Math.max(2, x1 - x0), bh);
    const mx = bx + bw * Math.max(0, Math.min(1, s.value / span));
    c.fillStyle = lit;
    c.shadowColor = lit;
    c.shadowBlur = 10 * k;
    c.fillRect(mx - 3 * k, by - 5 * k, 6 * k, bh + 10 * k);
  }
  c.shadowBlur = 0;
}
