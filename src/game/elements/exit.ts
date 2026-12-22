/**
 * "NEXT SPRINT" elevator. Three walls + back panel + roof + glowing sign; open front faces local +Z
 * (rotY rotates). Stepping inside completes the level; the doors then slide shut behind you.
 *
 * Look: a lantern. Steel frame with frosted, lit glass on the outside, a small warm cabin inside (walnut up to a
 * brass rail, champagne panels, bronze mirror, luminous ceiling), a teal line of light round the opening and in the
 * floor. Every glowing part is an emitter of the light bake, so the car lights the room it stands in.
 */
import * as THREE from 'three';
import { makeSign } from '../../art';
import { slotMaterial } from '../../art/decor/materials';
import { canvas2d } from '../../art/geom';
import type { ExitDef, LevelDef } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { DEG, clamp, easeInOutCubic, disposeObject } from '../util';
import { circlePath, hdr, Mesher, polyPath, rectPath, type V3 } from './kit';
import { placement, StaticModel } from './look';
import { PitDressing } from './pits';
import { Phase, type ElementCtx, type GameElement } from './types';

const WALL = 0.12;
const HEADER = 0.5;
/** Thickness and rest position of the sliding leaves (local z of their centre, from the front). */
const LEAF = 0.034;
const LEAF_Z = 0.052;
const TEAL = new THREE.Color('#35d8c4');
const PAD_HDR = 2.4;
/** Light the cabin is made of. */
const WARM = '#ffcf94';
const STEEL = '#c6ccd1';
const DARK = '#23282d';

