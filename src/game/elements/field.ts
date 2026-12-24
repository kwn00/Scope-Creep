/**
 * Scope barrier: translucent animated field. Props collide with it (and held placement treats it
 * as solid) but the player walks through. Walking in while carrying something "fizzes" the item
 * back to where it was picked up.
 *
 * Look: a sheet of plasma held between two projector rails. The slab is shaded as three layers behind each other
 * (cells in front, flowing charge in the middle, cells behind), found by following the view ray through its
 * thickness, so it has depth from every angle. Rings run out from whoever walks through and glow round the props
 * that lean on it. What it refuses, it answers with amber that runs out from the place where the thing touched it.
 * It stays see-through: what is behind loses only a few per cent of its light.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import { liveLamp } from '../../render/gbuffer';
import { sheetMotion } from '../../render/passes/velocity';
import { addsLight } from '../../render/tonemap';
import type { FieldDef, Txt } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { getMaterialQuality } from '../../art/materials';
import { PLAYER_CENTER } from '../player';
import { clamp } from '../util';
import { Mesher, polyPath, type V3 } from './kit';
import { StaticModel } from './look';
import { Phase, type ElementCtx, type GameElement } from './types';

const MSG_REJECT: Txt = {
  en: 'Scope barrier: nothing gets carried across. The item went back where it was.',
  ko: '스코프 장벽: 물건은 가지고 넘어갈 수 없어요. 원래 자리로 돌아갔어요.',
};

/** Emitter slots: as they look, and what they give the bake (thin lines light a whole room). */
const SLOT = new THREE.Color(0.25, 1.0, 2.6);
const SLOT_BAKE: V3 = [1.4, 6.0, 17];
const RIPPLES = 4;
const TOUCHES = 4;

const VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GRID = /* glsl */ `
// x: distance to the nearest cell wall (0 there), yz: which cell
vec3 hexGrid( vec2 uv ) {
  const vec2 r = vec2( 1.0, 1.7320508 );
  vec2 a = mod( uv, r ) - r * 0.5;
  vec2 b = mod( uv - r * 0.5, r ) - r * 0.5;
  vec2 g = dot( a, a ) < dot( b, b ) ? a : b;
  vec2 q = abs( g );
  return vec3( 0.5 - max( dot( q, vec2( 0.5, 0.8660254 ) ), q.x ), uv - g );
}
vec2 inPlane( vec3 p ) { return vec2( dot( p, vec3( uThin.z, 0.0, uThin.x ) ), p.y ); }`;

