/**
 * Security laser between two points. Each step it raycasts from→to; props (including a carried
 * one) and the player block it. The visual beam ends at the first hit.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { makeGlowSprite, merge, metricBox, qualityLevel } from '../../art/geom';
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
  private readonly spark: THREE.Group;
  private readonly glowMat: THREE.ShaderMaterial;
  private sparkMat: THREE.ShaderMaterial | null = null;
  private hot: THREE.Sprite | null = null;
  private rxHalo: THREE.Sprite | null = null;
  private readonly ledMat: THREE.MeshBasicMaterial;
  private hitDist: number;
  private first = true;
  private readonly ends: { node: THREE.Group; p: THREE.Vector3; facing: THREE.Vector3 }[] = [];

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

    const q = qualityLevel();
    const bin = ctx.bin;
    const g = new THREE.Group();
    g.name = `beam:${def.id}`;
    // Beam meshes: unit-length cylinders along +Y, aligned to dir, scaled to the hit distance.
    const align = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.dir);
    const coreGeo = bin.add(new THREE.CylinderGeometry(0.0055, 0.0055, 1, 8, 1, true));
    coreGeo.translate(0, 0.5, 0);
    const coreMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.3, 0.24).multiplyScalar(CORE_HDR), toneMapped: false }));
    this.core = new THREE.Mesh(coreGeo, coreMat);
    // Halo: view-dependent soft falloff across the cylinder (bright on the axis, fading at the
    // silhouette) + slow drifting motes — reads like a glowing beam in hazy air.
    const glowGeo = bin.add(new THREE.CylinderGeometry(q >= 1 ? 0.036 : 0.03, q >= 1 ? 0.036 : 0.03, 1, 16, 1, true));
    glowGeo.translate(0, 0.5, 0);
    this.glowMat = bin.add(new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#ff2a1a').multiplyScalar(HALO_HDR) },
        uTime: { value: 0 },
        uLen: { value: this.length },
        uFlicker: { value: 1 },
        uMotes: { value: q >= 1 ? 1 : 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }));
    this.glow = new THREE.Mesh(glowGeo, this.glowMat);
    for (const m of [this.core, this.glow]) {
      m.position.copy(this.from);
      m.quaternion.copy(align);
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 6;
      g.add(m);
    }
    // Impact: hot glow + twinkling dust sparkles where the beam hits something.
    this.spark = new THREE.Group();
    this.spark.name = 'beam-impact';
    const hot = makeGlowSprite('#ff5a40', 0.34, 2.2, 0.9);
    if (hot) {
      bin.add(hot.material);
      this.spark.add(hot);
      this.hot = hot;
    }
    if (q >= 1) {
      const n = q >= 3 ? 48 : 28;
      const seeds = new Float32Array(n * 4);
      const rnd = mulberry(hashStr(def.id));
      for (let i = 0; i < n; i++) {
        seeds[i * 4] = rnd() * 2 - 1;
        seeds[i * 4 + 1] = rnd() * 2 - 1;
        seeds[i * 4 + 2] = rnd() * 2 - 1;
        seeds[i * 4 + 3] = rnd();
      }
      const pg = bin.add(new THREE.BufferGeometry());
      pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      pg.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
      pg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.5);
      this.sparkMat = bin.add(new THREE.ShaderMaterial({
        vertexShader: SPARK_VERT,
        fragmentShader: SPARK_FRAG,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffb09a').multiplyScalar(2.5) }, uSize: { value: 30 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }));
      const pts = new THREE.Points(pg, this.sparkMat);
      pts.frustumCulled = false;
      this.spark.add(pts);
    }
    this.spark.visible = false;
    g.add(this.spark);

    // Emitter + receiver housings (recessed so the beam starts at their front faces): bevelled
    // anodised body, mounting plate, lens barrel with a glowing lens + halo, status LED.
    const housingGeo = bin.add(metricBox(0.14, 0.14, HOUSING_DEPTH, 0.014, 2, 2));
    const plateGeo = bin.add(metricBox(0.2, 0.2, 0.012, 0.004, 2));
    const barrelGeo = bin.add(new THREE.CylinderGeometry(0.046, 0.05, 0.026, 28, 1, true));
    barrelGeo.rotateX(Math.PI / 2);
    const ringGeo = bin.add(new THREE.TorusGeometry(0.048, 0.006, 8, 28));
    const lensGeo = bin.add(new THREE.CircleGeometry(0.038, 28));
    const ledGeo = bin.add(new THREE.SphereGeometry(0.008, 10, 8));
    const bodyMat = bin.add(new THREE.MeshStandardMaterial({ color: 0x272c33, roughness: 0.38, metalness: 0.7 }));
    const steelMat = bin.add(new THREE.MeshStandardMaterial({ color: 0xb8bfc6, roughness: 0.28, metalness: 1 }));
    const lensMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5040').multiplyScalar(LENS_HDR), toneMapped: false }));
    this.ledMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#3ee07a').multiplyScalar(2), toneMapped: false }));
    const look = new THREE.Matrix4();
    // per-end geometry merged by material (local frame: −Z = facing, front face of the housing at z = 0)
    const bodyGeo = bin.add(merge([housingGeo.clone().translate(0, 0, HOUSING_DEPTH / 2), plateGeo.clone().translate(0, 0, HOUSING_DEPTH - 0.006)]));
    const steelGeo = bin.add(merge([barrelGeo.clone().translate(0, 0, -0.008), ringGeo.clone().translate(0, 0, -0.02)]));
    const lensOnly = bin.add(merge([lensGeo.clone().rotateY(Math.PI).translate(0, 0, -0.002)]));
    const lensLed = bin.add(merge([lensGeo.clone().rotateY(Math.PI).translate(0, 0, -0.002), ledGeo.clone().translate(0.045, 0.07, 0.05)]));
    const ledOnly = bin.add(merge([ledGeo.clone().translate(0.045, 0.07, 0.05)]));
    for (const g0 of [housingGeo, plateGeo, barrelGeo, ringGeo, lensGeo, ledGeo]) g0.dispose();
    for (const [p, sign] of [[this.from, 1], [to, -1]] as const) {
      const facing = this.dir.clone().multiplyScalar(sign);
      const node = new THREE.Group();
      node.position.copy(p);
      look.lookAt(new THREE.Vector3(), facing, Math.abs(facing.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
      node.quaternion.setFromRotationMatrix(look);
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      node.add(body);
      node.add(new THREE.Mesh(steelGeo, steelMat));
      node.add(new THREE.Mesh(sign > 0 ? lensLed : lensOnly, lensMat));
      if (sign < 0) node.add(new THREE.Mesh(ledOnly, this.ledMat));
      if (q >= 1) {
        const halo = makeGlowSprite('#ff3a26', 0.22, 1.6, 0.85);
        if (halo) {
          bin.add(halo.material);
          halo.position.z = -0.03;
          node.add(halo);
          if (sign < 0) this.rxHalo = halo;
        }
      }
      g.add(node);
      this.ends.push({ node, p: p.clone(), facing });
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
      e.node.position.addScaledVector(e.facing, HOUSING_PROUD);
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
    const flick = 0.88 + 0.08 * Math.sin(time * 23) + 0.04 * Math.sin(time * 61);
    const u = this.glowMat.uniforms;
    u.uTime.value = time;
    u.uLen.value = len;
    u.uFlicker.value = flick;
    const showSpark = this.blocked || this.hitDist < this.length - 0.06;
    this.spark.visible = showSpark;
    if (showSpark) {
      this.spark.position.copy(this.from).addScaledVector(this.dir, len - 0.02);
      if (this.hot) this.hot.scale.setScalar(0.3 * (0.85 + 0.3 * Math.sin(time * 37) * Math.sin(time * 13)));
      if (this.sparkMat) this.sparkMat.uniforms.uTime.value = time;
    }
    // receiver lens: lit by the beam only while it arrives; its status LED shows clear/broken
    if (this.rxHalo) this.rxHalo.visible = !showSpark;
    this.ledMat.color.set(showSpark ? '#ff3b30' : '#3ee07a').multiplyScalar(2);
  }
}

// ───────────────────────────── shaders / helpers ─────────────────────────────
const CORE_HDR = 2.2;
const HALO_HDR = 1.7;
const LENS_HDR = 3;

const HALO_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying float vY;
varying float vAng;
void main() {
  vY = position.y;
  vAng = atan(position.x, position.z);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uLen;
uniform float uFlicker;
uniform float uMotes;
varying vec3 vN;
varying vec3 vV;
varying float vY;
varying float vAng;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float f = abs(dot(normalize(vN), normalize(vV)));
  float core = pow(f, 6.0);
  float soft = pow(f, 2.0) * 0.35;
  float d = vY * uLen;                         // metres along the beam
  // drifting dust motes caught in the beam
  vec2 cell = vec2(floor(d * 22.0 - uTime * 0.6), floor(vAng * 2.0));
  float mote = step(0.93, hash(cell)) * uMotes;
  float tw = 0.5 + 0.5 * sin(uTime * 9.0 + hash(cell + 3.1) * 40.0);
  float ripple = 0.9 + 0.1 * sin(d * 18.0 - uTime * 7.0);
  float a = (core * ripple + soft + mote * tw * core * 1.5) * uFlicker;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SPARK_VERT = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uSize;
varying float vA;
void main() {
  float life = fract(uTime * (0.6 + seed.w * 0.9) + seed.w * 7.0);
  vec3 dir = normalize(seed.xyz + vec3(0.0001));
  vec3 p = dir * (0.02 + life * 0.16 * (0.4 + seed.w)) + vec3(0.0, -life * life * 0.05, 0.0);
  vA = (1.0 - life) * (0.6 + 0.4 * sin(uTime * 30.0 + seed.w * 50.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (0.35 + seed.w * 0.65) / max(0.2, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float a = exp(-r * r * 6.0) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
