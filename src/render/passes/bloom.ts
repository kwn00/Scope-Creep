/**
 * Lens glow and metering.
 *
 * Bloom: a soft-thresholded copy of the resolved frame (tone-mapped, see scResolved()) goes down a mip chain (13 taps) and back up
 * (3×3 tent), each level blended with the next one by `scatter`. The result is a normalised average,
 * so the final pass can MOVE energy (pixel · (1 − k) + bloom · k) instead of adding light: highlights
 * get a wide natural falloff without milky blacks. Tight levels are tinted warm (halation).
 *
 * Metering: the chain's alpha carries log2(luminance) of the unfiltered frame, plainly averaged, so the
 * smallest mip is a ready-made log-average for auto exposure. ExposurePass reduces it to one texel
 * and eases towards the target on the GPU: no readbacks.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';

const DOWN_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform vec3 uThreshold;       // level, knee (display-referred: after exposure), preset exposure
vec4 tap(vec2 o) {
  vec4 c = textureLod(tSrc, vUv + o * uTexel, 0.0);
  #ifdef PREFILTER
    c.rgb = min(scResolved(max(c.rgb, vec3(0.0))), vec3(48.0)) / uThreshold.z;
    float l = scLum(c.rgb);
    c.a = log2(max(l * uThreshold.z, 1e-4));
    float br = max(c.r, max(c.g, c.b)) * uThreshold.z;
    c.rgb *= smoothstep(uThreshold.x - uThreshold.y, uThreshold.x + uThreshold.y, br);
  #endif
  return c;
}
vec4 grp(vec4 a, vec4 b, vec4 c, vec4 d) {
  #ifdef PREFILTER
    // Karis average: a single hot pixel must not pop in and out of the bloom
    vec4 w = 1.0 / (1.0 + vec4(scLum(a.rgb), scLum(b.rgb), scLum(c.rgb), scLum(d.rgb)) * 0.25 * uThreshold.z);
    vec3 s = (a.rgb * w.x + b.rgb * w.y + c.rgb * w.z + d.rgb * w.w) / (w.x + w.y + w.z + w.w);
    return vec4(s, (a.a + b.a + c.a + d.a) * 0.25);
  #else
    return (a + b + c + d) * 0.25;
  #endif
}
void main() {
  vec4 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
  vec4 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0, 0.0)), f = tap(vec2(2.0, 0.0));
  vec4 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
  vec4 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
  oColor = grp(j, k, l, m) * 0.5 + (grp(a, b, d, e) + grp(b, c, e, f) + grp(d, e, g, h) + grp(e, f, h, i)) * 0.125;
  #ifdef PREFILTER
    // sources cut by the frame border would smear into blobs through edge clamping
    vec2 eb = min(vUv, 1.0 - vUv);
    oColor.rgb *= smoothstep(0.0, 0.03, min(eb.x, eb.y));
  #endif
}`;

const UP_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uScatter;
uniform vec3 uTint;
vec3 tap(vec2 o) { return textureLod(tSrc, vUv + o * uTexel, 0.0).rgb; }
void main() {
  vec3 s = tap(vec2(0.0)) * 4.0
    + (tap(vec2(-1.0, 0.0)) + tap(vec2(1.0, 0.0)) + tap(vec2(0.0, -1.0)) + tap(vec2(0.0, 1.0))) * 2.0
    + tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  oColor = vec4(s * uTint / 16.0, uScatter);
}`;

const EXPOSURE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tMeter;
uniform sampler2D tPrev;
uniform vec3 uMeter;           // key (wanted average luminance after the preset's exposure), max EV, strength
uniform float uBlend;          // 1 = converge at once
void main() {
  float sum = 0.0, ws = 0.0;
  for (int y = 0; y < 6; y++) for (int x = 0; x < 9; x++) {
    vec2 p = (vec2(float(x), float(y)) + 0.5) / vec2(9.0, 6.0);
    vec2 c = (p - vec2(0.5, 0.45)) * vec2(1.5, 1.7);
    float w = exp(-dot(c, c) * 1.6);       // centre-weighted
    sum += clamp(textureLod(tMeter, p, 0.0).a, -9.0, 3.0) * w;  // lamps and pits count, but not without limit
    ws += w;
  }
  float ev = log2(uMeter.x) - sum / ws;
  ev = clamp(ev * uMeter.z, -uMeter.y, uMeter.y);
  float prev = texelFetch(tPrev, ivec2(0), 0).r;
  oColor = vec4(uBlend >= 1.0 ? ev : mix(prev, ev, uBlend), sum / ws, 0.0, 1.0);
}`;

export class BloomPass {
  readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly down: THREE.ShaderMaterial;
  private readonly prefilter: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly tight = new THREE.Vector3(1, 1, 1);

  constructor(levels: number) {
    for (let i = 0; i < levels; i++) this.mips.push(makeTarget(`sc:bloom${i}`));
    const uniforms = () => ({ tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: new THREE.Vector3(1.5, 1, 1) } });
    this.down = passMaterial('sc:bloomDown', DOWN_FRAG, uniforms());
    this.prefilter = passMaterial('sc:bloomPrefilter', DOWN_FRAG, uniforms(), { PREFILTER: 1 });
    this.up = passMaterial('sc:bloomUp', UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uScatter: { value: 0.6 }, uTint: { value: new THREE.Vector3(1, 1, 1) } }, {}, {
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
  }

  get materials(): THREE.ShaderMaterial[] { return [this.down, this.prefilter, this.up]; }

  get texture(): THREE.Texture { return this.mips[0].texture; }
  /** Smallest mip: log2 average of the exposed luminance in alpha. */
  get meter(): THREE.Texture { return this.mips[this.mips.length - 1].texture; }

  /** Log-luminance of the surroundings (1/32 of the output): the base of the local contrast. */
  get base(): THREE.WebGLRenderTarget | null { return this.mips[4] ?? null; }

  setSize(w: number, h: number): void {
    for (const rt of this.mips) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      rt.setSize(w, h);
    }
  }

  configure(threshold: number, knee: number, scatter: number, halation: number, exposure: number): void {
    (this.prefilter.uniforms.uThreshold.value as THREE.Vector3).set(threshold, Math.max(1e-3, knee), Math.max(1e-3, exposure));
    this.up.uniforms.uScatter.value = scatter;
    this.tight.set(1 + 0.35 * halation, 1 - 0.12 * halation, 1 - 0.32 * halation);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, src: THREE.WebGLRenderTarget): void {
    let prev = src;
    for (let i = 0; i < this.mips.length; i++) {
      const m = i === 0 ? this.prefilter : this.down;
      m.uniforms.tSrc.value = prev.texture;
      (m.uniforms.uTexel.value as THREE.Vector2).set(1 / prev.width, 1 / prev.height);
      fs.draw(r, m, this.mips[i]);
      prev = this.mips[i];
    }
    const u = this.up.uniforms;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const s = this.mips[i];
      u.tSrc.value = s.texture;
      (u.uTexel.value as THREE.Vector2).set(1 / s.width, 1 / s.height);
      (u.uTint.value as THREE.Vector3).set(1, 1, 1);
      if (i <= 2) (u.uTint.value as THREE.Vector3).copy(this.tight);
      fs.draw(r, this.up, this.mips[i - 1], false);
    }
  }

  bytes(): number { return this.mips.reduce((s, rt) => s + targetBytes(rt), 0); }

  dispose(): void {
    for (const rt of this.mips) rt.dispose();
    this.down.dispose();
    this.prefilter.dispose();
    this.up.dispose();
  }
}

