/**
 * Anamorphic illusion. The reward prop is cut into pyramid-shaped pieces whose apex is the
 * viewpoint (four clipping planes through the eye per piece) and each piece is scaled about the
 * viewpoint by a random factor. Planes through the viewpoint are invariant under that scaling, so
 * from the viewpoint every piece lines up perfectly; from anywhere else it's scattered nonsense.
 * Stand on the eye marker, look at it for a moment, and it snaps together into a real prop.
 *
 * Look: the viewpoint is a metal and glass inlay in the floor with an eye of light in it, throwing a slowly turning
 * iris of light on the floor and a soft shaft into the air. The pieces are shards of the real prop with
 * glowing cut edges (which go out as the view lines up, so nothing betrays the seams). Solving locks them one after
 * the other, from the middle outwards: each snaps home with a line of light round its cut, sparks are drawn in, and when
 * the last one sits a short clean flash runs over the whole thing and across the floor.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { buildPropMesh } from '../../art';
import { prng, qualityLevel } from '../../art/geom';
import { tx } from '../../i18n';
import { liveLamp } from '../../render/gbuffer';
import { addsLight, multipliesLight } from '../../render/tonemap';
import type { IllusionDef } from '../../types';
import { PROP_CATALOG } from '../../catalog';
import { halfExtentY } from '../physics';
import { DEG, clamp, easeInOutCubic, forwardFromYawPitch, hashString, quatFromYaw, seededRandom, smoothstep } from '../util';
import { circlePath, Mesher, polyPath, type V2 } from './kit';
import { placement, StaticModel } from './look';
import { Phase, type ElementCtx, type GameElement } from './types';

const HOLD_TIME = 0.3;
const ASSEMBLE_TIME = 0.4;
/** Seconds the flash takes to die away. */
const FLASH_TIME = 0.62;
/** Share of the assembly that one piece needs to snap home. */
const SNAP = 0.42;
const BLUE = new THREE.Color('#58b4ff');
const _p = new THREE.Vector3();

interface Fragment {
  group: THREE.Group;
  factor: number;
  phase: number;
  speed: number;
  materials: THREE.Material[];
  /** When it starts to move (share of the assembly), and the light in its cuts while it locks (0‥1). */
  start: number;
  lock: { value: number };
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
  private lookTimer = 0;
  /** -1 = not started; 0..1 assembling. */
  private assemble = -1;
  private readonly fwd = new THREE.Vector3();
  private readonly toC = new THREE.Vector3();
  private readonly eyeV = new THREE.Vector3();
  /** Marker brightness: 1 while there is something to solve, fades out afterwards. */
  private lit = 1;
  /** Shared by every fragment material (glint strength, time, light in the seams). */
  private readonly fx = { uGlint: { value: 0 }, uTime: { value: 0 }, uSeam: { value: 1 } };
  private readonly quality: number;
  private readonly marker: StaticModel;
  private readonly eyeMat: THREE.MeshBasicMaterial;
  private readonly iris: THREE.ShaderMaterial;
  private readonly irisMesh: THREE.Mesh;
  private readonly shaft: THREE.ShaderMaterial;
  private readonly shaftMesh: THREE.Mesh;
  private readonly flash: THREE.ShaderMaterial;
  private readonly flashMesh: THREE.Mesh;
  private readonly shock: THREE.ShaderMaterial;
  private readonly shockMesh: THREE.Mesh;
  private readonly sparks: THREE.ShaderMaterial;
  private readonly sparkPts: THREE.Points;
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

