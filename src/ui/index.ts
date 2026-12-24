/**
 * Scope Creep UI: vanilla DOM overlays above the engine's canvas.
 *
 * Layering inside the fixed overlay (pointer-events only where interactive):
 *   still picture of the title < HUD < screens < toasts < lift doors < settings sheet
 *
 * Extra (optional) hook for the App: the overlay dispatches a bubbling
 *   CustomEvent<'uiClick' | 'uiHover'>('scopecreep:sfx')
 * on the mount root when buttons are clicked/hovered, so UI sounds can be wired without
 * the UI depending on the audio module.
 */
import './fonts/fonts.css';
import './style.css';

import { getLang, setLang as setI18nLang } from '../i18n';
import type {
  CrosshairState,
  EndingSummary,
  Lang,
  LeaderboardRow,
  LevelMeta,
  LevelResult,
  Progress,
  Settings,
  Txt,
  UIController,
  UIEvents,
} from '../types';
import type { LbState, ScreenCtx, ScreenView, SubmitState, TitleInfo } from './context';
import { h } from './dom';
import { Hud, type HudMode } from './hud';
import { Cover, StillLayer } from './cover';
import { loadGraphics, defaultGraphics, saveGraphics, type GraphicsPrefs } from './graphics';
import { Gamepads, moveFocus, ownsKey, type Dir } from './nav';
import { preload, still, thumb } from './media';
import titleStill from '../title/still.webp';
import titleTall from '../title/still-tall.webp';
import { completeScreen, type NameState } from './screens/complete';
import { endingScreen } from './screens/ending';
import { introScreen } from './screens/intro';
import { levelSelectScreen, type DirectoryState } from './screens/levelSelect';
import { pauseScreen } from './screens/pause';
import { titleScreen } from './screens/title';
import { SettingsModal } from './settings';
import { Toasts } from './toasts';

type ScreenKind = 'none' | 'title' | 'levels' | 'intro' | 'playing' | 'pause' | 'complete' | 'ending';

const LEAVE_MS = 320;

/** What the app may do beyond the shared contract (src/types.ts). */
export interface ScopeUI extends UIController {
  /** Close the lift doors in front of the picture; resolves when they are shut. `setLoading(p)` moves the bar on them. */
  closeDoors(level: LevelMeta | null): Promise<void>;
  readonly doorsClosed: boolean;
  /** The live title scene is running: cross-fade the still picture away. */
  titleLive(): void;
  /** Progress of the live title scene, null when it is not coming (the still picture stays). */
  titleProgress(p: number | null): void;
  /** Back to the still picture (the live scene cannot run). */
  titleStill(): void;
  /** The level is over and the lift leaves: only the final time stays on the screen until the results. */
  leaving(): void;
  /** Test mode and tools: no picture over the canvas, ever. */
  withoutStill(): void;
  /** The graphics tier was changed by a measurement, not in the settings. */
  setQuality(quality: Settings['quality']): void;
  /** Dip the picture to black (true) and back; resolves when it is done. */
  dip(down: boolean): Promise<void>;
  graphics(): GraphicsPrefs;
}

export interface ScopeUIEvents extends UIEvents {
  onGraphicsChanged?(p: GraphicsPrefs): void;
  /** A full-size screen covers the picture (true) or uncovers it. */
  onScreenCovered?(covered: boolean): void;
}

export type { GraphicsPrefs } from './graphics';

const NOOP_EVENTS: ScopeUIEvents = {
  onStart() {},
  onSelectLevel() {},
  onIntroDismissed() {},
  onResume() {},
  onRestart() {},
  onQuitToTitle() {},
  onNextLevel() {},
  onSubmitName() {},
  onSettingsChanged() {},
  onOpenLeaderboard() {},
};

const DEFAULT_SETTINGS: Settings = {
  lang: getLang(),
  sensitivity: 1,
  invertY: false,
  fov: 75,
  quality: 'high',
  masterVolume: 0.8,
  music: true,
  showTimer: true,
};

class Interface {
  private root: HTMLElement | null = null;
  private events: ScopeUIEvents = NOOP_EVENTS;
  private settings: Settings = { ...DEFAULT_SETTINGS };

