/**
 * Exterior materials. Every material is created once (module cache) and shares the ATMO / CITY
 * uniform objects, so a level only updates uniform values before its one-off cube capture.
 *
 *  facade   MeshStandardMaterial + procedural curtain-wall / punched / ribbon / fin / residential
 *           facades from the instance's own size (box-filtered window grids ⇒ no moiré), per-pane
 *           reflectivity & tilt jitter, lit windows at dusk, roofs (gravel / membrane / green /
 *           helipad) with parapets, grime and ground-contact AO.
 *  ground   streets, lane markings, crosswalks, sidewalks, parks, plazas, parking; lamp pools at dusk.
 *  car      body colour per instance, glass band, head/tail lights at dusk.
 *  prop     plain instanced shapes (roof plant, tanks, cranes, spires…) — colour per instance.
 *  light    unlit HDR emitters (street lamps, beacons, crown lights).
 *  tree     soft crowns with self-shadowed undersides.
 *  sky      the dome: gradient + Mie glow + sun disc + cumulus + cirrus.
 * All lit materials apply exponential-height aerial perspective in place of three's fog.
 */
import * as THREE from 'three';
import { ATMO, ATMO_PARS, CLOUD_PARS, NOISE } from './glsl';

export const CITY_U = {
  uLitChance: { value: 0 },
  uLitIntensity: { value: 0.3 },
  uNight: { value: 0 },
  uWallTint: { value: new THREE.Color(1, 1, 1) },
  uBlockTex: { value: null as THREE.Texture | null },
  /** River: x,y = a point on the centreline (city-local), z,w = unit normal. */
  uRiver: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** River half width (m); 0 = no river. */
  uRiverHW: { value: 0 },
  /** x: block pitch, y: road width, z: grid half size (blocks), w: texture size. */
  uBlockInfo: { value: new THREE.Vector4(90, 16, 0, 1) },
  uCityRadius: { value: 4000 },
};

type Shader = THREE.WebGLProgramParametersWithUniforms;

const AERIAL_VERT_PARS = /* glsl */ `
varying vec3 vExtWorld;
`;
const AERIAL_VERT = /* glsl */ `
#ifdef USE_INSTANCING
  vExtWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vExtWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`;
const AERIAL_FRAG_PARS = /* glsl */ `
varying vec3 vExtWorld;
${ATMO_PARS}
${NOISE}
uniform float uLitChance;
uniform float uLitIntensity;
uniform float uNight;
uniform vec3 uWallTint;
float pulseI(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
/** Box-filtered periodic pulse: 1 inside [a,b] of each unit period, averaged over a footprint w. */
float pulseF(float x, float a, float b, float w) {
  w = max(w, 1e-4);
  return (pulseI(x + 0.5 * w, a, b) - pulseI(x - 0.5 * w, a, b)) / w;
}
float lineF(float d, float halfW, float fw) { return 1.0 - smoothstep(halfW - fw, halfW + fw, d); }
`;

function hookStandard(
  shader: Shader,
  opts: {
    vertPars?: string;
    vertMain?: string;
    fragPars?: string;
    afterColor?: string;
    afterRoughness?: string;
    afterMetalness?: string;
    afterNormal?: string;
    afterEmissive?: string;
    afterAO?: string;
  },
): void {
  Object.assign(shader.uniforms, ATMO, CITY_U);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${AERIAL_VERT_PARS}\n${opts.vertPars ?? ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${AERIAL_VERT}\n${opts.vertMain ?? ''}`);
  let f = shader.fragmentShader.replace('#include <common>', `#include <common>\n${AERIAL_FRAG_PARS}\n${opts.fragPars ?? ''}`);
  if (opts.afterColor) f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${opts.afterColor}`);
  if (opts.afterRoughness) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${opts.afterRoughness}`);
  if (opts.afterMetalness) f = f.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${opts.afterMetalness}`);
  if (opts.afterNormal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${opts.afterNormal}`);
  if (opts.afterEmissive) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${opts.afterEmissive}`);
  if (opts.afterAO) f = f.replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${opts.afterAO}`);
  f = f.replace('#include <fog_fragment>', 'gl_FragColor.rgb = aerial(gl_FragColor.rgb, vExtWorld);');
  shader.fragmentShader = f;
}

