/**
 * Screen-space reflections (high / ultra), half resolution.
 *
 *  trace    one ray per half-res texel close to the mirror direction, marched in screen space with steps that
 *           grow from one texel, perspective-correct depth and a bisection refine. Returns the hit radiance
 *           from a mip chain (cone width from roughness × distance).
 *  resolve  plane- and roughness-aware filter (3×3, plus a ring on satin surfaces), then temporal accumulation reprojected through the
 *           VIRTUAL image point (surface + hit distance), so reflections do not swim on the floor. Only old texels of the same
 *           surface count: a bead or a bar a few pixels wide would otherwise pick up "no reflection" from the wood around it,
 *           fall back to its probe and flicker between the two.
 *
 * Output is premultiplied by a confidence that falls to 0 at screen edges, for rays that come back to
 * the camera, for hits on back faces, for long rays and above the roughness limit. The composite then
 * swaps exactly that share of the material's own probe specular for the traced radiance, so a miss
 * simply is the probe reflection: no seam, no double counting.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';
import { NOISE_GLSL, blueNoiseTexture } from '../noise';

const TRACE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
layout(location = 1) out highp vec4 oHit;
uniform highp sampler2D tZ;
uniform highp sampler2D tN;
uniform sampler2D tColor;      // half-size colour, mip chain
uniform sampler2D tSharp;      // full-size colour
uniform vec4 uProj;
uniform vec2 uP;               // projection [0], [5]
uniform vec2 uPj;              // projection [8], [9]
uniform vec4 uHalfMap;
uniform ivec2 uHalfMax;
uniform vec2 uUvToHalf;
uniform float uFar;
uniform float uNear;
uniform float uMaxDist;
uniform vec2 uRough;           // fade start, end
uniform float uThickness;
uniform float uExposure;
${NOISE_GLSL}

vec2 project(vec3 p) { return (vec2(p.x * uP.x, p.y * uP.y) / -p.z - uPj) * 0.5 + 0.5; }
float zAt(vec2 uv) { return texelFetch(tZ, clamp(ivec2(uv * uUvToHalf), ivec2(0), uHalfMax), 0).r; }

vec3 posAt(ivec2 p) {
  p = clamp(p, ivec2(0), uHalfMax);
  return scViewPos(vec2(p) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, p, 0).r, uProj);
}

void main() {
  oColor = vec4(0.0);
  oHit = vec4(0.0);
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(tN, px, 0);
  float z = texelFetch(tZ, px, 0).r;
  // carpet, plaster, unlit surfaces and the sky cost nothing
  if (g.z < 0.0 || g.z >= uRough.y || g.w < 0.012 || z > uFar * 0.9) return;
  vec3 P = scViewPos(vec2(px) * uHalfMap.xy + uHalfMap.zw, z, uProj);
  vec3 V = normalize(P);
  vec3 N = scOctDecode(g.xy);

  // A narrow core of the GGX lobe: the mip chain below supplies the width of the cone, so the rays only have
  // to break up its regular pattern. Few, coherent rays make reflections that hold still.
  vec2 xi = scNoise2(gl_FragCoord.xy);
  float a = g.z * g.z;
  float yv = xi.y * 0.3;
  float ct = sqrt((1.0 - yv) / (1.0 + (a * a - 1.0) * yv));
  float st = sqrt(max(0.0, 1.0 - ct * ct));
  float ph = 2.0 * SC_PI * xi.x;
  vec3 up = abs(N.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N)), B = cross(N, T);
  vec3 H = normalize(T * (st * cos(ph)) + B * (st * sin(ph)) + N * ct);
  vec3 R = reflect(V, H);
  // the true plane, from depth: a bump must not send the ray into the floor, where it would pick up the floor itself
  vec3 xr = posAt(px + ivec2(1, 0)) - P, xl = P - posAt(px - ivec2(1, 0));
  vec3 yr = posAt(px + ivec2(0, 1)) - P, yl = P - posAt(px - ivec2(0, 1));
  vec3 Ng = normalize(cross(abs(xr.z) < abs(xl.z) ? xr : xl, abs(yr.z) < abs(yl.z) ? yr : yl));
  if (!(dot(Ng, N) > 0.7)) Ng = N;
  float lift = max(0.02, -0.5 * dot(V, Ng)) - dot(R, Ng);
  if (lift > 0.0) R = normalize(R + Ng * lift);

  // clip the ray to the near plane and to the screen
  vec3 O = P + Ng * 0.002;
  float L = uMaxDist;
  if (O.z + R.z * L > -uNear * 2.0) L = (-uNear * 2.0 - O.z) / R.z;
  vec3 E = O + R * L;
  vec2 s0 = project(O), s1 = project(E);
  vec2 d = s1 - s0;
  vec2 lim = vec2(abs(d.x) > 1e-6 ? ((d.x > 0.0 ? 1.0 : 0.0) - s0.x) / d.x : 1e6, abs(d.y) > 1e-6 ? ((d.y > 0.0 ? 1.0 : 0.0) - s0.y) / d.y : 1e6);
  float tMax = min(1.0, min(lim.x, lim.y));
  float lenPx = length(d * tMax * uUvToHalf);
  if (lenPx < 0.7 || tMax <= 0.0) return;
  float k0 = 1.0 / -O.z, k1 = 1.0 / -E.z;
  float steps = min(float(STEPS), ceil(lenPx));
  // Steps grow geometrically from about one texel: exact where the ray leaves the surface (the foot of a wall, a
  // chair leg), coarse far away. (e^gr - 1) / gr = texels per even step / first step, solved by iteration.
  float per = max(lenPx / steps / 1.25, 1.0);
  float gr = per < 1.02 ? 0.0 : log(1.0 + per * log(1.0 + per * (1.0 + log(per))));
  float gn = gr > 0.0 ? 1.0 / (exp(gr) - 1.0) : 0.0;
  float jit = 0.4 + 0.6 * fract(xi.x * 7.0 + xi.y * 3.0);
  float above = 0.004 + 0.0012 * z;

  float t = 0.0, tPrev = 0.0, zPrev = z;
  bool hit = false;
  for (int i = 0; i < STEPS; i++) {
    if (float(i) >= steps) break;
    float u = (float(i) + jit) / steps;
    t = tMax * min(1.0, gr > 0.0 ? (exp(gr * u) - 1.0) * gn : u);
    vec2 uv = s0 + d * t;
    float zr = 1.0 / mix(k0, k1, t);
    float zq = zAt(uv);
    float dz = zr - zq;
    if (dz > 0.0 && dz < uThickness + 0.012 * zr + abs(zr - zPrev)) {
      // the mirror itself is not in its own reflection: what is hit must stand above it or face another way
      if (dot(scViewPos(uv, zq, uProj) - P, Ng) > above || dot(scOctDecode(texelFetch(tN, clamp(ivec2(uv * uUvToHalf), ivec2(0), uHalfMax), 0).xy), Ng) < 0.75) { hit = true; break; }
    }
    tPrev = t;
    zPrev = zr;
  }
  if (!hit) return;
  for (int i = 0; i < REFINE; i++) {
    float m = 0.5 * (tPrev + t);
    float zr = 1.0 / mix(k0, k1, m);
    if (zr > zAt(s0 + d * m)) t = m; else tPrev = m;
  }
  vec2 uv = s0 + d * t;
  float zr = 1.0 / mix(k0, k1, t);
  float zs = zAt(uv);
  float gap = abs(zr - zs) / (uThickness + 0.02 * zr);
  if (gap > 1.0) return;
  vec4 gh = texelFetch(tN, clamp(ivec2(uv * uUvToHalf), ivec2(0), uHalfMax), 0);

  vec3 Q = scViewPos(uv, zs, uProj);
  float dist = length(Q - P);
  vec2 e = smoothstep(vec2(0.0), vec2(0.12, 0.15), min(uv, 1.0 - uv));
  float conf = e.x * e.y * (1.0 - smoothstep(0.6, 1.0, gap));
  if (gh.z >= 0.0) conf *= 1.0 - smoothstep(0.0, 0.3, dot(scOctDecode(gh.xy), R)); // back of something
  conf *= 1.0 - smoothstep(0.55, 0.95, dot(R, -V));                       // towards the camera
  conf *= 1.0 - smoothstep(0.6, 1.0, dist / uMaxDist);
  conf *= 1.0 - smoothstep(uRough.x, uRough.y, g.z);

  // cone footprint in half-res pixels at the hit
  float cone = a * 0.9 * dist / max(zs, 0.05) * uP.y * uUvToHalf.y * 0.5;
  float lod = log2(max(cone, 1e-3));
  vec3 c = lod < -0.5 ? textureLod(tSharp, uv, 0.0).rgb : textureLod(tColor, uv, max(lod, 0.0)).rgb;
  // hot texels (lamps) must not turn into fireflies
  float l = scLum(c);
  c *= min(1.0, 14.0 / max(l * uExposure, 1e-4));
  oColor = vec4(c * conf, conf);
  oHit = vec4(dist, 0.0, 0.0, 1.0);
}`;

const RESOLVE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tTrace;
uniform highp sampler2D tHit;
uniform highp sampler2D tZ;
uniform highp sampler2D tN;
uniform sampler2D tHist;
uniform highp sampler2D tPrevZ;
uniform highp sampler2D tPrevN;
uniform vec4 uProj;
uniform vec4 uHalfMap;
uniform ivec2 uHalfMax;
uniform vec4 uPrevMap;         // previous frame's uvMap
uniform mat4 uViewToPrev;      // current view space → previous clip space (no jitter)
uniform float uBlend;          // weight of the new frame; 1 = no history
uniform vec2 uRough;           // fade start, end

uniform float uExposure;
float weightLum(vec3 c) { return 1.0 / (1.0 + scLum(c) * uExposure); }

/** Is n the same face as g (normal N), of the same material? The camera turns a few degrees between two frames at most. */
float alike(vec4 n, vec4 g, vec3 N) {
  float d = max(dot(N, scOctDecode(n.xy)), 0.0);
  d *= d; d *= d;
  return d * d * step(0.0, n.z) * max(0.0, 1.0 - abs(n.z - g.z) * 5.0) * max(0.0, 1.0 - abs(n.w - g.w) * 4.0);
}

