/**
 * Dynamic props: Rapier rigid bodies built from PROP_CATALOG + art meshes, with render-frame
 * interpolation, landing sounds and respawn below killY.
 */
import * as THREE from 'three';
import { PROP_CATALOG, propMass, type PropSpec } from '../catalog';
import { buildPropMesh } from '../art';
import { tx } from '../i18n';
import type { AudioEngine, PropDef, PropKind, Vec3 } from '../types';
import { RAPIER, FLAGS, GROUPS, QUERY, colliderDesc } from './physics';
import { DEG, clamp, disposeObject, quatFromYaw } from './util';

export class Prop {
  readonly id: string;
  readonly kind: PropKind;
  readonly spec: PropSpec;
  readonly def: PropDef;
  readonly grabbable: boolean;
  readonly body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  readonly mesh: THREE.Object3D;
  scale: number;
  /** True while carried by the grab system (body disabled, mesh driven by the grab system). */
  held = false;

  // Pose interpolation (fixed step → render frame)
  readonly prevPos = new THREE.Vector3();
  readonly curPos = new THREE.Vector3();
  readonly prevQuat = new THREE.Quaternion();
  readonly curQuat = new THREE.Quaternion();
  sleeping = false;

  // Spawn pose (respawn target)
  readonly initPos: THREE.Vector3;
  readonly initQuat: THREE.Quaternion;
  readonly initScale: number;

  /** @internal landing-sound state */
  lastVy = 0;
  /** @internal */
  landCooldown = 0;

  constructor(def: PropDef, body: RAPIER.RigidBody, collider: RAPIER.Collider, mesh: THREE.Object3D, scale: number) {
    this.id = def.id;
    this.kind = def.kind;
    this.spec = PROP_CATALOG[def.kind];
    this.def = def;
    this.grabbable = def.grabbable !== false;
    this.body = body;
    this.collider = collider;
    this.mesh = mesh;
    this.scale = scale;
    this.initPos = new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]);
    this.initQuat = quatFromYaw((def.rotY ?? 0) * DEG, new THREE.Quaternion());
    this.initScale = scale;
    this.curPos.copy(this.initPos);
    this.prevPos.copy(this.initPos);
    this.curQuat.copy(this.initQuat);
    this.prevQuat.copy(this.initQuat);
  }

  get mass(): number {
    return propMass(this.kind, this.scale);
  }
}

export class PropSystem {
  readonly list: Prop[] = [];
  private readonly byHandle = new Map<number, Prop>();
  private readonly byId = new Map<string, Prop>();
  private readonly world: RAPIER.World;
  private readonly scene: THREE.Object3D;
  private readonly audio: Pick<AudioEngine, 'play'>;

  constructor(world: RAPIER.World, scene: THREE.Object3D, audio: Pick<AudioEngine, 'play'>) {
    this.world = world;
    this.scene = scene;
    this.audio = audio;
  }

