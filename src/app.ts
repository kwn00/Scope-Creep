/**
 * App controller: boot, screen state machine, persistence, leaderboard and the debug API.
 *
 *   boot ─▶ title ─▶ intro ─▶ playing ⇄ paused
 *              ▲        ▲         │
 *              │        └─ next ◀─ complete ─▶ ending
 *              └──────── quit ────┘
 *
 * The title menu stands on a picture from the first paint and can be used while the engine is still starting. The
 * live title scene (src/title) fades in when it is ready. Levels are only ever loaded behind the closed lift doors
 * (src/ui/cover.ts): files, build, light, shaders, a few settled frames, then the doors open.
 *
 * `?test=1` skips all of that: no title/intro, no pointer lock, no audio, simulation advanced only
 * through window.__scope. `?level=<id>` jumps straight to that level (intro, or immediately in test).
 */
import { createUI, type GraphicsPrefs, type ScopeUI, type ScopeUIEvents } from './ui';
import { prefersReducedMotion } from './ui/dom';
import { BeautyShot } from './ui/world/beauty';
import { WorldFx } from './ui/world/fx';
import { LiftRide } from './ui/world/ride';
import type { LevelResult } from './types';
import { RenderScale, applyLook, switchLook } from './ui/world/tuning';
import { createAudio } from './audio';
import { createLeaderboard, isOfflineReason, submitReasonText } from './net/leaderboard';
import { setLang, tx } from './i18n';
import { LEVELS, DEV_LEVELS } from './levels';
import { initPhysics } from './game/physics';
import { Game } from './game/Game';
import { createDebugAPI } from './game/debug';
import { loadSave, writeSave, recordCompletion, sanitizeSettings, sanitizeName, type SaveData } from './storage';
import { detectQuality, isQuality, pickTier, reconsider, readTier, stillValid, writeTier } from './render';
import { warmArt } from './art';
import { loadManifest, pageOutdated } from './assets';
import { loadTitle, TITLE_ID, TITLE_MODULE } from './title/attach';
import { poseAt } from './title/path';
import { titleSetReady } from './title/set';
import { TitleStage } from './title/stage';
import type {
  AudioEngine, EndingSummary, LeaderboardClient, LevelMeta, LevelModule, Quality, ScopeDebugAPI, Settings, SolveStep,
  Txt,
} from './types';

declare global {
  interface Window {
    __scope?: ScopeDebugAPI;
    __scopeSolutions?: Record<string, SolveStep[]>;
  }
}

type AppState = 'boot' | 'title' | 'loading' | 'intro' | 'playing' | 'paused' | 'complete' | 'ending' | 'test';

const MSG_CAPTURE: Txt = {
  en: 'Click anywhere to capture the mouse and look around.',
  ko: '화면을 클릭하면 마우스로 시점을 움직일 수 있어요.',
};

const MSG_LOST: Txt = {
  en: 'The graphics driver took a break. The picture usually comes back by itself in a few seconds.',
  ko: '그래픽 드라이버가 잠깐 멈췄어요. 보통 몇 초 안에 화면이 저절로 돌아와요.',
};
const MSG_LOST_LONG: Txt = {
  en: 'The graphics driver did not come back. Your progress is saved: reload the page to go on.',
  ko: '그래픽 드라이버가 돌아오지 않았어요. 진행 상황은 저장돼 있으니 페이지를 새로고침해 주세요.',
};
const MSG_RELOAD: Txt = { en: 'Reload', ko: '새로고침' };

/** Next tier down. */
const LOWER: Record<Quality, Quality> = { ultra: 'high', high: 'medium', medium: 'low', low: 'low' };

const SILENT_AUDIO: AudioEngine = {
  unlock() {}, play() {}, setScaling() {}, setMusic() {}, setMasterVolume() {}, setPaused() {},
};

function metaOf(m: LevelModule): LevelMeta {
  const l = m.level;
  return { id: l.id, order: l.order, ticket: l.ticket, title: l.title, objective: l.objective, parSeconds: l.parSeconds };
}

/** Resolves after the browser had a chance to paint (or soon, in a hidden tab). */
function nextPaint(): Promise<void> {
  return new Promise((res) => {
    const t = window.setTimeout(res, 120);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(t);
      res();
    }));
  });
}

