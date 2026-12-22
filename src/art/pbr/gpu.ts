/**
 * GPU side of the PBR pipeline: DataTextures from generated images, the shared macro-variation
 * noise texture and composable onBeforeCompile shader patches (macro variation, IBL boost,
 * thin-glass blending). Only materials.ts and the art module use this.
 */
import * as THREE from 'three';
import type { Img } from './maps';
import { addValueNoise, field, perlin } from './noise';

// ───────────────────────────── textures ─────────────────────────────
export interface DataTexOpts {
  srgb: boolean;
  anisotropy: number;
}

/** Repeat-wrapped, mipmapped RGBA8 DataTexture (flagged shared: never disposed by level unloads). */
export function dataTexture(im: Img, opts: DataTexOpts): THREE.DataTexture {
  const t = new THREE.DataTexture(im.data, im.w, im.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = opts.anisotropy;
  t.flipY = false;
  t.unpackAlignment = 4;
  t.needsUpdate = true;
  t.userData.shared = true;
  return t;
}

/** Approximate GPU bytes of a texture (compressed blocks, or RGBA8 with a full mip chain). */
export function textureBytes(t: THREE.Texture): number {
  const c = t as THREE.CompressedTexture;
  if (c.isCompressedTexture) return ((c.mipmaps ?? []) as Array<{ data: ArrayBufferView }>).reduce((n, m) => n + m.data.byteLength, 0);
  const im = t.image as { width?: number; height?: number } | undefined;
  if (!im?.width || !im.height) return 0;
  return im.width * im.height * 4 * (t.generateMipmaps ? 4 / 3 : 1);
}

// ───────────────────────────── macro variation ─────────────────────────────
let macroTex: THREE.DataTexture | null = null;

/**
 * 256² tileable noise: R = broad blotches, G = mid-scale mottling, B = roughness drift,
 * A = scuff/grime mask. Sampled in METRES (two incommensurate scales), so large floors and walls
 * never show the period of their detail textures.
 */
export function macroTexture(): THREE.DataTexture {
  if (macroTex) return macroTex;
  const n = 256;
  const a = perlin(n, n, 3, 3, 4, 9001, 0.55);
  const b = perlin(n, n, 6, 6, 4, 9002, 0.5);
  const c = perlin(n, n, 4, 4, 3, 9003, 0.5);
  const d = field(n);
  addValueNoise(d, 8, 8, 9004, 0.6);
  addValueNoise(d, 16, 16, 9005, 0.3);
  addValueNoise(d, 32, 32, 9006, 0.1);
  const data = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const p = i * 4;
    data[p] = a.d[i] * 255;
    data[p + 1] = b.d[i] * 255;
    data[p + 2] = c.d[i] * 255;
    data[p + 3] = d.d[i] * 255;
  }
  macroTex = dataTexture({ w: n, h: n, data }, { srgb: false, anisotropy: 1 });
  return macroTex;
}

// ───────────────────────────── shader patches ─────────────────────────────
type Shader = THREE.WebGLProgramParametersWithUniforms;
interface Patch {
  key: string;
  apply(shader: Shader): void;
}

const PATCHES = Symbol('scPatches');
const HOOK = Symbol('scHook');
type Hook = THREE.Material['onBeforeCompile'];
type Patched = THREE.Material & { [PATCHES]?: Patch[]; [HOOK]?: Hook };

function install(m: Patched, list: Patch[]): void {
  // keep a hook somebody else put on this very material (class default: a no-op)
  const own = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') && m.onBeforeCompile !== m[HOOK];
  const prev = own ? m.onBeforeCompile : null;
  const prevKey = own ? m.customProgramCacheKey : null;
  m[PATCHES] = list;
  m[HOOK] = m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    for (const p of list) p.apply(shader);
  };
  m.customProgramCacheKey = () => `${prevKey ? `${prevKey.call(m)}|` : ''}${list.map((p) => p.key).join('|')}`;
}

