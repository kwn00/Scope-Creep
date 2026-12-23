/**
 * Security laser between two points. Each step it raycasts from→to; props (including a carried
 * one) and the player block it. The visual beam ends at the first hit.
 *
 * Look: a machined emitter with cooling fins and a ground lens faces a receiver with a square target window. The
 * status rings on both follow the SIGNAL, not the beam: green and unbroken when this laser is as the level wants
 * it (cut or clear), red dashes when not. The beam is one camera-facing ribbon that never gets thinner than a
 * pixel, with dust drifting through it. Cut, the far part dies out in a blink and the spot it hits heats up from red to
 * white; let go, the light shoots through to the receiver.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { prng } from '../../art/geom';
import { liveLamp } from '../../render/gbuffer';
import { addsLight } from '../../render/tonemap';
import type { BeamDef } from '../../types';
import { RAPIER, FLAGS, QUERY, IDENTITY_ROT } from '../physics';
import { PLAYER_CENTER } from '../player';
import { clamp, hashString } from '../util';
import { circlePath, Mesher, polyPath, rectPath, type V3 } from './kit';
import { ledStrip, lightPools, OFF, ON, StaticModel, type Led, type Pool } from './look';
import { Phase, type ElementCtx, type GameElement } from './types';

/** Emitter / receiver housing depth along the beam (m). */
const HOUSING_DEPTH = 0.18;
/** How far a wall-buried housing is pulled out of the wall (matches levels' 6 cm proud mounts). */
const HOUSING_PROUD = 0.06;
const RED = new THREE.Color('#ff2414');
const _c = new THREE.Color();
const _n = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

interface End {
  p: THREE.Vector3;
  facing: THREE.Vector3;
  /** Turns +Z towards the other end. */
  q: THREE.Quaternion;
  emitter: boolean;
}

export class BeamElement implements GameElement {
  readonly phase = Phase.Produce;
  readonly def: BeamDef;
  blocked = false;
  /** The signal's value: the laser is as the level wants it. */
  private satisfied = false;
  private readonly ctx: ElementCtx;
  private readonly from: THREE.Vector3;
  private readonly dir: THREE.Vector3;
  private readonly length: number;
  private readonly ray: RAPIER.Ray;
  private readonly capsule = new RAPIER.Capsule(CONFIG.PLAYER_HALF_HEIGHT, CONFIG.PLAYER_RADIUS);
  private readonly capPos = { x: 0, y: 0, z: 0 };
  private hitDist: number;
  private first = true;
  private readonly ends: End[] = [];

  // visuals
  private readonly group = new THREE.Group();
  private readonly beam: THREE.ShaderMaterial;
  private readonly led: Led;
  private readonly target: THREE.MeshBasicMaterial;
  private readonly impact = new THREE.Group();
  private readonly spot: Pool;
  private readonly sparks: THREE.ShaderMaterial;
  private model: StaticModel | null = null;
  private spotAt = NaN;
  // drawing only
  /** Seconds since it was cut or cleared, length it is drawn at, heat of the spot (0‥1), what is left of the far part. */
  private since = 99;
  private drawn: number;
  private heat = 0;
  private tail = 0;
  private wasCut = false;
  /** Where it hits and the way out of that surface (for sparks and smoke: src/ui/world). */
  readonly spotPos = new THREE.Vector3();
  readonly spotNormal = new THREE.Vector3(0, 0, 1);
  /** It ends on something before the receiver. */
  get cut(): boolean {
    return this.wasCut;
  }

