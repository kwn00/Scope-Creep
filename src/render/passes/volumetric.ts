/**
 * Light in the air, half resolution (high / ultra).
 *
 * Marches each view ray through an exponential height haze and gathers (a) sun light, tested against
 * the sun's own shadow map, with a forward-scattering phase, so shafts appear exactly where light comes
 * through a window, and (b) ambient light: the level's baked light volume when there is one (soft
 * pools under fluorescent tubes, darkness between them), else a constant haze colour.
 *
 * Blue-noise ray offsets + a small depth-aware blur + the temporal resolve hide the 14 steps.
 * `extinction` and the sun's brightness are separate controls: shafts can glow without the room
 * turning foggy.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NOISE_GLSL, blueNoiseTexture } from '../noise';
import type { HazeSettings } from './lighting';

const MARCH_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oFog;
uniform highp sampler2D tZ;
uniform vec4 uProj;
uniform vec4 uHalfMap;
uniform mat4 uCamWorld;
uniform vec4 uHaze;            // extinction, base height, falloff, max distance
uniform vec3 uAmbient;
#ifdef USE_SUN
  uniform highp sampler2DShadow tShadow;
  uniform mat4 uShadowMatrix;
  uniform vec3 uSunColor;      // irradiance × artistic gain
  uniform vec3 uToSun;
  uniform vec2 uPhase;         // g, depth bias
#endif
#ifdef USE_VOLUME
  uniform highp sampler3D tVolume;
  uniform vec3 uVolMin;
  uniform vec3 uVolInvSize;
  uniform float uVolGain;
#endif
${NOISE_GLSL}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 vp = scViewPos(vec2(px) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, px, 0).r, uProj);
  vec3 ro = uCamWorld[3].xyz;
  vec3 rd = mat3(uCamWorld) * vp;
  float len = length(rd);
  rd /= max(len, 1e-4);
  float dist = min(len, uHaze.w);
  float ds = dist / float(STEPS);
  float jit = scNoise(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  float T = 1.0;
  #ifdef USE_SUN
    float g = uPhase.x;
    float c = dot(rd, uToSun);
    float phase = (1.0 - g * g) / (4.0 * SC_PI * pow(max(1.0 + g * g - 2.0 * g * c, 1e-3), 1.5));
    vec3 sun = uSunColor * phase;
  #endif
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * ((float(i) + jit) * ds);
    float sigma = uHaze.x * exp(-max(p.y - uHaze.y, 0.0) * uHaze.z);
    vec3 L = uAmbient;
    #ifdef USE_VOLUME
      vec3 vq = (p - uVolMin) * uVolInvSize;
      vec3 vi = step(vec3(0.0), vq) * step(vq, vec3(1.0));
      L += textureLod(tVolume, clamp(vq, 0.0, 1.0), 0.0).rgb * (uVolGain * vi.x * vi.y * vi.z);
    #endif
    #ifdef USE_SUN
      vec4 sc = uShadowMatrix * vec4(p, 1.0);
      vec3 s = sc.xyz / sc.w;
      vec2 in01 = step(vec2(0.0), s.xy) * step(s.xy, vec2(1.0));
      L += sun * (textureLod(tShadow, vec3(clamp(s.xy, 0.0, 1.0), min(s.z + uPhase.y, 1.0)), 0.0) * in01.x * in01.y);
    #endif
    float a = 1.0 - exp(-sigma * ds);
    sum += L * a * T;
    T *= 1.0 - a;
  }
  oFog = vec4(sum, T);
}`;

const BLUR_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oFog;
uniform sampler2D tFog;
uniform highp sampler2D tZ;
uniform ivec2 uDir;
uniform ivec2 uHalfMax;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float z = texelFetch(tZ, px, 0).r;
  float k = 1.0 / (0.08 * z + 0.05);
  vec4 sum = texelFetch(tFog, px, 0) * 0.28;
  float ws = 0.28;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    ivec2 q = clamp(px + uDir * i, ivec2(0), uHalfMax);
    float w = exp(-float(i * i) * 0.16) * 0.28 * max(0.0, 1.0 - abs(texelFetch(tZ, q, 0).r - z) * k);
    sum += texelFetch(tFog, q, 0) * w;
    ws += w;
  }
  oFog = sum / ws;
}`;

const APPLY_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tFog;
uniform highp sampler2D tZ;
uniform highp sampler2D tNormal;
uniform vec4 uHalfMap;
uniform ivec2 uHalfMax;
void main() {
  float z = texelFetch(tNormal, ivec2(gl_FragCoord.xy), 0).w;
  vec2 hp = (vUv - uHalfMap.zw) / uHalfMap.xy;
  vec2 f = fract(hp);
  ivec2 h0 = ivec2(floor(hp));
  float k = 1.0 / (0.1 * z + 0.05);
  vec4 sum = vec4(0.0);
  float ws = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    ivec2 q = clamp(h0 + o, ivec2(0), uHalfMax);
    vec2 b = mix(1.0 - f, f, vec2(o));
    float w = (b.x * b.y + 1e-3) * (max(0.0, 1.0 - abs(texelFetch(tZ, q, 0).r - z) * k) + 1e-3);
    sum += texelFetch(tFog, q, 0) * w;
    ws += w;
  }
  oColor = sum / ws; // blended: dst · T + in-scattered light
}`;

/** Baked light volume (docs/GRAPHICS.md §3): rgb = direction-averaged irradiance / π, linear. */
export interface LightVolume {
  texture: THREE.Data3DTexture;
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** Multiplier that turns stored values into linear radiance (default 1). */
  scale?: number;
}