/** Add a named onBeforeCompile patch; patches compose and contribute to the program cache key. */
export function addPatch(mat: THREE.Material, key: string, apply: (shader: Shader) => void): void {
  const m = mat as Patched;
  if (!m[PATCHES]) install(m, []);
  m[PATCHES]!.push({ key, apply });
}

/** Give `to` the patches of `from` (Material.copy drops onBeforeCompile). */
export function copyPatches(from: THREE.Material, to: THREE.Material): void {
  const a = from as Patched;
  const b = to as Patched;
  if (a[HOOK] && a.onBeforeCompile === a[HOOK]) {
    b.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
    b[HOOK] = b.onBeforeCompile;
    install(b, [...(a[PATCHES] ?? [])]);
  } else {
    // wrapped by another module: take the outermost hook as it is
    b.onBeforeCompile = a.onBeforeCompile;
    b.customProgramCacheKey = a.customProgramCacheKey;
    delete b[PATCHES];
    delete b[HOOK];
  }
}

export interface MacroParams {
  /** Albedo brightness swing (≈ ±amount/2). */
  albedo: number;
  /** Relative roughness swing. */
  rough: number;
  /** Metres per UV unit of the geometry (1 for default UVs, 1/uvScale for overridden ones). */
  metresPerUv: number;
  /** Optional grime: darkens and roughens where the scuff mask is high (floors). */
  grime?: number;
}

/**
 * World-scale macro variation: low-frequency brightness / roughness drift sampled from the shared
 * macro texture at metre-based UVs. Breaks visible tiling on 20 m floors for ~2 texture fetches.
 * Active only while the material defines SC_MACRO (toggled per quality tier).
 */
export function applyMacro(mat: THREE.Material, p: MacroParams): void {
  const uMacro = { value: new THREE.Vector4(p.albedo, p.rough, 1 / 9.7, 1 / 3.3) };
  const uMpu = { value: p.metresPerUv };
  const uGrime = { value: p.grime ?? 0 };
  addPatch(mat, 'macro', (shader) => {
    shader.uniforms.uScMacroTex = { value: macroTexture() };
    shader.uniforms.uScMacro = uMacro;
    shader.uniforms.uScMpu = uMpu;
    shader.uniforms.uScGrime = uGrime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uScMpu;\nvarying vec2 vScMacroUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef SC_MACRO\n\tvScMacroUv = uv * uScMpu;\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uScMacroTex;\nuniform vec4 uScMacro;\nuniform float uScGrime;\nvarying vec2 vScMacroUv;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef SC_MACRO
	vec4 scMacA = texture2D( uScMacroTex, vScMacroUv * uScMacro.z );
	vec4 scMacB = texture2D( uScMacroTex, vScMacroUv * uScMacro.w + vec2( 0.37, 0.71 ) );
	float scMac = ( scMacA.r - 0.5 ) * 1.25 + ( scMacB.g - 0.5 ) * 0.75;
	float scGrime = smoothstep( 0.52, 0.78, scMacB.a * 0.6 + scMacA.g * 0.4 ) * uScGrime;
	diffuseColor.rgb *= ( 1.0 + scMac * uScMacro.x ) * ( 1.0 - scGrime * 0.35 );
#endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
#ifdef SC_MACRO
	roughnessFactor = clamp( roughnessFactor * ( 1.0 + ( scMacA.b - 0.5 ) * 1.3 * uScMacro.y + ( scMacB.r - 0.5 ) * 0.7 * uScMacro.y ) + scGrime * 0.25, 0.02, 1.0 );
#endif`,
      );
  });
}

/**
 * Scale the image-based specular term (env reflections) of one material. Used sparingly for
 * glossy/metal surfaces whose reflections would otherwise vanish under a dim environment.
 */
export function applyIblBoost(mat: THREE.Material, k: number): void {
  const u = { value: k };
  addPatch(mat, 'ibl', (shader) => {
    shader.uniforms.uScIbl = u;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uScIbl;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n\tradiance *= uScIbl;\n#endif');
  });
}