const DOTS_X = 48;
const DOTS_Y = 15;
/** Glyphs of the floor indicator. */
const ARROW = ['....#....', '...###...', '..#####..', '.#######.', '#########', '..#####..', '..#####..', '..#####..', '..#####..', '..#####..', '.........', '.........', '.........'];
const NEXT = [
  ['##...##', '##...##', '###..##', '####.##', '##.####', '##..###', '##...##', '##...##', '##...##'],
  ['#######', '#######', '##.....', '######.', '######.', '##.....', '##.....', '#######', '#######'],
  ['##...##', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##', '##...##', '##...##'],
  ['########', '########', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...'],
];

interface Leaf { node: THREE.Group; side: number; parts: Array<{ attr: THREE.BufferAttribute; x: Float32Array }>; at: number }

export class ExitElement implements GameElement {
  readonly phase = Phase.Trigger;
  readonly def: ExitDef;
  private readonly ctx: ElementCtx;
  private readonly size: [number, number, number];
  private readonly cosY: number;
  private readonly sinY: number;
  private readonly group: THREE.Group;
  private readonly leaves: Leaf[] = [];
  private readonly padMat: THREE.MeshBasicMaterial;
  private readonly model: StaticModel;
  private indicator: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; frame: number } | null = null;
  private sign: THREE.Object3D | null = null;
  private closeT = 0;
  /** Every level has one exit: it also looks after what the level's pits look like. */
  private readonly pits: PitDressing | null;

  constructor(ctx: ElementCtx, def: ExitDef, level?: LevelDef) {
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
    ctx.root.add(g);
    this.padMat = ctx.bin.add(new THREE.MeshBasicMaterial({ color: TEAL.clone().multiplyScalar(PAD_HDR) }));
    this.model = this.buildCar(sx, sy, sz, H, yaw);
    this.buildSign();
    this.slide(0);
    this.pits = level ? new PitDressing(ctx, level) : null;
  }

  private buildCar(sx: number, sy: number, sz: number, H: number, yaw: number): StaticModel {
    const { ctx, group: g } = this;
    const bin = ctx.bin;
    const k = new Mesher();
    const X = sx / 2, F = sz / 2;
    const C = sy - 0.03; // underside of the cabin ceiling
    const flat: V3 = [-Math.PI / 2, 0, 0];
    const P = Math.PI / 2;

    // ── outside: posts, plinth, belt and top band of steel around panes of lit frosted glass
    const flank = (x: number, turn: number, len: number): Mesher => k.at([x, 0, 0], [0, turn, 0], () => {
      // drawn facing +Z, `len` wide, wall surface at z = 0
      k.box('metal', [len, H, 0.03], [0, H / 2, -0.034], { r: 0, color: DARK });
      const post = 0.09;
      for (const s of [-1, 1]) k.box('metal', [post, H, 0.026], [s * (len / 2 - post / 2), H / 2, -0.013], { r: 0.004, color: STEEL, grain: 'y' });
      const inner = len - 2 * post;
      for (const [y0, y1] of [[0, 0.2], [1.0, 1.08], [sy - 0.02, H]]) k.box('metal', [inner, y1 - y0, 0.022], [0, (y0 + y1) / 2, -0.013], { r: 0.003, color: STEEL, grain: 'x' });
      const bars = Math.max(1, Math.round(inner / 0.5));
      for (const [y0, y1] of [[0.2, 1.0], [1.08, sy - 0.02]]) {
        for (let i = 1; i < bars; i++) k.box('metal', [0.016, y1 - y0, 0.014], [-inner / 2 + (inner * i) / bars, (y0 + y1) / 2, -0.012], { r: 0.003, color: STEEL, grain: 'y' });
        lantern(k, inner, y0, y1, -0.0185, H);
      }
      for (const s of [-1, 1]) for (const y of [0.1, 1.04, sy + 0.2]) k.screw([s * (len / 2 - post / 2), y, -0.0005], 0.008, 'metal', '#eef1f3');
    });
    flank(X + WALL, P, sz + WALL);
    flank(-X - WALL, -P, sz + WALL);
    k.at([0, 0, -F - WALL], [0, Math.PI, 0], () => flank(0, 0, sx + 2 * WALL));
    // roof with a machine box
    k.at([0, H, -WALL / 2], flat, () => k.prism('metal', rectPath(sx + 2 * WALL + 0.02, sz + WALL + 0.02, 0.012), 0, WALL, { edge: 0.006, color: DARK }));
    k.box('paint', [sx * 0.6, 0.16, sz * 0.5], [0, H + WALL + 0.08, -0.1], { r: 0.01, color: '#3a4249' });

    // ── portal: two posts and a lintel, folded back towards the opening, with a line of light in the fold
    const fz = F;
    for (const s of [-1, 1]) {
      const w = WALL + 0.012;
      k.box('metal', [w, H + 0.02, 0.03], [s * (X + w / 2), (H + 0.02) / 2, fz + 0.015], { r: 0.006, color: STEEL, grain: 'y' });
      k.box('metal', [0.02, sy, 0.02], [s * (X - 0.004), sy / 2, fz + 0.014], { r: 0.003, color: DARK, grain: 'y' });
      k.at([s * (X - 0.0143), sy / 2, fz + 0.016], [0, -s * P, 0], () => k.quad('glow', 0.009, sy - 0.03, [0, 0, 0], { color: hdr('#35d8c4', 2.6) }));
      k.quad('glow', 0.007, sy - 0.03, [s * (X - 0.004), sy / 2, fz + 0.0243], { color: hdr('#35d8c4', 2.6) });
    }
    k.box('metal', [sx, 0.03, 0.03], [0, H + 0.005, fz + 0.015], { r: 0.004, color: STEEL });
    k.box('metal', [sx, HEADER, 0.02], [0, sy + HEADER / 2, fz - 0.012], { r: 0, color: DARK });
    k.box('metal', [sx, 0.034, 0.036], [0, sy + 0.017, fz + 0.016], { r: 0.004, color: STEEL });
    k.quad('glow', sx - 0.05, 0.007, [0, sy + 0.017, fz + 0.0345], { color: hdr('#35d8c4', 2.6) });
    // sill with two running grooves for the leaves
    k.at([0, 0, fz - 0.03], flat, () => {
      k.prism('metal', rectPath(sx, 0.12), 0, 0.012, { edge: 0.002, color: STEEL, back: false });
      for (const y of [-0.004, 0.034]) k.quad('paint', sx - 0.02, 0.01, [0, y, 0.0123], { color: '#0d0f10' });
    });

    // ── cabin
    const D = sz - 0.1; // from the pocket of the leaves to the back wall
    const cz = -0.05;
    const wallIn = (pos: V3, turn: number, len: number, back: boolean): Mesher => k.at(pos, [0, turn, 0], () => {
      k.box('metal', [len, H, 0.02], [0, H / 2, -0.012], { r: 0, color: DARK, skip: 'nz' });
      // walnut panels up to the rail, a shadow gap, champagne metal above
      const n = Math.max(1, Math.round(len / 0.56));
      for (let i = 0; i < n; i++) {
        const w = len / n, x = -len / 2 + w * (i + 0.5);
        k.box('walnut', [w - 0.008, 0.7, 0.014], [x, 0.485, 0.004], { r: 0.003, color: '#d9b491', grain: 'y' });
        // calm lacquer: brushed metal this close to the lamp turns into noise; pale, because the car's own bounces tint it
        if (!back) k.box('paint', [w - 0.006, C - 1.0, 0.01], [x, 1.0 + (C - 1.0) / 2 - 0.012, 0.002], { r: 0.003, color: '#c6bdb0', grain: 'y' });
      }
      k.box('metal', [len, 0.12, 0.018], [0, 0.066, 0.004], { r: 0.003, color: '#8d959c' });
      k.box('brass', [len, 0.012, 0.018], [0, 0.846, 0.004], { r: 0.003, color: '#d9b069' });
      // hand rail
      const r = 0.019, hy = 0.92, hz = 0.062;
      k.tube('brass', [[-len / 2 + 0.05, hy, hz], [len / 2 - 0.05, hy, hz]], r, { seg: 14, straight: true, caps: true, color: '#e2bb78' });
      for (const s of [-1, 1]) k.tube('brass', [[s * (len / 2 - 0.16), hy - 0.03, 0.006], [s * (len / 2 - 0.16), hy - 0.034, 0.04], [s * (len / 2 - 0.16), hy - 0.012, hz]], 0.0085, { seg: 8, color: '#c99f58' });
    });
    wallIn([-X, 0, cz], P, D, false);
    wallIn([X, 0, cz], -P, D, false);
    wallIn([0, 0, -F], 0, sx, true);
    // bronze mirror on the back wall, two lines of warm light beside it
    k.at([0, 0, -F], null, () => {
      const mw = sx - 0.34, mh = C - 1.12;
      k.prism('chrome', rectPath(mw, mh, 0.006, 0, 1.04 + mh / 2), 0.002, 0.01, { edge: 0.003, color: '#8e6f55', back: false });
      for (const s of [-1, 1]) {
        k.box('metal', [0.034, mh + 0.03, 0.016], [s * (mw / 2 + 0.04), 1.04 + mh / 2, 0.006], { r: 0.003, color: '#9c8664', grain: 'y' });
        k.quad('glow', 0.013, mh, [s * (mw / 2 + 0.04), 1.04 + mh / 2, 0.0146], { color: hdr(WARM, 2.3) });
      }
    });
    // ceiling: a dark tray with a luminous sheet and a brass edge
    k.at([0, C, cz], [P, 0, 0], () => {
      k.prism('paint', rectPath(sx, D), -0.04, 0, { edge: 0, color: '#4c4036' });
      const lw = sx - 0.3, ld = D - 0.3;
      k.frame('brass', lw + 0.03, ld + 0.03, [[0, 0], [0, 0.012], [0.003, 0.015], [0.012, 0.015], [0.016, 0.008]], { r: 0.05, color: '#d9b069', bevel: 0.006 });
      k.sweep('glow', rectPath(lw, ld, 0.04), [[0, 0.007], [0.001, 0.007]], { front: true, color: hdr(WARM, 3.0) });
    });
    // floor: dark terrazzo in a brass border
    k.at([0, 0, cz], flat, () => {
      k.prism('terrazzo', rectPath(sx - 0.01, D), 0, 0.014, { edge: 0.002, color: '#6c665f', back: false });
      k.sweep('brass', rectPath(sx - 0.1, D - 0.1), [[0, 0.0138], [0.0005, 0.0152], [0.011, 0.0152], [0.0115, 0.0138]], { color: '#e0b974', bevel: 0.002 });
    });
    const led = new Mesher();
    led.at([0, 0.0152, cz], flat, () => {
      led.sweep('led', rectPath(sx - 0.2, D - 0.2, 0.02), [[0, 0], [0.024, 0]], {});
      for (const y of [-0.24, -0.05, 0.14]) led.sweep('led', polyPath([[-0.12, y], [0, y + 0.09], [0.12, y], [0.12, y + 0.045], [0, y + 0.135], [-0.12, y + 0.045]]), [[0, 0], [0.001, 0]], { front: true });
    });
    const pad = new THREE.Mesh(bin.add(led.geometry('led')!), this.padMat);
    g.add(pad);

    // ── car operating panel inside, call station on the right post
    k.at([X - 0.004, 1.32, cz + D / 2 - 0.2], [0, -P, 0], () => {
      k.prism('metal', rectPath(0.17, 0.5, 0.012), 0, 0.012, { edge: 0.003, color: '#dfe3e6', back: false, turn: true });
      k.prism('gloss', rectPath(0.12, 0.09, 0.005, 0, 0.18), 0.011, 0.014, { edge: 0.001, color: '#08090b', back: false });
      arrowUp(k, 0, 0.18, 0.0146, 0.05, hdr('#ffb43a', 3));
      for (let r = 0; r < 4; r++) for (const c of [-1, 1]) button(k, c * 0.035, 0.07 - r * 0.075, 0.012, 0.0165, r === 0 && c > 0 ? hdr('#35d8c4', 3.2) : hdr('#ffe2b0', 0.9));
    });
    k.at([X + WALL / 2 + 0.006, 1.18, fz + 0.03], null, () => {
      k.prism('metal', rectPath(0.086, 0.24, 0.01), 0, 0.008, { edge: 0.002, color: '#eef1f3', back: false, turn: true });
      arrowUp(k, 0, 0.066, 0.0085, 0.034, hdr('#ffb43a', 3));
      button(k, 0, -0.03, 0.008, 0.022, hdr('#35d8c4', 3.2));
    });

    // ── floor indicator (amber dot matrix) on the mirror
    const ic = canvas2d(DOTS_X * 12, DOTS_Y * 12);
    if (ic) {
      const tex = bin.add(new THREE.CanvasTexture(ic.canvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const w = 0.62, ih = (w * DOTS_Y) / DOTS_X, y = C - 0.24;
      k.at([0, y, -F + 0.01], null, () => k.frame('metal', w + 0.05, ih + 0.05, [[0, 0], [0, 0.012], [0.003, 0.015], [0.018, 0.015], [0.022, 0.011]], { r: 0.008, color: '#8a7456', bevel: 0.006, front: true }));
      const ind = new THREE.Mesh(bin.add(new THREE.PlaneGeometry(w, ih)), bin.add(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(2.6, 2.6, 2.6) })));
      ind.position.set(0, y, -F + 0.0216);
      g.add(ind);
      this.indicator = { canvas: ic.canvas, tex, frame: -1 };
      this.drawIndicator(0);
    }

    // ── the leaves: glass in a steel frame, resting in the side walls
    for (const side of [-1, 1]) {
      const m = new Mesher();
      const w = sx / 2, h = sy - 0.02, b = 0.07;
      m.at([0, h / 2 + 0.012, 0], null, () => {
        for (const s of [-1, 1]) m.box('metal', [b, h, LEAF], [s * (w / 2 - b / 2), 0, 0], { r: 0.003, color: STEEL, grain: 'y' });
        for (const [y0, y1] of [[-h / 2, -h / 2 + 0.24], [h / 2 - 0.1, h / 2]]) m.box('metal', [w - 2 * b, y1 - y0, LEAF - 0.002], [0, (y0 + y1) / 2, 0], { r: 0, color: STEEL, grain: 'x' });
        m.box('clear', [w - 2 * b, h - 0.34, 0.012], [0, 0.07, 0], { r: 0, color: '#33454a' });
        m.box('rubber', [0.012, h, 0.02], [-side * (w / 2 + 0.002), 0, 0], { r: 0.004, color: '#121416', grain: 'y' });
      });
      const node = new THREE.Group();
      node.position.z = F - LEAF_Z;
      node.userData.side = side; // moves: lit from the volume (lighting/receivers.ts)
      const leaf: Leaf = { node, side, parts: [], at: NaN };
      for (const p of m.parts()) {
        const mesh = new THREE.Mesh(bin.add(p.geometry), p.material ?? slotMaterial(p.slot));
        mesh.castShadow = p.cast;
        mesh.receiveShadow = true;
        node.add(mesh);
        const attr = p.geometry.getAttribute('position') as THREE.BufferAttribute;
        leaf.parts.push({ attr, x: Float32Array.from({ length: attr.count }, (_, i) => attr.getX(i)) });
      }
      g.add(node);
      this.leaves.push(leaf);
    }
    const [px, py, pz] = this.def.pos;
    return new StaticModel(ctx.root, k, placement([px, py, pz], yaw));
  }

  /** Move the leaves: 0 = in their pockets, 1 = shut. What does not fit into a pocket is folded at its far end. */
  private slide(f: number): void {
    const [sx] = this.size;
    for (const l of this.leaves) {
      const x = l.side * (sx / 2 + sx / 4 - 0.022 - f * (sx / 2 - 0.022));
      if (x === l.at) continue;
      l.at = x;
      l.node.position.x = x;
      const lim = sx / 2 + WALL - 0.045;
      for (const p of l.parts) {
        for (let i = 0; i < p.x.length; i++) p.attr.setX(i, clamp(p.x[i], -lim - x, lim - x));
        p.attr.needsUpdate = true;
      }
    }
  }

  /** Amber dot-matrix "▲ NEXT" with a scrolling arrow (frame = animation step). */
  private drawIndicator(frame: number): void {
    const ind = this.indicator;
    if (!ind || ind.frame === frame) return;
    ind.frame = frame;
    const c = ind.canvas.getContext('2d');
    if (!c) return;
    const W = ind.canvas.width, H = ind.canvas.height;
    const cw = W / DOTS_X, ch = H / DOTS_Y, r = Math.min(cw, ch) * 0.4;
    const shift = frame % 13;
    c.fillStyle = '#060403';
    c.fillRect(0, 0, W, H);
    for (let y = 0; y < DOTS_Y; y++) {
      for (let x = 0; x < DOTS_X; x++) {
        let on = false;
        if (x >= 1 && x <= 9) on = ARROW[(y - 1 + shift) % 13]?.[x - 1] === '#';
        else if (x >= 13 && y >= 3 && y < 12) {
          const i = Math.floor((x - 13) / 8.75), u = Math.floor((x - 13) - i * 8.75);
          on = NEXT[i]?.[y - 3]?.[u] === '#';
        }
        c.fillStyle = on ? '#ffa92e' : '#1a1005';
        c.beginPath();
        c.arc((x + 0.5) * cw, (y + 0.5) * ch, on ? r : r * 0.8, 0, Math.PI * 2);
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
    const sign = makeSign({ text: 'NEXT SPRINT', style: 'neon', tint: '#3df0cf', size: [Math.min(sx, 1.6) * 0.92, HEADER * 0.78] });
    sign.position.set(0, sy + 0.034 + (HEADER - 0.034) / 2, sz / 2 + 0.004);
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

  prime(): void {
    this.model.ensure();
    this.pits?.prime();
  }

  render(dt: number, time: number): void {
    const pulse = 0.78 + 0.22 * Math.sin(time * 2.4);
    this.padMat.color.copy(TEAL).multiplyScalar(PAD_HDR * pulse);
    this.drawIndicator(Math.floor(time * 4));
    this.pits?.render(time);
    if (!this.ctx.isComplete()) {
      if (this.closeT !== 0) {
        this.closeT = 0;
        this.slide(0);
      }
      return;
    }
    this.closeT = clamp(this.closeT + dt / 1.1, 0, 1);
    this.slide(easeInOutCubic(clamp((this.closeT - 0.25) / 0.75, 0, 1)));
  }

  dispose(): void {
    if (this.sign) disposeObject(this.sign, true);
    this.model.dispose();
    this.pits?.dispose();
  }
}

// ───────────────────────────── model helpers ─────────────────────────────

/** Lit frosted glass `w` wide between two heights: brightest near the lamp in the roof. */
function lantern(k: Mesher, w: number, y0: number, y1: number, z: number, H: number): void {
  const rows = Math.max(2, Math.round((y1 - y0) / 0.2));
  const g = new THREE.PlaneGeometry(w, y1 - y0, 6, rows).translate(0, (y0 + y1) / 2, z);
  const P = g.getAttribute('position');
  k.add('glow', g, {
    colors: (i) => {
      const y = P.getY(i) / H, x = (P.getX(i) / w) * 2;
      return hdr(WARM, (0.26 + 1.05 * y ** 1.6) * (1 - 0.35 * x * x));
    },
  });
  g.dispose();
}

function arrowUp(k: Mesher, x: number, y: number, z: number, s: number, color: V3): void {
  const h = s / 2;
  k.sweep('glow', polyPath([[x, y + h], [x - h * 0.9, y - h * 0.05], [x - h * 0.34, y - h * 0.05], [x - h * 0.34, y - h], [x + h * 0.34, y - h], [x + h * 0.34, y - h * 0.05], [x + h * 0.9, y - h * 0.05]]), [[0, z], [0.0002, z]], { front: true, color });
}

/** Push button with a lit ring. */
function button(k: Mesher, x: number, y: number, z: number, r: number, light: V3): void {
  k.at([x, y, z], null, () => {
    k.lathe('metal', [[r, 0], [r, 0.003], [r * 0.93, 0.0045], [r * 0.86, 0.0045]], { seg: 18, color: '#f1f3f5', bevel: 0.003 });
    k.sweep('glow', circlePath(r * 0.86, 18), [[0, 0.0036], [r * 0.2, 0.0036]], { color: light });
    k.lathe('metal', [[r * 0.66, 0.003], [r * 0.66, 0.006], [r * 0.55, 0.0072], [0, 0.0066]], { seg: 18, color: '#d5dade', bevel: 0.0045 });
  });
}