function shared<T extends THREE.Material>(m: T, key: string): T {
  m.userData.shared = true;
  m.customProgramCacheKey = () => key;
  return m;
}

// ───────────────────────────── facade ─────────────────────────────
const FACADE_VERT_PARS = /* glsl */ `
attribute vec4 aFP;
attribute vec3 aFWall;
attribute vec4 aFGlass;
attribute vec2 aFMisc;
varying vec3 vFLocal;
varying vec3 vFN;
varying vec3 vFSize;
varying vec4 vFP;
varying vec3 vFWall;
varying vec4 vFGlass;
varying vec2 vFMisc;
`;
const FACADE_VERT = /* glsl */ `
  vec3 fSz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vFSize = fSz;
  vFLocal = position * fSz;
  vFN = normal;
  vFP = aFP;
  vFWall = aFWall;
  vFGlass = aFGlass;
  vFMisc = aFMisc;
`;
const FACADE_FRAG_PARS = /* glsl */ `
varying vec3 vFLocal;
varying vec3 vFN;
varying vec3 vFSize;
varying vec4 vFP;
varying vec3 vFWall;
varying vec4 vFGlass;
varying vec2 vFMisc;

void facade(out vec3 alb, out float rough, out float metal, out vec3 emis, out float ao, out vec3 nj) {
  float style = vFP.x;
  float seed = vFP.y;
  float fh = vFP.z;
  float cp = vFP.w;
  vec3 lp = vFLocal;
  vec3 sz = vFSize;
  vec3 n = normalize(vFN);
  vec3 wall = vFWall * uWallTint;
  emis = vec3(0.0);
  nj = vec3(0.0);
  ao = mix(0.42, 1.0, smoothstep(0.0, 20.0, lp.y));
  float grime = cNoise(vec2(lp.x + lp.z, lp.y) * 0.21 + seed * 31.0);
  if (n.y > 0.5) {
    // ── roof
    vec2 hs = sz.xz * 0.5;
    #ifdef FACADE_CYL
      float edge = hs.x - length(lp.xz);
    #else
      float edge = min(hs.x - abs(lp.x), hs.y - abs(lp.z));
    #endif
    float rt = vFMisc.y;
    vec3 roof = rt < 0.5 ? vec3(0.36, 0.35, 0.33) : rt < 1.5 ? vec3(0.13, 0.14, 0.15) : rt < 2.5 ? vec3(0.1, 0.17, 0.065) : vec3(0.2, 0.21, 0.22);
    float rn = cNoise(lp.xz * 0.45 + seed * 7.0);
    roof *= 0.8 + 0.4 * rn;
    // membrane seams / paver grid
    vec2 fwR = fwidth(lp.xz);
    float seam = max(lineF(abs(fract(lp.x / 3.0) - 0.5) * 3.0, 0.06, fwR.x * 1.5), lineF(abs(fract(lp.z / 3.0) - 0.5) * 3.0, 0.06, fwR.y * 1.5));
    roof *= 1.0 - seam * (rt < 1.5 ? 0.12 : 0.0);
    if (rt > 2.5) {
      // helipad: ring + H, safety-yellow on dark
      float r = length(lp.xz);
      float R = min(hs.x, hs.y) * 0.62;
      float ring = lineF(abs(r - R), 0.45, fwR.x * 2.0);
      vec2 q = abs(lp.xz);
      float hbar = step(q.x, R * 0.36) * step(q.y, R * 0.07);
      float hleg = step(abs(q.x - R * 0.3), R * 0.06) * step(q.y, R * 0.42);
      float mark = max(ring, max(hbar, hleg));
      roof = mix(roof, vec3(0.75, 0.6, 0.12), mark * (1.0 - step(R * 1.2, r) * (1.0 - ring)));
    }
    float par = 1.0 - smoothstep(0.5, 0.7, edge);
    alb = mix(roof, wall * 0.92, par);
    ao = mix(0.62, 1.0, smoothstep(0.6, 3.5, edge));
    rough = 0.92;
    metal = 0.0;
    return;
  }
  // ── facade coordinates (u along the face, metres, centred; v height)
  #ifdef FACADE_CYL
    float rC = sz.x * 0.5;
    float u = atan(lp.z, lp.x) * rC;
    float faceW = 6.2831853 * rC;
  #else
    bool xf = abs(n.x) > 0.5;
    float u = xf ? lp.z * sign(n.x) : -lp.x * sign(n.z);
    float faceW = xf ? sz.z : sz.x;
  #endif
  float ncol = max(1.0, floor(faceW / cp + 0.5));
  float cu = (u + faceW * 0.5) / (faceW / ncol);
  float lobbyH = min(5.6, sz.y * 0.25);
  float cv = (lp.y - lobbyH) / fh;
  float fwU = fwidth(cu);
  float fwV = fwidth(cv);
  float top = sz.y - lp.y;

  float wm;
  vec3 frame = wall;
  if (style < 0.5) {            // curtain wall: slim mullions, dark spandrels
    float colIn = pulseF(cu, 0.035, 0.965, fwU);
    wm = colIn * pulseF(cv, 0.24, 0.975, fwV);
    frame = mix(wall, vFGlass.rgb * 0.38 + wall * 0.1, colIn);
  } else if (style < 1.5) {     // punched windows in masonry
    wm = pulseF(cu, 0.2, 0.8, fwU) * pulseF(cv, 0.28, 0.86, fwV);
    // sill shadow line under each window
    float sill = pulseF(cu, 0.17, 0.83, fwU) * pulseF(cv, 0.25, 0.28, fwV);
    frame *= 1.0 - 0.25 * sill;
  } else if (style < 2.5) {     // ribbon windows
    wm = pulseF(cu, 0.015, 0.985, fwU) * pulseF(cv, 0.34, 0.92, fwV);
  } else if (style < 3.5) {     // vertical fins
    wm = pulseF(cu, 0.28, 0.97, fwU) * pulseF(cv, 0.08, 0.98, fwV);
    frame *= 1.0 - 0.18 * pulseF(cu, 0.2, 0.28, fwU);
  } else if (style < 4.5) {     // residential: small windows + balcony slabs
    wm = pulseF(cu, 0.26, 0.74, fwU) * pulseF(cv, 0.3, 0.8, fwV);
    float slab = pulseF(cv, 0.0, 0.07, fwV) * pulseF(cu * 0.5, 0.05, 0.6, fwU * 0.5);
    frame = mix(frame, frame * 1.12 + 0.03, slab);
  } else {                      // under construction: bare slabs, open floors
    float slab = pulseF(cv, 0.0, 0.12, fwV);
    float col = pulseF(cu * 0.5, 0.0, 0.08, fwU * 0.5);
    wm = (1.0 - slab) * (1.0 - col);
    frame = vec3(0.55, 0.54, 0.5);
  }
  // lobby glazing + parapet band
  float inLobby = 1.0 - step(lobbyH, lp.y);
  float lob = pulseF(cu * 2.0, 0.05, 0.95, fwU * 2.0) * step(0.35, lp.y) * (1.0 - smoothstep(lobbyH - 1.0, lobbyH - 0.6, lp.y));
  wm = mix(wm, lob, inLobby);
  wm *= smoothstep(0.9, 1.3, top);
  frame = mix(frame, wall * 0.82, inLobby * (1.0 - lob));

  // per-pane randoms (fade to the mean when a pane is smaller than a pixel)
  vec2 pid = vec2(floor(cu), floor(cv));
  float r1 = cHash(pid + seed * 113.1);
  float r2 = cHash(pid.yx * 1.31 + seed * 57.7);
  float rf = cHash(vec2(pid.y * 0.73, seed * 91.3));
  float far = smoothstep(0.45, 1.3, max(fwU, fwV));

  float refl = vFGlass.w;
  vec3 interior = vec3(0.03, 0.034, 0.04) * (0.55 + 0.9 * r1);
  interior = mix(interior, vec3(0.3, 0.29, 0.26), step(0.8, r2) * 0.55);   // blinds down
  interior = mix(interior, vec3(0.05), far);
  vec3 glassAlb = mix(interior, vFGlass.rgb, refl);
  float gRough = mix(0.04 + 0.12 * r2, 0.1, far);

  // lights: whole floors on/off, then panes
  float pLit = clamp(uLitChance * vFMisc.x, 0.0, 1.0);
  float floorOn = step(rf, 0.1 + 0.75 * pLit);
  float on = step(r1, floorOn > 0.5 ? 0.35 + 0.5 * pLit : 0.08 * pLit);
  float litv = mix(on, pLit * 0.55, far);
  vec3 warm = mix(vec3(1.0, 0.52, 0.2), vec3(1.0, 0.74, 0.42), r2);
  warm = mix(warm, vec3(0.72, 0.84, 1.0), step(0.84, r2));
  emis = warm * litv * uLitIntensity * (0.55 + 0.9 * r2) * wm;
  if (style > 4.5) emis *= 0.0;

  alb = mix(frame, glassAlb, wm);
  alb *= mix(0.86 + 0.22 * grime, 1.0, wm * 0.7);
  rough = mix(0.72 + 0.2 * grime, gRough, wm);
  metal = mix(0.0, refl, wm);
  nj = (vec3(r1, r2, rf) - 0.5) * 0.07 * wm * (1.0 - far);
}
`;

