/**
 * Last pass, output resolution → canvas: sharpen · bloom · exposure · white balance · contrast (global in
 * stops, local against a blurred log-luminance) · saturation · tone curve · lift/gamma/gain · split tone ·
 * vignette · grain · dither · sRGB.
 *
 * The blurred luminance costs nothing extra: the bloom chain carries log2(luminance) in its alpha for the
 * exposure meter, and level 4 of it (1/32 of the output) is read with a smooth 4-tap filter.
 */
import * as THREE from 'three';
import { passMaterial, type FullScreen } from '../fullscreen';
import { NOISE_GLSL, blueNoiseTexture } from '../noise';
import { TONEMAP_GLSL, TONEMAP_ID } from '../tonemap';
import type { GradeParams } from '../grade';

const OUTPUT_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tFrame;
uniform sampler2D tBloom;
uniform sampler2D tExposure;
uniform vec2 uSize;
uniform float uExposure;
uniform mat3 uWhite;
uniform vec3 uLift, uGamma, uGain;
uniform vec3 uShadowTint, uHighTint;
uniform vec4 uTone;            // contrast, saturation, vignette, grain
uniform vec2 uLocal;           // pivot, local contrast
uniform vec3 uLens;            // sharpen, bloom, chroma
#ifdef USE_LOCAL
uniform sampler2D tBase;       // log2 luminance (preset exposure applied) in alpha, 1/32 size
uniform vec2 uBaseSize;
/** Cubic B-spline out of four bilinear fetches: no blocks, no stars. */
float baseLum(vec2 uv) {
  vec2 p = uv * uBaseSize - 0.5, i = floor(p), f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w3 = f * f * f / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / uBaseSize, b = (i + 1.5 + w3 / g1) / uBaseSize;
  return (textureLod(tBase, a, 0.0).a * g0.x + textureLod(tBase, vec2(b.x, a.y), 0.0).a * g1.x) * g0.y
       + (textureLod(tBase, vec2(a.x, b.y), 0.0).a * g0.x + textureLod(tBase, b, 0.0).a * g1.x) * g1.y;
}
#endif
${NOISE_GLSL}
${TONEMAP_GLSL}