  private readonly overlay: HTMLElement;
  private readonly screenLayer: HTMLElement;
  private readonly hud = new Hud();
  private readonly toasts = new Toasts();
  private readonly dipEl = h('div', { class: 'sc-dip', 'aria-hidden': 'true' });
  private readonly doors = new Cover();
  private stillLayer: StillLayer | null = null;
  /** The title scene is running behind its menu: no still picture in front of it. */
  private live = false;
  private gfx: GraphicsPrefs = loadGraphics();
  private readonly modal: SettingsModal;

  private kind: ScreenKind = 'none';
  private screenKey = '';
  private view: ScreenView | null = null;
  private render: (() => ScreenView | null) | null = null;

  private titleInfo: TitleInfo | null = null;
  private levelsCache: { levels: LevelMeta[]; progress: Progress } | null = null;
  private readonly directory: DirectoryState = { level: null, board: false };
  private readonly lb = new Map<string, LbState>();
  private submit: { state: SubmitState; rank?: number } = { state: 'idle' };
  private name: NameState = { value: '', sent: null };

  private lastHover: Element | null = null;
  private lastHoverAt = 0;

  private readonly ctx: ScreenCtx;

  constructor() {
    this.modal = new SettingsModal({
      get: () => this.settings,
      change: (s) => this.changeSettings(s),
      graphics: () => this.gfx,
      changeGraphics: (g) => this.changeGraphics(g),
      reset: () => {
        this.changeSettings({ ...DEFAULT_SETTINGS, lang: this.settings.lang, quality: this.settings.quality });
        this.changeGraphics(defaultGraphics());
      },
    });
    this.screenLayer = h('div', { class: 'sc-screens' });
    this.overlay = h(
      'div',
      { class: 'sc-ui', 'data-screen': 'none' },
      this.dipEl,
      this.hud.el,
      this.screenLayer,
      this.toasts.el,
      this.doors.el,
      this.modal.el,
    );

    const self = this;
    this.ctx = {
      get events() {
        return self.events;
      },
      settings: () => this.settings,
      changeSettings: (s) => this.changeSettings(s),
      openSettings: () => this.modal.open(),
      goTitle: () => {
        if (this.titleInfo) this.showTitle(this.titleInfo);
        else this.events.onQuitToTitle();
      },
      goLevelSelect: () => {
        if (this.levelsCache) this.showLevelSelect(this.levelsCache.levels, this.levelsCache.progress);
      },
      canLevelSelect: () => !!this.levelsCache && this.levelsCache.levels.length > 0,
      leaderboard: (id) => this.lb.get(id) ?? 'loading',
      submitState: () => this.submit,
      elapsed: () => this.hud.seconds,
    };

    this.overlay.addEventListener('click', (e) => this.onOverlayClick(e));
    this.overlay.addEventListener('pointerover', (e) => this.onOverlayHover(e));
    window.addEventListener('keydown', (e) => this.onKey(e));
    // the focus ring belongs to the keyboard and the pad: a mouse user does not see it until a key is pressed
    this.overlay.addEventListener('pointerdown', () => this.overlay.classList.remove('is-keys'));
    this.doors.onOpen = () => this.release();
    new Gamepads({
      active: () => !this.doors.closed && (this.modal.isOpen || (this.kind !== 'playing' && this.kind !== 'none')),
      move: (d) => this.navigate(d, true),
      accept: () => {
        const a = document.activeElement;
        if (this.kind === 'intro' && !this.modal.isOpen) this.view?.el.click();
        else if (a instanceof HTMLElement && this.overlay.contains(a)) {
          // a screen may want Enter for itself (directory: straight to the floor)
          if (this.dispatchKey('Enter')) a.click();
        }
        else this.navigate('down', false);
      },
      back: () => this.dispatchKey('Escape'),
      start: () => {
        if (this.kind === 'pause' && !this.modal.isOpen && !this.doors.closed) this.events.onResume();
      },
      seen: () => this.overlay.classList.add('is-keys'),
    });
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  mount(root: HTMLElement, events: ScopeUIEvents, settings: Settings): void {
    this.root = root;
    this.events = events;
    this.settings = { ...settings };
    this.hud.setTimerVisible(settings.showTimer);
    this.applyLang(settings.lang, false);
    // the splash of index.html already shows the picture: take it over
    this.stillLayer = new StillLayer(titleStill, titleTall, document.getElementById('sc-boot'));
    this.overlay.prepend(this.stillLayer.el);
    root.appendChild(this.overlay);
  }

  setLang(lang: Lang): void {
    if (this.settings.lang === lang && getLang() === lang && document.documentElement.lang === lang) return;
    this.settings = { ...this.settings, lang };
    this.applyLang(lang, true);
  }

  /** The game has found a graphics tier that suits this machine better. */
  setQuality(quality: Settings['quality']): void {
    if (this.settings.quality !== quality) this.settings = { ...this.settings, quality };
  }

  // ───────────────────────────── screens ─────────────────────────────

  showTitle(info: TitleInfo): void {
    this.titleInfo = info;
    this.levelsCache = { levels: info.levels, progress: info.progress };
    if (!this.live) this.stillLayer?.show(this.kind === 'none');
    this.show('title', 'title', () => titleScreen(this.ctx, info), 'off', true);
    for (const l of info.levels) void preload(thumb(l.id));
  }

  showLevelSelect(levels: LevelMeta[], progress: Progress): void {
    this.levelsCache = { levels, progress };
    if (this.kind !== 'levels') this.directory.level = null;
    this.show(
      'levels',
      'levels',
      () => levelSelectScreen(this.ctx, levels, progress, this.directory),
      'off',
      true,
    );
  }

  showLevelIntro(level: LevelMeta): void {
    this.hud.setLevel(level);
    this.toasts.clear();
    this.show('intro', `intro:${level.id}`, () => introScreen(this.ctx, level), 'off');
  }

  showPlaying(level: LevelMeta): void {
    this.hud.setLevel(level);
    this.show('playing', `playing:${level.id}`, () => null, 'play');
  }

  showPause(level: LevelMeta): void {
    this.hud.setLevel(level);
    this.show('pause', `pause:${level.id}`, () => pauseScreen(this.ctx, level), 'paused');
  }

  /** The level is over, the lift takes the player away: nothing but the final time over the picture. */
  leaving(): void {
    this.hud.setMode('ride');
  }

  showLevelComplete(result: LevelResult, playerName: string | null): void {
    this.submit = { state: 'idle' };
    this.name = { value: (playerName ?? '').slice(0, 16), sent: null };
    this.hud.setHoldInfo(null);
    this.hud.setCrosshair('idle');
    this.show('complete', `complete:${result.level.id}:${result.timeMs}`, () => completeScreen(this.ctx, result, this.name), 'off', true);
  }

  showEnding(summary: EndingSummary): void {
    this.toasts.clear();
    this.show('ending', 'ending', () => endingScreen(this.ctx, summary), 'off', true);
  }

  showSettings(): void {
    this.modal.open();
  }

  // ───────────────────────────── HUD (hot path) ─────────────────────────────

  setTimer(seconds: number): void {
    this.hud.setTimer(seconds);
  }

  setCrosshair(state: CrosshairState): void {
    this.hud.setCrosshair(state);
  }

  setHoldInfo(info: { scale: number; massKg: number } | null): void {
    this.hud.setHoldInfo(info);
  }

  toast(text: Txt, opts?: { ms?: number; kind?: 'hint' | 'memo' | 'warn' | 'good' }): void {
    this.toasts.show(text, opts);
  }

  clearToasts(): void {
    this.toasts.clear();
  }

  // ───────────────────────────── leaderboard ─────────────────────────────

  setLeaderboard(levelId: string, rows: LeaderboardRow[] | 'loading' | 'offline'): void {
    this.lb.set(levelId, Array.isArray(rows) ? rows.slice(0, 10) : rows);
    this.view?.onLeaderboard?.(levelId);
  }

  setSubmitState(state: SubmitState, rank?: number): void {
    this.submit = { state, rank };
    if (state === 'sent') this.name.sent = this.name.value.trim();
    this.view?.onSubmitState?.();
  }

  setLoading(progress: number | null): void {
    if (progress === null) void this.doors.open();
    else this.doors.set(progress);
  }

  closeDoors(level: LevelMeta | null): Promise<void> {
    if (level) void preload(still(level.id));
    // Nobody sees what is behind the doors: it must not take a key, a click or the pad. release() undoes it.
    if (this.modal.isOpen) this.modal.close(false);
    this.screenLayer.inert = true;
    const a = document.activeElement;
    if (a instanceof HTMLElement && this.screenLayer.contains(a)) a.blur();
    return this.doors.close(level);
  }

  /** The doors open: the screen behind them, by now mostly another one, takes keys again. */
  private release(): void {
    this.screenLayer.inert = false;
    const first = this.view?.initialFocus;
    if (first && !this.modal.isOpen && (!document.activeElement || document.activeElement === document.body)) first.focus({ preventScroll: true });
  }

  get doorsClosed(): boolean {
    return this.doors.closed;
  }

  titleLive(): void {
    this.stillLayer?.progress(null);
    if (this.kind !== 'title' && this.kind !== 'levels') return;
    this.live = true;
    this.stillLayer?.fade();
  }

  titleProgress(p: number | null): void {
    this.stillLayer?.progress(p);
  }

  titleStill(): void {
    this.live = false;
    if (this.kind === 'title' || this.kind === 'levels') this.stillLayer?.show();
  }

  withoutStill(): void {
    this.stillLayer?.el.remove();
    this.stillLayer = null;
  }

  dip(down: boolean): Promise<void> {
    this.dipEl.classList.toggle('is-down', down);
    return new Promise((res) => window.setTimeout(res, down ? 280 : 700));
  }

  graphics(): GraphicsPrefs {
    return this.gfx;
  }

  // ───────────────────────────── internals ─────────────────────────────

  private show(kind: ScreenKind, key: string, render: () => ScreenView | null, hud: HudMode, alwaysRerender = false): void {
    if (!alwaysRerender && this.kind === kind && this.screenKey === key) return; // idempotent
    if (this.modal.isOpen) this.modal.close(false);
    if (kind !== 'playing' && kind !== 'pause') this.toasts.clear(); // hints belong to the room they were given in
    if ((kind === 'levels') !== (this.kind === 'levels')) this.events.onScreenCovered?.(kind === 'levels');
    this.kind = kind;
    this.screenKey = key;
    this.render = render;
    this.hud.setMode(hud);
    this.overlay.dataset.screen = kind;
    if (kind !== 'title' && kind !== 'levels') {
      this.live = false;
      this.stillLayer?.fade();
    }
    this.mountView(render(), true);
  }

  private mountView(view: ScreenView | null, animate: boolean): void {
    const prev = this.view;
    if (prev) {
      prev.destroy?.();
      prev.el.inert = true;
      if (animate) {
        prev.el.classList.add('is-leaving');
        window.setTimeout(() => prev.el.remove(), LEAVE_MS);
      } else prev.el.remove();
    }
    // Never leave focus on a hidden button: Space/Enter during play would "click" it.
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.overlay.contains(active) && !this.modal.el.contains(active)) active.blur();

    this.view = view;
    if (!view) return;
    if (!animate) view.el.classList.add('no-anim');
    this.screenLayer.appendChild(view.el);
    view.mounted?.();
    if (view.initialFocus && !this.modal.isOpen) view.initialFocus.focus({ preventScroll: true });
  }

