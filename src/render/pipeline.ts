/**
 * Temporal HDR renderer (tiers medium / high / ultra; 'low' draws straight to the canvas with the same
 * look, see direct.ts).
 *
 *   opaque objects ──▶ G-buffer (4 targets, jittered, internal resolution)          gbuffer.ts
 *        │  half-res depth / normals ─▶ ambient occlusion ─▶ reflections            passes/half, ao, ssr
 *        ▼
 *   lit = colour · AO(indirect) + reflections                                       passes/lighting
 *        │  transparent objects blend onto it (same scene.render(), other target)
 *        │  reflections on clear glass                                              passes/glass
 *        │  motion vectors of moving objects                                        passes/velocity
 *        │  ray-marched haze and sun shafts                                         passes/volumetric
 *        ▼
 *   temporal resolve + upsample to the output resolution                            passes/taa
 *        ├─▶ bloom + log-average luminance ─▶ exposure (on the GPU)                 passes/bloom
 *        ▼
 *   sharpen · bloom · exposure · tone curve · grade · grain ──▶ canvas              passes/output
 *
 * The switch between opaque and transparent happens inside one renderer.render(): a dummy object that
 * sorts first in the transparent list runs the screen-space passes from its onBeforeRender and leaves
 * the lit target (sharing the depth buffer) bound. Transparent objects therefore never write the
 * G-buffer, are never occluded by AO, and see a finished background behind them.
 *
 * Estimated GPU cost, Apple M1 (2.6 TFLOPS, tile-based), 'high' at 2.8 MP drawn (≈ 2230×1255), passes only. Counted, never
 * measured on hardware; docs/GRAPHICS.md §9 has the same passes per frame, scripts/gfx/frame.mjs recounts them:
 *
 *   pass                    size     fetches/px   ≈ ms    samplers
 *   half depth/normal/col.  ½        3 + 4         0.15    3 / 1  (+ mip generation 0.1)
 *   AO 3×4, sun contact,    ½        24 + 8 + 20   0.8     3      (contact: only where the sun can reach)
 *     blur
 *   reflections             ½        2 + 1 (rough px), ≤ 46 + ≤ 125 (glossy)   0.3–1.0   5 / 7
 *   lighting composite      1        15–20         0.6     8
 *   volumetric 14 + blur    ½        23 + 28       0.8     3–5
 *     lamp beams (≤ 8)      ½        0 (≈ 120 ALU per beam a ray meets) 0–0.35
 *     mist                  ½        9             0–0.1
 *     apply                 1        9             0.25    3
 *   dust motes              640 points             < 0.05  2 (vertex shader)
 *   glass reflections       panes    ≤ 30          0–0.4   2
 *   motion vectors          1        –             0–0.1   0
 *   temporal resolve        1 (out)  30            1.0     6
 *   bloom 7 levels          ½ …      13 + 9        0.35    1
 *   exposure                1×1      55            0.01    2
 *   output                  1 (out)  13            0.5     5
 *                                                  ≈ 5–6.4 ms, + scene pass with 4 targets ≈ 2–3.5 ms
 *
 * (out) = at the size of the canvas, up to 4.2 MP at 'high' on a dense display; everything else at the internal size, which
 * the governor lowers first when a machine is too slow (governor.ts).
 */
import * as THREE from 'three';
import type { Quality } from '../types';
import { FullScreen, makeTarget, projInfo, targetBytes } from './fullscreen';
import { hasGBuffer, installGBuffer } from './gbuffer';
import { adaptation, DEFAULT_GRADE, mul3, whiteBalance, type GradeParams } from './grade';
import { noisePhase } from './noise';
import { AOPass } from './passes/ao';
import { BloomPass, ExposurePass } from './passes/bloom';
import { DustPass } from './passes/dust';
import { GlassPass } from './passes/glass';
import { HalfPass } from './passes/half';
import { LightingPass } from './passes/lighting';
import { OutputPass } from './passes/output';
import { SSRPass } from './passes/ssr';
import { TAAPass, jitterAt, jitterPhases } from './passes/taa';
import { VelocityPass } from './passes/velocity';
import { VolumetricPass, type LightCone, type LightVolume } from './passes/volumetric';
import { qualityProfile, type QualityProfile } from './quality';
import { gpuDone } from './warm';
import './tonemap';

export { DEFAULT_GRADE, type GradeParams } from './grade';

export interface DynamicSun {
  light: THREE.DirectionalLight;
  /** Unit vector from the scene towards the sun. */
  toSun: THREE.Vector3;
}

