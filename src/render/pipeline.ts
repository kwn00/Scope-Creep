/**
 * HDR post-processing pipeline (tiers medium / high / ultra; 'low' renders straight to the canvas).
 *
 *   scene ──▶ HDR target (HalfFloat, 4× MSAA on high/ultra, + depth texture)
 *         ├─▶ GTAO from that depth (half res on medium/high, full on ultra) + depth-aware blur
 *         ├─▶ dual-filter bloom (soft-knee threshold ≈ 1.7–2.2 linear per preset: only emissive glows)
 *         └─▶ composite: AO · height haze · bloom · exposure · filmic tone map · grade · vignette ·
 *             grain · edge CA (ultra) · sRGB  ──▶ canvas   (or ▶ LDR ▶ FXAA ▶ canvas without MSAA)
 *
 * Transparent surfaces (glass, scope fields, laser glow, decals) are drawn with depthWrite off, so
 * they never occlude in the AO depth; the composite also spares very bright pixels (panels, lasers,
 * neon) from AO, and fades AO out into the fog.
 *
 * Dynamic resolution: `setScale(s)` renders every internal target at s × the canvas size; the
 * composite upsamples to the full canvas (HUD/UI is DOM and stays crisp).
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { AOPass } from './ao';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import type { Quality } from '../types';
import { qualityProfile, type QualityProfile } from './quality';
import { BLOOM_DOWN_FRAG, BLOOM_UP_FRAG, COMPOSITE_FRAG, FULLSCREEN_VERT } from './shaders';

/** Per-lighting-preset look of the pipeline (see PRESETS in src/art/environment.ts). */
export interface GradeParams {
  /** Linear multiplier before tone mapping (pipeline tiers; 'low' uses renderer.toneMappingExposure). */
  exposure: number;
  toneMap: 'aces' | 'agx' | 'neutral';
  /** 0 = linear, 1 = full smoothstep S-curve (applied in sRGB). */
  contrast: number;
  /** 1 = unchanged. */
  saturation: number;
  /** Multipliers for shadows / highlights (split tone). '#ffffff' = neutral. */
  shadowTint: string;
  highlightTint: string;
  vignette: number;
  grain: number;
  /** Edge chromatic aberration strength (ultra only). */
  chroma: number;
  bloom: number;
  /** Linear HDR brightness where bloom starts (soft knee below it). */
  bloomThreshold: number;
  bloomKnee: number;
  bloomRadius: number;
  /** AO blend strength 0…1, world radius (m), depth thickness (m). */
  ao: number;
  aoRadius: number;
  aoThickness: number;
  /** Exponent applied to the raw AO term (>1 = darker, tighter contact). */
  aoPower: number;
  /** Each larger bloom mip contributes this much less (0.5 tight … 1 wide haze). */
  bloomFalloff: number;
  /** Exponential height haze (post, uses depth): linear HDR colour, density at baseHeight, falloff per metre. */
  haze: { color: string; intensity: number; density: number; baseHeight: number; falloff: number; maxDist: number } | null;
}

export const DEFAULT_GRADE: GradeParams = {
  exposure: 1,
  toneMap: 'aces',
  contrast: 0.12,
  saturation: 1.05,
  shadowTint: '#ffffff',
  highlightTint: '#ffffff',
  vignette: 0.22,
  grain: 0.03,
  chroma: 0.6,
  bloom: 0.6,
  bloomThreshold: 1.6,
  bloomKnee: 0.8,
  bloomRadius: 1,
  ao: 1,
  aoRadius: 1.1,
  aoThickness: 1.0,
  aoPower: 2.0,
  bloomFalloff: 0.55,
  haze: null,
};

export interface PipelineStats {
  /** Estimated GPU memory of the pipeline's render targets (MB). */
  targetsMB: number;
  quality: Quality;
  scale: number;
  width: number;
  height: number;
  msaa: number;
  aoSize: [number, number] | null;
  bloomLevels: number;
  fxaa: boolean;
}

/** Can this renderer render to half-float targets (needed for HDR)? */
export function supportsHdr(renderer: THREE.WebGLRenderer): boolean {
  const ext = renderer.extensions;
  return ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float');
}

class Bloom {
  readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly down: THREE.ShaderMaterial;
  private readonly prefilter: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();