let facadeBox: THREE.MeshStandardMaterial | null = null;
let facadeCyl: THREE.MeshStandardMaterial | null = null;

function makeFacade(cyl: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  m.name = cyl ? 'ext:facadeCyl' : 'ext:facade';
  if (cyl) m.defines = { FACADE_CYL: '' };
  m.onBeforeCompile = (shader) => {
    hookStandard(shader, {
      vertPars: FACADE_VERT_PARS,
      vertMain: FACADE_VERT,
      fragPars: FACADE_FRAG_PARS,
      afterColor: `vec3 fAlb; float fRough; float fMetal; vec3 fEmis; float fAO; vec3 fNJ;
        facade(fAlb, fRough, fMetal, fEmis, fAO, fNJ);
        diffuseColor.rgb = fAlb;`,
      afterRoughness: 'roughnessFactor = fRough;',
      afterMetalness: 'metalnessFactor = fMetal;',
      afterNormal: 'normal = normalize(normal + fNJ);',
      afterEmissive: 'totalEmissiveRadiance += fEmis;',
      afterAO: 'reflectedLight.indirectDiffuse *= fAO; reflectedLight.indirectSpecular *= mix(0.5, 1.0, fAO);',
    });
  };
  return shared(m, cyl ? 'ext-facade-cyl-v1' : 'ext-facade-v1');
}