const wait = (ms: number): Promise<void> => new Promise((res) => window.setTimeout(res, ms));

/** When this tab last reloaded itself to get the new version of the site (App.renewed). */
const RENEWED = 'scope-creep:renewed';
function recentlyRenewed(): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(RENEWED) ?? 0) < 600000;
  } catch {
    return false;
  }
}

/** This page's address with a level to open, or without. */
function withLevel(id: string | null): string {
  const u = new URL(location.href);
  if (id) u.searchParams.set('level', id);
  else u.searchParams.delete('level');
  return u.href;
}

class App implements ScopeUIEvents {
  private readonly root: HTMLElement;
  private readonly params = new URLSearchParams(location.search);
  private readonly testMode = this.params.get('test') === '1';
  // First boot picks a graphics tier from the GPU; a saved choice always wins (test mode: see boot()).
  private readonly save: SaveData = loadSave(this.testMode ? {} : { detectQuality });
  private readonly ui: ScopeUI = createUI();
  private readonly audio: AudioEngine;
  private readonly lb: LeaderboardClient = createLeaderboard();
  private readonly all: LevelModule[] = [...LEVELS, ...DEV_LEVELS];
  private game!: Game;
  /** Resolves when the engine runs; false: this browser cannot. */
  private engine: Promise<boolean> = Promise.resolve(false);
  private running = false;
  /** The directory hides the title scene. */
  private covered = false;
  /** Title camera, shot behind the results, small effects while playing, resolution option. Made with the game. */
  private stage!: TitleStage;
  private beauty!: BeautyShot;
  private fx!: WorldFx;
  private ride!: LiftRide;
  private scale!: RenderScale;
  private api!: ScopeDebugAPI;
  private state: AppState = 'boot';
  /** The graphics tier was found by measuring and may be changed by it; false: the player has chosen. */
  private autoTier = false;
  private current: LevelModule | null = null;
  /**
   * Last completed run and its leaderboard status. `sentName` is the name it was last accepted
   * under (a later rename re-submits so the board shows the new name).
   */
  private pending: { levelId: string; timeMs: number; busy: boolean; sentName: string | null; rank?: number } | null = null;

  /**
   * Level loads. Every request gets a ticket; one that is no longer the newest when its files arrive
   * gives up, so clicking through levels quickly always ends in the last one.
   */
  private ticket = 0;
  /** Levels whose files are on their way, how far they are, and who wants to know. */
  private readonly prepared = new Map<string, { done: Promise<void>; at: number; tell: Set<(f: number) => void> }>();

  constructor(root: HTMLElement) {
    this.root = root;
    this.audio = this.testMode ? SILENT_AUDIO : createAudio();
  }

  async boot(): Promise<void> {
    setLang(this.save.settings.lang);
    Object.assign(this.root.style, { position: 'fixed', inset: '0', overflow: 'hidden', background: '#0c1412' });
    const stage = document.createElement('div');
    stage.className = 'sc-stage';
    Object.assign(stage.style, { position: 'absolute', inset: '0', zIndex: '0' });
    this.root.appendChild(stage);
    this.ui.mount(this.root, this, this.save.settings);
    this.ui.setLang(this.save.settings.lang);
    if (this.testMode) this.ui.withoutStill();
    this.root.addEventListener('scopecreep:sfx', (e) => {
      const name = (e as CustomEvent<'uiClick' | 'uiHover'>).detail;
      if (name === 'uiClick' || name === 'uiHover') this.audio.play(name);
    });
    this.audio.setMasterVolume(this.save.settings.masterVolume);

    const requested = this.params.get('level');
    // that address was ours (renewed()): the next reload shows the title again
    if (requested && recentlyRenewed()) history.replaceState(null, '', withLevel(null));
    const reqMod = requested ? this.find(requested) : undefined;
    this.engine = this.startEngine(stage);

    if (this.testMode) {
      if (!(await this.engine)) return;
      this.state = 'test';
      window.__scopeSolutions = Object.fromEntries(this.all.map((m) => [m.level.id, m.solution]));
      // Internal handle for engine probes / debugging (test mode only; not part of the contract).
      (window as unknown as { __scopeDev?: unknown }).__scopeDev = { game: this.game, beauty: this.beauty, fx: this.fx, title: { stage: this.stage, poseAt } };
      if (reqMod) await this.api.load(reqMod.level.id);
      this.api.ready = true;
      return;
    }
    if (reqMod && reqMod !== TITLE_MODULE) {
      void this.openIntro(reqMod);
      if (await this.engine) this.api.ready = true;
      return;
    }
    // the menu is there at once; the engine starts behind it
    this.showTitle();
    if (!(await this.engine)) return;
    this.api.ready = true;
    if (this.state === 'title') void this.liveTitle();
  }

