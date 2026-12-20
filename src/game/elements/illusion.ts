/**
 * Anamorphic illusion. The reward prop is cut into pyramid-shaped pieces whose apex is the
 * viewpoint (four clipping planes through the eye per piece) and each piece is scaled about the
 * viewpoint by a random factor. Planes through the viewpoint are invariant under that scaling, so
 * from the viewpoint every piece lines up perfectly; from anywhere else it's scattered nonsense.
 * Stand on the eye marker, look at it for a moment, and it snaps together into a real prop.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { buildPropMesh } from '../../art';
import { tx } from '../../i18n';
import type { IllusionDef } from '../../types';
import { DEG, clamp, easeInOutCubic, forwardFromYawPitch, hashString, seededRandom, smoothstep } from '../util';
import { Phase, type ElementCtx, type GameElement } from './types';

const HOLD_TIME = 0.3;
const ASSEMBLE_TIME = 0.4;

interface Fragment {
  group: THREE.Group;
  factor: number;
  phase: number;
  speed: number;
  materials: THREE.Material[];
}

export class IllusionElement implements GameElement {
  readonly phase = Phase.Produce;
  readonly def: IllusionDef;
  solved = false;
  private readonly ctx: ElementCtx;
  private readonly V: THREE.Vector3;
  private readonly C: THREE.Vector3;
  private readonly tolDist: number;
  private readonly tolCos: number;
  private readonly fragments: Fragment[] = [];
  private readonly root = new THREE.Group();
  private readonly decal: THREE.Mesh;
  private readonly decalMat: THREE.MeshBasicMaterial;
  private lookTimer = 0;
  /** -1 = not started; 0..1 assembling. */
  private assemble = -1;
  private readonly fwd = new THREE.Vector3();
  private readonly toC = new THREE.Vector3();
  private readonly eyeV = new THREE.Vector3();
  private decalFade = 1;

  constructor(ctx: ElementCtx, def: IllusionDef) {
    this.ctx = ctx;
    this.def = def;
    if (def.signal) ctx.signals.declare(def.signal);
    this.V = new THREE.Vector3(...def.viewpoint);
    this.C = new THREE.Vector3(...def.reward.pos);
    const tol = def.tolerance ?? { dist: 0.45, angleDeg: 7 };
    this.tolDist = tol.dist;
    this.tolCos = Math.cos(tol.angleDeg * DEG);
    this.root.name = `illusion:${def.id}`;
    ctx.root.add(this.root);
    this.buildFragments();

    // Floor "eye" marker under the viewpoint.
    const tex = ctx.bin.add(makeEyeTexture());
    this.decalMat = ctx.bin.add(new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const decalGeo = ctx.bin.add(new THREE.CircleGeometry(0.42, 40));
    this.decal = new THREE.Mesh(decalGeo, this.decalMat);
    this.decal.rotation.x = -Math.PI / 2;
    this.decal.position.set(this.V.x, this.V.y - CONFIG.EYE_HEIGHT + 0.004, this.V.z);
    this.decal.renderOrder = 2;
    ctx.root.add(this.decal);
  }

  private buildFragments(): void {
    const def = this.def;
    const reward = def.reward;
    const scale = reward.scale ?? 1;
    const source = buildPropMesh(reward.kind, reward.label != null ? tx(reward.label) : undefined);
    source.position.copy(this.C);
    source.rotation.set(0, (reward.rotY ?? 0) * DEG, 0);
    source.scale.setScalar(scale);
    source.updateMatrixWorld(true);

    // View basis looking from V to C (camera convention: -Z forward).
    const look = new THREE.Matrix4().lookAt(this.V, this.C, new THREE.Vector3(0, 1, 0));
    const inv = look.clone().transpose(); // pure rotation ⇒ inverse = transpose
    // Screen-space (tangent) bounds of the reward from V.
    const box = new THREE.Box3().setFromObject(source, true);
    const p = new THREE.Vector3();
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      p.sub(this.V).applyMatrix4(inv);
      const depth = Math.max(1e-3, -p.z);
      const u = p.x / depth, v = p.y / depth;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const padU = (u1 - u0) * 0.08, padV = (v1 - v0) * 0.08;
    u0 -= padU; u1 += padU; v0 -= padV; v1 += padV;

    const rand = seededRandom(hashString(def.id));
    const pieces = Math.max(2, Math.round(def.pieces ?? 24));
    const aspect = (u1 - u0) / Math.max(1e-6, v1 - v0);
    const cols = clamp(Math.round(Math.sqrt(pieces * aspect)), 1, pieces);
    const [s0, s1] = def.scatter ?? [0.45, 1.9];

    const colEdges = jitteredSplits(u0, u1, cols, rand);
    let made = 0;
    for (let c = 0; c < cols; c++) {
      const rows = Math.max(1, Math.round((pieces - made) / (cols - c)));
      made += rows;
      const rowEdges = jitteredSplits(v0, v1, rows, rand);
      for (let r = 0; r < rows; r++) {
        // Cells overlap by a hair so no background pixel slips through the shared cut planes
        // (overlapping parts project to the same pixels from the viewpoint anyway).
        const eu = (colEdges[c + 1] - colEdges[c]) * 0.015;
        const ev = (rowEdges[r + 1] - rowEdges[r]) * 0.015;
        const planes = pyramidPlanes(this.V, look, colEdges[c] - eu, colEdges[c + 1] + eu, rowEdges[r] - ev, rowEdges[r + 1] + ev);
        // Alternate near/far so neighbours visibly separate.
        const t = rand();
        const factor = (c + r) % 2 === 0 ? s0 + (s1 - s0) * (0.55 + 0.45 * t) : s0 + (s1 - s0) * 0.45 * t;
        this.fragments.push(this.makeFragment(source, planes, factor, rand));
      }
    }
  }

  private makeFragment(source: THREE.Object3D, planes: THREE.Plane[], factor: number, rand: () => number): Fragment {
    const clone = source.clone(true);
    const materials: THREE.Material[] = [];
    clone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material;
      const cloneMat = (m: THREE.Material): THREE.Material => {
        const cm = m.clone();
        delete cm.userData.shared; // Material.copy copies userData: this clone is ours to dispose
        cm.clippingPlanes = planes;
        cm.clipShadows = true;
        cm.side = THREE.DoubleSide;
        const std = cm as THREE.MeshStandardMaterial;
        if (std.emissive) {
          std.emissive = new THREE.Color('#2f7dff');
          std.emissiveIntensity = 0.12;
        }
        materials.push(this.ctx.bin.add(cm));
        return cm;
      };
      mesh.material = Array.isArray(src) ? src.map(cloneMat) : cloneMat(src);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    });
    const group = new THREE.Group();
    group.add(clone);
    this.root.add(group);
    const frag: Fragment = { group, factor, phase: rand() * Math.PI * 2, speed: 0.6 + rand() * 0.8, materials };
    this.applyFactor(frag, factor);
    return frag;
  }

  /** Scale a fragment about the viewpoint V: p ↦ V + f (p − V). */
  private applyFactor(frag: Fragment, f: number): void {
    frag.group.scale.setScalar(f);
    frag.group.position.copy(this.V).multiplyScalar(1 - f);
  }

  update(dt: number): void {
    if (this.solved) {
      if (this.def.signal) this.ctx.signals.set(this.def.signal, true);
      return;
    }
    if (this.assemble >= 0) {
      this.assemble = Math.min(1, this.assemble + dt / ASSEMBLE_TIME);
      if (this.assemble >= 1) this.finish();
      return;
    }
    const pl = this.ctx.player;
    const eye = pl.eye(this.eyeV);
    const near = eye.distanceTo(this.V) <= this.tolDist;
    let aligned = false;
    if (near) {
      forwardFromYawPitch(pl.yaw, pl.pitch, this.fwd);
      const to = this.toC.copy(this.C).sub(eye).normalize();
      aligned = this.fwd.dot(to) >= this.tolCos;
    }
    this.lookTimer = aligned ? this.lookTimer + dt : 0;
    if (this.lookTimer >= HOLD_TIME) {
      this.assemble = 0;
      this.ctx.audio.play('illusionSolve');
    }
    if (this.def.signal) this.ctx.signals.set(this.def.signal, false);
  }

  private finish(): void {
    this.solved = true;
    this.ctx.props.add(this.def.reward);
    for (const f of this.fragments) this.root.remove(f.group);
    this.fragments.length = 0;
    if (this.def.signal) this.ctx.signals.set(this.def.signal, true);
  }

  render(dt: number, time: number): void {
    if (this.solved) {
      this.decalFade = Math.max(0, this.decalFade - dt * 1.5);
      this.decalMat.opacity = this.decalFade;
      this.decal.visible = this.decalFade > 0;
      return;
    }
    const eye = this.ctx.player.eye(this.eyeV);
    // Fragments drift slightly — but settle as the player approaches the viewpoint.
    const bob = smoothstep(this.tolDist * 1.2, this.tolDist * 4, eye.distanceTo(this.V));
    const a = this.assemble >= 0 ? easeInOutCubic(this.assemble) : 0;
    for (const f of this.fragments) {
      const wobble = 1 + 0.02 * bob * Math.sin(time * f.speed + f.phase);
      const base = f.factor * wobble;
      this.applyFactor(f, base + (1 - base) * a);
      if (a > 0) {
        for (const m of f.materials) {
          const std = m as THREE.MeshStandardMaterial;
          if (std.emissive) std.emissiveIntensity = 0.12 * (1 - a);
        }
      }
    }
    this.decalMat.opacity = 0.75 + 0.25 * Math.sin(time * 2.2);
  }
}

