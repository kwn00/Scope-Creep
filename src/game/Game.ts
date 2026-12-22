/**
 * Game runtime: renderer, camera, fixed-step simulation loop and level lifecycle.
 *
 * Per fixed step (FIXED_DT, accumulator, ≤ MAX_STEPS_PER_FRAME):
 *   input → player → grab actions + held placement → world.step() → overlap fix-up →
 *   elements (producers → doors → triggers) → respawns → completion/timer.
 * Every RAF: mouse look → interpolated camera → props / held prop / element visuals → render.
 */
import * as THREE from 'three';
import { CONFIG } from '../config';
import { releaseTextures, setArtQuality, setArtTier, setDecorQuality, setTextureLodBias, setupEnvironment, type EnvironmentHandle } from '../art';
import { initLoaders, prepareLevelAssets } from '../assets';
import type { AudioEngine, CrosshairState, LevelDef, Quality, Settings, Txt, UIController, Vec3 } from '../types';
import { RAPIER } from './physics';
import { Input, type Actions, type MoveInput } from './input';
import { Player } from './player';
import { PropSystem } from './props';
import { GrabSystem, type GrabResult } from './grab';
import { buildStaticWorld, type StaticWorld } from './staticWorld';
import { createElement, DoorElement, Phase, SignalBus, type ElementCtx, type GameElement } from './elements';
import { DEG, DisposeBin, clamp, forwardFromYawPitch } from './util';
import { buildExterior, type ExteriorHandle } from '../art/exterior';
import { buildDetail, type DetailHandle } from './detail';
import { LevelLighting } from '../lighting/level';
import { lodReady } from '../render/chunks';
import { QualityGovernor, RenderPipeline, installGBuffer, qualityProfile, renderDirect, supportsHdr, type FrameInfo, type GradeParams, type PipelineStats } from '../render';

export type GameMode = 'idle' | 'attract' | 'playing' | 'paused' | 'complete';

export interface GameEvents {
  /** Player reached the exit. */
  onComplete?(timeMs: number): void;
  /** Pointer lock acquired / lost. */
  onLockChange?(locked: boolean): void;
  /** R pressed while playing. */
  onRestartKey?(): void;
  /** Esc without pointer lock, or window blur, while playing. */
  onPauseRequest?(): void;
}

export interface GameOptions {
  settings: Settings;
  ui: UIController;
  audio: AudioEngine;
  testMode: boolean;
}

const MSG_RESPAWN: Txt = { en: 'HR walked you back to the start. Mind the gap.', ko: '인사팀이 처음 자리로 데려다줬어요. 발밑 조심하세요.' };

/**
 * World materials follow the tier; the shape of everything in a level does not (always 'high'): the baked
 * light is stored per vertex and per surface, so every tier shows the same geometry.
 */
function selectTier(q: Quality): void {
  setArtTier(q);
  setArtQuality('high');
  setDecorQuality('high');
}

interface LevelRuntime {
  def: LevelDef;
  world: RAPIER.World;
  root: THREE.Group;
  bin: DisposeBin;
  stat: StaticWorld;
  props: PropSystem;
  player: Player;
  grab: GrabSystem;
  signals: SignalBus;
  elements: GameElement[];
  doors: DoorElement[];
  env: EnvironmentHandle;
  exterior: ExteriorHandle;
  detail: DetailHandle;
  lighting: LevelLighting;
  killY: number;
}

export class Game {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly input: Input;
  renderer: THREE.WebGLRenderer;
  events: GameEvents = {};
  mode: GameMode = 'idle';
  /** When false the simulation only advances through debug calls (test mode). */
  realtime: boolean;
  /**
   * While an opaque UI screen (title, level select, ending) covers the canvas there is nothing to
   * see: skip simulation and rendering entirely (the canvas keeps its last frame).
   */
  suspended = false;

  /** Level timer (seconds of simulated play). */
  time = 0;
  timerRunning = false;
  complete = false;
  /** Fixed steps since load. */
  steps = 0;

  private readonly container: HTMLElement;
  private readonly ui: UIController;
  private readonly audio: AudioEngine;
  private readonly testMode: boolean;
  private settings: Settings;
  private rt: LevelRuntime | null = null;

