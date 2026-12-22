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
import { canvas2d, makeGlowSprite, qualityLevel } from '../../art/geom';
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
  private whole: THREE.Object3D | null = null;
  private readonly decal: THREE.Mesh;
  private readonly decalMat: THREE.MeshBasicMaterial;
  private lookTimer = 0;
  /** -1 = not started; 0..1 assembling. */
  private assemble = -1;
  private readonly fwd = new THREE.Vector3();
  private readonly toC = new THREE.Vector3();
  private readonly eyeV = new THREE.Vector3();
  private decalFade = 1;
  /** Shared by every fragment material (glint strength, time, assemble flash). */
  private readonly fx = { uGlint: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } };
  private readonly quality: number;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private ring: THREE.Mesh | null = null;
  private column: THREE.Mesh | null = null;
  private columnMat: THREE.ShaderMaterial | null = null;
  private burst: THREE.Sprite | null = null;
  private burstT = -1;
  private glint = 0;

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
    this.quality = qualityLevel();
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
    const floorY = this.V.y - CONFIG.EYE_HEIGHT;
    if (this.quality >= 1) {
      // expanding pulse ring around the marker
      const ringTex = makeRingTexture();
      if (ringTex) ctx.bin.add(ringTex);
      this.ringMat = ctx.bin.add(new THREE.MeshBasicMaterial({
        map: ringTex, color: new THREE.Color('#7cc8ff').multiplyScalar(1.6), transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }));
      this.ring = new THREE.Mesh(ctx.bin.add(new THREE.PlaneGeometry(1, 1)), this.ringMat);
      this.ring.rotation.x = -Math.PI / 2;
      this.ring.position.set(this.V.x, floorY + 0.006, this.V.z);
      this.ring.renderOrder = 3;
      ctx.root.add(this.ring);
      // faint light column above the marker (fades out as you approach, so it never fogs the view)
      this.columnMat = ctx.bin.add(new THREE.ShaderMaterial({
        vertexShader: COLUMN_VERT,
        fragmentShader: COLUMN_FRAG,
        uniforms: { uColor: { value: new THREE.Color('#7cc8ff').multiplyScalar(1.4) }, uTime: { value: 0 }, uFade: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }));
      const colGeo = ctx.bin.add(new THREE.CylinderGeometry(0.36, 0.42, 2.4, 32, 1, true));
      colGeo.translate(0, 1.2, 0);
      this.column = new THREE.Mesh(colGeo, this.columnMat);
      this.column.position.set(this.V.x, floorY, this.V.z);
      this.column.renderOrder = 7;
      ctx.root.add(this.column);
    }
    const burst = makeGlowSprite('#bfe6ff', 1, 3, 1);
    if (burst) {
      ctx.bin.add(burst.material);
      burst.visible = false;
      burst.position.copy(this.C);
      ctx.root.add(burst);
      this.burst = burst;
    }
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
    // Never drawn: the whole prop waits here so that its shaders are compiled with the rest of the level
    // and not in the middle of the reveal.
    source.visible = false;
    source.traverse((o) => { o.castShadow = false; });
    this.root.add(source);
    this.whole = source;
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
          if (this.quality >= 1) this.addGlint(std);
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

  /**
   * Hologram-style glint on a fragment material: a cyan fresnel rim + a sweeping highlight that
   * intensify near alignment, glowing cut faces (back faces seen through the clipping cuts) and a
   * bright flash while the pieces assemble.
   */
  private addGlint(m: THREE.MeshStandardMaterial): void {
    const fx = this.fx;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGlint = fx.uGlint;
      shader.uniforms.uIllTime = fx.uTime;
      shader.uniforms.uFlash = fx.uFlash;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uGlint;\nuniform float uIllTime;\nuniform float uFlash;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 vdir = normalize(vViewPosition);
          float rim = pow(1.0 - clamp(abs(dot(normalize(vNormal), vdir)), 0.0, 1.0), 3.0);
          float sweep = smoothstep(0.92, 1.0, sin(vViewPosition.y * 5.0 + vViewPosition.x * 3.0 - uIllTime * 2.6));
          vec3 holo = vec3(0.2, 0.62, 1.0);
          totalEmissiveRadiance += holo * (rim * (0.08 + 0.7 * uGlint) + sweep * 0.4 * uGlint);
          if (!gl_FrontFacing) totalEmissiveRadiance = totalEmissiveRadiance * 0.3 + holo * (0.22 + 0.5 * uGlint);
          totalEmissiveRadiance += vec3(0.3, 0.65, 1.0) * uFlash * 0.6;
        }`);
    };
    m.customProgramCacheKey = () => 'illusion-glint';
    m.needsUpdate = true;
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
    this.burstT = 0;
    this.ctx.props.add(this.def.reward);
    for (const f of this.fragments) this.root.remove(f.group);
    this.fragments.length = 0;
    if (this.whole) this.root.remove(this.whole);
    if (this.def.signal) this.ctx.signals.set(this.def.signal, true);
  }

  render(dt: number, time: number): void {
    this.fx.uTime.value = time;
    if (this.burst && this.burstT >= 0) {
      // assemble burst: a quick bloom-y flash where the real prop appears
      this.burstT += dt;
      const k = this.burstT / 0.7;
      const size = 1.2 * (this.def.reward.scale ?? 1);
      this.burst.visible = k < 1;
      this.burst.scale.setScalar(size * (0.6 + 1.8 * k));
      (this.burst.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - k) ** 2;
      if (k >= 1) this.burstT = -1;
    }
    if (this.solved) {
      this.decalFade = Math.max(0, this.decalFade - dt * 1.5);
      this.decalMat.opacity = this.decalFade;
      this.decal.visible = this.decalFade > 0;
      if (this.ring) this.ring.visible = false;
      if (this.columnMat && this.column) {
        this.columnMat.uniforms.uFade.value *= Math.max(0, 1 - dt * 2);
        this.column.visible = this.columnMat.uniforms.uFade.value > 0.01;
      }
      return;
    }
    const eye = this.ctx.player.eye(this.eyeV);
    const dist = eye.distanceTo(this.V);
    // Fragments drift slightly — but settle as the player approaches the viewpoint.
    const bob = smoothstep(this.tolDist * 1.2, this.tolDist * 4, dist);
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
    // glint: grows as the eye nears the viewpoint and the view lines up with the reward
    forwardFromYawPitch(this.ctx.player.yaw, this.ctx.player.pitch, this.fwd);
    const align = this.fwd.dot(this.toC.copy(this.C).sub(eye).normalize());
    const near = 1 - smoothstep(this.tolDist, this.tolDist * 6, dist);
    const target = near * (0.35 + 0.65 * smoothstep(Math.cos(30 * DEG), this.tolCos, align));
    this.glint += (target - this.glint) * clamp(dt * 6, 0, 1);
    this.fx.uGlint.value = this.glint + 0.06 * Math.sin(time * 3.1);
    this.fx.uFlash.value = this.assemble >= 0 ? Math.sin(Math.PI * Math.min(1, this.assemble * 1.15)) : 0;
    this.decalMat.opacity = 0.75 + 0.25 * Math.sin(time * 2.2);
    if (this.ring && this.ringMat) {
      const k = (time * 0.45) % 1;
      this.ring.scale.setScalar(0.9 + k * 1.6);
      this.ringMat.opacity = (1 - k) * 0.8;
    }
    if (this.columnMat) {
      this.columnMat.uniforms.uTime.value = time;
      this.columnMat.uniforms.uFade.value = smoothstep(0.9, 3.5, Math.hypot(eye.x - this.V.x, eye.z - this.V.z));
    }
  }
}

const COLUMN_VERT = /* glsl */ `
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  vH = position.y / 2.4;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const COLUMN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uFade;
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = abs(dot(normalize(vN), normalize(vV)));
  float body = pow(f, 1.5) * pow(1.0 - vH, 2.2);
  float rise = 0.75 + 0.25 * sin(vH * 18.0 - uTime * 3.0);
  float a = body * rise * 0.32 * uFade;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Soft ring (for the pulse around the eye marker). */
function makeRingTexture(): THREE.CanvasTexture | null {
  const c = canvas2d(128, 128);
  if (!c) return null;
  const g = c.ctx.createRadialGradient(64, 64, 40, 64, 64, 63);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.ctx.fillStyle = g;
  c.ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c.canvas);
  t.colorSpace = THREE.NoColorSpace;
  return t;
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
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (!g) return t;
  g.clearRect(0, 0, 512, 512);
  g.translate(256, 256);
  const blue = 'rgba(130, 205, 255, 1)';
  // soft disc + outer ring with tick marks (a "viewpoint" sight)
  const disc = g.createRadialGradient(0, 0, 40, 0, 0, 250);
  disc.addColorStop(0, 'rgba(120,200,255,0.28)');
  disc.addColorStop(0.85, 'rgba(120,200,255,0.12)');
  disc.addColorStop(1, 'rgba(120,200,255,0)');
  g.fillStyle = disc;
  g.beginPath();
  g.arc(0, 0, 250, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = blue;
  g.shadowColor = blue;
  g.shadowBlur = 14;
  g.lineWidth = 10;
  g.beginPath();
  g.arc(0, 0, 226, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 5;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = i % 6 === 0 ? 168 : 196;
    g.beginPath();
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    g.lineTo(Math.cos(a) * 214, Math.sin(a) * 214);
    g.stroke();
  }
  // eye outline + iris + pupil + catch-light
  g.lineWidth = 16;
  g.beginPath();
  g.moveTo(-150, 0);
  g.quadraticCurveTo(0, -140, 150, 0);
  g.quadraticCurveTo(0, 140, -150, 0);
  g.closePath();
  g.stroke();
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(150, 215, 255, 0.95)';
  g.beginPath();
  g.arc(0, 0, 54, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(20, 60, 100, 0.9)';
  g.beginPath();
  g.arc(0, 0, 24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.arc(16, -16, 9, 0, Math.PI * 2);
  g.fill();
  return t;
}