    const bin = ctx.bin;
    const floorY = this.V.y - CONFIG.EYE_HEIGHT;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(bin.add(g), m);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    };
    const glsl = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, multiply = false): THREE.ShaderMaterial =>
      bin.add((multiply ? multipliesLight : addsLight)(new THREE.ShaderMaterial({
        vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
        polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8, // no slope factor: seen edge-on it would come through walls
      })));

    // ── the marker
    const still = new Mesher();
    const eye = new Mesher();
    still.at([0, 0, 0], [-Math.PI / 2, 0, 0], () => inlay(still));
    eye.at([this.V.x, floorY, this.V.z], [-Math.PI / 2, 0, 0], () => eyeOfLight(eye));
    this.marker = new StaticModel(ctx.root, still, placement([this.V.x, floorY, this.V.z]));
    this.eyeMat = bin.add(liveLamp(new THREE.MeshBasicMaterial({ vertexColors: true })));
    add(eye.geometry('eye')!, this.eyeMat, 0);
    const floor = (w: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2).translate(x, y + 0.0065, z);
    this.iris = glsl(FLOOR_VERT, IRIS_FRAG, { uColor: { value: BLUE.clone() }, uTime: { value: 0 }, uLit: { value: 1 } }, true);
    this.irisMesh = add(floor(3.4, this.V.x, floorY, this.V.z), this.iris, 3);
    this.shaft = glsl(SHAFT_VERT, SHAFT_FRAG, { uFoot: { value: new THREE.Vector3(this.V.x, floorY, this.V.z) }, uColor: { value: BLUE.clone() }, uTime: { value: 0 }, uFade: { value: 1 } });
    this.shaftMesh = add(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), this.shaft, 7);

    // ── the solve: a flash that is a light, not a disc (it fades towards the floor instead of being cut by it)
    const r = def.reward;
    const scale = r.scale ?? 1;
    const spec = PROP_CATALOG[r.kind].collider;
    const foot = this.C.y - halfExtentY(spec, scale, quatFromYaw((r.rotY ?? 0) * DEG, { x: 0, y: 0, z: 0, w: 1 }));
    const size = scale * (spec.shape === 'box' ? Math.hypot(spec.half[0], spec.half[1], spec.half[2]) : spec.shape === 'ball' ? spec.radius : Math.hypot(spec.radius, spec.halfHeight));
    const T = { value: 0 };
    this.flash = glsl(FLASH_VERT, FLASH_FRAG, { uAt: { value: this.C }, uSize: { value: size }, uFloor: { value: foot }, uT: T });
    this.flashMesh = add(new THREE.PlaneGeometry(2, 2), this.flash, 8);
    this.shock = glsl(FLOOR_VERT, SHOCK_FRAG, { uSize: { value: size }, uT: T }, true);
    this.shockMesh = add(floor(size * 9, this.C.x, foot, this.C.z), this.shock, 3);
    const n = 70;
    const rnd = prng(hashString(def.id) ^ 0x51);
    const seed = new Float32Array(n * 4);
    const start = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      seed.set([rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1, rnd()], i * 4);
      // from one of the pieces, where it hangs now
      const f = this.fragments[Math.floor(rnd() * this.fragments.length)];
      _p.copy(this.C).addScaledVector(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), size).sub(this.V).multiplyScalar(f ? f.factor : 1).add(this.V);
      start.set([_p.x, _p.y, _p.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(start, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.sparks = glsl(MOTE_VERT, MOTE_FRAG, { uAt: { value: this.C }, uSize: { value: size }, uFloor: { value: foot }, uIn: { value: 0 }, uOut: { value: 0 } });
    this.sparkPts = new THREE.Points(bin.add(g), this.sparks);
    this.sparkPts.frustumCulled = false;
    this.sparkPts.renderOrder = 8;
    this.root.add(this.sparkPts);
    // hidden, not absent: their shaders compile with the level
    for (const o of [this.flashMesh, this.shockMesh, this.sparkPts]) o.visible = false;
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
        const f = this.makeFragment(source, planes, factor, rand);
        const mu = (colEdges[c] + colEdges[c + 1] - u0 - u1) / (u1 - u0), mv = (rowEdges[r] + rowEdges[r + 1] - v0 - v1) / (v1 - v0);
        f.start = clamp(Math.hypot(mu, mv) / 1.3 + 0.12 * Math.sin(f.phase), 0, 1) * (1 - SNAP);
        this.fragments.push(f);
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
    const lock = { value: 0 };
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
          std.emissiveIntensity = 0.03;
          if (this.quality >= 1) this.addGlint(std, lock);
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
    const frag: Fragment = { group, factor, phase: rand() * Math.PI * 2, speed: 0.6 + rand() * 0.8, materials, start: 0, lock };
    this.applyFactor(frag, factor);
    return frag;
  }

  /** Scale a fragment about the viewpoint V: p ↦ V + f (p − V). */
  private applyFactor(frag: Fragment, f: number): void {
    frag.group.scale.setScalar(f);
    frag.group.position.copy(this.V).multiplyScalar(1 - f);
  }

  /**
   * Fragment material: the prop's own surface plus light in the cuts. The cutting planes are the piece's clipping
   * planes, so their distance in the shader gives a thin glowing edge without any geometry; seen from
   * behind (into the hollow piece) there is a glowing core. `uSeam` puts all of it out when the eye is on the
   * spot, `uLock` is the line of light round a piece while it snaps home (each has its own).
   */
  private addGlint(m: THREE.MeshStandardMaterial, lock: { value: number }): void {
    const fx = this.fx;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uGlint = fx.uGlint;
      shader.uniforms.uIllTime = fx.uTime;
      shader.uniforms.uLock = lock;
      shader.uniforms.uSeam = fx.uSeam;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uGlint;\nuniform float uIllTime;\nuniform float uLock;\nuniform float uSeam;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          const vec3 holo = vec3( 0.10, 0.42, 1.0 );
          float cut = 1e3;
          #if NUM_CLIPPING_PLANES > 0
            for ( int i = 0; i < NUM_CLIPPING_PLANES; i ++ ) cut = min( cut, clippingPlanes[ i ].w - dot( vClipPosition, clippingPlanes[ i ].xyz ) );
          #endif
          float px = length( fwidth( vClipPosition ) );
          float w = max( 0.0022, px * 0.9 );
          float edge = exp( - cut * cut / ( w * w ) );
          float bleed = exp( - cut / 0.028 );
          float run = 0.75 + 0.25 * sin( dot( vClipPosition, vec3( 23.0, 31.0, 17.0 ) ) - uIllTime * 3.0 );
          totalEmissiveRadiance += holo * ( edge * 5.0 * run + bleed * 0.55 ) * uSeam;
          totalEmissiveRadiance += vec3( 0.35, 0.8, 1.0 ) * edge * 1.6 * uSeam;
          float rim = pow( 1.0 - clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
          totalEmissiveRadiance += holo * rim * ( 0.10 + 0.5 * uGlint ) * uSeam;
          if ( ! gl_FrontFacing ) {
            // the hollow inside: dark glass with light standing in it
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.03, 0.07, 0.14 ), 0.85 * uSeam );
            totalEmissiveRadiance += holo * ( 0.10 + 0.22 * bleed ) * uSeam;
          }
          // snapping home: one line along the cut, never wider than a few pixels, so the print stays readable
          float fine = exp( - cut * cut / ( px * px * 0.3 + 4e-7 ) );
          totalEmissiveRadiance += ( vec3( 0.5, 0.84, 1.0 ) * fine * 2.6 + holo * exp( - cut / ( 0.01 + px * 1.5 ) ) * 0.3 ) * uLock;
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
    this.marker.ensure();
    this.fx.uTime.value = time;
    this.iris.uniforms.uTime.value = time;
    this.shaft.uniforms.uTime.value = time;
    if (this.burstT >= 0) {
      this.burstT += dt / FLASH_TIME;
      if (this.burstT >= 1) this.burstT = -1;
    }
    const bursting = this.burstT >= 0;
    // the flash starts just before the pieces meet
    const T = bursting ? this.burstT : 0;
    this.flash.uniforms.uT.value = T;
    this.flashMesh.visible = this.shockMesh.visible = bursting;
    this.sparkPts.visible = bursting || this.assemble >= 0 && !this.solved;
    this.sparks.uniforms.uOut.value = T;
    this.sparks.uniforms.uIn.value = clamp(this.assemble, 0, 1);

    const eye = this.ctx.player.eye(this.eyeV);
    if (this.solved) {
      this.lit = Math.max(0, this.lit - dt * 0.9);
      this.light(eye, time);
      return;
    }
    const dist = eye.distanceTo(this.V);
    // Fragments drift slightly — but settle as the player approaches the viewpoint.
    const bob = smoothstep(this.tolDist * 1.2, this.tolDist * 4, dist);
    const A = this.assemble;
    for (const f of this.fragments) {
      const wobble = 1 + 0.02 * bob * Math.sin(time * f.speed + f.phase);
      const base = f.factor * wobble;
      // pulled in ever faster, stopped hard: no easing at the end, that is what makes it a click
      const t = A >= 0 ? clamp((A - f.start) / SNAP, 0, 1) : 0;
      this.applyFactor(f, base + (1 - base) * t * t * t);
      f.lock.value = t >= 1 ? Math.exp(-(A - f.start - SNAP) * 11) : t * t * 0.35;
    }
    const a = A >= 0 ? easeInOutCubic(A) : 0;
    // glint: grows as the eye nears the viewpoint and the view lines up with the reward
    forwardFromYawPitch(this.ctx.player.yaw, this.ctx.player.pitch, this.fwd);
    const align = this.fwd.dot(this.toC.copy(this.C).sub(eye).normalize());
    const near = 1 - smoothstep(this.tolDist, this.tolDist * 6, dist);
    const target = near * (0.35 + 0.65 * smoothstep(Math.cos(30 * DEG), this.tolCos, align));
    this.glint += (target - this.glint) * clamp(dt * 6, 0, 1);
    this.fx.uGlint.value = this.glint + 0.06 * Math.sin(time * 3.1);
    // on the spot the cuts go dark: the pieces must look whole from there
    this.fx.uSeam.value = smoothstep(this.tolDist * 0.35, this.tolDist * 2.2, dist) * (1 - a);
    this.light(eye, time);
  }

  /** The marker's own light: breathing eye, iris on the floor, shaft that thins out as you step into it. */
  private light(eye: THREE.Vector3, time: number): void {
    const breath = 0.86 + 0.14 * Math.sin(time * 2.2);
    this.eyeMat.color.setScalar(this.lit * breath + 0.02);
    this.iris.uniforms.uLit.value = this.lit;
    this.irisMesh.visible = this.lit > 0;
    const d = Math.hypot(eye.x - this.V.x, eye.z - this.V.z);
    const fade = smoothstep(0.9, 3.2, d) * this.lit;
    this.shaft.uniforms.uFade.value = fade;
    this.shaftMesh.visible = fade > 0.003;
  }

  dispose(): void {
    this.marker.dispose();
  }
}

