/**
 * Lighting composite, drawn between the opaque and the transparent objects:
 *
 *   lit = (colour − conf·probeSpecular) · AO(indirect share) · contact shadow(sun's share) + SSR · reflectance
 *
 * AO and SSR come in at half resolution and are upsampled with depth and normal weights (SSR also with roughness and reflectance). The result is
 * the target the transparent objects blend onto, so glass, lasers and decals are never occluded and
 * what is behind a pane already has its reflections.
 */
import * as THREE from 'three';
import { PassVariants, passMaterial, type FullScreen } from '../fullscreen';
import type { LightVolume } from './volumetric';

const LIGHTING_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tColor;
uniform highp sampler2D tNormal;
uniform sampler2D tSpec;
uniform vec4 uProj;
#if defined(USE_AO) || defined(USE_SSR)
  uniform highp sampler2D tZ;
  uniform highp sampler2D tN;
  uniform vec4 uHalfMap;
  uniform ivec2 uHalfMax;
#endif
#ifdef USE_AO
  uniform sampler2D tAO;
  uniform float uAO;
#endif
#ifdef USE_SSR
  uniform sampler2D tSSR;
  uniform sampler2D tRadiance;
  uniform vec2 uSSR;           // strength, roughness without traced reflections
#endif
#ifdef USE_HAZE
  uniform mat4 uCamWorld;
  uniform vec3 uHazeColor;
  uniform vec4 uHaze;          // density, base height, falloff, max distance
  #ifdef USE_VOLUME
    uniform highp sampler3D tVolume;   // the level's baked light in the air
    uniform vec3 uVolMin;
    uniform vec3 uVolInvSize;
    uniform float uVolGain;
  #endif
#endif

/**
 * Where two walls or panels meet without sharing vertices the rasteriser leaves pinholes, and pieces that do not quite touch
 * leave a crack: the bright sky behind the level shines through as sparks and lines. In a sealed level (g.y = 1, see
 * sealBackdrop()) every bit of backdrop is such a gap and takes the nearest surface, up to two pixels wide; what is wider
 * stays dark. In an open one only a single pixel with surfaces all around counts, bars and slats keep their sky.
 */
