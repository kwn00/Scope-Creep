/**
 * Tone curves. `filmic` is this game's own curve and the default; chosen on real HDR frames of all four
 * presets plus a hue × exposure chart, every curve matched at mid grey:
 *
 *  - ACES (fitted): good roll-off, but hues drift with exposure (blue → purple, green → yellow, orange →
 *    yellow) and coral / teal accents bleach in sunlight.
 *  - AgX "punchy": very stable, but sunlit rooms turn grey and flat at the contrast this art needs.
 *  - Khronos neutral: keeps colour, clips lamps and sunlit floors to a flat white, tints them yellow.
 *  - filmic: toe + linear section + long rational shoulder per channel after a little channel mixing (gives
 *    film's natural walk towards white), then the SCENE's hue is put back at the saturation the film
 *    response produced. Accents keep their colour at any exposure, sunlit creams go to a warm white,
 *    grey in = grey out, and lamps still differ from paper.
 *
 * In front of the curve sits the LOOK (scLook): contrast as a slope in stops around mid grey, applied to
 * luminance only, so colours keep their purity (an S-curve on display values, as before, either did nothing
 * or bent hues). The extra contrast levels off a stop or two away from mid grey: shadows get depth without being
 * crushed and lamps do not clip any earlier. Bringing white walls to 0.8 instead of 0.7 of the display range is
 * what separates "clean and bright" from "beige and evenly lit".
 *
 * The others stay available for comparison (`debugGrade({ curve: 'aces' })`). The same GLSL is installed as
 * three's CustomToneMapping, so the direct 'low' tier matches.
 */
import * as THREE from 'three';

export type ToneMapName = 'filmic' | 'aces' | 'agx' | 'neutral';

export const TONEMAP_ID: Record<ToneMapName, number> = { filmic: 0, aces: 1, agx: 2, neutral: 3 };

/** Curve constants, shared by the GLSL and the CPU reference used in tests. */
export const FILMIC = {
  /** Slope of the linear section, where it starts and how long it is. */
  slope: 1.2,
  start: 0.2,
  length: 0.4,
  /** Toe exponent (> 1 = deeper blacks). */
  toe: 1.42,
  /** Scene value that reaches paper white. */
  white: 14,
  /** Channel mixing before the curve (path to white). */
  mix: 0.17,
  /** How much of the scene's own hue / saturation is restored afterwards. */
  hue: 0.75,
  saturation: 0.6,
};
const F = (() => {
  const { slope: a, start: m, length: l, white } = FILMIC;
  const x0 = m + ((1 - m) * l) / a; // shoulder start
  const y0 = m + a * (x0 - m);
  const c = a / (1 - y0); // same slope on both sides
  const zw = c * (white - x0);
  return { x0, y0, c, w2: 1 / (zw * zw) };
})();
const f = (v: number): string => v.toFixed(6);

/**
 * Default look: contrast slope, pivot (scene value that stays put), saturation. The extra contrast levels off
 * `reach` stops below and `reachUp` stops above the pivot: sunlit floors keep their texture.
 */
export const LOOK = { contrast: 1.3, pivot: 0.26, saturation: 1.2, reach: 2, reachUp: 1.2 };

export const FILMIC_GLSL = /* glsl */ `
/** look = contrast slope, pivot, saturation; local = extra stops from local contrast. */
vec3 scLook(vec3 c, vec3 look, float local) {
  float y = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-5);
  float x = log2(y / look.y);
  float reach = x < 0.0 ? ${f(LOOK.reach)} : ${f(LOOK.reachUp)};
  float gain = exp2((look.x - 1.0) * reach * tanh(clamp(x / reach, -8.0, 8.0)) + local);
  float y2 = y * gain;
  return max(y2 + (c * gain - y2) * look.z, vec3(0.0));
}
vec3 scFilmicCurve(vec3 x) {
  vec3 z = ${f(F.c)} * max(x - ${f(F.x0)}, vec3(0.0));
  vec3 S = ${f(F.y0)} + ${f(1 - F.y0)} * z * (1.0 + z * ${f(F.w2)}) / (1.0 + z);
  vec3 L = ${f(FILMIC.start)} + ${f(FILMIC.slope)} * (x - ${f(FILMIC.start)});
  vec3 T = ${f(FILMIC.start)} * pow(max(x, vec3(1e-6)) * ${f(1 / FILMIC.start)}, vec3(${f(FILMIC.toe)}));
  return clamp(mix(mix(T, L, smoothstep(0.0, ${f(FILMIC.start)}, x)), S, step(${f(F.x0)}, x)), 0.0, 1.0);
}
vec3 scFilmic(vec3 c) {
  const vec3 W = vec3(0.2126, 0.7152, 0.0722);
  c = max(c, vec3(0.0));
  float y = dot(c, W);
  vec3 t = scFilmicCurve(mix(c, vec3(y), ${f(FILMIC.mix)}));
  float ty = dot(t, W);
  float hi = smoothstep(0.35, 0.95, ty);
  float rc = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float rt = max(t.r, max(t.g, t.b)) - min(t.r, min(t.g, t.b));
  vec3 dt = (t - ty) / max(rt, 1e-5);
  rt *= mix(${f(1 / (1 - FILMIC.mix))}, 1.0, hi);
  float r = rt + (min(rc * ty / max(y, 1e-5), 1.6 * rt) - rt) * ${f(FILMIC.saturation)} * (1.0 - hi);
  vec3 q = mix(dt, (c - y) / max(rc, 1e-5), ${f(FILMIC.hue)}) * r;
  // back into gamut along the line to grey: luminance and hue stay
  float hiC = max(q.r, max(q.g, q.b)), loC = -min(q.r, min(q.g, q.b));
  q *= min(1.0, min((1.0 - ty) / max(hiC, 1e-4), ty / max(loC, 1e-4)));
  return clamp(ty + q, 0.0, 1.0);
}`;

