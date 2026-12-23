/**
 * Director of the moments of play: watches the running level from outside (public state, nothing else) and answers with
 * light, dust and weight. It never changes the game: aim, physics, timing and what the player is told stay the same.
 *
 *   aiming     a line round what can be picked up                                                       outline.ts
 *   holding    where it would come down and how large it is by then; the outline warms while it grows    guide.ts
 *   refused    it shakes its head, the outline turns coral
 *   let go     the outline runs outwards, the footprint snaps shut on the floor
 *   landing    everything follows from true mass and speed: how much dust, crumbs, how far the picture dips, whether
 *              leaves and paper tremble, small things hop, the ceiling lets go of a little dust
 *   plate      air out of the gap as it goes down · door: air and dust at the edge, light on the floor (spill.ts)
 *   laser      sparks and smoke where it is cut · barrier: what it sends back dissolves here and appears there
 *   start      lasers, plates and things to pick up show themselves once
 *
 * At most: outline 2 draw calls + one per part of the object, guide 1, particles 1, one per open door in sight.
 */
import * as THREE from 'three';
import type { ColliderSpec } from '../../catalog';
import { CONFIG } from '../../config';
import type { Game } from '../../game/Game';
import { BeamElement } from '../../game/elements/beam';
import type { DoorElement } from '../../game/elements/door';
import { PlateElement } from '../../game/elements/plate';
import type { GrabSystem } from '../../game/grab';
import { FLAGS, QUERY, RAPIER, halfExtentY } from '../../game/physics';
import type { Prop } from '../../game/props';
import { clamp, smoothstep, yawFromQuat } from '../../game/util';
import { advanceShock, startShock, stopShock } from '../../render/shock';
import type { PropKind } from '../../types';
import { prefersReducedMotion } from '../dom';
import { Guide } from './guide';
import { MotionBlur } from './motionBlur';
import { Outline } from './outline';
import { CHIP, CLOUD, GLINT, Particles, rnd, SPARK, spread } from './particles';
import { Spill, spillMaterial } from './spill';

type Ink = readonly [number, number, number];
const IVORY: Ink = [1, 0.9, 0.74];
// colours are darker than ivory: as bright as paper every one of them would turn white on the screen
const CORAL: Ink = [0.8, 0.1, 0.045];
/** Growing is warm, shrinking is cool. */
const GROW: Ink = [0.85, 0.3, 0.05];
const SHRINK: Ink = [0.06, 0.5, 0.56];
const AMBER: Ink = [0.85, 0.27, 0.03];

/** How much a thing gives when it hits the ground (share of its height, at full power). */
const SOFT: Partial<Record<PropKind, number>> = { ball: 0.16, duck: 0.13, cone: 0.06, crate: 0.03, mvp: 0.03, binder: 0.012, cabinet: 0.008 };

/** Half extents of an object at scale 1. */
function halfSize(c: ColliderSpec): [number, number, number] {
  if (c.shape === 'box') return [c.half[0], c.half[1], c.half[2]];
  if (c.shape === 'cylinder') return [c.radius, c.halfHeight, c.radius];
  return [c.radius, c.radius, c.radius];
}

interface Track {
  /** Where it was in the last picture. */
  at: THREE.Vector3;
  /** Fastest fall since it last touched something (m/s, positive). */
  fall: number;
  cooldown: number;
  /** Seconds since it was let go (large: long ago). */
  free: number;
  /** Squash: seconds since the blow, how strong. */
  hitT: number;
  hit: number;
  /** Hop of a small thing next to a heavy landing: delay, then time; height (m), direction of the tilt. */
  hopT: number;
  hop: number;
  hopDir: number;
  dirty: boolean;
}

/** One value that is pushed and swings back. */
class Spring {
  x = 0;
  v = 0;
  step(dt: number, hz: number, damping: number): void {
    const w = 2 * Math.PI * hz;
    for (let left = dt; left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.v += (-w * w * this.x - 2 * damping * w * this.v) * h;
      this.x += this.v * h;
    }
  }
}

export class WorldFx {
  private readonly game: Game;
  private readonly outline = new Outline();
  private readonly guide = new Guide();
  private readonly dust = new Particles();
  private readonly blur = new MotionBlur();
  private spill: Spill | null = null;
  private on = false;
  private wantBlur = false;
  private rt: Game['runtime'] = null;
  private readonly tracks = new Map<Prop, Track>();
  private plates: Array<{ el: PlateElement; active: boolean }> = [];
  private beams: Array<{ el: BeamElement; cut: boolean; next: number; smoke: number }> = [];
  private doors: Array<{ el: DoorElement; f: number }> = [];

  private held: Prop | null = null;
  private lnScale = 0;
  private rate = 0;
  private refused = 0;
  private sentBack = 0;
  private shake = 9;
  private shakeProp: Prop | null = null;
  /** Something that comes back: seconds since, and what. */
  private back = 9;
  private backProp: Prop | null = null;

