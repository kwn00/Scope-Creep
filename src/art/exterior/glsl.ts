/**
 * Shared atmosphere for the exterior: one set of uniforms (sun, sky gradient, clouds, haze) used by
 * the sky dome, every city material (aerial perspective) and the skyWindow shader, so the horizon,
 * the haze over distant towers and the sun always agree.
 *
 * Sky model: stylised single-scattering look — a zenith→mid→horizon gradient whose horizon colour
 * turns toward the sun's azimuth, a Henyey-Greenstein Mie glow around the sun, a limb-darkened
 * disc, 2-D fbm cumulus with sun-ward self-shadowing + silver lining, and a high cirrus veil.
 * Aerial perspective: exponential height fog integrated along the view ray, in-scattering the sky's
 * own horizon colour (so far towers melt into the horizon exactly).
 */
import * as THREE from 'three';

export const ATMO = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSkyZenith: { value: new THREE.Color() },
  uSkyMid: { value: new THREE.Color() },
  uSkyHorizon: { value: new THREE.Color() },
  uSkySunHorizon: { value: new THREE.Color() },
  uSkyGround: { value: new THREE.Color() },
  uSkyIntensity: { value: 1 },
  uSkyBand: { value: 4 },
  uGlow: { value: new THREE.Color() },
  /** x: strength, y: HG g. */
  uGlowParams: { value: new THREE.Vector2(0.1, 0.8) },
  /** Sun disc radiance (colour × intensity). */
  uSunDisc: { value: new THREE.Color() },
  /** x: cos(inner radius), y: cos(outer radius). */
  uSunCos: { value: new THREE.Vector2(0.99996, 0.99994) },
  /** 1 = draw the disc (cube capture), 0 = omit (PMREM: the directional light carries the sun). */
  uSunOn: { value: 1 },
  /** x: coverage, y: opacity, z: altitude (m), w: noise scale (1/m). */
  uCloud: { value: new THREE.Vector4(0.4, 1, 1600, 1 / 2600) },
  uCloudLit: { value: new THREE.Color() },
  uCloudShade: { value: new THREE.Color() },
  uCloudOffset: { value: new THREE.Vector2() },
  uCirrus: { value: 0.3 },
  /** 1 while rendering the sky-only PMREM: a dark city/ground below the horizon for reflections. */
  uPmremGround: { value: 0 },
  /** x: extinction at street level (1/m), y: scale height (m). */
  uHaze: { value: new THREE.Vector2(1 / 6000, 900) },
};

/** Uniform declarations + sky / aerial-perspective functions. */
export const ATMO_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSkyZenith;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uSkySunHorizon;
uniform vec3 uSkyGround;
uniform float uSkyIntensity;
uniform float uSkyBand;
uniform vec3 uGlow;
uniform vec2 uGlowParams;
uniform vec2 uHaze;

float atmoHG(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.5663706 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}

/** Sky radiance (no clouds, no sun disc) along unit direction d. */
vec3 skyRadiance(vec3 d) {
  float lh = length(d.xz);
  vec2 hd = lh > 1e-4 ? d.xz / lh : vec2(0.0, 1.0);
  float ls = length(uSunDir.xz);
  vec2 hs = ls > 1e-4 ? uSunDir.xz / ls : vec2(0.0, 1.0);
  float az = dot(hd, hs) * 0.5 + 0.5;
  float toward = az * az * az;
  vec3 hor = mix(uSkyHorizon, uSkySunHorizon, toward);
  float e = clamp(d.y, 0.0, 1.0);
  float band = pow(1.0 - e, uSkyBand);
  vec3 upper = mix(uSkyMid, uSkyZenith, smoothstep(0.0, 0.9, e));
  vec3 col = mix(upper, hor, band);
  float mu = dot(d, uSunDir);
  col += uGlow * uGlowParams.x * (atmoHG(mu, uGlowParams.y) + 1.6 * atmoHG(mu, 0.3)) * (0.4 + 0.6 * band);
  col = d.y < 0.0 ? mix(hor, uSkyGround, smoothstep(0.0, 0.1, -d.y)) : col;
  return col * uSkyIntensity;
}

