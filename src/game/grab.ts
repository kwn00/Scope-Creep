/**
 * Forced perspective — the heart of the game.
 *
 * On pickup we store k = scale / dist(eye, centre). While held, every fixed step we look along the
 * crosshair ray for the FARTHEST distance t at which the prop, scaled by k·t, fits without touching
 * anything. Since size grows linearly with distance, its angular size on screen is invariant: the
 * object looks exactly the same, but its real size depends on what you are looking at. Let go and
 * it keeps that real size (and mass ∝ scale³).
 *
 * Search (per step): ray → T; clamp [tMin, tMax]; march geometrically from tMax toward tMin
 * (constant *relative* resolution, so near and far placements are equally precise), then
 * bisect between the first free sample and the previous blocked one.
 *
 * Rendering: the mesh is re-posed every render frame from the *render* camera (interpolated eye,
 * current look direction) and the latest solved t, so the held object is locked to the crosshair
 * with zero lag regardless of the physics rate.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { propMass } from '../catalog';
import type { AudioEngine, Txt, UIController } from '../types';
import { RAPIER, FLAGS, QUERY, ScaledShape } from './physics';
import type { Prop, PropSystem } from './props';
import type { Player } from './player';
import { DEG, clamp, damp, easeOutCubic, quatFromYaw, yawFromQuat } from './util';

export type GrabResult = 'ok' | 'none' | 'fixed' | 'standing' | 'busy';

export interface AimResult { prop: Prop | null; dist: number | null; grabbable: boolean }

export interface GrabHooks {
  ui: Pick<UIController, 'setHoldInfo' | 'toast'>;
  audio: Pick<AudioEngine, 'play' | 'setScaling'>;
}

const PICKUP_TWEEN = 0.14; // seconds: prop glides from its resting pose onto the crosshair
const HYSTERESIS = 0.004;  // relative t change ignored between steps (kills flicker)
/** Closest a held prop's centre is ever shown to the eye (display only, never droppable there). */
const HARD_MIN_T = 0.12;

const MSG_STANDING: Txt = { en: 'You can’t lift something you’re standing on.', ko: '밟고 서 있는 물건은 들 수 없어요.' };
const MSG_FIXED: Txt = { en: 'That one is bolted down. Facilities insisted.', ko: '이건 바닥에 고정돼 있어요. 시설팀이 고집했대요.' };
const MSG_NO_ROOM: Txt = { en: 'No room to put that down here.', ko: '여기엔 내려놓을 공간이 없어요.' };

export class GrabSystem {
  held: Prop | null = null;
  /** Apparent-size ratio scale / distance (constant while held). */
  k = 0;
  /** Held yaw relative to the camera yaw (radians). */
  relYaw = 0;
  /** Current solved hold distance (eye → centre). */
  t = 0;
  /** Whether the current placement is collision-free (false ⇒ can't drop here). */
  placementFree = true;
  /**
   * What happened, for the effects around the object (src/ui/world). Nothing in the game reads it: `refused` counts
   * attempts to put it down (or pick it up) that failed, `sentBack` the times a barrier returned it, from where.
   */
  readonly notes = { refused: 0, prop: null as Prop | null, sentBack: 0, from: new THREE.Vector3(), fromScale: 1 };
  /** Last search: first crosshair hit distance and smallest droppable distance. */
  private hitT = Infinity;
  private dropT = 0;

  private readonly world: RAPIER.World;
  private readonly props: PropSystem;
  private readonly player: Player;
  private readonly hooks: GrabHooks;

  private shape: ScaledShape | null = null;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
  private readonly qp = { x: 0, y: 0, z: 0 };
  private readonly qr = { x: 0, y: 0, z: 0, w: 1 };
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();

  // resting pose before pickup (field rejection / respawn restore)
  private readonly restPos = new THREE.Vector3();
  private readonly restQuat = new THREE.Quaternion();
  private restScale = 1;

  // pickup tween (render only)
  private tween = 1;
  // scaling audio
  private lastLnScale = 0;
  private scaleRate = 0;
  private reportedScale = -1;

  constructor(world: RAPIER.World, props: PropSystem, player: Player, hooks: GrabHooks) {
    this.world = world;
    this.props = props;
    this.player = player;
    this.hooks = hooks;
  }

  get scale(): number {
    return this.k * this.t;
  }

