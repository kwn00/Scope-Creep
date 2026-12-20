/**
 * Scope barrier: translucent animated field. Props collide with it (and held placement treats it
 * as solid) but the player walks through. Walking in while carrying something "fizzes" the item
 * back to where it was picked up.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import type { FieldDef, Txt } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { merge, metricBox, qualityLevel } from '../../art/geom';
import { PLAYER_CENTER } from '../player';
import { Phase, type ElementCtx, type GameElement } from './types';

const MSG_REJECT: Txt = {
  en: 'Scope barrier: nothing gets carried across. The item went back where it was.',
  ko: '스코프 장벽: 물건은 가지고 넘어갈 수 없어요. 원래 자리로 돌아갔어요.',
};

const SLOT_HDR = 2.6;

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

/**
 * Energy curtain: hexagonal cells (world-space, per face), fresnel rim, rising scan band, fine
 * scanlines, per-cell sparkle pulses, bright box edges and a soft shimmer. HQ = 0 keeps the cheap
 * look (diagonal stripes) for the low tier.
 */
const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uFlash;
uniform vec3 uHalf;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float hexDist(vec2 p) {
  p = abs(p);
  return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
}
// .x: distance to the cell edge (0 at the edge), .yz: cell id
vec3 hexGrid(vec2 uv) {
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(uv, r) - h;
  vec2 b = mod(uv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  return vec3(0.5 - hexDist(gv), uv - gv);
}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = abs(dot(V, N));
  float fres = pow(1.0 - ndv, 2.5);
  // in-plane coordinates (metres) of this face
  vec3 an = abs(N);
  vec2 p = an.x > an.y && an.x > an.z ? vWorld.zy : (an.y > an.z ? vWorld.xz : vWorld.xy);
  // distance to the box edges within this face
  vec3 d = uHalf - abs(vLocal);
  float faceAxis = min(d.x, min(d.y, d.z));
  float e2 = d.x == faceAxis ? min(d.y, d.z) : (d.y == faceAxis ? min(d.x, d.z) : min(d.x, d.y));
  float edge = 1.0 - smoothstep(0.0, 0.05, e2);
  float edgeSoft = 1.0 - smoothstep(0.0, 0.35, e2);
#if HQ
  vec3 hx = hexGrid(p * 3.4 + vec2(0.0, uTime * 0.05));
  float fw = fwidth(hx.x) * 1.5;
  float line = 1.0 - smoothstep(0.0, 0.035 + fw, hx.x);
  line *= 1.0 - smoothstep(0.08, 0.3, fw * 2.0); // fade out where cells get sub-pixel (no moiré)
  float cellId = hash(hx.yz);
  float pulse = smoothstep(0.985, 1.0, sin(uTime * (0.6 + cellId) + cellId * 61.0));
  float cellFill = pulse * (1.0 - smoothstep(0.0, 0.45, hx.x) * 0.4);
  float band = exp(-pow(fract(vWorld.y * 0.22 - uTime * 0.28) - 0.5, 2.0) * 90.0);
  float scan = pow(0.5 + 0.5 * sin(vWorld.y * 70.0 - uTime * 5.0), 6.0);
  float shimmer = noise(p * 2.5 + vec2(uTime * 0.25, -uTime * 0.4));
  float a = 0.075 + 0.17 * line * (0.5 + 0.5 * shimmer) + 0.3 * fres + 0.6 * edge + 0.1 * edgeSoft
          + 0.09 * band + 0.03 * scan + 0.18 * cellFill + 0.4 * uFlash;
  vec3 col = uColor * (0.6 + 0.9 * line + 1.2 * band + 1.8 * edge + 1.5 * cellFill + 0.3 * shimmer)
           + vec3(0.55, 0.85, 1.0) * (edge * 0.8 + uFlash * 1.5 + line * uFlash);
#else
  float s = fract((vWorld.x + vWorld.y * 0.8 + vWorld.z) * 2.2 - uTime * 0.45);
  float stripe = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.42, 0.5, s));
  float shimmer = 0.5 + 0.5 * sin(vWorld.y * 9.0 + uTime * 3.1);
  float a = 0.05 + 0.10 * stripe + 0.22 * fres + 0.35 * edge + 0.05 * shimmer + 0.35 * uFlash;
  vec3 col = uColor * (0.7 + 0.6 * stripe + 0.8 * edge) + vec3(0.6, 0.8, 1.0) * uFlash;
