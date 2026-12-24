/**
 * Temporal resolve and upsampler.
 *
 * Every frame is rendered with a different sub-pixel offset (Halton 2,3) at the internal resolution.
 * This pass reconstructs the output resolution from the 3×3 nearest samples (Gaussian on the true
 * sample positions) and merges them with the reprojected history:
 *
 *  - motion: depth + camera matrices, or the velocity buffer for objects that move. Where the picture is one
 *    plane its own depth counts; at a step in depth the closest one, so silhouettes travel with their object.
 *    What a window shows moves at the distance of what is seen, not of the pane (exterior/glsl.ts)
 *  - history is read with a 5-tap Catmull-Rom, slightly sharper than usual because every step of a walk filters
 *    it once more, and dropped where it left the screen or where something in front of this surface was drawn
 *  - all averages are taken in a tone-mapped space (value / (1 + luminance)) and the history is STORED in it:
 *    a linear HDR history widens every bright strip by half a pixel per frame of movement. Readers decode it
 *    with scResolved() (fullscreen.ts)
 *  - the history is clipped to the variance box of the neighbourhood in YCoCg. The box also covers how much this
 *    spot has been changing lately (second target; less on the move): bars, beads and highlights thinner than a
 *    pixel are missed in every other frame, slats seen from the side are all light or all dark by turns, and
 *    clipping would draw dashes and flashes.
 *    A change that moves the whole neighbourhood, or keeps going the same way for a few frames (a passing
 *    shadow, a lamp), is let through at once and followed quickly
 *  - history.a holds the accumulated sample weight: fresh pixels converge as 1/n, old ones keep a long tail when
 *    still (32 frames) and a very short one as soon as they move (3.5): resampling costs more than it brings
 *
 * With `accumulate` (test mode, static camera) nothing is clipped or dropped: N sub-frames give an
 * N-sample supersampled frame.
 *
 * scripts/gfx/motion.mjs measures all of this frame by frame.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NO_MOTION, THROUGH } from './velocity';

const TAA_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;    // tone-mapped colour, weight
layout(location = 1) out highp vec4 oMoment;   // 8 bit: deviation over time, drift, 1 / view depth (packed)
uniform sampler2D tCurrent;
uniform highp sampler2D tDepth;
uniform sampler2D tHistory;
uniform sampler2D tMoment;
uniform highp sampler2D tVelocity;
uniform highp sampler2D tNormal;  // z = −2: a picture of far away things, x = 1 / their view depth; −3: a changing display
uniform mat4 uReproject;       // current clip (no jitter) → previous clip
uniform vec2 uJitter;          // internal pixels
uniform vec2 uInSize;
uniform vec2 uOutSize;
uniform vec2 uNearFar;
uniform float uExposure;
uniform float uHasVelocity;
uniform float uAccumulate;
uniform float uReset;
uniform vec2 uMaxWeight;       // moving, still

vec3 toTM(vec3 c) { c = min(max(c * uExposure, vec3(0.0)), vec3(400.0)); return c / (1.0 + scLum(c)); }
vec3 toY(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * (c.r - c.b), -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 fromY(vec3 c) { float t = c.x - c.z; return max(vec3(t + c.y, c.x + c.z, t - c.y), vec3(0.0)); }

// Second target. Deviation: how much this spot has been changing lately; drift: how far it is moving away from its history
// in one direction. 15 bits of 1 / view depth and one for "a moving object".
vec2 packDeviation(float dev, float drift) { return vec2(sqrt(min(dev * 2.0, 1.0)), 0.5 + 0.5 * sign(drift) * sqrt(min(abs(drift) * 2.0, 1.0))); }
vec2 deviation(vec2 v) { float d = v.y * 2.0 - 1.0; return 0.5 * vec2(v.x * v.x, d * abs(d)); }
vec2 packDepth(float inv, bool dyn) {
  float v = floor(inv / (inv + 0.2) * 32767.0) + (dyn ? 32768.0 : 0.0), h = floor(v / 256.0);
  return vec2(h, v - h * 256.0) / 255.0;
}
/** 1 / view depth, < 0 on a moving object. */
float depthOf(ivec2 p) {
  vec2 b = floor(texelFetch(tMoment, clamp(p, ivec2(0), ivec2(uOutSize) - 1), 0).ba * 255.0 + 0.5);
  float v = b.x * 256.0 + b.y, s = v >= 32768.0 ? -1.0 : 1.0, e = (s < 0.0 ? v - 32768.0 : v) / 32767.0;
  return s * max(0.2 * e / max(1.0 - e, 1e-3), 1e-6);
}