  /** Physics, renderer and shared art. Reports progress to the thin line under the title picture. */
  private async startEngine(stage: HTMLElement): Promise<boolean> {
    const report = (f: number): void => { if (!this.testMode) this.ui.titleProgress(0.5 * f); };
    report(0.08);
    try {
      const manifest = loadManifest();
      const fonts = this.loadFonts();
      await initPhysics();
      report(0.3);
      // Test mode renders the tier from ?q= (default 'high' so e2e screenshots show the full pipeline).
      const q = this.params.get('q');
      this.autoTier = !this.testMode && this.tierIsOurs();
      const settings = this.testMode ? { ...this.save.settings, quality: isQuality(q) ? q : 'high' as const } : this.save.settings;
      this.game = new Game(stage, { settings, ui: this.ui, audio: this.audio, testMode: this.testMode });
      this.game.suspended = true;
      await Promise.all([manifest, fonts]);
      // One-time art generation (texture sets on workers, canvases on the main thread) up front, so level loads don't
      // pay for it.
      await warmArt((f) => report(0.3 + 0.7 * f));
    } catch (err) {
      console.error(err);
      this.ui.titleProgress(null);
      this.ui.setLoading(null);
      this.fatal();
      return false;
    }
    this.game.events = {
      onComplete: (ms) => this.onLevelComplete(ms),
      onLockChange: (locked) => this.onLockChange(locked),
      onRestartKey: () => this.restartInPlace(),
      onPauseRequest: () => this.pauseGame(),
      onContextLost: (lost) => this.onContextLost(lost),
    };
    this.stage = new TitleStage(this.game);
    this.stage.onSlow = () => this.ui.titleStill();
    this.beauty = new BeautyShot(this.game);
    this.fx = new WorldFx(this.game);
    this.ride = new LiftRide(this.game);
    this.scale = new RenderScale(this.game);
    this.game.extras = () => (this.state === 'title' ? this.stage.materials : this.fx.materials);
    if (!this.testMode) {
      const g = this.ui.graphics();
      this.fx.setMotionBlur(g.motionBlur);
      this.scale.set(g.renderScale);
      window.addEventListener('resize', () => requestAnimationFrame(() => this.scale.apply()));
      window.setInterval(() => { if (this.state === 'playing') this.scale.apply(); }, 1000);
    } else this.game.suspended = false;
    this.installDebug();
    this.game.start();
    this.running = true;
    return true;
  }

  /** Signs in the levels are painted with the interface's typeface: have it before the first one is drawn. */
  private async loadFonts(): Promise<void> {
    if (!document.fonts?.load) return;
    // Hangul comes in two files, and asking for a syllable fetches both
    const sample = this.save.settings.lang === 'ko' ? 'Aa0가' : 'Aa0';
    const jobs = ['400 16px Pretendard', '700 16px Pretendard', "700 16px 'Scope Display'"].map((f) => document.fonts.load(f, sample).catch(() => []));
    await Promise.race([Promise.all(jobs), wait(4000)]);
  }

  /** A sheet over everything that says why there is no picture. */
  private notice(text: Txt, background: string, reload = false): HTMLElement {
    const msg = document.createElement('div');
    msg.setAttribute('role', 'alert');
    Object.assign(msg.style, {
      position: 'fixed', inset: '0', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: '20px', color: '#f3efe6', zIndex: '100',
      font: '600 18px/1.5 system-ui, sans-serif', textAlign: 'center', padding: '24px', background,
    });
    const p = document.createElement('p');
    Object.assign(p.style, { margin: '0', maxWidth: '34em' });
    p.textContent = tx(text);
    msg.appendChild(p);
    if (reload) {
      const b = document.createElement('button');
      b.className = 'sc-btn sc-btn--primary';
      b.type = 'button';
      b.textContent = tx(MSG_RELOAD);
      b.addEventListener('click', () => location.reload());
      msg.appendChild(b);
    }
    this.root.appendChild(msg);
    return msg;
  }