/** The old result at uv, from the texels that show the same face at about depth z. False: there are none. */
bool history(vec2 uv, float z, float slack, vec4 g, vec3 N, out vec4 h) {
  vec2 p = (uv - uPrevMap.zw) / uPrevMap.xy, f = fract(p);
  ivec2 b = ivec2(floor(p));
  h = vec4(0.0);
  float ws = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1), q = b + o;
    if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, uHalfMax))) continue;
    vec4 n = texelFetch(tPrevN, q, 0);
    vec2 k = mix(1.0 - f, f, vec2(o));
    float w = (k.x * k.y + 1e-3) * step(abs(texelFetch(tPrevZ, q, 0).r - z), slack * (z + 1.5));
    w *= alike(n, g, N);
    h += texelFetch(tHist, q, 0) * w;
    ws += w;
  }
  h /= max(ws, 1e-5);
  return ws > 0.02;
}
/** The same from further around. A strip two texels wide often has none right there, but a little further along it does. */
bool historyNear(vec2 uv, float z, vec4 g, vec3 N, out vec4 h) {
  ivec2 b = ivec2(round((uv - uPrevMap.zw) / uPrevMap.xy));
  h = vec4(0.0);
  float ws = 0.0;
  for (int i = 0; i < 25; i++) {
    ivec2 o = ivec2(i % 5 - 2, i / 5 - 2), q = b + o;
    if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, uHalfMax))) continue;
    vec4 n = texelFetch(tPrevN, q, 0);
    float w = alike(n, g, N) / float(1 + o.x * o.x + o.y * o.y);
    if (w <= 0.0 || abs(texelFetch(tPrevZ, q, 0).r - z) > 0.04 * (z + 1.5)) continue;
    h += texelFetch(tHist, q, 0) * w;
    ws += w;
  }
  h /= max(ws, 1e-5);
  return ws > 0.0;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  oColor = vec4(0.0);
  vec4 g = texelFetch(tN, px, 0);
  // nothing was traced on plaster, carpet and paper: most of a picture costs one fetch here
  if (g.z < 0.0 || g.w < 0.012 || g.z >= uRough.y) return;
  float z = texelFetch(tZ, px, 0).r;
  vec3 P = scViewPos(vec2(px) * uHalfMap.xy + uHalfMap.zw, z, uProj);
  vec3 N = scOctDecode(g.xy);
  float k = 1.0 / (0.02 * z + 0.01);
  float off = mix(0.12, 1.0, smoothstep(0.02, 0.3, g.z)); // mirrors keep their detail

  vec4 sum = vec4(0.0), m1 = vec4(0.0), m2 = vec4(0.0);
  float wsum = 0.0, hit = 0.0, hsum = 0.0, whit = 0.0, wm = 0.0;
  // dense 3×3 + a ring for blurry surfaces, wider the rougher they are: the edge between "seen on screen" and
  // "taken from the probe" dissolves instead of cutting through the floor. (A 3×3 with gaps would let the finest
  // noise through untouched: neighbours would not share a single sample.)
  int taps = g.z < 0.1 ? 9 : 17;
  float ring = mix(1.0, 2.0, smoothstep(0.12, 0.35, g.z));
  for (int i = 0; i < 17; i++) {
    if (i >= taps) break;
    int x = i % 3 - 1, y = i / 3 - 1;
    if (i >= 9) {
      float an = (float(i - 9) + 0.25) * 0.7853982;
      x = int(round(cos(an) * 2.4 * ring));
      y = int(round(sin(an) * 2.4 * ring));
    }
    ivec2 q = clamp(px + ivec2(x, y), ivec2(0), uHalfMax);
    vec4 c = texelFetch(tTrace, q, 0);
    vec4 gn = texelFetch(tN, q, 0);
    vec3 Q = scViewPos(vec2(q) * uHalfMap.xy + uHalfMap.zw, texelFetch(tZ, q, 0).r, uProj);
    float w = (x == 0 && y == 0) ? 1.0 : off * (i >= 9 ? 0.45 : (x == 0 || y == 0) ? 0.75 : 0.5);
    w *= max(0.0, 1.0 - abs(dot(N, Q - P)) * k);
    w *= pow(max(dot(N, scOctDecode(gn.xy)), 0.0), 24.0) * step(0.0, gn.z);
    w *= max(0.0, 1.0 - abs(gn.z - g.z) * 5.0);
    float wl = w * weightLum(c.rgb);
    sum += c * wl;
    wsum += wl;
    float wh = w * c.a;
    hit += texelFetch(tHit, q, 0).r * wh;
    hsum += wh;
    whit += w * step(1e-4, c.a);
    vec4 t = vec4(c.rgb * uExposure * weightLum(c.rgb), c.a);
    m1 += t * w;
    m2 += t * t * w;
    wm += w;
  }
  vec4 cur = wsum > 1e-5 ? sum / wsum : vec4(0.0);
  oColor = cur;
  if (uBlend >= 1.0) return;

  // reflections move with their virtual image, the rougher the surface the more with the surface itself
  float h = hsum > 1e-4 ? hit / hsum : 0.0;
  vec3 Pv = P + normalize(P) * h * (1.0 - smoothstep(0.1, 0.5, g.z));
  vec4 pc = uViewToPrev * vec4(Pv, 1.0);
  vec4 ps = uViewToPrev * vec4(P, 1.0);
  if (pc.w <= 0.0 || ps.w <= 0.0) return;
  vec4 hs;
  vec2 us = ps.xy / ps.w * 0.5 + 0.5;
  if (!history(pc.xy / pc.w * 0.5 + 0.5, ps.w, 0.1, g, N, hs) && !history(us, ps.w, 0.04, g, N, hs) && !historyNear(us, ps.w, g, N, hs)) {
    // a first sample from a ray or two: a lamp hit by chance must not start as a white spot that lasts for a while
    if (wm < 3.0) oColor.rgb *= min(1.0, 0.6 / max(scLum(cur.rgb) * uExposure, 1e-4));
    return;
  }
  m1 /= wm;
  vec4 sd = sqrt(max(m2 / wm - m1 * m1, vec4(0.0)));
  vec4 ht = vec4(hs.rgb * uExposure * weightLum(hs.rgb), hs.a);
  // Limit the history to what this frame shows around here. On satin surfaces only gently (a tenth per frame): half of the
  // rays towards a thin lamp miss it, and a frame full of misses must not wipe out what the last ones found. The same where
  // few neighbours lie on this surface
  float loose = max(mix(0.2, 0.9, smoothstep(0.05, 0.25, g.z)), 0.9 * (1.0 - smoothstep(1.0, 3.0, wm)));
  vec4 ext = sd * 1.6 + 0.01 + loose * abs(ht - m1);
  ht = clamp(ht, m1 - ext, m1 + ext);
  // Whether a ray hits is chance; how far a hit counts is not: it fades towards the edge of the screen. The old result must not
  // carry its confidence along with the wall into that zone, else the reflection stays while walking and goes when one stops
  if (whit > 0.5) ht *= mix(1.0, min(1.0, (1.1 * hsum / whit + 0.02) / max(ht.a, 1e-4)), 0.5);
  vec3 hc = ht.rgb / (max(1.0 - scLum(ht.rgb), 0.02) * uExposure);
  float wc = uBlend * weightLum(cur.rgb), wo = (1.0 - uBlend) * weightLum(hc);
  oColor = vec4((cur.rgb * wc + hc * wo) / (wc + wo), mix(ht.a, cur.a, uBlend));
}`;

export interface SSRSettings {
  /** Preset exposure (luminance weights work on what the eye sees). */
  exposure: number;
  /** Roughness where reflections start to fade / are gone. */
  roughFade: [number, number];
  maxDist: number;
  thickness: number;
}

export interface SSRFrame {
  z: THREE.Texture;
  n: THREE.Texture;
  prevZ: THREE.Texture;
  prevN: THREE.Texture;
  halfColor: THREE.Texture;
  color: THREE.Texture;
  proj: THREE.Vector4;
  halfMap: THREE.Vector4;
  prevHalfMap: THREE.Vector4;
  projection: THREE.Matrix4;
  viewToPrev: THREE.Matrix4;
  near: number;
  far: number;
  phase: THREE.Vector2;
  /** 1 = ignore history. */
  blend: number;
  fullW: number;
  fullH: number;
}

export class SSRPass {
  private readonly trace = makeTarget('sc:ssrTrace', { count: 2 });
  private readonly hist = [makeTarget('sc:ssrA'), makeTarget('sc:ssrB')];
  private index = 0;
  private readonly traceMat: THREE.ShaderMaterial;
  private readonly resolveMat: THREE.ShaderMaterial;

  constructor(steps: number, refine: number) {
    this.trace.textures[0].minFilter = this.trace.textures[0].magFilter = THREE.NearestFilter;
    const hit = this.trace.textures[1];
    hit.format = THREE.RedFormat;
    hit.minFilter = hit.magFilter = THREE.NearestFilter;
    hit.name = 'sc:ssrHit';
    const shared = {
      tZ: { value: null as THREE.Texture | null }, tN: { value: null as THREE.Texture | null },
      uProj: { value: new THREE.Vector4() }, uHalfMap: { value: new THREE.Vector4() },
      uHalfMax: { value: new THREE.Vector2() }, uUvToHalf: { value: new THREE.Vector2() }, uExposure: { value: 1 },
      uRough: { value: new THREE.Vector2(0.35, 0.6) },
    };
    this.traceMat = passMaterial('sc:ssrTrace', TRACE_FRAG, {
      ...shared,
      tColor: { value: null }, tSharp: { value: null }, tNoise: { value: blueNoiseTexture() }, uNoisePhase: { value: new THREE.Vector2() },
      uP: { value: new THREE.Vector2() }, uPj: { value: new THREE.Vector2() },
      uFar: { value: 400 }, uNear: { value: 0.03 }, uMaxDist: { value: 14 }, uThickness: { value: 0.12 },
    }, { STEPS: steps, REFINE: refine });
    this.resolveMat = passMaterial('sc:ssrResolve', RESOLVE_FRAG, {
      ...shared,
      tTrace: { value: this.trace.textures[0] }, tHit: { value: hit }, tHist: { value: null }, tPrevZ: { value: null }, tPrevN: { value: null },
      uPrevMap: { value: new THREE.Vector4() }, uViewToPrev: { value: new THREE.Matrix4() }, uBlend: { value: 1 },
    });
  }

  get texture(): THREE.Texture { return this.hist[this.index].texture; }
  /** From this roughness on there are no traced reflections. */
  get roughest(): number { return (this.traceMat.uniforms.uRough.value as THREE.Vector2).y; }
  get materials(): THREE.ShaderMaterial[] { return [this.traceMat, this.resolveMat]; }

  configure(s: SSRSettings): void {
    const u = this.traceMat.uniforms;
    (u.uRough.value as THREE.Vector2).set(s.roughFade[0], s.roughFade[1]);
    u.uMaxDist.value = s.maxDist;
    u.uThickness.value = s.thickness;
    u.uExposure.value = Math.max(1e-3, s.exposure); // shared with the resolve
  }

  setSize(w: number, h: number): void {
    this.trace.setSize(w, h);
    this.hist[0].setSize(w, h);
    this.hist[1].setSize(w, h);
    (this.traceMat.uniforms.uHalfMax.value as THREE.Vector2).set(w - 1, h - 1);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, f: SSRFrame): void {
    const u = this.traceMat.uniforms;
    u.tZ.value = f.z;
    u.tN.value = f.n;
    u.tColor.value = f.halfColor;
    u.tSharp.value = f.color;
    (u.uProj.value as THREE.Vector4).copy(f.proj);
    (u.uHalfMap.value as THREE.Vector4).copy(f.halfMap);
    (u.uUvToHalf.value as THREE.Vector2).set(f.fullW / 2, f.fullH / 2);
    const e = f.projection.elements;
    (u.uP.value as THREE.Vector2).set(e[0], e[5]);
    (u.uPj.value as THREE.Vector2).set(e[8], e[9]);
    u.uNear.value = f.near;
    u.uFar.value = f.far;
    (u.uNoisePhase.value as THREE.Vector2).copy(f.phase);
    fs.draw(r, this.traceMat, this.trace);

    const v = this.resolveMat.uniforms;
    v.tHist.value = this.hist[this.index].texture;
    v.tPrevZ.value = f.prevZ;
    v.tPrevN.value = f.prevN;
    (v.uPrevMap.value as THREE.Vector4).copy(f.prevHalfMap);
    (v.uViewToPrev.value as THREE.Matrix4).copy(f.viewToPrev);
    v.uBlend.value = f.blend;
    this.index ^= 1;
    fs.draw(r, this.resolveMat, this.hist[this.index]);
  }

  bytes(): number { return targetBytes(this.trace) + targetBytes(this.hist[0]) * 2; }

  dispose(): void {
    this.trace.dispose();
    this.hist[0].dispose();
    this.hist[1].dispose();
    this.traceMat.dispose();
    this.resolveMat.dispose();
  }
}