  constructor(ctx: ElementCtx, def: BeamDef) {
    this.ctx = ctx;
    this.def = def;
    ctx.signals.declare(def.signal);
    this.from = new THREE.Vector3(...def.from);
    const to = new THREE.Vector3(...def.to);
    this.length = this.from.distanceTo(to);
    this.dir = to.clone().sub(this.from).normalize();
    this.hitDist = this.drawn = this.length;
    const inset = Math.min(0.02, this.length * 0.1);
    this.ray = new RAPIER.Ray(
      { x: this.from.x + this.dir.x * inset, y: this.from.y + this.dir.y * inset, z: this.from.z + this.dir.z * inset },
      { x: this.dir.x, y: this.dir.y, z: this.dir.z },
    );

    const bin = ctx.bin;
    const g = this.group;
    g.name = `beam:${def.id}`;
    const look = new THREE.Matrix4();
    for (const [p, emitter] of [[this.from, true], [to, false]] as const) {
      const facing = this.dir.clone().multiplyScalar(emitter ? 1 : -1);
      look.lookAt(facing, new THREE.Vector3(), Math.abs(facing.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
      this.ends.push({ p: p.clone(), facing, q: new THREE.Quaternion().setFromRotationMatrix(look), emitter });
    }

    // the beam: four corners, placed by the vertex shader
    const quad = bin.add(new THREE.BufferGeometry());
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.beam = bin.add(addsLight(new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uFrom: { value: this.from }, uDir: { value: this.dir }, uLen: { value: this.length },
        uTime: { value: 0 }, uSeed: { value: hashString(def.id) % 97 }, uFull: { value: this.length - 0.02 }, uTail: { value: 0 },
        uGlow: { value: RED.clone().multiplyScalar(1.15) }, uCore: { value: new THREE.Color(1, 0.3, 0.2).multiplyScalar(7) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true, // light adds up in any order
    })));
    const ribbon = new THREE.Mesh(quad, this.beam);
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 6;
    g.add(ribbon);

    // where it ends: a tight hot spot with red light round it, and dust burning off
    this.impact.name = 'beam-impact';
    this.spot = lightPools([{ w: 0.003, h: 0.003, soft: 0.011, reach: 0.2 }], bin);
    this.impact.add(this.spot.group);
    const n = 26;
    const rnd = prng(hashString(def.id));
    const seeds = new Float32Array(n * 4).map((_, i) => (i % 4 === 3 ? rnd() : rnd() * 2 - 1));
    const dust = bin.add(new THREE.BufferGeometry());
    dust.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    dust.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    this.sparks = bin.add(addsLight(new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffb09a').multiplyScalar(3) }, uHeat: { value: 0 } },
      transparent: true,
      depthWrite: false,
    })));
    const pts = new THREE.Points(dust, this.sparks);
    pts.frustumCulled = false;
    this.impact.add(pts);
    this.impact.visible = false;
    g.add(this.impact);
    this.led = ledStrip(OFF.clone(), (2 * Math.PI * RING_R) / 6);
    this.target = bin.add(liveLamp(new THREE.MeshBasicMaterial({ vertexColors: true })));
    bin.add(this.led.material);
    ctx.root.add(g);
  }

  /**
   * After the first world step (colliders are queryable): an end whose housing would be completely
   * buried in a wall (endpoint ON the wall surface, solid all the way behind it) gets its housing
   * and lens pulled out so HOUSING_PROUD of it shows. Ends designed with clearance (sc106: 6 cm
   * proud on a mounting plate) or mounted on a thin post (housing wraps the post) are untouched.
   */
  prime(): void {
    if (this.model) return;
    const q = this.probePt;
    const still = new Mesher();
    const rings = new Mesher();
    const eye = new Mesher();
    for (const e of this.ends) {
      const at = (back: number) => {
        q.x = e.p.x - e.facing.x * back; q.y = e.p.y - e.facing.y * back; q.z = e.p.z - e.facing.z * back;
        return q;
      };
      // One fixed collider must contain the whole housing's length behind the endpoint.
      this.hitCollider = null;
      this.ctx.world.intersectionsWithPoint(at(0.01), this.onPoint, FLAGS.ONLY_FIXED | FLAGS.EXCLUDE_SENSORS, QUERY.beam);
      const wall = this.hitCollider as RAPIER.Collider | null;
      const buried = !!wall && wall.containsPoint(at(HOUSING_DEPTH - 0.01));
      const o = e.p.clone().addScaledVector(e.facing, buried ? HOUSING_PROUD : 0);
      const pos: V3 = [o.x, o.y, o.z];
      still.at(pos, e.q, () => housing(still, e.emitter));
      rings.at(pos, e.q, () => statusRing(rings));
      if (!e.emitter) eye.at(pos, e.q, () => targetWindow(eye));
    }
    const bin = this.ctx.bin;
    this.group.add(new THREE.Mesh(bin.add(rings.geometry('led')!), this.led.material));
    this.group.add(new THREE.Mesh(bin.add(eye.geometry('eye')!), this.target));
    // merged when the doors, the exit or the signs prime (later phases): once for all lasers
    this.model = new StaticModel(this.ctx.root, still, new THREE.Matrix4());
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
    this.satisfied = value;
  }

  render(dt: number, time: number): void {
    this.model?.ensure();
    const len = Math.max(0.001, this.hitDist);
    const u = this.beam.uniforms;
    u.uTime.value = time;
    const cut = this.blocked || this.hitDist < this.length - 0.06;
    if (cut !== this.wasCut) {
      this.wasCut = cut;
      this.since = 0;
      if (cut) this.tail = 1;
    }
    if (dt > 0) {
      this.since += dt;
      this.tail = Math.max(0, this.tail - dt / 0.13);
      this.heat = clamp(this.heat + (cut ? dt / 0.55 : -dt / 0.1), 0, 1);
      // cut: at once. Free again: it shoots through
      this.drawn = Math.min(len, cut || this.drawn >= len ? len : this.drawn + dt * 55);
    } else {
      this.since = 99;
      this.tail = 0;
      this.heat = cut ? 1 : 0;
      this.drawn = len;
    }
    u.uLen.value = Math.max(0.001, this.drawn);
    u.uTail.value = this.tail * this.tail;
    if (cut && this.spotAt !== len) this.layImpact(len);
    this.impact.visible = this.heat > 0.01;
    if (this.impact.visible) {
      const flick = 0.9 + 0.1 * Math.sin(time * 37) * Math.sin(time * 13);
      const h = this.heat;
      const hit = cut ? 1 : 0;
      const flash = cut ? Math.exp(-this.since * 13) : 0;
      // glowing: dark red, orange, nearly white
      _c.setRGB(1, 0.1 + 0.42 * h * h, 0.02 + 0.2 * h * h * h);
      this.spot.set(_c, (hit * (13 + 15 * h) + h * h * 7 + 60 * flash) * flick, (hit * (0.7 + 0.8 * h) + h * h * 0.5 + 3 * flash) * flick);
      this.sparks.uniforms.uTime.value = time;
      this.sparks.uniforms.uHeat.value = hit * (0.35 + 0.65 * h) + flash;
    }
    // the target glows while the beam reaches it, with a start
    const there = !cut && this.drawn >= len;
    this.target.color.setScalar(there ? 1 + 1.6 * Math.exp(-this.since * 6) : 0.1 + 0.9 * this.tail);
    _c.copy(this.satisfied ? ON : OFF).multiplyScalar(2.6 * (1 + 1.6 * Math.exp(-this.since * 7)));
    this.led.material.color.copy(_c);
    this.led.dash.value = this.satisfied ? 0 : 1;
    this.led.run.value += this.satisfied ? 0 : dt * 0.05;
  }

  /** Switched on again: it shoots out of its emitter. */
  greet(delay: number): void {
    if (!this.wasCut) this.drawn = -55 * delay;
  }

  /** Lay the hot spot flat on whatever the beam hits. */
  private layImpact(len: number): void {
    this.spotAt = len;
    const hit = this.ctx.world.castRayAndGetNormal(this.ray, Math.max(0, this.length - 0.04), true, FLAGS.EXCLUDE_SENSORS, QUERY.beam);
    // the player and a carried prop are not in the query: face the emitter
    if (hit && Math.abs(hit.timeOfImpact + 0.02 - len) < 0.03) _n.set(hit.normal.x, hit.normal.y, hit.normal.z);
    else _n.copy(this.dir).negate();
    if (_n.dot(this.dir) > -0.05) _n.copy(this.dir).negate();
    this.impact.position.copy(this.from).addScaledVector(this.dir, len).addScaledVector(_n, 0.002);
    this.spotPos.copy(this.impact.position);
    this.spotNormal.copy(_n);
    this.impact.quaternion.setFromUnitVectors(Z, _n);
  }

  dispose(): void {
    this.model?.dispose();
  }
}

