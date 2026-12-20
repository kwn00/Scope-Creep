/**
 * "NEXT SPRINT" elevator. Three walls + back panel + roof + glowing sign; open front faces local +Z
 * (rotY rotates). Stepping inside completes the level; the doors then slide shut behind you.
 */
import * as THREE from 'three';
import { getMaterial, makeSign } from '../../art';
import { brushedMaps, canvas2d, diamondPlateMaps, makeGlowQuad, makeGlowSprite, merge, metricBox, qualityLevel } from '../../art/geom';
import type { ExitDef } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { DEG, clamp, easeInOutCubic, disposeObject } from '../util';
import { Phase, type ElementCtx, type GameElement } from './types';

const WALL = 0.12;
const HEADER = 0.5;
const PAD_HDR = 2.8;
const CEIL_HDR = 2.4;

/** Flat chevron (pointing −Z, into the car) in the XZ plane, width w, stroke t. */
function chevron(w: number, t: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, -t * 1.6);
  s.lineTo(0, w * 0.35 - t * 1.6);
  s.lineTo(w / 2, -t * 1.6);
  s.lineTo(w / 2, 0);
  s.lineTo(0, w * 0.35);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s);
  geo.rotateX(-Math.PI / 2); // shape +y → −z (into the car), normal up
  return geo.toNonIndexed();
}