  /** Rebuild the current screen in place (language change), keeping keyboard focus. */
  private rerender(): void {
    if (!this.render) return;
    const active = document.activeElement as HTMLElement | null;
    const fk = active && this.screenLayer.contains(active) ? active.dataset.fk : undefined;
    const next = this.render();
    this.mountView(next, false);
    if (fk && next && !this.modal.isOpen) next.el.querySelector<HTMLElement>(`[data-fk="${fk}"]`)?.focus({ preventScroll: true });
  }

  private changeSettings(next: Settings): void {
    const prev = this.settings;
    this.settings = { ...next };
    if (next.showTimer !== prev.showTimer) this.hud.setTimerVisible(next.showTimer);
    if (next.lang !== prev.lang) this.applyLang(next.lang, true);
    this.events.onSettingsChanged({ ...this.settings });
  }

  private changeGraphics(next: GraphicsPrefs): void {
    this.gfx = { ...next };
    saveGraphics(this.gfx);
    this.events.onGraphicsChanged?.({ ...this.gfx });
  }

  private applyLang(lang: Lang, rerender: boolean): void {
    setI18nLang(lang);
    document.documentElement.lang = lang;
    this.overlay.dataset.lang = lang;
    this.doors.relocalize();
    if (!rerender) return;
    this.hud.relocalize();
    this.toasts.relocalize();
    this.modal.relocalize();
    this.rerender();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || this.doors.closed) return;
    const menu = this.modal.isOpen || (this.kind !== 'playing' && this.kind !== 'none');
    if (menu && (e.key === 'Tab' || e.key.startsWith('Arrow'))) this.overlay.classList.add('is-keys');
    if (!this.modal.isOpen && !e.defaultPrevented) this.view?.onKey?.(e);
    if (!menu || e.defaultPrevented || !e.key.startsWith('Arrow')) return;
    const dir = e.key.slice(5).toLowerCase() as Dir;
    if (ownsKey(document.activeElement, dir)) return;
    e.preventDefault();
    this.navigate(dir, false);
  }

  /** Move the focus on the layer that is on top. `pad`: a slider under the focus takes left / right itself. */
  private navigate(dir: Dir, pad: boolean): void {
    const a = document.activeElement;
    if (pad && ownsKey(a, dir)) {
      if (a instanceof HTMLInputElement && a.type === 'range') {
        if (dir === 'left') a.stepDown();
        else a.stepUp();
        a.dispatchEvent(new Event('input', { bubbles: true }));
      } else this.dispatchKey(dir === 'left' ? 'ArrowLeft' : 'ArrowRight');
      return;
    }
    if (this.modal.isOpen) {
      // never let the focus fall back to the screen behind the sheet
      if (!this.modal.el.contains(a)) this.modal.focusFirst();
      else moveFocus(this.modal.el, dir);
    } else if (this.view) moveFocus(this.view.el, dir, this.view.initialFocus ?? null);
  }

  /** False when a handler took the key. */
  private dispatchKey(key: string): boolean {
    return (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  private onOverlayClick(e: MouseEvent): void {
    const btn = (e.target as Element | null)?.closest?.('button');
    if (btn && !btn.disabled) this.sfx('uiClick');
  }

  private onOverlayHover(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    const btn = (e.target as Element | null)?.closest?.('button:not([disabled])') ?? null;
    if (!btn || btn === this.lastHover) {
      this.lastHover = btn;
      return;
    }
    this.lastHover = btn;
    const now = performance.now();
    if (now - this.lastHoverAt < 60) return;
    this.lastHoverAt = now;
    this.sfx('uiHover');
  }

  private sfx(name: 'uiClick' | 'uiHover'): void {
    this.root?.dispatchEvent(new CustomEvent('scopecreep:sfx', { detail: name, bubbles: true }));
  }
}

export function createUI(): ScopeUI {
  const ui = new Interface();
  // Plain closures so callers may pass methods around unbound (e.g. `const { toast } = ui`).
  return {
    mount: (root, events, settings) => ui.mount(root, events, settings),
    setLang: (lang) => ui.setLang(lang),
    setQuality: (q) => ui.setQuality(q),
    showTitle: (info) => ui.showTitle(info),
    showLevelSelect: (levels, progress) => ui.showLevelSelect(levels, progress),
    showLevelIntro: (level) => ui.showLevelIntro(level),
    showPlaying: (level) => ui.showPlaying(level),
    showPause: (level) => ui.showPause(level),
    leaving: () => ui.leaving(),
    showLevelComplete: (result, playerName) => ui.showLevelComplete(result, playerName),
    showEnding: (summary) => ui.showEnding(summary),
    showSettings: () => ui.showSettings(),
    setTimer: (s) => ui.setTimer(s),
    setCrosshair: (s) => ui.setCrosshair(s),
    setHoldInfo: (i) => ui.setHoldInfo(i),
    toast: (text, opts) => ui.toast(text, opts),
    clearToasts: () => ui.clearToasts(),
    setLeaderboard: (id, rows) => ui.setLeaderboard(id, rows),
    setSubmitState: (state, rank) => ui.setSubmitState(state, rank),
    setLoading: (p) => ui.setLoading(p),
    closeDoors: (l) => ui.closeDoors(l),
    get doorsClosed() { return ui.doorsClosed; },
    titleLive: () => ui.titleLive(),
    titleProgress: (p) => ui.titleProgress(p),
    titleStill: () => ui.titleStill(),
    withoutStill: () => ui.withoutStill(),
    dip: (d) => ui.dip(d),
    graphics: () => ui.graphics(),
  };
}