export function facadeMaterial(cyl: boolean): THREE.MeshStandardMaterial {
  if (cyl) return (facadeCyl ??= makeFacade(true));
  return (facadeBox ??= makeFacade(false));
}

// ───────────────────────────── ground ─────────────────────────────
const GROUND_FRAG_PARS = /* glsl */ `
uniform sampler2D uBlockTex;
uniform vec4 uBlockInfo;
uniform float uCityRadius;
uniform vec4 uRiver;
uniform float uRiverHW;
varying vec3 vGLocal;
float gWater = 0.0;
vec2 gWave = vec2(0.0);

void ground(out vec3 alb, out float rough, out vec3 emis) {
  float P = uBlockInfo.x;
  float RW = uBlockInfo.y * 0.5;
  vec2 p = vGLocal.xz;
  vec2 bi = floor(p / P + 0.5);
  vec2 lc = p - bi * P;
  vec2 dr = P * 0.5 - abs(lc);
  vec2 fw = max(fwidth(p), vec2(1e-3));
  vec2 tuv = (bi + uBlockInfo.z + 0.5) / uBlockInfo.w;
  float inside = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
  float btype = inside > 0.5 ? floor(texture2D(uBlockTex, tuv).r * 255.0 + 0.5) : 4.0;
  float n1 = cNoise(p * 0.13);
  float n2 = cNoise(p * 1.7);
  float n3 = cNoise(p * 0.011);

  float roadX = lineF(dr.x, RW, fw.x);  // road running along z
  float roadZ = lineF(dr.y, RW, fw.y);  // road running along x
  float road = max(roadX, roadZ);
  float inter = roadX * roadZ;
  float walk = max(lineF(dr.x, RW + 4.0, fw.x), lineF(dr.y, RW + 4.0, fw.y)) * (1.0 - road);

  // asphalt with patches and lane paint
  vec3 asphalt = vec3(0.052, 0.055, 0.06) * (0.8 + 0.3 * n1 + 0.12 * n2);
  float paint = 0.0;
  // centre line (double) + dashed lane dividers, suppressed inside intersections
  float cX = lineF(abs(dr.x - 0.0), 0.12, fw.x) + lineF(abs(dr.x - 0.35), 0.08, fw.x);
  float cZ = lineF(abs(dr.y - 0.0), 0.12, fw.y) + lineF(abs(dr.y - 0.35), 0.08, fw.y);
  float dashX = lineF(abs(dr.x - RW * 0.5), 0.07, fw.x) * pulseF(p.y / 9.0, 0.0, 0.45, fw.y / 9.0);
  float dashZ = lineF(abs(dr.y - RW * 0.5), 0.07, fw.y) * pulseF(p.x / 9.0, 0.0, 0.45, fw.x / 9.0);
  paint += (min(cX, 1.0) * 0.8 + dashX) * roadX * (1.0 - roadZ);
  paint += (min(cZ, 1.0) * 0.8 + dashZ) * roadZ * (1.0 - roadX);
  // zebra crossings just outside each intersection
  float zX = roadX * step(RW + 0.6, dr.y) * step(dr.y, RW + 3.8) * pulseF(dr.x / 1.1, 0.0, 0.5, fw.x / 1.1);
  float zZ = roadZ * step(RW + 0.6, dr.x) * step(dr.x, RW + 3.8) * pulseF(dr.y / 1.1, 0.0, 0.5, fw.y / 1.1);
  paint += zX + zZ;
  vec3 roadCol = mix(asphalt, vec3(0.62, 0.6, 0.55), clamp(paint, 0.0, 1.0) * 0.85);

  // sidewalks with slab seams
  vec3 sideCol = vec3(0.25, 0.245, 0.235) * (0.92 + 0.12 * n2);
  float slabs = max(lineF(abs(fract(p.x / 1.8) - 0.5) * 1.8, 0.03, fw.x * 1.5), lineF(abs(fract(p.y / 1.8) - 0.5) * 1.8, 0.03, fw.y * 1.5));
  sideCol *= 1.0 - 0.18 * slabs;
  float curb = max(lineF(abs(dr.x - RW), 0.18, fw.x), lineF(abs(dr.y - RW), 0.18, fw.y)) * (1.0 - inter);
  sideCol = mix(sideCol, vec3(0.5, 0.5, 0.48), curb);

  // block interiors
  vec3 blockCol;
  float br = 0.9;
  if (btype < 0.5) {          // built: courtyards / service paving
    blockCol = vec3(0.15, 0.148, 0.142) * (0.9 + 0.2 * n1);
  } else if (btype < 1.5) {   // park: lawn, paths, darker groves
    blockCol = vec3(0.075, 0.13, 0.045) * (0.75 + 0.5 * n1 + 0.2 * n2);
    float path = max(lineF(abs(lc.x - lc.y) * 0.7071, 1.1, fw.x), lineF(abs(lc.x + lc.y) * 0.7071, 1.1, fw.x));
    path = max(path, lineF(abs(length(lc) - P * 0.22), 1.0, fw.x));
    blockCol = mix(blockCol, vec3(0.42, 0.38, 0.32), path);
    br = 1.0;
  } else if (btype < 2.5) {   // plaza: light stone grid
    blockCol = vec3(0.36, 0.345, 0.32) * (0.92 + 0.12 * n2);
    float g = max(lineF(abs(fract(p.x / 4.0) - 0.5) * 4.0, 0.05, fw.x * 1.5), lineF(abs(fract(p.y / 4.0) - 0.5) * 4.0, 0.05, fw.y * 1.5));
    blockCol *= 1.0 - 0.15 * g;
  } else if (btype < 3.5) {   // surface parking
    blockCol = asphalt * 1.15;
    float stall = pulseF(lc.x / 2.6, 0.0, 0.05, fw.x / 2.6) * step(abs(abs(lc.y) - 12.0), 5.0);
    blockCol = mix(blockCol, vec3(0.6), stall * 0.7);
  } else {                    // outskirts: fields & scrub
    blockCol = mix(vec3(0.14, 0.15, 0.08), vec3(0.22, 0.2, 0.14), n3) * (0.8 + 0.4 * n1);
    br = 1.0;
  }
  float r = length(p);
  float out1 = smoothstep(uCityRadius, uCityRadius + 900.0, r);
  vec3 outskirts = mix(vec3(0.13, 0.15, 0.08), vec3(0.24, 0.22, 0.16), n3) * (0.8 + 0.4 * n1);
  alb = mix(mix(blockCol, sideCol, walk), roadCol, road);
  alb = mix(alb, outskirts, out1 * (1.0 - road * 0.7));
  rough = mix(mix(br, 0.85, walk), 0.88 - paint * 0.2, road);

  // river: water + stone quays (the city layout keeps the band free of buildings)
  if (uRiverHW > 0.0) {
    float dRv = abs(dot(p - uRiver.xy, uRiver.zw));
    float fwR = max(fw.x, fw.y);
    float quay = 1.0 - smoothstep(uRiverHW + 7.0 - fwR, uRiverHW + 7.0 + fwR, dRv);
    gWater = 1.0 - smoothstep(uRiverHW - fwR, uRiverHW + fwR, dRv);
    vec3 stone = vec3(0.3, 0.29, 0.27) * (0.9 + 0.15 * n2);
    stone *= 1.0 - 0.35 * lineF(abs(dRv - uRiverHW - 0.4), 0.4, fwR);
    alb = mix(alb, stone, quay);
    rough = mix(rough, 0.8, quay);
    vec3 water = mix(vec3(0.012, 0.026, 0.03), vec3(0.02, 0.04, 0.042), n1);
    alb = mix(alb, water, gWater);
    rough = mix(rough, 0.035 + 0.05 * n2, gWater);
    // small wind waves (normal tilt, world xz)
    vec2 q = p * 0.11;
    gWave = vec2(cNoise(q + vec2(13.0, 0.0)) - cNoise(q - vec2(13.0, 0.0)), cNoise(q + vec2(0.0, 13.0)) - cNoise(q - vec2(0.0, 13.0))) * 0.09
          + vec2(cNoise(p * 0.7) - 0.5, cNoise(p.yx * 0.7 + 3.0) - 0.5) * 0.05;
    gWave *= gWater;
  }

  // street-lamp pools at dusk (lamps both sides of every road, every 30 m)
  emis = vec3(0.0);
  if (uNight > 0.0) {
    float off = RW + 0.9;
    float ay = p.y - (floor(p.y / 30.0) + 0.5) * 30.0;
    float ax = p.x - (floor(p.x / 30.0) + 0.5) * 30.0;
    float dx = dr.x - off;
    float dz = dr.y - off;
    float pool = exp(-(ay * ay + dx * dx) / 30.0) + exp(-(ax * ax + dz * dz) / 30.0);
    float pr = 1.0 - smoothstep(uCityRadius * 0.6, uCityRadius, r);
    emis = vec3(1.0, 0.7, 0.4) * pool * 0.2 * uNight * pr * (1.0 - out1);
    // glowing shop fronts along sidewalks
    float shop = max(lineF(abs(dr.x - RW - 4.3), 0.5, fw.x), lineF(abs(dr.y - RW - 4.3), 0.5, fw.y)) * step(btype, 0.5) * step(0.5, cNoise(p * 0.08));
    emis += vec3(1.0, 0.8, 0.55) * shop * 0.25 * uNight * pr * (0.5 + n2);
  }
}
`;

