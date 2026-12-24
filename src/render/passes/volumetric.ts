/**
 * Light in the air, half resolution (high / ultra).
 *
 * Marches each view ray through an exponential height haze and gathers (a) sun light, tested against
 * the sun's own shadow map, with a forward-scattering phase, so shafts appear exactly where light comes
 * through a window, and (b) ambient light: the level's baked light volume when there is one (soft
 * pools under fluorescent tubes, darkness between them), else a constant haze colour. The march ends where the
 * ray leaves the level, so all steps go to air that can hold a shaft.
 *
 * Two things are not marched, because closed forms are cleaner and cheaper: the beams of single lamps (up to
 * 8 cones, each with a few samples inside its own stretch of the ray) and low-lying mist (a thin exponential
 * layer with drifting noise).
 *
 * Blue-noise ray offsets + a small depth-aware blur + the temporal resolve hide the 14 steps.
 * `extinction` and the sun's brightness are separate controls: shafts can glow without the room
 * turning foggy.
 */
import * as THREE from 'three';
import { PassVariants, makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NOISE_GLSL, blueNoiseTexture } from '../noise';
import { AIR_OWN, type HazeSettings } from './lighting';

/** Lamps whose beams are drawn at once (the ones that matter most from where the camera is). */
export const MAX_CONES = 8;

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
  const float uVolMargin = 0.02;
#endif
#ifdef USE_CONES
  uniform vec4 uConePos[${MAX_CONES}];    // xyz, cos² of the half angle
  uniform vec4 uConeDir[${MAX_CONES}];    // axis, length (m)
  uniform vec3 uConeColor[${MAX_CONES}];  // candela × gain
  uniform int uCones;
#endif
#ifdef USE_MIST
  uniform highp sampler3D tNoise3;
  uniform vec4 uMist;            // floor, height, density, time
  uniform vec3 uMistColor;
#endif
${NOISE_GLSL}