/** Extinction-independent brightness of a shaft at `shafts` = 1: clearly visible, floor stays readable. */
const SHAFT_UNIT = 0.017;

export interface VolumetricSettings {
  /** Shaft brightness (0 = off) and forward-scattering anisotropy. */
  sun: number;
  anisotropy: number;
  /** Gain of the light volume / the constant haze colour. */
  ambient: number;
}

export interface VolumetricFrame {
  z: THREE.Texture;
  gNormal: THREE.Texture;
  proj: THREE.Vector4;
  halfMap: THREE.Vector4;
  camWorld: THREE.Matrix4;
  phase: THREE.Vector2;
  haze: HazeSettings;
  settings: VolumetricSettings;
  sun: { light: THREE.DirectionalLight; toSun: THREE.Vector3 } | null;
  volume: LightVolume | null;
}

export class VolumetricPass {
  private readonly rtA = makeTarget('sc:fog', { linear: false });
  private readonly rtB = makeTarget('sc:fogBlur', { linear: false });
  private readonly march: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly apply: THREE.ShaderMaterial;
  private key = '';
  private readonly steps: number;

  constructor(steps: number) {
    this.steps = steps;
    const tZ = { value: null as THREE.Texture | null };
    const uHalfMap = { value: new THREE.Vector4() };
    const uHalfMax = { value: new THREE.Vector2() };
    this.march = passMaterial('sc:volumetric', MARCH_FRAG, {
      tZ, uHalfMap, uProj: { value: new THREE.Vector4() }, uCamWorld: { value: new THREE.Matrix4() },
      uHaze: { value: new THREE.Vector4() }, uAmbient: { value: new THREE.Color() },
      tShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uSunColor: { value: new THREE.Color() }, uToSun: { value: new THREE.Vector3(0, 1, 0) }, uPhase: { value: new THREE.Vector2(0.4, -0.0008) },
      tVolume: { value: null }, uVolMin: { value: new THREE.Vector3() }, uVolInvSize: { value: new THREE.Vector3(1, 1, 1) }, uVolGain: { value: 1 },
      tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
    }, { STEPS: steps });
    this.blur = passMaterial('sc:volumetricBlur', BLUR_FRAG, { tFog: { value: null }, tZ, uDir: { value: new THREE.Vector2(1, 0) }, uHalfMax });
    this.apply = passMaterial('sc:volumetricApply', APPLY_FRAG, { tFog: { value: null }, tZ, tNormal: { value: null }, uHalfMap, uHalfMax }, {}, {
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
    });
  }