// ───────────────────────────── marker (drawn in plan, facing +Z) ─────────────────────────────

const INLAY_R = 0.42;

function inlay(k: Mesher): void {
  const ring = circlePath(INLAY_R, 56);
  k.sweep('metal', ring, [[0, 0], [0, 0.0025], [0.003, 0.0052], [0.022, 0.0052], [0.0245, 0.0034]], { color: '#cfd5da', bevel: 0.0045 });
  k.sweep('gloss', ring, [[0.024, 0.003], [0.024, 0.0036]], { color: '#0a1016', front: true });
  k.sweep('metal', circlePath(0.302, 48), [[0, 0.0034], [0, 0.0045], [0.004, 0.0045], [0.004, 0.0034]], { color: '#9aa3ab', bevel: 0.0005 });
  // degree scale between the rings
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const long = i % 4 === 0;
    const r1 = 0.383, r0 = long ? 0.335 : 0.362;
    k.at([(Math.cos(a) * (r0 + r1)) / 2, (Math.sin(a) * (r0 + r1)) / 2, 0.0041], [0, 0, a], () => k.quad('metal', r1 - r0, long ? 0.005 : 0.0026, [0, 0, 0], { color: '#c5ccd2' }));
  }
}

function eyeOfLight(k: Mesher): void {
  const z = 0.0052;
  const HOT: [number, number, number] = [1.0, 2.9, 5.2], DIM: [number, number, number] = [0.10, 0.55, 1.35];
  // a line of light in the bezel
  k.sweep('eye', circlePath(0.3965, 56), [[0, z], [0.0065, z]], { color: [0.28, 1.35, 3.0] });
  // lids: two arcs, as one lens-shaped outline
  const W = 0.262, H = 0.125, n = 18;
  const lens: V2[] = [];
  for (let i = 0; i < n; i++) lens.push([-W + (2 * W * i) / n, -H * (1 - (1 - (2 * i) / n) ** 2)]);
  for (let i = 0; i < n; i++) lens.push([W - (2 * W * i) / n, H * (1 - (1 - (2 * i) / n) ** 2)]);
  k.sweep('eye', polyPath(lens), [[0, z], [0.013, z]], { color: HOT });
  // iris with its rays, pupil, catch-light
  k.sweep('eye', circlePath(0.088, 36), [[0, z], [0.007, z]], { color: HOT });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    k.at([Math.cos(a) * 0.062, Math.sin(a) * 0.062, z], [0, 0, a], () => k.quad('eye', 0.03, 0.0052, [0, 0, 0], { color: DIM }));
  }
  k.sweep('eye', circlePath(0.034, 24), [[0, z], [0.0335, z]], { color: HOT });
  // lashes: ticks that point at the scale
  for (const s of [-1, 1]) for (let i = -2; i <= 2; i++) {
    const a = s * (Math.PI / 2) + i * 0.3;
    const r = 0.196 - Math.abs(i) * 0.004;
    k.at([Math.cos(a) * r, Math.sin(a) * r * 0.93, z], [0, 0, a], () => k.quad('eye', 0.05, 0.008, [0, 0, 0], { color: DIM }));
  }
}