#ifdef USE_CONES
/** Light scattered towards the eye by one lamp's cone, along ro + t rd, t < far. */
vec3 coneLight(int i, vec3 ro, vec3 rd, float far, float jit) {
  vec3 A = uConeDir[i].xyz;
  float c2 = uConePos[i].w, L = uConeDir[i].w;
  vec3 co = ro - uConePos[i].xyz;
  float dv = dot(rd, A), cv = dot(co, A);
  float a = dv * dv - c2, b = dv * cv - dot(rd, co) * c2, c = cv * cv - dot(co, co) * c2;
  float disc = b * b - a * c;
  if (disc <= 0.0) return vec3(0.0);
  float sq = sqrt(disc);
  float t0 = (-b - sq) / a, t1 = (-b + sq) / a;
  if (t0 > t1) { float q = t0; t0 = t1; t1 = q; }
  // the double cone: keep the stretch on the lamp's side
  float h0 = cv + dv * t0, h1 = cv + dv * t1;
  if (h0 < 0.0 && h1 < 0.0) return vec3(0.0);
  if (a > 0.0) { // looking along the beam: one end is open
    if (dv > 0.0) { t0 = t1; t1 = 1e4; } else { t1 = t0; t0 = -1e4; }
  }
  if (abs(dv) > 1e-4) { // cut at the length of the cone and at the lamp itself
    float e0 = (0.04 - cv) / dv, e1 = (L - cv) / dv;
    t0 = max(t0, min(e0, e1));
    t1 = min(t1, max(e0, e1));
  } else if (cv < 0.04 || cv > L) return vec3(0.0);
  t0 = max(t0, 0.0);
  t1 = min(t1, far);
  if (t1 <= t0) return vec3(0.0);
  float sum = 0.0, ds = (t1 - t0) / 5.0;
  for (int k = 0; k < 5; k++) {
    vec3 p = co + rd * (t0 + (float(k) + jit) * ds);
    float d2 = dot(p, p), h = dot(p, A);
    // soft rim, soft end
    float rim = clamp((h * h / d2 - c2) / (1.0 - c2), 0.0, 1.0);
    sum += rim * (2.0 - rim) / (d2 + 0.3) * (1.0 - smoothstep(0.55, 1.0, h / L));
  }
  return uConeColor[i] * (sum * ds);
}
#endif

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 vp = scViewPos(vec2(px) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, px, 0).r, uProj);
  vec3 ro = uCamWorld[3].xyz;
  vec3 rd = mat3(uCamWorld) * vp;
  float len = length(rd);
  rd /= max(len, 1e-4);
  float dist = min(len, uHaze.w);
  #ifdef USE_VOLUME
    vec3 q0 = (- uVolMargin - (ro - uVolMin) * uVolInvSize) / (rd * uVolInvSize);
    vec3 q1 = (1.0 + uVolMargin - (ro - uVolMin) * uVolInvSize) / (rd * uVolInvSize);
    vec3 qm = max(q0, q1);
    dist = clamp(min(qm.x, min(qm.y, qm.z)), 0.5, dist);
  #endif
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
  vec3 room = uAmbient;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * ((float(i) + jit) * ds);
    float sigma = uHaze.x * exp(-max(p.y - uHaze.y, 0.0) * uHaze.z);
    #ifdef USE_VOLUME
      // its cells are half a metre wide: one look-up between two steps serves both
      if ((i & 1) == 0) {
        vec3 vq = (p + rd * (0.5 * ds) - uVolMin) * uVolInvSize;
        vec3 vi = step(vec3(0.0), vq) * step(vq, vec3(1.0));
        room = uAmbient + textureLod(tVolume, clamp(vq, 0.0, 1.0), 0.0).rgb * (uVolGain * vi.x * vi.y * vi.z);
      }
    #endif
    vec3 L = room;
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
  #ifdef USE_CONES
    for (int i = 0; i < ${MAX_CONES}; i++) {
      if (i >= uCones) break;
      sum += coneLight(i, ro, rd, len, jit) * uHaze.x;
    }
  #endif
  #ifdef USE_MIST
  {
    // optical depth of an exponential layer along the ray, broken up by noise that is read where the ray is in it
    float k = 1.0 / uMist.y, y0 = ro.y - uMist.x, ry = abs(rd.y) < 1e-3 ? (rd.y < 0.0 ? -1e-3 : 1e-3) : rd.y;
    float far = min(len, 60.0);
    // stretch of the ray below four layer heights
    float top = 4.0 * uMist.y;
    float ta = y0 > top ? (ry < 0.0 ? (top - y0) / ry : far) : 0.0;
    float tb = min(far, y0 <= top && ry > 0.0 ? (top - y0) / ry : far);
    if (tb > ta) {
      float n = 0.0;
      for (int i = 0; i < 4; i++) {
        vec3 p = ro + rd * mix(ta, tb, (float(i) + jit) * 0.25);
        vec3 q = vec3(p.x, p.y * 1.6, p.z);
        n += textureLod(tNoise3, q * 0.11 + vec3(0.012, 0.0, 0.007) * uMist.w, 0.0).r * 0.65
           + textureLod(tNoise3, q * 0.37 + vec3(-0.02, 0.01, 0.016) * uMist.w, 0.0).r * 0.35;
      }
      n = smoothstep(0.32, 0.72, n * 0.25);
      float ya = max(y0 + ry * ta, 0.0), yb = max(y0 + ry * tb, 0.0);
      float od = abs(yb - ya) < 1e-3 ? exp(-ya * k) * (tb - ta) : abs(exp(-yb * k) - exp(-ya * k)) / (k * abs(ry));
      float m = 1.0 - exp(-od * uMist.z * (0.25 + 1.5 * n));
      vec3 L = uAmbient;
      #ifdef USE_VOLUME
        vec3 pm = ro + rd * mix(ta, tb, 0.6);
        pm.y = max(pm.y, uMist.x + 0.3);
        L = textureLod(tVolume, clamp((pm - uVolMin) * uVolInvSize, 0.0, 1.0), 0.0).rgb;
      #endif
      sum = sum * (1.0 - 0.5 * m) + L * uMistColor * (m * T);
      T *= 1.0 - m;
    }
  }
  #endif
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

