/**
 * Dust motes that light up where the sun shines through the room (high / ultra): a few hundred points in a box
 * that wraps around the camera, lit in the vertex shader from the sun's shadow map and the light volume.
 * Drawn into the lit target with its depth buffer, before the temporal resolve.
 *
 * Cost: 600 vertices with two texture reads, a few pixels each; nothing outside of beams (degenerate points).
 * `time` stands still in test mode, so screenshots are reproducible.
 */
import * as THREE from 'three';
import type { LightVolume } from './volumetric';

const COUNT = 640;

const VERT = /* glsl */ `
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec3 uAhead;
uniform float uTime;
uniform vec4 uView;          // pixels per metre at 1 m, near fade, gain, ambient gain
uniform highp sampler2DShadow tShadow;
uniform mat4 uShadowMatrix;
uniform vec3 uSunColor;
uniform vec3 uToSun;
#ifdef USE_VOLUME
  uniform highp sampler3D tVolume;
  uniform vec3 uVolMin;
  uniform vec3 uVolInvSize;
#endif
in vec4 aSeed;
out vec3 vLight;
void main() {
  float slow = 0.35 + aSeed.w;
  vec3 drift = vec3(0.018, -0.011, 0.013) * slow * uTime
    + vec3(sin(uTime * 0.31 * slow + aSeed.x * 40.0), sin(uTime * 0.23 + aSeed.y * 40.0) * 0.7, cos(uTime * 0.27 * slow + aSeed.z * 40.0)) * 0.05;
  vec3 c = uCam + uAhead;
  vec3 o = fract(aSeed.xyz + (drift - c) / uBox) - 0.5;
  vec3 p = c + o * uBox;
  vec4 v = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * v;
  float z = -v.z;
  vec3 s = (uShadowMatrix * vec4(p, 1.0)).xyz;
  float lit = 0.0;
  if (all(greaterThan(s, vec3(0.0))) && all(lessThan(s, vec3(1.0)))) lit = textureLod(tShadow, vec3(s.xy, s.z - 0.0006), 0.0);
  float mu = dot(normalize(p - uCam), uToSun);
  float phase = 0.35 + 1.6 * pow(max(mu, 0.0), 6.0);   // glint against the light
  vLight = uSunColor * lit * phase * uView.z;
  #ifdef USE_VOLUME
    vLight += textureLod(tVolume, clamp((p - uVolMin) * uVolInvSize, 0.0, 1.0), 0.0).rgb * uView.w;
  #endif
  vec3 e = abs(o) * 2.0;
  float fade = smoothstep(0.25, 0.7, z) * (1.0 - smoothstep(0.75, 1.0, max(e.x, max(e.y, e.z))));
  // most motes are far below a pixel: keep the size at one and scale the light with the area instead
  float d = mix(0.0009, 0.0028, aSeed.w * aSeed.w) * uView.x / max(z, 0.05);
  float px = clamp(d, 1.5, 7.0);
  vLight *= fade * min(1.0, d * d / (px * px)) * (0.4 + aSeed.w);
  gl_PointSize = px + 1.0;
  if (z < 0.1 || max(vLight.r, max(vLight.g, vLight.b)) < 1e-4) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
in vec3 vLight;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = 1.0 - smoothstep(0.35, 1.0, dot(q, q));
  oColor = vec4(vLight * a, 0.0);
}`;

export interface DustFrame {
  sun: { light: THREE.DirectionalLight; toSun: THREE.Vector3 };
  volume: LightVolume | null;
  strength: number;
  time: number;
  height: number;
}

export class DustPass {
  private readonly scene = new THREE.Scene();
  private readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.BufferGeometry();
    const seed = new Float32Array(COUNT * 4);
    let s = 7;
    for (let i = 0; i < seed.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      seed[i] = (s >>> 8) / 16777216;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.mat = new THREE.ShaderMaterial({
      name: 'sc:dust', glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(8, 5, 8) }, uAhead: { value: new THREE.Vector3() }, uTime: { value: 0 }, uView: { value: new THREE.Vector4() },
        tShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uSunColor: { value: new THREE.Color() }, uToSun: { value: new THREE.Vector3() },
        tVolume: { value: null }, uVolMin: { value: new THREE.Vector3() }, uVolInvSize: { value: new THREE.Vector3() },
      },
      transparent: true, depthWrite: false, depthTest: true, toneMapped: false, fog: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.points);
  }

  /** With or without a light volume: fixed for a level. */
  material(volume: boolean): THREE.ShaderMaterial {
    if (('USE_VOLUME' in this.mat.defines) !== volume) {
      this.mat.defines = volume ? { USE_VOLUME: 1 } : {};
      this.mat.needsUpdate = true;
    }
    return this.mat;
  }

  render(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, target: THREE.WebGLRenderTarget, f: DustFrame): void {
    const shadow = f.sun.light.shadow?.map?.depthTexture ?? null;
    if (!shadow || shadow.compareFunction == null) return;
    const vol = f.volume;
    this.material(!!vol);
    const u = this.mat.uniforms;
    (u.uCam.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(u.uAhead.value as THREE.Vector3).multiplyScalar(2.6);
    u.uTime.value = f.time;
    (u.uView.value as THREE.Vector4).set(0.5 * f.height * camera.projectionMatrix.elements[5], 0, 0.3 * f.strength, 0.05 * f.strength);
    u.tShadow.value = shadow;
    (u.uShadowMatrix.value as THREE.Matrix4).copy(f.sun.light.shadow.matrix);
    (u.uSunColor.value as THREE.Color).copy(f.sun.light.color).multiplyScalar(f.sun.light.intensity);
    (u.uToSun.value as THREE.Vector3).copy(f.sun.toSun);
    if (vol) {
      u.tVolume.value = vol.texture;
      (u.uVolMin.value as THREE.Vector3).copy(vol.min);
      const inv = u.uVolInvSize.value as THREE.Vector3;
      inv.copy(vol.max).sub(vol.min);
      inv.set(1 / Math.max(inv.x, 1e-3), 1 / Math.max(inv.y, 1e-3), 1 / Math.max(inv.z, 1e-3));
    }
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    r.render(this.scene, camera);
    r.autoClear = auto;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