// ───────────────────────────── shaders ─────────────────────────────

const FLOOR_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

/** Light on the floor round the marker: an iris of soft rays that turns, and a ring that calls people over. */
const IRIS_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uLit;
varying vec2 vP;
void main() {
  float r = length( vP ) * 1.7;      // metres
  float a = atan( vP.y, vP.x );
  float out_ = smoothstep( 0.40, 0.44, r );
  float fall = exp( - ( r - 0.42 ) * 2.6 ) * ( 1.0 - smoothstep( 1.2, 1.7, r ) );
  float rays = pow( 0.5 + 0.5 * cos( a * 18.0 + uTime * 0.35 ), 3.0 ) * ( 0.6 + 0.4 * cos( a * 7.0 - uTime * 0.6 ) );
  float ring = 0.0;
  for ( int i = 0; i < 2; i ++ ) {
    float t = fract( uTime * 0.28 + float( i ) * 0.5 );
    float d = ( r - 0.42 - t * 1.05 ) / 0.045;
    ring += exp( - d * d ) * ( 1.0 - t ) * ( 1.0 - t ) * 1.5;
  }
  float f = out_ * ( fall * ( 1.5 + 1.8 * rays ) + ring );
  gl_FragColor = vec4( uColor * f * uLit * 1.5, 1.0 );
}
`;

const SHAFT_VERT = /* glsl */ `
uniform vec3 uFoot;
varying vec2 vP;     // metres: across, up
void main() {
  vec3 to = cameraPosition - uFoot;
  vec2 side = normalize( vec2( to.z, - to.x ) + 1e-5 );
  vP = vec2( position.x * 0.75, position.y * 2.5 );
  vec3 p = uFoot + vec3( side.x * vP.x, vP.y, side.y * vP.x );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}