ivec2 patchHole(ivec2 px, bool sealed) {
  float l = texelFetch(tNormal, px - ivec2(1, 0), 0).w, r = texelFetch(tNormal, px + ivec2(1, 0), 0).w;
  float d = texelFetch(tNormal, px - ivec2(0, 1), 0).w, u = texelFetch(tNormal, px + ivec2(0, 1), 0).w;
  if (!sealed) return max(max(l, r), max(d, u)) < 100.0 && abs(l - r) < 0.05 * l ? px + ivec2(1, 0) : px;
  if (l > 0.0 && l < 100.0) return px - ivec2(1, 0);
  if (r > 0.0 && r < 100.0) return px + ivec2(1, 0);
  if (d > 0.0 && d < 100.0) return px - ivec2(0, 1);
  return u > 0.0 && u < 100.0 ? px + ivec2(0, 1) : px;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(tNormal, px, 0);
  if (g.z < -1.5 && g.w > 150.0) { // the backdrop, not a pane
    px = patchHole(px, g.y > 0.5);
    g = texelFetch(tNormal, px, 0);
  }
  vec3 col = max(texelFetch(tColor, px, 0).rgb, vec3(0.0));
  vec4 s = texelFetch(tSpec, px, 0);

  #if defined(USE_AO) || defined(USE_SSR)
  if (g.z >= 0.0) {
    float z = g.w;
    vec3 N = scOctDecode(g.xy);
    vec2 hp = (vUv - uHalfMap.zw) / uHalfMap.xy;
    vec2 f = fract(hp);
    ivec2 h0 = ivec2(floor(hp));
    vec2 ao = vec2(0.0);
    float wsum = 0.0, wssr = 0.0, refl = scLum(s.rgb * s.rgb);
    vec4 ssr = vec4(0.0);
    float best = 1e9;
    ivec2 nearest = clamp(h0, ivec2(0), uHalfMax);
    float tol = 1.0 / (0.025 * z + 0.01);
    #ifdef USE_SSR
      bool shiny = g.z < uSSR.y;
    #endif
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1);
      ivec2 q = clamp(h0 + o, ivec2(0), uHalfMax);
      float dz = abs(texelFetch(tZ, q, 0).r - z);
      if (dz < best) { best = dz; nearest = q; }
      vec2 b = mix(1.0 - f, f, vec2(o));
      // slanted surfaces change depth quickly: relax the depth test with the grazing angle
      float w = (b.x * b.y + 1e-3) * max(0.0, 1.0 - dz * tol * max(0.15, N.z));
      vec4 hn = texelFetch(tN, q, 0);
      float same = max(0.05, dot(N, scOctDecode(hn.xy)));
      w *= same;
      wsum += w;
      #ifdef USE_AO
        ao += texelFetch(tAO, q, 0).rg * w;
      #endif
      #ifdef USE_SSR
        if (shiny) {
          // the same face of the same material: a metal edge one pixel wide must not take the reflection (none) of the plaster
          // beside it, nor the dark side of a bar that of its bright side
          same *= same;
          w *= same * same;
          w *= max(0.01, 1.0 - abs(hn.z - g.z) * 5.0) * max(0.01, 1.0 - abs(hn.w - refl) * 4.0);
          ssr += texelFetch(tSSR, q, 0) * w;
          wssr += w;
        }
      #endif
    }
    if (wsum > 1e-4) {
      ao /= wsum;
      ssr /= max(wssr, 1e-9);
    } else {
      #ifdef USE_AO
        ao = texelFetch(tAO, nearest, 0).rg;
      #endif
      #ifdef USE_SSR
        if (shiny) ssr = texelFetch(tSSR, nearest, 0);
      #endif
    }
    #ifdef USE_SSR
      float conf = clamp(ssr.a, 0.0, 1.0) * uSSR.x;
      if (conf > 0.0) col = max(col - texelFetch(tRadiance, px, 0).rgb * conf, vec3(0.0));
    #endif
    #ifdef USE_AO
      // multi-bounce: occluded light bounces around in the crevice and picks up the surface colour
      vec3 alb = 0.55 * col / max(max(col.r, max(col.g, col.b)), 1e-4);
      vec3 a = 2.0404 * alb - 0.3324, b2 = -4.7951 * alb + 0.6417, c = 2.7552 * alb + 0.6903;
      vec3 mb = max(vec3(ao.x), ((ao.x * a + b2) * ao.x + c) * ao.x);
      // indirect light is occluded from all around, the sun's share by what stands in its way
      col *= mix(vec3(1.0), mb, s.a * uAO) * (1.0 - (1.0 - s.a) * (1.0 - ao.y));
    #endif
    #ifdef USE_SSR
      col += ssr.rgb * uSSR.x * s.rgb * s.rgb;
    #endif
  }
  #endif

  #ifdef USE_HAZE
    // analytic height haze (tiers / moments without ray-marched light)
    vec3 vp = scViewPos(vUv, g.w, uProj);
    vec3 rd = mat3(uCamWorld) * vp;
    float len = length(rd);
    float dist = min(len, uHaze.w);
    rd /= max(len, 1e-4);
    vec3 air = uHazeColor;
    #ifdef USE_VOLUME
      // The same light as in the marched version (volumetric.ts), looked up twice on the way, and only in the air of the level: else a
      // dark room would lie behind a pale veil, and change its colour when the governor switches between the two.
      vec3 ro = uCamWorld[3].xyz;
      vec3 q0 = (-0.02 - (ro - uVolMin) * uVolInvSize) / (rd * uVolInvSize), q1 = (1.02 - (ro - uVolMin) * uVolInvSize) / (rd * uVolInvSize);
      vec3 qm = max(q0, q1);
      dist = clamp(min(qm.x, min(qm.y, qm.z)), 0.5, dist);
      for (int i = 0; i < 2; i++) air += textureLod(tVolume, clamp((ro + rd * (dist * (0.22 + 0.5 * float(i))) - uVolMin) * uVolInvSize, 0.0, 1.0), 0.0).rgb * (0.5 * uVolGain);
    #endif
    float ry = abs(rd.y) < 1e-3 ? 1e-3 : rd.y;
    float amount = uHaze.x * exp(-(uCamWorld[3].y - uHaze.y) * uHaze.z) * (1.0 - exp(-dist * ry * uHaze.z)) / (ry * uHaze.z);
    col = mix(col, air, 1.0 - exp(-max(amount, 0.0)));
  #endif
  oColor = vec4(col, 1.0);
}`;

/** Share of the haze's own colour where the baked light says how bright the air is (volumetric.ts uses the same). */
export const AIR_OWN = 0.15;

export interface HazeSettings { color: string; intensity: number; density: number; baseHeight: number; falloff: number; maxDist: number }

export interface LightingInputs {
  main: THREE.WebGLRenderTarget;
  z: THREE.Texture | null;
  n: THREE.Texture | null;
  ao: THREE.Texture | null;
  ssr: THREE.Texture | null;
  proj: THREE.Vector4;
  halfMap: THREE.Vector4;
  halfW: number;
  halfH: number;
  camWorld: THREE.Matrix4;
  haze: HazeSettings | null;
  /** Baked light in the air and its gain; null: the haze has a colour of its own. */
  volume: LightVolume | null;
  volumeGain: number;
  aoStrength: number;
  ssrStrength: number;
  /** Roughness from which nothing is traced. */
  ssrRoughest: number;
}

export class LightingPass {
  private readonly mats = new PassVariants({
      tColor: { value: null }, tNormal: { value: null }, tSpec: { value: null }, tRadiance: { value: null },
      tZ: { value: null }, tN: { value: null }, tAO: { value: null }, tSSR: { value: null },
      uProj: { value: new THREE.Vector4() }, uHalfMap: { value: new THREE.Vector4() }, uHalfMax: { value: new THREE.Vector2() },
      uAO: { value: 1 }, uSSR: { value: new THREE.Vector2(1, 1) },
      uCamWorld: { value: new THREE.Matrix4() }, uHazeColor: { value: new THREE.Color() }, uHaze: { value: new THREE.Vector4(0, 0, 0.1, 80) },
      tVolume: { value: null }, uVolMin: { value: new THREE.Vector3() }, uVolInvSize: { value: new THREE.Vector3(1, 1, 1) }, uVolGain: { value: 1 },
  }, (d, u) => passMaterial('sc:lighting', LIGHTING_FRAG, u, d));

  /** The version with these inputs. */
  material(ao: boolean, ssr: boolean, haze: boolean, volume: boolean): THREE.ShaderMaterial {
    const d: Record<string, number> = {};
    if (ao) d.USE_AO = 1;
    if (ssr) d.USE_SSR = 1;
    if (haze) d.USE_HAZE = 1;
    if (haze && volume) d.USE_VOLUME = 1;
    return this.mats.get(d);
  }

  /** `target` is the lit target without a depth attachment conflict: depth is read from the G-buffer. */
  render(r: THREE.WebGLRenderer, fs: FullScreen, target: THREE.WebGLRenderTarget, i: LightingInputs): void {
    const haze = i.haze && i.haze.density > 0 ? i.haze : null;
    const u = this.mats.uniforms;
    u.tColor.value = i.main.textures[0];
    u.tNormal.value = i.main.textures[1];
    u.tSpec.value = i.main.textures[2];
    u.tRadiance.value = i.main.textures[3] ?? null;
    u.tZ.value = i.z;
    u.tN.value = i.n;
    u.tAO.value = i.ao;
    u.tSSR.value = i.ssr;
    (u.uProj.value as THREE.Vector4).copy(i.proj);
    (u.uHalfMap.value as THREE.Vector4).copy(i.halfMap);
    (u.uHalfMax.value as THREE.Vector2).set(i.halfW - 1, i.halfH - 1);
    u.uAO.value = i.aoStrength;
    (u.uSSR.value as THREE.Vector2).set(i.ssrStrength, i.ssrRoughest);
    (u.uCamWorld.value as THREE.Matrix4).copy(i.camWorld);
    if (haze) {
      (u.uHazeColor.value as THREE.Color).set(haze.color).multiplyScalar(haze.intensity * (i.volume ? AIR_OWN : 1));
      (u.uHaze.value as THREE.Vector4).set(haze.density, haze.baseHeight, Math.max(1e-3, haze.falloff), haze.maxDist);
      if (i.volume) {
        u.tVolume.value = i.volume.texture;
        (u.uVolMin.value as THREE.Vector3).copy(i.volume.min);
        const s = (u.uVolInvSize.value as THREE.Vector3).copy(i.volume.max).sub(i.volume.min);
        s.set(1 / Math.max(s.x, 1e-3), 1 / Math.max(s.y, 1e-3), 1 / Math.max(s.z, 1e-3));
        u.uVolGain.value = i.volumeGain * (i.volume.scale ?? 1);
      }
    }
    fs.draw(r, this.material(!!i.ao, !!i.ssr, !!haze, !!i.volume), target);
  }

  dispose(): void { this.mats.dispose(); }
}