  /** Weight on the camera: how far it sinks (thousandths of the picture's height) and roll (radians). */
  private readonly dip = new Spring();
  private readonly roll = new Spring();
  private heavy = 0;
  private shifted = false;

  private readonly dir = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly l0 = { r: 0, g: 0, b: 0 };
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  private white = 1;
  private calm = false;
  private low = false;

  constructor(game: Game) {
    this.game = game;
  }

  /** What it draws with, for compiling ahead. */
  get materials(): THREE.Material[] {
    return [...this.outline.materials, ...this.guide.materials, ...this.dust.materials, spillMaterial(), ...(this.wantBlur ? this.blur.materials : [])];
  }

  setMotionBlur(on: boolean): void {
    this.wantBlur = on;
    this.blur.enable(this.game.scene, this.on && on);
  }

  /** Switch on while a level is being played. */
  play(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    const { game } = this;
    this.blur.enable(game.scene, on && this.wantBlur);
    if (!on) {
      game.decorate = null;
      this.reset();
      for (const o of [this.outline.object, this.guide.object, this.dust.object]) o.removeFromParent();
      return;
    }
    this.guide.warm();
    game.scene.add(this.outline.object, this.guide.object, this.dust.object);
    game.decorate = (dt) => {
      try {
        this.frame(Math.min(0.1, dt));
      } catch (err) {
        // decoration must never get in the way of the game
        console.warn('[fx] switched off', err);
        this.play(false);
      }
    };
  }

  /** Same, for tools that drive the clock themselves (scripts/gfx/moments.mjs). */
  manual(on: boolean): void {
    this.play(on);
  }

  /** The level begins: what matters in it shows itself once, nearest first. */
  arrive(): void {
    const rt = this.game.runtime;
    if (!rt || prefersReducedMotion()) return;
    this.bind();
    const eye = rt.player.feet;
    const order = [
      ...this.plates.map(({ el }) => ({ d: Math.hypot(el.def.pos[0] - eye.x, el.def.pos[2] - eye.z), go: (t: number) => el.greet(t) })),
      ...this.beams.map(({ el }) => ({ d: Math.hypot(el.def.from[0] - eye.x, el.def.from[2] - eye.z), go: (t: number) => el.greet(t) })),
      ...rt.props.list.filter((p) => p.grabbable).map((p) => ({ d: p.curPos.distanceTo(eye), go: (t: number) => this.twinkle(p, t) })),
    ].sort((a, b) => a.d - b.d);
    order.forEach((o, i) => o.go(0.25 + Math.min(1.2, i * 0.16)));
  }

  private twinkle(p: Prop, delay: number): void {
    const [hx, hy, hz] = halfSize(p.spec.collider);
    const k = 3.4 * this.white;
    const cam = this.game.camera.position;
    const s = p.scale;
    // on the edge that faces the eye
    const dx = Math.sign(cam.x - p.curPos.x) || 1, dz = Math.sign(cam.z - p.curPos.z) || 1;
    const at = this.v.set(p.curPos.x + hx * s * dx, p.curPos.y + hy * s, p.curPos.z + hz * s * dz);
    const size = clamp(0.075 * at.distanceTo(cam), 0.12, 0.9);
    at.lerp(cam, Math.min(0.3, size / Math.max(0.1, at.distanceTo(cam)))); // in front of it, not half inside
    this.dust.add({ kind: GLINT, x: at.x, y: at.y, z: at.z, size, r: k, g: 0.9 * k, b: 0.7 * k, life: 0.7, delay });
  }

  // ───────────────────────────── level ─────────────────────────────

  /** Look the level up when it is a new one. */
  private bind(): void {
    const rt = this.game.runtime;
    if (rt === this.rt) return;
    this.reset();
    this.rt = rt;
    if (!rt) return;
    this.refused = rt.grab.notes.refused;
    this.sentBack = rt.grab.notes.sentBack;
    this.plates = rt.elements.filter((e): e is PlateElement => e instanceof PlateElement).map((el) => ({ el, active: el.active }));
    this.beams = rt.elements.filter((e): e is BeamElement => e instanceof BeamElement).map((el) => ({ el, cut: el.cut, next: 0, smoke: 0 }));
    this.doors = rt.doors.map((el) => ({ el, f: el.openness }));
    this.spill = new Spill(rt.doors, rt.lighting);
    this.game.scene.add(this.spill.group);
  }

  /** Nothing in the air, everything where it belongs. */
  private reset(): void {
    for (const [p, t] of this.tracks) if (t.dirty) p.mesh.scale.setScalar(p.scale);
    this.tracks.clear();
    this.outline.clear();
    this.guide.clear();
    this.dust.clear();
    this.spill?.dispose();
    this.spill = null;
    this.rt = null;
    this.plates = [];
    this.beams = [];
    this.doors = [];
    this.held = this.shakeProp = this.backProp = null;
    this.rate = 0;
    this.shake = this.back = 9;
    this.dip.x = this.dip.v = this.roll.x = this.roll.v = 0;
    stopShock();
    this.unshift();
  }