  private fatal(): void {
    this.notice({
      en: 'Scope Creep needs WebGL 2 and WebAssembly. Please try a recent desktop Chrome, Edge, Firefox or Safari, and check that hardware acceleration is switched on.',
      ko: 'Scope Creep을 실행하려면 WebGL 2와 WebAssembly가 필요해요. 최신 데스크톱 Chrome, Edge, Firefox, Safari에서 하드웨어 가속이 켜져 있는지 확인하고 다시 시도해 주세요.',
    }, '#0e1216');
  }

  private lostSheet: HTMLElement | null = null;
  private lostTimer = 0;

  /** The browser has taken the GPU away: say so if it lasts, and offer a reload when it does not come back. */
  private onContextLost(lost: boolean): void {
    clearTimeout(this.lostTimer);
    this.lostSheet?.remove();
    this.lostSheet = null;
    if (!lost) return;
    const show = (text: Txt, reload: boolean): void => {
      this.lostSheet?.remove();
      this.lostSheet = this.notice(text, 'rgba(14,18,22,0.92)', reload);
    };
    this.lostTimer = window.setTimeout(() => {
      show(MSG_LOST, false);
      this.lostTimer = window.setTimeout(() => show(MSG_LOST_LONG, true), 9000);
    }, 700);
  }

  // ───────────────────────────── graphics tier ─────────────────────────────

  /** Did we choose the saved tier, or the player? (Saves from before this was written down: compare with our guess.) */
  private tierIsOurs(): boolean {
    const r = readTier();
    if (r) return r.by === 'auto';
    const ours = this.save.settings.quality === detectQuality();
    writeTier({ by: ours ? 'auto' : 'player', tier: this.save.settings.quality });
    return ours;
  }

  /**
   * A level has just been timed (Game.calibrate): is this the right tier for the machine? Runs behind the loading bar,
   * once per GPU and window size. Resolves when a better one is in place.
   */
  private async settleTier(): Promise<void> {
    for (let round = 0; round < 2 && this.autoTier; round++) {
      const m = this.game.measured;
      if (!m || m.tier !== this.save.settings.quality) return;
      const r = readTier();
      const known = round === 0 && r?.tier === m.tier && stillValid(r, this.game.gpu, m.shown) ? r : null;
      const tier = known ? reconsider(known, m) : pickTier(m);
      if (known && tier === known.tier) return;
      writeTier({ by: 'auto', tier, gpu: this.game.gpu, shown: m.shown, ms: Math.round(m.ms * 10) / 10 });
      if (tier === m.tier) return;
      this.useTier(tier);
      await this.game.recalibrate();
      if (tier === 'low') return;
    }
  }

  private useTier(quality: Quality): void {
    this.save.settings = { ...this.save.settings, quality };
    writeSave(this.save);
    this.ui.setQuality(quality);
    this.game.applySettings(this.save.settings);
    applyLook(this.game, this.ui.graphics());
    this.scale.apply();
  }

