/**
 * Thin G-buffer written by the forward pass itself (multiple render targets, no prepass).
 *
 *   location 0  RGBA16F  scene colour (linear HDR)
 *   location 1  RGBA16F  xy = view-space normal (octahedral, signed) · z = roughness (< 0 ⇒ unlit; −2 ⇒ a
 *                        picture of the distance, x = 1 / its view depth: skyWindow panes; −3 ⇒ a display
 *                        whose picture changes, see liveDisplay(), liveLamp()) ·
 *                        w = linear view depth (m)
 *   location 2  RGBA8    rgb = √(specular reflectance F·G of the probe term) · a = share of the
 *                        pixel's light that is indirect (what ambient occlusion may darken)
 *   location 3  R11G11B10F  probe specular that is already in the colour (SSR replaces it)
 *
 * WebGL2 refuses to draw when a program has no output for an enabled draw buffer, so EVERY fragment
 * program must write all of them, including third-party ShaderMaterials. That is done in one place:
 * `installGBuffer(renderer)` wraps `gl.shaderSource` and gives each fragment shader the extra outputs
 * with "unlit" defaults; the standard / physical shader overwrites them with real values (chunk patch
 * below). Rendering to a target with fewer attachments (canvas, probes, 'low' tier) just drops them.
 *
 * Transparent objects never touch these targets: the pipeline draws them into another framebuffer.
 */
import * as THREE from 'three';

/** Encode / decode of the signed octahedral view-space normal. */
export const OCT_GLSL = /* glsl */ `
vec2 scOctEncode(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 s = vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * s;
}
vec3 scOctDecode(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t);
  return normalize(n);
}`;

const OUT_DECL = 'layout(location = 0) out highp vec4 pc_fragColor;';

/** Runs at the very end of the standard shader, after fog (chunk `dithering_fragment`). */
const STANDARD_WRITE = /* glsl */ `
#if defined( SC_GBUFFER ) && defined( STANDARD )
{
  float scKeep = 1.0;
  #ifdef USE_FOG
    scKeep = 1.0 - fogFactor;
  #endif
  vec3 scN = normal;
  // what the normal turns within a pixel widens a highlight, but does not turn the edge of a metal bar into plaster
  float scR = min( material.roughness, max( roughnessFactor, 0.045 ) + 0.25 );
  // reflectance of the environment term: what one unit of reflected radiance adds to this pixel
  vec3 scS = mix( material.specularColor, material.diffuseColor, material.metalness ) * material.dfg.x + material.specularF90 * material.dfg.y;
  vec3 scP = reflectedLight.indirectSpecular;
  #ifdef USE_CLEARCOAT
    // a lacquered surface mirrors with its coat
    if ( material.clearcoat > 0.25 && material.clearcoatRoughness < scR ) {
      scN = geometryClearcoatNormal;
      scR = material.clearcoatRoughness;
      scS = material.clearcoat * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
      scP = clearcoatSpecularIndirect * material.clearcoat;
    }
  #endif
  const vec3 scLum = vec3( 0.2126, 0.7152, 0.0722 );
  float scInd = dot( reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, scLum ) * scKeep;
  sc_gNormal.xy = scOctEncode( scN );
  sc_gNormal.z = scR;
  sc_gSpec = vec4( sqrt( clamp( scS * scKeep, 0.0, 1.0 ) ), clamp( scInd / max( dot( gl_FragColor.rgb, scLum ), 1e-4 ), 0.0, 1.0 ) );
  sc_gRadiance = vec4( max( scP, vec3( 0.0 ) ) * scKeep, 1.0 );
}
#endif
`;

/**
 * Specular anti-aliasing (Tokuyoshi, Kaplanyan 2019): what the final normal, bumps included, turns within a pixel widens
 * the highlight. Otherwise beads, brushed bars and rough plaster seen at a flat angle sparkle from frame to frame. three
 * does it for the smooth normal only. Tilted at most to roughness 0.65: beyond that nothing mirrors any more.
 */
const SPECULAR_AA = /* glsl */ `
{
  vec3 scNx = dFdx( normal ), scNy = dFdy( normal );
  float scA = material.roughness * material.roughness;
  material.roughness = min( sqrt( sqrt( scA * scA + min( 0.3 * ( dot( scNx, scNx ) + dot( scNy, scNy ) ), 0.18 ) ) ), 1.0 );
}
`;

(function patchChunks(): void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  if (!chunks.dithering_fragment.includes('SC_GBUFFER')) chunks.dithering_fragment += STANDARD_WRITE;
  const line = 'material.roughness = min( material.roughness, 1.0 );';
  if (chunks.lights_physical_fragment.includes(line)) chunks.lights_physical_fragment = chunks.lights_physical_fragment.replace(line, `${line}\n${SPECULAR_AA}`);
  else console.warn('[render] three.js changed its roughness code: no specular anti-aliasing');
})();

