/**
 * Everything small that flies: dust that rolls along a floor, crumbs and scraps of paper, sparks, glints. One pool, one
 * instanced draw call for the whole game, simulated on the CPU (at most `N` particles, no allocation per frame).
 *
 *   cloud  soft puff, wider than high, lit by the light of the place, fades towards the floor instead of being cut by it
 *   chip   tumbling flake with a lit and a shaded side; falls, bounces, comes to rest
 *   spark  streak along its own path, adds light
 *   glint  point of light, adds light
 *
 * Colours are scene radiance: a cloud of albedo a in light L0 (irradiance / π) has the colour a · L0.
 */
import * as THREE from 'three';
import { driftTexture } from '../../art/pbr/surface';

export const CLOUD = 0, CHIP = 1, SPARK = 2, GLINT = 3;
export type ParticleKind = typeof CLOUD | typeof CHIP | typeof SPARK | typeof GLINT;

const N = 560;

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iVel;    // velocity (m/s), size (m)
attribute vec4 iCol;    // radiance, coverage
attribute vec4 iMisc;   // kind, turn, seed, height above the floor (m)
varying vec2 vP;
varying vec4 vCol;
varying vec4 vMisc;     // kind, seed, height of this point above the floor / size, turn
varying float vLit;
vec3 turn( vec3 v, float a, float b ) {
  float c = cos( a ), s = sin( a );
  v = vec3( v.x, c * v.y - s * v.z, s * v.y + c * v.z );
  c = cos( b ); s = sin( b );
  return vec3( c * v.x + s * v.z, v.y, c * v.z - s * v.x );
}
void main() {
  vP = position.xy;
  vCol = iCol;
  float kind = iMisc.x, size = iVel.w;
  vMisc = vec4( kind, iMisc.z, 1.0, iMisc.y );
  vLit = 1.0;
  if ( iCol.a <= 0.0 && dot( iCol.rgb, vec3( 1.0 ) ) <= 0.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  vec3 right = vec3( viewMatrix[ 0 ].x, viewMatrix[ 1 ].x, viewMatrix[ 2 ].x );
  vec3 up = vec3( viewMatrix[ 0 ].y, viewMatrix[ 1 ].y, viewMatrix[ 2 ].y );
  vec3 toCam = cameraPosition - iPos;
  float dist = length( toCam );
  // a pixel here, in metres: nothing gets thinner than about one
  float px = dist * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * 720.0 );
  vec3 p;
  if ( kind < 0.5 ) {
    // flat billows: from above they are round
    float flat_ = mix( 1.0, 0.55, clamp( up.y, 0.0, 1.0 ) );
    // drawn out along the way it flies, as far as one sees that from here
    vec2 fly = vec2( dot( iVel.xyz, right ), dot( iVel.xyz, up ) );
    float l = length( fly );
    fly = l > 1e-3 ? fly / l : vec2( 1.0, 0.0 );
    vec2 q = mat2( fly, vec2( - fly.y, fly.x ) ) * ( position.xy * vec2( 1.0 + min( l * 0.22, 0.8 ), 1.0 ) );
    vec3 o = ( right * q.x + up * q.y * flat_ ) * size * 0.5;
    p = iPos + o;
    vMisc.z = ( iMisc.w + o.y ) / max( size * 0.22, 0.01 );
    vCol *= smoothstep( 0.25, 1.1, dist );
  } else if ( kind < 1.5 ) {
    float s = max( size, px * 1.4 );
    vCol.a *= min( 1.0, size / s * 1.2 );
    vec3 n = turn( vec3( 0.0, 0.0, 1.0 ), iMisc.y, iMisc.y * 0.7 + iMisc.z * 6.0 );
    p = iPos + turn( vec3( position.xy * vec2( 0.5, 0.36 + 0.3 * iMisc.z ) * s, 0.0 ), iMisc.y, iMisc.y * 0.7 + iMisc.z * 6.0 );
    vLit = 0.55 + 0.6 * abs( n.y );
  } else if ( kind < 2.5 ) {
    vCol.rgb *= smoothstep( 0.5, 1.6, dist );    // nothing bright right in front of the eye
    float l = length( iVel.xyz );
    vec3 dir = l > 1e-3 ? iVel.xyz / l : up;
    vec3 side = normalize( cross( dir, toCam ) + 1e-5 );
    float w = max( size, px * 0.9 );
    vCol.rgb *= size / w;
    p = iPos + side * position.x * w + dir * ( position.y - 1.0 ) * ( w + l * 0.011 );
  } else {
    vCol.rgb *= smoothstep( 0.5, 1.6, dist );
    float s = max( size, px * 2.5 );
    vCol.rgb *= size / s;
    p = iPos + ( right * position.x + up * position.y ) * s;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform sampler2D tNoise;
varying vec2 vP;
varying vec4 vCol;
varying vec4 vMisc;
varying float vLit;
void main() {
  vec3 col = vCol.rgb;
  float a = vCol.a;
  float r = dot( vP, vP );
  if ( vMisc.x < 0.5 ) {
    if ( r > 1.0 ) discard;
    float c = cos( vMisc.w ), s = sin( vMisc.w );
    vec2 q = mat2( c, - s, s, c ) * vP;
    vec2 o = vec2( vMisc.y * 7.31, vMisc.y * 3.17 );
    float n = texture2D( tNoise, q * 0.05 + o ).r * 0.62 + texture2D( tNoise, q * 0.19 + o.yx ).g * 0.38;
    float body = 1.0 - r;
    // ragged towards the rim, dense in the middle
    a *= 1.9 * smoothstep( 0.1, 1.15, body * ( 0.25 + 1.5 * n ) ) * smoothstep( 0.3, 0.62, n + body * 0.12 ) * smoothstep( 0.0, 1.0, vMisc.z );
    a = min( a, 0.85 );
    // light comes from above: the tops of the billows catch it
    col *= 0.86 + 0.2 * vP.y + 0.35 * ( n - 0.5 );
  } else if ( vMisc.x < 1.5 ) {
    col *= vLit;
  } else if ( vMisc.x < 2.5 ) {
    a = 0.0;
    col *= exp( - vP.x * vP.x * 5.0 ) * smoothstep( -1.0, 0.7, vP.y ) * ( 1.0 - smoothstep( 0.86, 1.0, vP.y ) );
  } else {
    a = 0.0;
    vec2 q = abs( vP );
    vec2 arm = 1.0 - q;
    // a point with four short rays
    col *= exp( - r * 40.0 ) + 0.9 * exp( - q.x * 38.0 - q.y * 2.2 ) * arm.y * arm.y + 0.9 * exp( - q.y * 38.0 - q.x * 2.2 ) * arm.x * arm.x;
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef TONE_MAPPING
    a = pow( a, 0.7 ); // tier low mixes display values, not light: thin dust would vanish
  #endif
  gl_FragColor = vec4( gl_FragColor.rgb * ( vMisc.x < 1.5 ? a : 1.0 ), a );
}`;

/** What a particle does over its life. Everything but position and colour has a usable default. */
export interface Spawn {
  kind: ParticleKind;
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  /** m at birth, and how many times larger at the end. */
  size: number;
  grow?: number;
  r: number; g: number; b: number;
  /** Coverage at its best (clouds, chips); sparks and glints only add light. */
  alpha?: number;
  life: number;
  delay?: number;
  /** Speed lost per second (1/s) and pull downwards (m/s²). */
  drag?: number;
  gravity?: number;
  /** Height of the ground below it. */
  floor?: number;
  /** Sideways wander of clouds (m/s²). */
  swirl?: number;
}

let seed = 0x5eed;
/** Same sequence every time: pictures of a scene can be compared. */
export function rnd(): number {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const spread = (a: number, b: number): number => a + (b - a) * rnd();

const S = 14; // numbers per particle: age life size grow drag gravity floor swirl kind seed turn spin alpha rest

export class Particles {
  readonly object: THREE.Mesh;
  private readonly pos: THREE.InstancedBufferAttribute;
  private readonly vel: THREE.InstancedBufferAttribute;
  private readonly col: THREE.InstancedBufferAttribute;
  private readonly misc: THREE.InstancedBufferAttribute;
  private readonly rgb = new Float32Array(N * 3);
  private readonly state = new Float32Array(N * S);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private alive = 0;
  /** Share of the particles that are made at all (tier low). */
  density = 1;

  constructor() {
    const g = this.geo;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, k: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(N * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = attr('iPos', 3);
    this.vel = attr('iVel', 4);
    this.col = attr('iCol', 4);
    this.misc = attr('iMisc', 4);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      name: 'fx:particles', vertexShader: VERT, fragmentShader: FRAG, uniforms: { tNoise: { value: driftTexture() } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.object = new THREE.Mesh(g, this.mat);
    this.object.name = 'fx:particles';
    this.object.frustumCulled = false;
    this.object.renderOrder = 7e5;
    this.object.visible = false;
  }

  get materials(): THREE.Material[] { return [this.mat]; }

  get count(): number {
    return this.alive;
  }

  /** How many of `n` to make on this tier. */
  many(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  add(p: Spawn): void {
    const i = this.next;
    this.next = (this.next + 1) % N;
    const s = this.state, o = i * S;
    this.pos.setXYZ(i, p.x, p.y, p.z);
    this.vel.setXYZW(i, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, p.size);
    this.rgb[i * 3] = p.r;
    this.rgb[i * 3 + 1] = p.g;
    this.rgb[i * 3 + 2] = p.b;
    s[o] = -(p.delay ?? 0);
    s[o + 1] = Math.max(0.02, p.life);
    s[o + 2] = p.size;
    s[o + 3] = p.grow ?? 1;
    s[o + 4] = p.drag ?? 0;
    s[o + 5] = p.gravity ?? 0;
    s[o + 6] = p.floor ?? -1e4;
    s[o + 7] = p.swirl ?? 0;
    s[o + 8] = p.kind;
    s[o + 9] = rnd();
    s[o + 10] = rnd() * 6.2832;
    s[o + 11] = p.kind === CHIP ? spread(8, 22) * (rnd() < 0.5 ? -1 : 1) : p.kind === CLOUD ? spread(-0.5, 0.5) : 0;
    s[o + 12] = p.alpha ?? 1;
    s[o + 13] = 0;
    this.object.visible = true;
  }

  update(dt: number): void {
    if (!this.object.visible) return;
    const s = this.state;
    const P = this.pos.array as Float32Array, V = this.vel.array as Float32Array, C = this.col.array as Float32Array, M = this.misc.array as Float32Array;
    let last = -1;
    this.alive = 0;
    for (let i = 0; i < N; i++) {
      const o = i * S, p = i * 3, v = i * 4;
      const life = s[o + 1];
      if (life <= 0 || s[o] >= life) {
        C[v] = C[v + 1] = C[v + 2] = C[v + 3] = 0;
        s[o + 1] = 0;
        continue;
      }
      last = i;
      this.alive++;
      s[o] += dt;
      const age = s[o];
      if (age < 0) {
        C[v] = C[v + 1] = C[v + 2] = C[v + 3] = 0;
        continue;
      }
      const t = Math.min(1, age / life);
      const kind = s[o + 8];
      if (!s[o + 13]) {
        const d = Math.exp(-s[o + 4] * dt);
        V[v] *= d;
        V[v + 1] = V[v + 1] * d - s[o + 5] * dt;
        V[v + 2] *= d;
        const w = s[o + 7];
        if (w) {
          const f = s[o + 9] * 40;
          V[v] += Math.sin(age * 5.1 + f + P[p + 2] * 3) * w * dt;
          V[v + 1] += Math.sin(age * 3.7 + f * 1.7) * w * 0.4 * dt;
          V[v + 2] += Math.cos(age * 4.3 + f + P[p] * 3) * w * dt;
        }
        P[p] += V[v] * dt;
        P[p + 1] += V[v + 1] * dt;
        P[p + 2] += V[v + 2] * dt;
        s[o + 10] += s[o + 11] * dt;
        const floor = s[o + 6];
        if (P[p + 1] < floor + 0.004 && kind !== CLOUD) {
          P[p + 1] = floor + 0.004;
          if (V[v + 1] < -0.5) {
            V[v + 1] *= kind === SPARK ? -0.42 : -0.3;
            V[v] *= 0.6;
            V[v + 2] *= 0.6;
            s[o + 11] *= 0.5;
          } else if (kind === CHIP) {
            s[o + 13] = 1; // lies still, flat on the ground
            s[o + 10] = Math.PI / 2 - 0.12;
            V[v] = V[v + 1] = V[v + 2] = 0;
          } else V[v + 1] = 0;
        }
      }
      let a = s[o + 12];
      let light = 1;
      if (kind === CLOUD) a *= Math.min(1, t * 9) * (1 - t) * (1 - t);
      else if (kind === CHIP) a *= 1 - Math.max(0, (t - 0.75) / 0.25);
      else light = kind === SPARK ? (1 - t) * (1 - t) : Math.min(1, t * 8) * (1 - t) * (1 - t);
      V[v + 3] = s[o + 2] * (1 + (s[o + 3] - 1) * Math.sqrt(t));
      C[v] = this.rgb[p] * light;
      C[v + 1] = this.rgb[p + 1] * light;
      C[v + 2] = this.rgb[p + 2] * light;
      C[v + 3] = kind >= SPARK ? 1e-4 : a;
      M[v] = kind;
      M[v + 1] = s[o + 10];
      M[v + 2] = s[o + 9];
      M[v + 3] = P[p + 1] - s[o + 6];
    }
    this.geo.instanceCount = last + 1;
    this.object.visible = last >= 0;
    for (const a of [this.pos, this.vel, this.col, this.misc]) a.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < N; i++) this.state[i * S + 1] = 0;
    this.geo.instanceCount = 0;
    this.object.visible = false;
    this.alive = 0;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