  get texture(): THREE.Texture { return this.rtA.texture; }

  setSize(w: number, h: number): void {
    this.rtA.setSize(w, h);
    this.rtB.setSize(w, h);
    (this.blur.uniforms.uHalfMax.value as THREE.Vector2).set(w - 1, h - 1);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, target: THREE.WebGLRenderTarget, f: VolumetricFrame): void {
    const light = f.sun?.light ?? null;
    const shadow = light && light.visible && light.intensity > 0 && f.settings.sun > 0 ? light.shadow?.map?.depthTexture ?? null : null;
    const useSun = !!shadow && shadow.compareFunction != null;
    const useVol = !!f.volume;
    const key = `${useSun ? 1 : 0}${useVol ? 1 : 0}`;
    if (key !== this.key) {
      this.key = key;
      const d: Record<string, number> = { STEPS: this.steps };
      if (useSun) d.USE_SUN = 1;
      if (useVol) d.USE_VOLUME = 1;
      this.march.defines = d;
      this.march.needsUpdate = true;
    }
    const u = this.march.uniforms;
    u.tZ.value = f.z;
    (u.uProj.value as THREE.Vector4).copy(f.proj);
    (u.uHalfMap.value as THREE.Vector4).copy(f.halfMap);
    (u.uCamWorld.value as THREE.Matrix4).copy(f.camWorld);
    (u.uNoisePhase.value as THREE.Vector2).copy(f.phase);
    const h = f.haze;
    (u.uHaze.value as THREE.Vector4).set(h.density, h.baseHeight, Math.max(0, h.falloff), h.maxDist);
    (u.uAmbient.value as THREE.Color).set(h.color).multiplyScalar(h.intensity * (useVol ? 0.15 : 1));
    if (useSun && light && f.sun) {
      u.tShadow.value = shadow;
      (u.uShadowMatrix.value as THREE.Matrix4).copy(light.shadow.matrix);
      // the gain is relative to the extinction, so shafts keep their brightness when density changes
      (u.uSunColor.value as THREE.Color).copy(light.color).multiplyScalar((light.intensity * f.settings.sun * SHAFT_UNIT) / Math.max(h.density, 1e-4));
      (u.uToSun.value as THREE.Vector3).copy(f.sun.toSun);
      (u.uPhase.value as THREE.Vector2).set(f.settings.anisotropy, light.shadow.bias - 0.0004);
    }
    if (f.volume) {
      const v = f.volume;
      u.tVolume.value = v.texture;
      (u.uVolMin.value as THREE.Vector3).copy(v.min);
      const inv = u.uVolInvSize.value as THREE.Vector3;
      inv.copy(v.max).sub(v.min);
      inv.set(1 / Math.max(inv.x, 1e-3), 1 / Math.max(inv.y, 1e-3), 1 / Math.max(inv.z, 1e-3));
      u.uVolGain.value = f.settings.ambient * (v.scale ?? 1);
    }
    fs.draw(r, this.march, this.rtA);
    const b = this.blur.uniforms;
    b.tFog.value = this.rtA.texture;
    (b.uDir.value as THREE.Vector2).set(1, 0);
    fs.draw(r, this.blur, this.rtB);
    b.tFog.value = this.rtB.texture;
    (b.uDir.value as THREE.Vector2).set(0, 1);
    fs.draw(r, this.blur, this.rtA);
    const a = this.apply.uniforms;
    a.tFog.value = this.rtA.texture;
    a.tNormal.value = f.gNormal;
    fs.draw(r, this.apply, target, false);
  }

  bytes(): number { return targetBytes(this.rtA) * 2; }

  dispose(): void {
    this.rtA.dispose();
    this.rtB.dispose();
    this.march.dispose();
    this.blur.dispose();
    this.apply.dispose();
  }
}