/** n slices of [a,b] with interior edges jittered by up to ±30 % of a cell. */
function jitteredSplits(a: number, b: number, n: number, rand: () => number): number[] {
  const out = [a];
  const step = (b - a) / n;
  for (let i = 1; i < n; i++) out.push(a + step * (i + (rand() - 0.5) * 0.6));
  out.push(b);
  return out;
}

/**
 * The 4 world-space planes bounding the view pyramid (apex V) through the tangent-space cell
 * [ua,ub]×[va,vb]. A point p is inside iff all planes report distance ≥ 0.
 */
function pyramidPlanes(V: THREE.Vector3, look: THREE.Matrix4, ua: number, ub: number, va: number, vb: number): THREE.Plane[] {
  const ns = [
    new THREE.Vector3(1, 0, ua),   // u ≥ ua :  x + ua·z ≥ 0  (camera space, z < 0 in front)
    new THREE.Vector3(-1, 0, -ub), // u ≤ ub
    new THREE.Vector3(0, 1, va),   // v ≥ va
    new THREE.Vector3(0, -1, -vb), // v ≤ vb
  ];
  return ns.map((n) => {
    const nw = n.normalize().applyMatrix4(look); // rotation only (look has no translation)
    nw.normalize();
    return new THREE.Plane(nw, -nw.dot(V));
  });
}

function makeEyeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.translate(128, 128);
  g.strokeStyle = 'rgba(120, 200, 255, 0.95)';
  g.fillStyle = 'rgba(120, 200, 255, 0.18)';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(0, 0, 118, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  // eye outline
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(-86, 0);
  g.quadraticCurveTo(0, -78, 86, 0);
  g.quadraticCurveTo(0, 78, -86, 0);
  g.closePath();
  g.stroke();
  g.fillStyle = 'rgba(160, 220, 255, 1)';
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
