/**
 * Sliding (roll-up) door filling a doorway. Opens in 0.7 s (eased) when its requirements are met,
 * closes when not (unless latched). While not fully open its collider blocks the player, props and
 * held placement. A closing door stops if something is in the doorway (never crushes / softlocks).
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { applyBoxUVs, getMaterial } from '../../art';
import type { DoorDef } from '../../types';
import { RAPIER, FLAGS, GROUPS, QUERY } from '../physics';
import { PLAYER_CENTER } from '../player';
import { DEG, easeInOutCubic, quatFromYaw } from '../util';
import { Phase, type DoorState, type ElementCtx, type GameElement } from './types';

const OPEN_TIME = 0.7;
const THICK = 0.2;      // collider thickness
const VIS_THICK = 0.12; // visual panel thinner than a 0.2 m wall ⇒ no z-fighting inside the lintel

const RED = new THREE.Color('#ff3b30');
const GREEN = new THREE.Color('#34e27a');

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
  private readonly panel: THREE.Mesh;
  private readonly stripe: THREE.Mesh;
  private readonly lampMat: THREE.MeshStandardMaterial;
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

    // Visuals (local frame: bottom-centre of the doorway, panel in the XY plane)
    const g = new THREE.Group();
    g.name = `door:${def.id}`;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const panelGeo = ctx.bin.add(new THREE.BoxGeometry(w, 1, VIS_THICK));
    applyBoxUVs(panelGeo, [w, h, VIS_THICK]); // metric UVs for the full-height panel (it rolls up into the lintel)
    panelGeo.translate(0, 0.5, 0); // origin at the panel's top edge after flip below
    this.panel = new THREE.Mesh(panelGeo, getMaterial('metal'));
    this.panel.castShadow = true;
    this.panel.receiveShadow = true;
    g.add(this.panel);
    const stripeGeo = ctx.bin.add(new THREE.BoxGeometry(w, 0.14, VIS_THICK + 0.02));
    applyBoxUVs(stripeGeo, [w, 0.14, VIS_THICK + 0.02]);
    this.stripe = new THREE.Mesh(stripeGeo, getMaterial('hazard'));
    this.stripe.castShadow = false;
    g.add(this.stripe);
    // Indicator lamps above the doorway on both faces.
    this.lampMat = ctx.bin.add(new THREE.MeshStandardMaterial({ color: 0x111111, emissive: RED.clone(), emissiveIntensity: 3 }));
    const lampGeo = ctx.bin.add(new THREE.BoxGeometry(Math.min(0.5, w * 0.4), 0.07, 0.04));
    for (const side of [1, -1]) {
      const lamp = new THREE.Mesh(lampGeo, this.lampMat);
      lamp.position.set(0, h + 0.14, side * (0.1 + 0.02));
      g.add(lamp);
    }
    ctx.root.add(g);
    this.layout();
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
    const d = this.def;
    const f = this.openness;
    const visH = Math.max(0.0001, d.height * (1 - f));
    // Panel geometry spans y ∈ [0,1]; scale it to visH and hang it from the lintel.
    this.panel.scale.y = visH;
    this.panel.position.y = d.height - visH;
    this.panel.visible = f < 0.999;
    this.stripe.position.y = d.height - visH + 0.07;
    this.stripe.visible = f < 0.97;
  }

  render(): void {
    this.layout();
    this.lampMat.emissive.copy(RED).lerp(GREEN, this.openness);
  }

  /** The doorway's centre line (for debug / tests). */
  get openFraction(): number {
    return this.openness;
  }
}