vec3 toSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
/** Exposed colour (the preset's exposure is in the resolved frame already). */
vec3 frameAt(ivec2 p) { return scResolved(texelFetch(tFrame, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).rgb); }

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  float ev = texelFetch(tExposure, ivec2(0), 0).r;
  float E = exp2(ev);

  // contrast-adaptive sharpening on the exposed, range-compressed frame
  vec3 c = frameAt(px) * E;
  float lc = scLum(c);
  if (uLens.x > 0.0) {
    vec3 n = frameAt(px + ivec2(0, 1)) * E, s = frameAt(px - ivec2(0, 1)) * E, e = frameAt(px + ivec2(1, 0)) * E, w = frameAt(px - ivec2(1, 0)) * E;
    vec4 l = vec4(scLum(n), scLum(s), scLum(e), scLum(w));
    vec4 lt = l / (1.0 + l);
    float ct = lc / (1.0 + lc);
    float mn = min(ct, min(min(lt.x, lt.y), min(lt.z, lt.w))), mx = max(ct, max(max(lt.x, lt.y), max(lt.z, lt.w)));
    float amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-3), 0.0, 1.0));
    float k = -amp * uLens.x * 0.2;
    float t = clamp((ct + (lt.x + lt.y + lt.z + lt.w) * k) / (1.0 + 4.0 * k), mn, mx);
    float target = t / max(1.0 - t, 1e-3);
    c *= target / max(lc, 1e-5);
  }
  #ifdef USE_CHROMA
    vec2 cd = (vUv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
    float cr = smoothstep(0.55, 1.05, length(cd)) * uLens.z * 2.0;
    vec2 dir = normalize(cd + 1e-5) * cr / uSize;
    c.r = mix(c.r, scResolved(textureLod(tFrame, vUv - dir, 0.0).rgb).r * E, step(0.01, cr));
    c.b = mix(c.b, scResolved(textureLod(tFrame, vUv + dir, 0.0).rgb).b * E, step(0.01, cr));
  #endif

  #ifdef USE_BLOOM
    vec3 b = textureLod(tBloom, vUv, 0.0).rgb * (uExposure * E);
    c = c * (1.0 - uLens.y * clamp(lc - 1.0, 0.0, 1.0)) + b * uLens.y;
  #endif

  float local = 0.0;
  #ifdef USE_LOCAL
    // soft limit: next to a lamp the surroundings are far brighter, that must not blacken the wall around it
    local = log2(max(lc, 1e-4)) - (baseLum(vUv) + ev);
    local = uLocal.y * 1.2 * local / (1.2 + abs(local));
  #endif
  c = max(uWhite * c, vec3(0.0));
  c = scToneMap(scLook(c, vec3(uTone.x, uLocal.x, uTone.y), local));

  // grade, display-referred
  vec3 s = clamp(toSRGB(c), 0.0, 1.0);
  s = pow(max(s * uGain + uLift * (1.0 - s), vec3(0.0)), 1.0 / uGamma);
  s = clamp(s, 0.0, 1.0);
  float l = scLum(s);
  s *= mix(uShadowTint, uHighTint, smoothstep(0.1, 0.8, l));

  vec2 vq = (vUv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  float r2 = dot(vq, vq);
  s *= 1.0 - uTone.z * smoothstep(0.12, 1.35, r2 * 1.35);

  vec2 xi = scNoise2(gl_FragCoord.xy);
  #ifdef USE_GRAIN
    // film grain: strongest in the mids, gone in clean whites
    s += (xi.x + xi.y - 1.0) * uTone.w * (0.25 + 3.0 * l * (1.0 - l));
  #endif
  s += (xi.x + xi.y - 1.0) / 255.0;     // triangular dither
  oColor = vec4(clamp(s, 0.0, 1.0), 1.0);
  #if DEBUG_VIEW > 0
    oColor = vec4(clamp(toSRGB(frameAt(px) * E), 0.0, 1.0), 1.0);
  #endif
}`;

export interface OutputInputs {
  frame: THREE.Texture;
  bloom: THREE.Texture | null;
  exposure: THREE.Texture;
  /** Log-luminance level of the bloom chain, null: no local contrast. */
  base: THREE.WebGLRenderTarget | null;
  /** Row-major white balance × adaptation. */
  white: readonly number[];
  width: number;
  height: number;
  phase: THREE.Vector2;
}

export class OutputPass {
  private readonly mat: THREE.ShaderMaterial;
  private readonly flags: { bloom: boolean; grain: boolean; chroma: boolean };

  constructor(flags: { bloom: boolean; grain: boolean; chroma: boolean }) {
    this.flags = flags;
    this.mat = passMaterial('sc:output', OUTPUT_FRAG, {
      tFrame: { value: null }, tBloom: { value: null }, tExposure: { value: null }, tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
      uSize: { value: new THREE.Vector2(1, 1) }, uExposure: { value: 1 }, uWhite: { value: new THREE.Matrix3() },
      uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: new THREE.Vector3(1, 1, 1) },
      uShadowTint: { value: new THREE.Vector3(1, 1, 1) }, uHighTint: { value: new THREE.Vector3(1, 1, 1) },
      uTone: { value: new THREE.Vector4() }, uLocal: { value: new THREE.Vector2(0.26, 0) }, tBase: { value: null }, uBaseSize: { value: new THREE.Vector2(1, 1) }, uLens: { value: new THREE.Vector3() },
    }, { TONEMAP: 0, DEBUG_VIEW: 0 });
  }

  configure(g: GradeParams, debugView: number): void {
    const d: Record<string, number> = { TONEMAP: TONEMAP_ID[g.curve] ?? 0, DEBUG_VIEW: debugView };
    if (this.flags.bloom) d.USE_BLOOM = 1;
    if (this.flags.bloom && g.clarity > 0) d.USE_LOCAL = 1;
    if (this.flags.grain && g.grain > 0) d.USE_GRAIN = 1;
    if (this.flags.chroma && g.chroma > 0) d.USE_CHROMA = 1;
    const prev = this.mat.defines as Record<string, number>;
    if (JSON.stringify(prev) !== JSON.stringify(d)) {
      this.mat.defines = d;
      this.mat.needsUpdate = true;
    }
    const u = this.mat.uniforms;
    u.uExposure.value = g.exposure;
    (u.uLift.value as THREE.Vector3).set(...g.lift);
    (u.uGamma.value as THREE.Vector3).set(...g.gamma);
    (u.uGain.value as THREE.Vector3).set(...g.gain);
    setTint(u.uShadowTint.value as THREE.Vector3, g.shadowTint);
    setTint(u.uHighTint.value as THREE.Vector3, g.highlightTint);
    (u.uTone.value as THREE.Vector4).set(g.contrast, g.saturation, g.vignette, g.grain);
    (u.uLocal.value as THREE.Vector2).set(Math.max(1e-3, g.pivot), g.clarity);
    (u.uLens.value as THREE.Vector3).set(g.sharpen, Math.min(0.5, g.bloom * 0.035), g.chroma);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, i: OutputInputs): void {
    const u = this.mat.uniforms;
    u.tFrame.value = i.frame;
    u.tBloom.value = i.bloom;
    u.tExposure.value = i.exposure;
    u.tBase.value = i.base?.texture ?? null;
    if (i.base) (u.uBaseSize.value as THREE.Vector2).set(i.base.width, i.base.height);
    const w = i.white;
    (u.uWhite.value as THREE.Matrix3).set(w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8]);
    (u.uSize.value as THREE.Vector2).set(i.width, i.height);
    (u.uNoisePhase.value as THREE.Vector2).copy(i.phase);
    fs.draw(r, this.mat, null);
  }

  get material(): THREE.ShaderMaterial { return this.mat; }

  dispose(): void { this.mat.dispose(); }
}

const tmpColor = new THREE.Color();
/** Hex tint as sRGB values (the grade works in display space), normalised so it does not change luminance. */
function setTint(out: THREE.Vector3, hex: string): void {
  tmpColor.set(hex).convertLinearToSRGB();
  const l = 0.2126 * tmpColor.r + 0.7152 * tmpColor.g + 0.0722 * tmpColor.b;
  out.set(tmpColor.r, tmpColor.g, tmpColor.b).divideScalar(Math.max(l, 1e-3));
}