// ───────────────────────────── model (front face at z = 0, facing +Z) ─────────────────────────────

const RING_R = 0.0535;

function housing(k: Mesher, emitter: boolean): void {
  const D = HOUSING_DEPTH;
  const BODY = '#2c3238', EDGE = '#c9cfd4';
  // wall plate with four bolts, an armoured lead going into it
  k.prism('metal', rectPath(0.196, 0.196, 0.022), -D, -D + 0.012, { edge: 0.003, color: '#9aa2a9' });
  for (const x of [-1, 1]) for (const y of [-1, 1]) k.screw([x * 0.08, y * 0.08, -D + 0.0115], 0.0085, 'metal', '#e4e8eb');
  k.tube('rubber', [[0, -0.064, -0.075], [0, -0.079, -0.085], [0, -0.086, -0.115], [0, -0.082, -D + 0.008]], 0.0085, { color: '#121416', seg: 10 });
  k.at([0, -0.06, -0.075], [Math.PI / 2, 0, 0], () => k.lathe('metal', [[0.014, 0], [0.014, 0.008], [0.0095, 0.012]], { seg: 12, color: EDGE }));
  k.at([0, -0.082, -D + 0.011], null, () => k.lathe('metal', [[0.015, 0], [0.015, 0.009], [0.009, 0.013]], { seg: 12, color: EDGE }));
  // body
  k.prism('paint', rectPath(0.126, 0.126, 0.02), -D + 0.01, -0.03, { edge: 0.003, color: BODY, front: true });
  if (emitter) {
    // cooling fins
    for (let i = 0; i < 6; i++) k.prism('metal', rectPath(0.142, 0.142, 0.024), -0.156 + i * 0.0145, -0.1515 + i * 0.0145, { edge: 0.001, color: '#5b646c' });
    // turned bezel stepping down to a ground lens
    k.lathe('metal', [[0.061, -0.034], [0.061, -0.006], [0.0585, -0.0025], [0.0575, -0.0025]], { seg: 36, color: EDGE, bevel: 0.005 });
    k.lathe('metal', [[0.0495, -0.0025], [0.046, 0], [0.039, 0], [0.0365, -0.003], [0.0365, -0.011], [0.026, -0.016]], { seg: 36, color: EDGE, bevel: 0.0055 });
    k.lathe('glow', [[0.026, -0.0165], [0.019, -0.0125], [0.0105, -0.0098], [0, -0.009]], { seg: 24, color: [2.2, 0.16, 0.08], smooth: true });
    k.lathe('glow', [[0.0065, -0.0086], [0, -0.0078]], { seg: 14, color: [9, 3.4, 2.4] });
  } else {
    // a square window with a target
    k.lathe('metal', [[0.061, -0.034], [0.061, -0.006], [0.0585, -0.0025], [0.0575, -0.0025]], { seg: 36, color: EDGE, bevel: 0.005 });
    k.sweep('metal', rectPath(0.069, 0.069, 0.008), [[0, -0.0025], [0.002, 0], [0.008, 0], [0.011, -0.004], [0.011, -0.012]], { color: EDGE, bevel: 0.004 });
    for (const x of [-1, 1]) k.box('paint', [0.01, 0.05, 0.1], [x * 0.066, 0, -0.095], { r: 0.003, color: '#39414a' });
  }
  k.sweep('paint', circlePath(0.0575, 36), [[0, -0.004], [0.0085, -0.004]], { color: '#0b0d0f' });
  // warning triangle on the lid
  k.at([0, 0.0645, -0.058], [-Math.PI / 2, 0, 0], () => {
    k.prism('paint', polyPath([[-0.021, -0.013], [0.021, -0.013], [0, 0.0235]], 0.003), -0.002, 0.0008, { edge: 0.0004, color: '#f2b51f' });
    k.prism('paint', polyPath([[-0.0135, -0.0092], [0.0135, -0.0092], [0, 0.0145]], 0.001), 0.0006, 0.0011, { edge: 0.0001, color: '#17191b' });
  });
}

