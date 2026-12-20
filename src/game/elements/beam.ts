/**
 * Security laser between two points. Each step it raycasts from→to; props (including a carried
 * one) and the player block it. The visual beam ends at the first hit.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { applyBoxUVs, getMaterial } from '../../art';
import type { BeamDef } from '../../types';
import { RAPIER, FLAGS, QUERY, IDENTITY_ROT } from '../physics';
import { PLAYER_CENTER } from '../player';
import { Phase, type ElementCtx, type GameElement } from './types';

/** Emitter / receiver housing depth along the beam (m). */
const HOUSING_DEPTH = 0.18;
/** How far a wall-buried housing is pulled out of the wall (matches levels' 6 cm proud mounts). */
const HOUSING_PROUD = 0.06;

export class BeamElement implements GameElement {
  readonly phase = Phase.Produce;
  readonly def: BeamDef;
  blocked = false;
  private readonly ctx: ElementCtx;
  private readonly from: THREE.Vector3;
  private readonly dir: THREE.Vector3;
  private readonly length: number;
  private readonly ray: RAPIER.Ray;
  private readonly capsule = new RAPIER.Capsule(CONFIG.PLAYER_HALF_HEIGHT, CONFIG.PLAYER_RADIUS);
  private readonly capPos = { x: 0, y: 0, z: 0 };
  private readonly core: THREE.Mesh;
  private readonly glow: THREE.Mesh;
  private readonly spark: THREE.Mesh;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private hitDist: number;
  private first = true;
  private readonly ends: { housing: THREE.Mesh; lens: THREE.Mesh; p: THREE.Vector3; facing: THREE.Vector3 }[] = [];