  private frame(dt: number): void {
    const { game } = this;
    this.bind();
    const rt = this.rt;
    if (!rt) return;
    // scene radiance that ends up as paper white on the screen
    this.white = 1 / Math.max(0.05, rt.env.grade.exposure);
    this.calm = prefersReducedMotion();
    this.low = game.toScreen;
    this.dust.density = this.low ? 0.5 : this.calm ? 0.6 : 1;

    this.hands(rt.grab, dt);
    this.things(dt);
    this.machines(dt);
    this.spill?.update();
    if (this.spill && this.low) this.spill.group.visible = false;
    this.dust.update(dt);
    advanceShock(dt);
    this.weight(dt);
    if (this.wantBlur) {
      const h = rt.grab.held;
      this.blur.held = h ? { centre: h.mesh.position, radius: Math.hypot(...halfSize(h.spec.collider)) * rt.grab.scale } : null;
    }
  }

  // ───────────────────────────── in the player's hands ─────────────────────────────

  private hands(grab: GrabSystem, dt: number): void {
    const { game } = this;
    const cam = game.camera;
    const notes = grab.notes;
    const now = grab.held;

    if (now && now !== this.held) {
      this.lnScale = Math.log(grab.scale);
      this.rate = 0;
    }
    const gone = this.held && !now ? this.held : null;
    const returned = notes.sentBack !== this.sentBack;
    this.sentBack = notes.sentBack;
    if (gone && returned) this.sendBack(gone, notes.from, notes.fromScale);
    else if (gone) {
      this.track(gone).free = 0;
      this.outline.pulse(gone.mesh, IVORY, 0.36);
      if (!this.calm) this.guide.stamp();
    }
    this.held = now;

    // refused: it shakes, like a head
    if (notes.refused !== this.refused) {
      this.refused = notes.refused;
      this.shake = 0;
      this.shakeProp = notes.prop;
      if (notes.prop) this.outline.pulse(notes.prop.mesh, CORAL, 0.3);
    }
    this.shake += dt;
    const sp = this.shakeProp;
    if (sp && this.shake < 0.34) {
      if (!this.calm) {
        const d = sp.mesh.position.distanceTo(cam.position);
        const s = Math.sin(this.shake * 55) * Math.exp(-this.shake * 9) * 0.016 * d;
        this.v.setFromMatrixColumn(cam.matrixWorld, 0);
        sp.mesh.position.addScaledVector(this.v, s);
      }
    } else this.shakeProp = null;

    let mark: THREE.Object3D | null = null;
    let strength = 1;
    let ink = IVORY;
    if (now) {
      const ln = Math.log(grab.scale);
      if (dt > 0) {
        const raw = clamp((ln - this.lnScale) / dt, -12, 12);
        this.rate += (raw - this.rate) * Math.min(1, dt * (Math.abs(raw) > Math.abs(this.rate) ? 22 : 7));
        this.lnScale = ln;
      }
      mark = now.mesh;
      if (!grab.placementFree) {
        ink = CORAL;
        strength = 0.75;
      } else {
        ink = this.rate >= 0 ? GROW : SHRINK;
        strength = 0.85 * smoothstep(0.12, 1.5, Math.abs(this.rate));
      }
      if (strength < 0.02) mark = null;
    } else if (game.mode === 'playing') {
      cam.getWorldDirection(this.dir);
      const aim = grab.aim(cam.position, this.dir, CONFIG.REACH);
      if (aim.grabbable && aim.prop) mark = aim.prop.mesh;
      if (sp && this.shakeProp) {
        mark = sp.mesh;
        ink = CORAL;
      }
    }
    this.outline.update(mark, this.white * 1.5, dt, strength, ink);
    this.guide.update(this.rt!.world, now, now ? grab.scale : 0, grab.placementFree, cam, this.white * 1.15, dt);
  }