export const TONEMAP_GLSL = /* glsl */ `
${FILMIC_GLSL}
vec3 scAces(vec3 color) {
  const mat3 A = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 B = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = A * (color / 0.6);
  vec3 a = color * (color + 0.0245786) - 0.000090537;
  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
  return clamp(B * (a / b), 0.0, 1.0);
}
vec3 scAgx(vec3 color) {
  const mat3 T = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
  const mat3 F = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
  const mat3 I = mat3(vec3(0.856627153, 0.137318973, 0.111898213), vec3(0.0951212405, 0.761241991, 0.0767994186), vec3(0.0482516061, 0.101439036, 0.811302368));
  const mat3 O = mat3(vec3(1.1271005818, -0.1413297635, -0.1413297635), vec3(-0.1106066431, 1.1578237022, -0.1106066431), vec3(-0.0164939387, -0.0164939387, 1.2519364066));
  color = I * (T * color);
  color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.499999, 0.0, 1.0);
  vec3 x2 = color * color, x4 = x2 * x2;
  color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
  // "punchy" look: slope and saturation in the log-encoded domain
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = pow(max(color, vec3(0.0)), vec3(1.2));
  l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = l + (color - l) * 1.35;
  color = pow(max(O * color, vec3(0.0)), vec3(2.2));
  return clamp(F * color, 0.0, 1.0);
}
vec3 scNeutral(vec3 color) {
  float x = min(color.r, min(color.g, color.b));
  color -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < 0.76) return color;
  float d = 0.24;
  float np = 1.0 - d * d / (peak + d - 0.76);
  color *= np / peak;
  return mix(color, vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0));
}
vec3 scToneMap(vec3 c) {
  #if TONEMAP == 1
    return scAces(c);
  #elif TONEMAP == 2
    return scAgx(c);
  #elif TONEMAP == 3
    return scNeutral(c);
  #else
    return scFilmic(c);
  #endif
}`;