/** LED ring in the groove round the optics; uv: always lit, metres along it. */
function statusRing(k: Mesher): void {
  const g = new THREE.RingGeometry(RING_R - 0.003, RING_R + 0.003, 48, 1);
  const P = g.getAttribute('position'), U = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) U.setXY(i, 0, ((i % 49) / 48) * 2 * Math.PI * RING_R);
  g.translate(0, 0, -0.0034);
  k.add('led', g);
  g.dispose();
}

/** Receiver optics: rings and a cross on dark glass (vertex colours, scaled by whether the beam arrives). */
function targetWindow(k: Mesher): void {
  const z = -0.009;
  k.quad('eye', 0.052, 0.052, [0, 0, z], { color: [0.05, 0.006, 0.004] });
  for (const [r, w] of [[0.0215, 0.0016], [0.0125, 0.0016]]) k.sweep('eye', circlePath(r, 28), [[0, z + 0.0006], [w, z + 0.0006]], { color: [1.5, 0.12, 0.06] });
  for (const a of [0, Math.PI / 2]) k.at([0, 0, z + 0.0004], [0, 0, a], () => k.quad('eye', 0.05, 0.0014, [0, 0, 0], { color: [1.1, 0.09, 0.05] }));
  k.sweep('eye', circlePath(0.0058, 16), [[0, z + 0.001], [0.0057, z + 0.001]], { color: [9, 2.6, 1.7] });
}

