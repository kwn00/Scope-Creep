/**
 * Ambient occlusion: horizon-based "ground truth" AO (Jimenez et al. 2016) at half resolution with the
 * G-buffer normal, blue-noise slices that change every frame, then a separable plane-aware blur.
 *
 * It complements the baked light: a short world radius (contact scale only) and it is applied by the
 * lighting composite to the INDIRECT share of each pixel, with a multi-bounce tint, never to sun
 * light, emissive surfaces or transparent objects.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NOISE_GLSL, blueNoiseTexture } from '../noise';

const AO_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oAO;
uniform highp sampler2D tZ;
uniform highp sampler2D tN;
uniform vec4 uProj;
uniform vec4 uHalfMap;
uniform ivec2 uHalfMax;
uniform float uRadius;
uniform float uPxPerMeter;   // half-res pixels per metre at 1 m
uniform float uThin;
uniform float uPower;
uniform vec2 uFade;
${NOISE_GLSL}

vec3 posAt(ivec2 p) {
  p = clamp(p, ivec2(0), uHalfMax);
  return scViewPos(vec2(p) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, p, 0).r, uProj);
}
float fastAcos(float x) {
  float a = abs(x);
  float r = (-0.156583 * a + 1.5707963) * sqrt(max(1.0 - a, 0.0));
  return x >= 0.0 ? r : SC_PI - r;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(tN, p, 0);
  vec3 P = posAt(p);
  float z = -P.z;
  oAO = vec4(1.0);
  if (g.z < 0.0 || z > uFade.y) return;
  // tiny push towards the eye: depth precision must not occlude flat surfaces
  P *= 0.9992;
  vec3 V = normalize(-P);
  vec3 N = scOctDecode(g.xy);
  float radius = uRadius;
  float rpx = radius * uPxPerMeter / z;
  if (rpx > 96.0) { radius *= 96.0 / rpx; rpx = 96.0; }
  float small = clamp((rpx - 1.0) / 2.0, 0.0, 1.0);
  if (small <= 0.0) return;
  vec2 xi = scNoise2(gl_FragCoord.xy);
  float fallMul = -1.0 / (0.6 * radius), fallAdd = 0.4 / 0.6 + 1.0;
  float vis = 0.0;
  for (int s = 0; s < SLICES; s++) {
    float phi = (float(s) + xi.x) * (SC_PI / float(SLICES));
    vec2 om = vec2(cos(phi), sin(phi));
    vec3 dir = vec3(om, 0.0);
    vec3 ortho = dir - dot(dir, V) * V;
    vec3 axis = normalize(cross(ortho, V));
    vec3 pn = N - axis * dot(N, axis);
    float pl = max(length(pn), 1e-4);
    float cosN = clamp(dot(pn, V) / pl, 0.0, 1.0);
    float n = sign(dot(ortho, pn)) * fastAcos(cosN);
    float low0 = cos(n + SC_PI * 0.5), low1 = cos(n - SC_PI * 0.5);
    float h0 = low0, h1 = low1;
    for (int i = 0; i < STEPS; i++) {
      float t = (float(i) + fract(xi.y + float(s) * 0.618034)) / float(STEPS);
      t = t * t;
      ivec2 o = ivec2(round(om * max(t * rpx, 1.0 + float(i))));
      vec3 d0 = posAt(p + o) - P, d1 = posAt(p - o) - P;
      float l0 = length(d0), l1 = length(d1);
      float c0 = mix(low0, dot(d0, V) / max(l0, 1e-4), clamp(l0 * fallMul + fallAdd, 0.0, 1.0));
      float c1 = mix(low1, dot(d1, V) / max(l1, 1e-4), clamp(l1 * fallMul + fallAdd, 0.0, 1.0));
      // things are not infinitely thick: a horizon that drops again releases part of the occlusion
      h0 = c0 > h0 ? c0 : mix(h0, c0, uThin);
      h1 = c1 > h1 ? c1 : mix(h1, c1, uThin);
    }
    float a0 = -fastAcos(clamp(h1, -1.0, 1.0)), a1 = fastAcos(clamp(h0, -1.0, 1.0));
    float sn = sin(n);
    vis += pl * 0.25 * ((cosN + 2.0 * a0 * sn - cos(2.0 * a0 - n)) + (cosN + 2.0 * a1 * sn - cos(2.0 * a1 - n)));
  }
  float ao = clamp(vis / float(SLICES), 0.0, 1.0);
  ao = pow(ao, uPower);
  ao = mix(1.0, ao, small * (1.0 - smoothstep(uFade.x, uFade.y, z)));
  oAO = vec4(ao, 0.0, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oAO;
uniform sampler2D tAO;
uniform highp sampler2D tZ;
uniform highp sampler2D tN;
uniform vec4 uProj;
uniform vec4 uHalfMap;
uniform ivec2 uHalfMax;
uniform ivec2 uDir;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float z = texelFetch(tZ, p, 0).r;
  vec3 P = scViewPos(vec2(p) * uHalfMap.xy + uHalfMap.zw, z, uProj);
  vec3 N = scOctDecode(texelFetch(tN, p, 0).xy);
  float sum = texelFetch(tAO, p, 0).r * 0.36, wsum = 0.36;
  float k = 1.0 / (0.012 * z + 0.004);
  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    ivec2 q = clamp(p + uDir * i, ivec2(0), uHalfMax);
    vec3 Q = scViewPos(vec2(q) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, q, 0).r, uProj);
    float w = (abs(i) == 1 ? 0.24 : 0.12) * max(0.0, 1.0 - abs(dot(N, Q - P)) * k);
    sum += texelFetch(tAO, q, 0).r * w;
    wsum += w;
  }
  oAO = vec4(sum / wsum, 0.0, 0.0, 1.0);
}`;

export interface AOSettings {
  radius: number;
  /** 0 = every occluder is a wall … 1 = every occluder is a thin sheet. */
  thin: number;
  power: number;
}