/** A lamp's visible beam. */
export interface LightCone {
  pos: THREE.Vector3;
  /** Unit vector. */
  dir: THREE.Vector3;
  /** Half angle (radians) and reach (m). */
  angle: number;
  length: number;
  /** Candela × artistic gain, linear RGB. */
  color: THREE.Color;
}

/** Extinction-independent brightness of a shaft at `shafts` = 1: clearly visible, floor stays readable. */
const SHAFT_UNIT = 0.05;
/** Share of a lamp's intensity scattered towards the eye per metre and unit of haze density. */
const CONE_UNIT = 0.4;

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
  cones: readonly LightCone[];
  mist: { floor: number; height: number; density: number; color: string } | null;
  /** Seconds; 0 in test mode. */
  time: number;
}

const NOISE3 = 32;
let noise3: THREE.Data3DTexture | null = null;
/** Tiling smooth noise, 32³ bytes, made once. */
function noiseVolume(): THREE.Data3DTexture {
  if (noise3) return noise3;
  const n = NOISE3;
  const grid = (period: number, seed: number): ((x: number, y: number, z: number) => number) => {
    const v = new Float32Array(period ** 3);
    let s = seed;
    for (let i = 0; i < v.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      v[i] = (s >>> 8) / 16777216;
    }
    const at = (x: number, y: number, z: number): number => v[(x % period) + period * ((y % period) + period * (z % period))];
    const f = (t: number): number => t * t * (3 - 2 * t);
    return (x, y, z) => {
      const p = [x, y, z].map((c) => (c / n) * period);
      const [i, j, k] = p.map(Math.floor);
      const [a, b, c] = p.map((q) => f(q - Math.floor(q)));
      const mix = (u: number, w: number, t: number): number => u + (w - u) * t;
      const row = (jj: number, kk: number): number => mix(at(i, jj, kk), at(i + 1, jj, kk), a);
      return mix(mix(row(j, k), row(j + 1, k), b), mix(row(j, k + 1), row(j + 1, k + 1), b), c);
    };
  };
  const a = grid(4, 11);
  const b = grid(8, 23);
  const d = new Uint8Array(n ** 3);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[x + n * (y + n * z)] = 255 * (0.62 * a(x, y, z) + 0.38 * b(x, y, z));
  const t = new THREE.Data3DTexture(d, n, n, n);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.name = 'sc:mistNoise';
  t.needsUpdate = true;
  return (noise3 = t);
}

export class VolumetricPass {
  private readonly rtA = makeTarget('sc:fog', { linear: false });
  private readonly rtB = makeTarget('sc:fogBlur', { linear: false });
  private readonly march: PassVariants;
  private readonly blur: THREE.ShaderMaterial;
  private readonly apply: THREE.ShaderMaterial;
  private readonly steps: number;

  constructor(steps: number) {
    this.steps = steps;
    const tZ = { value: null as THREE.Texture | null };
    const uHalfMap = { value: new THREE.Vector4() };
    const uHalfMax = { value: new THREE.Vector2() };
    this.march = new PassVariants({
      tZ, uHalfMap, uProj: { value: new THREE.Vector4() }, uCamWorld: { value: new THREE.Matrix4() },
      uHaze: { value: new THREE.Vector4() }, uAmbient: { value: new THREE.Color() },
      tShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uSunColor: { value: new THREE.Color() }, uToSun: { value: new THREE.Vector3(0, 1, 0) }, uPhase: { value: new THREE.Vector2(0.4, -0.0008) },
      tVolume: { value: null }, uVolMin: { value: new THREE.Vector3() }, uVolInvSize: { value: new THREE.Vector3(1, 1, 1) }, uVolGain: { value: 1 },
      tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
      uConePos: { value: Array.from({ length: MAX_CONES }, () => new THREE.Vector4()) }, uConeDir: { value: Array.from({ length: MAX_CONES }, () => new THREE.Vector4()) },
      uConeColor: { value: Array.from({ length: MAX_CONES }, () => new THREE.Color()) }, uCones: { value: 0 },
      tNoise3: { value: null }, uMist: { value: new THREE.Vector4() }, uMistColor: { value: new THREE.Color() },
    }, (d, u) => passMaterial('sc:volumetric', MARCH_FRAG, u, d));
    this.blur = passMaterial('sc:volumetricBlur', BLUR_FRAG, { tFog: { value: null }, tZ, uDir: { value: new THREE.Vector2(1, 0) }, uHalfMax });
    this.apply = passMaterial('sc:volumetricApply', APPLY_FRAG, { tFog: { value: null }, tZ, tNormal: { value: null }, uHalfMap, uHalfMax }, {}, {
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
    });
  }

