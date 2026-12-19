/**
 * Scope barrier: translucent animated field. Props collide with it (and held placement treats it
 * as solid) but the player walks through. Walking in while carrying something "fizzes" the item
 * back to where it was picked up.
 */
import * as THREE from 'three';
import { CONFIG } from '../../config';
import type { FieldDef, Txt } from '../../types';
import { RAPIER, GROUPS } from '../physics';
import { PLAYER_CENTER } from '../player';
import { Phase, type ElementCtx, type GameElement } from './types';

const MSG_REJECT: Txt = {
  en: 'Scope barrier: nothing gets carried across. The item went back where it was.',
  ko: '스코프 장벽: 물건은 가지고 넘어갈 수 없어요. 원래 자리로 돌아갔어요.',
};

const VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uFlash;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - abs(dot(V, normalize(vNormalW))), 2.0);
  float s = fract((vWorld.x + vWorld.y * 0.8 + vWorld.z) * 2.2 - uTime * 0.45);
  float stripe = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.42, 0.5, s));
  vec2 e2 = min(vUv, 1.0 - vUv);
  float edge = 1.0 - smoothstep(0.0, 0.035, min(e2.x, e2.y));
  float shimmer = 0.5 + 0.5 * sin(vWorld.y * 9.0 + uTime * 3.1);
  float a = 0.05 + 0.10 * stripe + 0.22 * fres + 0.35 * edge + 0.05 * shimmer + 0.35 * uFlash;
  vec3 col = uColor * (0.7 + 0.6 * stripe + 0.8 * edge) + vec3(0.6, 0.8, 1.0) * uFlash;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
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
    this.mat = ctx.bin.add(new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#5fb4ff') },
        uFlash: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    const geo = ctx.bin.add(new THREE.BoxGeometry(sx, sy, sz));
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.name = `field:${def.id}`;
    mesh.position.set(x, y, z);
    mesh.renderOrder = 5;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    ctx.root.add(mesh);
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
  }
}