`;

/** A cone of lit air: brightness follows how much of it the view ray crosses, so it has no outline. */
const SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uFade;
varying vec2 vP;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
void main() {
  float R = 0.36 + 0.12 * vP.y;
  float x = vP.x / R;
  float depth = sqrt( max( 0.0, 1.0 - x * x ) );
  depth *= depth;
  float up = exp( - vP.y / 0.62 ) * ( 1.0 - smoothstep( 1.4, 2.4, vP.y ) ) * smoothstep( 0.0, 0.22, vP.y );
  float rays = 0.75 + 0.25 * sin( asin( clamp( x, -1.0, 1.0 ) ) * 9.0 + uTime * 0.5 ) * sin( x * 5.0 - uTime * 0.31 );
  // motes that climb
  float m = 0.0;
  for ( int i = 0; i < 2; i ++ ) {
    vec2 g = vec2( vP.x * ( 9.0 + float( i ) * 6.0 ), vP.y * 5.0 - uTime * ( 0.35 + 0.2 * float( i ) ) );
    vec2 c = floor( g );
    float h = hash( c + float( i ) * 9.0 );
    vec2 d = fract( g ) - vec2( 0.25 + 0.5 * h, 0.25 + 0.5 * fract( h * 7.0 ) );
    m += step( 0.72, h ) * exp( - dot( d, d ) * 260.0 );
  }
  float f = depth * up * rays * 0.5 + m * depth * exp( - vP.y / 0.9 ) * 0.9 * smoothstep( 0.02, 0.2, vP.y );
  gl_FragColor = vec4( uColor * f * uFade, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const FLASH_VERT = /* glsl */ `