  constructor(levels: number) {
    for (let i = 0; i < levels; i++) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false });
      rt.texture.name = `bloom${i}`;
      rt.texture.generateMipmaps = false;
      this.mips.push(rt);
    }
    const downUniforms = () => ({
      tSrc: { value: null as THREE.Texture | null },
      uTexel: { value: new THREE.Vector2() },
      uThreshold: { value: new THREE.Vector4(1.6, 0.8, 1.6, 0.3125) },
      uClampMax: { value: 10 },
    });
    this.down = new THREE.ShaderMaterial({ name: 'sc:bloomDown', uniforms: downUniforms(), vertexShader: FULLSCREEN_VERT, fragmentShader: BLOOM_DOWN_FRAG, depthTest: false, depthWrite: false });
    this.prefilter = new THREE.ShaderMaterial({ name: 'sc:bloomPrefilter', defines: { PREFILTER: 1 }, uniforms: downUniforms(), vertexShader: FULLSCREEN_VERT, fragmentShader: BLOOM_DOWN_FRAG, depthTest: false, depthWrite: false });
    this.up = new THREE.ShaderMaterial({
      name: 'sc:bloomUp',
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 }, uWeight: { value: 1 } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_UP_FRAG,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      transparent: true,
    });
  }

  get texture(): THREE.Texture {
    return this.mips[0].texture;
  }

  setSize(w: number, h: number): void {
    let mw = w;
    let mh = h;
    for (const rt of this.mips) {
      mw = Math.max(1, Math.floor(mw / 2));
      mh = Math.max(1, Math.floor(mh / 2));
      rt.setSize(mw, mh);
    }
  }

  setThreshold(threshold: number, knee: number): void {
    const k = Math.max(1e-3, knee);
    this.prefilter.uniforms.uThreshold.value.set(threshold, k, 2 * k, 0.25 / k);
  }

  render(renderer: THREE.WebGLRenderer, src: THREE.WebGLRenderTarget, radius: number, falloff: number): void {
    // downsample chain
    let prev: THREE.WebGLRenderTarget = src;
    for (let i = 0; i < this.mips.length; i++) {
      const mat = i === 0 ? this.prefilter : this.down;
      mat.uniforms.tSrc.value = prev.texture;
      mat.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
      this.quad.material = mat;
      renderer.setRenderTarget(this.mips[i]);
      this.quad.render(renderer);
      prev = this.mips[i];
    }
    // upsample chain, accumulating into the larger mip (additive blend)
    const up = this.up;
    up.uniforms.uRadius.value = radius;
    this.quad.material = up;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const s = this.mips[i];
      up.uniforms.tSrc.value = s.texture;
      up.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      up.uniforms.uWeight.value = falloff;
      renderer.setRenderTarget(this.mips[i - 1]);
      this.quad.render(renderer);
    }
  }

  dispose(): void {
    for (const rt of this.mips) rt.dispose();
    this.down.dispose();
    this.prefilter.dispose();
    this.up.dispose();
    this.quad.dispose();
  }
}

export class RenderPipeline {
  readonly quality: Quality;
  readonly profile: QualityProfile;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly main: THREE.WebGLRenderTarget;
  private readonly ldr: THREE.WebGLRenderTarget | null;
  private readonly gtao: AOPass | null;
  private readonly bloom: Bloom | null;
  private readonly composite: THREE.ShaderMaterial;
  private readonly fxaa: THREE.ShaderMaterial | null;
  private readonly quad = new FullScreenQuad();
  private grade: GradeParams = { ...DEFAULT_GRADE };
  private outW = 1;
  private outH = 1;
  private scale = 1;
  private time = 0;
  private readonly msaa: number;
  private readonly aoSize: [number, number] = [1, 1];