  get texture(): THREE.Texture { return this.rtA.texture; }

  /** Fill the uniforms with the cones that contribute most to this view. */
  private pick(f: VolumetricFrame): number {
    if (!f.cones.length) return 0;
    const e = f.camWorld.elements;
    const best = this.best;
    best.length = 0;
    for (const c of f.cones) {
      const x = c.pos.x + c.dir.x * c.length * 0.4 - e[12];
      const y = c.pos.y + c.dir.y * c.length * 0.4 - e[13];
      const z = c.pos.z + c.dir.z * c.length * 0.4 - e[14];
      const d = Math.hypot(x, y, z);
      // behind the camera and too far to reach into the picture
      if (-(x * e[8] + y * e[9] + z * e[10]) < -c.length) continue;
      best.push({ c, w: (c.color.r + c.color.g + c.color.b) / (d * d + 4) });
    }
    best.sort((a, b) => b.w - a.w);
    const n = Math.min(MAX_CONES, best.length);
    const u = this.march.uniforms;
    for (let i = 0; i < n; i++) {
      const c = best[i].c;
      const cs = Math.cos(Math.min(c.angle, 1.4));
      (u.uConePos.value as THREE.Vector4[])[i].set(c.pos.x, c.pos.y, c.pos.z, cs * cs);
      (u.uConeDir.value as THREE.Vector4[])[i].set(c.dir.x, c.dir.y, c.dir.z, c.length);
      // the last ones fade in and out instead of popping when others overtake them
      const fade = best.length > MAX_CONES ? Math.min(1, Math.max(0, best[i].w / best[MAX_CONES].w - 1) * 3) : 1;
      (u.uConeColor.value as THREE.Color[])[i].copy(c.color).multiplyScalar(CONE_UNIT * f.settings.ambient * fade);
    }
    return n;
  }
  private readonly best: Array<{ c: LightCone; w: number }> = [];

  private material(sun: boolean, volume: boolean, cones: boolean, mist: boolean): THREE.ShaderMaterial {
    const d: Record<string, number> = { STEPS: this.steps };
    if (sun) d.USE_SUN = 1;
    if (volume) d.USE_VOLUME = 1;
    if (cones) d.USE_CONES = 1;
    if (mist) d.USE_MIST = 1;
    return this.march.get(d);
  }

  /** What a level with these features draws with. */
  materials(sun: boolean, volume: boolean, cones: boolean, mist: boolean): THREE.ShaderMaterial[] {
    return [this.material(sun, volume, cones, mist), this.blur, this.apply];
  }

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
    const cones = this.pick(f);
    const mist = f.mist && f.mist.density > 0 ? f.mist : null;
    const u = this.march.uniforms;
    u.uCones.value = cones;
    if (mist) {
      u.tNoise3.value = noiseVolume();
      (u.uMist.value as THREE.Vector4).set(mist.floor, Math.max(0.05, mist.height), mist.density * 0.5, f.time);
      (u.uMistColor.value as THREE.Color).set(mist.color);
    }
    u.tZ.value = f.z;
    (u.uProj.value as THREE.Vector4).copy(f.proj);
    (u.uHalfMap.value as THREE.Vector4).copy(f.halfMap);
    (u.uCamWorld.value as THREE.Matrix4).copy(f.camWorld);
    (u.uNoisePhase.value as THREE.Vector2).copy(f.phase);
    const h = f.haze;
    (u.uHaze.value as THREE.Vector4).set(h.density, h.baseHeight, Math.max(0, h.falloff), h.maxDist);
    (u.uAmbient.value as THREE.Color).set(h.color).multiplyScalar(h.intensity * (useVol ? AIR_OWN : 1));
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
    fs.draw(r, this.material(useSun, useVol, f.cones.length > 0, !!mist), this.rtA);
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
