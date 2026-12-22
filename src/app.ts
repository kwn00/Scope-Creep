/**
 * App controller: boot, screen state machine, persistence, leaderboard and the debug API.
 *
 *   boot ─▶ title ─▶ intro ─▶ playing ⇄ paused
 *              ▲        ▲         │
 *              │        └─ next ◀─ complete ─▶ ending
 *              └──────── quit ────┘
 *
 * `?test=1` skips all of that: no title/intro, no pointer lock, no audio, simulation advanced only
 * through window.__scope. `?level=<id>` jumps straight to that level (intro, or immediately in test).
 */
import { createUI } from './ui';
import { createAudio } from './audio';
import { createLeaderboard, isOfflineReason, submitReasonText } from './net/leaderboard';
import { setLang, tx } from './i18n';
import { LEVELS, DEV_LEVELS } from './levels';
import { initPhysics } from './game/physics';
import { Game } from './game/Game';
import { createDebugAPI } from './game/debug';
import { loadSave, writeSave, recordCompletion, sanitizeSettings, sanitizeName, type SaveData } from './storage';
import { detectQuality, isQuality } from './render';
import { warmArt } from './art';
import { loadManifest } from './assets';
import type {
  AudioEngine, EndingSummary, LeaderboardClient, LevelMeta, LevelModule, ScopeDebugAPI, Settings, SolveStep,
  Txt, UIController, UIEvents,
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

class App implements UIEvents {
  private readonly root: HTMLElement;
  private readonly params = new URLSearchParams(location.search);
  private readonly testMode = this.params.get('test') === '1';
  // First boot picks a graphics tier from the GPU; a saved choice always wins (test mode: see boot()).
  private readonly save: SaveData = loadSave(this.testMode ? {} : { detectQuality });
  private readonly ui: UIController = createUI();
  private readonly audio: AudioEngine;
  private readonly lb: LeaderboardClient = createLeaderboard();
  private readonly all: LevelModule[] = [...LEVELS, ...DEV_LEVELS];
  private game!: Game;
  private api!: ScopeDebugAPI;
  private state: AppState = 'boot';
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
  /** Levels whose files are in memory or on their way. */
  private readonly prepared = new Map<string, Promise<void>>();

  constructor(root: HTMLElement) {
    this.root = root;
    this.audio = this.testMode ? SILENT_AUDIO : createAudio();
  }

  async boot(): Promise<void> {
    setLang(this.save.settings.lang);
    Object.assign(this.root.style, { position: 'fixed', inset: '0', overflow: 'hidden', background: '#0e1216' });
    const stage = document.createElement('div');
    stage.className = 'sc-stage';
    Object.assign(stage.style, { position: 'absolute', inset: '0', zIndex: '0' });
    this.root.appendChild(stage);
    this.ui.mount(this.root, this, this.save.settings);
    this.ui.setLang(this.save.settings.lang);
    this.ui.setLoading(0.08);
    this.root.addEventListener('scopecreep:sfx', (e) => {
      const name = (e as CustomEvent<'uiClick' | 'uiHover'>).detail;
      if (name === 'uiClick' || name === 'uiHover') this.audio.play(name);
    });
    this.audio.setMasterVolume(this.save.settings.masterVolume);

    try {
      const manifest = loadManifest();
      await initPhysics();
      this.ui.setLoading(0.3);
      // Test mode renders the tier from ?q= (default 'high' so e2e screenshots show the full pipeline).
      const q = this.params.get('q');
      const settings = this.testMode ? { ...this.save.settings, quality: isQuality(q) ? q : 'high' as const } : this.save.settings;
      this.game = new Game(stage, { settings, ui: this.ui, audio: this.audio, testMode: this.testMode });
      await manifest;
      // One-time art generation (texture sets on workers, canvases on the main thread) behind the
      // loading bar, so level loads don't pay for it.
      await warmArt((f) => this.ui.setLoading(0.3 + 0.35 * f));
    } catch (err) {
      console.error(err);
      this.ui.setLoading(null);
      this.fatal();
      return;
    }
    this.game.events = {
      onComplete: (ms) => this.onLevelComplete(ms),
      onLockChange: (locked) => this.onLockChange(locked),
      onRestartKey: () => this.restartInPlace(),
      onPauseRequest: () => this.pauseGame(),
    };
    this.installDebug();
    this.game.start();
    this.ui.setLoading(0.65);

    const requested = this.params.get('level');
    const reqMod = requested ? this.find(requested) : undefined;

    if (this.testMode) {
      this.state = 'test';
      window.__scopeSolutions = Object.fromEntries(this.all.map((m) => [m.level.id, m.solution]));
      // Internal handle for engine probes / debugging (test mode only; not part of the contract).
      (window as unknown as { __scopeDev?: unknown }).__scopeDev = { game: this.game };
      this.ui.setLoading(null);
      if (reqMod) await this.api.load(reqMod.level.id);
      this.api.ready = true;
      return;
    }

    // the level the player will most likely start is ready before the first screen shows
    const first = reqMod ?? this.continueLevel() ?? LEVELS[0] ?? DEV_LEVELS[0];
    if (first) await this.loadLevel(first, 0.65);
    this.ui.setLoading(null);
    this.api.ready = true;
    if (reqMod) void this.openIntro(reqMod);
    else this.showTitle();
  }

  private fatal(): void {
    const msg = document.createElement('div');
    Object.assign(msg.style, {
      position: 'fixed', inset: '0', display: 'grid', placeItems: 'center', color: '#f3efe6', zIndex: '100',
      font: '600 18px/1.5 system-ui, sans-serif', textAlign: 'center', padding: '24px', background: '#0e1216',
    });
    msg.textContent = tx({
      en: 'Scope Creep needs WebGL 2 and WebAssembly. Please try a recent desktop Chrome, Edge, Firefox or Safari.',
      ko: 'Scope Creep을 실행하려면 WebGL 2와 WebAssembly가 필요해요. 최신 데스크톱 Chrome, Edge, Firefox, Safari에서 다시 시도해 주세요.',
    });
    this.root.appendChild(msg);
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private find(id: string): LevelModule | undefined {
    return this.all.find((m) => m.level.id === id);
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
    return this.current === m && this.game.level?.id === m.level.id && this.game.steps === 0 && !this.game.complete;
  }

  /** Download a level's files (once; what fails falls back inside the modules). */
  private prepare(m: LevelModule, onProgress?: (f: number) => void): Promise<void> {
    const id = m.level.id;
    const key = `${id}|${this.save.settings.quality}`;
    let p = this.prepared.get(key);
    if (!p) {
      p = this.game.prepare(m.level, onProgress);
      this.prepared.set(key, p);
      // finished ones are asked again next time: modules keep only the last few levels in memory
      void p.finally(() => this.prepared.delete(key));
    }
    return p;
  }

  /**
   * Load a level behind the loading bar. False when a newer request took over meanwhile. A level that is
   * already there and untouched returns at once.
   */
  private async loadLevel(m: LevelModule, from = 0): Promise<boolean> {
    const ticket = ++this.ticket;
    if (this.isFresh(m)) return true;
    const bar = (f: number): void => { if (ticket === this.ticket) this.ui.setLoading(from + (1 - from) * f); };
    bar(0.05);
    await this.prepare(m, (f) => bar(0.05 + 0.65 * f));
    if (ticket !== this.ticket) return false;
    bar(0.75);
    await nextPaint(); // building blocks the main thread: let the bar show first
    if (ticket !== this.ticket) return false;
    this.current = m;
    const done = await this.game.loadAsync(m.level);
    if (!done || ticket !== this.ticket) return false;
    this.game.attract();
    this.game.renderFrame(); // compiles what is left while the bar still covers the screen
    bar(1);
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
    this.ui.setLoading(null);
    this.game.suspended = true; // the title (and level select reached from it) is opaque
    this.game.attract();
    const cont = this.continueLevel();
    this.prefetch(cont ?? LEVELS[0] ?? DEV_LEVELS[0] ?? null);
    this.ui.showTitle({ continueLevel: cont ? metaOf(cont) : null, levels: LEVELS.map(metaOf), progress: this.save.progress });
  }

  private async openIntro(m: LevelModule): Promise<void> {
    this.state = 'loading';
    this.pending = null;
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
    this.game.suspended = false;
    this.game.attract();
    this.ui.showLevelIntro(metaOf(m));
    this.ui.setLoading(null);
  }

  private async beginPlay(): Promise<void> {
    const m = this.current;
    if (!m) return;
    this.state = 'playing';
    this.game.suspended = false;
    this.ui.showPlaying(metaOf(m));
    this.audio.setPaused(false);
    this.game.play(true);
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
    this.audio.setPaused(true);
    this.ui.showPause(metaOf(m));
  }

  /** R while playing: fresh level, keep pointer lock, timer re-armed. Its files are in memory. */
  private restartInPlace(): void {
    const m = this.current;
    if (!m || this.state !== 'playing') return;
    this.game.load(m.level);
    this.game.play(true);
    this.ui.showPlaying(metaOf(m));
  }

  private onLockChange(locked: boolean): void {
    if (!locked && this.state === 'playing') this.pauseGame();
  }

  private onLevelComplete(timeMs: number): void {
    const m = this.current;
    if (!m || this.state === 'test') return;
    this.state = 'complete';
    this.game.input.exitLock();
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
    this.ui.showLevelComplete(
      { level: metaOf(m), timeMs, bestMs: prevBest, isNewBest, hasNext: !!this.nextOf(m) },
      this.save.playerName,
    );
    this.pending = { levelId: m.level.id, timeMs, busy: false, sentName: null };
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
    this.audio.unlock();
    const m = this.continueLevel() ?? LEVELS[0] ?? DEV_LEVELS[0];
    if (m) void this.openIntro(m);
  }

  onSelectLevel(levelId: string): void {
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
    if (!m) return;
    this.audio.unlock();
    this.game.load(m.level);
    this.pending = null;
    void this.beginPlay();
  }

  onQuitToTitle(): void {
    this.game.input.exitLock();
    this.audio.setPaused(false);
    this.showTitle();
  }

  onNextLevel(): void {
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
    this.game.attract();
    this.game.suspended = true; // opaque ending screen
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
    this.save.settings = s;
    writeSave(this.save);
    if (langChanged) {
      setLang(s.lang);
      this.ui.setLang(s.lang);
      this.game?.refreshText();
    }
    this.game?.applySettings(s);
    this.audio.setMasterVolume(s.masterVolume);
    this.audio.setMusic(s.music);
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
        this.game.suspended = false;
        if (!(await this.game.loadAsync(m.level))) return;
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