  /** A barrier returned it: it comes apart at the sheet and together again where it was. */
  private sendBack(p: Prop, from: THREE.Vector3, scale: number): void {
    this.outline.pulse(p.mesh, AMBER, 0.5);
    this.back = 0;
    this.backProp = p;
    const [hx, hy, hz] = halfSize(p.spec.collider);
    const k = 2.4 * this.white;
    const n = this.dust.many(54);
    const to = p.curPos;
    for (let i = 0; i < n; i++) {
      const x = from.x + (rnd() * 2 - 1) * hx * scale, y = from.y + (rnd() * 2 - 1) * hy * scale, z = from.z + (rnd() * 2 - 1) * hz * scale;
      // drawn a little towards the place it goes back to
      const life = spread(0.35, 0.8);
      const d = this.v.set(to.x - x, to.y - y, to.z - z).normalize();
      this.dust.add({ kind: i % 3 ? GLINT : SPARK, x, y, z, vx: d.x * spread(0.6, 3.4) + (rnd() - 0.5) * 1.6, vy: d.y * 1.5 + spread(-0.2, 1.3), vz: d.z * spread(0.6, 3.4) + (rnd() - 0.5) * 1.6, size: i % 3 ? spread(0.012, 0.028) : 0.002, r: k, g: 0.4 * k, b: 0.07 * k, life, drag: 2.4 });
    }
    for (let i = 0; i < this.dust.many(22); i++) {
      const a = rnd() * 6.283, r = 1.5 + rnd();
      this.dust.add({ kind: GLINT, x: to.x + Math.cos(a) * hx * p.scale * r, y: to.y + (rnd() * 2 - 0.7) * hy * p.scale, z: to.z + Math.sin(a) * hz * p.scale * r, vx: -Math.cos(a) * 0.5, vy: 0.15, vz: -Math.sin(a) * 0.5, size: spread(0.012, 0.028), r: k, g: 0.42 * k, b: 0.08 * k, life: spread(0.3, 0.6), delay: rnd() * 0.12, drag: 2 });
    }
  }

  // ───────────────────────────── things that fall ─────────────────────────────

  private track(p: Prop): Track {
    let t = this.tracks.get(p);
    if (!t) this.tracks.set(p, (t = { at: p.curPos.clone(), fall: 0, cooldown: 0, free: 99, hitT: 9, hit: 0, hopT: 9, hop: 0, hopDir: 0, dirty: false }));
    return t;
  }

  private things(dt: number): void {
    const rt = this.rt!;
    for (const p of rt.props.list) {
      const t = this.track(p);
      // further than it can fall: it was put back where it belongs (lost in a pit)
      const jump = t.at.distanceTo(p.curPos) > 1 + (t.fall + 3) * dt * 2;
      t.at.copy(p.curPos);
      if (p.held) {
        t.fall = 0;
        t.free = 99;
        if (t.dirty) t.dirty = false; // the hands set its size every frame
        t.hitT = t.hopT = 9;
        continue;
      }
      if (jump) {
        t.fall = 0;
        t.free = 99;
        t.hitT = t.hopT = 9;
        if (p !== this.backProp) {
          this.back = 0;
          this.backProp = p;
          this.outline.pulse(p.mesh, IVORY, 0.5);
        }
      }
      t.free += dt;
      t.cooldown -= dt;
      const vy = p.sleeping ? 0 : (p.curPos.y - p.prevPos.y) / CONFIG.FIXED_DT;
      if (dt > 0) {
        if (vy < -0.55) t.fall = Math.max(t.fall, -vy);
        if (t.fall > 0 && vy > -t.fall * 0.42 && t.cooldown <= 0) {
          if (t.fall > 0.8) this.landing(p, t, t.fall);
          t.fall = 0;
          t.free = 99;
        } else if (t.free > 0.07 && t.free < 1 && Math.abs(vy) < 0.05) {
          // set down without a fall: something heavy still arrives with its weight
          if (p.mass > 40) this.landing(p, t, 0.7);
          t.free = 99;
        }
      }
      this.pose(p, t, dt);
    }
    // back from a barrier: grows into place
    this.back += dt;
    const b = this.backProp;
    if (b && !b.held && this.back < 0.3) {
      const e = 1 - (1 - this.back / 0.3) ** 3;
      b.mesh.scale.setScalar(b.scale * (0.55 + 0.45 * e));
      this.track(b).dirty = true;
    } else this.backProp = null;
  }

  /** What only the picture knows: give on impact, a hop next to a heavy landing. */
  private pose(p: Prop, t: Track, dt: number): void {
    t.hitT += dt;
    t.hopT += dt;
    const m = p.mesh;
    if (t.dirty) {
      m.scale.setScalar(p.scale);
      t.dirty = false;
    }
    if (t.hitT < 0.5 && t.hit > 0) {
      const e = t.hit * Math.exp(-t.hitT * 10) * Math.cos(t.hitT * 34);
      // along whichever of its axes is upright
      const q = p.curQuat;
      const up = [2 * (q.x * q.y + q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z), 2 * (q.y * q.z - q.w * q.x)].map(Math.abs);
      const a = up[1] > 0.8 ? 1 : up[0] > 0.8 ? 0 : up[2] > 0.8 ? 2 : -1;
      if (a >= 0) {
        m.scale.setScalar(p.scale * (1 + e * 0.5)).setComponent(a, p.scale * (1 - e));
        m.position.y -= halfExtentY(p.spec.collider, p.scale, q) * e;
        t.dirty = true;
      }
    }
    if (t.hopT > 0 && t.hopT < 1 && t.hop > 0) {
      // up and down twice, the second time much lower
      const T = Math.sqrt((8 * t.hop) / 14);
      const u = t.hopT / T;
      const h = u < 1 ? 4 * u * (1 - u) : u < 1.5 ? 0.22 * 4 * (u - 1) * 2 * (1 - (u - 1) * 2) : 0;
      m.position.y += t.hop * h;
      if (h > 0) {
        this.v.set(Math.cos(t.hopDir), 0, Math.sin(t.hopDir));
        m.rotateOnWorldAxis(this.v, h * Math.min(0.07, t.hop * 2.2));
      }
    }
  }

