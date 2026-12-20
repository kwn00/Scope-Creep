/**
 * Scope Creep UI — vanilla DOM overlays above the engine's canvas.
 *
 * Layering inside the fixed overlay (pointer-events only where interactive):
 *   HUD < screens (title/levels/intro/pause/complete/ending) < settings modal < toasts < loading
 *
 * Extra (optional) hook for the App: the overlay dispatches a bubbling
 *   CustomEvent<'uiClick' | 'uiHover'>('scopecreep:sfx')
 * on the mount root when buttons are clicked/hovered, so UI sounds can be wired without
 * the UI depending on the audio module.
 */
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
import { Loading } from './loading';
import { completeScreen, type NameState } from './screens/complete';
import { endingScreen } from './screens/ending';
import { introScreen } from './screens/intro';
import { levelSelectScreen } from './screens/levelSelect';
import { pauseScreen } from './screens/pause';
import { titleScreen } from './screens/title';
import { SettingsModal } from './settings';
import { Toasts } from './toasts';

type ScreenKind = 'none' | 'title' | 'levels' | 'intro' | 'playing' | 'pause' | 'complete' | 'ending';

const LEAVE_MS = 280;

const NOOP_EVENTS: UIEvents = {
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

class ScopeUI {
  private root: HTMLElement | null = null;
  private events: UIEvents = NOOP_EVENTS;
  private settings: Settings = { ...DEFAULT_SETTINGS };

  private readonly overlay: HTMLElement;
  private readonly screenLayer: HTMLElement;
  private readonly hud = new Hud();
  private readonly toasts = new Toasts();
  private readonly loading = new Loading();
  private readonly modal: SettingsModal;

  private kind: ScreenKind = 'none';
  private screenKey = '';
  private view: ScreenView | null = null;
  private render: (() => ScreenView | null) | null = null;

  private titleInfo: TitleInfo | null = null;
  private levelsCache: { levels: LevelMeta[]; progress: Progress } | null = null;
  private lbOpen: string | null = null;
  private readonly lb = new Map<string, LbState>();
  private submit: { state: SubmitState; rank?: number } = { state: 'idle' };
  private name: NameState = { value: '', sent: null };

  private lastHover: Element | null = null;
  private lastHoverAt = 0;

  private readonly ctx: ScreenCtx;

  constructor() {
    this.modal = new SettingsModal({ get: () => this.settings, change: (s) => this.changeSettings(s) });
    this.screenLayer = h('div', { class: 'sc-screens' });
    this.overlay = h(
      'div',
      { class: 'sc-ui', 'data-screen': 'none' },
      this.hud.el,
      this.screenLayer,
      this.modal.el,
      this.toasts.el,
      this.loading.el,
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
    };

    this.overlay.addEventListener('click', (e) => this.onOverlayClick(e));
    this.overlay.addEventListener('pointerover', (e) => this.onOverlayHover(e));
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  mount(root: HTMLElement, events: UIEvents, settings: Settings): void {
    this.root = root;
    this.events = events;
    this.settings = { ...settings };
    this.hud.setTimerVisible(settings.showTimer);
    this.applyLang(settings.lang, false);
    root.appendChild(this.overlay);
    // Hand off from the static pre-JS splash in index.html (same look as the loading overlay).
    document.getElementById('sc-boot')?.remove();
  }

  setLang(lang: Lang): void {
    if (this.settings.lang === lang && getLang() === lang && document.documentElement.lang === lang) return;
    this.settings = { ...this.settings, lang };
    this.applyLang(lang, true);
  }

  // ───────────────────────────── screens ─────────────────────────────

  showTitle(info: TitleInfo): void {
    this.titleInfo = info;
    this.levelsCache = { levels: info.levels, progress: info.progress };
    this.show('title', 'title', () => titleScreen(this.ctx, info), 'off', true);
  }

  showLevelSelect(levels: LevelMeta[], progress: Progress): void {
    this.levelsCache = { levels, progress };
    if (this.kind !== 'levels') this.lbOpen = null;
    this.show(
      'levels',
      'levels',
      () => levelSelectScreen(this.ctx, levels, progress, this.lbOpen, (id) => (this.lbOpen = id)),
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
    this.loadingAutoHide();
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
    this.loading.set(progress);
  }

  // ───────────────────────────── internals ─────────────────────────────

  private show(kind: ScreenKind, key: string, render: () => ScreenView | null, hud: HudMode, alwaysRerender = false): void {
    this.loadingAutoHide();
    if (!alwaysRerender && this.kind === kind && this.screenKey === key) return; // idempotent
    if (this.modal.isOpen) this.modal.close(false);
    this.kind = kind;
    this.screenKey = key;
    this.render = render;
    this.hud.setMode(hud);
    this.overlay.dataset.screen = kind;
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

  private applyLang(lang: Lang, rerender: boolean): void {
    setI18nLang(lang);
    document.documentElement.lang = lang;
    this.overlay.dataset.lang = lang;
    if (!rerender) {
      this.loading.relocalize();
      return;
    }
    this.hud.relocalize();
    this.toasts.relocalize();
    this.loading.relocalize();
    this.modal.relocalize();
    this.rerender();
  }

  /** If the App never drives the loading bar, any screen hides it. */
  private loadingAutoHide(): void {
    if (!this.loading.used && this.loading.isVisible) this.loading.hide();
  }

  private onKey(e: KeyboardEvent): void {
    if (this.modal.isOpen || !this.view?.onKey) return;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    this.view.onKey(e);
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

export function createUI(): UIController {
  const ui = new ScopeUI();
  // Plain closures so callers may pass methods around unbound (e.g. `const { toast } = ui`).
  return {
    mount: (root, events, settings) => ui.mount(root, events, settings),
    setLang: (lang) => ui.setLang(lang),
    showTitle: (info) => ui.showTitle(info),
    showLevelSelect: (levels, progress) => ui.showLevelSelect(levels, progress),
    showLevelIntro: (level) => ui.showLevelIntro(level),
    showPlaying: (level) => ui.showPlaying(level),
    showPause: (level) => ui.showPause(level),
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
  };
}