/** CPU reference of scFilmic (tests, offline look development). */
export function filmic(rgb: readonly [number, number, number]): [number, number, number] {
  const ss = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const { slope, start, toe, mix: k, hue, saturation } = FILMIC;
  const curve = (x: number) => {
    const z = F.c * Math.max(x - F.x0, 0);
    const S = F.y0 + ((1 - F.y0) * z * (1 + z * F.w2)) / (1 + z);
    const L = start + slope * (x - start);
    const T = start * Math.pow(Math.max(x, 1e-6) / start, toe);
    const w = ss(0, start, x);
    return Math.min(1, Math.max(0, x >= F.x0 ? S : T + (L - T) * w));
  };
  const lum = (v: readonly number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const c = rgb.map((v) => Math.max(0, v));
  const y = lum(c);
  const t = c.map((v) => curve(v + (y - v) * k));
  const ty = lum(t);
  const hi = ss(0.35, 0.95, ty);
  const rc = Math.max(...c) - Math.min(...c);
  const rt0 = Math.max(...t) - Math.min(...t);
  const rt = rt0 * (1 / (1 - k) + (1 - 1 / (1 - k)) * hi);
  const r = rt + (Math.min((rc * ty) / Math.max(y, 1e-5), 1.6 * rt) - rt) * saturation * (1 - hi);
  let q = c.map((v, i) => {
    const dt = (t[i] - ty) / Math.max(rt0, 1e-5);
    return (dt + ((v - y) / Math.max(rc, 1e-5) - dt) * hue) * r;
  });
  const g = Math.min(1, (1 - ty) / Math.max(Math.max(...q), 1e-4), ty / Math.max(-Math.min(...q), 1e-4));
  q = q.map((v) => Math.min(1, Math.max(0, ty + v * g)));
  return q as [number, number, number];
}

/**
 * What the last pass of the pipeline knows about the picture, for the direct path (filled by direct.ts): colour matrix
 * (white balance, adaptation, automatic exposure), contrast / pivot / saturation / vignette, tints of shadows and
 * highlights, lift, 1 / size and aspect.
 */
export const VIEW_BLOCK = 'layout( std140 ) uniform ScView { mat3 scvWhite; vec4 scvLook; vec4 scvShadow; vec4 scvHigh; vec4 scvLift; vec4 scvScreen; };';
export const VIEW_FLOATS = 32;

/** Display values are encoded with a plain square root here: close enough to sRGB for tints and lift, and cheap. */
const DIRECT_GLSL = /* glsl */ `
${VIEW_BLOCK}
vec3 CustomToneMapping( vec3 color ) {
  vec3 c = scFilmic( scLook( max( scvWhite * ( color * toneMappingExposure ), vec3( 0.0 ) ), scvLook.xyz, 0.0 ) );
  vec3 s = sqrt( c );
  s += scvLift.rgb * ( 1.0 - s );
  s *= mix( scvShadow.rgb, scvHigh.rgb, smoothstep( 0.1, 0.8, dot( s, vec3( 0.2126, 0.7152, 0.0722 ) ) ) );
  vec2 q = ( gl_FragCoord.xy * scvScreen.xy - 0.5 ) * vec2( scvScreen.z, 1.0 );
  s *= 1.0 - scvLook.w * smoothstep( 0.12, 1.35, dot( q, q ) * 1.35 );
  return min( s * s, vec3( 1.0 ) );
}`;

/** What the direct path shows for a grey (linear display light), without the vignette: CPU copy of the above. */
export function greyLook(v: number, g: { contrast: number; pivot: number; lift: readonly [number, number, number] }): number {
  const x = Math.log2(Math.max(v, 1e-5) / g.pivot);
  const reach = x < 0 ? LOOK.reach : LOOK.reachUp;
  const s = Math.sqrt(filmic([1, 1, 1].map(() => v * 2 ** ((g.contrast - 1) * reach * Math.tanh(x / reach))) as [number, number, number])[1]);
  return (s + (0.2126 * g.lift[0] + 0.7152 * g.lift[1] + 0.0722 * g.lift[2]) * (1 - s)) ** 2;
}

/** The direct ('low') path uses the same curve and look through THREE.CustomToneMapping. */
(function installCustomToneMapping(): void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const src = chunks.tonemapping_pars_fragment;
  const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (src.includes(stub)) chunks.tonemapping_pars_fragment = src.replace(stub, `${FILMIC_GLSL}\n${DIRECT_GLSL}`);
})();

// ───────────────────────────── light that is laid over the picture ─────────────────────────────

/** Appends lines to the end of main() of a finished shader. */
const atEnd = (src: string, lines: string): string => src.replace(/\}\s*$/, `${lines}}\n`);

/**
 * For a transparent material that adds light (beams, sparks, glowing air). In the pipeline light is added to light. Tier 'low'
 * draws straight to the screen, where display values would be added: a red beam on a pale wall comes out white. There it hides
 * what is behind it by the mean of its own luminance and its weakest channel. Over many colours and walls that is half as far
 * from adding first and exposing then as plain adding is, and neither brighter nor darker on average.
 * `covers`: the material's own alpha hides something as well (colour premultiplied). A shader without a tone curve gets it.
 */
export function addsLight<T extends THREE.ShaderMaterial>(m: T, covers = false): T {
  const tone = m.fragmentShader.includes('<tonemapping_fragment>') ? '' : '  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n';
  m.fragmentShader = atEnd(m.fragmentShader, /* glsl */ `
${tone}  gl_FragColor.a = ${covers ? 'gl_FragColor.a' : '0.0'};
  #ifdef TONE_MAPPING
    gl_FragColor.a = 1.0 - ( 1.0 - gl_FragColor.a ) * ( 1.0 - 0.5 * ( dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) + min( gl_FragColor.r, min( gl_FragColor.g, gl_FragColor.b ) ) ) );
  #endif
`);
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

/** The same for a material that multiplies what is there (`dst × (1 + light)`): four times the light is twice the display value. */
export function multipliesLight<T extends THREE.ShaderMaterial>(m: T): T {
  m.fragmentShader = atEnd(m.fragmentShader, /* glsl */ `
  #ifdef TONE_MAPPING
    gl_FragColor.rgb = pow( 1.0 + gl_FragColor.rgb, vec3( 0.4545 ) ) - 1.0;
  #endif
`);
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.DstColorFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}
