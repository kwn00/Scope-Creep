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
import { setupEnvironment, type EnvironmentHandle } from '../art';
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

    this.camera = new THREE.PerspectiveCamera(opts.settings.fov, 16 / 9, 0.03, 400);
    this.camera.rotation.order = 'YXZ';
    this.renderer = this.createRenderer(opts.settings.quality);
    container.appendChild(this.renderer.domElement);

    this.input = new Input(container);
    this.input.sensitivity = opts.settings.sensitivity;
    this.input.invertY = opts.settings.invertY;
    this.input.onLockChange = (locked) => this.events.onLockChange?.(locked);
    this.input.onRestart = () => { if (this.mode === 'playing') this.events.onRestartKey?.(); };
    this.input.onPauseRequest = () => { if (this.mode === 'playing') this.events.onPauseRequest?.(); };
    this.input.onFirstInput = () => { if (this.mode === 'playing' && !this.complete) this.timerRunning = true; };

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(container);
    } else {
      window.addEventListener('resize', () => this.resize());
    }
  }

  private createRenderer(quality: Quality): THREE.WebGLRenderer {
    const r = new THREE.WebGLRenderer({
      antialias: quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: this.testMode,
    });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was folded into PCF in r18x
    r.localClippingEnabled = true;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 2));
    const c = r.domElement;
    c.style.display = 'block';
    c.style.width = '100%';
    c.style.height = '100%';
    c.style.outline = 'none';
    return r;
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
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

  /** Build a level from its definition. Leaves the game in 'attract' mode (not yet playing). */
  load(def: LevelDef): void {
    this.unload();
    const world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
    world.timestep = CONFIG.FIXED_DT;
    world.numSolverIterations = 8;
    const root = new THREE.Group();
    root.name = `level:${def.id}`;
    this.scene.add(root);
    const bin = new DisposeBin();
    const stat = buildStaticWorld(world, def.solids);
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
    const env = setupEnvironment(this.scene, this.renderer, def.lighting ?? 'office', this.settings.quality);
    // Visual-only layers: automatic architectural detail and the world outside the windows.
    const detail = buildDetail(def, this.settings.quality);
    root.add(detail.group);
    const exterior = buildExterior(this.scene, this.renderer, def.lighting ?? 'office', stat.bounds, this.settings.quality);

    this.rt = Object.assign(rtPartial, {
      elements: ordered,
      doors: ordered.filter((e): e is DoorElement => e instanceof DoorElement),
      env,
      exterior,
      detail,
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
    this.mode = 'attract';
    this.dirty = true;
    this.updateCamera(1);
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      /* compile is an optimisation only */
    }
  }

  unload(): void {
    const rt = this.rt;
    if (!rt) return;
    this.rt = null;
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
    if (s.quality !== prevQuality) this.rebuildRenderer();
    this.dirty = true;
  }

  private rebuildRenderer(): void {
    const old = this.renderer;
    const next = this.createRenderer(this.settings.quality);
    old.domElement.replaceWith(next.domElement);
    this.renderer = next;
    if (this.rt) {
      this.rt.env.dispose();
      this.rt.env = setupEnvironment(this.scene, next, this.rt.def.lighting ?? 'office', this.settings.quality);
    }
    old.dispose();
    old.forceContextLoss();
    this.resize();
  }

  /** Rebuild language-dependent in-world text (signs). */
  refreshText(): void {
    if (!this.rt) return;
    for (const el of this.rt.elements) el.refreshText?.();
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
    const frameDt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    if (this.suspended) return;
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

    // In test mode, only re-render when something changed (or periodically for animations).
    if (this.testMode && !this.dirty && this.frameCount % 15 !== 0) return;
    // Paused: the scene sits still under a blurred overlay; ~15 fps keeps ambient animation alive.
    if (this.mode === 'paused' && !this.dirty && this.frameCount % 4 !== 0) return;
    this.renderFrame(frameDt, alpha);
  }

  /** Render one frame now (also used by the debug API). */
  renderFrame(frameDt = 0, alpha = 1): void {
    const rt = this.rt;
    this.dirty = false;
    if (!rt) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.updateCamera(alpha);
    const eye = this.rEye.copy(this.camera.position);
    const yaw = this.camera.rotation.y;
    const dir = forwardFromYawPitch(yaw, this.camera.rotation.x, this.rDir);
    rt.props.render(alpha);
    rt.grab.render(eye, dir, yaw, alpha);
    for (const el of rt.elements) el.render?.(frameDt, this.renderClock);
    rt.env.update(rt.player.feet);
    rt.exterior.update(this.camera, frameDt);
    if (this.mode === 'playing') {
      this.updateCrosshair(eye, dir);
      this.ui.setTimer(this.time);
    }
    this.renderer.render(this.scene, this.camera);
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
    this.renderer.dispose();
  }
}