  /** Light around a place as the colour of dust in it. */
  private grey(x: number, y: number, z: number, albedo: number): void {
    const l = this.l0;
    if (!this.rt!.lighting.ambientAt(x, y, z, l)) l.r = l.g = l.b = 0.34 * this.white;
    // It scatters light from everywhere, so it is paler than any floor, and it has to be seen in a dark corner too:
    // half of the colour of the light, and never less than a dim grey on the screen.
    const lum = 0.2126 * l.r + 0.7152 * l.g + 0.0722 * l.b;
    const k = (Math.max(lum, 0.16 * this.white) / Math.max(lum, 1e-5)) * 1.45 * albedo;
    l.r = (0.5 * l.r + 0.5 * lum) * k * 1.04;
    l.g = (0.5 * l.g + 0.5 * lum) * k;
    l.b = (0.5 * l.b + 0.5 * lum) * k * 0.93;
  }

  private landing(p: Prop, t: Track, speed: number): void {
    const { dust } = this;
    const cam = this.game.camera.position;
    const spec = p.spec.collider;
    const c = p.curPos;
    const [ax, , az] = halfSize(spec);
    const hy = halfExtentY(spec, p.scale, p.curQuat);
    const y = c.y - hy;
    const m = p.mass;
    // half a joule is nothing, a fifth of a megajoule is a room-sized box
    const E = 0.5 * m * speed * speed;
    const power = clamp(Math.log10(1 + E) / 5.1, 0, 1);
    const hx = ax * p.scale, hz = az * p.scale;
    const size = Math.max(hx, hz);
    const yaw = yawFromQuat(p.curQuat);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const round = spec.shape !== 'box';
    const around = round ? 2 * Math.PI * size : 4 * (hx + hz);
    t.cooldown = 0.13;
    const d = Math.max(0, c.distanceTo(cam) - size);
    const near = 1 / (1 + (d / (6 + 10 * power)) ** 2);

    // a point on the edge of its footprint and the way out there
    const edge = (u: number, out: { x: number; z: number; nx: number; nz: number }): void => {
      let lx: number, lz: number, nx: number, nz: number;
      if (round) {
        nx = Math.cos(u * 6.2832); nz = Math.sin(u * 6.2832);
        lx = nx * size; lz = nz * size;
      } else {
        let s = u * around;
        if (s < 2 * hx) { lx = s - hx; lz = hz; nx = 0; nz = 1; } else if ((s -= 2 * hx) < 2 * hz) { lx = hx; lz = hz - s; nx = 1; nz = 0; } else if ((s -= 2 * hz) < 2 * hx) { lx = hx - s; lz = -hz; nx = 0; nz = -1; } else { s -= 2 * hx; lx = -hx; lz = s - hz; nx = -1; nz = 0; }
        // straight out in the middle of a side, more and more sideways towards the corners: a ring, not four wings
        const q = 0.5 * (rnd() - 0.5) + 0.95 * (nx ? -nx * (lz / hz) ** 3 : nz * (lx / hx) ** 3);
        const kx = nx + nz * q, kz = nz - nx * q;
        nx = kx; nz = kz;
      }
      out.x = c.x + cos * lx + sin * lz;
      out.z = c.z - sin * lx + cos * lz;
      out.nx = cos * nx + sin * nz;
      out.nz = -sin * nx + cos * nz;
    };
    const e = { x: 0, z: 0, nx: 0, nz: 0 };
    this.grey(c.x, y + Math.min(0.6, hy), c.z, 0.62);
    const { r, g, b } = this.l0;

    // 1. the air that was under it, thin and fast; a small thing gets a small skirt, not three clouds that fly off
    const jets = dust.many(clamp(around * 2.6, 14, 56) * (0.5 + 0.5 * power));
    const throwing = clamp(0.35 + 1.3 * size, 0.4, 1);
    for (let i = 0; i < jets; i++) {
      edge((i + rnd()) / jets, e);
      const v = (0.9 + 5.2 * power) * throwing * spread(0.6, 1.15);
      const s = clamp(0.055 + 0.26 * size, 0.045, 0.75) * spread(0.7, 1.2);
      // far enough out that the thing itself does not cut them in half
      dust.add({ kind: CLOUD, x: e.x + e.nx * s * 0.45, y: y + s * 0.19, z: e.z + e.nz * s * 0.45, vx: e.nx * v, vy: 0.05 + 0.25 * power, vz: e.nz * v, size: s, grow: 2.6, r, g, b, alpha: (0.19 + 0.3 * power) * (size > 1.5 ? 0.72 : 1), life: spread(0.34, 0.6), drag: 5.5, floor: y });
    }
    // 2. what it stirs up, slow and thick, hangs for a while
    if (power > 0.2) {
      const n = dust.many(clamp(around * 4.4, 12, 74) * (0.25 + 0.75 * power));
      for (let i = 0; i < n; i++) {
        edge((i + rnd()) / n, e);
        const v = (0.35 + 1.9 * power) * throwing * spread(0.5, 1.2);
        const s = clamp(0.08 + 0.5 * size, 0.08, 1.7) * spread(0.7, 1.3);
        dust.add({ kind: CLOUD, x: e.x + e.nx * s * 0.32, y: y + s * 0.22, z: e.z + e.nz * s * 0.32, vx: e.nx * v, vy: spread(0.12, 0.5) * power, vz: e.nz * v, size: s, grow: 2.3, r: r * 0.94, g: g * 0.93, b: b * 0.91, alpha: 0.14 + 0.18 * power, life: spread(0.8, 1.3) + power * 0.7, delay: rnd() * 0.07, drag: 3.1, floor: y, swirl: 0.7 });
      }
    }
    // 3. crumbs and lint
    const bits = m < 1.5 ? 0 : dust.many(4 + 26 * power * power);
    for (let i = 0; i < bits; i++) {
      edge(rnd(), e);
      const v = (0.7 + 2.6 * power) * spread(0.4, 1.3);
      const k = spread(0.55, 1.25);
      dust.add({ kind: CHIP, x: e.x, y: y + 0.01, z: e.z, vx: e.nx * v + (rnd() - 0.5) * 0.7, vy: (0.6 + 2.6 * power) * spread(0.3, 1.1), vz: e.nz * v + (rnd() - 0.5) * 0.7, size: spread(0.007, 0.016) + 0.012 * power * rnd(), r: r * k * 1.1, g: g * k, b: b * k * 0.86, life: spread(0.7, 1.7), gravity: 9.5, drag: 0.5, floor: y });
    }

    // the thing itself gives
    t.hit = this.calm ? 0 : (SOFT[p.kind] ?? 0) * clamp(speed / 6, 0.12, 1);
    t.hitT = 0;

    // weight: only what would move the floor moves the picture
    const push = smoothstep(0.42, 1, power) * near;
    if (push > 0.02 && !this.calm) {
      this.heavy = clamp(Math.log10(m / 100) / 2.3, 0, 1);
      const hz = 5.2 - 2.4 * this.heavy;
      // the root: 400 kg at the far end of a hall are felt too, a room-sized box next to you does not make anybody sick
      this.dip.v += (8 + 14 * push) * Math.sqrt(push) * 2 * Math.PI * hz;
      this.roll.v += (rnd() < 0.5 ? -1 : 1) * 0.0045 * push * 2 * Math.PI * hz;
      const reach = 2.5 + 11 * power * power + size;
      startShock(c.x, y, c.z, reach, 0.004 + 0.017 * push);
      this.stir(p, c, reach, power);
      if (E > 9000) this.ceiling(c, size, power);
    }
  }