/** What the game knows about this frame. Everything is optional. */
export interface FrameInfo {
  /** Objects that may move on their own (props, held prop, door panels): they get motion vectors. */
  dynamic?: readonly THREE.Object3D[];
  /** Sheets of light one looks through, with `userData.motion` (passes/velocity.ts). */
  sheets?: readonly THREE.Mesh[];
  /** Sun for the light shafts (its shadow map must cover what is on screen). */
  sun?: DynamicSun | null;
  /** Baked light volume: lights the haze (pools under lamps). */
  volume?: LightVolume | null;
  /** Lamps whose beams show in the haze. */
  cones?: readonly LightCone[];
  /** Colour of the light around the camera (linear RGB): what the eye adapts to. */
  illuminant?: readonly [number, number, number] | null;
  /** The camera jumped (teleport, respawn, level load): drop all history. Large jumps are detected anyway. */
  cut?: boolean;
  /** Return a fully converged frame: accumulates `?aa=N` (default 8) jittered sub-frames. */
  testMode?: boolean;
}

export interface PipelineStats {
  /** Estimated GPU memory of the pipeline's render targets (MB). */
  targetsMB: number;
  quality: Quality;
  scale: number;
  /** Internal resolution (temporally upsampled to `output`). */
  width: number;
  height: number;
  output: [number, number];
  /** Governor level: 0 all on · 1 no SSR · 2 + no volumetric light · 3 + cheap AO. */
  featureLevel: number;
  ao: number;
  ssr: boolean;
  volumetric: boolean;
  bloomLevels: number;
  /** Passes switched off because their shader failed on this GPU. */
  failed: string[];
}

/** Can this renderer render to half-float targets (needed for HDR)? */
export function supportsHdr(renderer: THREE.WebGLRenderer): boolean {
  const ext = renderer.extensions;
  return ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float');
}

/** Sub-frames of a test-mode render. */
function testSamples(): number {
  try {
    const n = Number(new URLSearchParams(window.location.search).get('aa'));
    if (Number.isFinite(n) && n >= 1) return Math.min(64, Math.round(n));
  } catch {
    /* no window: unit tests */
  }
  return 8;
}

const NO_CONES: readonly LightCone[] = [];
const NO_SHEETS: readonly THREE.Mesh[] = [];

const PASS_OF: Record<string, 'ssr' | 'glass' | 'volumetric' | 'dust' | 'ao' | 'velocity' | 'bloom' | 'fatal'> = {
  'sc:ssrTrace': 'ssr', 'sc:ssrResolve': 'ssr', 'sc:halfColor': 'ssr', 'sc:glass': 'glass',
  'sc:volumetric': 'volumetric', 'sc:volumetricBlur': 'volumetric', 'sc:volumetricApply': 'volumetric', 'sc:dust': 'dust',
  'sc:ao': 'ao', 'sc:aoBlur': 'ao', 'sc:velocity': 'velocity', 'sc:sheetMotion': 'velocity',
  'sc:bloomDown': 'bloom', 'sc:bloomPrefilter': 'bloom', 'sc:bloomUp': 'bloom',
  'sc:half': 'fatal', 'sc:lighting': 'fatal', 'sc:taa': 'fatal', 'sc:output': 'fatal', 'sc:exposure': 'fatal',
};

export class RenderPipeline {
  readonly quality: Quality;
  readonly profile: QualityProfile;
  /** Set when a pass that cannot be skipped failed: the caller should fall back to DirectView. */
  broken = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly fs = new FullScreen();
  private readonly depth: THREE.DepthTexture;
  private readonly main: THREE.WebGLRenderTarget;
  private readonly lit: THREE.WebGLRenderTarget;
  private readonly half: HalfPass;
  private readonly ao: AOPass | null;
  private readonly ssr: SSRPass | null;
  private readonly vol: VolumetricPass | null;
  private readonly dust: DustPass | null;
  private readonly glass: GlassPass | null;
  private readonly lighting = new LightingPass();
  private readonly velocity: VelocityPass;
  private readonly taa = new TAAPass();
  private readonly bloom: BloomPass | null;
  private readonly exposure = new ExposurePass();
  private readonly output: OutputPass;
  private readonly failed = new Set<string>();
  /** Sorts first among the transparent objects; its onBeforeRender runs the screen-space passes. */
  private readonly hook: THREE.Mesh;
  private grade: GradeParams = { ...DEFAULT_GRADE };
  /** Light the eye is adapted to (chromaticity, luminance 1) and the grade's fixed white balance. */
  private readonly adapted: [number, number, number] = [1, 1, 1];
  private balance: number[] = whiteBalance(0, 0);
  private debugView = 0;
  private outW = 1;
  private outH = 1;
  private scale = 1;
  private featureLevel = 0;
  private frame = 0;
  /** Seconds of rendered time, for drifting mist. */
  private time = 0;
  private jitterIndex = 0;
  private readonly samples = testSamples();
  /** No usable history (first frame, resize, cut). */
  private reset = true;
  /** The level's glass panes have to be looked up again. */
  private newLevel = true;
  /** Exposure must converge at once (level load), not ease. */
  private snapExposure = true;
  private checked = false;

