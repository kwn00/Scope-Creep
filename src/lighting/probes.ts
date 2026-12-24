/**
 * Reflection probes: one per zone plus one for the whole level, captured from the lit level and stored in a
 * single 2D-array texture (one sampler, any number of probes).
 *
 * Layout of a layer: octahedral map (+Y at the centre), mip m holds GGX-prefiltered radiance for
 * roughness r with m = (mips − 1)·r·(2 − r); one more mip holds cosine-convolved irradiance / π, the
 * reference for the "how bright is it here compared with the probe" factor. Every mip has a one-texel border
 * of wrapped content, so bilinear filtering is seamless.
 */
import * as THREE from 'three';
import type { ProbeZone } from './zones';
import { supportsHdr } from '../render/pipeline';
import type { Steps } from '../render/slices';
import { DUMMY, GI, MAX_PROBES } from './shader';

const SPEC_MIPS = 5;

const PREFILTER = /* glsl */ `
precision highp float;
precision highp samplerCube;
uniform samplerCube tCube;
uniform vec4 uParams;   // size of this mip, roughness (< 0: irradiance), cube size, brightness limit
layout(location = 0) out highp vec4 pc_fragColor;

vec3 dirOf(vec2 px) {
  vec2 e = (px - 1.0) / (uParams.x - 2.0) * 2.0 - 1.0;
  // border texels: fold back over the edge
  if (abs(e.x) > 1.0) e = vec2(sign(e.x) * 2.0 - e.x, -e.y);
  if (abs(e.y) > 1.0) e = vec2(-e.x, sign(e.y) * 2.0 - e.y);
  vec3 v = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  float t = max(-v.y, 0.0);
  v.x += v.x >= 0.0 ? -t : t;
  v.z += v.z >= 0.0 ? -t : t;
  return normalize(v);
}
vec3 fetchCube(vec3 d, float lod) {
  // render-target cubes are sampled with the world direction as it is
  vec3 c = textureLod(tCube, d, lod).rgb;
  float m = max(c.r, max(c.g, c.b));
  return m > uParams.w ? c * (uParams.w / m) : c;
}
float radicalInverse(uint b) {
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
  b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u);
  return float(b) * 2.3283064365386963e-10;
}
void main() {
  vec3 n = dirOf(gl_FragCoord.xy);
  float r = uParams.y;
  // The sharp levels: a texel here covers six or more of the cube. Reading only one of them would turn every thin bright thing (a tube,
  // the rim of a window) into a row of dashes on glass and mirrors.
  float foot = r >= 0.0 && r < 0.2 ? max(0.5 * log2(6.0 * uParams.z * uParams.z / (uParams.x * uParams.x)) + 0.25, 0.0) : 0.0;
  if (r >= 0.0 && r < 0.01) { pc_fragColor = vec4(fetchCube(n, foot), 1.0); return; }
  vec3 t = normalize(cross(abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n));
  vec3 b = cross(n, t);
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  float texelSr = 12.566371 / (6.0 * uParams.z * uParams.z);
  const uint N = uint(SAMPLES);
  float a = r * r;
  for (uint i = 0u; i < N; i++) {
    vec2 u = vec2((float(i) + 0.5) / float(N), radicalInverse(i));
    float phi = 6.2831853 * u.y;
    vec3 l;
    float w, pdf;
    if (r < 0.0) {
      float c = sqrt(1.0 - u.x);
      float s = sqrt(u.x);
      l = vec3(cos(phi) * s, sin(phi) * s, c);
      w = 1.0;
      pdf = c * 0.31830989;
    } else {
      float c = sqrt((1.0 - u.x) / (1.0 + (a * a - 1.0) * u.x));
      float s = sqrt(max(1.0 - c * c, 0.0));
      vec3 h = vec3(cos(phi) * s, sin(phi) * s, c);
      l = 2.0 * h.z * h - vec3(0.0, 0.0, 1.0);
      w = l.z;
      float d = (c * c) * (a * a - 1.0) + 1.0;
      pdf = a * a / (3.14159265 * d * d) * 0.25;
    }
    if (w <= 0.0) continue;
    float lod = max(0.5 * log2(1.0 / (float(N) * max(pdf, 1e-4)) / texelSr) + 0.6, foot);
    sum += fetchCube(normalize(t * l.x + b * l.y + n * l.z), lod) * w;
    wsum += w;
  }
  pc_fragColor = vec4(sum / max(wsum, 1e-4), 1.0);
}`;