  /** The last level ran at the lowest setting of its tier and still stuttered: take the tier below from now on. */
  private stepDown(): void {
    const q = this.save.settings.quality;
    if (!this.autoTier || !this.running || !this.game.overloaded || q === 'low') return;
    writeTier({ by: 'auto', tier: LOWER[q], failed: true, gpu: this.game.gpu, shown: this.game.renderer.domElement.width * this.game.renderer.domElement.height });
    this.game.unload(); // about to be replaced: do not light it again for the new tier
    this.useTier(LOWER[q]);
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private find(id: string): LevelModule | undefined {
    return id === TITLE_ID ? TITLE_MODULE : this.all.find((m) => m.level.id === id);
  }

  private build(m: LevelModule, progress?: (f: number) => void): Promise<boolean> {
    return m === TITLE_MODULE ? loadTitle(this.game, { progress }) : this.game.loadAsync(m.level, { progress });
  }

  private continueLevel(): LevelModule | null {
    const p = this.save.progress;
    const anyDone = LEVELS.some((m) => p.completed[m.level.id]);
    if (!anyDone) return null;
    const next = LEVELS.find((m) => m.level.order <= p.unlocked && !p.completed[m.level.id]);
    return next ?? null;
  }

  private nextOf(m: LevelModule): LevelModule | null {
    if (m.level.order < 1) return null;
    return LEVELS.find((x) => x.level.order === m.level.order + 1) ?? null;
  }

  /** Is `m` loaded and untouched? */
  private isFresh(m: LevelModule): boolean {
    return this.current === m && !this.game.loading && this.game.level?.id === m.level.id && this.game.steps === 0 && !this.game.complete;
  }

  /** Download a level's files (once; what fails falls back inside the modules). */
  private prepare(m: LevelModule, onProgress?: (f: number) => void): Promise<void> {
    const key = `${m.level.id}|${this.save.settings.quality}`;
    let p = this.prepared.get(key);
    if (!p) {
      const job = { done: Promise.resolve(), at: 0, tell: new Set<(f: number) => void>() };
      job.done = this.game.prepare(m.level, (f) => {
        job.at = f;
        for (const fn of job.tell) fn(f);
      });
      this.prepared.set(key, (p = job));
      // finished ones are asked again next time: modules keep only the last few levels in memory
      void job.done.finally(() => this.prepared.delete(key));
    }
    if (onProgress) {
      p.tell.add(onProgress);
      onProgress(p.at);
    }
    return p.done;
  }

  /**
   * Load a level while something covers the screen. False when a newer request took over meanwhile. A level that is
   * already there and untouched returns at once.
   */
  private async loadLevel(m: LevelModule, progress: (f: number) => void = (f) => this.ui.setLoading(f)): Promise<boolean> {
    const ticket = ++this.ticket;
    if (this.isFresh(m)) return true;
    this.stepDown();
    const bar = (f: number): void => { if (ticket === this.ticket) progress(f); };
    bar(0.05);
    await this.prepare(m, (f) => bar(0.05 + 0.55 * f));
    if (ticket !== this.ticket) return false;
    if (m !== TITLE_MODULE && this.renewed(m)) return new Promise(() => {}); // the page is on its way out
    bar(0.6);
    await nextPaint(); // let the bar show first
    if (ticket !== this.ticket) return false;
    this.current = m;
    const done = await this.build(m, (f) => bar(0.6 + 0.3 * f));
    if (!done || ticket !== this.ticket) return false;
    bar(0.9);
    await this.settleTier();
    if (ticket !== this.ticket) return false;
    bar(0.94);
    this.game.attract();
    applyLook(this.game, this.ui.graphics());
    this.game.renderFrame(); // compiles what is left while the screen is still covered
    bar(1);
    return true;
  }

  /**
   * The site was updated while this page was open: light and furniture of the new version do not fit the levels of this
   * one. Behind the shut doors nobody notices a reload that goes on to the same level. Once: should it not help, better
   * an odd level than a page that reloads for ever.
   */
  private renewed(m: LevelModule): boolean {
    if (this.testMode || !pageOutdated() || recentlyRenewed()) return false;
    try {
      sessionStorage.setItem(RENEWED, String(Date.now()));
    } catch {
      return false; // nowhere to remember it
    }
    location.replace(withLevel(m.level.id));
    return true;
  }

  /** Fetch the files of a level in the background so that opening it is quick. */
  private prefetch(m: LevelModule | null): void {
    if (m) void this.prepare(m);
  }

  // ───────────────────────────── screens ─────────────────────────────

  private showTitle(): void {
    this.state = 'title';
    this.ticket++; // whatever is still loading is no longer wanted
    const cont = this.continueLevel();
    if (this.running) {
      this.fx.play(false);
      this.beauty.stop();
    }
    this.ui.showTitle({ continueLevel: cont ? metaOf(cont) : null, levels: LEVELS.map(metaOf), progress: this.save.progress });
    this.ui.setLoading(null);
    if (this.running) void this.liveTitle();
  }

  /**
   * Bring the title scene to life behind its still picture. On 'low', or when its files are not there, the picture
   * simply stays.
   */
  private async liveTitle(): Promise<void> {
    await wait(420); // the picture has covered the level by now
    if (this.state !== 'title') return;
    this.stage.stop();
    this.game.suspended = true;
    this.ticket++; // the tier may have changed while an earlier call was still loading
    const next = this.continueLevel() ?? LEVELS[0] ?? DEV_LEVELS[0] ?? null;
    let ok = false;
    if (this.save.settings.quality !== 'low') {
      try {
        ok = await this.loadLevel(TITLE_MODULE, (f) => this.ui.titleProgress(0.5 + 0.5 * f));
      } catch (err) {
        console.warn('[title] live scene not available', err);
      }
      if (this.state !== 'title') return;
      // measuring may have found 'low' by now, or the player has chosen it
      const { quality } = this.save.settings;
      ok = ok && (quality as Quality) !== 'low' && titleSetReady() && this.game.runtime?.lighting.baked === true;
    }
    this.ui.titleProgress(null);
    if (ok) {
      this.stage.start(prefersReducedMotion());
      this.game.suspended = this.covered;
      await this.settle(8);
      if (this.state === 'title') this.ui.titleLive();
    }
    this.prefetch(next);
  }

  /** Wait until the game has drawn a few frames: exposure and temporal filter have settled by then. */
  private async settle(frames: number): Promise<void> {
    for (let i = 0; i < frames; i++) await nextPaint();
  }

  private async openIntro(m: LevelModule): Promise<void> {
    this.state = 'loading';
    this.pending = null;
    await this.ui.closeDoors(metaOf(m));
    if (!(await this.engine) || this.state !== 'loading') return;
    this.stage.stop();
    this.beauty.stop();
    this.fx.play(false);
    this.game.suspended = true;
    let ok = false;
    try {
      ok = await this.loadLevel(m);
    } catch (err) {
      console.error(err);
      if (this.state === 'loading') this.showTitle();
      return;
    }
    if (!ok || this.state !== 'loading') return;
    this.state = 'intro';
    this.resetLens();
    this.game.suspended = false;
    this.game.attract();
    this.ui.showLevelIntro(metaOf(m));
    await this.settle(3);
    this.ui.setLoading(null);
  }

  /** The title and the results use other lenses: back to the player's own. */
  private resetLens(): void {
    const cam = this.game.camera;
    cam.clearViewOffset();
    cam.fov = this.save.settings.fov;
    cam.updateProjectionMatrix();
  }

  private async beginPlay(): Promise<void> {
    const m = this.current;
    if (!m) return;
    this.state = 'playing';
    this.game.suspended = false;
    this.ui.showPlaying(metaOf(m));
    this.audio.setPaused(false);
    const fresh = this.game.steps === 0;
    this.game.play(true);
    this.fx.play(true);
    if (fresh) this.fx.arrive();
    // the next level's files arrive while this one is being solved
    this.game.preloadWhilePlaying(this.nextOf(m)?.level ?? null);
    const ok = await this.game.input.requestLock();
    // Lock refused (Chrome's ~1 s cooldown after Esc, iframes without allow-pointer-lock, headless):
    // keep playing — keyboard works and a click on the game captures the mouse (see Input).
    if (!ok && this.state === 'playing' && !this.game.input.locked) this.ui.toast(MSG_CAPTURE, { kind: 'hint', ms: 4200 });
  }

  private pauseGame(): void {
    const m = this.current;
    if (!m || this.state !== 'playing') return;
    this.state = 'paused';
    this.game.pause();
    this.fx.play(false);
    this.audio.setPaused(true);
    this.ui.showPause(metaOf(m));
  }

  /** R while playing: fresh level, keep pointer lock, timer re-armed. Its files are in memory. */
  private restartInPlace(): void {
    const m = this.current;
    if (!m || this.state !== 'playing') return;
    this.reload(m);
    this.game.play(true);
    this.fx.arrive();
    this.ui.showPlaying(metaOf(m));
  }

  /** A fresh copy of the level that is on screen: its files are in memory, so this is a short hitch, not a load. */
  private reload(m: LevelModule): void {
    this.beauty.stop();
    this.resetLens();
    this.game.load(m.level);
    applyLook(this.game, this.ui.graphics());
  }

  private onLockChange(locked: boolean): void {
    if (!locked && this.state === 'playing') this.pauseGame();
  }

  private onLevelComplete(timeMs: number): void {
    const m = this.current;
    if (!m || this.state === 'test') return;
    this.state = 'complete';
    this.prefetch(this.nextOf(m));
    const isDev = m.level.order < 1;
    let prevBest: number | null = null;
    let isNewBest = false;
    if (!isDev) {
      const rec = recordCompletion(this.save.progress, m.level, timeMs);
      prevBest = rec.prevBestMs;
      isNewBest = rec.isNewBest;
      writeSave(this.save);
    }
    this.pending = { levelId: m.level.id, timeMs, busy: false, sentName: null };
    void this.leave(m, { level: metaOf(m), timeMs, bestMs: prevBest, isNewBest, hasNext: !!this.nextOf(m) }, isDev);
  }

  /** The lift takes the player away, then the results. */
  private async leave(m: LevelModule, result: LevelResult, isDev: boolean): Promise<void> {
    this.ui.leaving();
    await this.ride.start();
    if (this.state !== 'complete' || this.current !== m || !this.game.complete) return;
    this.game.input.exitLock();
    this.fx.play(false);
    this.ui.showLevelComplete(result, this.save.playerName);
    void this.showRoom(m);
    if (!this.lb.enabled || isDev) {
      this.ui.setLeaderboard(m.level.id, 'offline');
      this.ui.setSubmitState('offline');
      return;
    }
    if (this.save.playerName) void this.submitPending();
    else {
      this.ui.setSubmitState('idle');
      void this.refreshBoard(m.level.id);
    }
  }

  /** Behind a short dip to black the camera leaves the lift and looks at the finished room. */
  private async showRoom(m: LevelModule, view = 0): Promise<void> {
    await this.ui.dip(true);
    if (this.current === m && (this.state === 'complete' || this.state === 'ending')) this.beauty.start(m.level.id, view);
    await this.settle(2);
    await this.ui.dip(false);
  }

  private async submitPending(): Promise<void> {
    const p = this.pending;
    const name = this.save.playerName;
    if (!p || p.busy || !name) return;
    if (!this.lb.enabled || (this.current && this.current.level.order < 1)) {
      this.ui.setSubmitState('offline'); // name saved locally; nothing to send
      return;
    }
    if (p.sentName === name) {
      this.ui.setSubmitState('sent', p.rank);
      return;
    }
    p.busy = true;
    this.ui.setSubmitState('sending');
    try {
      const r = await this.lb.submit(p.levelId, name, p.timeMs);
      if (this.pending !== p) return; // player moved on (retry / next level) meanwhile
      if (r.ok) {
        p.sentName = name;
        p.rank = r.rank;
        this.ui.setSubmitState('sent', r.rank);
      } else if (isOfflineReason(r.reason)) {
        this.ui.setSubmitState('offline');
      } else {
        this.ui.setSubmitState('rejected');
        this.ui.toast(submitReasonText(r.reason), { kind: 'warn' });
      }
    } catch {
      if (this.pending === p) this.ui.setSubmitState('offline');
    } finally {
      p.busy = false;
    }
    if (this.pending === p) await this.refreshBoard(p.levelId);
  }

  private async refreshBoard(levelId: string): Promise<void> {
    if (!this.lb.enabled) {
      this.ui.setLeaderboard(levelId, 'offline');
      return;
    }
    this.ui.setLeaderboard(levelId, 'loading');
    try {
      const rows = await this.lb.top(levelId, 10);
      this.ui.setLeaderboard(levelId, rows);
    } catch {
      this.ui.setLeaderboard(levelId, 'offline');
    }
  }

  private endingSummary(): EndingSummary {
    const p = this.save.progress;
    let total = 0;
    let done = 0;
    for (const m of LEVELS) {
      const b = p.best[m.level.id];
      if (p.completed[m.level.id]) done++;
      if (typeof b === 'number') total += b;
    }
    return { totalBestMs: done > 0 ? total : null, levelsCompleted: done, levelsTotal: LEVELS.length };
  }

  // ───────────────────────────── UIEvents ─────────────────────────────

  onStart(): void {
    if (this.state === 'loading') return;
    this.audio.unlock();
    const m = this.continueLevel() ?? LEVELS[0] ?? DEV_LEVELS[0];
    if (m) void this.openIntro(m);
  }

  onSelectLevel(levelId: string): void {
    if (this.state === 'loading') return;
    this.audio.unlock();
    const m = this.find(levelId);
    if (!m) return;
    const locked = m.level.order > this.save.progress.unlocked && m.level.order >= 1;
    if (locked) return;
    void this.openIntro(m);
  }

  onIntroDismissed(): void {
    this.audio.unlock();
    this.audio.setMusic(this.save.settings.music);
    if (this.state !== 'intro') return;
    void this.beginPlay();
  }

  onResume(): void {
    if (this.state !== 'paused') return;
    this.audio.unlock();
    void this.beginPlay();
  }

  onRestart(): void {
    const m = this.current;
    if (!m || (this.state !== 'paused' && this.state !== 'complete')) return;
    this.audio.unlock();
    this.reload(m);
    this.pending = null;
    void this.beginPlay();
  }

  onQuitToTitle(): void {
    if (this.running) this.game.input.exitLock();
    this.audio.setPaused(false);
    this.showTitle();
  }

  onNextLevel(): void {
    if (this.state !== 'complete') return; // a second press while the next level loads: `current` may already be that one
    const m = this.current;
    const next = m ? this.nextOf(m) : null;
    if (next) {
      void this.openIntro(next);
      return;
    }
    if (m && m.level.order < 1) {
      this.showTitle();
      return;
    }
    this.state = 'ending';
    if (m) void this.showRoom(m, 1);
    this.ui.showEnding(this.endingSummary());
  }

  onSubmitName(name: string): void {
    const n = sanitizeName(name);
    if (!n) return;
    this.save.playerName = n;
    writeSave(this.save);
    if (this.state === 'complete' && this.pending) void this.submitPending();
  }

  onSettingsChanged(raw: Settings): void {
    const s = sanitizeSettings(raw);
    const langChanged = s.lang !== this.save.settings.lang;
    if (s.quality !== this.save.settings.quality) {
      this.autoTier = false;
      writeTier({ by: 'player', tier: s.quality });
    }
    this.save.settings = s;
    writeSave(this.save);
    if (langChanged) {
      setLang(s.lang);
      this.ui.setLang(s.lang);
      if (this.running) void this.loadFonts().then(() => this.game.refreshText());
    }
    if (this.running) this.applySettings(s);
    this.audio.setMasterVolume(s.masterVolume);
    this.audio.setMusic(s.music);
  }

  private applySettings(s: Settings): void {
    const tier = this.game.renderDebug().quality;
    this.game.applySettings(s);
    this.stage.refresh(); // the title has a lens of its own
    if (s.quality !== tier) {
      applyLook(this.game, this.ui.graphics());
      this.scale.apply();
      if (this.state === 'title') {
        // 'low' has no live title, the other tiers do
        this.ui.titleStill();
        void this.liveTitle();
      }
    }
  }

  onGraphicsChanged(p: GraphicsPrefs): void {
    if (!this.running) return;
    this.fx.setMotionBlur(p.motionBlur);
    this.scale.set(p.renderScale);
    switchLook(this.game, p);
  }

  /** The directory covers the whole window: nothing to draw behind it. */
  onScreenCovered(covered: boolean): void {
    this.covered = covered;
    if (this.running && this.state === 'title' && this.stage.active) this.game.suspended = covered;
  }

  onOpenLeaderboard(levelId: string): void {
    void this.refreshBoard(levelId);
  }

  // ───────────────────────────── debug API ─────────────────────────────

  private installDebug(): void {
    this.api = createDebugAPI({
      game: this.game,
      levelIds: () => this.all.map((m) => m.level.id),
      load: async (id: string) => {
        const m = this.find(id);
        if (!m) throw new Error(`Unknown level "${id}"`);
        const ticket = ++this.ticket;
        await this.prepare(m);
        if (ticket !== this.ticket) return;
        this.current = m;
        this.stage.stop();
        this.beauty.stop();
        this.game.suspended = false;
        if (!(await this.build(m))) return;
        this.game.play(false);
        this.game.input.enabled = false; // driven exclusively by the API
        this.game.timerRunning = true;
        if (!this.testMode) {
          this.state = 'playing';
          this.ui.showPlaying(metaOf(m));
        } else {
          this.ui.showPlaying(metaOf(m));
        }
        this.game.renderFrame();
      },
    });
    window.__scope = this.api;
  }
}

export async function startApp(root: HTMLElement): Promise<void> {
  const app = new App(root);
  await app.boot();
}