let groundMat: THREE.MeshStandardMaterial | null = null;
export function groundMaterial(): THREE.MeshStandardMaterial {
  if (groundMat) return groundMat;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.name = 'ext:ground';
  m.onBeforeCompile = (shader) => {
    hookStandard(shader, {
      vertPars: 'varying vec3 vGLocal;',
      vertMain: 'vGLocal = position;',
      fragPars: GROUND_FRAG_PARS,
      afterColor: 'vec3 gAlb; float gRough; vec3 gEmis; ground(gAlb, gRough, gEmis); diffuseColor.rgb = gAlb;',
      afterRoughness: 'roughnessFactor = gRough;',
      afterNormal: 'if (gWater > 0.0) normal = normalize((viewMatrix * vec4(normalize(vec3(gWave.x, 1.0, gWave.y)), 0.0)).xyz);',
      afterEmissive: 'totalEmissiveRadiance += gEmis * (1.0 - gWater);',
    });
  };
  groundMat = shared(m, 'ext-ground-v2');
  return groundMat;
}

// ───────────────────────────── cars ─────────────────────────────
let carMat: THREE.MeshStandardMaterial | null = null;
export function carMaterial(): THREE.MeshStandardMaterial {
  if (carMat) return carMat;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.3 });
  m.name = 'ext:car';
  m.onBeforeCompile = (shader) => {
    hookStandard(shader, {
      vertPars: 'varying vec3 vCarL; varying vec3 vCarN;',
      vertMain: 'vCarL = position; vCarN = normal;',
      fragPars: 'varying vec3 vCarL; varying vec3 vCarN;',
      afterColor: `
        // cabin glass (two-box cars: cabin above y 0.52; buses: a band along the box)
        float cGlass = step(0.58, vCarL.y) * step(vCarL.y, 0.93) * (1.0 - step(0.5, abs(vCarN.y)));
        float cRoof = step(0.93, vCarL.y);
        vec3 body = diffuseColor.rgb;
        diffuseColor.rgb = mix(body, vec3(0.02, 0.025, 0.03), cGlass);
        diffuseColor.rgb = mix(diffuseColor.rgb, body * 0.95, cRoof);
        float lightY = step(0.22, vCarL.y) * step(vCarL.y, 0.42) * step(0.24, abs(vCarL.z));
        vec3 cEmis = vec3(0.0);
        cEmis += vec3(1.0, 0.93, 0.8) * 5.0 * step(0.49, vCarL.x) * lightY;
        cEmis += vec3(1.0, 0.08, 0.04) * 3.0 * step(vCarL.x, -0.49) * lightY;
        cEmis *= uNight;`,
      afterEmissive: 'totalEmissiveRadiance += cEmis;',
    });
  };
  carMat = shared(m, 'ext-car-v1');
  return carMat;
}