// Cubic with tension TENSION in 5 bilinear taps (corners dropped); around = plain mean of the taps, ridge = how much this
// pixel is a thin line of the history, brighter or darker than both sides (0 … 1).
vec4 historyAt(vec2 uv, out vec3 around, out float ridge) {
  vec2 pos = uv * uOutSize;
  vec2 c = floor(pos - 0.5) + 0.5;
  vec2 f = pos - c;
  vec2 w0 = TENSION * f * (-1.0 + f * (2.0 - f));
  vec2 w1 = 1.0 + f * f * ((TENSION - 3.0) + (2.0 - TENSION) * f);
  vec2 w2 = f * (TENSION + f * ((3.0 - 2.0 * TENSION) + (TENSION - 2.0) * f));
  vec2 w3 = TENSION * f * f * (f - 1.0);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c - 1.0) / uOutSize, t12 = (c + w2 / w12) / uOutSize, t3 = (c + 2.0) / uOutSize;
  vec4 m = textureLod(tHistory, t12, 0.0);
  float a = w12.x * w12.y, l = w0.x * w12.y, r = w3.x * w12.y, d = w12.x * w0.y, u = w12.x * w3.y;
  vec3 cl = textureLod(tHistory, vec2(t0.x, t12.y), 0.0).rgb, cr = textureLod(tHistory, vec2(t3.x, t12.y), 0.0).rgb;
  vec3 cd = textureLod(tHistory, vec2(t12.x, t0.y), 0.0).rgb, cu = textureLod(tHistory, vec2(t12.x, t3.y), 0.0).rgb;
  around = 0.2 * (m.rgb + cl + cr + cd + cu);
  float L = scLum(m.rgb);
  vec4 e = vec4(scLum(cl), scLum(cr), scLum(cd), scLum(cu)) - L;
  float thin = max(max(min(e.x, e.y), -max(e.x, e.y)), max(min(e.z, e.w), -max(e.z, e.w)));
  ridge = smoothstep(0.06, 0.22, thin / (L + 0.12)); // the offset keeps noise on dark surfaces out
  // the negative lobes may sharpen, but not leave a dark fringe behind bright things that move
  vec3 lo = min(m.rgb, min(min(cl, cr), min(cd, cu))), hi = max(m.rgb, max(max(cl, cr), max(cd, cu)));
  return vec4(clamp((m.rgb * a + cl * l + cr * r + cd * d + cu * u) / (a + l + r + d + u), lo * 0.92, hi * 1.08), m.a);
}

/** Where the picture point (uv, depth) was in the last frame. z = its view depth then, divided by the one now. */
vec3 before(float depth) {
  vec4 p = uReproject * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return vec3(p.xy / p.w * 0.5 + 0.5, p.w);
}