export class AOPass {
  private readonly rtA = makeTarget('sc:ao', { type: THREE.UnsignedByteType, format: THREE.RedFormat, linear: false });
  private readonly rtB = makeTarget('sc:aoBlur', { type: THREE.UnsignedByteType, format: THREE.RedFormat, linear: false });
  private readonly ao: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private slices: number;
  private steps: number;

  constructor(slices: number, steps: number) {
    this.slices = slices;
    this.steps = steps;
    const shared = {
      tZ: { value: null as THREE.Texture | null },
      tN: { value: null as THREE.Texture | null },
      uProj: { value: new THREE.Vector4() },
      uHalfMap: { value: new THREE.Vector4() },
      uHalfMax: { value: new THREE.Vector2() },
    };
    this.ao = passMaterial('sc:ao', AO_FRAG, {
      ...shared,
      tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
      uRadius: { value: 0.6 }, uPxPerMeter: { value: 500 }, uThin: { value: 0.1 }, uPower: { value: 1.5 }, uFade: { value: new THREE.Vector2(40, 90) },
    }, { SLICES: slices, STEPS: steps });
    this.blur = passMaterial('sc:aoBlur', BLUR_FRAG, { ...shared, tAO: { value: null }, uDir: { value: new THREE.Vector2(1, 0) } });
  }

  get texture(): THREE.Texture { return this.rtA.texture; }

  /** Slices × steps (each step fetches both directions). */
  get samples(): number { return this.slices * this.steps * 2; }

  setQuality(slices: number, steps: number): void {
    if (slices === this.slices && steps === this.steps) return;
    this.slices = slices;
    this.steps = steps;
    this.ao.defines.SLICES = slices;
    this.ao.defines.STEPS = steps;
    this.ao.needsUpdate = true;
  }

  configure(s: AOSettings, fade: THREE.Vector2): void {
    const u = this.ao.uniforms;
    u.uRadius.value = s.radius;
    u.uThin.value = s.thin;
    u.uPower.value = s.power;
    (u.uFade.value as THREE.Vector2).copy(fade);
  }

  setSize(w: number, h: number): void {
    this.rtA.setSize(w, h);
    this.rtB.setSize(w, h);
    (this.ao.uniforms.uHalfMax.value as THREE.Vector2).set(w - 1, h - 1);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, z: THREE.Texture, n: THREE.Texture, proj: THREE.Vector4, halfMap: THREE.Vector4, p5: number, phase: THREE.Vector2): void {
    const u = this.ao.uniforms;
    u.tZ.value = z;
    u.tN.value = n;
    (u.uProj.value as THREE.Vector4).copy(proj);
    (u.uHalfMap.value as THREE.Vector4).copy(halfMap);
    u.uPxPerMeter.value = 0.5 * p5 * this.rtA.height;
    (u.uNoisePhase.value as THREE.Vector2).copy(phase);
    fs.draw(r, this.ao, this.rtA);
    const b = this.blur.uniforms;
    b.tAO.value = this.rtA.texture;
    (b.uDir.value as THREE.Vector2).set(1, 0);
    fs.draw(r, this.blur, this.rtB);
    b.tAO.value = this.rtB.texture;
    (b.uDir.value as THREE.Vector2).set(0, 1);
    fs.draw(r, this.blur, this.rtA);
  }

  bytes(): number { return targetBytes(this.rtA) + targetBytes(this.rtB); }

  dispose(): void {
    this.rtA.dispose();
    this.rtB.dispose();
    this.ao.dispose();
    this.blur.dispose();
  }
}
