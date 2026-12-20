/**
 * Sliding (roll-up) door filling a doorway. Opens in 0.7 s (eased) when its requirements are met,
 * closes when not (unless latched). While not fully open its collider blocks the player, props and
 * held placement. A closing door stops if something is in the doorway (never crushes / softlocks).
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { getMaterial } from '../../art';
import { makeGlowQuad, makeGlowSprite, merge, metricBox, orangePeelNormal, qualityLevel } from '../../art/geom';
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
/** HDR multipliers for the status lights (> 1 ⇒ bloom picks them up). */
const LAMP_HDR = 3.2;
const STRIP_HDR = 2.4;
const HALO_HDR = 1.3;
const SPILL_HDR = 0.9;
const _c = new THREE.Color();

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
  private readonly panel: THREE.Group;
  private readonly lampMat: THREE.MeshStandardMaterial;
  private readonly stripMat: THREE.MeshBasicMaterial;
  private readonly slotMat: THREE.MeshBasicMaterial;
  private readonly halos: Array<THREE.SpriteMaterial | THREE.MeshBasicMaterial> = [];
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

    // Visuals (local frame: bottom-centre of the doorway, panel in the XY plane). The panel is a
    // rigid, detailed security door that slides up into the lintel: everything above the doorway
    // top is clipped away (world-space plane), so it reads as retracting into the wall.
    const q = qualityLevel();
    const g = new THREE.Group();
    g.name = `door:${def.id}`;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const bin = ctx.bin;
    const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), y + h)];
    const clipped = <M extends THREE.Material>(m: M): M => {
      m.clippingPlanes = clip;
      m.clipShadows = true;
      return bin.add(m);
    };
    const peel = q >= 1 ? orangePeelNormal() : null;
    const bodyMat = clipped(new THREE.MeshStandardMaterial({
      color: 0x4d5a64, roughness: 0.46, metalness: 0.55, normalMap: peel, normalScale: new THREE.Vector2(0.25, 0.25),
    }));
    const trimMat = clipped(new THREE.MeshStandardMaterial({ color: 0x353e46, roughness: 0.4, metalness: 0.65 }));
    const hazardMat = clipped(getMaterial('hazard').clone());
    delete hazardMat.userData.shared; // Material.copy copies userData: this clone is ours
    const rubberMat = clipped(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9, metalness: 0 }));
    const glassMat = clipped(new THREE.MeshStandardMaterial({ color: 0x0f1d26, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.6 }));
    this.stripMat = clipped(new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(STRIP_HDR), toneMapped: false }));

    const P = 4; // metric UV density for the paint normal map
    const T2 = VIS_THICK / 2;
    const body: THREE.BufferGeometry[] = [metricBox(w - 0.006, h, VIS_THICK - 0.016, 0.008, P).translate(0, h / 2, 0)];
    // dark trim (also the rubber sweep seal on the bottom edge)
    const trim: THREE.BufferGeometry[] = [metricBox(w - 0.01, 0.022, VIS_THICK - 0.03, 0.006, P).translate(0, 0.011, 0)];
    const glass: THREE.BufferGeometry[] = [];
    const strips: THREE.BufferGeometry[] = [];
    const hz: THREE.BufferGeometry[] = [];
    const ST = Math.min(0.09, w * 0.08); // stile / rail width
    const winW = Math.min(0.16, w * 0.12);
    const winX = -w / 2 + ST + 0.1 + winW / 2;
    const winY0 = h * 0.46, winY1 = h * 0.88;
    for (const sd of [1, -1]) {
      const fz = sd * (T2 - 0.006);
      // raised perimeter frame (stiles + rails)
      trim.push(metricBox(ST, h - 0.2, 0.012, 0, P).translate(-w / 2 + ST / 2 + 0.003, 0.2 + (h - 0.2) / 2, fz));
      trim.push(metricBox(ST, h - 0.2, 0.012, 0, P).translate(w / 2 - ST / 2 - 0.003, 0.2 + (h - 0.2) / 2, fz));
      trim.push(metricBox(w - 0.006, ST, 0.012, 0, P).translate(0, h - ST / 2, fz));
      trim.push(metricBox(w - 2 * ST, ST * 0.7, 0.012, 0, P).translate(0, h * 0.4, fz));
      // pressed horizontal ribs in the lower panel
      for (let i = 0; i < 3; i++) {
        trim.push(metricBox(w - 2 * ST - 0.12, 0.035, 0.008, 0, P).translate(0, 0.32 + (h * 0.4 - 0.32 - ST * 0.35) * ((i + 0.5) / 3), fz));
      }
      // vision strip: dark glass with a steel surround
      glass.push(metricBox(winW, winY1 - winY0, 0.006, 0, P).translate(winX, (winY0 + winY1) / 2, sd * (T2 - 0.004)));
      trim.push(metricBox(winW + 0.03, 0.015, 0.014, 0, P).translate(winX, winY1 + 0.0075, fz));
      trim.push(metricBox(winW + 0.03, 0.015, 0.014, 0, P).translate(winX, winY0 - 0.0075, fz));
      trim.push(metricBox(0.015, winY1 - winY0, 0.014, 0, P).translate(winX - winW / 2 - 0.0075, (winY0 + winY1) / 2, fz));
      trim.push(metricBox(0.015, winY1 - winY0, 0.014, 0, P).translate(winX + winW / 2 + 0.0075, (winY0 + winY1) / 2, fz));
      // status light strips along both vertical edges
      for (const ex of [-1, 1]) strips.push(new THREE.BoxGeometry(0.012, h - 0.3, 0.004).translate(ex * (w / 2 - 0.022), 0.2 + (h - 0.3) / 2 + 0.05, sd * T2));
      // hazard chevron band along the leading (bottom) edge
      const hb = metricBox(w - 0.006, 0.16, 0.006, 0, 1);
      hz.push(hb.translate(0, 0.1, sd * (T2 - 0.004)));
    }
    const mk = (geos: THREE.BufferGeometry[], m: THREE.Material, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(bin.add(merge(geos)), m);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.panel = new THREE.Group();
    this.panel.name = 'door-panel';
    this.panel.add(mk(body, bodyMat));
    this.panel.add(mk(trim, trimMat, q >= 1));
    this.panel.add(mk(glass, glassMat, false));
    this.panel.add(mk(hz, hazardMat, false));
    this.panel.add(mk(strips, this.stripMat, false));
    void rubberMat;
    g.add(this.panel);
    // threshold track in the floor (glowing slot) — stays when the door is open
    const track = new THREE.Mesh(bin.add(metricBox(w, 0.006, THICK - 0.02, 0.002, 2)), bin.add(new THREE.MeshStandardMaterial({ color: 0x6d757c, roughness: 0.35, metalness: 0.9 })));
    track.position.y = 0.003;
    track.receiveShadow = true;
    g.add(track);
    this.slotMat = bin.add(new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(STRIP_HDR), toneMapped: false }));
    const slot = new THREE.Mesh(bin.add(new THREE.BoxGeometry(w - 0.04, 0.002, 0.014)), this.slotMat);
    slot.position.y = 0.0062;
    g.add(slot);
    // Indicator lamps above the doorway on both faces: housing, glowing lens, halo + wall spill.
    this.lampMat = bin.add(new THREE.MeshStandardMaterial({ color: 0x111111, emissive: RED.clone(), emissiveIntensity: LAMP_HDR, roughness: 0.3 }));
    const lw = Math.min(0.5, w * 0.4);
    const housings: THREE.BufferGeometry[] = [];
    const lenses: THREE.BufferGeometry[] = [];
    const spills: THREE.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      housings.push(metricBox(lw + 0.08, 0.11, 0.05, 0.012, 2).translate(0, h + 0.14, side * (0.1 + 0.025)));
      lenses.push(new THREE.BoxGeometry(lw, 0.05, 0.012).translate(0, h + 0.14, side * (0.1 + 0.05 + 0.002)));
      const sp = new THREE.PlaneGeometry(lw * 3.2, 0.9);
      if (side < 0) sp.rotateY(Math.PI);
      spills.push(sp.translate(0, h + 0.14, side * (0.1 + 0.0015)));
      if (q >= 1) {
        const halo = makeGlowSprite(RED, lw * 1.9, HALO_HDR, 0.7);
        if (halo) {
          bin.add(halo.material);
          halo.scale.set(lw * 2.2, 0.55, 1);
          halo.position.set(0, h + 0.14, side * (0.1 + 0.09));
          g.add(halo);
          this.halos.push(halo.material);
        }
      }
    }
    const hm = new THREE.Mesh(bin.add(merge(housings)), trimMat);
    hm.castShadow = true;
    hm.receiveShadow = true;
    g.add(hm);
    g.add(new THREE.Mesh(bin.add(merge(lenses)), this.lampMat));
    if (q >= 1) {
      const spill = makeGlowQuad(RED, 1, 1, SPILL_HDR, 0.5);
      if (spill) {
        spill.geometry.dispose();
        spill.geometry = bin.add(merge(spills));
        bin.add(spill.material as THREE.Material);
        g.add(spill);
        this.halos.push(spill.material as THREE.MeshBasicMaterial);
      }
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
    // Rigid panel slides up by the opened height; the part above the lintel is clipped away.
    this.panel.position.y = d.height * f;
    this.panel.visible = f < 0.999;
  }

  render(): void {
    this.layout();
    const f = this.openness;
    _c.copy(RED).lerp(GREEN, f);
    this.lampMat.emissive.copy(_c);
    this.stripMat.color.copy(_c).multiplyScalar(STRIP_HDR);
    this.slotMat.color.copy(_c).multiplyScalar(STRIP_HDR);
    for (const m of this.halos) m.color.copy(_c).multiplyScalar(m instanceof THREE.SpriteMaterial ? HALO_HDR : SPILL_HDR);
  }

  /** The doorway's centre line (for debug / tests). */
  get openFraction(): number {
    return this.openness;
  }
}