#endif
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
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
  private flash = 0;
  private slotMat: THREE.MeshBasicMaterial | null = null;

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
    const q = qualityLevel();
    this.mat = ctx.bin.add(new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { HQ: q >= 1 ? 1 : 0 },
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#5fb4ff') },
        uFlash: { value: 0 },
        uHalf: { value: new THREE.Vector3(sx / 2, sy / 2, sz / 2) },
      },
      transparent: true,
      depthWrite: false,
      // front faces only: a thin curtain shows one layer, not two (props behind stay legible)
      side: q >= 1 ? THREE.FrontSide : THREE.DoubleSide,
    }));
    const geo = ctx.bin.add(new THREE.BoxGeometry(sx, sy, sz));
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.name = `field:${def.id}`;
    mesh.position.set(x, y, z);
    mesh.renderOrder = 5;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    ctx.root.add(mesh);
    this.buildEmitters(q);
  }

  /**
   * Projector rails along the bottom and top edges of a thin vertical curtain (visual only, kept
   * inside the field's own volume so they never poke into a bridge passing beneath it), with a
   * glowing emitter slot facing the curtain.
   */
  private buildEmitters(q: number): void {
    const [x, y, z] = this.def.pos;
    const [sx, sy, sz] = this.def.size;
    const thin = Math.min(sx, sz);
    const long = Math.max(sx, sz);
    if (q < 1 || sy < 0.8 || thin > 0.35 || long < 0.4) return;
    const bin = this.ctx.bin;
    const alongX = sx >= sz;
    const RH = 0.05;
    const RD = Math.max(0.1, thin + 0.04);
    const railMat = bin.add(new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.38, metalness: 0.7 }));
    this.slotMat = bin.add(new THREE.MeshBasicMaterial({ color: new THREE.Color('#5fb4ff').multiplyScalar(SLOT_HDR), toneMapped: false }));
    const rails: THREE.BufferGeometry[] = [];
    const slots: THREE.BufferGeometry[] = [];
    for (const top of [false, true]) {
      const yc = top ? y + sy / 2 - RH / 2 : y - sy / 2 + RH / 2;
      rails.push(metricBox(alongX ? long : RD, RH, alongX ? RD : long, 0.008, 2).translate(x, yc, z));
      // end caps
      for (const e of [-1, 1]) {
        const ex = alongX ? x + e * (long / 2 - 0.03) : x;
        const ez = alongX ? z : z + e * (long / 2 - 0.03);
        rails.push(metricBox(alongX ? 0.06 : RD + 0.02, RH + 0.02, alongX ? RD + 0.02 : 0.06, 0.006, 2).translate(ex, yc, ez));
      }
      const sy2 = top ? yc - RH / 2 - 0.001 : yc + RH / 2 + 0.001;
      slots.push(new THREE.BoxGeometry(alongX ? long - 0.14 : 0.022, 0.004, alongX ? 0.022 : long - 0.14).translate(x, sy2, z));
    }
    const rm = new THREE.Mesh(bin.add(merge(rails)), railMat);
    rm.castShadow = true;
    rm.receiveShadow = true;
    this.ctx.root.add(rm);
    const sm = new THREE.Mesh(bin.add(merge(slots)), this.slotMat);
    this.ctx.root.add(sm);
  }

  update(): void {
    if (!this.ctx.grab.held) return;
    const f = this.ctx.player.feet;
    const cy = f.y + PLAYER_CENTER;
    if (f.x > this.min.x && f.x < this.max.x && f.z > this.min.z && f.z < this.max.z && cy > this.min.y && cy < this.max.y) {
      this.ctx.grab.reject();
      this.ctx.audio.play('fieldReject');
      this.ctx.ui.toast(MSG_REJECT, { kind: 'warn', ms: 2800 });
      this.flash = 1;
    }
  }

  render(dt: number, time: number): void {
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uFlash.value = this.flash;
    if (this.slotMat) this.slotMat.color.setRGB(0.37, 0.7, 1).multiplyScalar(SLOT_HDR * (0.85 + 0.15 * Math.sin(time * 3.3) + this.flash));
  }
}