/** Give a final GLSL ES 3.00 fragment source (as three assembles it) the G-buffer outputs. */
export function wrapFragmentSource(src: string): string {
  if (!src.includes(OUT_DECL) || src.includes('SC_GBUFFER 1')) return src;
  // depth-only materials render into shadow maps
  if (/#define SHADER_TYPE Mesh(Depth|Distance)Material/.test(src)) return src;
  const decl = `${OUT_DECL}
layout(location = 1) out highp vec4 sc_gNormal;
layout(location = 2) out highp vec4 sc_gSpec;
layout(location = 3) out highp vec4 sc_gRadiance;
#define SC_GBUFFER 1
#define main sc_surfaceMain
`;
  // helpers go after three's `precision` statements, i.e. right before the user's code; the wrapper
  // main() runs the original one, so `return` / `discard` in it keep working
  let out = src.replace(OUT_DECL, decl);
  const at = out.indexOf('precision highp float;');
  if (at >= 0) {
    const end = at + 'precision highp float;'.length;
    out = `${out.slice(0, end)}\n${OCT_GLSL}\n${out.slice(end)}`;
  } else {
    out = out.replace('#define main sc_surfaceMain\n', `#define main sc_surfaceMain\nprecision highp float;\n${OCT_GLSL}\n`);
  }
  return `${out}
#undef main
void main() {
  sc_gNormal = vec4(0.0, 0.0, -1.0, 1.0 / gl_FragCoord.w);
  sc_gSpec = vec4(0.0);
  sc_gRadiance = vec4(0.0);
  sc_surfaceMain();
  // one NaN / infinite texel would poison reflection probes, bloom and the temporal history
  if (!(dot(abs(pc_fragColor.rgb), vec3(1.0)) < 1.0e5)) pc_fragColor.rgb = vec3(0.0);
  if (!(dot(abs(sc_gNormal.xyz), vec3(1.0)) < 8.0)) sc_gNormal.xyz = vec3(0.0, 0.0, 1.0);
  if (!(dot(abs(sc_gRadiance.rgb), vec3(1.0)) < 1.0e5)) { sc_gSpec.rgb = vec3(0.0); sc_gRadiance.rgb = vec3(0.0); }
  #ifdef SC_LIVE
    if (SC_LIVE > 0.5) sc_gNormal.xyz = vec3(0.0, 0.0, -3.0);
  #endif
}
`;
}

/** A display with changing digits or running text: the temporal filter must not mix the old picture into the new one. */
export function liveDisplay<T extends THREE.Material>(m: T): T {
  m.defines = { ...m.defines, SC_LIVE: '1.0' };
  return m;
}

/** Tells whether numbers are changing fast enough (about half their size per second) for an old picture to show. */
export class ChangeWatch {
  private readonly seen: number[] = [];
  private hold = 0;

  /** Once per frame. True while they change and for a few frames after. */
  update(now: ArrayLike<number>): boolean {
    let moved = false;
    for (let i = 0; i < now.length; i++) {
      const v = now[i], s = this.seen[i] ?? v;
      if (Math.abs(v - s) > 0.08 * (Math.abs(s) + 0.1)) moved = true;
      this.seen[i] = s + (v - s) * 0.1;
    }
    this.hold = moved ? 6 : Math.max(0, this.hold - 1);
    return this.hold > 0;
  }
}

/**
 * A lamp or light strip that shows a state. While its colour or one of the `watched` values changes it counts as a live display,
 * else the old colour stays behind in single pixels; the rest of the time it is filtered like everything else, so that
 * a thin line of light far away holds still. Call it after the material has got its own shader changes.
 */
export function liveLamp<T extends THREE.Material & { color: THREE.Color }>(m: T, watched: readonly { value: number | THREE.Color }[] = []): T {
  const live = { value: 0 };
  const watch = new ChangeWatch();
  const now: number[] = [];
  let frame = -1;
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.defines = { ...m.defines, SC_LIVE: 'scLive' };
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r);
    s.uniforms.scLive = live;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float scLive;');
  };
  m.customProgramCacheKey = () => `${key}|live`;
  m.onBeforeRender = (r) => {
    if (r.info.render.frame === frame) return; // several meshes, one material
    frame = r.info.render.frame;
    let n = 0;
    const put = (v: number | THREE.Color): void => {
      if (typeof v === 'number') now[n++] = v;
      else { now[n++] = v.r; now[n++] = v.g; now[n++] = v.b; }
    };
    put(m.color);
    for (const w of watched) put(w.value);
    live.value = watch.update(now) ? 1 : 0;
  };
  return m;
}

const installed = new WeakSet<object>();

/** Call once per renderer, before it compiles anything. Idempotent. */
export function installGBuffer(renderer: THREE.WebGLRenderer): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (installed.has(gl) || (gl.getParameter(gl.MAX_DRAW_BUFFERS) as number) < 4) return;
  installed.add(gl);
  const original = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader: WebGLShader, source: string): void => original(shader, wrapFragmentSource(source));
}

export function hasGBuffer(renderer: THREE.WebGLRenderer): boolean {
  return installed.has(renderer.getContext());
}