  add(def: PropDef): Prop {
    if (this.byId.has(def.id)) throw new Error(`Duplicate prop id "${def.id}"`);
    const scale = def.scale ?? 1;
    const q = quatFromYaw((def.rotY ?? 0) * DEG, { x: 0, y: 0, z: 0, w: 1 });
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(def.pos[0], def.pos[1], def.pos[2])
        .setRotation(q)
        .setCcdEnabled(true)
        .setCanSleep(true)
        .setLinearDamping(0.05)
        .setAngularDamping(0.2),
    );
    const collider = this.world.createCollider(this.makeColliderDesc(PROP_CATALOG[def.kind], scale), body);
    const mesh = this.model(def);
    mesh.name = `prop:${def.id}`;
    mesh.scale.setScalar(scale);
    mesh.position.set(def.pos[0], def.pos[1], def.pos[2]);
    mesh.quaternion.set(q.x, q.y, q.z, q.w);
    this.scene.add(mesh);
    const prop = new Prop(def, body, collider, mesh, scale);
    this.list.push(prop);
    this.byId.set(prop.id, prop);
    this.byHandle.set(collider.handle, prop);
    return prop;
  }

  private model(def: PropDef): THREE.Object3D {
    const mesh = buildPropMesh(def.kind, def.label != null ? tx(def.label) : undefined);
    mesh.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    return mesh;
  }

  /** Print in the language that is set now. The object stays what and where it is, only its parts are new. Before the lighting binds again. */
  relabel(): void {
    for (const p of this.list) {
      const parts = this.model(p.def).children.slice();
      p.mesh.clear();
      if (parts.length) p.mesh.add(...parts);
    }
  }

  private makeColliderDesc(spec: PropSpec, scale: number): RAPIER.ColliderDesc {
    return colliderDesc(spec.collider, scale)
      .setDensity(spec.density)
      .setFriction(spec.friction)
      .setRestitution(spec.restitution)
      .setCollisionGroups(GROUPS.prop);
  }

  get(id: string): Prop | undefined {
    return this.byId.get(id);
  }

  byCollider(c: RAPIER.Collider | null | undefined): Prop | undefined {
    return c ? this.byHandle.get(c.handle) : undefined;
  }

  byColliderHandle(handle: number): Prop | undefined {
    return this.byHandle.get(handle);
  }

  /**
   * Rebuild the prop's collider at a new uniform scale (mass follows density ⇒ ∝ scale³).
   * The new collider becomes visible to scene queries after the next world.step().
   */
  setScale(prop: Prop, scale: number): void {
    this.byHandle.delete(prop.collider.handle);
    this.world.removeCollider(prop.collider, false);
    prop.collider = this.world.createCollider(this.makeColliderDesc(prop.spec, scale), prop.body);
    this.byHandle.set(prop.collider.handle, prop);
    prop.scale = scale;
    prop.mesh.scale.setScalar(scale);
  }

  /** Teleport a (non-held) prop to a pose with zero velocity. */
  place(prop: Prop, pos: THREE.Vector3 | Vec3, quat: THREE.Quaternion, scale: number): void {
    if (Math.abs(scale - prop.scale) > 1e-9) this.setScale(prop, scale);
    const p = Array.isArray(pos) ? { x: pos[0], y: pos[1], z: pos[2] } : pos;
    prop.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    prop.body.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }, true);
    prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    prop.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    prop.curPos.set(p.x, p.y, p.z);
    prop.prevPos.copy(prop.curPos);
    prop.curQuat.copy(quat);
    prop.prevQuat.copy(quat);
    prop.lastVy = 0;
    prop.sleeping = false;
    prop.mesh.position.copy(prop.curPos);
    prop.mesh.quaternion.copy(quat);
  }

  /** Back to spawn pose & scale. */
  respawn(prop: Prop): void {
    prop.body.setEnabled(true);
    prop.held = false;
    this.place(prop, prop.initPos, prop.initQuat, prop.initScale);
  }

  /** Call right before world.step(). */
  beforeStep(): void {
    for (const p of this.list) {
      if (p.held) continue;
      p.prevPos.copy(p.curPos);
      p.prevQuat.copy(p.curQuat);
    }
  }

  /** Call right after world.step(): read poses, landing sounds. */
  afterStep(dt: number): void {
    for (const p of this.list) {
      if (p.held) continue;
      const sleeping = p.body.isSleeping();
      if (sleeping && !p.sleeping && this.buried(p)) { this.respawn(p); continue; }
      p.sleeping = sleeping;
      if (sleeping) { p.lastVy = 0; continue; }
      const t = p.body.translation();
      const r = p.body.rotation();
      p.curPos.set(t.x, t.y, t.z);
      p.curQuat.set(r.x, r.y, r.z, r.w);
      const vy = p.body.linvel().y;
      if (p.landCooldown > 0) p.landCooldown -= dt;
      if (p.lastVy < -2.2 && vy > p.lastVy * 0.35 && p.landCooldown <= 0) {
        const impact = -p.lastVy;
        this.audio.play('land', {
          volume: clamp((impact - 1.5) / 9, 0.08, 1) * clamp(0.35 + Math.cbrt(p.mass) / 10, 0.35, 1),
          pitch: clamp(1.25 / Math.sqrt(p.scale), 0.45, 2),
        });
        p.landCooldown = 0.12;
      }
      p.lastVy = vy;
    }
  }

  /** Small things let go along a wall are now and then squeezed into the seam between wall and floor: nobody could take them again. */
  private buried(p: Prop): boolean {
    let inside = false;
    this.world.intersectionsWithPoint(p.curPos, () => { inside = true; return false; }, FLAGS.ONLY_FIXED | FLAGS.EXCLUDE_SENSORS, QUERY.beam);
    return inside;
  }

  /** Respawn any non-held prop that fell below killY. */
  respawnFallen(killY: number): void {
    for (const p of this.list) {
      if (!p.held && p.curPos.y < killY) this.respawn(p);
    }
  }

  /** Interpolate meshes between the last two fixed steps. Held props are driven by GrabSystem. */
  render(alpha: number): void {
    for (const p of this.list) {
      if (p.held) continue;
      p.mesh.position.lerpVectors(p.prevPos, p.curPos, alpha);
      p.mesh.quaternion.slerpQuaternions(p.prevQuat, p.curQuat, alpha);
    }
  }

  /** Remove a prop entirely (used by nothing at runtime yet, kept for completeness). */
  remove(prop: Prop): void {
    const i = this.list.indexOf(prop);
    if (i >= 0) this.list.splice(i, 1);
    this.byHandle.delete(prop.collider.handle);
    this.byId.delete(prop.id);
    this.world.removeRigidBody(prop.body);
    this.scene.remove(prop.mesh);
  }

  dispose(): void {
    for (const p of this.list) {
      this.scene.remove(p.mesh);
      disposeObject(p.mesh); // shared (cached) art resources are flagged and left alone
    }
    this.list.length = 0;
    this.byHandle.clear();
    this.byId.clear();
  }
}