export interface MeterSettings {
  /** Average scene luminance (after the preset's exposure) that needs no correction. */
  key: number;
  /** Limit in stops. */
  maxEv: number;
  /** 0 = fixed exposure … 1 = full compensation. */
  strength: number;
}

export class ExposurePass {
  private readonly rts = [makeTarget('sc:exposureA', { linear: false }), makeTarget('sc:exposureB', { linear: false })];
  private index = 0;
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    this.mat = passMaterial('sc:exposure', EXPOSURE_FRAG, {
      tMeter: { value: null }, tPrev: { value: null }, uMeter: { value: new THREE.Vector3(0.2, 0.8, 0.5) }, uBlend: { value: 1 },
    });
  }

  get material(): THREE.ShaderMaterial { return this.mat; }

  /** 1×1: r = exposure correction in stops. */
  get texture(): THREE.Texture { return this.rts[this.index].texture; }
  get target(): THREE.WebGLRenderTarget { return this.rts[this.index]; }

  configure(m: MeterSettings): void {
    (this.mat.uniforms.uMeter.value as THREE.Vector3).set(Math.max(1e-3, m.key), m.maxEv, m.strength);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, meter: THREE.Texture, blend: number): void {
    const u = this.mat.uniforms;
    u.tMeter.value = meter;
    u.tPrev.value = this.rts[this.index].texture;
    u.uBlend.value = blend;
    this.index ^= 1;
    fs.draw(r, this.mat, this.rts[this.index]);
  }

  dispose(): void {
    this.rts[0].dispose();
    this.rts[1].dispose();
    this.mat.dispose();
  }
}