  // per-frame state (preallocated)
  private cur: { camera: THREE.PerspectiveCamera; info: FrameInfo; blend: number; ran: boolean; useHaze: boolean } | null = null;
  private readonly jitter = new THREE.Vector2();
  private readonly phase = new THREE.Vector2();
  private readonly proj = new THREE.Vector4();
  private readonly halfMap = new THREE.Vector4();
  private readonly prevHalfMap = new THREE.Vector4();
  private readonly vp = new THREE.Matrix4();
  private readonly vpInv = new THREE.Matrix4();
  private readonly prevVP = new THREE.Matrix4();
  private readonly reproject = new THREE.Matrix4();
  private readonly viewToPrev = new THREE.Matrix4();
  private readonly savedProj = new THREE.Matrix4();
  private readonly savedProjInv = new THREE.Matrix4();
  private readonly camPos = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly sunDir = new THREE.Vector3();
  private readonly sunView = new THREE.Vector4();
  private readonly prevDir = new THREE.Vector3();
  private readonly aoFade = new THREE.Vector2(45, 90);

  constructor(renderer: THREE.WebGLRenderer, quality: Quality) {
    this.renderer = renderer;
    this.quality = quality;
    const P = (this.profile = qualityProfile(quality));
    installGBuffer(renderer);
    if (!hasGBuffer(renderer)) throw new Error('fewer than 4 draw buffers');
    const float32 = renderer.extensions.has('EXT_color_buffer_float');

    this.depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.depth.format = THREE.DepthFormat;
    const wantSsr = P.ssrSteps > 0;
    this.main = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, depthTexture: this.depth,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, count: wantSsr ? 4 : 3,
    });
    const [color, normal, spec, radiance] = this.main.textures;
    color.name = 'sc:color';
    normal.name = 'sc:normal';
    normal.minFilter = normal.magFilter = THREE.NearestFilter;
    spec.name = 'sc:spec';
    spec.type = THREE.UnsignedByteType;
    spec.minFilter = spec.magFilter = THREE.NearestFilter;
    if (radiance) {
      radiance.name = 'sc:radiance';
      radiance.minFilter = radiance.magFilter = THREE.NearestFilter;
      if (float32) {
        radiance.format = THREE.RGBFormat;
        radiance.type = THREE.UnsignedInt101111Type;
      }
    }
    this.lit = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, depthTexture: this.depth,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.lit.texture.name = 'sc:lit';

    this.half = new HalfPass(float32, wantSsr);
    this.ao = P.aoSlices > 0 ? new AOPass(P.aoSlices, P.aoSteps, P.contact) : null;
    this.ssr = wantSsr ? new SSRPass(P.ssrSteps, P.ssrRefine) : null;
    this.vol = P.volumetricSteps > 0 ? new VolumetricPass(P.volumetricSteps) : null;
    this.dust = this.vol ? new DustPass() : null;
    this.glass = wantSsr ? new GlassPass(Math.min(24, P.ssrSteps)) : null;
    this.velocity = new VelocityPass(this.depth);
    this.bloom = P.bloomLevels > 0 ? new BloomPass(P.bloomLevels) : null;
    this.output = new OutputPass({ bloom: !!this.bloom, grain: P.grain, chroma: P.chroma });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    const hookMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, colorWrite: false, fog: false });
    hookMat.name = 'sc:hook';
    this.hook = new THREE.Mesh(geo, hookMat);
    this.hook.name = 'sc:hook';
    this.hook.frustumCulled = false;
    this.hook.renderOrder = -1e9;
    this.hook.matrixAutoUpdate = false;
    this.hook.onBeforeRender = () => this.afterOpaque();

    this.watchShaderErrors();
    this.applySize();
    this.setGrade(DEFAULT_GRADE);
    this.verifyTargets();
  }

  /** Every framebuffer must be complete on this GPU, else the caller falls back to direct rendering. */
  private verifyTargets(): void {
    const r = this.renderer;
    const gl = r.getContext() as WebGL2RenderingContext;
    const prev = r.getRenderTarget();
    try {
      for (const rt of [this.main, this.lit, this.velocity.target, this.taa.output]) {
        r.setRenderTarget(rt);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`render target ${rt.texture.name} incomplete (0x${status.toString(16)})`);
      }
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** A pass whose shader does not compile here is skipped from then on instead of blackening the frame. */
  private watchShaderErrors(): void {
    this.renderer.debug.onShaderError = (gl, program, vs, fsh) => {
      const src = gl.getShaderSource(fsh) ?? '';
      const name = /#define SHADER_NAME (\S+)/.exec(src)?.[1] ?? 'unknown';
      const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fsh)].filter(Boolean).join('\n').trim();
      console.error(`[render] shader ${name} failed to compile\n${log}`);
      const what = PASS_OF[name];
      if (what === 'fatal') this.broken = true;
      else if (what) this.failed.add(what);
    };
  }

  /** Of the object that switches from opaque to transparent; it rides in the level's scene. */
  get hookMaterial(): THREE.Material { return this.hook.material as THREE.Material; }

  /**
   * Everything this level's frames are drawn with besides its own materials, including what the governor may switch to:
   * compiled ahead while the loading bar is up, no shader has to be built in the middle of play. `canvas`: what draws to the canvas
   * (another program), else what draws into render targets. The caller does not own the materials.
   */
  warmScene(info: FrameInfo, canvas: boolean): THREE.Scene {
    const list: THREE.Material[] = [];
    if (canvas) list.push(this.output.material);
    else {
      const P = this.profile;
      const G = this.grade;
      const haze = !!G.haze && G.haze.density > 0;
      const vol = !!this.vol && haze;
      const ao = !!this.ao && G.ao > 0;
      const ssr = !!this.ssr && G.ssr > 0;
      if (this.half) list.push(...this.half.materials);
      if (this.ao && ao) list.push(...this.ao.materials(P.aoSlices, P.aoSteps), ...this.ao.materials(1, 3));
      if (this.ssr && ssr) list.push(...this.ssr.materials);
      // governor levels: all on · no reflections · analytic haze
      const air = !!info.volume;
      list.push(this.lighting.material(ao, ssr, haze && !vol, air), this.lighting.material(ao, false, haze && !vol, air), this.lighting.material(ao, false, haze, air));
      if (this.vol && vol) {
        const sun = !!info.sun?.light.visible && G.shafts > 0;
        list.push(...this.vol.materials(sun, !!info.volume, (info.cones?.length ?? 0) > 0, !!G.mist && G.mist.density > 0));
      }
      if (this.dust && info.sun?.light.visible && G.dust > 0) list.push(this.dust.material(!!info.volume));
      if (this.glass && ssr) list.push(this.glass.material);
      for (const m of info.sheets ?? NO_SHEETS) list.push(m.userData.motion as THREE.Material);
      list.push(this.velocity.material, this.taa.material, this.exposure.material);
      if (this.bloom) list.push(...this.bloom.materials);
    }
    const scene = new THREE.Scene();
    // what moves has normals, and three builds another program for that
    const solid = this.hook.geometry.clone();
    solid.setAttribute('normal', solid.getAttribute('position'));
    for (const m of new Set(list)) scene.add(new THREE.Mesh(m === this.velocity.material || m.name === 'sc:sheetMotion' ? solid : this.hook.geometry, m));
    return scene;
  }

  // ───────────────────────────── configuration ─────────────────────────────

  /** Debug output: 0 final · 1 AO · 2 bloom · 3 normals · 4 SSR · 5 light shafts · 6 motion · 7 roughness · 8 indirect share. */
  setDebugView(view: number): void {
    this.debugView = view | 0;
  }

  /** Apply a preset's look. Called on every level load: history and exposure start fresh. */
  setGrade(g: GradeParams): void {
    this.grade = { ...DEFAULT_GRADE, ...g };
    const G = this.grade;
    this.output.configure(G, 0);
    this.balance = whiteBalance(G.temperature, G.tint);
    this.bloom?.configure(G.bloomThreshold, G.bloomKnee, G.bloomScatter, G.halation, G.exposure);
    this.exposure.configure({ key: G.autoKey, maxEv: G.autoMaxEv, strength: G.autoStrength });
    this.ssr?.configure({ roughFade: [G.ssrRoughness[0], G.ssrRoughness[1]], maxDist: G.ssrDistance, thickness: 0.1, exposure: G.exposure });
    this.reset = true;
    this.newLevel = true;
    this.snapExposure = true;
  }

  /** Meshes of the running level were replaced (signs in another language): look its panes up again. */
  meshesChanged(): void {
    this.newLevel = true;
  }

  /** Output (canvas drawing-buffer) size in device pixels. */
  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.outW && h === this.outH) return;
    this.outW = w;
    this.outH = h;
    this.reset = true;
    this.applySize();
  }

  /** Internal render scale (dynamic resolution), clamped to [0.35, 1]. History survives the change. */
  setScale(scale: number): void {
    const s = THREE.MathUtils.clamp(scale, 0.35, 1);
    if (Math.abs(s - this.scale) < 1e-3) return;
    this.scale = s;
    this.applySize();
  }

  getScale(): number {
    return this.scale;
  }

  /** Governor level: 0 all on · 1 no SSR · 2 + no volumetric light · 3 + cheap AO. */
  setFeatureLevel(level: number): void {
    if (level === this.featureLevel) return;
    this.featureLevel = level;
    this.ao?.setQuality(level >= 3 ? 1 : this.profile.aoSlices, level >= 3 ? 3 : this.profile.aoSteps);
  }

  private get useAO(): boolean { return !!this.ao && this.grade.ao > 0 && !this.failed.has('ao'); }
  private get useSSR(): boolean { return !!this.ssr && this.grade.ssr > 0 && this.featureLevel < 1 && !this.failed.has('ssr'); }
  private get useVolumetric(): boolean { return !!this.vol && !!this.grade.haze && this.featureLevel < 2 && !this.failed.has('volumetric'); }

  private applySize(): void {
    const w = Math.max(2, Math.round(this.outW * this.scale));
    const h = Math.max(2, Math.round(this.outH * this.scale));
    this.main.setSize(w, h);
    this.lit.setSize(w, h);
    this.velocity.setSize(w, h);
    this.half.setSize(w, h);
    this.ao?.setSize(this.half.width, this.half.height);
    this.ssr?.setSize(this.half.width, this.half.height);
    this.vol?.setSize(this.half.width, this.half.height);
    this.taa.setSize(this.outW, this.outH);
    this.bloom?.setSize(this.outW, this.outH);
    this.ssrHistory = false;
  }
  /** Were reflections traced in the last frame, at the current size? Else what they left is from another time and place. */
  private ssrHistory = false;

  // ───────────────────────────── frame ─────────────────────────────

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt = 0, info: FrameInfo = {}): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    r.info.autoReset = false;
    if (camera.parent === null) camera.updateMatrixWorld();
    this.time = (this.time + Math.min(dt, 0.1)) % 4000;
    this.detectCut(camera, dt, !!info.cut);

    if (info.testMode) {
      const shadows = r.shadowMap.autoUpdate;
      for (let i = 0; i < this.samples; i++) {
        r.info.reset(); // counters describe one sub-frame
        this.reset = i === 0;
        this.frame = i; // same noise for every call: screenshots are reproducible
        jitterAt(i, this.samples, this.jitter);
        this.renderScene(scene, camera, info, true);
        r.shadowMap.autoUpdate = false; // nothing moves between sub-frames
      }
      r.shadowMap.autoUpdate = shadows;
      this.snapExposure = true;
    } else {
      r.info.reset();
      const n = jitterPhases(this.scale);
      jitterAt(this.jitterIndex++ % n, n, this.jitter);
      this.renderScene(scene, camera, info, false);
    }
    this.adapt(info.illuminant ?? null, this.snapExposure ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 1.4));
    this.finish(dt);
    this.reset = false;
    r.setRenderTarget(prevTarget);

    if (!this.checked) {
      // The very first frame is checked: an unexpected GL error means "do not trust this path". The answer has to wait for all the GPU
      // still has to do, seconds after a load on a cold start: ask when it is done, unless the caller wants this very frame.
      this.checked = true;
      const gl = r.getContext() as WebGL2RenderingContext;
      if (info.testMode) this.checkErrors(gl);
      else void gpuDone(gl, 60000).then(() => this.checkErrors(gl));
    }
  }

  private checkErrors(gl: WebGL2RenderingContext): void {
    const err = gl.getError();
    if (err === gl.NO_ERROR || err === gl.CONTEXT_LOST_WEBGL) return;
    console.warn(`[render] GL error 0x${err.toString(16)} in the first frame`);
    if (err === gl.INVALID_FRAMEBUFFER_OPERATION) this.broken = true;
  }

  private detectCut(camera: THREE.PerspectiveCamera, dt: number, cut: boolean): void {
    this.camPos.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(this.camDir);
    // faster than anything the player can do: falling tops out below 60 m/s
    const far = Math.max(1.2, 70 * Math.max(dt, 1 / 60));
    if (cut || this.camPos.distanceTo(this.prevPos) > far) {
      this.reset = true;
      this.snapExposure = true;
    } else if (this.camDir.dot(this.prevDir) < 0.2) {
      this.reset = true;
    }
    this.prevPos.copy(this.camPos);
    this.prevDir.copy(this.camDir);
  }

  /** One jittered frame up to and including the temporal resolve. */
  private renderScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, info: FrameInfo, accumulate: boolean): void {
    const r = this.renderer;
    const w = this.main.width;
    const h = this.main.height;
    this.frame++;
    noisePhase(this.frame, this.phase);

    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.reset) this.prevVP.copy(this.vp);
    this.vpInv.copy(this.vp).invert();
    this.reproject.multiplyMatrices(this.prevVP, this.vpInv);
    this.viewToPrev.multiplyMatrices(this.prevVP, camera.matrixWorld);

    // sub-pixel offset: texel i of this frame shows the scene at i + jitter
    this.savedProj.copy(camera.projectionMatrix);
    this.savedProjInv.copy(camera.projectionMatrixInverse);
    camera.projectionMatrix.elements[8] += (2 * this.jitter.x) / w;
    camera.projectionMatrix.elements[9] += (2 * this.jitter.y) / h;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    projInfo(camera.projectionMatrix, this.proj);

    const useVol = this.useVolumetric;
    const cur = (this.cur = { camera, info, blend: accumulate || this.reset || !this.ssrHistory ? 1 : 0.09, ran: false, useHaze: !useVol });
    this.syncFog(scene);
    const auto = r.autoClear;
    r.autoClear = true;
    scene.add(this.hook);
    try {
      r.setRenderTarget(this.main);
      r.render(scene, camera);
      if (!cur.ran) this.afterOpaque(); // nothing transparent was drawn (override material, empty scene)
    } finally {
      scene.remove(this.hook);
      this.cur = null;
      r.autoClear = auto;
    }

    if (this.glass && this.useSSR && this.half.color && !this.failed.has('glass')) {
      if (this.newLevel || accumulate) this.glass.collect(scene);
      this.newLevel = false;
      this.glass.render(r, camera, this.lit, {
        z: this.half.z, color: this.main.textures[0], halfW: this.half.width, halfH: this.half.height, fullW: w, fullH: h,
        near: camera.near, exposure: this.grade.exposure, strength: Math.min(1, this.grade.ssr), maxDist: this.grade.ssrDistance,
      });
    }

    // motion of things that move on their own; uses the jittered camera for its depth test
    if (!accumulate && info.dynamic && !this.failed.has('velocity')) {
      this.velocity.render(r, camera, info.dynamic, info.sheets ?? NO_SHEETS, this.vp, this.prevVP, this.reset);
    } else {
      this.velocity.active = false;
    }

    if (useVol && this.vol && this.grade.haze) {
      this.vol.render(r, this.fs, this.lit, {
        z: this.half.z, gNormal: this.main.textures[1], proj: this.proj, halfMap: this.halfMap, camWorld: camera.matrixWorld, phase: this.phase,
        haze: this.grade.haze, settings: { sun: this.grade.shafts, anisotropy: this.grade.shaftAnisotropy, ambient: this.grade.volumeGlow },
        sun: info.sun ?? null, volume: info.volume ?? null, cones: info.cones ?? NO_CONES, mist: this.grade.mist, time: accumulate ? 0 : this.time,
      });
    }

    if (useVol && this.dust && info.sun?.light.visible && this.grade.dust > 0 && !this.failed.has('dust')) {
      this.dust.render(r, camera, this.lit, { sun: info.sun, volume: info.volume ?? null, strength: this.grade.dust, time: accumulate ? 0 : this.time, height: h });
    }

    camera.projectionMatrix.copy(this.savedProj);
    camera.projectionMatrixInverse.copy(this.savedProjInv);

    this.taa.render(r, this.fs, {
      current: this.lit, depth: this.depth, normal: this.main.textures[1],
      velocity: this.velocity.active ? this.velocity.target.texture : null,
      near: camera.near, far: camera.far,
      reproject: this.reproject, jitter: this.jitter, exposure: this.grade.exposure,
      reset: this.reset, accumulate,
    });

    this.prevVP.copy(this.vp);
    this.prevHalfMap.copy(this.halfMap);
    this.ssrHistory = this.useSSR; // its last picture is from the frame before, and so is the half-res depth it is compared with
  }

  /** Runs between the opaque and the transparent objects of renderer.render(). */
  private afterOpaque(): void {
    const cur = this.cur;
    if (!cur || cur.ran) return;
    cur.ran = true;
    const r = this.renderer;
    const { camera } = cur;
    const w = this.main.width;
    const h = this.main.height;
    const useAO = this.useAO;
    const useSSR = this.useSSR;
    const needHalf = useAO || useSSR || this.useVolumetric;
    if (needHalf) {
      this.half.render(r, this.fs, this.main, camera.near, camera.far, this.frame, useSSR);
      this.half.uvMap(w, h, this.halfMap);
    }
    if (useAO && this.ao) {
      this.ao.configure({ radius: this.grade.aoRadius, power: this.grade.aoPower, thin: this.grade.aoThin }, this.aoFade);
      const sun = cur.info.sun;
      if (sun && sun.light.visible && this.profile.contact && this.featureLevel < 3) {
        this.sunDir.copy(sun.toSun).transformDirection(camera.matrixWorldInverse);
        this.sunView.set(this.sunDir.x, this.sunDir.y, this.sunDir.z, 0.12);
      } else this.sunView.set(0, 1, 0, 0);
      this.ao.render(r, this.fs, this.half.z, this.half.n, this.proj, this.halfMap, camera.projectionMatrix, this.phase, this.sunView, w, h);
    }
    if (useSSR && this.ssr && this.half.color) {
      this.ssr.render(r, this.fs, {
        z: this.half.z, n: this.half.n, prevZ: this.half.prevZ, prevN: this.half.prevN, halfColor: this.half.color.texture, color: this.main.textures[0],
        proj: this.proj, halfMap: this.halfMap, prevHalfMap: this.prevHalfMap, projection: camera.projectionMatrix, viewToPrev: this.viewToPrev,
        near: camera.near, far: camera.far, phase: this.phase, blend: cur.blend, fullW: w, fullH: h,
      });
    }
    this.lighting.render(r, this.fs, this.lit, {
      main: this.main, z: needHalf ? this.half.z : null, n: needHalf ? this.half.n : null,
      ao: useAO && this.ao ? this.ao.texture : null, ssr: useSSR && this.ssr ? this.ssr.texture : null,
      proj: this.proj, halfMap: this.halfMap, halfW: this.half.width, halfH: this.half.height, camWorld: camera.matrixWorld,
      haze: cur.useHaze ? this.grade.haze : null, volume: cur.info.volume ?? null, volumeGain: this.grade.volumeGlow, aoStrength: this.grade.ao, ssrStrength: Math.min(1, this.grade.ssr), ssrRoughest: this.ssr?.roughest ?? 0,
    });
    // the lit target stays bound: the transparent objects that follow blend onto it
  }

  /** Follow the colour of the light around the camera. */
  private adapt(light: readonly [number, number, number] | null, blend: number): void {
    const A = this.adapted;
    const y = light ? 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2] : 1;
    for (let k = 0; k < 3; k++) A[k] += ((light && y > 1e-5 ? light[k] / y : 1) - A[k]) * blend;
  }

  /** Everything after the temporal resolve. */
  private finish(dt: number): void {
    const r = this.renderer;
    const frame = this.taa.output;
    const bloomOn = this.bloom && !this.failed.has('bloom');
    if (bloomOn && this.bloom) {
      this.bloom.render(r, this.fs, frame);
      // eyes adapt in about a second; snap on cuts and in test mode
      this.exposure.render(r, this.fs, this.bloom.meter, this.snapExposure ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 2.2));
      this.snapExposure = false;
    }
    this.output.render(r, this.fs, { frame: frame.texture, bloom: this.bloom ? this.bloom.texture : null, exposure: this.exposure.texture, base: this.bloom?.base ?? null, white: mul3(this.balance, adaptation(this.adapted, this.grade.adapt)), width: this.outW, height: this.outH, phase: this.phase });
    if (this.debugView > 0) this.drawDebug();
  }

  /** AO must not show through the scene's distance fog. */
  private syncFog(scene: THREE.Scene): void {
    const f = scene.fog as THREE.Fog | null;
    if (f && f.isFog) this.aoFade.set(f.near + (f.far - f.near) * 0.1, f.near + (f.far - f.near) * 0.5);
    else this.aoFade.set(45, 90);
  }

  // ───────────────────────────── debug ─────────────────────────────

  private debugMat: THREE.ShaderMaterial | null = null;

  private drawDebug(): void {
    this.debugMat ??= debugMaterial();
    const m = this.debugMat;
    const v = this.debugView;
    const tex = v === 1 ? this.ao?.texture : v === 2 ? this.bloom?.texture : v === 3 || v === 7 ? this.main.textures[1]
      : v === 4 ? this.ssr?.texture : v === 5 ? this.vol?.texture : v === 6 ? this.velocity.target.texture : this.main.textures[2];
    if (!tex) return;
    m.uniforms.tSrc.value = tex;
    m.uniforms.uView.value = v;
    this.fs.draw(this.renderer, m, null);
  }

  /** Debug: linear HDR colour of the last frame at canvas pixel (x, y from top-left). */
  readHdr(x: number, y: number): [number, number, number] {
    const rt = this.taa.output;
    const buf = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(rt, Math.floor(x), rt.height - 1 - Math.floor(y), 1, 1, buf);
    const [r, g, b] = [0, 1, 2].map((k) => THREE.DataUtils.fromHalfFloat(buf[k]));
    const k = 1 / (Math.max(1 - 0.2126 * r - 0.7152 * g - 0.0722 * b, 0.0025) * this.grade.exposure);
    return [r, g, b].map((v) => Math.round(v * k * 1000) / 1000) as [number, number, number];
  }

  /** Debug: current automatic exposure correction in stops (a readback: never call this per frame). */
  readExposure(): number {
    const buf = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(this.exposure.target, 0, 0, 1, 1, buf);
    return THREE.DataUtils.fromHalfFloat(buf[0]);
  }

  stats(): PipelineStats {
    const depthB = this.main.width * this.main.height * 4;
    const bytes = targetBytes(this.main) + depthB + targetBytes(this.lit) + targetBytes(this.velocity.target) + this.half.bytes()
      + (this.ao?.bytes() ?? 0) + (this.ssr?.bytes() ?? 0) + (this.vol?.bytes() ?? 0) + this.taa.bytes() + (this.bloom?.bytes() ?? 0);
    return {
      targetsMB: Math.round((bytes / (1024 * 1024)) * 10) / 10,
      quality: this.quality,
      scale: this.scale,
      width: this.main.width,
      height: this.main.height,
      output: [this.outW, this.outH],
      featureLevel: this.featureLevel,
      ao: this.useAO && this.ao ? this.ao.samples : 0,
      ssr: this.useSSR,
      volumetric: this.useVolumetric,
      bloomLevels: this.bloom ? this.bloom.mips.length : 0,
      failed: [...this.failed],
    };
  }

  dispose(): void {
    this.renderer.info.autoReset = true;
    this.renderer.debug.onShaderError = null;
    this.depth.dispose();
    this.main.dispose();
    this.lit.dispose();
    this.half.dispose();
    this.ao?.dispose();
    this.ssr?.dispose();
    this.vol?.dispose();
    this.dust?.dispose();
    this.glass?.dispose();
    this.lighting.dispose();
    this.velocity.dispose();
    this.taa.dispose();
    this.bloom?.dispose();
    this.exposure.dispose();
    this.output.dispose();
    this.debugMat?.dispose();
    this.hook.geometry.dispose();
    (this.hook.material as THREE.Material).dispose();
    this.fs.dispose();
  }
}

function debugMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'sc:debug',
    glslVersion: THREE.GLSL3,
    uniforms: { tSrc: { value: null }, uView: { value: 0 } },
    vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      layout(location = 0) out highp vec4 oColor;
      in vec2 vUv;
      uniform highp sampler2D tSrc;
      uniform int uView;
      void main() {
        vec4 c = textureLod(tSrc, vUv, 0.0);
        vec3 o = c.rgb;
        if (uView == 1) o = c.rrr;
        else if (uView == 3) o = c.z < 0.0 ? vec3(0.0) : vec3(c.xy * 0.5 + 0.5, 1.0 - abs(c.x) - abs(c.y) > 0.0 ? 1.0 : 0.3);
        else if (uView == 4) o = pow(c.rgb, vec3(1.0 / 2.2));
        else if (uView == 5) o = pow(c.rgb * 4.0, vec3(1.0 / 2.2));
        else if (uView == 6) o = c.x > 4.0 ? vec3(0.1) : vec3(0.5 + c.xy * 20.0, 0.5);
        else if (uView == 7) o = c.z < 0.0 ? vec3(0.4, 0.0, 0.4) : vec3(c.z);
        else if (uView == 8) o = c.aaa;
        else if (uView == 9) o = c.rgb;
        oColor = vec4(o, 1.0);
      }`,
    blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
  });
}