  private acc = 0;
  private last = 0;
  private renderClock = 0;
  private attractClock = 0;
  private dirty = true;
  private frameCount = 0;
  private crosshair: CrosshairState | null = null;
  private running = false;
  private rafId = 0;
  private resizeObs: ResizeObserver | null = null;
  /** HDR post pipeline (null on 'low' or without half-float render targets). */
  private pipeline: RenderPipeline | null = null;
  private readonly dynres = new QualityGovernor(0.6);
  /** What the pipeline needs to know about a frame (reused every frame). */
  private readonly frameInfo: FrameInfo = {};
  private readonly dynamic: THREE.Object3D[] = [];
  /** Door panels of the runtime they were collected from. */
  private movers: { rt: LevelRuntime; list: THREE.Object3D[] } | null = null;
  private readonly toSun = new THREE.Vector3();
  private frameSun: FrameInfo['sun'] = null;
  /** devicePixelRatio cap of the current tier (dynamic resolution scales below it on 'low'). */
  private basePixelRatio = 1;
  private cssW = 1;
  private cssH = 1;

  // scratch
  private readonly look = { yaw: 0, pitch: 0 };
  private readonly move: MoveInput = { forward: 0, right: 0, jump: false };
  private readonly acts: Actions = { grab: false, jump: false, rotate: 0 };
  private readonly eye = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly rEye = new THREE.Vector3();
  private readonly rDir = new THREE.Vector3();
  private static readonly NO_MOVE: MoveInput = Object.freeze({ forward: 0, right: 0, jump: false }) as MoveInput;

