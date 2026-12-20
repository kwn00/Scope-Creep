/**
 * GLSL for the post pipeline: dual-filter bloom (13-tap down / 3×3 tent up, Jimenez 2014) and the
 * final composite (AO, bloom, height haze, exposure, filmic tone mapping, grade, vignette, grain,
 * edge chromatic aberration, sRGB). All passes draw a FullScreenQuad (uv in vUv).
 */

export const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/** 13-tap downsample. With PREFILTER: soft-knee threshold + Karis average (kills fireflies). */
export const BLOOM_DOWN_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;       // source texel size
  uniform vec4 uThreshold;   // threshold, knee, 2*knee, 0.25/knee
  uniform float uClampMax;
  varying vec2 vUv;

  vec3 tap(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }

  #ifdef PREFILTER
  vec3 thresh(vec3 c) {
    c = min(c, vec3(uClampMax));
    float br = max(c.r, max(c.g, c.b));
    float rq = clamp(br - uThreshold.x + uThreshold.y, 0.0, uThreshold.z);
    rq = rq * rq * uThreshold.w;
    return c * (max(rq, br - uThreshold.x) / max(br, 1e-4));
  }
  float karis(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
  vec3 grp(vec3 a, vec3 b, vec3 c, vec3 d) {
    a = thresh(a); b = thresh(b); c = thresh(c); d = thresh(d);
    float wa = karis(a), wb = karis(b), wc = karis(c), wd = karis(d);
    return (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  }
  #else
  vec3 grp(vec3 a, vec3 b, vec3 c, vec3 d) { return (a + b + c + d) * 0.25; }
  #endif

  void main() {
    vec3 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
    vec3 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0, 0.0)), f = tap(vec2(2.0, 0.0));
    vec3 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
    vec3 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
    vec3 col = grp(j, k, l, m) * 0.5
      + grp(a, b, d, e) * 0.125 + grp(b, c, e, f) * 0.125
      + grp(d, e, g, h) * 0.125 + grp(e, f, h, i) * 0.125;
    #ifdef PREFILTER
      // fade sources at the frame border: edge-clamped sampling would smear them into big blobs
      vec2 eb = min(vUv, 1.0 - vUv);
      col *= smoothstep(0.0, 0.04, min(eb.x, eb.y));
    #endif
    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
  }`;

/** 3×3 tent upsample, additively blended onto the next larger mip. */
export const BLOOM_UP_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  uniform float uRadius;
  uniform float uWeight;
  varying vec2 vUv;
  vec3 tap(vec2 o) { return texture2D(tSrc, vUv + o * uTexel * uRadius).rgb; }
  void main() {
    vec3 s = tap(vec2(0.0)) * 4.0
      + (tap(vec2(-1.0, 0.0)) + tap(vec2(1.0, 0.0)) + tap(vec2(0.0, -1.0)) + tap(vec2(0.0, 1.0))) * 2.0
      + tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
    gl_FragColor = vec4(s * (uWeight / 16.0), 1.0);
  }`;

/**
 * Final composite. Inputs are linear HDR; output is display-referred sRGB (or sRGB into the LDR
 * target when FXAA follows).
 * Defines: USE_AO, USE_BLOOM, USE_HAZE, USE_GRAIN, USE_CHROMA, TONEMAP (0 ACES, 1 AgX, 2 Neutral).
 */
