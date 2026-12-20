/**
 * "NEXT SPRINT" elevator. Three walls + back panel + roof + glowing sign; open front faces local +Z
 * (rotY rotates). Stepping inside completes the level; the doors then slide shut behind you.
 */
import * as THREE from 'three';
import { applyBoxUVs, getMaterial, makeSign } from '../../art';
import type { ExitDef } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { DEG, clamp, easeInOutCubic, disposeObject } from '../util';
import { Phase, type ElementCtx, type GameElement } from './types';

const WALL = 0.12;
const HEADER = 0.5;

export class ExitElement implements GameElement {
  readonly phase = Phase.Trigger;
  readonly def: ExitDef;
  private readonly ctx: ElementCtx;
  private readonly size: [number, number, number];
  private readonly cosY: number;
  private readonly sinY: number;
  private readonly group: THREE.Group;
  private readonly doors: THREE.Mesh[] = [];
  private readonly padMat: THREE.MeshStandardMaterial;
  private sign: THREE.Object3D | null = null;
  private closeT = 0;

  constructor(ctx: ElementCtx, def: ExitDef) {
    this.ctx = ctx;
    this.def = def;
    const [sx, sy, sz] = def.size ?? [1.6, 2.6, 1.6];
    this.size = [sx, sy, sz];
    const yaw = (def.rotY ?? 0) * DEG;
    this.cosY = Math.cos(yaw);
    this.sinY = Math.sin(yaw);
    const [px, py, pz] = def.pos;

    const g = new THREE.Group();
    g.name = 'exit';
    g.position.set(px, py, pz);
    g.rotation.y = yaw;
    g.updateMatrixWorld(true);
    this.group = g;
    const H = sy + HEADER;

    // Local-space boxes: [cx, cy, cz, w, h, d, material]
    const parts: [number, number, number, number, number, number, 'metal' | 'trim' | 'wallAccent'][] = [
      [-(sx / 2 + WALL / 2), H / 2, 0, WALL, H, sz, 'metal'],             // left wall
      [sx / 2 + WALL / 2, H / 2, 0, WALL, H, sz, 'metal'],                // right wall
      [0, H / 2, -(sz / 2 + WALL / 2), sx + 2 * WALL, H, WALL, 'wallAccent'], // back panel
      [0, H + WALL / 2, -WALL / 2, sx + 2 * WALL, WALL, sz + WALL, 'trim'],   // roof
      [0, sy + HEADER / 2, sz / 2 - WALL / 2, sx, HEADER, WALL, 'trim'],      // header above the opening
    ];
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const tmp = new THREE.Vector3();
    for (const [cx, cy, cz, w, h, d, mat] of parts) {
      const geo = ctx.bin.add(new THREE.BoxGeometry(w, h, d));
      applyBoxUVs(geo, [w, h, d]);
      const m = new THREE.Mesh(geo, getMaterial(mat));
      m.position.set(cx, cy, cz);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      tmp.set(cx, cy, cz).applyQuaternion(q).add(g.position);
      ctx.world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
          .setTranslation(tmp.x, tmp.y, tmp.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(GROUPS.world),
      );
    }
    // Glowing floor pad + interior light strip.
    this.padMat = ctx.bin.add(new THREE.MeshStandardMaterial({ color: 0x1b2a33, emissive: new THREE.Color('#3fd6c0'), emissiveIntensity: 0.9, roughness: 0.4 }));
    const padGeo = ctx.bin.add(new THREE.BoxGeometry(sx - 0.1, 0.02, sz - 0.1));
    const pad = new THREE.Mesh(padGeo, this.padMat);
    pad.position.set(0, 0.011, 0);
    pad.receiveShadow = true;
    g.add(pad);
    const stripGeo = ctx.bin.add(new THREE.BoxGeometry(sx * 0.7, 0.03, sz * 0.5));
    const strip = new THREE.Mesh(stripGeo, getMaterial('lightPanel'));
    strip.position.set(0, H - 0.02, -0.1);
    g.add(strip);
    // Call-panel on the back wall.
    const panelGeo = ctx.bin.add(new THREE.BoxGeometry(0.22, 0.4, 0.03));
    applyBoxUVs(panelGeo, [0.22, 0.4, 0.03]);
    const panel = new THREE.Mesh(panelGeo, getMaterial('metal'));
    panel.position.set(sx / 2 - 0.3, 1.25, -sz / 2 + 0.016);
    g.add(panel);
    const btnMat = ctx.bin.add(new THREE.MeshBasicMaterial({ color: 0xffd36e, toneMapped: false }));
    const btnGeo = ctx.bin.add(new THREE.CircleGeometry(0.035, 16));
    for (const dy of [0.08, -0.06]) {
      const b = new THREE.Mesh(btnGeo, btnMat);
      b.position.set(sx / 2 - 0.3, 1.25 + dy, -sz / 2 + 0.033);
      g.add(b);
    }
    // Sliding doors (visual only) — tucked inside the side walls until the level is complete.
    const doorGeo = ctx.bin.add(new THREE.BoxGeometry(sx / 2, sy, 0.04));
    applyBoxUVs(doorGeo, [sx / 2, sy, 0.04]);
    for (const side of [-1, 1]) {
      const d = new THREE.Mesh(doorGeo, getMaterial('metal'));
      d.position.set(side * (sx / 2 + sx / 4 - 0.02), sy / 2, sz / 2 - 0.05);
      d.castShadow = true;
      d.userData.side = side;
      d.visible = false;
      g.add(d);
      this.doors.push(d);
    }
    ctx.root.add(g);
    this.buildSign();
  }

  private buildSign(): void {
    if (this.sign) {
      this.group.remove(this.sign);
      disposeObject(this.sign, true);
    }
    const [sx, sy, sz] = this.size;
    const sign = makeSign({ text: 'NEXT SPRINT', style: 'neon', size: [Math.min(sx, 1.6) * 0.92, HEADER * 0.78] });
    sign.position.set(0, sy + HEADER / 2, sz / 2 + 0.006);
    this.group.add(sign);
    this.sign = sign;
  }

  refreshText(): void {
    this.buildSign();
  }

  update(): void {
    if (this.ctx.isComplete()) return;
    const f = this.ctx.player.feet;
    const [px, py, pz] = this.def.pos;
    const dx = f.x - px, dz = f.z - pz;
    const lx = dx * this.cosY - dz * this.sinY;
    const lz = dx * this.sinY + dz * this.cosY;
    const [sx, sy, sz] = this.size;
    if (Math.abs(lx) < sx / 2 && lz > -sz / 2 && lz < sz / 2 - 0.2 && f.y > py - 0.4 && f.y < py + sy) {
      this.ctx.complete();
    }
  }

  render(dt: number, time: number): void {
    this.padMat.emissiveIntensity = 0.75 + 0.25 * Math.sin(time * 2.4);
    if (!this.ctx.isComplete()) {
      if (this.closeT !== 0) { this.closeT = 0; for (const d of this.doors) d.visible = false; }
      return;
    }
    this.closeT = clamp(this.closeT + dt / 1.1, 0, 1);
    const e = easeInOutCubic(clamp((this.closeT - 0.25) / 0.75, 0, 1));
    const [sx] = this.size;
    for (const d of this.doors) {
      const side = d.userData.side as number;
      d.visible = true;
      d.position.x = side * (sx / 2 + sx / 4 - 0.02 - e * (sx / 2 - 0.02));
    }
  }

  dispose(): void {
    if (this.sign) disposeObject(this.sign, true);
  }
}