  /** Small things around a heavy landing hop. */
  private stir(by: Prop, at: THREE.Vector3, reach: number, power: number): void {
    for (const p of this.rt!.props.list) {
      if (p === by || p.held || p.mass > by.mass * 0.2) continue;
      const d = Math.hypot(p.curPos.x - at.x, p.curPos.z - at.z);
      if (d > reach || Math.abs(p.curPos.y - at.y) > 3 + reach * 0.3) continue;
      const t = this.track(p);
      if (t.hopT < 0.5) continue;
      t.hop = 0.05 * power * (1 - d / reach) / (1 + Math.cbrt(p.mass) * 0.22);
      t.hopT = -d * 0.03;
      t.hopDir = Math.atan2(at.x - p.curPos.x, p.curPos.z - at.z);
    }
  }

  /** The ceiling above lets go of a little dust, a moment later: thin threads that fall and come apart. */
  private ceiling(at: THREE.Vector3, size: number, power: number): void {
    const world = this.rt!.world;
    const n = this.dust.many(7);
    const r = this.ray;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.2832, q = size * 0.6 + rnd() * (1.4 + 1.6 * size);
      const x = at.x + Math.cos(a) * q, z = at.z + Math.sin(a) * q;
      r.origin.x = x; r.origin.y = at.y + 0.2; r.origin.z = z;
      r.dir.x = 0; r.dir.y = 1; r.dir.z = 0;
      const hit = world.castRay(r, 11, true, FLAGS.EXCLUDE_SENSORS | FLAGS.ONLY_FIXED, QUERY.beam);
      if (!hit || hit.timeOfImpact < 1) continue;
      const y = at.y + 0.2 + hit.timeOfImpact - 0.04;
      this.grey(x, y - 0.4, z, 0.6);
      const { r: R, g: G, b: B } = this.l0;
      const late = 0.1 + rnd() * 0.4;
      for (let j = 0; j < 13; j++) this.dust.add({ kind: CLOUD, x: x + (rnd() - 0.5) * 0.04, y, z: z + (rnd() - 0.5) * 0.04, vy: -0.6, size: spread(0.06, 0.1), grow: 3, r: R, g: G, b: B, alpha: (0.3 - 0.015 * j) * power, life: spread(0.9, 1.2), delay: late + j * 0.024, gravity: 2.6, drag: 1.6, swirl: 0.12 });
      for (let j = 0; j < 5; j++) this.dust.add({ kind: CHIP, x: x + (rnd() - 0.5) * 0.08, y, z: z + (rnd() - 0.5) * 0.08, vy: -0.3, size: spread(0.005, 0.011), r: R, g: G, b: B, life: 1.5, delay: late + rnd() * 0.25, gravity: 7 });
    }
  }

  // ───────────────────────────── plates, doors, lasers ─────────────────────────────

  private machines(dt: number): void {
    const cam = this.game.camera.position;
    for (const s of this.plates) {
      const on = s.el.active;
      if (on === s.active) continue;
      s.active = on;
      const { pos, size } = s.el.def;
      const [w, d] = size ?? [1.4, 1.4];
      if (on && cam.distanceToSquared(this.v.set(...pos)) < 900) this.hiss(pos, w / 2, d / 2);
    }
    for (const s of this.doors) {
      const f = s.el.openness;
      const was = s.f;
      s.f = f;
      if (f === was || cam.distanceToSquared(this.v.set(...s.el.frame.pos)) > 900) continue;
      if (was <= 0 && f > 0) this.draught(s.el, 1);
      else if (f <= 0) this.draught(s.el, 0.6);
      else if (f > was && f > 0.965 && was <= 0.965) this.lint(s.el);
    }
    for (const s of this.beams) {
      const cut = s.el.cut;
      const at = s.el.spotPos;
      const close = cut && cam.distanceToSquared(at) < 400;
      if (cut && !s.cut && dt > 0) {
        this.sparks(s.el, 18, 1);
        s.next = 0.12;
        s.smoke = 0.25;
      }
      s.cut = cut;
      if (!close || dt <= 0) continue;
      if ((s.next -= dt) <= 0) {
        s.next = 0.05 + rnd() * 0.22;
        this.sparks(s.el, 1 + Math.floor(rnd() * 2.4), 0.55);
      }
      if ((s.smoke -= dt) <= 0) {
        s.smoke = 0.13 + rnd() * 0.1;
        const n = s.el.spotNormal;
        this.grey(at.x + n.x * 0.15, at.y, at.z + n.z * 0.15, 0.7);
        const { r, g, b } = this.l0;
        this.dust.add({ kind: CLOUD, x: at.x + n.x * 0.02, y: at.y + 0.015, z: at.z + n.z * 0.02, vx: n.x * 0.06 + (rnd() - 0.5) * 0.05, vy: spread(0.22, 0.34), vz: n.z * 0.06 + (rnd() - 0.5) * 0.05, size: 0.035, grow: 5.5, r, g, b, alpha: 0.2, life: spread(1, 1.6), drag: 0.5, swirl: 0.12 });
      }
    }
  }

  /** Air pressed out of the gap as a plate goes down. */
  private hiss(pos: readonly [number, number, number], hx: number, hz: number): void {
    const n = this.dust.many(clamp((hx + hz) * 9, 12, 30));
    this.grey(pos[0], pos[1] + 0.4, pos[2], 0.6);
    const { r, g, b } = this.l0;
    for (let i = 0; i < n; i++) {
      const side = i % 4;
      const u = rnd() * 2 - 1;
      const nx = side === 0 ? 1 : side === 1 ? -1 : 0, nz = side === 2 ? 1 : side === 3 ? -1 : 0;
      const v = spread(1.2, 2.3);
      this.dust.add({ kind: CLOUD, x: pos[0] + (nx ? nx * hx : u * hx), y: pos[1] + 0.035, z: pos[2] + (nz ? nz * hz : u * hz), vx: nx * v, vy: 0.12, vz: nz * v, size: spread(0.1, 0.17), grow: 3, r, g, b, alpha: 0.3, life: spread(0.3, 0.5), drag: 5, floor: pos[1] });
    }
  }

  /** Air through the first gap under a door: dust along the threshold on both sides. */
  private draught(door: DoorElement, k: number): void {
    const { pos, width, cos, sin } = door.frame;
    const n = this.dust.many(18 * k);
    for (const s of [1, -1]) {
      this.grey(pos[0] + sin * 0.6 * s, pos[1] + 0.3, pos[2] + cos * 0.6 * s, 0.62);
      const { r, g, b } = this.l0;
      for (let i = 0; i < n; i++) {
        const u = (rnd() - 0.5) * width * 0.92;
        const v = spread(0.5, 1.7) * k;
        const x = pos[0] + cos * u + sin * 0.09 * s, z = pos[2] - sin * u + cos * 0.09 * s;
        if (i % 3) this.dust.add({ kind: CLOUD, x, y: pos[1] + 0.04, z, vx: sin * v * s, vy: spread(0.05, 0.3), vz: cos * v * s, size: spread(0.12, 0.26), grow: 2.6, r, g, b, alpha: 0.2, life: spread(0.5, 1.1), delay: rnd() * 0.14, drag: 2.6, floor: pos[1], swirl: 0.5 });
        else this.dust.add({ kind: CHIP, x, y: pos[1] + 0.02, z, vx: sin * v * 1.3 * s, vy: spread(0.3, 1), vz: cos * v * 1.3 * s, size: spread(0.005, 0.011), r, g, b, life: spread(0.8, 1.5), delay: rnd() * 0.1, gravity: 5, drag: 1.4, floor: pos[1] });
      }
    }
    if (k >= 1 && !this.calm) startShock(pos[0], pos[1] + 0.5, pos[2], 3.2, 0.005);
  }

  /** The leaf is up: what was lying on its edge comes down. */
  private lint(door: DoorElement): void {
    const { pos, width, height, cos, sin } = door.frame;
    this.grey(pos[0], pos[1] + height * 0.8, pos[2], 0.7);
    const { r, g, b } = this.l0;
    for (let i = 0; i < this.dust.many(12); i++) {
      const u = (rnd() - 0.5) * width * 0.9, q = (rnd() - 0.5) * 0.12;
      const x = pos[0] + cos * u + sin * q, z = pos[2] - sin * u + cos * q, y = pos[1] + height - 0.03;
      if (i % 2) this.dust.add({ kind: CLOUD, x, y, z, vy: -0.5, size: spread(0.05, 0.1), grow: 3, r, g, b, alpha: 0.2, life: spread(0.6, 1.1), delay: rnd() * 0.12, gravity: 0.8, drag: 1, swirl: 0.3 });
      else this.dust.add({ kind: CHIP, x, y, z, vy: -0.2, size: spread(0.004, 0.009), r, g, b, life: 1.4, delay: rnd() * 0.12, gravity: 5, floor: pos[1] });
    }
  }

  private sparks(beam: BeamElement, n: number, k: number): void {
    const at = beam.spotPos, N = beam.spotNormal;
    const w = 14 * this.white;
    for (let i = 0; i < this.dust.many(n); i++) {
      const v = spread(0.7, 3.2) * (0.6 + 0.4 * k);
      // out of the surface in a wide cone
      this.v.set(N.x + (rnd() - 0.5) * 1.5, N.y + (rnd() - 0.5) * 1.5 + 0.35, N.z + (rnd() - 0.5) * 1.5).normalize();
      const hot = spread(0.5, 1);
      this.dust.add({ kind: SPARK, x: at.x, y: at.y, z: at.z, vx: this.v.x * v, vy: this.v.y * v, vz: this.v.z * v, size: 0.0024, r: w, g: w * 0.5 * hot, b: w * 0.16 * hot * hot, life: spread(0.25, 0.75) * (0.7 + 0.3 * k), gravity: 7, drag: 0.6 });
    }
  }

  // ───────────────────────────── camera ─────────────────────────────

  /** The picture dips, rolls by a fraction of a degree and settles. The middle of the view, and so the aim, stays. */
  private weight(dt: number): void {
    const hz = 5.2 - 2.4 * this.heavy;
    if (dt > 0) {
      this.dip.step(dt, hz, 0.36);
      this.roll.step(dt, hz * 0.8, 0.3);
    }
    const cam = this.game.camera;
    if (Math.abs(this.dip.x) < 0.05 && Math.abs(this.dip.v) < 1 && Math.abs(this.roll.x) < 1e-5) {
      this.unshift();
      return;
    }
    const W = 1000 * cam.aspect;
    cam.rotation.z = clamp(this.roll.x, -0.007, 0.007);
    cam.setViewOffset(W, 1000, 0, clamp(this.dip.x, -26, 26), W, 1000);
    this.shifted = true;
  }

  private unshift(): void {
    if (!this.shifted) return;
    this.shifted = false;
    this.game.camera.clearViewOffset();
    this.game.camera.rotation.z = 0;
  }

  /** For tools: how many particles are in the air. */
  get airborne(): number {
    return this.dust.count;
  }

  dispose(): void {
    this.play(false);
    this.outline.dispose();
    this.guide.dispose();
    this.dust.dispose();
    this.blur.dispose();
  }
}