// ───────────────────────────── plain instanced props ─────────────────────────────
const propMats = new Map<string, THREE.MeshStandardMaterial>();
/** Instanced shapes coloured per instance (instanceColor); `metal` ⇒ shiny metal variant. */
export function propMaterial(kind: 'matte' | 'metal' | 'tree' | 'hill'): THREE.MeshStandardMaterial {
  const hit = propMats.get(kind);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: kind === 'metal' ? 0.32 : kind === 'tree' ? 0.95 : 0.85,
    metalness: kind === 'metal' ? 0.85 : 0,
    vertexColors: kind === 'hill',
  });
  m.name = `ext:${kind}`;
  const treeAO = kind === 'tree'
    ? `float tAO = mix(0.45, 1.0, smoothstep(-0.9, 0.7, vPropY)) * (0.85 + 0.3 * cNoise(vExtWorld.xz * 0.9 + vExtWorld.y));
       diffuseColor.rgb *= tAO;`
    : kind === 'hill'
      ? 'diffuseColor.rgb *= 0.8 + 0.4 * cNoise(vExtWorld.xz * 0.004) + 0.15 * cNoise(vExtWorld.xz * 0.03);'
      : 'diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.6, vPropY));';
  m.onBeforeCompile = (shader) => {
    hookStandard(shader, {
      vertPars: 'varying float vPropY;',
      vertMain: 'vPropY = position.y;',
      fragPars: 'varying float vPropY;',
      afterColor: treeAO,
    });
  };
  propMats.set(kind, shared(m, `ext-prop-${kind}-v1`));
  return m;
}