void main() {
  vec2 pos = vUv * uInSize;                    // where this output pixel is, in input pixels
  ivec2 mx = ivec2(uInSize) - 1;
  ivec2 c0 = ivec2(floor(pos - uJitter));      // input texel whose sample is nearest
  vec2 up = uOutSize / uInSize;

  vec3 acc = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), mn = vec3(1e9), mxc = vec3(-1e9);
  float wsum = 0.0, zBest = 2.0, zLast = -1.0, zs[9];
  ivec2 oBest = ivec2(0), oLast = ivec2(0);
  for (int i = 0; i < 9; i++) {
    ivec2 o = ivec2(i % 3 - 1, i / 3 - 1);
    ivec2 q = clamp(c0 + o, ivec2(0), mx);
    vec3 c = toY(toTM(texelFetch(tCurrent, q, 0).rgb));
    vec2 d = (vec2(c0 + o) + 0.5 + uJitter - pos) * up;
    float w = exp(-SHARPNESS * dot(d, d));
    acc += c * w;
    wsum += w;
    m1 += c;
    m2 += c * c;
    mn = min(mn, c);
    mxc = max(mxc, c);
    zs[i] = texelFetch(tDepth, q, 0).r;
    if (zs[i] < zBest) { zBest = zs[i]; oBest = o; }
    if (zs[i] > zLast) { zLast = zs[i]; oLast = o; }
  }
  vec3 cur = acc / max(wsum, 1e-5);
  float curW = clamp(wsum * (SHARPNESS / 3.14159), 0.02, 1.0);

  // Depth-buffer values are linear in the picture on a plane. Only a real step in depth takes the motion of what is in
  // front; everywhere else the closest texel would drag floors and ceilings a little further every frame.
  vec2 g = vec2(abs(zs[4] - zs[3]) < abs(zs[5] - zs[4]) ? zs[4] - zs[3] : zs[5] - zs[4],
                abs(zs[4] - zs[1]) < abs(zs[7] - zs[4]) ? zs[4] - zs[1] : zs[7] - zs[4]);
  float zPlane = zs[4] + dot(g, vec2(oBest)), zBack = zs[4] + dot(g, vec2(oLast)), nf = uNearFar.y - uNearFar.x;
  bool front = (zPlane - zBest) * nf > 0.015 * (uNearFar.y - zPlane * nf);
  bool edge = front || (zLast - zBack) * nf > 0.015 * (uNearFar.y - zBack * nf);
  if (!front) {
    oBest = ivec2(0);
    zBest = zs[4] + dot(g, pos - (vec2(c0) + 0.5 + uJitter));
  }
  ivec2 pBest = clamp(c0 + oBest, ivec2(0), mx);

  vec3 far = texelFetch(tNormal, pBest, 0).xyz;
  bool live = far.z < -2.5, outside = far.z < -1.5 && !live;
  float pane = 0.0;                            // how far the pane itself moved: it covers and uncovers what it shows
  float inv = (uNearFar.y - zBest * nf) / (uNearFar.x * uNearFar.y);
  if (outside) {
    pane = length((vUv - before(zBest).xy) * uOutSize);
    inv = far.x;
    zBest = uNearFar.y * (1.0 - uNearFar.x * inv) / nf;
  }
  vec3 pc = before(zBest);
  vec2 huv = pc.xy;
  bool dyn = false, through = false;
  if (uHasVelocity > 0.5) {
    vec2 v = texelFetch(tVelocity, pBest, 0).xy;
    if (v.x < ${(NO_MOTION / 2).toFixed(1)}) { huv = vUv - v; dyn = true; }
    else through = v.x < ${((NO_MOTION + THROUGH) / 2).toFixed(1)};
  }
  oMoment = vec4(packDeviation(0.0, 0.0), packDepth(inv, dyn));
  bool inside = all(greaterThanEqual(huv, vec2(0.0))) && all(lessThanEqual(huv, vec2(1.0))) && pc.z > 0.0;
  if (uReset > 0.5 || !inside) {
    oColor = vec4(fromY(cur), curW);
    return;
  }
  if (uAccumulate > 0.5) {
    vec4 h = texelFetch(tHistory, ivec2(gl_FragCoord.xy), 0);
    oColor = vec4((h.rgb * h.a + fromY(cur) * wsum) / (h.a + wsum), h.a + wsum);
    return;
  }

  vec3 around;
  float ridge;
  vec4 h = historyAt(huv, around, ridge);
  vec3 hist = toY(h.rgb);
  float histW = h.a;
  float speed = length((vUv - huv) * uOutSize);
  // the outline of a thing in the hands stands still while the room behind it rushes by
  if (dyn && edge) speed = max(speed, length((vUv - pc.xy) * uOutSize));

  // hidden last frame? what was drawn there lies in front of this surface
  if (!dyn) {
    vec2 hp = huv * uOutSize - 0.5, f = fract(hp);
    ivec2 b = ivec2(floor(hp));
    vec4 z = vec4(depthOf(b), depthOf(b + ivec2(1, 0)), depthOf(b + ivec2(0, 1)), depthOf(b + ivec2(1, 1)));
    bool moved = min(min(z.x, z.y), min(z.z, z.w)) < 0.0 || (outside ? pane > 0.2 : speed > 0.2);
    z = abs(z);
    float was = mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y), now = outside ? inv : inv / pc.z;
    if (moved && was * 0.95 > now + (outside ? 0.02 : 0.02 * now * now)) histW = 0.0;
  }

  // clip the history to what the neighbourhood allows
  m1 /= 9.0;
  vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, vec3(0.0)));
  vec3 ext = max(sd * mix(1.2, 0.9, clamp(speed * 0.12, 0.0, 1.0)), vec3(0.002));
  vec3 lo = max(m1 - ext, mn - 0.002), hi = min(m1 + ext, mxc + 0.002);
  // What flickers goes up and down around its history. Where the whole neighbourhood is different, or the picture keeps
  // drifting the same way (a shadow passing, a lamp fading), the light really changes
  vec2 dev = histW > 0.0 ? deviation(textureLod(tMoment, huv, 0.0).rg) : vec2(0.0);
  float change = smoothstep(0.45, 0.9, abs(dev.y) / (dev.x + 0.003));
  float calm = live || through ? 0.0 : (1.0 - smoothstep(0.7, 1.6, abs(m1.x - toY(around).x) / (dev.x + 0.01))) * (1.0 - change);
  vec3 wide = dev.x * calm * mix(1.0, 0.4, clamp(speed * 2.0, 0.0, 1.0)) * vec3(2.0, 1.2, 1.2);
  lo -= wide;
  hi += wide;
  vec3 ce = 0.5 * (lo + hi), ha = 0.5 * (hi - lo) + 1e-4;
  vec3 dv = hist - ce;
  vec3 ad = abs(dv) / ha;
  float over = max(ad.x, max(ad.y, ad.z));
  if (histW > 0.0) {
    // brightness, or g - r/2 + b/2 where that changes more: a lamp that turns from red to green stays as bright
    vec3 d = cur - hist;
    float e = abs(d.x + d.z - d.y) > abs(d.x) ? d.x + d.z - d.y : d.x;
    oMoment.rg = packDeviation(sqrt(mix(dev.x * dev.x, e * e, max(0.1, 1.0 / (histW + 1.0)))), mix(dev.y, e, 0.15));
  }
  // on the move a line thinner than a pixel fades over a few frames instead of breaking up
  float pull = 1.0 - (dyn || live || through ? 0.0 : 0.9 * ridge * (1.0 - clamp(speed / 30.0, 0.0, 1.0)));
  if (over > 1.0) hist = mix(hist, ce + dv / over, pull);

  // the further the history had to be pulled, the less it is worth
  histW /= 1.0 + max(over - 1.0, 0.0) * mix(0.05, 0.35, clamp(speed, 0.0, 1.0)) * pull;
  histW = min(histW, live ? 4.0 : mix(uMaxWeight.y, uMaxWeight.x, clamp(speed * 4.0, 0.0, 1.0))) * (1.0 - 0.85 * change);
  oColor = vec4(fromY(mix(hist, cur, curW / max(curW + histW, 1e-4))), histW + curW);
}`;

export interface TAAFrame {
  current: THREE.WebGLRenderTarget;
  depth: THREE.Texture;
  velocity: THREE.Texture | null;
  normal: THREE.Texture;
  near: number;
  far: number;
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
    this.hist = ['sc:taaA', 'sc:taaB'].map((name) => {
      const rt = makeTarget(name, { count: 2 });
      rt.textures[1].name = `${name}:moment`;
      rt.textures[1].type = THREE.UnsignedByteType;
      return rt;
    });
    this.mat = passMaterial('sc:taa', TAA_FRAG, {
      tCurrent: { value: null }, tDepth: { value: null }, tHistory: { value: null }, tMoment: { value: null }, tVelocity: { value: null }, tNormal: { value: null },
      uReproject: { value: new THREE.Matrix4() }, uJitter: { value: new THREE.Vector2() },
      uInSize: { value: new THREE.Vector2(1, 1) }, uOutSize: { value: new THREE.Vector2(1, 1) }, uNearFar: { value: new THREE.Vector2(0.05, 400) },
      uExposure: { value: 1 }, uHasVelocity: { value: 0 }, uAccumulate: { value: 0 }, uReset: { value: 1 },
      uMaxWeight: { value: new THREE.Vector2(3.5, 32) },
    }, { SHARPNESS: '2.29', TENSION: '0.66' });
  }

  get material(): THREE.ShaderMaterial { return this.mat; }

  /** Resolved frame at output resolution (exposed and tone-mapped, see scResolved(); a = accumulated weight). */
  get output(): THREE.WebGLRenderTarget { return this.hist[this.index]; }

  setSize(w: number, h: number): void {
    for (const rt of this.hist) rt.setSize(w, h);
    (this.mat.uniforms.uOutSize.value as THREE.Vector2).set(w, h);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, f: TAAFrame): void {
    const u = this.mat.uniforms;
    u.tCurrent.value = f.current.texture;
    u.tDepth.value = f.depth;
    u.tHistory.value = this.hist[this.index].textures[0];
    u.tMoment.value = this.hist[this.index].textures[1];
    u.tNormal.value = f.normal;
    u.tVelocity.value = f.velocity;
    u.uHasVelocity.value = f.velocity ? 1 : 0;
    (u.uNearFar.value as THREE.Vector2).set(f.near, f.far);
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