/** Exponential height fog along the ray camera → p, in-scattering the horizon sky. */
vec3 aerial(vec3 col, vec3 p) {
  vec3 v = p - cameraPosition;
  float dist = length(v);
  vec3 d = v / max(dist, 1e-3);
  float H = uHaze.y;
  float h0 = max(cameraPosition.y, 0.0);
  float h1 = max(p.y, 0.0);
  float dh = h1 - h0;
  float f = abs(dh) > 0.5 ? (exp(-h0 / H) - exp(-h1 / H)) * H / dh : exp(-h0 / H);
  float T = exp(-uHaze.x * dist * f);
  vec3 hd = normalize(vec3(d.x, max(d.y, 0.0) * 0.3 + 0.012, d.z));
  return col * T + skyRadiance(hd) * (1.0 - T);
}
`;

/** Hash / value noise / fbm. */
export const NOISE = /* glsl */ `
float cHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float cNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = cHash(i);
  float b = cHash(i + vec2(1.0, 0.0));
  float c = cHash(i + vec2(0.0, 1.0));
  float e = cHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, e, u.x), u.y);
}
float cFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    s += a * cNoise(p);
    p = m * p + 1.7;
    a *= 0.5;
  }
  return s / 0.984;
}
float cFbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 3; i++) {
    s += a * cNoise(p);
    p = m * p + 1.7;
    a *= 0.5;
  }
  return s / 0.875;
}
`;

/** Cloud layer + sun disc (sky dome only). Requires NOISE + ATMO_PARS. */
export const CLOUD_PARS = /* glsl */ `
uniform vec3 uSunDisc;
uniform vec2 uSunCos;
uniform float uSunOn;
uniform vec4 uCloud;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec2 uCloudOffset;
uniform float uCirrus;
uniform float uPmremGround;

vec3 sunDisc(vec3 d) {
  float mu = dot(d, uSunDir);
  float t = clamp((mu - uSunCos.y) / max(uSunCos.x - uSunCos.y, 1e-7), 0.0, 1.0);
  // limb darkening on the disc's own radius
  float r = clamp((1.0 - mu) / max(1.0 - uSunCos.y, 1e-7), 0.0, 1.0);
  float limb = 0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0));
  return uSunDisc * smoothstep(0.0, 1.0, t) * limb * uSunOn;
}

float cloudDensity(vec2 p) {
  vec2 w = vec2(cFbm3(p * 0.45 + 3.1), cFbm3(p * 0.45 + 7.7)) - 0.5;
  float base = cFbm(p + w * 1.4);
  float thr = mix(0.72, 0.36, uCloud.x);
  float dens = smoothstep(thr, thr + 0.11, base);
  return dens * (0.75 + 0.25 * smoothstep(thr + 0.05, thr + 0.25, base));
}

/** Cloud colour (rgb) and coverage (a) along d, given the clear sky colour behind it. */
vec4 cloudLayer(vec3 d, vec3 sky) {
  vec4 outc = vec4(0.0);
  if (d.y < 0.008) return outc;
  float mu = dot(d, uSunDir);
  float ls = length(uSunDir.xz);
  vec2 sdir = ls > 1e-3 ? uSunDir.xz / ls : vec2(0.0, 1.0);
  // high cirrus veil (under the cumulus)
  if (uCirrus > 0.0) {
    float t2 = 7000.0 / d.y;
    vec2 q = d.xz * t2 * (uCloud.w * 0.35) + uCloudOffset * 0.37;
    q = vec2(q.x * 0.35 + q.y * 0.94, -q.x * 0.94 + q.y * 0.35) * vec2(0.45, 1.5);
    float c = cFbm(q + vec2(cFbm3(q * 0.4) * 2.5, 0.0));
    float ca = smoothstep(0.52, 0.86, c) * smoothstep(0.35, 0.7, cFbm3(q * 0.21 + 4.0)) * uCirrus * smoothstep(0.01, 0.2, d.y);
    vec3 cc = mix(uCloudLit, sky, 0.35) + uGlow * atmoHG(mu, 0.7) * 0.25;
    float far2 = 1.0 - exp(-t2 / 60000.0);
    cc = mix(cc, sky, far2);
    outc = vec4(cc, ca * (1.0 - far2 * 0.6));
  }
  float t = uCloud.z / d.y;
  vec2 p = d.xz * t * uCloud.w + uCloudOffset;
  float dens = cloudDensity(p);
  if (dens <= 0.001) return outc;
  // self-shadowing toward the sun + thickness darkening
  float dS = cloudDensity(p + sdir * 0.22);
  float dS2 = cloudDensity(p + sdir * 0.5);
  float light = clamp(1.0 - (0.62 * dS + 0.38 * dS2) * 0.95, 0.0, 1.0);
  light = mix(light, 1.0, 0.18);
  vec3 col = mix(uCloudShade, uCloudLit, light);
  // bright rims where the cloud is thin, strongest toward the sun (silver lining)
  float rim = (1.0 - dens) * (0.35 + 2.2 * atmoHG(mu, 0.75));
  col += uGlow * uGlowParams.x * rim * 6.0;
  // sky bounce from below + distance haze
  col = mix(col, col * 0.65 + sky * 0.35, 0.3);
  float far = 1.0 - exp(-t / 32000.0);
  col = mix(col, sky * 1.02, far * 0.9);
  float a = dens * uCloud.y * smoothstep(0.008, 0.07, d.y);
  outc.rgb = mix(outc.rgb, col, a);
  outc.a = outc.a + a * (1.0 - outc.a);
  return outc;
}
`;