/** Premultiplied output: rgb is emission, alpha the little light the sheet takes away. HQ = 0: tier low. */
const FRAG = /* glsl */ `
uniform float uTime;
uniform vec4 uRefuse;             // u, v, age (s), strength
uniform vec3 uHalf;
uniform vec3 uThin;               // unit vector across the sheet
uniform vec4 uRipple[ ${RIPPLES} ];   // u, v, age, strength
uniform vec4 uTouch[ ${TOUCHES} ];    // u, v, radius, strength
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
const vec3 LINE = vec3( 0.30, 0.78, 1.0 );
const vec3 BODY = vec3( 0.05, 0.32, 1.0 );
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
${GRID}
void main() {
  vec3 N = normalize( vNormalW );
  vec3 D = normalize( vWorld - cameraPosition );
  float across = abs( dot( D, uThin ) );
  vec2 half2 = vec2( dot( uHalf, vec3( uThin.z, 0.0, uThin.x ) ), uHalf.y );
  float thick = dot( uHalf, uThin );
  float faceOn = step( 0.5, abs( dot( N, uThin ) ) );
  vec2 p = inPlane( vLocal );
  vec2 slant = inPlane( D ) / max( across, 0.12 );   // shift per metre of depth
  float calmNear = smoothstep( 0.2, 1.8, distance( vWorld, cameraPosition ) );   // whoever stands in it is not blinded
#if HQ
  // rings that run outwards bend the pattern and light it up
  float wave = 0.0;
  vec2 bend = vec2( 0.0 );
  vec2 mid = p + slant * thick;
  for ( int i = 0; i < ${RIPPLES}; i ++ ) {
    vec4 r = uRipple[ i ];
    if ( r.w <= 0.0 ) continue;
    vec2 d = mid - r.xy;
    float l = length( d );
    float front = l - 0.12 - r.z * 1.9;
    float w = r.w * exp( - r.z * 2.4 ) * ( exp( - front * front / 0.006 ) + 0.45 * exp( - ( front + 0.2 ) * ( front + 0.2 ) / 0.01 ) );
    wave += w;
    bend += d / max( l, 0.02 ) * w * 0.05;
  }
  float touch = 0.0;
  for ( int i = 0; i < ${TOUCHES}; i ++ ) {
    vec4 t = uTouch[ i ];
    if ( t.w <= 0.0 ) continue;
    float l = length( mid - t.xy ) - t.z;
    touch += t.w * ( exp( - abs( l ) / 0.035 ) + 0.5 * exp( - max( l, 0.0 ) / 0.16 ) );
  }
  p -= bend;
  float fade = smoothstep( 0.0, 0.05, min( half2.x - abs( mid.x ), half2.y - abs( mid.y ) ) );
  // front cells
  vec3 h0 = hexGrid( p * 3.3 );
  float w0 = fwidth( h0.x );
  float far = 1.0 - smoothstep( 0.10, 0.32, w0 );          // no moiré where cells become a few pixels
  float line0 = ( 1.0 - smoothstep( 0.0, 0.016 + w0 * 1.3, h0.x ) ) * far;
  float glow0 = exp( - h0.x * 11.0 );
  // charge flowing up through the middle
  vec2 q = mid - bend;
  float flow = noise( vec2( q.x * 2.2, q.y * 0.9 - uTime * 0.55 ) + noise( q * 3.1 + uTime * 0.13 ) * 1.4 );
  float vein = 1.0 - abs( flow * 2.0 - 1.0 );
  vein = pow( vein, 7.0 );
  float streak = pow( noise( vec2( q.x * 26.0, q.y * 0.7 - uTime * 1.9 ) ), 6.0 );
  // back cells, dimmer, seen through the thickness
  vec3 h1 = hexGrid( ( p + slant * thick * 2.0 ) * 3.3 + 0.5 );
  float line1 = ( 1.0 - smoothstep( 0.0, 0.02 + fwidth( h1.x ) * 1.5, h1.x ) ) * far;
  // cells that fire now and then
  // (cell centres sit on a half grid: rounded, or the noise of the arithmetic makes every pixel its own cell)
  float id = hash( floor( h0.yz * vec2( 2.0, 1.1547005 ) + 0.5 ) );
  float fire = smoothstep( 0.988, 1.0, sin( uTime * ( 0.45 + id * 0.7 ) + id * 61.0 ) ) * smoothstep( 0.0, 0.12, h0.x );
  // brightest at the rails it comes from
  float dy = half2.y - abs( mid.y );
  float rail = exp( - dy / 0.12 ) * ( 0.75 + 0.5 * noise( vec2( q.x * 7.0, uTime * 1.7 ) ) );
  float rim = exp( - ( half2.x - abs( mid.x ) ) / 0.05 );
  float graze = pow( 1.0 - across, 3.0 );
  // the middle stays clear enough to read what is behind it, also through two sheets and from across the room
  float calm = mix( 1.0, 0.5, smoothstep( 2.5, 9.0, distance( vWorld, cameraPosition ) ) );
  float lit = line0 * ( 0.15 + 0.62 * vein + 0.9 * glow0 * rail ) * calm + line1 * ( 0.03 + 0.14 * vein ) * calm + glow0 * 0.022;
  vec3 col = LINE * lit * 1.05
           + BODY * ( 0.022 + 0.11 * vein + 0.07 * streak + 0.72 * rail + 0.30 * rim + 0.34 * graze + 0.30 * fire )
           + LINE * ( 0.34 * rail * rail + 0.35 * fire * glow0 );
  col += ( LINE * ( 0.28 + 1.5 * line0 ) + BODY * 0.8 ) * ( wave * mix( 0.35, 1.0, calmNear ) + touch * 0.6 );
  col *= mix( 0.6, 1.0, fade );
  float a = 0.035 + 0.05 * line0 + 0.10 * graze + 0.12 * rail + 0.05 * vein + 0.12 * min( wave + touch, 1.0 );
#else
  // the same sheet with one layer of cells: no noise, rings or depth
  vec3 h0 = hexGrid( p * 3.3 );
  float w0 = fwidth( h0.x );
  float line0 = ( 1.0 - smoothstep( 0.0, 0.016 + w0 * 1.3, h0.x ) ) * ( 1.0 - smoothstep( 0.10, 0.32, w0 ) );
  float rail = exp( - ( half2.y - abs( p.y ) ) / 0.12 );
  float rim = exp( - ( half2.x - abs( p.x ) ) / 0.05 );
  float pulse = 0.5 + 0.5 * sin( p.y * 2.6 - uTime * 1.3 + p.x * 0.7 );
  float graze = pow( 1.0 - across, 3.0 );
  vec3 col = LINE * ( line0 * ( 0.13 + 0.16 * pulse ) + 0.3 * rail * rail ) + BODY * ( 0.03 + 0.72 * rail + 0.3 * rim + 0.34 * graze );
  float a = 0.04 + 0.05 * line0 + 0.10 * graze + 0.12 * rail;
#endif
  // the narrow faces of the slab only close it
  col = mix( BODY * 0.25 + LINE * 0.25, col, faceOn );
  a = mix( 0.1, a, faceOn );
  // refused: amber runs out from the place that was touched and dies out behind its front
  if ( uRefuse.w > 0.0 ) {
    float l = length( p - uRefuse.xy );
    float d = l - uRefuse.z * 5.2;
    float in_ = smoothstep( 0.12, -0.1, d );
    float front = exp( - d * d / 0.018 );
    float r = uRefuse.w * ( in_ * exp( - l * 0.34 ) + front * 0.8 ) * faceOn;
    r *= mix( 0.3, 1.0, calmNear );
    // blue goes out before amber comes up: half of each would be pink
    float lum = dot( col, vec3( 0.4 ) );
    col = col * max( 0.0, 1.0 - 2.2 * r ) + vec3( 1.0, 0.24, 0.012 ) * ( 0.05 + 1.5 * lum + 0.9 * front * uRefuse.w ) * smoothstep( 0.25, 0.8, r );
    a += 0.12 * min( r, 1.0 );
  }
  gl_FragColor = vec4( col, clamp( a, 0.0, 0.6 ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class FieldElement implements GameElement {
  readonly phase = Phase.Trigger;
  readonly def: FieldDef;
  private readonly ctx: ElementCtx;
  private readonly mat: THREE.ShaderMaterial;
  private readonly min: THREE.Vector3;
  private readonly max: THREE.Vector3;
  private readonly refuse = new THREE.Vector4(0, 0, 9, 0);
  private slotMat: THREE.MeshBasicMaterial | null = null;
  private model: StaticModel | null = null;
  /** The sheet runs along X (thin in Z) or along Z. */
  private readonly alongX: boolean;
  private readonly ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));
  private readonly touches = Array.from({ length: TOUCHES }, () => new THREE.Vector4(0, 0, 0, 0));
  private nextRipple = 0;
  private playerSide = 0;
  private readonly leaning = new Set<string>();

  constructor(ctx: ElementCtx, def: FieldDef) {
    this.ctx = ctx;
    this.def = def;
    const [x, y, z] = def.pos;
    const [sx, sy, sz] = def.size;
    ctx.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(x, y, z).setCollisionGroups(GROUPS.field),
    );
    const r = CONFIG.PLAYER_RADIUS;
    this.min = new THREE.Vector3(x - sx / 2 - r, y - sy / 2 - r, z - sz / 2 - r);
    this.max = new THREE.Vector3(x + sx / 2 + r, y + sy / 2 + r, z + sz / 2 + r);
    this.alongX = sx >= sz;
    this.mat = ctx.bin.add(addsLight(new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { HQ: getMaterialQuality() === 'low' ? 0 : 1 },
      uniforms: {
        uTime: { value: 0 },
        uRefuse: { value: this.refuse },
        uHalf: { value: new THREE.Vector3(sx / 2, sy / 2, sz / 2) },
        uThin: { value: new THREE.Vector3(this.alongX ? 0 : 1, 0, this.alongX ? 1 : 0) },
        uRipple: { value: this.ripples },
        uTouch: { value: this.touches },
      },
      transparent: true,
      depthWrite: false,
      // front faces only: the depth is in the shader
      side: THREE.FrontSide,
    }), true));
    const geo = ctx.bin.add(new THREE.BoxGeometry(sx, sy, sz));
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.name = `field:${def.id}`;
    mesh.position.set(x, y, z);
    mesh.renderOrder = 5;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // the lines (both layers of them) belong to the sheet, not to the wall behind it; a pixel more on either side, so that nothing of
    // them stays there
    mesh.userData.motion = ctx.bin.add(sheetMotion(`uniform vec3 uHalf;\nuniform vec3 uThin;\n${GRID}`, /* glsl */ `
      vec3 D = normalize( vWorld - cameraPosition );
      vec2 p = inPlane( vLocal ), slant = inPlane( D ) / max( abs( dot( D, uThin ) ), 0.12 );
      float a = hexGrid( p * 3.3 ).x, b = hexGrid( ( p + slant * dot( uHalf, uThin ) * 2.0 ) * 3.3 + 0.5 ).x;
      float wa = fwidth( a ), wb = fwidth( b );
      if ( abs( dot( vLocal, uThin ) ) < dot( uHalf, uThin ) - 1e-4 ) discard;
      if ( wa < 0.24 && ( a < 0.016 + wa * 2.6 || b < 0.02 + wb * 2.0 ) ) own = 1.0;`, { uHalf: this.mat.uniforms.uHalf, uThin: this.mat.uniforms.uThin }));
    ctx.root.add(mesh);
    this.buildEmitters();
  }

  /**
   * Projector rails along the bottom and top edges of a thin vertical curtain (visual only, kept
   * inside the field's own volume so they never poke into a bridge passing beneath it), with a
   * glowing emitter slot facing the curtain.
   */
  private buildEmitters(): void {
    const [x, y, z] = this.def.pos;
    const [sx, sy, sz] = this.def.size;
    const thin = Math.min(sx, sz);
    const long = Math.max(sx, sz);
    if (sy < 0.8 || thin > 0.35 || long < 0.4) return;
    const { ctx, alongX } = this;
    const RH = 0.05;
    const RD = Math.max(0.1, thin + 0.04);
    const k = new Mesher();
    const slots = new Mesher();
    const turn = alongX ? 0 : Math.PI / 2;
    for (const top of [false, true]) {
      // local frame of a rail: X along it, +Y towards the curtain
      k.at([x, y + (top ? sy / 2 : -sy / 2), z], new THREE.Quaternion().setFromEuler(new THREE.Euler(top ? Math.PI : 0, turn, 0, 'YXZ')), () => {
        const w = RD / 2;
        k.side('metal', [[w, 0], [w, 0.022], [w - 0.016, 0.044], [0.022, RH - 0.002], [0.022, RH - 0.012], [-0.022, RH - 0.012], [-0.022, RH - 0.002], [-w + 0.016, 0.044], [-w, 0.022], [-w, 0]], -long / 2 + 0.03, long / 2 - 0.03, { edge: 0, r: [0, 0.004, 0.004, 0.001, 0, 0, 0.001, 0.004, 0.004, 0], color: '#666f78', turn: true });
        // cast end blocks and a row of coil housings
        for (const e of [-1, 1]) {
          k.box('paint', [0.062, RH + 0.006, RD + 0.012], [e * (long / 2 - 0.031), (RH + 0.006) / 2, 0], { r: 0.006, color: '#23282e' });
          for (const f of [-1, 1]) k.screw([e * (long / 2 - 0.031), RH * 0.55, f * (RD / 2 + 0.006)], 0.006, 'metal', '#dfe3e7', [0, f > 0 ? 0 : Math.PI, 0]);
        }
        const n = Math.max(1, Math.round((long - 0.3) / 0.42));
        for (let i = 0; i < n; i++) {
          const cx = -(long - 0.3) / 2 + ((long - 0.3) * (i + 0.5)) / n;
          for (const f of [-1, 1]) k.at([cx, 0.0265, f * (w - 0.002)], [0, f > 0 ? 0 : Math.PI, 0], () => {
            k.box('paint', [0.13, 0.03, 0.009], [0, 0, 0.0045], { r: 0.0025, color: '#23282e', skip: 'nz' });
            for (let j = -2; j <= 2; j++) k.box('metal', [0.004, 0.02, 0.003], [j * 0.019, 0, 0.0095], { r: 0, color: '#a86a3c', skip: 'nz' });
          });
          // arrow-shaped nozzles in the slot
          k.at([cx, RH - 0.011, 0], [-Math.PI / 2, 0, 0], () => k.prism('metal', polyPath([[-0.014, -0.019], [0.014, -0.019], [0.006, 0], [0.014, 0.019], [-0.014, 0.019], [-0.006, 0]]), 0, 0.008, { edge: 0, color: '#cfd5da', back: false }));
        }
        slots.at([x, y + (top ? sy / 2 : -sy / 2), z], new THREE.Quaternion().setFromEuler(new THREE.Euler(top ? Math.PI : 0, turn, 0, 'YXZ')), () => {
          slots.quad('slot', long - 0.13, 0.026, [0, RH - 0.0105, 0], { rot: [-Math.PI / 2, 0, 0] });
        });
      });
    }
    this.slotMat = ctx.bin.add(liveLamp(new THREE.MeshBasicMaterial({ color: SLOT.clone() })));
    const sm = new THREE.Mesh(ctx.bin.add(slots.geometry('slot')!), this.slotMat);
    sm.name = 'barrier-slots';
    sm.userData.giEmissive = SLOT_BAKE;
    ctx.root.add(sm);
    this.model = new StaticModel(ctx.root, k, new THREE.Matrix4());
  }

  prime(): void {
    this.model?.ensure();
  }

  update(): void {
    if (!this.ctx.grab.held) return;
    const f = this.ctx.player.feet;
    const cy = f.y + PLAYER_CENTER;
    if (f.x > this.min.x && f.x < this.max.x && f.z > this.min.z && f.z < this.max.z && cy > this.min.y && cy < this.max.y) {
      const at = this.ctx.grab.held.mesh.position;
      const [px, py, pz] = this.def.pos;
      this.refuse.set(this.alongX ? at.x - px : at.z - pz, at.y - py, 0, 1);
      this.poke(at.x, at.y, at.z, 1.3);
      this.ctx.grab.reject();
      this.ctx.audio.play('fieldReject');
      this.ctx.ui.toast(MSG_REJECT, { kind: 'warn', ms: 2800 });
    }
  }

  /** Start a ring at a world position on the sheet. */
  poke(x: number, y: number, z: number, strength = 1): void {
    const [px, py, pz] = this.def.pos;
    this.ripples[this.nextRipple].set(this.alongX ? x - px : z - pz, y - py, 0, strength);
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
  }

  /** Somebody walking through, props leaning on the sheet: visual only. */
  private sense(): void {
    const [px, py, pz] = this.def.pos;
    const [sx, sy, sz] = this.def.size;
    const thin = Math.min(sx, sz) / 2, long = Math.max(sx, sz) / 2;
    const f = this.ctx.player.feet;
    const d = this.alongX ? f.z - pz : f.x - px;
    const u = this.alongX ? f.x - px : f.z - pz;
    const side = d > 0 ? 1 : -1;
    const inside = Math.abs(u) < long + 0.2 && f.y < py + sy / 2 && f.y + 1.7 > py - sy / 2;
    if (inside && Math.abs(d) < 0.6 && this.playerSide === -side) {
      this.poke(f.x, f.y + 1.25, f.z);
      this.poke(f.x, f.y + 0.4, f.z, 0.55);
    }
    this.playerSide = Math.abs(d) < 2 ? side : 0;
    let n = 0;
    for (const p of this.ctx.props.list) {
      if (n >= TOUCHES) break;
      const m = p.mesh.position;
      const dt = Math.max(0, Math.abs(this.alongX ? m.z - pz : m.x - px) - thin);
      const c = p.spec.collider;
      const R = p.scale * (c.shape === 'box' ? 0.62 * Math.hypot(c.half[0], c.half[1], c.half[2]) : c.radius);
      const v = m.y - py, w = this.alongX ? m.x - px : m.z - pz;
      const near = 1 - clamp((dt - R) / 0.12, 0, 1);
      if (near <= 0 || Math.abs(w) > long + R || Math.abs(v) > sy / 2 + R) {
        this.leaning.delete(p.id);
        continue;
      }
      this.touches[n++].set(w, v, Math.sqrt(Math.max(R * R - dt * dt, 0.0016)), near);
      if (!this.leaning.has(p.id)) {
        this.leaning.add(p.id);
        this.poke(m.x, m.y, m.z, 0.8);
      }
    }
    for (; n < TOUCHES; n++) this.touches[n].w = 0;
  }

  render(dt: number, time: number): void {
    this.refuse.z += dt;
    this.refuse.w = Math.max(0, 1 - this.refuse.z / 0.75);
    for (const r of this.ripples) {
      r.z += dt;
      if (r.z > 2.2) r.w = 0;
    }
    this.sense();
    const hq = getMaterialQuality() === 'low' ? 0 : 1;
    if (this.mat.defines.HQ !== hq) { // the tier was changed in the menu
      this.mat.defines.HQ = hq;
      this.mat.needsUpdate = true;
    }
    this.mat.uniforms.uTime.value = time;
    // the rails draw more current while it answers
    if (this.slotMat) this.slotMat.color.copy(SLOT).multiplyScalar(0.94 + 0.06 * Math.sin(time * 3.3) + this.refuse.w * 0.8);
  }

  dispose(): void {
    this.model?.dispose();
  }
}