// ───────────────────────────── emitters ─────────────────────────────
let lightMat: THREE.ShaderMaterial | null = null;
/** Unlit HDR emitters; colour (× intensity) per instance via instanceColor. */
export function lightMaterial(): THREE.ShaderMaterial {
  if (lightMat) return lightMat;
  const m = new THREE.ShaderMaterial({
    name: 'ext:lights',
    uniforms: { ...ATMO },
    vertexShader: /* glsl */ `
      varying vec3 vExtWorld;
      varying vec3 vLCol;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vExtWorld = wp.xyz;
        #ifdef USE_INSTANCING_COLOR
          vLCol = instanceColor;
        #else
          vLCol = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vExtWorld;
      varying vec3 vLCol;
      ${ATMO_PARS}
      void main() {
        gl_FragColor = vec4(aerial(vLCol, vExtWorld), 1.0);
      }`,
  });
  lightMat = shared(m, 'ext-lights-v1');
  return lightMat;
}

// ───────────────────────────── sky dome ─────────────────────────────
let skyMat: THREE.ShaderMaterial | null = null;
export function skyMaterial(): THREE.ShaderMaterial {
  if (skyMat) return skyMat;
  const m = new THREE.ShaderMaterial({
    name: 'ext:sky',
    uniforms: { ...ATMO },
    vertexShader: /* glsl */ `
      varying vec3 vSkyWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vSkyWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vSkyWorld;
      ${ATMO_PARS}
      ${NOISE}
      ${CLOUD_PARS}
      void main() {
        vec3 d = normalize(vSkyWorld - cameraPosition);
        vec3 sky = skyRadiance(d);
        vec3 col = sky + sunDisc(d);
        vec4 c = cloudLayer(d, sky);
        col = mix(col, c.rgb, c.a);
        // sky-only PMREM: a dark city floor below the horizon so glass reflects ground, not sky
        // + a darker skyline band just above the horizon (what water & glass would really reflect)
        if (uPmremGround > 0.5) {
          float band = smoothstep(0.075, 0.0, d.y) * step(-0.001, d.y) * (0.55 + 0.45 * cNoise(vec2(atan(d.z, d.x) * 40.0, 0.0)));
          col = mix(col, col * 0.35 + uSkyGround * 0.12 * uSkyIntensity, band * 0.75);
          col = mix(col, uSkyGround * 0.16 * uSkyIntensity, smoothstep(0.0, 0.03, -d.y));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
  skyMat = shared(m, 'ext-sky-v1');
  return skyMat;
}