  constructor(ctx: ElementCtx, def: BeamDef) {
    this.ctx = ctx;
    this.def = def;
    ctx.signals.declare(def.signal);
    this.from = new THREE.Vector3(...def.from);
    const to = new THREE.Vector3(...def.to);
    this.length = this.from.distanceTo(to);
    this.dir = to.clone().sub(this.from).normalize();
    this.hitDist = this.length;
    const inset = Math.min(0.02, this.length * 0.1);
    this.ray = new RAPIER.Ray(
      { x: this.from.x + this.dir.x * inset, y: this.from.y + this.dir.y * inset, z: this.from.z + this.dir.z * inset },
      { x: this.dir.x, y: this.dir.y, z: this.dir.z },
    );

    const g = new THREE.Group();
    g.name = `beam:${def.id}`;
    // Beam meshes: unit-length cylinders along +Y, aligned to dir, scaled to the hit distance.
    const align = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.dir);
    const coreGeo = ctx.bin.add(new THREE.CylinderGeometry(0.008, 0.008, 1, 6, 1, true));
    coreGeo.translate(0, 0.5, 0);
    const coreMat = ctx.bin.add(new THREE.MeshBasicMaterial({ color: 0xffd0c8, toneMapped: false }));
    this.core = new THREE.Mesh(coreGeo, coreMat);
    const glowGeo = ctx.bin.add(new THREE.CylinderGeometry(0.03, 0.03, 1, 10, 1, true));
    glowGeo.translate(0, 0.5, 0);
    this.glowMat = ctx.bin.add(new THREE.MeshBasicMaterial({
      color: 0xff2a1a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.glow = new THREE.Mesh(glowGeo, this.glowMat);
    for (const m of [this.core, this.glow]) {
      m.position.copy(this.from);
      m.quaternion.copy(align);
      m.castShadow = false;
      m.receiveShadow = false;
      g.add(m);
    }
    const sparkGeo = ctx.bin.add(new THREE.SphereGeometry(0.045, 10, 8));
    this.spark = new THREE.Mesh(sparkGeo, this.glowMat);
    g.add(this.spark);

    // Emitter + receiver housings, recessed so the beam starts at their front faces.
    const housingGeo = ctx.bin.add(new THREE.BoxGeometry(0.14, 0.14, 0.18));
    applyBoxUVs(housingGeo, [0.14, 0.14, 0.18]);
    const lensGeo = ctx.bin.add(new THREE.CircleGeometry(0.035, 16));
    const lensMat = ctx.bin.add(new THREE.MeshBasicMaterial({ color: 0xff5040, toneMapped: false }));
    const look = new THREE.Matrix4();
    for (const [p, sign] of [[this.from, 1], [to, -1]] as const) {
      const h = new THREE.Mesh(housingGeo, getMaterial('metal'));
      const facing = this.dir.clone().multiplyScalar(sign);
      h.position.copy(p).addScaledVector(facing, -HOUSING_DEPTH / 2);
      look.lookAt(new THREE.Vector3(), facing, Math.abs(facing.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
      h.quaternion.setFromRotationMatrix(look);
      h.castShadow = true;
      h.receiveShadow = true;
      g.add(h);
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.copy(p).addScaledVector(facing, 0.002);
      lens.quaternion.copy(h.quaternion);
      // CircleGeometry faces +Z; lookAt matrix maps +Z toward -facing, so flip.
      lens.rotateY(Math.PI);
      g.add(lens);
      this.ends.push({ housing: h, lens, p: p.clone(), facing });
    }
    ctx.root.add(g);
  }

  /**
   * After the first world step (colliders are queryable): an end whose housing would be completely
   * buried in a wall (endpoint ON the wall surface, solid all the way behind it) gets its housing
   * and lens pulled out so HOUSING_PROUD of it shows. Ends designed with clearance (sc106: 6 cm
   * proud on a mounting plate) or mounted on a thin post (housing wraps the post) are untouched.
   */
  prime(): void {
    const q = this.probePt;
    for (const e of this.ends) {
      const at = (back: number) => {
        q.x = e.p.x - e.facing.x * back; q.y = e.p.y - e.facing.y * back; q.z = e.p.z - e.facing.z * back;
        return q;
      };
      // One fixed collider must contain the whole housing's length behind the endpoint.
      this.hitCollider = null;
      this.ctx.world.intersectionsWithPoint(at(0.01), this.onPoint, FLAGS.ONLY_FIXED | FLAGS.EXCLUDE_SENSORS);
      const wall = this.hitCollider as RAPIER.Collider | null;
      if (!wall || !wall.containsPoint(at(HOUSING_DEPTH - 0.01))) continue;
      e.housing.position.addScaledVector(e.facing, HOUSING_PROUD);
      e.lens.position.addScaledVector(e.facing, HOUSING_PROUD);
    }
  }

  private hitCollider: RAPIER.Collider | null = null;
  private readonly probePt = { x: 0, y: 0, z: 0 };
  private readonly onPoint = (c: RAPIER.Collider): boolean => {
    this.hitCollider = c;
    return false;
  };

  update(): void {
    const maxToi = Math.max(0, this.length - 0.04);
    const hit = this.ctx.world.castRay(this.ray, maxToi, true, FLAGS.EXCLUDE_SENSORS, QUERY.beam);
    let dist = hit ? hit.timeOfImpact : maxToi;
    let blocked = !!hit && !!this.ctx.props.byCollider(hit.collider);
    // Player capsule.
    const f = this.ctx.player.feet;
    this.capPos.x = f.x; this.capPos.y = f.y + PLAYER_CENTER; this.capPos.z = f.z;
    const tp = this.capsule.castRay(this.ray, this.capPos, IDENTITY_ROT, dist, true);
    if (tp >= 0 && tp <= dist) { dist = tp; blocked = true; }
    // Carried prop.
    const th = this.ctx.grab.rayToHeld(this.ray, dist);
    if (th >= 0 && th <= dist) { dist = th; blocked = true; }
    this.hitDist = dist + 0.02;
    if (blocked !== this.blocked && !this.first) this.ctx.audio.play('beamBreak', { pitch: blocked ? 1 : 1.3 });
    this.first = false;
    this.blocked = blocked;
    const value = this.def.activeWhen === 'blocked' ? blocked : !blocked;
    this.ctx.signals.set(this.def.signal, value);
  }

  render(_dt: number, time: number): void {
    const len = Math.max(0.001, this.hitDist);
    this.core.scale.y = len;
    this.glow.scale.y = len;
    this.glowMat.opacity = 0.35 + 0.12 * Math.sin(time * 23) + 0.06 * Math.sin(time * 61);
    const showSpark = this.blocked || this.hitDist < this.length - 0.06;
    this.spark.visible = showSpark;
    if (showSpark) {
      this.spark.position.copy(this.from).addScaledVector(this.dir, len);
      this.spark.scale.setScalar(0.8 + 0.35 * Math.sin(time * 37));
    }
  }
}
