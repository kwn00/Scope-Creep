/**
 * Helpers shared by every full-screen pass: a GLSL ES 3.00 pass material, a render-target factory and
 * a draw() that never touches depth buffers it does not own.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OCT_GLSL } from './gbuffer';

export type Uniforms = Record<string, THREE.IUniform>;

const VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Shared by all passes. `texelFetch`/`textureLod` only: no implicit derivatives inside branches. */
export const COMMON_GLSL = /* glsl */ `
#define SC_PI 3.14159265359
${OCT_GLSL}
float scLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** View-space position from uv and linear view depth (proj = see projInfo()). */
vec3 scViewPos(vec2 uv, float z, vec4 proj) { return vec3((uv * proj.xy + proj.zw) * z, -z); }
/** The temporal resolve stores c / (1 + luminance) of the exposed colour: back to the exposed colour. */
vec3 scResolved(vec3 c) { return c / max(1.0 - scLum(c), 0.0025); }
`;

export function passMaterial(name: string, fragment: string, uniforms: Uniforms, defines: Record<string, number | string> = {}, extra: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name,
    glslVersion: THREE.GLSL3,
    defines,
    uniforms,
    vertexShader: VERT,
    fragmentShader: `${COMMON_GLSL}\nin vec2 vUv;\n${fragment}`,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    ...extra,
  });
}

/**
 * One pass in several versions (features on and off): a material per set of defines, all with the same uniforms. Changing
 * the defines of one material instead would throw its program away and compile it again in the middle of a frame.
 */
export class PassVariants {
  private readonly made = new Map<string, THREE.ShaderMaterial>();
  private readonly make: (defines: Record<string, number>) => THREE.ShaderMaterial;
  readonly uniforms: Uniforms;

  constructor(uniforms: Uniforms, make: (defines: Record<string, number>, uniforms: Uniforms) => THREE.ShaderMaterial) {
    this.uniforms = uniforms;
    this.make = (d) => make(d, uniforms);
  }

  get(defines: Record<string, number>): THREE.ShaderMaterial {
    let key = '';
    for (const k in defines) key += `${k}=${defines[k]};`;
    let m = this.made.get(key);
    if (!m) this.made.set(key, (m = this.make(defines)));
    return m;
  }

  dispose(): void {
    for (const m of this.made.values()) m.dispose();
    this.made.clear();
  }
}

export interface TargetOptions {
  type?: THREE.TextureDataType;
  format?: THREE.PixelFormat;
  linear?: boolean;
  count?: number;
  mipmaps?: boolean;
}

export function makeTarget(name: string, o: TargetOptions = {}): THREE.WebGLRenderTarget {
  const filter = o.linear === false ? THREE.NearestFilter : THREE.LinearFilter;
  const rt = new THREE.WebGLRenderTarget(1, 1, {
    type: o.type ?? THREE.HalfFloatType,
    format: o.format ?? THREE.RGBAFormat,
    minFilter: o.mipmaps ? THREE.LinearMipmapLinearFilter : filter,
    magFilter: filter,
    generateMipmaps: !!o.mipmaps,
    depthBuffer: false,
    stencilBuffer: false,
    count: o.count ?? 1,
  });
  rt.texture.name = name;
  return rt;
}

/** Bytes per pixel of a render-target texture (for the memory estimate). */
export function bytesPerPixel(t: THREE.Texture): number {
  const ch = t.format === THREE.RedFormat ? 1 : t.format === THREE.RGFormat ? 2 : 4;
  if (t.type === THREE.UnsignedInt101111Type) return 4;
  return ch * (t.type === THREE.FloatType ? 4 : t.type === THREE.HalfFloatType ? 2 : 1);
}

export function targetBytes(rt: THREE.WebGLRenderTarget | null): number {
  if (!rt) return 0;
  let b = 0;
  for (const t of rt.textures) b += rt.width * rt.height * bytesPerPixel(t) * (t.generateMipmaps ? 1.33 : 1);
  return b;
}

/**
 * [2/P0, 2/P5, (P8-1)/P0, (P9-1)/P5]: view.xy = (uv·xy + zw)·z for a (jittered, off-centre)
 * perspective projection.
 */
export function projInfo(m: THREE.Matrix4, out: THREE.Vector4): THREE.Vector4 {
  const e = m.elements;
  return out.set(2 / e[0], 2 / e[5], (e[8] - 1) / e[0], (e[9] - 1) / e[5]);
}

export class FullScreen {
  private readonly quad = new FullScreenQuad();

  /**
   * Draw `material` over `target` (null = canvas). `clear` starts from a cleared colour buffer, which
   * lets tile-based GPUs skip loading the old contents. Depth buffers are never cleared or written.
   */
  draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = true): void {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    if (clear) renderer.clear(true, false, false);
    this.quad.material = material;
    this.quad.render(renderer);
    renderer.autoClear = auto;
  }

  dispose(): void {
    // the triangle geometry is shared by every FullScreenQuad: nothing owned here
  }
}
