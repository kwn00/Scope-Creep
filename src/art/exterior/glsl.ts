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

/** Cloud-noise units after which the cloud map repeats. */
const CLOUD_TILE = 8;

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
  /** 1 = cumulus in the sky dome (low tier, reflections of the city), 0 = left out: windows draw them moving. */
  uCumulus: { value: 1 },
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
uniform float uCumulus;        // 0: drawn live by the windows (skyWindow, backdrop), not into the cube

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
  if (uCumulus < 0.5) return outc;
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

/** Tiling value-noise fbm, for the cloud map. */
const MAP_FRAG = /* glsl */ `
varying vec2 vUv;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(h(a), h(vec2(b.x, a.y)), u.x), mix(h(vec2(a.x, b.y)), h(b), u.x), u.y);
}
float fbm(vec2 p, float per, float seed) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) { s += a * vn(p + seed, per); n += a; p *= 2.0; per *= 2.0; a *= 0.52; }
  return s / n;
}
float ridge(vec2 p, float per, float seed) { // billows: cauliflower tops
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 5; i++) { float v = abs(vn(p + seed, per) * 2.0 - 1.0); s += a * (1.0 - v); n += a; p *= 2.0; per *= 2.0; a *= 0.5; }
  return s / n;
}
void main() {
  vec2 p = vUv * ${CLOUD_TILE.toFixed(1)};
  vec2 w = vec2(fbm(p * 1.0, ${CLOUD_TILE.toFixed(1)}, 0.0), fbm(p * 1.0, ${CLOUD_TILE.toFixed(1)}, 19.0)) - 0.5;
  float base = fbm(p + w * 0.9, ${CLOUD_TILE.toFixed(1)}, 5.0);
  float bil = ridge(p * 2.0 + w * 1.5, ${(CLOUD_TILE * 2).toFixed(1)}, 3.0);
  gl_FragColor = vec4(base, bil, 0.0, 1.0);
}`;

let cloudMap: { rt: THREE.WebGLRenderTarget; renderer: THREE.WebGLRenderer } | null = null;
/** Drop the cloud map (its GPU context is gone). */
export function forgetCloudTexture(): void {
  cloudMap?.rt.dispose();
  cloudMap = null;
}