  private readonly aimResult: AimResult = { prop: null, dist: null, grabbable: false };

  /**
   * The first thing under the crosshair (up to maxDist). Returns a reused object — copy what you
   * need before the next call.
   */
  aim(eye: THREE.Vector3, dir: THREE.Vector3, maxDist = 200): Readonly<AimResult> {
    const out = this.aimResult;
    const hit = this.castRay(eye, dir, maxDist);
    if (!hit) {
      out.prop = null; out.dist = null; out.grabbable = false;
      return out;
    }
    const prop = this.props.byCollider(hit.collider) ?? null;
    out.prop = prop;
    out.dist = hit.timeOfImpact;
    out.grabbable = !!prop && prop.grabbable && out.dist <= CONFIG.REACH && !this.player.isStandingOn(prop.collider);
    return out;
  }

  private castRay(eye: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RAPIER.RayColliderHit | null {
    const r = this.ray;
    r.origin.x = eye.x; r.origin.y = eye.y; r.origin.z = eye.z;
    r.dir.x = dir.x; r.dir.y = dir.y; r.dir.z = dir.z;
    // The held body is disabled, but Rapier only drops it from scene queries at the next
    // world.step() — exclude it explicitly so the very first solve after pickup is already right.
    return this.world.castRay(r, maxDist, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, this.held?.body);
  }

  /** Try to pick up the prop under the crosshair. */
  tryGrab(eye: THREE.Vector3, dir: THREE.Vector3, camYaw: number, silent = false): GrabResult {
    if (this.held) return 'busy';
    const hit = this.castRay(eye, dir, CONFIG.REACH);
    const prop = hit ? this.props.byCollider(hit.collider) : undefined;
    if (!prop) return 'none';
    if (!prop.grabbable) {
      this.notes.refused++;
      this.notes.prop = prop;
      if (!silent) { this.hooks.audio.play('deny'); this.hooks.ui.toast(MSG_FIXED, { kind: 'warn', ms: 2200 }); }
      return 'fixed';
    }
    if (this.player.isStandingOn(prop.collider)) {
      this.notes.refused++;
      this.notes.prop = prop;
      if (!silent) { this.hooks.audio.play('deny'); this.hooks.ui.toast(MSG_STANDING, { kind: 'warn', ms: 2400 }); }
      return 'standing';
    }

    const t = prop.body.translation();
    const r = prop.body.rotation();
    this.restPos.set(t.x, t.y, t.z);
    this.restQuat.set(r.x, r.y, r.z, r.w);
    this.restScale = prop.scale;
    const dist = Math.max(1e-3, this.restPos.distanceTo(eye));
    this.k = prop.scale / dist;
    this.relYaw = yawFromQuat(r) - camYaw;
    this.t = dist;
    this.held = prop;
    this.shape = new ScaledShape(prop.spec.collider);
    prop.held = true;
    prop.body.setEnabled(false);
    prop.curPos.copy(this.restPos);
    this.tween = 0;
    this.lastLnScale = Math.log(prop.scale);
    this.scaleRate = 0;
    this.reportedScale = -1;
    this.hooks.audio.play('grab', { pitch: clamp(1.15 / Math.sqrt(prop.scale), 0.6, 1.8) });
    // Solve right away so state is valid before the next step.
    this.solve(eye, dir, camYaw);
    this.report(0);
    return 'ok';
  }

  /** Fixed-step update while holding. */
  update(eye: THREE.Vector3, dir: THREE.Vector3, camYaw: number, dt: number): void {
    if (!this.held) return;
    this.tween = Math.min(1, this.tween + dt / PICKUP_TWEEN);
    this.solve(eye, dir, camYaw);
    this.report(dt);
  }

  private solve(eye: THREE.Vector3, dir: THREE.Vector3, camYaw: number): void {
    const prop = this.held!;
    quatFromYaw(camYaw + this.relYaw, this.qr);
    const prev = this.t;
    let t = this.search(eye, dir);
    if (
      this.placementFree && prev > 0 && Math.abs(t - prev) < prev * HYSTERESIS &&
      prev >= this.dropT && prev < this.hitT && this.isFree(eye, dir, prev)
    ) t = prev;
    this.t = t;
    prop.curPos.copy(eye).addScaledVector(dir, t);
    prop.curQuat.set(this.qr.x, this.qr.y, this.qr.z, this.qr.w);
  }

  private report(dt: number): void {
    const s = this.scale;
    const ln = Math.log(s);
    if (dt > 0) {
      const raw = clamp((ln - this.lastLnScale) / dt, -25, 25);
      this.scaleRate = damp(this.scaleRate, raw, 14, dt);
      if (Math.abs(this.scaleRate) < 1e-3) this.scaleRate = 0;
    }
    this.lastLnScale = ln;
    this.hooks.audio.setScaling(this.scaleRate, s);
    if (this.reportedScale < 0 || Math.abs(s - this.reportedScale) > this.reportedScale * 0.002) {
      this.reportedScale = s;
      this.hooks.ui.setHoldInfo({ scale: s, massKg: propMass(this.held!.kind, s) });
    }
  }

  /** True if the held shape at distance t along the ray (scale k·t) touches nothing solid. */
  private isFree(eye: THREE.Vector3, dir: THREE.Vector3, t: number): boolean {
    const p = this.qp;
    p.x = eye.x + dir.x * t; p.y = eye.y + dir.y * t; p.z = eye.z + dir.z * t;
    const shape = this.shape!.set(this.k * t);
    return this.world.intersectionWithShape(p, this.qr, shape, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, this.held!.body) === null;
  }

  /**
   * Largest collision-free hold distance along the ray (with skin). Sets placementFree.
   *
   * Invariant: the held prop's centre is never beyond the first thing the crosshair ray hits (T),
   * so it can never be carried — or dropped — through a wall, glass pane, door or field. When T is
   * closer than the smallest droppable distance tDrop = max(MIN_HOLD_DIST, MIN_SCALE / k) (pressed
   * against a wall, or a shrunk prop), the prop is still shown on the crosshair at a free spot in
   * front of the hit — same apparent size, just smaller than MIN_SCALE — but it can't be dropped
   * there (placementFree = false ⇒ "no room").
   */
  private search(eye: THREE.Vector3, dir: THREE.Vector3): number {
    const k = this.k;
    const hit = this.castRay(eye, dir, CONFIG.MAX_HOLD_DIST);
    const T = hit ? hit.timeOfImpact : CONFIG.MAX_HOLD_DIST;
    const tDrop = Math.max(CONFIG.MIN_HOLD_DIST, CONFIG.MIN_SCALE / k);
    const tMax = Math.min(T, CONFIG.MAX_SCALE / k);
    this.hitT = T;
    this.dropT = tDrop;
    if (tMax > tDrop) {
      if (this.isFree(eye, dir, tMax)) {
        this.placementFree = true;
        return tMax * CONFIG.HOLD_SKIN;
      }
      const t = this.march(eye, dir, tMax, tDrop);
      if (t > 0) {
        this.placementFree = true;
        return Math.max(tDrop, t * CONFIG.HOLD_SKIN);
      }
    }
    // Nothing droppable: show it at the farthest free spot in front of the hit (display only).
    this.placementFree = false;
    const hi = Math.min(tMax, tDrop);
    if (hi <= HARD_MIN_T) return hi * CONFIG.HOLD_SKIN;
    const t = this.march(eye, dir, hi, HARD_MIN_T);
    return t > 0 ? t * CONFIG.HOLD_SKIN : hi * CONFIG.HOLD_SKIN;
  }

  /**
   * March t geometrically from hi down to lo; on the first free sample, bisect against the previous
   * blocked one. Returns the largest free t found (before skin), or -1 if none.
   */
  private march(eye: THREE.Vector3, dir: THREE.Vector3, hi: number, lo: number): number {
    const n = CONFIG.HOLD_SEARCH_STEPS;
    const logRatio = Math.log(lo / hi);
    let prev = hi;
    for (let i = 1; i <= n; i++) {
      const ti = hi * Math.exp((logRatio * i) / n);
      if (this.isFree(eye, dir, ti)) {
        let a = ti;
        let b = prev;
        for (let j = 0; j < CONFIG.HOLD_REFINE_STEPS; j++) {
          const mid = (a + b) * 0.5;
          if (this.isFree(eye, dir, mid)) a = mid; else b = mid;
        }
        return a;
      }
      prev = ti;
    }
    return -1;
  }

  /**
   * Per render frame: pose the held mesh from the render camera. `alpha` is the fixed-step
   * interpolation factor (used only to smooth the short pickup glide).
   */
  render(eye: THREE.Vector3, dir: THREE.Vector3, camYaw: number, alpha: number): void {
    const prop = this.held;
    if (!prop) return;
    const mesh = prop.mesh;
    const s = this.k * this.t;
    const pos = this.tmpV.copy(eye).addScaledVector(dir, this.t);
    const q = quatFromYaw(camYaw + this.relYaw, this.tmpQ);
    const tw = Math.min(1, this.tween + (alpha * CONFIG.FIXED_DT) / PICKUP_TWEEN);
    if (tw < 1) {
      const e = easeOutCubic(tw);
      mesh.position.lerpVectors(this.restPos, pos, e);
      mesh.quaternion.slerpQuaternions(this.restQuat, q, e);
      mesh.scale.setScalar(this.restScale + (s - this.restScale) * e);
    } else {
      mesh.position.copy(pos);
      mesh.quaternion.copy(q);
      mesh.scale.setScalar(s);
    }
  }

  /**
   * Ray test against the held prop's current (non-colliding) shape — lets beams treat a carried
   * object as what it visibly is. Returns the hit distance or -1.
   */
  rayToHeld(ray: RAPIER.Ray, maxToi: number): number {
    const prop = this.held;
    if (!prop || !this.shape) return -1;
    const shape = this.shape.set(this.k * this.t);
    const p = prop.curPos;
    const q = prop.curQuat;
    return shape.castRay(ray, { x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, maxToi, true);
  }

  /** Rotate the held prop's yaw by `steps` × ROTATE_STEP_DEG. */
  rotate(steps: number): void {
    if (!this.held || steps === 0) return;
    this.relYaw += steps * CONFIG.ROTATE_STEP_DEG * DEG;
  }

  /**
   * Let go: the prop keeps the real size it had on screen. Re-solves with the given camera so the
   * drop happens exactly where the player sees it. Returns false if there's no room (still held).
   */
  drop(eye: THREE.Vector3, dir: THREE.Vector3, camYaw: number): boolean {
    const prop = this.held;
    if (!prop) return false;
    this.solve(eye, dir, camYaw);
    if (!this.placementFree) {
      this.notes.refused++;
      this.notes.prop = prop;
      this.hooks.audio.play('deny');
      this.hooks.ui.toast(MSG_NO_ROOM, { kind: 'warn', ms: 1800 });
      return false;
    }
    const scale = clamp(this.k * this.t, CONFIG.MIN_SCALE, CONFIG.MAX_SCALE);
    const pos = this.tmpV.copy(eye).addScaledVector(dir, this.t);
    this.tmpQ.set(this.qr.x, this.qr.y, this.qr.z, this.qr.w);
    this.release(prop, pos, this.tmpQ, scale);
    this.hooks.audio.play('drop', { pitch: clamp(1.2 / Math.sqrt(scale), 0.45, 1.8) });
    return true;
  }

  /** Return the held prop to where it rested before pickup ("fizz"). */
  reject(): void {
    const prop = this.held;
    if (!prop) return;
    this.notes.sentBack++;
    this.notes.prop = prop;
    this.notes.from.copy(prop.curPos);
    this.notes.fromScale = this.scale;
    this.release(prop, this.restPos, this.restQuat, this.restScale);
  }

  /** Forget the held prop without touching physics (level unload). */
  clear(): void {
    this.held = null;
    this.shape = null;
    this.notes.prop = null;
  }

  private release(prop: Prop, pos: THREE.Vector3, quat: THREE.Quaternion, scale: number): void {
    this.held = null;
    prop.held = false;
    prop.body.setEnabled(true);
    this.props.place(prop, pos, quat, scale);
    prop.body.wakeUp();
    // Never leave the player inside the prop: push the player (not the prop) out.
    const shape = this.shape!.set(scale);
    this.qp.x = pos.x; this.qp.y = pos.y; this.qp.z = pos.z;
    this.qr.x = quat.x; this.qr.y = quat.y; this.qr.z = quat.z; this.qr.w = quat.w;
    this.player.depenetrateShape(shape, this.qp, this.qr);
    this.shape = null;
    this.hooks.ui.setHoldInfo(null);
    this.hooks.audio.setScaling(0, scale);
  }
}
