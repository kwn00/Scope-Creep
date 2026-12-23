/**
 * Pressure plate: kinematic pad + sensor volume. Active while the total mass resting on it is
 * within [minMass, maxMass]. Shows a live in-world readout ("812 / 500 kg").
 *
 * Look: an industrial floor scale. A steel tread plate with a machined rim floats on load cells over a dark tray;
 * an LED line in the rim fills with the load (dashed while the plate is not satisfied); what the plate wants
 * is stencilled on it; an indicator terminal beside it shows the number.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { slotMaterial } from '../../art/decor/materials';
import { canvas2d, diamondPlateMaps, prng } from '../../art/geom';
import type { PlateDef, SolidDef } from '../../types';
import { RAPIER, FLAGS, GROUPS, QUERY, IDENTITY_ROT, halfExtentY } from '../physics';
import { clamp, hashString, yawToward } from '../util';
import type { Prop } from '../props';
import type { ColliderSpec } from '../../catalog';
import { Mesher, rectPath, type Path, type V2, type V3 } from './kit';
import { elementMap, ledStrip, lightPools, MAP_METRES, OFF, ON, placement, StaticModel, tiled, type Led, type Pool } from './look';
import { drawIndicator, INDICATOR_ASPECT } from './readout';
import { Phase, type ElementCtx, type GameElement } from './types';

const SLAB = 0.06;
const SINK = 0.02;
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

/** Emitted radiance of the LEDs; light on the floor relative to what is there. */
const LED_HDR = 1.6;
const POOL_GAIN = 0.9;
const POOL_ADD = 0.42;
const POOL_VEIL = 0.62;
/** Seconds a new state needs to run round the rim. */
const RUN = 0.46;
const _col = new THREE.Color();

/**
 * Some levels lay an invisible static slab (`visible: false`) over a plate for the feet to step on. The scale is then
 * drawn as a taller weighbridge whose tread lies where things really rest. Returns the slab's size and top, or null.
 */