/** 1024² tiling cloud field: r = coverage noise, g = billows. Rendered once per renderer (5 ms). */
export function cloudTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (cloudMap && cloudMap.renderer === renderer) return cloudMap.rt.texture;
  cloudMap?.rt.dispose();
  const rt = new THREE.WebGLRenderTarget(1024, 1024, {
    format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4,
  });
  rt.texture.name = 'sc:cloudMap';
  rt.texture.userData.shared = true;
  const mat = new THREE.ShaderMaterial({
    name: 'ext:cloudMap',
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: MAP_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(prev);
  quad.geometry.dispose();
  mat.dispose();
  cloudMap = { rt, renderer };
  return rt.texture;
}

/**
 * What a ray from the player sees outside: the captured city shifted by the player's own position (parallax
 * through the distance cube) and drifting cumulus in front of the captured sky. Shared by skyWindow and the
 * backdrop behind real glass. Needs ATMO_PARS.
 */
export const OUTSIDE_PARS = /* glsl */ `
uniform samplerCube uCube;
uniform float uFlipX;
#ifdef EXT_LIVE
uniform highp samplerCube uDist;
uniform vec3 uEye;             // where the city was captured (world)
uniform sampler2D uCloudMap;
uniform vec4 uCloud;           // coverage, opacity, altitude, noise scale
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uCloudMove;       // offset (cloud space), brightness of the capture

// Clouds are looked up inside branches that neighbouring pixels do not share: there a GPU has no differences to pick a mip level
// with. outside() takes them for every pixel, before it branches.
vec2 cloudDx = vec2(0.0), cloudDy = vec2(0.0);
vec2 cloudAt(vec3 d) { return d.xz * (uCloud.z / max(d.y, 0.01)) * uCloud.w; }
float cField(vec2 p) {
  vec2 q = p / ${CLOUD_TILE.toFixed(1)};
  vec2 m = textureGrad(uCloudMap, q, cloudDx, cloudDy).rg;
  float fine = textureGrad(uCloudMap, q * 5.3 + 0.37, cloudDx * 5.3, cloudDy * 5.3).g;
  return m.r + (m.g - 0.55) * 0.16 + (fine - 0.55) * 0.07;
}
vec4 cumulus(vec3 d, vec3 sky) {
  if (d.y < 0.01) return vec4(0.0);
  float t = uCloud.z / d.y;
  vec2 p = cloudAt(d) + uCloudMove.xy;
  float thr = mix(0.7, 0.42, uCloud.x);
  float f = cField(p);
  float dens = smoothstep(thr, thr + 0.09, f);
  if (dens <= 0.002) return vec4(0.0);
  float ls = max(length(uSunDir.xz), 1e-3);
  vec2 sd = uSunDir.xz / ls * min(1.0, 0.35 + ls);
  // light: how much cloud lies towards the sun, how thick it is here
  float s1 = smoothstep(thr, thr + 0.16, cField(p + sd * 0.10));
  float s2 = smoothstep(thr, thr + 0.2, textureGrad(uCloudMap, (p + sd * 0.3) / ${CLOUD_TILE.toFixed(1)}, cloudDx, cloudDy).r);
  float thick = smoothstep(thr + 0.02, thr + 0.22, f);
  float light = clamp(1.05 - 0.45 * s1 - 0.3 * s2 - 0.3 * thick, 0.0, 1.0);
  // seen from below one looks at the flat, grey base; towards the horizon at the lit sides
  light = mix(light, light * 0.72, smoothstep(0.35, 0.95, d.y));
  float mu = dot(d, uSunDir);
  vec3 col = mix(uCloudShade, uCloudLit, light);
  col += uGlow * uGlowParams.x * (1.0 - dens) * (0.35 + 2.2 * atmoHG(mu, 0.75)) * 5.0;
  col = mix(col, sky / max(uCloudMove.z, 1e-3), 0.12);
  float far = 1.0 - exp(-t / 26000.0);
  col = mix(col, sky / max(uCloudMove.z, 1e-3) * 1.04, far);
  return vec4(col * uCloudMove.z, dens * uCloud.y * smoothstep(0.01, 0.06, d.y));
}
#endif

/** 1 / distance from the eye to what outside() found; 0 = sky. */
float outsideNear = 0.0;

vec3 outside(vec3 from, vec3 V) {
  #ifdef EXT_LIVE
    vec2 cp = cloudAt(V) / ${CLOUD_TILE.toFixed(1)};
    cloudDx = dFdx(cp);
    cloudDy = dFdy(cp);
    vec3 P = from - uEye;
    vec3 d = V;
    float t = 0.0;
    float w = textureCube(uDist, vec3(uFlipX * d.x, d.yz)).r;
    // walk to the surface that is really seen from here: intersect the ray with the sphere of the current distance
    float pd = dot(P, V), pp = dot(P, P);
    for (int i = 0; i < 4; i++) {
      if (w <= 0.0) { d = V; w = textureCube(uDist, vec3(uFlipX * V.x, V.yz)).r; break; }
      float r = max(1.0 / w, 12.0);
      t = -pd + sqrt(max(pd * pd - pp + r * r, 0.0));
      d = normalize(P + V * t);
      w = textureCube(uDist, vec3(uFlipX * d.x, d.yz)).r;
    }
    vec3 col = textureCube(uCube, vec3(uFlipX * d.x, d.yz)).rgb;
    if (w <= 0.0) {
      vec4 c = cumulus(V, col);
      col = mix(col, c.rgb, c.a);
    } else outsideNear = t > 0.0 ? 1.0 / t : 0.0;
    return col;
  #else
    return textureCube(uCube, vec3(uFlipX * V.x, V.yz)).rgb;
  #endif
}

/**
 * For the temporal filter: the depth of what is seen, not of the pane it is painted on. Next to the flag (z = -2) goes
 * 1 / view depth. V = unit vector from the eye.
 */
#ifdef SC_GBUFFER
void outsideMotion(vec3 V) {
  sc_gNormal.xz = vec2(outsideNear / max(-dot(V, vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])), 0.05), -2.0);
}
#else
void outsideMotion(vec3 V) {}
#endif
`;
