/**
 * Temporal resolve and upsampler.
 *
 * Every frame is rendered with a different sub-pixel offset (Halton 2,3) at the internal resolution.
 * This pass reconstructs the output resolution from the 3×3 nearest samples (Gaussian on the true
 * sample positions) and merges them with the reprojected history:
 *
 *  - motion: depth + camera matrices, or the velocity buffer for objects that move; both taken from the
 *    closest depth in the neighbourhood so silhouettes travel with their object
 *  - history is read with a 5-tap Catmull-Rom (no softening while walking), clipped to the variance box
 *    of the neighbourhood in YCoCg, and dropped where it left the screen or was hidden last frame
 *  - all averages are taken in a tone-mapped space (weight 1 / (1 + luminance)): bright / dark edges
 *    resolve like they look on screen instead of like a linear HDR MSAA resolve (stair steps)
 *  - history.a holds the accumulated sample weight: fresh pixels converge as 1/n, old ones keep a
 *    long tail when still and a short one when moving
 *
 * With `accumulate` (test mode, static camera) nothing is clipped or dropped: N sub-frames give an
 * N-sample supersampled frame.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NO_MOTION } from './velocity';

const TAA_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tCurrent;
uniform highp sampler2D tDepth;
uniform sampler2D tHistory;
uniform highp sampler2D tVelocity;
uniform highp sampler2D tPrevZ;
uniform highp sampler2D tNormal;  // z = −2: a picture of far away things (the view through a window pane)
uniform mat4 uReproject;       // current clip (no jitter) → previous clip
uniform vec2 uJitter;          // internal pixels
uniform vec2 uInSize;
uniform vec2 uOutSize;
uniform vec2 uPrevHalf;        // size / 2 of last frame's internal resolution
uniform float uExposure;
uniform float uHasVelocity;
uniform float uHasPrevZ;
uniform float uAccumulate;
uniform float uReset;
uniform vec2 uMaxWeight;       // moving, still

vec3 toTM(vec3 c) { c = min(max(c * uExposure, vec3(0.0)), vec3(400.0)); return c / (1.0 + scLum(c)); }
vec3 fromTM(vec3 c) { return c / (max(1.0 - scLum(c), 1e-3) * uExposure); }
vec3 toY(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 fromY(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }

// Catmull-Rom in 5 bilinear taps (corners dropped). ridge: how much this pixel is a thin line of the
// history, brighter or darker than both sides (0 … 1).
vec4 historyAt(vec2 uv, out float ridge) {
  vec2 pos = uv * uOutSize;
  vec2 c = floor(pos - 0.5) + 0.5;
  vec2 f = pos - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c - 1.0) / uOutSize, t12 = (c + w2 / w12) / uOutSize, t3 = (c + 2.0) / uOutSize;
  vec4 m = textureLod(tHistory, t12, 0.0);
  float a = w12.x * w12.y, l = w0.x * w12.y, r = w3.x * w12.y, d = w12.x * w0.y, u = w12.x * w3.y;
  vec3 cm = toTM(m.rgb), cl = toTM(textureLod(tHistory, vec2(t0.x, t12.y), 0.0).rgb), cr = toTM(textureLod(tHistory, vec2(t3.x, t12.y), 0.0).rgb);
  vec3 cd = toTM(textureLod(tHistory, vec2(t12.x, t0.y), 0.0).rgb), cu = toTM(textureLod(tHistory, vec2(t12.x, t3.y), 0.0).rgb);
  float L = scLum(cm);
  vec4 e = vec4(scLum(cl), scLum(cr), scLum(cd), scLum(cu)) - L;
  float thin = max(max(min(e.x, e.y), -max(e.x, e.y)), max(min(e.z, e.w), -max(e.z, e.w)));
  ridge = smoothstep(0.06, 0.22, thin / (L + 0.12)); // the offset keeps noise on dark surfaces out
  vec3 s = cm * a + cl * l + cr * r + cd * d + cu * u;
  return vec4(max(s / (a + l + r + d + u), vec3(0.0)), m.a);
}

void main() {
  vec2 pos = vUv * uInSize;                    // where this output pixel is, in input pixels
  ivec2 mx = ivec2(uInSize) - 1;
  ivec2 c0 = ivec2(floor(pos - uJitter));      // input texel whose sample is nearest
  vec2 up = uOutSize / uInSize;

  vec3 acc = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), mn = vec3(1e9), mxc = vec3(-1e9);
  float wsum = 0.0, zBest = 2.0;
  ivec2 pBest = c0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(c0 + ivec2(x, y), ivec2(0), mx);
    vec3 c = toY(toTM(texelFetch(tCurrent, q, 0).rgb));
    vec2 d = (vec2(c0 + ivec2(x, y)) + 0.5 + uJitter - pos) * up;
    float w = exp(-SHARPNESS * dot(d, d));
    acc += c * w;
    wsum += w;
    m1 += c;
    m2 += c * c;
    mn = min(mn, c);
    mxc = max(mxc, c);
    float z = texelFetch(tDepth, q, 0).r;
    if (z < zBest) { zBest = z; pBest = q; }
  }
  vec3 cur = acc / max(wsum, 1e-5);
  float curW = clamp(wsum * (SHARPNESS / 3.14159), 0.02, 1.0);

  // motion of this pixel; what a window shows is far behind the pane it is painted on and moves like it
  bool outside = texelFetch(tNormal, pBest, 0).z < -1.5;
  if (outside) zBest = 0.99995;
  vec4 pc = uReproject * vec4(vUv * 2.0 - 1.0, zBest * 2.0 - 1.0, 1.0);
  vec2 huv = pc.xy / pc.w * 0.5 + 0.5;
  bool dyn = false;
  if (uHasVelocity > 0.5) {
    vec2 v = texelFetch(tVelocity, pBest, 0).xy;
    if (v.x < ${(NO_MOTION / 2).toFixed(1)}) { huv = vUv - v; dyn = true; }
  }
  bool inside = all(greaterThanEqual(huv, vec2(0.0))) && all(lessThanEqual(huv, vec2(1.0))) && pc.w > 0.0;
  if (uReset > 0.5 || !inside) {
    oColor = vec4(fromTM(max(fromY(cur), vec3(0.0))), curW);
    return;
  }
  if (uAccumulate > 0.5) {
    vec4 h = texelFetch(tHistory, ivec2(gl_FragCoord.xy), 0);
    float w = wsum;
    vec3 t = (toTM(h.rgb) * h.a + fromY(cur) * w) / (h.a + w);
    oColor = vec4(fromTM(max(t, vec3(0.0))), h.a + w);
    return;
  }

  float ridge;
  vec4 h = historyAt(huv, ridge);
  vec3 hist = toY(h.rgb);
  float histW = h.a;
  vec2 mv = (vUv - huv) * uOutSize;
  float speed = length(mv);

  // hidden last frame? everything around the old position was clearly in front of this surface
  if (uHasPrevZ > 0.5 && !dyn && !outside && speed > 0.5) {
    vec2 hp = huv * uPrevHalf - 0.5;
    ivec2 b = ivec2(floor(hp));
    ivec2 hm = ivec2(uPrevHalf + 0.5) - 1;
    float zp = max(max(texelFetch(tPrevZ, clamp(b, ivec2(0), hm), 0).r, texelFetch(tPrevZ, clamp(b + ivec2(1, 0), ivec2(0), hm), 0).r),
                   max(texelFetch(tPrevZ, clamp(b + ivec2(0, 1), ivec2(0), hm), 0).r, texelFetch(tPrevZ, clamp(b + ivec2(1, 1), ivec2(0), hm), 0).r));
    if (zp < pc.w * 0.92 - 0.05) histW = 0.0;
  }

  // clip the history to what the neighbourhood allows
  m1 /= 9.0;
  vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, vec3(0.0)));
  float gamma = mix(1.6, 1.0, clamp(speed * 0.12, 0.0, 1.0));
  vec3 ext = max(sd * gamma, vec3(0.002));
  vec3 lo = max(m1 - ext, mn - 0.002), hi = min(m1 + ext, mxc + 0.002);
  vec3 ce = 0.5 * (lo + hi), ha = 0.5 * (hi - lo) + 1e-4;
  vec3 dv = hist - ce;
  vec3 ad = abs(dv) / ha;
  float over = max(ad.x, max(ad.y, ad.z));
  // A line thinner than a pixel is missed by all nine samples in every other frame: clipping would erase
  // it and draw dashes. Where the history shows such a line, let it fade over ~10 frames instead.
  float lock = dyn ? 0.0 : ridge * (1.0 - clamp(speed / 30.0, 0.0, 1.0));
  float pull = 1.0 - 0.9 * lock;
  if (over > 1.0) hist = mix(hist, ce + dv / over, pull);

  // the further the history had to be pulled, the less it is worth
  histW *= 1.0 / (1.0 + max(over - 1.0, 0.0) * mix(0.05, 0.35, clamp(speed, 0.0, 1.0)) * pull);
  histW = min(histW, mix(uMaxWeight.y, uMaxWeight.x, clamp(speed * 0.35, 0.0, 1.0)));
  float a = curW / max(curW + histW, 1e-4);
  vec3 res = mix(hist, cur, a);
  oColor = vec4(fromTM(max(fromY(res), vec3(0.0))), histW + curW);
}`;

export interface TAAFrame {
  current: THREE.WebGLRenderTarget;
  depth: THREE.Texture;
  velocity: THREE.Texture | null;
  normal: THREE.Texture;
  prevZ: THREE.Texture | null;
  prevInW: number;
  prevInH: number;
  reproject: THREE.Matrix4;
  jitter: THREE.Vector2;
  exposure: number;
  reset: boolean;
  accumulate: boolean;
}

export class TAAPass {
  private readonly hist: THREE.WebGLRenderTarget[];
  private index = 0;
  private readonly mat: THREE.ShaderMaterial;

  constructor() {
    this.hist = [makeTarget('sc:taaA'), makeTarget('sc:taaB')];
    this.mat = passMaterial('sc:taa', TAA_FRAG, {
      tCurrent: { value: null }, tDepth: { value: null }, tHistory: { value: null }, tVelocity: { value: null }, tPrevZ: { value: null }, tNormal: { value: null },
      uReproject: { value: new THREE.Matrix4() }, uJitter: { value: new THREE.Vector2() },
      uInSize: { value: new THREE.Vector2(1, 1) }, uOutSize: { value: new THREE.Vector2(1, 1) }, uPrevHalf: { value: new THREE.Vector2(1, 1) },
      uExposure: { value: 1 }, uHasVelocity: { value: 0 }, uHasPrevZ: { value: 0 }, uAccumulate: { value: 0 }, uReset: { value: 1 },
      uMaxWeight: { value: new THREE.Vector2(9, 24) },
    }, { SHARPNESS: '2.29' });
  }

  /** Resolved frame at output resolution (linear HDR; a = accumulated weight). */
  get output(): THREE.WebGLRenderTarget { return this.hist[this.index]; }

  setSize(w: number, h: number): void {
    for (const rt of this.hist) rt.setSize(w, h);
    (this.mat.uniforms.uOutSize.value as THREE.Vector2).set(w, h);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, f: TAAFrame): void {
    const u = this.mat.uniforms;
    u.tCurrent.value = f.current.texture;
    u.tDepth.value = f.depth;
    u.tHistory.value = this.hist[this.index].texture;
    u.tNormal.value = f.normal;
    u.tVelocity.value = f.velocity;
    u.uHasVelocity.value = f.velocity ? 1 : 0;
    u.tPrevZ.value = f.prevZ;
    u.uHasPrevZ.value = f.prevZ ? 1 : 0;
    (u.uPrevHalf.value as THREE.Vector2).set(f.prevInW / 2, f.prevInH / 2);
    (u.uReproject.value as THREE.Matrix4).copy(f.reproject);
    (u.uJitter.value as THREE.Vector2).copy(f.jitter);
    (u.uInSize.value as THREE.Vector2).set(f.current.width, f.current.height);
    u.uExposure.value = f.exposure;
    u.uReset.value = f.reset ? 1 : 0;
    u.uAccumulate.value = f.accumulate ? 1 : 0;
    this.index ^= 1;
    fs.draw(r, this.mat, this.hist[this.index]);
  }

  bytes(): number { return targetBytes(this.hist[0]) * 2; }

  dispose(): void {
    for (const rt of this.hist) rt.dispose();
    this.mat.dispose();
  }
}

/** Radical-inverse sequence value in [0, 1). */
export function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Jitter phases needed so every output pixel gets ≥ 8 samples at internal scale `s` (0.5 … 1). */
export function jitterPhases(scale: number): number {
  return Math.min(64, Math.max(8, Math.ceil(8 / (scale * scale))));
}

/** Sub-pixel offset (internal pixels, −0.5 … 0.5) of frame `i` in a sequence of `n`, zero-mean. */
export function jitterAt(i: number, n: number, out: THREE.Vector2): THREE.Vector2 {
  const k = (i % n) + 1;
  // remove the mean of the finite sequence: the converged image must not be shifted
  let mx = 0;
  let my = 0;
  const cached = MEANS.get(n);
  if (cached) {
    [mx, my] = cached;
  } else {
    for (let j = 1; j <= n; j++) {
      mx += halton(j, 2) / n;
      my += halton(j, 3) / n;
    }
    MEANS.set(n, [mx, my]);
  }
  return out.set(halton(k, 2) - mx, halton(k, 3) - my);
}
const MEANS = new Map<number, [number, number]>();
