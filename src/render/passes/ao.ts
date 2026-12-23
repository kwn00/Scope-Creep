/**
 * Ambient occlusion: horizon-based "ground truth" AO (Jimenez et al. 2016) at half resolution with the
 * G-buffer normal, blue-noise slices that change every frame, then a separable plane-aware blur.
 *
 * On high / ultra one more slice looks at the last 13 cm only (feet, frames, skirtings), and the second channel holds
 * screen-space contact shadows of the sun.
 *
 * It complements the baked light: a short world radius (contact scale only) and it is applied by the
 * lighting composite to the INDIRECT share of each pixel, with a multi-bounce tint, never to sun
 * light, emissive surfaces or transparent objects.
 */
import * as THREE from 'three';
import { PassVariants, makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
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
uniform vec4 uSun;           // view-space direction to the sun, w = length of the contact ray (m), 0 = off
uniform vec4 uP;             // projection [0], [5], [8], [9]
uniform vec2 uUvToHalf;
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

/**
 * Sun, last centimetres: the shadow map has texels of 1–2 cm and an offset against acne, so feet, cables and
 * papers seem to hover. A short march through the depth buffer closes the gap.
 */
float contact(vec3 P, vec3 N, float z, float jit) {
  float nl = dot(N, uSun.xyz);
  if (uSun.w <= 0.0 || nl <= 0.02 || z > 14.0) return 1.0;
  float len = uSun.w * (1.0 + 0.12 * z);
  vec3 O = P + N * (0.002 + 0.0012 * z);
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + jit) / 8.0;
    vec3 Q = O + uSun.xyz * (len * t * t);
    vec2 uv = (vec2(Q.x * uP.x, Q.y * uP.y) / -Q.z - uP.zw) * 0.5 + 0.5;
    ivec2 q = ivec2(uv * uUvToHalf);
    if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, uHalfMax))) break;
    float d = -Q.z - texelFetch(tZ, q, 0).r;
    if (d > 0.001 + 0.0015 * z && d < 0.05 + 0.02 * z) { occ = 1.0 - smoothstep(0.6, 1.0, t); break; }
  }
  return 1.0 - occ * (1.0 - smoothstep(9.0, 14.0, z));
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
  float fallMul = -1.0 / (0.6 * radius);
  const float fallAdd = 0.4 / 0.6 + 1.0;
  float vis = 0.0, near = 1.0;
  // one slice more than asked for: contact scale. Feet, frames and cables a few centimetres across disappear in the
  // wide slices, but they are what makes a thing stand on the floor.
  for (int s = 0; s <= SLICES; s++) {
    bool fine = s == SLICES;
    if (fine) {
      #ifdef CONTACT
        float fr = min(0.13, radius);
        rpx = fr * uPxPerMeter / z;
        if (rpx > 40.0) { fr *= 40.0 / rpx; rpx = 40.0; }
        if (rpx < 1.5) break;
        fallMul = -1.0 / (0.6 * fr);
      #else
        break;
      #endif
    }
    float phi = (fine ? fract(xi.x + 0.5) : (float(s) + xi.x) / float(SLICES)) * SC_PI;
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
    float v = pl * 0.25 * ((cosN + 2.0 * a0 * sn - cos(2.0 * a0 - n)) + (cosN + 2.0 * a1 * sn - cos(2.0 * a1 - n)));
    if (fine) near = clamp(v, 0.0, 1.0); else vis += v;
  }
  float ao = clamp(vis / float(SLICES), 0.0, 1.0);
  ao = pow(ao, uPower) * mix(1.0, near, 0.75);
  ao = mix(1.0, ao, small * (1.0 - smoothstep(uFade.x, uFade.y, z)));
  oAO = vec4(ao, contact(P, N, z, 0.3 + 0.7 * xi.y), 0.0, 1.0);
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
  vec2 sum = texelFetch(tAO, p, 0).rg * 0.36;
  float wsum = 0.36;
  float k = 1.0 / (0.012 * z + 0.004);
  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    ivec2 q = clamp(p + uDir * i, ivec2(0), uHalfMax);
    vec3 Q = scViewPos(vec2(q) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, q, 0).r, uProj);
    float w = (abs(i) == 1 ? 0.24 : 0.12) * max(0.0, 1.0 - abs(dot(N, Q - P)) * k);
    sum += texelFetch(tAO, q, 0).rg * w;
    wsum += w;
  }
  oAO = vec4(sum / wsum, 0.0, 1.0);
}`;

export interface AOSettings {
  radius: number;
  /** 0 = every occluder is a wall … 1 = every occluder is a thin sheet. */
  thin: number;
  power: number;
}

export class AOPass {
  private readonly rtA = makeTarget('sc:ao', { type: THREE.UnsignedByteType, format: THREE.RGFormat, linear: false });
  private readonly rtB = makeTarget('sc:aoBlur', { type: THREE.UnsignedByteType, format: THREE.RGFormat, linear: false });
  private readonly ao: PassVariants;
  private readonly contact: boolean;
  private readonly blur: THREE.ShaderMaterial;
  private slices: number;
  private steps: number;

  constructor(slices: number, steps: number, contact: boolean) {
    this.slices = slices;
    this.steps = steps;
    this.contact = contact;
    const shared = {
      tZ: { value: null as THREE.Texture | null },
      tN: { value: null as THREE.Texture | null },
      uProj: { value: new THREE.Vector4() },
      uHalfMap: { value: new THREE.Vector4() },
      uHalfMax: { value: new THREE.Vector2() },
    };
    this.ao = new PassVariants({
      ...shared,
      tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
      uRadius: { value: 0.6 }, uPxPerMeter: { value: 500 }, uThin: { value: 0.1 }, uPower: { value: 1.5 }, uFade: { value: new THREE.Vector2(40, 90) },
      uSun: { value: new THREE.Vector4() }, uP: { value: new THREE.Vector4() }, uUvToHalf: { value: new THREE.Vector2() },
    }, (d, u) => passMaterial('sc:ao', AO_FRAG, u, d));
    this.blur = passMaterial('sc:aoBlur', BLUR_FRAG, { ...shared, tAO: { value: null }, uDir: { value: new THREE.Vector2(1, 0) } });
  }

  get texture(): THREE.Texture { return this.rtA.texture; }

  /** Slices × steps (each step fetches both directions). */
  get samples(): number { return this.slices * this.steps * 2; }

  setQuality(slices: number, steps: number): void {
    this.slices = slices;
    this.steps = steps;
  }

  /** The version with so many slices and steps, and the blur. */
  materials(slices: number, steps: number): THREE.ShaderMaterial[] {
    return [this.material(slices, steps), this.blur];
  }

  private material(slices: number, steps: number): THREE.ShaderMaterial {
    return this.ao.get(this.contact ? { SLICES: slices, STEPS: steps, CONTACT: 1 } : { SLICES: slices, STEPS: steps });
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

  render(r: THREE.WebGLRenderer, fs: FullScreen, z: THREE.Texture, n: THREE.Texture, proj: THREE.Vector4, halfMap: THREE.Vector4, projection: THREE.Matrix4, phase: THREE.Vector2, sun: THREE.Vector4, fullW: number, fullH: number): void {
    const p5 = projection.elements[5];
    const u = this.ao.uniforms;
    u.tZ.value = z;
    u.tN.value = n;
    (u.uProj.value as THREE.Vector4).copy(proj);
    (u.uHalfMap.value as THREE.Vector4).copy(halfMap);
    u.uPxPerMeter.value = 0.5 * p5 * this.rtA.height;
    (u.uNoisePhase.value as THREE.Vector2).copy(phase);
    (u.uSun.value as THREE.Vector4).copy(sun);
    (u.uP.value as THREE.Vector4).set(projection.elements[0], p5, projection.elements[8], projection.elements[9]);
    (u.uUvToHalf.value as THREE.Vector2).set(fullW / 2, fullH / 2);
    fs.draw(r, this.material(this.slices, this.steps), this.rtA);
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