export const COMPOSITE_FRAG = /* glsl */ `
  #include <common>
  #include <packing>
  uniform sampler2D tColor;
  uniform highp sampler2D tDepth;
  uniform sampler2D tAO;
  uniform sampler2D tBloom;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform mat4 uProjInv;
  uniform mat4 uCamWorld;
  uniform float uAO;
  uniform vec2 uAOFade;         // view distance where AO starts / finishes fading out (fog)
  uniform float uBloom;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uShadowTint;
  uniform vec3 uHighTint;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uChroma;
  uniform float uTime;
  uniform vec3 uHazeColor;
  uniform vec4 uHaze;           // density, base height, falloff, max distance
  varying vec2 vUv;

  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  vec3 acesFilmic(vec3 color) {
    const mat3 ACESInputMat = mat3(
      vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 ACESOutputMat = mat3(
      vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    color = ACESInputMat * (color / 0.6);
    vec3 a = color * (color + 0.0245786) - 0.000090537;
    vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
    color = ACESOutputMat * (a / b);
    return clamp(color, 0.0, 1.0);
  }

  vec3 agx(vec3 color) {
    const mat3 toRec2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
    const mat3 fromRec2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
    const mat3 inset = mat3(
      vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
      vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
      vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
    const mat3 outset = mat3(
      vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
      vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
      vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
    color = inset * (toRec2020 * color);
    color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.499999, 0.0, 1.0);
    vec3 x2 = color * color; vec3 x4 = x2 * x2;
    color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
    color = outset * color;
    color = pow(max(vec3(0.0), color), vec3(2.2));
    return clamp(fromRec2020 * color, 0.0, 1.0);
  }

  vec3 neutral(vec3 color) {
    const float start = 0.76;
    const float desat = 0.15;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < start) return color;
    float d = 1.0 - start;
    float newPeak = 1.0 - d * d / (peak + d - start);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desat * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), g);
  }

  vec3 toSRGB(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;
    vec3 col;
    #ifdef USE_CHROMA
      vec2 cd = uv - 0.5;
      vec2 off = cd * dot(cd, cd) * uChroma * 0.012;
      col = vec3(texture2D(tColor, uv - off).r, texture2D(tColor, uv).g, texture2D(tColor, uv + off).b);
    #else
      col = texture2D(tColor, uv).rgb;
    #endif

    float depth = texture2D(tDepth, uv).r;
    float viewDist = -perspectiveDepthToViewZ(depth, uCameraNear, uCameraFar);

    #ifdef USE_AO
      float ao = texture2D(tAO, uv).r;
      // Emissive / very bright pixels (panels, lasers, neon, sun-hot spots) and fogged distance keep their light.
      float k = uAO * (1.0 - smoothstep(1.6, 4.0, lum(col))) * (1.0 - smoothstep(uAOFade.x, uAOFade.y, viewDist));
      col *= mix(1.0, ao, k);
    #endif

    #ifdef USE_HAZE
      if (depth < 1.0) {
        vec4 vp = uProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vp /= vp.w;
        vec3 wp = (uCamWorld * vec4(vp.xyz, 1.0)).xyz;
        vec3 ro = (uCamWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 rd = wp - ro;
        float dist = min(length(rd), uHaze.w);
        rd = normalize(rd);
        float b = uHaze.z;
        float ry = abs(rd.y) < 1e-3 ? 1e-3 : rd.y;
        float amount = uHaze.x * exp(-(ro.y - uHaze.y) * b) * (1.0 - exp(-dist * ry * b)) / (ry * b);
        float f = 1.0 - exp(-max(amount, 0.0));
        col = mix(col, uHazeColor, f);
      }
    #endif

    #ifdef USE_BLOOM
      col += texture2D(tBloom, uv).rgb * uBloom;
    #endif

    col *= uExposure;
    #if TONEMAP == 1
      col = agx(col);
    #elif TONEMAP == 2
      col = neutral(col);
    #else
      col = acesFilmic(col);
    #endif

    // grade (display-linear): saturation, split tone
    float l = lum(col);
    col = mix(vec3(l), col, uSaturation);
    float hw = smoothstep(0.05, 0.85, l);
    col *= mix(uShadowTint, uHighTint, hw);

    vec3 s = toSRGB(col);
    // gentle S-curve contrast around mid grey (keeps black & white points)
    s = clamp(s, 0.0, 1.0);
    vec3 sc = s * s * (3.0 - 2.0 * s);
    s = mix(s, sc, uContrast);

    // vignette (aspect-correct, soft)
    vec2 vq = (uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
    float vig = smoothstep(0.45, 1.25, length(vq));
    s *= 1.0 - uVignette * vig;

    // film grain (luma-weighted, strongest in mids) + always-on dithering against banding
    float n = hash12(gl_FragCoord.xy + fract(uTime) * 1000.0);
    #ifdef USE_GRAIN
      float gl = lum(s);
      s += (n - 0.5) * uGrain * (0.35 + gl * (1.0 - gl) * 2.6);
    #endif
    float n2 = hash12(gl_FragCoord.yx * 1.37 + 17.0);
    s += (n + n2 - 1.0) / 255.0;

    gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
    #if DEBUG_VIEW == 1
      gl_FragColor = vec4(vec3(texture2D(tAO, uv).r), 1.0);
    #elif DEBUG_VIEW == 2
      gl_FragColor = vec4(toSRGB(acesFilmic(texture2D(tBloom, uv).rgb * uBloom * 4.0)), 1.0);
    #endif
  }`;