  constructor(renderer: THREE.WebGLRenderer, quality: Quality) {
    this.renderer = renderer;
    this.quality = quality;
    const P = (this.profile = qualityProfile(quality));
    const maxSamples = renderer.capabilities.maxSamples ?? 0;
    this.msaa = P.msaa > 0 && maxSamples >= 2 ? Math.min(P.msaa, maxSamples) : 0;

    const depthTexture = new THREE.DepthTexture(1, 1);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.format = THREE.DepthFormat;
    this.main = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this.msaa,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture,
      // the multisampled depth is only needed until it is resolved into depthTexture
      storeMultisampledDepthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    this.main.texture.name = 'sc:hdr';

    if (P.aoScale > 0) {
      this.gtao = new AOPass(depthTexture, P.aoSamples);
    } else {
      this.gtao = null;
    }

    this.bloom = P.bloomLevels > 0 ? new Bloom(P.bloomLevels) : null;

    const useFxaa = this.msaa === 0;
    this.ldr = useFxaa ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false, generateMipmaps: false }) : null;
    this.fxaa = useFxaa
      ? new THREE.ShaderMaterial({
          name: 'sc:fxaa',
          uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms),
          vertexShader: FXAAShader.vertexShader,
          fragmentShader: FXAAShader.fragmentShader,
          depthTest: false,
          depthWrite: false,
        })
      : null;

    this.composite = new THREE.ShaderMaterial({
      name: 'sc:composite',
      defines: this.compositeDefines(),
      uniforms: {
        tColor: { value: this.main.texture },
        tDepth: { value: depthTexture },
        tAO: { value: this.gtao ? this.gtao.texture : null },
        tBloom: { value: this.bloom ? this.bloom.texture : null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uCameraNear: { value: 0.03 },
        uCameraFar: { value: 400 },
        uProjInv: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uAO: { value: 1 },
        uAOFade: { value: new THREE.Vector2(30, 90) },
        uBloom: { value: 0.6 },
        uExposure: { value: 1 },
        uContrast: { value: 0.1 },
        uSaturation: { value: 1 },
        uShadowTint: { value: new THREE.Color(1, 1, 1) },
        uHighTint: { value: new THREE.Color(1, 1, 1) },
        uVignette: { value: 0.2 },
        uGrain: { value: 0.03 },
        uChroma: { value: 0.5 },
        uTime: { value: 0 },
        uHazeColor: { value: new THREE.Color(1, 1, 1) },
        uHaze: { value: new THREE.Vector4(0, 0, 0.1, 80) },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.setGrade(DEFAULT_GRADE);
  }

  /** Debug output: 0 final, 1 AO buffer, 2 bloom buffer. */
  private debugView = 0;

  setDebugView(view: number): void {
    this.debugView = view | 0;
    this.setGrade(this.grade);
  }

  private compositeDefines(): Record<string, number> {
    const d: Record<string, number> = { TONEMAP: 0, DEBUG_VIEW: this.debugView };
    if (this.gtao) d.USE_AO = 1;
    if (this.bloom) d.USE_BLOOM = 1;
    if (this.profile.grain) d.USE_GRAIN = 1;
    if (this.profile.chroma) d.USE_CHROMA = 1;
    return d;
  }

  /** Apply a preset's look (exposure, tone map, grade, AO/bloom tuning, haze). */
  setGrade(g: GradeParams): void {
    this.grade = { ...g };
    const u = this.composite.uniforms;
    const defs = this.compositeDefines();
    defs.TONEMAP = g.toneMap === 'agx' ? 1 : g.toneMap === 'neutral' ? 2 : 0;
    if (g.haze && g.haze.density > 0) defs.USE_HAZE = 1;
    const prev = this.composite.defines as Record<string, number>;
    const changed = Object.keys(defs).length !== Object.keys(prev).length || Object.keys(defs).some((k) => prev[k] !== defs[k]);
    if (changed) {
      this.composite.defines = defs;
      this.composite.needsUpdate = true;
    }
    u.uExposure.value = g.exposure;
    u.uContrast.value = g.contrast;
    u.uSaturation.value = g.saturation;
    (u.uShadowTint.value as THREE.Color).set(g.shadowTint);
    (u.uHighTint.value as THREE.Color).set(g.highlightTint);
    u.uVignette.value = g.vignette;
    u.uGrain.value = g.grain;
    u.uChroma.value = g.chroma;
    u.uBloom.value = g.bloom;
    u.uAO.value = g.ao;
    if (g.haze) {
      (u.uHazeColor.value as THREE.Color).set(g.haze.color).multiplyScalar(g.haze.intensity);
      (u.uHaze.value as THREE.Vector4).set(g.haze.density, g.haze.baseHeight, Math.max(1e-3, g.haze.falloff), g.haze.maxDist);
    }
    this.bloom?.setThreshold(g.bloomThreshold, g.bloomKnee);
    this.gtao?.configure({ radius: g.aoRadius, thickness: g.aoThickness, power: g.aoPower });
  }

  /** Fade AO out with the scene fog (AO must not show through haze). */
  private syncFog(scene: THREE.Scene): void {
    const f = scene.fog;
    const fade = this.composite.uniforms.uAOFade.value as THREE.Vector2;
    if (f && (f as THREE.Fog).isFog) {
      const fog = f as THREE.Fog;
      fade.set(fog.near + (fog.far - fog.near) * 0.05, fog.near + (fog.far - fog.near) * 0.45);
    } else {
      fade.set(60, 200);
    }
  }

  /** Output (canvas drawing-buffer) size in device pixels. */
  setSize(width: number, height: number): void {
    this.outW = Math.max(1, Math.floor(width));
    this.outH = Math.max(1, Math.floor(height));
    this.applySize();
  }

  /** Internal render scale (dynamic resolution), clamped to [0.5, 1]. */
  setScale(scale: number): void {
    const s = THREE.MathUtils.clamp(scale, 0.5, 1);
    if (Math.abs(s - this.scale) < 1e-3) return;
    this.scale = s;
    this.applySize();
  }

  getScale(): number {
    return this.scale;
  }

  private applySize(): void {
    const w = Math.max(1, Math.round(this.outW * this.scale));
    const h = Math.max(1, Math.round(this.outH * this.scale));
    this.main.setSize(w, h);
    if (this.gtao) {
      const aw = Math.max(1, Math.round(w * this.profile.aoScale));
      const ah = Math.max(1, Math.round(h * this.profile.aoScale));
      this.gtao.setSize(aw, ah);
      this.aoSize[0] = aw;
      this.aoSize[1] = ah;
    }
    this.bloom?.setSize(w, h);
    this.ldr?.setSize(this.outW, this.outH);
    (this.composite.uniforms.uResolution.value as THREE.Vector2).set(this.outW, this.outH);
    if (this.fxaa) (this.fxaa.uniforms.resolution.value as THREE.Vector2).set(1 / this.outW, 1 / this.outH);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt = 0): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    this.time += dt;

    // count every pass of the frame in renderer.info (three resets it per render() call otherwise)
    r.info.autoReset = false;
    r.info.reset();
    r.setRenderTarget(this.main);
    r.render(scene, camera);

    this.gtao?.render(r, camera);
    if (this.bloom) this.bloom.render(r, this.main, this.grade.bloomRadius, this.grade.bloomFalloff);

    const u = this.composite.uniforms;
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
    (u.uProjInv.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.uCamWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    u.uTime.value = this.time;
    this.syncFog(scene);

    this.quad.material = this.composite;
    if (this.ldr && this.fxaa) {
      r.setRenderTarget(this.ldr);
      this.quad.render(r);
      this.fxaa.uniforms.tDiffuse.value = this.ldr.texture;
      this.quad.material = this.fxaa;
      r.setRenderTarget(null);
      this.quad.render(r);
    } else {
      r.setRenderTarget(null);
      this.quad.render(r);
    }
    r.setRenderTarget(prevTarget);
  }

  /** Debug: linear HDR colour of the last frame at canvas pixel (x, y from top-left). */
  readHdr(x: number, y: number): [number, number, number] {
    const buf = new Uint16Array(4);
    const px = Math.floor((x / this.outW) * this.main.width);
    const py = this.main.height - 1 - Math.floor((y / this.outH) * this.main.height);
    this.renderer.readRenderTargetPixels(this.main, px, py, 1, 1, buf);
    const f = THREE.DataUtils.fromHalfFloat;
    return [f(buf[0]), f(buf[1]), f(buf[2])].map((v) => Math.round(v * 1000) / 1000) as [number, number, number];
  }

  /** Estimated bytes held by the pipeline's targets (MSAA renderbuffers included). */
  private targetBytes(): number {
    const m = this.main;
    const px = m.width * m.height;
    const samples = Math.max(1, this.msaa);
    let b = px * 8 + px * 4; // resolved HDR colour (RGBA16F) + depth texture
    if (this.msaa > 0) b += px * samples * (8 + 4); // multisampled colour + depth renderbuffers
    if (this.gtao) b += this.aoSize[0] * this.aoSize[1] * 4 * 2;
    if (this.bloom) for (const rt of this.bloom.mips) b += rt.width * rt.height * 8;
    if (this.ldr) b += this.ldr.width * this.ldr.height * 4;
    return b;
  }

  stats(): PipelineStats {
    return {
      targetsMB: Math.round((this.targetBytes() / (1024 * 1024)) * 10) / 10,
      quality: this.quality,
      scale: this.scale,
      width: this.main.width,
      height: this.main.height,
      msaa: this.msaa,
      aoSize: this.gtao ? [this.aoSize[0], this.aoSize[1]] : null,
      bloomLevels: this.bloom ? this.bloom.mips.length : 0,
      fxaa: !!this.fxaa,
    };
  }

  dispose(): void {
    this.renderer.info.autoReset = true;
    this.main.depthTexture?.dispose();
    this.main.dispose();
    this.ldr?.dispose();
    this.gtao?.dispose();
    this.bloom?.dispose();
    this.composite.dispose();
    this.fxaa?.dispose();
    this.quad.dispose();
  }
}