uniform vec3 uAt;
uniform float uSize;
varying vec2 vP;
varying float vY;
void main() {
  vP = position.xy;
  // in front of the prop, so that it is flooded and not framed
  vec3 toCam = normalize( cameraPosition - uAt );
  vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toCam ) );
  vec3 up = cross( toCam, right );
  vec3 p = uAt + toCam * uSize * 1.1 + ( right * vP.x + up * vP.y ) * uSize * 4.2;
  vY = p.y;
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}
`;

const FLASH_FRAG = /* glsl */ `
uniform float uT;
uniform float uSize;
uniform float uFloor;
varying vec2 vP;
varying float vY;
void main() {
  float r = length( vP );
  float k = 1.0 - uT;
  // a click, not an explosion: over before the eye has adapted, and the thing itself is there at once
  float quick = exp( - uT * 17.0 );
  float core = exp( - r * r / 0.02 ) * quick * 2.6;
  float halo = exp( - r * 4.6 ) * exp( - uT * 9.0 ) * 0.5;
  vec2 a = abs( vP );
  float star = ( exp( - a.y * 90.0 ) * exp( - a.x * 3.2 ) + 0.5 * exp( - a.x * 110.0 ) * exp( - a.y * 6.0 ) ) * exp( - uT * 9.0 ) * 2.4;
  float ring = exp( - pow( ( r - 0.16 - 0.66 * ( 1.0 - k * k * k ) ) / ( 0.006 + 0.012 * uT ), 2.0 ) ) * k * k * 0.7;
  // light has no lower edge: it dies out towards the floor, where the ring on the ground takes over
  float soft = smoothstep( uFloor - uSize * 0.05, uFloor + uSize * 1.1, vY ) * ( 1.0 - smoothstep( 0.8, 1.0, r ) );
  vec3 col = vec3( 1.0, 0.97, 0.9 ) * core + vec3( 0.35, 0.72, 1.0 ) * ( halo + ring ) + vec3( 0.6, 0.85, 1.0 ) * star;
  gl_FragColor = vec4( col * soft, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SHOCK_FRAG = /* glsl */ `
uniform float uT;
uniform float uSize;
varying vec2 vP;
void main() {
  float r = length( vP );
  float k = 1.0 - uT;
  float glow = exp( - r * 5.0 ) * exp( - uT * 6.0 ) * 10.0;
  float d = ( r - 0.1 - 0.8 * ( 1.0 - k * k * k ) ) / ( 0.02 + 0.03 * uT );
  float ring = exp( - d * d ) * k * k * 3.4;
  gl_FragColor = vec4( vec3( 0.55, 0.85, 1.0 ) * ( glow + ring ) * ( 1.0 - smoothstep( 0.8, 1.0, r ) ), 1.0 );
}
`;

/** Sparks: drawn from the pieces to the middle (uIn 0‥1), then thrown out, falling and bouncing off the floor. */
const MOTE_VERT = /* glsl */ `
attribute vec4 seed;
uniform vec3 uAt;
uniform float uSize;
uniform float uFloor;
uniform float uIn;
uniform float uOut;
varying float vA;
void main() {
  float late = clamp( uIn * 1.35 - seed.w * 0.35, 0.0, 1.0 );
  late *= late;
  vec3 inwards = mix( position, uAt, late );
  vec3 v = normalize( seed.xyz + vec3( 0.0, 0.55, 0.0 ) ) * ( 1.6 + 2.6 * seed.w ) * uSize;
  float t = uOut * 0.85;
  vec3 outwards = uAt + v * t * ( 1.0 - 0.35 * t ) * 1.3 - vec3( 0.0, 3.2, 0.0 ) * t * t;
  outwards.y = uFloor + abs( outwards.y - uFloor ) * ( outwards.y < uFloor ? 0.35 : 1.0 ) + 0.01;
  bool burst = uOut > 0.0;
  vec3 p = burst ? outwards : inwards;
  vA = burst ? pow( 1.0 - uOut, 1.6 ) : sin( 3.1416 * clamp( uIn * 1.1, 0.0, 1.0 ) ) * 0.8;
  vA *= 0.6 + 0.4 * sin( seed.w * 40.0 + ( uIn + uOut ) * 30.0 );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  gl_PointSize = max( 1.6, ( 0.006 + 0.009 * seed.w ) * projectionMatrix[ 1 ][ 1 ] * 540.0 / max( 0.2, - mv.z ) );
  gl_Position = projectionMatrix * mv;
}
`;

const MOTE_FRAG = /* glsl */ `
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = exp( - dot( c, c ) * 30.0 ) * vA;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( vec3( 0.7, 1.3, 2.2 ) * a * 2.4, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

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