export class ExitElement implements GameElement {
  readonly phase = Phase.Trigger;
  readonly def: ExitDef;
  private readonly ctx: ElementCtx;
  private readonly size: [number, number, number];
  private readonly cosY: number;
  private readonly sinY: number;
  private readonly group: THREE.Group;
  private readonly doors: THREE.Mesh[] = [];
  private padMat!: THREE.MeshBasicMaterial;
  private floorGlow: THREE.MeshBasicMaterial | null = null;
  private indicator: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; frame: number } | null = null;
  private quality = 2;
  private dotCanvas: ReturnType<typeof canvas2d> = null;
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

    // Local-space boxes: [cx, cy, cz, w, h, d] — the colliders (visuals are built separately below)
    const parts: [number, number, number, number, number, number][] = [
      [-(sx / 2 + WALL / 2), H / 2, 0, WALL, H, sz],             // left wall
      [sx / 2 + WALL / 2, H / 2, 0, WALL, H, sz],                // right wall
      [0, H / 2, -(sz / 2 + WALL / 2), sx + 2 * WALL, H, WALL], // back panel
      [0, H + WALL / 2, -WALL / 2, sx + 2 * WALL, WALL, sz + WALL],   // roof
      [0, sy + HEADER / 2, sz / 2 - WALL / 2, sx, HEADER, WALL],      // header above the opening
    ];
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const tmp = new THREE.Vector3();
    for (const [cx, cy, cz, w, h, d] of parts) {
      tmp.set(cx, cy, cz).applyQuaternion(q).add(g.position);
      ctx.world.createCollider(
        RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
          .setTranslation(tmp.x, tmp.y, tmp.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(GROUPS.world),
      );
    }
    this.buildVisuals(sx, sy, sz, H);
    ctx.root.add(g);
    this.buildSign();
  }


  /** Brushed-steel car: interior panels + handrail, glowing ceiling, LED landing pad, portal frame, call panels, floor indicator. */
  private buildVisuals(sx: number, sy: number, sz: number, H: number): void {
    const ctx = this.ctx;
    const g = this.group;
    const bin = ctx.bin;
    const qv = qualityLevel();
    this.quality = qv;
    const add = (geos: THREE.BufferGeometry[], m: THREE.Material, cast = true, recv = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(bin.add(merge(geos)), m);
      mesh.castShadow = cast;
      mesh.receiveShadow = recv;
      g.add(mesh);
      return mesh;
    };
    const br = qv >= 1 ? brushedMaps() : { roughness: null, normal: null };
    const steel = bin.add(new THREE.MeshStandardMaterial({
      color: 0xc9d0d6, metalness: 1, roughness: br.roughness ? 1.1 : 0.3,
      roughnessMap: br.roughness ?? null, normalMap: br.normal ?? null, normalScale: new THREE.Vector2(0.2, 0.2),
    }));
    const dark = bin.add(new THREE.MeshStandardMaterial({ color: 0x23282e, roughness: 0.45, metalness: 0.6 }));
    const accent = getMaterial('wallAccent');
    const P = 2; // brushed texture: 1 repeat per 0.5 m
    // static parts are collected per material and merged: one draw each
    const steelParts: THREE.BufferGeometry[] = [];
    const darkParts: THREE.BufferGeometry[] = [];
    // shell: side walls, back wall, roof, header (same boxes as the colliders)
    steelParts.push(
      metricBox(WALL, H, sz, 0.01, P).translate(-(sx / 2 + WALL / 2), H / 2, 0),
      metricBox(WALL, H, sz, 0.01, P).translate(sx / 2 + WALL / 2, H / 2, 0),
      metricBox(sx + 2 * WALL, H, WALL, 0.01, P).translate(0, H / 2, -(sz / 2 + WALL / 2)),
    );
    darkParts.push(
      metricBox(sx + 2 * WALL, WALL, sz + WALL, 0.01, P).translate(0, H + WALL / 2, -WALL / 2),
      metricBox(sx, HEADER, WALL, 0, P).translate(0, sy + HEADER / 2, sz / 2 - WALL / 2),
    );
    // interior: vertical panel seams on the side walls, teal lacquer back panel in a steel frame
    for (const s of [-1, 1]) {
      for (const f of [-0.17, 0.17]) darkParts.push(metricBox(0.004, sy - 0.1, 0.006, 0, P).translate(s * (sx / 2 - 0.001), sy / 2 + 0.05, f * sz));
      darkParts.push(metricBox(0.004, 0.006, sz - 0.04, 0, P).translate(s * (sx / 2 - 0.001), 0.12, 0));
    }
    const backPanel = new THREE.Mesh(bin.add(metricBox(sx - 0.24, sy - 0.5, 0.012, 0.004, 1)), accent);
    backPanel.position.set(0, sy / 2 + 0.1, -sz / 2 + 0.006);
    backPanel.receiveShadow = true;
    g.add(backPanel);
    // handrail on the back wall (brushed steel tube + brackets)
    steelParts.push(new THREE.CylinderGeometry(0.018, 0.018, sx - 0.3, 20).rotateZ(Math.PI / 2).translate(0, 0.92, -sz / 2 + 0.075));
    for (const bx of [-1, 1]) steelParts.push(new THREE.CylinderGeometry(0.011, 0.011, 0.07, 12).rotateX(Math.PI / 2).translate(bx * (sx / 2 - 0.3), 0.92, -sz / 2 + 0.035));
    // kick plates (dark band at floor level inside)
    darkParts.push(
      metricBox(0.006, 0.12, sz - 0.02, 0, P).translate(-sx / 2 + 0.003, 0.06, 0),
      metricBox(0.006, 0.12, sz - 0.02, 0, P).translate(sx / 2 - 0.003, 0.06, 0),
      metricBox(sx - 0.02, 0.12, 0.006, 0, P).translate(0, 0.06, -sz / 2 + 0.003),
    );
    // portal frame on the front (brushed steel surround, 2 cm proud)
    steelParts.push(
      metricBox(0.14, sy + HEADER, 0.03, 0.006, P).translate(-(sx / 2 + 0.05), (sy + HEADER) / 2, sz / 2 + 0.015),
      metricBox(0.14, sy + HEADER, 0.03, 0.006, P).translate(sx / 2 + 0.05, (sy + HEADER) / 2, sz / 2 + 0.015),
      metricBox(sx + 0.24, 0.06, 0.03, 0.006, P).translate(0, sy + HEADER + 0.03, sz / 2 + 0.015),
      metricBox(sx, 0.04, 0.035, 0.006, P).translate(0, sy + 0.02, sz / 2 + 0.0175),
    );

    // floor: diamond-plate tread with an LED landing ring that pulses teal
    const tread = qv >= 1 ? diamondPlateMaps() : { normal: null, roughness: null };
    const floorMat = bin.add(new THREE.MeshStandardMaterial({
      color: 0x4a535b, metalness: 0.85, roughness: tread.roughness ? 1 : 0.45,
      roughnessMap: tread.roughness ?? null, normalMap: tread.normal ?? null,
    }));
    const floor = new THREE.Mesh(bin.add(metricBox(sx - 0.02, 0.016, sz - 0.02, 0.003, 1 / 0.24)), floorMat);
    floor.position.y = 0.008;
    floor.receiveShadow = true;
    g.add(floor);
    this.padMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#3fd6c0').multiplyScalar(PAD_HDR), toneMapped: false }));
    const ringW = 0.035, ins = 0.09;
    add([
      new THREE.BoxGeometry(sx - 2 * ins, 0.004, ringW).translate(0, 0.0175, sz / 2 - ins),
      new THREE.BoxGeometry(sx - 2 * ins, 0.004, ringW).translate(0, 0.0175, -(sz / 2 - ins)),
      new THREE.BoxGeometry(ringW, 0.004, sz - 2 * ins - ringW).translate(sx / 2 - ins, 0.0175, 0),
      new THREE.BoxGeometry(ringW, 0.004, sz - 2 * ins - ringW).translate(-(sx / 2 - ins), 0.0175, 0),
      // chevrons pointing in
      ...[-0.18, 0, 0.18].map((dz) => chevron(0.22, 0.03).translate(0, 0.0175, dz + 0.1)),
    ], this.padMat, false, false);
    if (qv >= 1) {
      const fg = makeGlowQuad('#3fd6c0', sx * 1.05, sz * 1.05, 0.7, 0.6);
      if (fg) {
        bin.add(fg.geometry);
        bin.add(fg.material as THREE.Material);
        fg.rotation.x = -Math.PI / 2;
        fg.position.y = 0.02;
        g.add(fg);
        this.floorGlow = fg.material as THREE.MeshBasicMaterial;
      }
      // light spilling out onto the floor in front of the car
      const out = makeGlowQuad('#e8fbff', sx * 1.6, 1.6, 0.35, 0.8);
      if (out) {
        bin.add(out.geometry);
        bin.add(out.material as THREE.Material);
        out.rotation.x = -Math.PI / 2;
        out.position.set(0, 0.006, sz / 2 + 0.55);
        g.add(out);
      }
    }
    // ceiling light: diffuser panel (HDR, blooms) in a dark recess + a soft glow on the walls
    const lightMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff6e8').multiplyScalar(CEIL_HDR), toneMapped: false }));
    const diffuser = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(sx - 0.3, sz - 0.4)), lightMat);
    diffuser.rotation.x = Math.PI / 2;
    diffuser.position.set(0, H - 0.012, -0.05);
    g.add(diffuser);
    for (let i = -2; i <= 2; i++) steelParts.push(metricBox(sx - 0.3, 0.012, 0.012, 0, P).translate(0, H - 0.018, -0.05 + (i * (sz - 0.4)) / 5));
    steelParts.push(metricBox(0.012, 0.012, sz - 0.4, 0, P).translate(0, H - 0.018, -0.05));
    if (qv >= 1) {
      const halo = makeGlowSprite('#fff3e0', Math.max(sx, sz) * 1.3, 0.55, 0.6);
      if (halo) {
        bin.add(halo.material);
        halo.position.set(0, H - 0.25, -0.1);
        g.add(halo);
      }
    }
    // call panel inside (right wall, brushed plate with lit floor buttons)
    const btnMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd36e').multiplyScalar(2.2), toneMapped: false }));
    steelParts.push(metricBox(0.012, 0.42, 0.2, 0.004, P).translate(sx / 2 - 0.006, 1.2, -sz / 2 + 0.32));
    const btns: THREE.BufferGeometry[] = [];
    for (let r = 0; r < 4; r++) for (const c of [-0.04, 0.04]) btns.push(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 16).rotateZ(Math.PI / 2).translate(sx / 2 - 0.014, 1.33 - r * 0.075, -sz / 2 + 0.32 + c));
    // outside call button on the right portal post
    btns.push(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 20).rotateX(Math.PI / 2).translate(sx / 2 + 0.05, 1.15, sz / 2 + 0.033));
    add(btns, btnMat, false, false);
    // floor indicator (amber LED dot matrix) on the back wall above the handrail
    const ic = canvas2d(256, 96);
    if (ic) {
      const tex = bin.add(new THREE.CanvasTexture(ic.canvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      const ind = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(0.5, 0.1875)), bin.add(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) })));
      ind.position.set(0, sy - 0.28, -sz / 2 + 0.014);
      g.add(ind);
      darkParts.push(metricBox(0.56, 0.24, 0.012, 0.006, P).translate(0, sy - 0.28, -sz / 2 + 0.0065));
      this.indicator = { canvas: ic.canvas, tex, frame: -1 };
      this.drawIndicator(0);
    }
    add(steelParts, steel);
    add(darkParts, dark);
    // sliding doors (visual only) — tucked inside the side walls until the level is complete
    const doorGeo = bin.add(metricBox(sx / 2, sy, 0.04, 0.004, P));
    for (const side of [-1, 1]) {
      const d = new THREE.Mesh(doorGeo, steel);
      d.position.set(side * (sx / 2 + sx / 4 - 0.02), sy / 2, sz / 2 - 0.05);
      d.castShadow = true;
      d.userData.side = side;
      d.visible = false;
      g.add(d);
      this.doors.push(d);
    }
  }

  /** Amber dot-matrix "▲ NEXT" with a scrolling arrow (frame = animation step). */
  private drawIndicator(frame: number): void {
    const ind = this.indicator;
    if (!ind || ind.frame === frame) return;
    ind.frame = frame;
    const c = ind.canvas.getContext('2d');
    if (!c) return;
    const W = ind.canvas.width, Hh = ind.canvas.height;
    c.fillStyle = '#0a0705';
    c.fillRect(0, 0, W, Hh);
    // render the glyphs small, then sample to LED dots
    const cols = 40, rows = 15;
    const tmp = this.dotCanvas ?? (this.dotCanvas = canvas2d(cols, rows));
    if (!tmp) return;
    const t = tmp.ctx;
    t.fillStyle = '#000';
    t.fillRect(0, 0, cols, rows);
    t.fillStyle = '#fff';
    const ay = ((frame % 6) - 1) * -1.2 + 2;
    t.beginPath();
    t.moveTo(6, ay);
    t.lineTo(11, ay + 6);
    t.lineTo(8, ay + 6);
    t.lineTo(8, ay + 11);
    t.lineTo(4, ay + 11);
    t.lineTo(4, ay + 6);
    t.lineTo(1, ay + 6);
    t.closePath();
    t.fill();
    t.font = '900 11px ui-monospace, Menlo, Consolas, monospace';
    t.textBaseline = 'middle';
    t.fillText('NEXT', 14, 8);
    const px = t.getImageData(0, 0, cols, rows).data;
    const cw = W / cols, ch = Hh / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const on = px[(y * cols + x) * 4] > 90;
        c.fillStyle = on ? '#ffb43a' : 'rgba(255,150,40,0.08)';
        c.beginPath();
        c.arc((x + 0.5) * cw, (y + 0.5) * ch, Math.min(cw, ch) * 0.36, 0, Math.PI * 2);
        c.fill();
      }
    }
    ind.tex.needsUpdate = true;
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
    const pulse = 0.75 + 0.25 * Math.sin(time * 2.4);
    this.padMat.color.setRGB(0.25, 0.84, 0.75).multiplyScalar(PAD_HDR * pulse);
    if (this.floorGlow) this.floorGlow.opacity = 0.45 + 0.25 * pulse;
    this.drawIndicator(Math.floor(time * 4));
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