  constructor(container: HTMLElement, opts: GameOptions) {
    this.container = container;
    this.ui = opts.ui;
    this.audio = opts.audio;
    this.testMode = opts.testMode;
    this.settings = opts.settings;
    this.realtime = !opts.testMode;
    // the exporter of the light bake wants the plain meshes, screenshots want the same picture every time
    if (opts.testMode) LevelLighting.pieces = new URLSearchParams(window.location.search).has('bake') ? 'off' : 'sync';

    this.camera = new THREE.PerspectiveCamera(opts.settings.fov, 16 / 9, 0.03, 400);
    this.camera.rotation.order = 'YXZ';
    selectTier(opts.settings.quality);
    this.renderer = this.createRenderer(opts.settings.quality);
    initLoaders(this.renderer);
    container.appendChild(this.renderer.domElement);
    this.buildPipeline();

    this.input = new Input(container);
    this.input.sensitivity = opts.settings.sensitivity;
    this.input.invertY = opts.settings.invertY;
    this.input.onLockChange = (locked) => this.events.onLockChange?.(locked);
    this.input.onRestart = () => { if (this.mode === 'playing') this.events.onRestartKey?.(); };
    this.input.onPauseRequest = () => { if (this.mode === 'playing') this.events.onPauseRequest?.(); };
    this.input.onFirstInput = () => { if (this.mode === 'playing' && !this.complete) this.timerRunning = true; };

    this.resize();
    // Render diagnostics for debugging (dynamic-resolution scale, tier, pipeline sizes). Harmless.
    const stats = () => this.renderDebug();
    (window as unknown as { __scopeRender?: unknown }).__scopeRender = {
      stats,
      get scale(): number { return stats().scale; },
    };
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(container);
    } else {
      window.addEventListener('resize', () => this.resize());
    }
  }

  /**
   * The canvas never multisamples: 'low' renders directly without AA (cheapest, as before) and the
   * other tiers anti-alias inside the HDR pipeline (MSAA target or FXAA). So quality changes never
   * need a new GL context — see applyQuality().
   */
  private createRenderer(quality: Quality): THREE.WebGLRenderer {
    const r = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      preserveDrawingBuffer: this.testMode,
    });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was folded into PCF in r18x
    r.localClippingEnabled = true;
    this.basePixelRatio = this.pixelRatioFor(quality);
    r.setPixelRatio(this.basePixelRatio);
    const c = r.domElement;
    c.style.display = 'block';
    c.style.width = '100%';
    c.style.height = '100%';
    c.style.outline = 'none';
    return r;
  }

  /**
   * Pixel ratio for a tier: devicePixelRatio capped by the tier, and by its pixel budget so a
   * high-DPI / 4K screen can't multiply the cost (and the MSAA HDR memory) beyond what the tier allows.
   */
  private pixelRatioFor(q: Quality): number {
    const P = qualityProfile(q);
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const budget = Math.sqrt(P.maxPixels / (w * h));
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, P.maxPixelRatio, budget));
  }

  /** (Re)create the post pipeline for the current quality ('low' / no HDR support ⇒ none). */
  private buildPipeline(): void {
    this.pipeline?.dispose();
    this.pipeline = null;
    const q = this.settings.quality;
    const profile = qualityProfile(q);
    installGBuffer(this.renderer); // every tier, before the first shader compiles: programs survive tier switches
    if (profile.post && supportsHdr(this.renderer)) {
      try {
        this.pipeline = new RenderPipeline(this.renderer, q);
        if (this.rt) this.pipeline.setGrade(this.rt.env.grade);
      } catch (err) {
        console.warn('[render] post pipeline unavailable, rendering directly', err);
        this.pipeline = null;
      }
    }
    // the temporal resolve sees every texel over a few frames: sample sharper mips than a single frame could
    setTextureLodBias(this.pipeline ? -0.5 : 0);
    this.dynres.reset();
  }

  /** Fit canvas, camera and render targets to the window and to the renderer's pixel ratio. */
  resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.cssW = w;
    this.cssH = h;
    const pr = this.pixelRatioFor(this.settings.quality);
    if (Math.abs(pr - this.basePixelRatio) > 1e-3) {
      this.basePixelRatio = pr;
      this.renderer.setPixelRatio(pr * (this.pipeline ? 1 : this.dynres.scale));
    }
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.resizePipeline();
    this.dirty = true;
  }

  private resizePipeline(): void {
    if (!this.pipeline) return;
    const pr = this.renderer.getPixelRatio();
    this.pipeline.setSize(Math.floor(this.cssW * pr), Math.floor(this.cssH * pr));
  }

  /** Apply a dynamic-resolution scale: pipeline tiers scale their internal targets, 'low' its pixels. */
  private applyRenderScale(scale: number): void {
    if (this.pipeline) {
      this.pipeline.setScale(scale);
      this.pipeline.setFeatureLevel(this.dynres.featureLevel);
    } else {
      const pr = this.basePixelRatio * scale;
      if (Math.abs(this.renderer.getPixelRatio() - pr) > 1e-3) {
        this.renderer.setPixelRatio(pr);
        this.renderer.setSize(this.cssW, this.cssH, false);
      }
    }
  }

  /** Current internal render scale (dynamic resolution; 1 = full). */
  get renderScale(): number {
    return this.dynres.scale;
  }

  /** Render diagnostics for probes / debugging. */
  renderDebug(): { quality: Quality; scale: number; frameMs: number; pixelRatio: number; pipeline: PipelineStats | null; lighting: LevelLighting['stats'] | null; calls: number; triangles: number } {
    return {
      quality: this.settings.quality,
      scale: this.dynres.scale,
      frameMs: Math.round(this.dynres.frameMs * 10) / 10,
      pixelRatio: this.renderer.getPixelRatio(),
      pipeline: this.pipeline ? this.pipeline.stats() : null,
      lighting: this.rt?.lighting.stats ?? null,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  /** Debug: linear HDR scene colour at a canvas pixel (pipeline tiers only). */
  debugReadHdr(x: number, y: number): [number, number, number] | null {
    return this.pipeline ? this.pipeline.readHdr(x, y) : null;
  }

  /** Debug: override parts of the current preset's pipeline look (tuning aid). */
  debugGrade(partial: Partial<GradeParams>): void {
    if (this.rt && this.pipeline) this.pipeline.setGrade({ ...this.rt.env.grade, ...partial });
    this.dirty = true;
  }

  /** Debug: show a pipeline buffer (0 final, 1 AO, 2 bloom). */
  setRenderDebugView(view: number): void {
    this.pipeline?.setDebugView(view);
    this.dirty = true;
  }

  /** Lights, exterior, shadow map and reflection probes for the current level and tier. */
  private lightLevel(): void {
    const rt = this.rt;
    if (!rt) return;
    const q = this.settings.quality;
    const { def, lighting, stat } = rt;
    const preset = def.lighting ?? 'office';
    rt.env = setupEnvironment(this.scene, this.renderer, preset, q, {
      lighting: lighting.lighting,
      bakeStats: lighting.header?.stats ?? null,
      exposure: def.visual?.exposure,
      volumetric: def.visual?.volumetric,
      grade: def.visual?.grade,
      bounds: stat.bounds,
    });
    rt.exterior = buildExterior(this.scene, this.renderer, preset, stat.bounds, q);
    rt.env.matchExterior();
    lighting.start(rt.env.sun, rt.props.list);
    this.pipeline?.setGrade(rt.env.grade);
  }

  /** Pictures of the finished level for its reflections (and, without a bake, for its fill light). */
  private captureLevel(): void {
    const rt = this.rt;
    if (!rt) return;
    rt.lighting.capture();
    const s = rt.def.spawn.pos;
    rt.env.captureProbe(new THREE.Vector3(s[0], s[1] + CONFIG.EYE_HEIGHT, s[2]), rt.props.list.map((p) => p.mesh));
  }

  /** Compile the level's shaders in parallel where the browser can; resolves when they are ready. */
  private async precompile(): Promise<void> {
    const r = this.renderer;
    if (!r.extensions.has('KHR_parallel_shader_compile')) return; // compiling ahead would only block here
    const jobs: Promise<unknown>[] = [];
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    try {
      // programs differ between render targets (linear) and the canvas (tone-mapped, 'low' only)
      r.setRenderTarget(target);
      jobs.push(r.compileAsync(this.scene, this.camera));
      r.setRenderTarget(null);
      if (!this.pipeline) {
        r.toneMapping = THREE.CustomToneMapping;
        jobs.push(r.compileAsync(this.scene, this.camera));
      }
      await Promise.race([Promise.all(jobs), new Promise((res) => setTimeout(res, 30000))]);
    } catch (err) {
      console.warn('[render] shader warm-up failed', err);
    } finally {
      r.setRenderTarget(null);
      target.dispose();
    }
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(frame);
      this.frame(now);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  get level(): LevelDef | null {
    return this.rt?.def ?? null;
  }

  get runtime(): Readonly<LevelRuntime> | null {
    return this.rt;
  }

  /** Download and decode what a level needs (textures, models, baked light). Never rejects. */
  async prepare(def: LevelDef, onProgress?: (f: number) => void): Promise<void> {
    // modules report when they are done, the loading manager after every file: together the bar moves evenly
    let modules = 0;
    let files = 0;
    let base = -1;
    let shown = 0;
    const report = (): void => {
      const f = Math.min(1, 0.45 * modules + 0.55 * Math.max(files, modules * modules));
      if (f > shown) onProgress?.((shown = f));
    };
    const manager = THREE.DefaultLoadingManager;
    const before = manager.onProgress;
    if (onProgress) manager.onProgress = (url, done, total) => {
      before?.(url, done, total);
      if (base < 0) base = done - 1;
      files = (done - base) / Math.max(1, total - base);
      report();
    };
    try {
      await prepareLevelAssets(def, this.settings.quality, (f) => { modules = f; report(); });
    } finally {
      if (onProgress) manager.onProgress = before;
    }
    if (this.testMode) await lodReady();
  }

  /**
   * Build a level from its definition. Leaves the game in 'attract' mode (not yet playing). Call
   * `await prepare(def)` first: whatever is not in memory by now falls back to its procedural version.
   * Synchronous: right for a restart. The first load of a level is smoother with loadAsync().
   */
  load(def: LevelDef): void {
    this.build(def);
    this.captureLevel();
    releaseTextures(def.id);
  }

  /** Like load(), but shaders compile in the background before anything is drawn. False: superseded. */
  async loadAsync(def: LevelDef): Promise<boolean> {
    this.build(def);
    const rt = this.rt;
    this.warming++;
    try {
      await this.precompile();
    } finally {
      this.warming--;
    }
    if (this.rt !== rt) return false;
    this.captureLevel();
    releaseTextures(def.id); // the previous level is gone: its textures leave the GPU (they stay in memory)
    this.calibrate();
    return true;
  }

  /** Tier (and canvas size) that has been measured on this machine. */
  private calibrated = '';

  /**
   * Time a few real frames behind the loading bar and start the governor from there: a machine that cannot hold
   * the tier begins at a lower resolution instead of stuttering its way down. Once per tier and window size.
   */
  private calibrate(): void {
    const key = `${this.settings.quality}|${this.cssW}x${this.cssH}`;
    if (this.testMode || this.calibrated === key || !this.rt || !qualityProfile(this.settings.quality).dynamicRes) return;
    this.calibrated = key;
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const times: number[] = [];
    const t0 = performance.now();
    // reading a pixel back waits for the GPU; the first frames still upload textures and compile
    for (let i = 0; i < 12 && (i < 3 || performance.now() - t0 < 400); i++) {
      const t = performance.now();
      this.renderFrame(1 / 60);
      this.renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      times.push(performance.now() - t);
    }
    const steady = times.slice(Math.min(3, times.length - 1)).sort((a, b) => a - b);
    this.dynres.prime(steady[steady.length >> 1]);
    this.applyRenderScale(this.dynres.scale);
  }

  /** A level whose files are fetched during play, once things are calm (the next one). */
  private upcoming: LevelDef | null = null;
  private calmMs = 0;

  preloadWhilePlaying(def: LevelDef | null): void {
    this.upcoming = def;
    this.calmMs = 0;
  }

  /** > 0 while shaders compile: nothing is drawn. */
  private warming = 0;

  private build(def: LevelDef): void {
    this.unload();
    selectTier(this.settings.quality);
    const world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
    world.timestep = CONFIG.FIXED_DT;
    world.numSolverIterations = 8;
    const root = new THREE.Group();
    root.name = `level:${def.id}`;
    this.scene.add(root);
    const bin = new DisposeBin();
    const stat = buildStaticWorld(world, def);
    root.add(stat.group);
    const props = new PropSystem(world, root, this.audio);
    const player = new Player(world, props, this.audio);
    const [sx, sy, sz] = def.spawn.pos;
    player.teleport(sx, sy, sz, def.spawn.yaw * DEG, (def.spawn.pitch ?? 0) * DEG);
    const grab = new GrabSystem(world, props, player, { ui: this.ui, audio: this.audio });
    const signals = new SignalBus();
    for (const p of def.props) props.add(p);

    const rtPartial = { def, world, root, bin, stat, props, player, grab, signals } as LevelRuntime;
    const ctx: ElementCtx = {
      world, root, signals, player, props, grab, bin,
      ui: this.ui,
      audio: this.audio,
      complete: () => this.completeLevel(),
      isComplete: () => this.complete,
    };
    const elements = def.elements.map((e) => createElement(ctx, e, def));
    // Stable sort by phase: producers → consumers → triggers → static.
    const ordered = elements.map((e, i) => ({ e, i })).sort((a, b) => a.e.phase - b.e.phase || a.i - b.i).map((x) => x.e);
    // Visual-only layer: automatic architectural detail.
    const detail = buildDetail(def, 'high');
    root.add(detail.group);

    this.rt = Object.assign(rtPartial, {
      elements: ordered,
      doors: ordered.filter((e): e is DoorElement => e instanceof DoorElement),
      detail,
      lighting: new LevelLighting(def, root, stat.layout, this.renderer, this.scene, this.settings.quality),
      killY: def.killY ?? -20,
    });

    this.time = 0;
    this.timerRunning = false;
    this.complete = false;
    this.steps = 0;
    this.acc = 0;
    this.attractClock = 0;
    this.crosshair = null;
    this.input.reset();
    this.ui.setHoldInfo(null);
    this.ui.clearToasts?.(); // hints / warnings from the previous run don't carry over
    this.audio.setScaling(0, 1);
    // One step so every collider is visible to scene queries and props settle into contact.
    props.beforeStep();
    world.step();
    props.afterStep(CONFIG.FIXED_DT);
    // Prime signals silently: producers evaluate once, then consumers (doors) snap to their state.
    for (const el of ordered) if (el.phase === Phase.Produce) el.update?.(CONFIG.FIXED_DT);
    for (const el of ordered) el.prime?.();
    this.rt.lighting.bind();
    this.mode = 'attract';
    this.dirty = true;
    this.updateCamera(1);
    this.lightLevel();
  }

  unload(): void {
    const rt = this.rt;
    if (!rt) return;
    this.rt = null;
    rt.lighting.dispose(); // first: gives every mesh its own material and geometry back
    for (const el of rt.elements) el.dispose?.();
    rt.grab.clear();
    rt.props.dispose();
    rt.player.dispose();
    rt.stat.dispose();
    rt.detail.dispose();
    rt.exterior.dispose();
    rt.env.dispose();
    rt.bin.dispose();
    this.scene.remove(rt.root);
    rt.world.free();
    this.mode = 'idle';
  }

  /** Enter play: gameplay input on. With `armTimer` the timer starts on the first input. */
  play(armTimer = true): void {
    if (!this.rt) return;
    this.mode = this.complete ? 'complete' : 'playing';
    this.input.enabled = this.mode === 'playing';
    this.acc = 0;
    this.last = performance.now();
    if (armTimer && !this.timerRunning && !this.complete) this.input.armFirstInput();
  }

  pause(): void {
    if (this.mode === 'playing') this.mode = 'paused';
    this.input.enabled = false;
    this.input.reset();
    this.audio.setScaling(0, 1);
  }

  /** Back to a non-interactive slow camera sway (title / intro backdrop). */
  attract(): void {
    if (!this.rt) return;
    this.mode = 'attract';
    this.input.enabled = false;
    this.input.reset();
  }

  applySettings(s: Settings): void {
    const prevQuality = this.settings.quality;
    this.settings = s;
    this.input.sensitivity = s.sensitivity;
    this.input.invertY = s.invertY;
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    if (s.quality !== prevQuality) this.applyQuality();
    this.dirty = true;
  }

  /**
   * Live quality switch (no new GL context): pixel ratio, post pipeline, material tier, shadow map,
   * reflection probes and the view outside. The level's geometry is the same on every tier.
   */
  private applyQuality(): void {
    const q = this.settings.quality;
    selectTier(q);
    this.basePixelRatio = this.pixelRatioFor(q);
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.buildPipeline();
    const rt = this.rt;
    if (rt) {
      rt.exterior.dispose();
      rt.env.dispose();
      rt.lighting.setQuality(q);
      this.lightLevel();
      this.captureLevel();
    }
    this.resize();
  }

  /** Rebuild language-dependent in-world text (signs). */
  refreshText(): void {
    if (!this.rt) return;
    for (const el of this.rt.elements) {
      el.refreshText?.();
      if (el.phase === Phase.Static) el.prime?.(); // merged batches rebuild now, so the new meshes get their light
    }
    this.rt.lighting.bind();
    this.dirty = true;
  }

  private completeLevel(): void {
    if (this.complete) return;
    this.complete = true;
    this.timerRunning = false;
    const rt = this.rt;
    if (rt?.grab.held) rt.grab.reject();
    this.audio.play('levelComplete');
    this.audio.setScaling(0, 1);
    if (this.mode === 'playing') this.mode = 'complete';
    this.input.enabled = false;
    this.events.onComplete?.(Math.round(this.time * 1000));
  }

  // ───────────────────────────── simulation ─────────────────────────────

  /** One fixed simulation step. `override` replaces keyboard input (debug API). */
  stepOnce(override?: MoveInput | null): void {
    const rt = this.rt;
    if (!rt) return;
    const dt = CONFIG.FIXED_DT;
    const { player, grab, props, world } = rt;
    const live = this.mode === 'playing';

    let move: MoveInput = Game.NO_MOVE;
    let jumpPressed = false;
    let acts: Actions | null = null;
    if (override) {
      move = override;
      jumpPressed = override.jump;
    } else if (live) {
      move = this.input.sampleMove(this.move);
      acts = this.input.consumeActions(this.acts);
      jumpPressed = acts.jump;
    }

    player.step(move, jumpPressed, dt);

    const eye = player.eye(this.eye);
    const dir = forwardFromYawPitch(player.yaw, player.pitch, this.dir);
    if (acts) {
      if (acts.grab) {
        if (grab.held) grab.drop(eye, dir, player.yaw);
        else grab.tryGrab(eye, dir, player.yaw);
      }
      if (acts.rotate !== 0) grab.rotate(acts.rotate);
    }
    grab.update(eye, dir, player.yaw, dt);

    props.beforeStep();
    world.step();
    props.afterStep(dt);
    player.resolveOverlaps();

    for (const el of rt.elements) el.update?.(dt);

    props.respawnFallen(rt.killY);
    if (player.feet.y < rt.killY) this.respawnPlayer();

    if (this.timerRunning && !this.complete) this.time += dt;
    this.steps++;
    this.dirty = true;
  }

  private respawnPlayer(): void {
    const rt = this.rt!;
    if (rt.grab.held) rt.grab.reject();
    const s = rt.def.spawn;
    rt.player.teleport(s.pos[0], s.pos[1], s.pos[2], s.yaw * DEG, (s.pitch ?? 0) * DEG);
    this.ui.toast(MSG_RESPAWN, { kind: 'warn', ms: 2600 });
  }

  // ───────────────────────────── frame ─────────────────────────────

  private frame(now: number): void {
    const rawMs = now - this.last;
    const frameDt = clamp(rawMs / 1000, 0, 0.1);
    this.last = now;
    if (this.suspended || this.warming > 0) return;
    this.renderClock += frameDt;
    this.frameCount++;
    const rt = this.rt;

    this.input.consumeLook(this.look);
    if (rt && this.mode === 'playing' && (this.look.yaw !== 0 || this.look.pitch !== 0)) {
      rt.player.setLook(rt.player.yaw + this.look.yaw, rt.player.pitch + this.look.pitch);
      this.dirty = true;
    }

    let alpha = 1;
    if (rt && this.realtime && this.mode === 'playing') {
      this.acc += frameDt;
      let n = 0;
      while (this.acc >= CONFIG.FIXED_DT && n < CONFIG.MAX_STEPS_PER_FRAME) {
        this.stepOnce(null);
        this.acc -= CONFIG.FIXED_DT;
        n++;
        if (this.mode !== 'playing') break;
      }
      if (n === CONFIG.MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, CONFIG.FIXED_DT);
      alpha = clamp(this.acc / CONFIG.FIXED_DT, 0, 1);
    }

    if (this.mode === 'attract' && rt) {
      this.attractClock += frameDt;
      this.dirty = true;
    }

    // Test mode never renders on its own: frames are drawn only by __scope.render() (e2e calls it
    // before every screenshot) and __scope.load(), which keeps the automated suite fast.
    if (this.testMode) return;
    // Paused: the scene sits still under a blurred overlay; ~15 fps keeps ambient animation alive.
    if (this.mode === 'paused' && !this.dirty && this.frameCount % 4 !== 0) return;
    // Dynamic resolution follows the real frame interval of realtime play only.
    if (this.mode === 'playing' && this.realtime && qualityProfile(this.settings.quality).dynamicRes) {
      if (this.dynres.update(rawMs)) this.applyRenderScale(this.dynres.scale);
    }
    if (this.upcoming && this.mode === 'playing') {
      // a quarter of a minute in, and only while frames are on time: decoding costs a little
      this.calmMs = this.dynres.frameMs < 20 ? this.calmMs + Math.min(rawMs, 100) : 0;
      if (this.calmMs > 15000) {
        const next = this.upcoming;
        this.upcoming = null;
        void this.prepare(next);
      }
    }
    this.renderFrame(frameDt, alpha);
  }

  /** Render one frame now (also used by the debug API). */
  renderFrame(frameDt = 0, alpha = 1): void {
    const rt = this.rt;
    this.dirty = false;
    if (!rt) {
      this.draw(frameDt);
      return;
    }
    this.updateCamera(alpha);
    const eye = this.rEye.copy(this.camera.position);
    const yaw = this.camera.rotation.y;
    const dir = forwardFromYawPitch(yaw, this.camera.rotation.x, this.rDir);
    rt.props.render(alpha);
    rt.grab.render(eye, dir, yaw, alpha);
    for (const el of rt.elements) el.render?.(frameDt, this.renderClock);
    rt.lighting.update(this.camera);
    rt.exterior.update(this.camera, frameDt);
    if (this.mode === 'playing') {
      this.updateCrosshair(eye, dir);
      this.ui.setTimer(this.time);
    }
    this.draw(frameDt);
  }

  /** Moving objects and the sun, for motion vectors and light shafts (no allocation per frame). */
  private describeFrame(): FrameInfo {
    const f = this.frameInfo;
    const rt = this.rt;
    const dyn = this.dynamic;
    dyn.length = 0;
    f.dynamic = dyn;
    f.testMode = this.testMode;
    f.sun = null;
    f.volume = null;
    f.illuminant = null;
    f.cones = undefined;
    if (!rt) {
      this.movers = null;
      this.frameSun = null;
      return f;
    }
    if (this.movers?.rt !== rt) {
      const list: THREE.Object3D[] = [];
      rt.root.traverse((o) => { if (o.name === 'door-panel') list.push(o); });
      this.movers = { rt, list };
    }
    for (const p of rt.props.list) dyn.push(p.mesh);
    for (const o of this.movers.list) dyn.push(o);
    const sun = rt.env.sun;
    if (sun.visible) {
      this.toSun.subVectors(sun.position, sun.target.position).normalize();
      if (this.frameSun?.light !== sun) this.frameSun = { light: sun, toSun: this.toSun };
      f.sun = this.frameSun;
    }
    f.volume = rt.lighting.haze;
    f.illuminant = rt.lighting.illuminantAt(this.camera.position);
    f.cones = rt.lighting.cones;
    return f;
  }

  /** Final draw: through the HDR pipeline when the tier has one, else straight to the canvas. */
  private draw(frameDt: number): void {
    if (this.pipeline) {
      this.camera.updateMatrixWorld();
      const f = this.describeFrame();
      this.pipeline.render(this.scene, this.camera, frameDt, f);
      if (this.pipeline.broken) {
        console.warn('[render] pipeline failed on this GPU, rendering directly from now on');
        this.pipeline.dispose();
        this.pipeline = null;
        renderDirect(this.renderer, this.scene, this.camera);
      }
    } else {
      renderDirect(this.renderer, this.scene, this.camera);
    }
  }

  private updateCamera(alpha: number): void {
    const rt = this.rt;
    if (!rt) return;
    rt.player.eye(this.camera.position, alpha);
    let yaw = rt.player.yaw;
    let pitch = rt.player.pitch;
    if (this.mode === 'attract') {
      const t = this.attractClock;
      yaw += 0.1 * Math.sin(t * 0.21) * Math.min(1, t * 0.3);
      pitch += 0.03 * Math.sin(t * 0.37) * Math.min(1, t * 0.3);
    }
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  private updateCrosshair(eye: THREE.Vector3, dir: THREE.Vector3): void {
    const rt = this.rt!;
    let state: CrosshairState;
    if (rt.grab.held) {
      state = rt.grab.placementFree ? 'holding' : 'blocked';
    } else {
      const aim = rt.grab.aim(eye, dir, CONFIG.REACH);
      state = aim.grabbable ? 'grabbable' : aim.prop ? 'blocked' : 'idle';
    }
    if (state !== this.crosshair) {
      this.crosshair = state;
      this.ui.setCrosshair(state);
    }
  }

  // ───────────────────────────── debug helpers ─────────────────────────────

  debugLook(yaw: number, pitch: number): void {
    this.rt?.player.setLook(yaw, pitch);
    this.dirty = true;
  }

  debugGrab(): GrabResult {
    const rt = this.rt;
    if (!rt) return 'none';
    const eye = rt.player.eye(this.eye);
    const dir = forwardFromYawPitch(rt.player.yaw, rt.player.pitch, this.dir);
    this.dirty = true;
    return rt.grab.tryGrab(eye, dir, rt.player.yaw, true);
  }

  debugDrop(): boolean {
    const rt = this.rt;
    if (!rt?.grab.held) return false;
    const eye = rt.player.eye(this.eye);
    const dir = forwardFromYawPitch(rt.player.yaw, rt.player.pitch, this.dir);
    this.dirty = true;
    return rt.grab.drop(eye, dir, rt.player.yaw);
  }

  debugTeleport(pos: Vec3, yawDeg?: number, pitchDeg?: number): void {
    const rt = this.rt;
    if (!rt) return;
    const p = rt.player;
    p.teleport(pos[0], pos[1], pos[2], yawDeg !== undefined ? yawDeg * DEG : p.yaw, pitchDeg !== undefined ? pitchDeg * DEG : p.pitch);
    this.dirty = true;
  }

  dispose(): void {
    this.stop();
    this.unload();
    this.input.dispose();
    this.resizeObs?.disconnect();
    this.pipeline?.dispose();
    this.pipeline = null;
    this.renderer.dispose();
  }
}