const filters = new Map<number, THREE.ShaderMaterial>();
/** The prefilter with so many samples per texel. Kept for good: one small program, built ahead of the first level (render/warm.ts). */
export function probeFilter(samples: number): THREE.ShaderMaterial {
  let m = filters.get(samples);
  if (!m) {
    m = new THREE.ShaderMaterial({
      name: 'sc:probeFilter', glslVersion: THREE.GLSL3, defines: { SAMPLES: samples },
      uniforms: { tCube: { value: null }, uParams: { value: new THREE.Vector4() } },
      vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: PREFILTER, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    });
    filters.set(samples, m);
  }
  return m;
}

let ceiling: THREE.ShaderMaterial | null = null;
/**
 * Drawn over every face of the picture: nothing stays brighter than `uMax`. It has to happen before the mipmaps are made: one wild
 * texel (a spark on the edge of a lamp) would otherwise tint all the blurred levels, and with them the whole room.
 */
export function probeCeiling(): THREE.ShaderMaterial {
  return (ceiling ??= new THREE.ShaderMaterial({
    name: 'sc:probeCeiling', uniforms: { uMax: { value: 60 } },
    vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: 'uniform float uMax; void main() { gl_FragColor = vec4( vec3( uMax ), 1.0 ); }',
    depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  }));
}

export interface ProbeOptions {
  /** Edge of mip 0 (power of two ≥ 128). */
  size: number;
  /** Samples per texel of the prefilter. */
  samples: number;
}

export class ProbeSet {
  readonly zones: ProbeZone[];
  private readonly renderer: THREE.WebGLRenderer;
  private readonly rt: THREE.WebGLArrayRenderTarget;
  private readonly size: number;
  private readonly mat: THREE.ShaderMaterial;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pass = new THREE.Scene();
  private readonly cut = new THREE.Scene();
  private readonly passCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly cubeRt: THREE.WebGLCubeRenderTarget;
  private readonly cubeCam: THREE.CubeCamera;
  /** Where the current contents of the cube were captured. */
  private pictured = '';

  /** `zones` innermost first; `whole` is appended and catches everything outside them. */
  constructor(renderer: THREE.WebGLRenderer, zones: readonly ProbeZone[], whole: ProbeZone, o: ProbeOptions) {
    this.renderer = renderer;
    this.zones = [...zones.slice(0, MAX_PROBES - 1), whole];
    this.size = o.size;
    const layers = this.zones.length;
    // no float targets at all: lamps are cut off at white, but metal still reflects the room
    const wide = supportsHdr(renderer) ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.rt = new THREE.WebGLArrayRenderTarget(o.size, o.size, layers, {
      // 4 bytes per texel where the GPU can render to it: twice the resolution for the same memory
      ...(renderer.extensions.has('EXT_color_buffer_float') ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: wide, format: THREE.RGBAFormat }),
      depthBuffer: false, generateMipmaps: false,
      minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter,
    });
    const tex = this.rt.texture;
    tex.name = 'sc:probes';
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    (tex as unknown as { mipmaps: unknown[] }).mipmaps = Array.from({ length: SPEC_MIPS + 1 }, (_, m) => ({ data: null, width: o.size >> m, height: o.size >> m, depth: layers }));
    const capture = Math.min(512, Math.max(128, o.size));
    this.cubeRt = new THREE.WebGLCubeRenderTarget(capture, { type: wide, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.04, 260, this.cubeRt);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mat = probeFilter(o.samples);
    const m = new THREE.Mesh(this.geo, this.mat);
    m.frustumCulled = false;
    this.pass.add(m);
    const c = new THREE.Mesh(this.geo, probeCeiling());
    c.frustumCulled = false;
    this.cut.add(c);
  }