// ───────────────────────────── shaders ─────────────────────────────

const BEAM_VERT = /* glsl */ `
uniform vec3 uFrom;
uniform vec3 uDir;
uniform float uLen;
uniform float uFull;
uniform float uTail;
varying float vSide;   // metres off the axis
varying float vAlong;
varying float vHalf;
void main() {
  vAlong = position.y * ( uTail > 0.0 ? uFull : uLen );
  vec3 p = uFrom + uDir * vAlong;
  vec3 toCam = cameraPosition - p;
  // wide enough for the halo, and never narrower than a few pixels
  vHalf = max( 0.075, length( toCam ) * 0.0045 );
  vec3 side = cross( uDir, toCam );
  side /= max( length( side ), 1e-4 );
  vSide = position.x * vHalf;
  gl_Position = projectionMatrix * viewMatrix * vec4( p + side * vSide, 1.0 );
}
`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uGlow;
uniform vec3 uCore;
uniform float uTime;
uniform float uLen;
uniform float uSeed;
uniform float uTail;
varying float vSide;
varying float vAlong;
varying float vHalf;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( float x ) { float i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( hash( vec2( i, uSeed ) ), hash( vec2( i + 1.0, uSeed ) ), f ); }
void main() {
  float d = abs( vSide );
  float px = fwidth( vSide );
  float s = max( 0.0036, px * 0.8 );
  // thinner than a pixel: spread out, and dimmer by less than it should be, so that it stays the brightest line
  float core = exp( - d * d / ( 2.0 * s * s ) ) * pow( 0.0036 / s, 0.45 );
  float r = max( 0.0095, px * 1.6 );
  float halo = ( 1.0 / ( 1.0 + d * d / ( r * r ) ) ) * ( 1.0 - smoothstep( vHalf * 0.35, vHalf, d ) );
  // haze moves through the beam
  float haze = 0.62 + 0.5 * noise( vAlong * 2.1 - uTime * 0.21 ) + 0.28 * noise( vAlong * 9.0 + uTime * 0.5 + vSide * 40.0 );
  // motes that cross it, seen close by
  float mote = 0.0;
  for ( int i = 0; i < 2; i ++ ) {
    float size = i == 0 ? 0.045 : 0.021;
    float at = vAlong / size + uTime * ( i == 0 ? 0.35 : -0.22 );
    float cell = floor( at );
    float h = hash( vec2( cell, uSeed + float( i ) * 7.0 ) );
    float life = fract( uTime * ( 0.12 + 0.2 * h ) + h * 13.0 );
    vec2 o = vec2( ( fract( at ) - 0.3 - 0.4 * h ) * size, vSide - ( life * 2.0 - 1.0 ) * 0.022 * ( h > 0.5 ? 1.0 : -1.0 ) );
    float w = max( 0.0009, px * 0.7 );
    mote += exp( - dot( o, o ) / ( w * w ) ) * step( 0.45, h ) * smoothstep( 0.005, 0.0012, px );
  }
  float lit = exp( - d * d / ( 2.0 * 0.012 * 0.012 ) );
  vec3 col = uCore * core * ( 0.9 + 0.1 * haze ) + uGlow * halo * haze + uCore * mote * lit * 0.8;
  // behind what cuts it the light dies out, unevenly
  if ( vAlong > uLen ) col *= uTail * step( 0.3, uTail + 0.6 * noise( vAlong * 5.0 + uTime * 60.0 ) );
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SPARK_VERT = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
varying float vA;
void main() {
  float life = fract( uTime * ( 0.6 + seed.w * 0.9 ) + seed.w * 7.0 );
  vec3 dir = normalize( vec3( seed.xy, abs( seed.z ) + 0.25 ) );
  vec3 p = dir * ( 0.006 + life * 0.12 * ( 0.35 + seed.w ) );
  vec4 w = modelMatrix * vec4( p, 1.0 );
  w.y += life * 0.05 * seed.x; // some drift up with the warm air, some fall
  vA = ( 1.0 - life ) * ( 1.0 - life ) * ( 0.6 + 0.4 * sin( uTime * 30.0 + seed.w * 50.0 ) );
  vec4 mv = viewMatrix * w;
  gl_PointSize = max( 1.5, ( 0.004 + 0.005 * seed.w ) * projectionMatrix[ 1 ][ 1 ] * 700.0 / max( 0.2, - mv.z ) );
  gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uHeat;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = exp( - dot( c, c ) * 26.0 ) * vA * uHeat;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( uColor * a, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
