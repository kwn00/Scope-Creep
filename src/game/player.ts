/**
 * First-person player: Rapier kinematic character controller + capsule.
 *
 * Notes on Rapier 0.21 behaviour (verified):
 * - The built-in snap-to-ground lets the capsule tunnel through floors for some offset/velocity
 *   combinations, so we implement our own snap with a second controller sweep.
 * - The controller's built-in impulse application shoves even very heavy props around, so we apply
 *   our own gentle, mass-limited pushes instead.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import type { AudioEngine } from '../types';
import { RAPIER, FLAGS, GROUPS, QUERY, IDENTITY_ROT } from './physics';
import type { PropSystem } from './props';
import type { MoveInput } from './input';
import { DEG, clamp } from './util';

const KCC_OFFSET = 0.015;
/** Capsule centre height above the feet (feet = resting surface when grounded). */
export const PLAYER_CENTER = CONFIG.PLAYER_HALF_HEIGHT + CONFIG.PLAYER_RADIUS + KCC_OFFSET;
const GROUND_ACCEL = 48;
const GROUND_DECEL = 60;
const AIR_ACCEL = 48 * CONFIG.AIR_CONTROL;
const COYOTE = 0.1;
const JUMP_BUFFER = 0.1;
const SNAP_DIST = 0.32;
const STEP_EVERY = 0.45;
const PUSH_MAX_MASS = 110;

export class Player {
  readonly feet = new THREE.Vector3();
  readonly prevFeet = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;   // radians
  pitch = 0; // radians
  grounded = false;

  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private readonly kcc: RAPIER.KinematicCharacterController;
  private readonly world: RAPIER.World;
  private readonly props: PropSystem;
  private readonly audio: Pick<AudioEngine, 'play'>;
  private readonly capsule: RAPIER.Capsule;

  private coyote = 0;
  private jumpBuffer = 0;
  private stepAcc = 0.3;
  private readonly tmpCollision = new RAPIER.CharacterCollision();
  private readonly v = { x: 0, y: 0, z: 0 };
  private readonly v2 = { x: 0, y: 0, z: 0 };
  private readonly probe = new RAPIER.Cylinder(0.06, CONFIG.PLAYER_RADIUS * 0.9);