  get count(): number {
    return this.zones.length;
  }

  /** Render the scene from probe `i` and prefilter it into its layer. */
  *capture(i: number, scene: THREE.Scene, limit: number): Steps {
    const r = this.renderer;
    const z = this.zones[i];
    const prev = { target: r.getRenderTarget(), face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel(), autoClear: r.autoClear };
    try {
      r.autoClear = true;
      // the probe of the whole level stands where the one of its largest room does: same picture
      const at = z.probe.join();
      if (at !== this.pictured) {
        this.cubeCam.position.set(z.probe[0], z.probe[1], z.probe[2]);
        this.cubeCam.updateMatrixWorld(true);
        probeCeiling().uniforms.uMax.value = limit;
        yield* this.picture(scene);
        this.pictured = at;
      }
      this.mat.uniforms.tCube.value = this.cubeRt.texture;
      const P = this.mat.uniforms.uParams.value as THREE.Vector4;
      for (let m = 0; m <= SPEC_MIPS; m++) {
        const s = this.size >> m;
        const f = m / (SPEC_MIPS - 1);
        P.set(s, m === SPEC_MIPS ? -1 : 1 - Math.sqrt(Math.max(0, 1 - f)), this.cubeRt.width, limit);
        this.rt.viewport.set(0, 0, s, s);
        this.rt.scissor.set(0, 0, s, s);
        r.setRenderTarget(this.rt, i, m);
        r.render(this.pass, this.passCam);
      }
    } finally {
      r.autoClear = prev.autoClear;
      r.setRenderTarget(prev.target, prev.face, prev.mip);
    }
  }

  /** CubeCamera.update() one face at a time. */
  private *picture(scene: THREE.Scene): Steps {
    const r = this.renderer;
    const { cubeCam, cubeRt } = this;
    if (cubeCam.coordinateSystem !== r.coordinateSystem) {
      cubeCam.coordinateSystem = r.coordinateSystem;
      cubeCam.updateCoordinateSystem();
      cubeCam.updateMatrixWorld(true);
    }
    const faces = cubeCam.children as THREE.PerspectiveCamera[];
    const tex = cubeRt.texture as THREE.Texture & { mipmapsAutoUpdate: boolean };
    for (let f = 0; f < 6; f++) {
      tex.mipmapsAutoUpdate = false;
      r.autoClear = true;
      r.setRenderTarget(cubeRt, f);
      r.render(scene, faces[f]);
      tex.mipmapsAutoUpdate = f === 5; // once, after the last face
      r.autoClear = false;
      r.render(this.cut, this.passCam);
      r.autoClear = true;
      yield;
    }
  }

  /** Start using the probes (all of them must have been captured). */
  activate(): void {
    this.zones.forEach((z, i) => {
      GI.scZoneMin.value.set(z.min, i * 4);
      GI.scZoneMax.value.set(z.max, i * 4);
      GI.scZonePos.value.set(z.probe, i * 4);
    });
    GI.scProbes.value = this.rt.texture;
    GI.scProbeInfo.value.set(this.size, SPEC_MIPS - 1, this.zones.length, SPEC_MIPS);
  }

  deactivate(): void {
    GI.scProbes.value = DUMMY.arr;
    GI.scProbeInfo.value.set(1, 0, 0, 0);
  }

  /** Free what only capturing needs. */
  finish(): void {
    this.cubeRt.dispose();
    this.mat.uniforms.tCube.value = null;
    this.geo.dispose();
  }

  dispose(): void {
    if (GI.scProbes.value === this.rt.texture) this.deactivate();
    this.finish();
    this.rt.dispose();
  }
}