export function plateCover(def: PlateDef, solids: readonly SolidDef[]): { size: V2; top: number } | null {
  const [sx, sz] = def.size ?? [1.4, 1.4];
  for (const s of solids) {
    if (s.visible !== false || s.collide === false || s.rot) continue;
    const top = s.pos[1] + s.size[1] / 2 - def.pos[1];
    if (top <= SLAB + 0.01 || top > SLAB + PAD_ABOVE || Math.abs(s.pos[1] - s.size[1] / 2 - def.pos[1]) > 0.03) continue;
    if (Math.abs(s.pos[0] - def.pos[0]) > 0.02 || Math.abs(s.pos[2] - def.pos[2]) > 0.02) continue;
    if (s.size[0] < sx - 0.01 || s.size[2] < sz - 0.01 || s.size[0] > sx + 0.3 || s.size[2] > sz + 0.3) continue;
    return { size: [s.size[0], s.size[2]], top };
  }
  return null;
}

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
  private readonly sensor: RAPIER.Cuboid;
  private readonly sensorPos: { x: number; y: number; z: number };
  private readonly next = { x: 0, y: 0, z: 0 };
  private sink = 0;
  /** Pad body is kinematic (moving) rather than fixed. */
  private moving = false;
  private pending = false;
  private pendingSteps = 0;

  // what is drawn follows what is true with some weight of its own (render() only; none of it is read by the game)
  /** How far the pad is down in the picture, its speed, and what rests on it and goes along. */
  private dip = 0;
  private dipV = 0;
  private readonly resting: Prop[] = [];
  /** Seconds since the state changed / since a load came to rest that is not what the plate wants. */
  private since = 99;
  private nope = 99;
  /** Load that has been judged, and for how many steps the present one has been the same. */
  private judged = 0;
  private sameLoad = 0;
  private lastLoad = 0;
  /** Load on the dial. */
  private dial = 0;
  private dialWait = 0;

  // visuals
  private readonly pad = new THREE.Group();
  private readonly led: Led;
  private pool!: Pool;
  private readonly model: StaticModel;
  /** How far the scale is raised (m): see plateCover(). */
  private readonly lift: number;
  /** LED fill as drawn (follows the load with a little inertia). */
  private fill = 0;
  // readout
  private readonly canvas: HTMLCanvasElement;
  private readonly tex: THREE.CanvasTexture;

  constructor(ctx: ElementCtx, def: PlateDef, spawn: { x: number; z: number }, solids: readonly SolidDef[] = []) {
    const cover = plateCover(def, solids);
    this.lift = cover ? cover.top - SLAB : 0;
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

    // The terminal stands on the side of the plate that faces the spawn point.
    const yaw = yawToward(px, pz, spawn.x, spawn.z);
    const snapped = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    const faceX = -Math.sin(snapped);
    const faceZ = -Math.cos(snapped);
    this.led = ledStrip(OFF.clone().multiplyScalar(LED_HDR));
    ctx.bin.add(this.led.material);
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = Math.round(1024 / INDICATOR_ASPECT);
    this.tex = ctx.bin.add(new THREE.CanvasTexture(this.canvas));
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;

    const group = new THREE.Group();
    group.name = `plate:${def.id}`;
    group.position.set(px, py, pz);
    ctx.root.add(group);
    this.model = this.buildScale(group, faceX, faceZ, cover?.size ?? null);
    this.drawReadout(true);
  }

  // ───────────────────────────── model ─────────────────────────────

  private buildScale(group: THREE.Group, faceX: number, faceZ: number, base: V2 | null): StaticModel {
    const { ctx, sx, sz, lift } = this;
    const bin = ctx.bin;
    const still = new Mesher();
    const flat: V3 = [-Math.PI / 2, 0, 0]; // outlines are drawn in plan: x, −z
    // tray: a low ramped frame of folded steel around a dark pit, load cells under the corners
    const DARK = '#2b3036';
    if (base) {
      // the weighbridge it stands on: a folded steel plinth with a machined nosing and a kick recess
      still.at([0, 0, 0], flat, () => {
        const out = rectPath(base[0], base[1], 0.02, 0, 0, 3);
        const h = lift + 0.016;
        still.sweep('paint', out, [[0.02, 0], [0.02, 0.014], [0.001, 0.016], [0, 0.018], [0, h - 0.012], [0.0015, h - 0.0105]], { color: '#3b434b', bevel: 0.006 });
        still.sweep('metal', out, [[0.0015, h - 0.0105], [-0.0015, h - 0.009], [-0.0015, h - 0.002], [0.001, h], [0.034, h], [0.036, h - 0.003], [0.036, lift - 0.01]], { color: '#c9ced3', bevel: 0.006 });
      });
    }
    still.at([0, lift, 0], flat, () => {
      still.sweep('paint', rectPath(sx, sz), [[0, 0], [0, 0.014], [0.004, 0.0185], [0.026, 0.025], [0.03, 0.025], [0.032, 0.023], [0.032, 0.004]], { color: DARK, bevel: 0.007 });
      still.sweep('paint', rectPath(sx - 0.064, sz - 0.064), [[0, 0.004], [0.002, 0.004]], { color: '#0c0e10', front: true });
    });
    still.at([0, lift, 0], [0, 0, 0], () => { for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const cx = x * (sx / 2 - 0.13), cz = z * (sz / 2 - 0.1);
      still.box('metal', [0.12, 0.018, 0.034], [cx, 0.014, cz], { r: 0.002, color: '#b7bdc3' });
      still.at([cx + x * 0.035, 0.023, cz], flat, () => still.lathe('metal', [[0.013, 0], [0.013, 0.012], [0.011, 0.014], [0, 0.014]], { seg: 14, color: '#e2e6ea' }));
    } });

    // the moving pad: rim, LED line, tread plate
    const lw = clamp(0.014 + 0.009 * Math.max(sx, sz), 0.024, 0.044); // has to read from across a hall
    const pw = sx - 0.08, pd = sz - 0.08;
    const R = 0.055;
    const outline = rectPath(pw, pd, R, 0, 0, 6);
    const top = SLAB + 0.0005;
    const rim = new Mesher();
    const IN = 0.016;
    rim.at([0, 0, 0], flat, () => {
      rim.sweep('metal', outline, [[0.006, 0.032], [0, 0.036], [0, top - 0.004], [0.004, top], [IN, top], [IN, top - 0.004]], { color: '#d3d8dc', bevel: 0.007 });
      rim.sweep('paint', outline, [[IN + lw, top - 0.004], [IN + lw, top + 0.0002], [IN + lw + 0.002, top + 0.0002]], { color: '#15181b', bevel: 0.0015 });
    });
    const i2 = IN + lw + 0.002;
    const plate = new Mesher();
    plate.at([0, 0, 0], flat, () => plate.sweep('tread', outline, [[i2, top - 0.003], [i2, top], [i2 + 0.0022, top + 0.0014]], { front: true, bevel: 0.004 }));
    // countersunk screws hold the tread plate
    const holes: V2[] = [];
    const nx = Math.max(1, Math.round((pw - 0.3) / 0.62)), nz = Math.max(1, Math.round((pd - 0.3) / 0.62));
    const ex = pw / 2 - i2 - 0.035, ez = pd / 2 - i2 - 0.035;
    for (let i = 0; i <= nx; i++) for (const s of [-1, 1]) holes.push([-ex + (2 * ex * i) / nx, s * ez]);
    for (let i = 1; i < nz; i++) for (const s of [-1, 1]) holes.push([s * ex, -ez + (2 * ez * i) / nz]);
    for (const [x, z] of holes) {
      rim.at([x, top + 0.0012, z], flat, () => {
        rim.lathe('metal', [[0.0125, 0], [0.011, 0.0011], [0.0055, 0.0011], [0.005, -0.001]], { seg: 10, color: '#eceff2', bevel: 0.002 });
        rim.lathe('paint', [[0.0052, -0.0006], [0, -0.0006]], { seg: 6, color: '#0b0c0d' });
      });
    }
    const add = (g: THREE.BufferGeometry | null, m: THREE.Material, parent: THREE.Object3D, cast = true): THREE.Mesh | null => {
      if (!g) return null;
      const mesh = new THREE.Mesh(bin.add(g), m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    for (const p of rim.parts()) add(p.geometry, p.material ?? slotMaterial(p.slot), this.pad);
    add(plate.geometry('tread'), this.treadMaterial(pw, pd, faceX, faceZ), this.pad);
    const line = ringGeometry(outline, IN + 0.001, IN + lw - 0.0005, top - 0.0012, faceX, -faceZ);
    line.rotateX(-Math.PI / 2);
    add(line, this.led.material, this.pad, false);
    this.pad.position.y = lift;
    group.add(this.pad);

    // light of the rim on the floor around the plate
    this.pool = lightPools([{ w: (base?.[0] ?? sx) - 0.03, h: (base?.[1] ?? sz) - 0.03, soft: 0.1, reach: 0.8, inside: 0, pos: [0, 0.004, 0], rot: flat }], bin);
    group.add(this.pool.group);

    // indicator terminal: local +Z faces the reader
    const half = Math.abs(faceX) > 0.5 ? sx / 2 : sz / 2;
    const at = half + 0.32;
    const turn = Math.atan2(faceX, faceZ);
    const lamp = new Mesher();
    still.at([faceX * at, 0, faceZ * at], [0, turn, 0], () => buildTerminal(still, lamp, at - half));
    const node = new THREE.Group();
    node.position.set(faceX * at, 0, faceZ * at);
    node.rotation.y = turn;
    add(lamp.geometry('lamp'), this.led.material, node, false);
    const glass = new THREE.PlaneGeometry(SCREEN_W, SCREEN_W / INDICATOR_ASPECT);
    const smear = tiled(elementMap('smudge.orm'), SCREEN_W / MAP_METRES.smudge);
    if (smear) smear.repeat.y = smear.repeat.x / INDICATOR_ASPECT;
    const screen = add(glass, bin.add(new THREE.MeshStandardMaterial({
      color: 0x050607, roughness: smear ? 1 : 0.09, roughnessMap: smear, metalness: 0,
      emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 1.9,
    })), node, false)!;
    screen.position.copy(HEAD.at(0, 0.004, 0.0012));
    screen.rotation.x = HEAD.tilt;
    group.add(node);
    return new StaticModel(ctx.root, still, placement([this.def.pos[0], this.def.pos[1], this.def.pos[2]]));
  }

  /** Steel tread with what the plate wants stencilled on it, scuffed where things land. */
  private treadMaterial(w: number, d: number, faceX: number, faceZ: number): THREE.MeshStandardMaterial {
    const N = tiled(elementMap('tread.normal'), 1 / MAP_METRES.tread);
    const O = tiled(elementMap('tread.orm'), 1 / MAP_METRES.tread);
    const old = N && O ? null : diamondPlateMaps();
    const paint = this.stencil(w, d, faceX, faceZ);
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 1, roughness: O || old?.roughness ? 1 : 0.42,
      map: paint, normalMap: N ?? tiled(old?.normal ?? null, 1 / 0.24), roughnessMap: O ?? tiled(old?.roughness ?? null, 1 / 0.24),
      normalScale: new THREE.Vector2(1.25, 1.25),
    });
    if (!paint) m.color.set('#7f868c');
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', /* glsl */ `#include <metalnessmap_fragment>
        {
          // the colour map's alpha says where bare metal is; dirt and dull spots come with the tread
          float bare = clamp( ( diffuseColor.a - 0.25 ) / 0.75, 0.0, 1.0 );
          metalnessFactor *= bare;
          #if defined( USE_ROUGHNESSMAP ) && ${O ? 1 : 0}
            metalnessFactor *= texelRoughness.b;
            diffuseColor.rgb *= texelRoughness.r;
          #endif
          roughnessFactor = mix( max( roughnessFactor, 0.6 ), roughnessFactor + 0.06, bare );
        }`);
    };
    m.customProgramCacheKey = () => `element-tread${O ? 1 : 0}`;
    return this.ctx.bin.add(m);
  }

  private stencil(w: number, d: number, faceX: number, faceZ: number): THREE.CanvasTexture | null {
    const big = Math.max(w, d);
    const S = big > 2.2 ? 1024 : 768;
    const c = canvas2d((S * w) / big, (S * d) / big);
    if (!c) return null;
    const { ctx: g } = c;
    const ppm = S / big;
    const rnd = prng(hashString(`plate:${this.def.id}`));
    const img = g.createImageData(c.w, c.h);
    // rolled steel: slow tone drift, darker towards the rim where nobody steps
    const k = [rnd() * 9, rnd() * 9, rnd() * 9];
    // (waves along x, along y and across: a table each instead of four sines per pixel)
    const table = (n: number, f: (i: number) => number): Float64Array => Float64Array.from({ length: n }, (_, i) => f(i));
    const waveX = table(c.w, (x) => Math.sin((x / ppm) * 3.1 + k[0])), waveY = table(c.h, (y) => Math.sin((y / ppm) * 2.3 + k[1]));
    const across = table(c.w + c.h, (i) => 0.6 * Math.sin((i / ppm) * 5.3 + k[2]));
    const rimX = table(c.w, (x) => Math.exp(-Math.min(x / ppm, w - x / ppm) / 0.05)), rimY = table(c.h, (y) => Math.exp(-Math.min(y / ppm, d - y / ppm) / 0.05));
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const drift = waveX[x] * waveY[y] + across[x + y];
      const v = 132 + drift * 5 - 20 * Math.max(rimX[x], rimY[y]);
      const o = (y * c.w + x) * 4;
      img.data[o] = v;
      img.data[o + 1] = v + 2;
      img.data[o + 2] = v + 5;
      img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);

    // paint goes through a layer of its own so that wear can eat into it
    const layer = canvas2d(c.w, c.h);
    if (layer) {
      const l = layer.ctx;
      const lo = Math.ceil(this.def.minMass - 1e-6);
      const text = this.def.maxMass !== undefined ? `${lo}–${Math.floor(this.def.maxMass + 1e-6)}` : `${lo}`;
      l.translate(c.w / 2, c.h / 2);
      l.rotate(Math.atan2(-faceX, faceZ));
      const along = Math.abs(faceX) > 0.5 ? d : w, deep = Math.abs(faceX) > 0.5 ? w : d;
      l.scale(ppm, ppm);
      drawStencil(l, along, deep, text);
      // chips and scrapes
      l.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 90 * w * d; i++) {
        const x = (rnd() - 0.5) * along, y = (rnd() - 0.5) * deep, a = rnd() * Math.PI, len = 0.01 + rnd() * rnd() * 0.16;
        l.globalAlpha = 0.25 + rnd() * 0.6;
        l.lineWidth = 0.001 + rnd() * 0.0035;
        l.beginPath();
        l.moveTo(x, y);
        l.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        l.stroke();
      }
      for (let i = 0; i < 260 * w * d; i++) {
        l.globalAlpha = 0.4 + rnd() * 0.6;
        l.beginPath();
        l.arc((rnd() - 0.5) * along, (rnd() - 0.5) * deep, 0.001 + rnd() * rnd() * 0.007, 0, Math.PI * 2);
        l.fill();
      }
      const P = l.getImageData(0, 0, c.w, c.h).data;
      const base = g.getImageData(0, 0, c.w, c.h);
      for (let i = 0; i < P.length; i += 4) {
        const a = (P[i + 3] / 255) * 0.86;
        if (a <= 0) continue;
        for (let j = 0; j < 3; j++) base.data[i + j] += (P[i + j] - base.data[i + j]) * a;
        base.data[i + 3] = 255 * (1 - 0.75 * a);
      }
      g.putImageData(base, 0, 0);
    }
    const t = this.ctx.bin.add(new THREE.CanvasTexture(c.canvas));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.repeat.set(1 / w, 1 / d);
    t.offset.set(0.5, 0.5);
    return t;
  }

  prime(): void {
    this.fill = this.wantedFill();
    this.judged = this.lastLoad = this.dial = this.total;
    this.settle();
  }

  /** Everything that is drawn is where it belongs. */
  private settle(): void {
    this.since = this.nope = 99;
    this.fill = this.wantedFill();
    this.dip = this.wantedDip();
    this.dipV = 0;
    this.dial = this.total;
  }

  /** Light runs once round the rim, as if the plate had just been switched on. */
  greet(delay: number): void {
    if (!this.active) this.hello = -delay;
  }
  private hello = 99;

  /** The pad gives a little under any load, and goes all the way down under the right one. */
  private wantedDip(): number {
    const d = this.def;
    if (this.active) return SINK;
    if (this.total <= 0) return 0;
    return d.maxMass !== undefined && this.total > d.maxMass ? SINK : 0.35 * SINK * clamp(this.total / Math.max(1e-3, d.minMass), 0, 1);
  }

  /** How far the LED line is lit: the share of the load that is there (never quite dark, so it reads as on). */
  private wantedFill(): number {
    const d = this.def;
    if (this.active || (d.maxMass !== undefined && this.total > d.maxMass)) return 1;
    return 0.06 + 0.94 * clamp(d.minMass > 0 ? this.total / d.minMass : 1, 0, 1);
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
    this.resting.length = 0;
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
        this.resting.push(cand[i]);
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
          this.resting.push(cand[i]);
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
        this.since = 0;
        this.nope = 99;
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
    // a new load has come to rest and it is not the right one
    this.sameLoad = Math.abs(total - this.lastLoad) < 1e-6 ? this.sameLoad + 1 : 0;
    this.lastLoad = total;
    if (this.sameLoad === 16 && total !== this.judged) {
      if (total > this.judged + 1e-6 && !this.active) this.nope = 0;
      this.judged = total;
    }
  }

  /** The pad as a spring with a weight on it: it overshoots a little and settles. */
  private sag(dt: number): void {
    const to = this.wantedDip();
    const w = 2 * Math.PI * (this.active ? 6.5 : 8);
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.dipV += (w * w * (to - this.dip) - 2 * 0.34 * w * this.dipV) * h;
      this.dip += this.dipV * h;
    }
    this.dip = clamp(this.dip, -0.003, SINK * 1.35);
  }

  render(dt: number, time: number): void {
    this.model.ensure();
    if (dt > 0) {
      this.since += dt;
      this.nope += dt;
      this.hello += dt;
      this.sag(dt);
      this.fill += (this.wantedFill() - this.fill) * clamp(dt * (this.active ? 14 : 7), 0, 1);
    } else this.settle(); // a still picture shows where everything ends up
    this.pad.position.y = this.lift - this.dip;
    // What stands on the pad goes down with it. The body has done `sink` of the way; under a static slab (`lift`) it
    // does not move at all.
    const extra = this.dip - (this.lift ? 0 : this.sink);
    for (const p of this.resting) if (!p.held) p.mesh.position.y -= extra;

    // the new state runs round the rim from the terminal, both ways, and closes on the far side
    const { led } = this;
    const run = clamp(this.since / RUN, 0, 1);
    const e = 1 - (1 - run) ** 1.7;
    const now = this.active ? ON : OFF, old = this.active ? OFF : ON;
    led.wipe.value = run < 1 ? -0.02 + 1.04 * e : 2;
    led.dash.value = this.active ? 0 : 1;
    led.fromDash.value = 1 - led.dash.value;
    led.spark.value = run < 1 ? (this.active ? 2.6 : 0.5) * Math.min(1, this.since * 18) : 0;
    // closed: one flash
    const flash = this.active && run >= 1 ? 1.5 * Math.exp(-(this.since - RUN) * 7) : 0;
    // refused: two short dips
    const no = this.nope < 0.5 ? 0.5 - 0.5 * Math.cos((this.nope / 0.25) * 2 * Math.PI) : 0;
    const k = LED_HDR * (1 + flash) * (1 - 0.85 * no);
    led.material.color.copy(now).multiplyScalar(k);
    led.from.value.copy(old).multiplyScalar(LED_HDR);
    led.fill.value = this.fill;
    if (this.hello < 0.9 && run >= 1) {
      // switched on: dark behind the spark, then all of it
      const h = clamp(this.hello / 0.55, 0, 1);
      led.wipe.value = -0.03 + 1.06 * h;
      led.from.value.multiplyScalar(0).lerp(OFF, 0.12);
      led.fromDash.value = 1;
      led.spark.value = h > 0 && h < 1 ? 1.6 : 0;
      if (h >= 1) led.wipe.value = 2;
    }

    // its light on the floor: the red goes out, the green comes up behind the spark
    const f = this.active ? e : 1 - e;
    if (f < 0.5) _col.copy(OFF).multiplyScalar(1 - 2 * f);
    else _col.copy(ON).multiplyScalar(2 * f - 1);
    // calling for something to be put on it: the light breathes until the plate is satisfied
    const breath = 1 - (1 - f) * 0.22 * (0.5 + 0.5 * Math.sin(time * 2.6));
    const on = (0.8 + 0.2 * this.fill) * breath * (1 + 0.9 * flash) * (1 - 0.7 * no);
    this.pool.set(_col, POOL_GAIN * on, POOL_ADD * on, Math.min(0.85, POOL_VEIL * on) * Math.abs(2 * f - 1));
    this.turnDial(dt);
    this.drawReadout(false);
  }

  /** The dial counts up to the load and is there when the plate decides. */
  private turnDial(dt: number): void {
    if (dt <= 0) return;
    const gap = this.total - this.dial;
    const step = Math.max(Math.abs(gap) * (1 - Math.exp(-dt * 13)), dt * 0.02 * Math.max(10, this.def.minMass));
    this.dial = Math.abs(gap) <= step ? this.total : this.dial + Math.sign(gap) * step;
    this.dialWait -= dt;
  }

  private shownTotal = NaN;
  private shownActive = false;
  private shownSettling = false;
  /** The readout's semantic text (`812 / 500 kg` or `48 kg (40–60)`), as rendered on the LCD. */
  readoutText = '';

  private drawReadout(force: boolean): void {
    const d = this.def;
    // Whole-kg display that never contradicts the plate's state: below the minimum round down, above
    // the maximum round up, inside the window clamp to the displayed bounds (no red "400 / 400 kg").
    const lo = Math.ceil(d.minMass - 1e-6);
    const hi = d.maxMass !== undefined ? Math.floor(d.maxMass + 1e-6) : Infinity;
    const settling = !force && this.dial !== this.total;
    // no more than 25 new pictures of the dial per second while it runs
    if (settling && this.dialWait > 0) return;
    const show = (raw: number): number => (raw < d.minMass ? Math.min(Math.floor(raw), lo - 1 < 0 ? 0 : lo - 1)
      : d.maxMass !== undefined && raw > d.maxMass ? Math.max(Math.ceil(raw), hi + 1)
      : Math.min(Math.max(Math.round(raw), lo), hi));
    // while it counts the number may lag behind, but never say the opposite of the light
    let t = show(settling ? this.dial : this.total);
    if (settling) t = this.active ? clamp(t, lo, hi) : t >= lo && t <= hi ? Math.max(0, lo - 1) : t;
    if (!force && t === this.shownTotal && this.active === this.shownActive && settling === this.shownSettling) return;
    this.shownTotal = t;
    this.shownActive = this.active;
    this.shownSettling = settling;
    this.dialWait = 0.04;
    const text = d.maxMass !== undefined
      ? `${t} kg (${lo}–${hi})`
      : `${t} / ${lo} kg`;
    this.readoutText = text;
    const c = this.canvas.getContext('2d');
    if (!c) return;
    drawIndicator(c, this.canvas.width, this.canvas.height, {
      value: t,
      lo,
      hi: d.maxMass !== undefined ? hi : null,
      active: this.active,
      settling,
    });
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.resting.length = 0;
    this.model.dispose();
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

// ───────────────────────────── terminal ─────────────────────────────

const SCREEN_W = 0.535;

/** The tilted head of the terminal: `at(x, y, z)` = a point on its face (y up the slope, z out of it). */
const HEAD = (() => {
  const lean = 57 * (Math.PI / 180); // slope from the horizontal
  const c = new THREE.Vector3(0, 0.258, 0.012);
  return {
    tilt: lean - Math.PI / 2,
    at: (x: number, y: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(x, c.y + y * Math.sin(lean) + z * Math.cos(lean), c.z - y * Math.cos(lean) + z * Math.sin(lean)),
  };
})();

/**
 * Weighing terminal, 0.62 m wide and 0.38 m high: cast foot, two steel cheeks, a tilted head with a glass front,
 * a lamp across its top edge that is seen from every side, and an armoured cable to the scale.
 */
function buildTerminal(k: Mesher, lamp: Mesher, gap: number): void {
  const GRAPHITE = '#30363d', DARK = '#191c20';
  // foot
  k.at([0, 0, -0.012], [-Math.PI / 2, 0, 0], () => k.prism('metal', rectPath(0.5, 0.22, 0.03), 0, 0.014, { edge: 0.004, color: '#aab0b6', back: false }));
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.at([x * 0.222, 0.014, -0.012 + z * 0.084], [-Math.PI / 2, 0, 0], () => k.lathe('metal', [[0.0105, 0], [0.0105, 0.005], [0.008, 0.007], [0.005, 0.007], [0.005, 0.003], [0, 0.003]], { seg: 10, color: '#dfe3e7', bevel: 0.0035 }));
  // cheeks and the box between them
  for (const s of [-1, 1]) {
    k.side('metal', [[0.066, 0.014], [0.052, 0.1], [0.03, 0.147], [-0.08, 0.316], [-0.098, 0.3], [-0.098, 0.014]], s * 0.196 - 0.006, s * 0.196 + 0.006, { r: [0.01, 0.03, 0.004, 0.004, 0.02, 0.01], edge: 0.002, color: '#c3c9ce', turn: true });
  }
  k.side('paint', [[0.05, 0.014], [0.04, 0.17], [-0.05, 0.3], [-0.08, 0.28], [-0.08, 0.014]], -0.19, 0.19, { r: 0.012, edge: 0.001, color: DARK });
  for (let i = 0; i < 5; i++) k.box('rubber', [0.2, 0.006, 0.006], [0, 0.09 + i * 0.022, -0.081], { r: 0.0015, color: '#0d0f11' });
  // head
  const face = (z: number): V3 => HEAD.at(0, 0, z).toArray() as unknown as V3;
  k.at(face(0), [HEAD.tilt, 0, 0], () => {
    k.prism('paint', rectPath(0.62, 0.27, 0.022, 0, 0, 5), -0.046, -0.004, { edge: 0.006, color: GRAPHITE });
    // raised bezel, chamfered towards the glass
    k.frame('paint', 0.62, 0.27, [[0.006, -0.005], [0.006, 0.0005], [0.011, 0.005], [0.03, 0.005], [0.037, 0.0008]], { r: 0.022, color: GRAPHITE, bevel: 0.009 });
    k.quad('gloss', 0.548, 0.2, [0, 0.004, 0.0009], { color: '#050607' });
    // membrane keys and the maker's plate under the glass
    for (let i = 0; i < 4; i++) k.box('rubber', [0.03, 0.0095, 0.004], [0.125 + i * 0.038, -0.1165, 0.0055], { r: 0.0018, color: i === 3 ? '#c8553d' : '#4a525a' });
    k.box('metal', [0.09, 0.0095, 0.0016], [-0.215, -0.1165, 0.0056], { r: 0.0006, color: '#dfe3e6' });
    for (const x of [-1, 1]) for (const y of [-1, 1]) k.screw([x * 0.293, y * 0.118, 0.0045], 0.0052);
  });
  // lamp: a frosted rod in two clamps along the top edge
  const l = HEAD.at(0, 0.143, -0.02);
  lamp.at([-0.235, l.y, l.z], [0, Math.PI / 2, 0], () => lamp.lathe('lamp', [[0.001, -0.001], [0.0105, 0.001], [0.0105, 0.469], [0.001, 0.471]], { seg: 14, bevel: 0.012 }));
  for (const x of [-0.24, 0.24]) k.box('metal', [0.018, 0.034, 0.034], [x, l.y - 0.004, l.z], { r: 0.006, color: '#c3c9ce' });
  // cable to the scale
  const z0 = -0.088, z1 = -gap + 0.02;
  for (const [x, c] of [[-0.05, '#17191c'], [0.045, '#23272c']] as Array<[number, string]>) {
    k.tube('rubber', [[x, 0.052, z0 + 0.012], [x, 0.05, z0 - 0.012], [x * 1.3, 0.02, z0 - 0.045], [x * 1.9 + 0.02, 0.0085, (z0 + z1) / 2], [x * 1.4, 0.012, z1 + 0.03], [x * 1.4, 0.02, z1 - 0.012]], 0.0075, { seg: 8, color: c, steps: 22 });
    k.at([x, 0.052, z0 + 0.008], [0, Math.PI, 0], () => k.lathe('plastic', [[0.0135, 0], [0.0135, 0.01], [0.01, 0.017], [0.0078, 0.02]], { seg: 12, color: '#101214', bevel: 0.009 }));
  }
  k.box('metal', [0.17, 0.006, 0.022], [0.01, 0.0175, (z0 + z1) / 2], { r: 0.002, color: '#b9bfc5' });
}

// ───────────────────────────── visual helpers ─────────────────────────────

/** Paint on the plate: corner brackets, a weight, and how much. Metres, centred, y down, up = away from the reader. */
function drawStencil(c: CanvasRenderingContext2D, w: number, d: number, text: string): void {
  c.fillStyle = c.strokeStyle = '#f1ece0';
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
  const s = Math.min(w, d);
  const x = w / 2 - s * 0.13, y = d / 2 - s * 0.13, a = s * 0.13;
  c.lineWidth = s * 0.02;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    c.beginPath();
    c.moveTo(sx * (x - a), sy * y);
    c.lineTo(sx * x, sy * y);
    c.lineTo(sx * x, sy * (y - a));
    c.stroke();
  }
  // a cast weight: handle, neck, body
  const u = s * 0.15;
  c.save();
  c.translate(0, -s * 0.13);
  c.lineWidth = u * 0.24;
  c.beginPath();
  c.arc(0, -u * 0.62, u * 0.36, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.moveTo(-u * 0.5, -u * 0.22);
  c.lineTo(u * 0.5, -u * 0.22);
  c.lineTo(u * 0.98, u * 0.95);
  c.lineTo(-u * 0.98, u * 0.95);
  c.closePath();
  c.fill();
  c.restore();
  // characters are measured at 100 px: canvas text below 1 px does not exist
  const h = s * 0.2;
  c.save();
  c.translate(0, s * 0.17);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `900 100px ${STENCIL}`;
  const label = `${text} kg`;
  const k = Math.min(h / 100, (w * 0.72) / Math.max(1, c.measureText(label).width));
  c.scale(k, k);
  c.fillText(label, 0, 0);
  // stencil bridges
  c.globalCompositeOperation = 'destination-out';
  for (const dy of [-13, 13]) c.fillRect(-400, dy - 1.6, 800, 3.2);
  c.restore();
}

const STENCIL = "'Arial Black','Helvetica Neue','Inter','Noto Sans KR',Arial,sans-serif";

/**
 * Flat strip between two insets of a closed outline (plan, facing +Z) at height z. uv = (0‥1 from the point in
 * direction (fx, fy) both ways round to the opposite side, metres along the strip).
 */
function ringGeometry(path: Path, in0: number, in1: number, z: number, fx: number, fy: number): THREE.BufferGeometry {
  // where the ray from the centre in direction (fx, fy) leaves the outline: the terminal's side
  interface P { x: number; y: number; mx: number; my: number }
  const pts: P[] = path.map((p) => ({ x: p.x, y: p.y, mx: p.mx, my: p.my }));
  const cut = (dx: number, dy: number): number => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const sa = a.x * dy - a.y * dx, sb = b.x * dy - b.y * dx;
      if (sa * sb > 0 || sa === sb) continue;
      const t = sa / (sa - sb);
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (x * dx + y * dy <= 0) continue;
      if (t < 1e-6) return i;
      if (t > 1 - 1e-6) return (i + 1) % pts.length;
      pts.splice(i + 1, 0, { x, y, mx: a.mx + (b.mx - a.mx) * t, my: a.my + (b.my - a.my) * t });
      return i + 1;
    }
    return 0;
  };
  const start = cut(fx, fy);
  const ring = [...pts.slice(start), ...pts.slice(0, start)];
  pts.length = 0;
  pts.push(...ring);
  cut(-fx, -fy);
  pts.push(pts[0]);
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const half = run[run.length - 1] / 2;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  pts.forEach((p, i) => {
    const u = run[i] <= half ? run[i] / half : (2 * half - run[i]) / half;
    // dashes run symmetrically away from the terminal
    const v = run[i] <= half ? run[i] : 2 * half - run[i];
    for (const d of [in0, in1]) {
      pos.push(p.x + p.mx * d, p.y + p.my * d, z);
      uv.push(u, v);
    }
    if (i) idx.push(2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 2, 2 * i + 1, 2 * i - 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