  constructor(world: RAPIER.World, props: PropSystem, audio: Pick<AudioEngine, 'play'>) {
    this.world = world;
    this.props = props;
    this.audio = audio;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, PLAYER_CENTER, 0));
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(CONFIG.PLAYER_HALF_HEIGHT, CONFIG.PLAYER_RADIUS).setCollisionGroups(GROUPS.player),
      this.body,
    );
    this.capsule = new RAPIER.Capsule(CONFIG.PLAYER_HALF_HEIGHT, CONFIG.PLAYER_RADIUS);
    const kcc = world.createCharacterController(KCC_OFFSET);
    kcc.setUp({ x: 0, y: 1, z: 0 });
    kcc.enableAutostep(CONFIG.STEP_HEIGHT, 0.15, true);
    kcc.disableSnapToGround();
    kcc.setMaxSlopeClimbAngle(CONFIG.MAX_SLOPE_DEG * DEG);
    kcc.setMinSlopeSlideAngle(CONFIG.MAX_SLOPE_DEG * DEG);
    kcc.setSlideEnabled(true);
    kcc.setApplyImpulsesToDynamicBodies(false);
    this.kcc = kcc;
  }

  /** Eye position at interpolation factor alpha (1 = latest step). */
  eye(out: THREE.Vector3, alpha = 1): THREE.Vector3 {
    out.lerpVectors(this.prevFeet, this.feet, alpha);
    out.y += CONFIG.EYE_HEIGHT;
    return out;
  }

  /** Instantly move the player (spawn, respawn, debug). */
  teleport(x: number, y: number, z: number, yaw?: number, pitch?: number): void {
    this.feet.set(x, y, z);
    this.prevFeet.copy(this.feet);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    if (pitch !== undefined) this.pitch = clamp(pitch, -89 * DEG, 89 * DEG);
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.syncBody(true);
  }

  private syncBody(hard: boolean): void {
    const c = this.v;
    c.x = this.feet.x; c.y = this.feet.y + PLAYER_CENTER; c.z = this.feet.z;
    if (hard) {
      this.body.setTranslation(c, true);
      this.collider.setTranslation(c);
    } else {
      this.body.setNextKinematicTranslation(c);
    }
  }

  setLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = clamp(pitch, -89 * DEG, 89 * DEG);
  }

  /** One fixed step of movement. Must run before world.step(). */
  step(input: MoveInput, jumpPressed: boolean, dt: number): void {
    this.prevFeet.copy(this.feet);
    const vel = this.vel;

    this.jumpBuffer = jumpPressed ? JUMP_BUFFER : Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? COYOTE : Math.max(0, this.coyote - dt);

    // Desired horizontal velocity in world space.
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    let wx = -sy * input.forward + cy * input.right;
    let wz = -cy * input.forward - sy * input.right;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    wx *= CONFIG.WALK_SPEED;
    wz *= CONFIG.WALK_SPEED;

    if (this.grounded) {
      const rate = wl > 0.01 ? GROUND_ACCEL : GROUND_DECEL;
      moveToward(vel, wx, wz, rate * dt);
    } else if (wl > 0.01) {
      moveToward(vel, wx, wz, AIR_ACCEL * dt);
    }

    let jumped = false;
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      vel.y = CONFIG.JUMP_SPEED;
      this.jumpBuffer = 0;
      this.coyote = 0;
      jumped = true;
      this.audio.play('jump', { volume: 0.5 });
    } else if (this.grounded) {
      vel.y = -0.6; // keep in light contact with the ground
    } else {
      vel.y = Math.max(vel.y + CONFIG.GRAVITY * dt, -45);
    }

    const d = this.v2;
    d.x = vel.x * dt; d.y = vel.y * dt; d.z = vel.z * dt;
    const kcc = this.kcc;
    kcc.computeColliderMovement(this.collider, d, FLAGS.EXCLUDE_SENSORS, QUERY.playerMove);
    const mv = kcc.computedMovement();
    let mx = mv.x, my = mv.y, mz = mv.z;
    // While rising (jump), brushing a ledge's edge is not "ground" — otherwise the jump dies there.
    let grounded = kcc.computedGrounded() && vel.y <= 0.01;

    this.pushProps(wx, wz);

    // Custom snap-to-ground (walking down stairs / off small ledges without hopping).
    if (!grounded && this.grounded && !jumped && vel.y <= 0) {
      const c = this.v;
      c.x = this.feet.x + mx; c.y = this.feet.y + PLAYER_CENTER + my; c.z = this.feet.z + mz;
      this.collider.setTranslation(c);
      d.x = 0; d.y = -SNAP_DIST; d.z = 0;
      kcc.computeColliderMovement(this.collider, d, FLAGS.EXCLUDE_SENSORS, QUERY.playerMove);
      if (kcc.computedGrounded()) {
        my += kcc.computedMovement().y;
        grounded = true;
      }
      c.x = this.feet.x; c.y = this.feet.y + PLAYER_CENTER; c.z = this.feet.z;
      this.collider.setTranslation(c);
    }

    // Bumped a ceiling (only an obstacle ABOVE us — sliding along a wall must not kill a jump).
    if (vel.y > 0 && my < vel.y * dt - 1e-3 && this.hitCeiling()) vel.y = 0;
    // Hit a wall: lose the blocked part of the velocity.
    const want = Math.hypot(vel.x * dt, vel.z * dt);
    const got = Math.hypot(mx, mz);
    if (got < want - 1e-4 && want > 1e-6) {
      vel.x = mx / dt;
      vel.z = mz / dt;
    }
    // Landing.
    if (grounded && !this.grounded && vel.y < -5.5) {
      this.audio.play('land', { volume: clamp((-vel.y - 4) / 12, 0.15, 0.8), pitch: 0.8 });
    }
    if (grounded && vel.y < 0) vel.y = 0;

    // Footsteps.
    if (grounded) {
      this.stepAcc += got;
      if (this.stepAcc >= STEP_EVERY) {
        this.stepAcc = 0;
        this.audio.play('step', { volume: 0.32, pitch: 0.9 + Math.random() * 0.2 });
      }
    } else {
      this.stepAcc = STEP_EVERY * 0.7;
    }

    this.grounded = grounded;
    this.feet.x += mx;
    this.feet.y += my;
    this.feet.z += mz;
    this.syncBody(false);
  }

  private hitCeiling(): boolean {
    const n = this.kcc.numComputedCollisions();
    for (let i = 0; i < n; i++) {
      const c = this.kcc.computedCollision(i, this.tmpCollision);
      // normal1 points from the obstacle toward the character: a ceiling's normal points down.
      if (c && c.normal1.y < -0.5) return true;
    }
    return false;
  }

  /** Gentle, mass-limited pushes on light props the controller bumped into this step. */
  private pushProps(wx: number, wz: number): void {
    const n = this.kcc.numComputedCollisions();
    if (n === 0) return;
    const speed = Math.hypot(wx, wz);
    if (speed < 0.1) return;
    for (let i = 0; i < n; i++) {
      const c = this.kcc.computedCollision(i, this.tmpCollision);
      if (!c) continue;
      const prop = this.props.byCollider(c.collider);
      if (!prop || prop.held) continue;
      const m = prop.mass;
      if (m >= PUSH_MAX_MASS) continue;
      // normal1 points from the obstacle toward the character; push along its opposite.
      // Ignore ground / ceiling contacts.
      if (Math.abs(c.normal1.y) > 0.7) continue;
      const nx = -c.normal1.x, nz = -c.normal1.z;
      const hl = Math.hypot(nx, nz);
      if (hl < 1e-4) continue;
      const dx = nx / hl, dz = nz / hl;
      const along = (wx * dx + wz * dz) / speed;
      if (along < 0.2) continue;
      const lv = prop.body.linvel();
      const target = speed * along * 0.85 * (1 - m / PUSH_MAX_MASS);
      const dv = target - (lv.x * dx + lv.z * dz);
      if (dv <= 0) continue;
      const j = m * dv * 0.5;
      this.v.x = dx * j; this.v.y = 0; this.v.z = dz * j;
      prop.body.applyImpulse(this.v, true);
    }
  }

  /** True if the player's feet rest on the given collider. */
  isStandingOn(collider: RAPIER.Collider): boolean {
    const p = this.v;
    p.x = this.feet.x; p.y = this.feet.y - 0.03; p.z = this.feet.z;
    return collider.intersectsShape(this.probe, p, IDENTITY_ROT);
  }

  /**
   * Push the player out of an explicit shape (used right after a drop, before the new collider is
   * visible to scene queries). Returns true if the player moved.
   */
  depenetrateShape(shape: RAPIER.Shape, pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }): boolean {
    let moved = false;
    for (let i = 0; i < 4; i++) {
      const c = this.v;
      c.x = this.feet.x; c.y = this.feet.y + PLAYER_CENTER; c.z = this.feet.z;
      const contact = this.capsule.contactShape(c, IDENTITY_ROT, shape, pos, rot, 0);
      if (!contact || contact.distance > -1e-3) break;
      this.applyPush(contact.normal1, contact.distance, pos);
      moved = true;
    }
    return moved;
  }

  // Deepest overlap found by the query callback (scratch, avoids per-step closures).
  private readonly ovN = { x: 0, y: 0, z: 0 };
  private readonly ovO = { x: 0, y: 0, z: 0 };
  private ovDepth = 0;
  private readonly onOverlap = (col: RAPIER.Collider): boolean => {
    if (col.handle === this.collider.handle) return true;
    const t = col.translation();
    const contact = this.capsule.contactShape(this.v, IDENTITY_ROT, col.shape, t, col.rotation(), 0);
    if (contact && contact.distance < this.ovDepth) {
      this.ovDepth = contact.distance;
      this.ovN.x = contact.normal1.x; this.ovN.y = contact.normal1.y; this.ovN.z = contact.normal1.z;
      this.ovO.x = t.x; this.ovO.y = t.y; this.ovO.z = t.z;
    }
    return true;
  };

  /** Push the player out of any dynamic/kinematic collider it overlaps (props, doors). Run after world.step(). */
  resolveOverlaps(): void {
    for (let iter = 0; iter < 3; iter++) {
      const c = this.v;
      c.x = this.feet.x; c.y = this.feet.y + PLAYER_CENTER; c.z = this.feet.z;
      this.ovDepth = -1e-3;
      this.world.intersectionsWithShape(c, IDENTITY_ROT, this.capsule, this.onOverlap, FLAGS.EXCLUDE_FIXED | FLAGS.EXCLUDE_SENSORS, QUERY.playerMove);
      if (this.ovDepth >= -1e-3) break;
      this.applyPush(this.ovN, this.ovDepth, this.ovO);
    }
  }

  private applyPush(n: { x: number; y: number; z: number }, dist: number, other: { x: number; y: number; z: number }): void {
    const depth = -dist + 0.01;
    const d = this.v2;
    if (n.y > 0.5) {
      // Obstacle is above us: never push into the floor — slide out sideways instead.
      let hx = this.feet.x - other.x, hz = this.feet.z - other.z;
      const hl = Math.hypot(hx, hz);
      if (hl < 1e-4) { hx = 1; hz = 0; } else { hx /= hl; hz /= hl; }
      d.x = hx * depth; d.y = 0; d.z = hz * depth;
    } else {
      d.x = -n.x * depth; d.y = -n.y * depth; d.z = -n.z * depth;
    }
    // Sweep against the static world so a push can never shove us through a wall.
    this.kcc.computeColliderMovement(this.collider, d, FLAGS.EXCLUDE_SENSORS, QUERY.playerWorld);
    const mv = this.kcc.computedMovement();
    this.feet.x += mv.x;
    this.feet.y += mv.y;
    this.feet.z += mv.z;
    if (mv.y > 0.05) this.vel.y = Math.max(this.vel.y, 0);
    this.syncBody(true);
  }

  dispose(): void {
    this.world.removeCharacterController(this.kcc);
  }
}

function moveToward(v: THREE.Vector3, tx: number, tz: number, maxDelta: number): void {
  const dx = tx - v.x;
  const dz = tz - v.z;
  const l = Math.hypot(dx, dz);
  if (l <= maxDelta || l < 1e-9) {
    v.x = tx;
    v.z = tz;
  } else {
    v.x += (dx / l) * maxDelta;
    v.z += (dz / l) * maxDelta;
  }
}
