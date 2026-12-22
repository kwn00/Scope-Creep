/**
 * Settings: a sheet at the right edge, so that the room beside it shows what every option does. Changes apply at once,
 * there is no "apply". Escape, the backdrop and Done close it. Tabs keep the list short; the last tab is remembered.
 */
import type { Lang, Quality, Settings } from '../types';
import { h, isolateKeys, svg } from './dom';
import type { GraphicsPrefs } from './graphics';
import { ICON } from './icons';
import { keyList } from './screens/title';
import { t, type StringKey } from './strings';

export interface SettingsHost {
  get(): Settings;
  change(next: Settings): void;
  graphics(): GraphicsPrefs;
  changeGraphics(next: GraphicsPrefs): void;
  /** Back to the defaults (language, name and progress stay). */
  reset(): void;
}

type FocusKey = string;
type Tab = 'graphics' | 'controls' | 'audio' | 'general';
const TABS: ReadonlyArray<[Tab, StringKey]> = [['graphics', 'tabGraphics'], ['controls', 'tabControls'], ['audio', 'tabAudio'], ['general', 'tabGeneral']];

export class SettingsModal {
  readonly el: HTMLElement;
  private readonly host: SettingsHost;
  private dialog: HTMLElement | null = null;
  private openFlag = false;
  private returnFocus: HTMLElement | null = null;
  private returnFk: string | undefined;
  private closeTimer = 0;
  private tab: Tab = 'graphics';

  constructor(host: SettingsHost) {
    this.host = host;
    this.el = h('div', { class: 'sc-modal-layer' });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  get isOpen(): boolean {
    return this.openFlag;
  }

  open(): void {
    clearTimeout(this.closeTimer);
    const active = document.activeElement;
    this.returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    this.returnFk = this.returnFocus?.dataset.fk;
    this.openFlag = true;
    this.render(true);
    this.el.classList.add('is-open');
    this.focusFirst();
  }

  /** Focus the selected tab. The layer may still count as hidden in this very frame (its visibility is animated). */
  focusFirst(): void {
    const first = this.dialog?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!first) return;
    first.focus({ preventScroll: true });
    if (document.activeElement === first) return;
    requestAnimationFrame(() => {
      if (this.openFlag && first.isConnected && !this.el.contains(document.activeElement)) first.focus({ preventScroll: true });
    });
  }

  close(restoreFocus = true): void {
    if (!this.openFlag) return;
    this.openFlag = false;
    this.el.classList.remove('is-open');
    const d = this.dialog;
    if (d) {
      d.inert = true;
      d.classList.add('is-leaving');
    }
    this.closeTimer = window.setTimeout(() => {
      if (!this.openFlag) this.el.textContent = '';
    }, 240);
    if (restoreFocus) {
      // The screen underneath may have been rebuilt (language change): fall back to its focus key.
      const target = this.returnFocus?.isConnected
        ? this.returnFocus
        : this.returnFk
          ? document.querySelector<HTMLElement>(`.sc-screen:not(.is-leaving) [data-fk="${this.returnFk}"]`)
          : null;
      target?.focus({ preventScroll: true });
    }
    this.returnFocus = null;
    this.returnFk = undefined;
  }

  /** Re-render (language change), keeping the focused control focused. */
  relocalize(): void {
    if (!this.openFlag) return;
    const fk = (document.activeElement as HTMLElement | null)?.dataset?.fk;
    this.render(false);
    if (fk) this.dialog?.querySelector<HTMLElement>(`[data-fk="${fk}"]`)?.focus({ preventScroll: true });
  }

  private set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    const cur = this.host.get();
    if (cur[key] === value) return;
    this.host.change({ ...cur, [key]: value });
  }

  private setGfx<K extends keyof GraphicsPrefs>(key: K, value: GraphicsPrefs[K]): void {
    const cur = this.host.graphics();
    if (cur[key] !== value) this.host.changeGraphics({ ...cur, [key]: value });
  }

  /** Q / E, shoulder buttons: next tab. */
  cycleTab(step: number): void {
    const i = TABS.findIndex(([id]) => id === this.tab);
    this.showTab(TABS[(i + step + TABS.length) % TABS.length][0]);
  }

  private showTab(tab: Tab): void {
    this.tab = tab;
    this.render(false);
    this.dialog?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }

  private rows(): HTMLElement[] {
    const s = this.host.get();
    const g = this.host.graphics();
    const low = s.quality === 'low';
    switch (this.tab) {
      case 'graphics':
        return [
          this.row(
            t('quality'),
            this.segmented<Quality>('quality', s.quality, [['low', t('qualityLow')], ['medium', t('qualityMedium')], ['high', t('qualityHigh')], ['ultra', t('qualityUltra')]], (v) => {
              this.set('quality', v);
              this.relocalize(); // options that depend on the tier
            }),
            t('qualityHint'),
            true,
          ),
          this.row(t('renderScale'), this.slider('scale', Math.round(g.renderScale * 100), 50, 100, 5, (v) => `${Math.round(v)}%`, (v) => this.setGfx('renderScale', v / 100)), t('renderScaleHint')),
          this.row(t('fov'), this.slider('fov', s.fov, 60, 100, 1, (v) => `${Math.round(v)}°`, (v) => this.set('fov', v)), t('fovHint')),
          this.row(t('volumetrics'), this.toggle('vol-light', g.volumetrics, (v) => this.setGfx('volumetrics', v), low || s.quality === 'medium'), t('volumetricsHint')),
          this.row(t('motionBlur'), this.toggle('mblur', g.motionBlur, (v) => this.setGfx('motionBlur', v), low), low ? t('needsPipeline') : t('motionBlurHint')),
          this.row(t('grain'), this.toggle('grain', g.grain, (v) => this.setGfx('grain', v), low || s.quality === 'medium')),
        ];
      case 'controls':
        return [
          this.row(t('sensitivity'), this.slider('sens', s.sensitivity, 0.2, 3, 0.05, (v) => `${v.toFixed(2)}×`, (v) => this.set('sensitivity', v))),
          this.row(t('invertY'), this.toggle('invert', s.invertY, (v) => this.set('invertY', v))),
          h('div', { class: 'sc-set-keys' }, h('h3', null, t('keys')), keyList()),
        ];
      case 'audio':
        return [
          this.row(t('volume'), this.slider('vol', Math.round(s.masterVolume * 100), 0, 100, 1, (v) => `${Math.round(v)}%`, (v) => this.set('masterVolume', v / 100))),
          this.row(t('music'), this.toggle('music', s.music, (v) => this.set('music', v))),
        ];
      case 'general':
        return [
          this.row(t('language'), this.segmented<Lang>('lang', s.lang, [['en', 'English'], ['ko', '한국어']], (v) => this.set('lang', v))),
          this.row(t('showTimer'), this.toggle('timer', s.showTimer, (v) => this.set('showTimer', v))),
          h('div', { class: 'sc-set-reset' }, h('button', { class: 'sc-btn sc-btn--quiet', type: 'button', 'data-fk': 'reset', onClick: () => { this.host.reset(); this.relocalize(); } }, svg(ICON.restart), t('resetDefaults'))),
        ];
    }
  }

  private render(animate: boolean): void {
    const titleId = 'sc-settings-title';
    const scroll = this.dialog?.querySelector('.sc-sheet__body')?.scrollTop ?? 0;
    const tabs = TABS.map(([id, key]) =>
      h('button', { class: 'sc-tab', type: 'button', role: 'tab', id: `sc-tab-${id}`, 'aria-selected': id === this.tab ? 'true' : 'false', 'aria-controls': 'sc-set-panel', tabindex: id === this.tab ? '0' : '-1', 'data-fk': `tab-${id}`, onClick: () => this.showTab(id) }, t(key)),
    );
    const body = h('div', { class: 'sc-sheet__body', role: 'tabpanel', id: 'sc-set-panel', 'aria-labelledby': `sc-tab-${this.tab}` }, this.rows());
    const dialog = h(
      'div',
      { class: `sc-sheet${animate ? '' : ' no-anim'}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      h('header', { class: 'sc-sheet__head' }, h('h2', { id: titleId }, t('settings')), h('button', { class: 'sc-iconbtn', type: 'button', 'aria-label': t('close'), 'data-fk': 'close', onClick: () => this.close() }, svg(ICON.x))),
      h('div', { class: 'sc-tabs', role: 'tablist', 'aria-labelledby': titleId }, tabs),
      body,
      h('footer', { class: 'sc-sheet__foot' }, h('small', null, t('settingsSub')), h('button', { class: 'sc-btn sc-btn--primary', type: 'button', 'data-fk': 'done', onClick: () => this.close() }, t('done'))),
    );
    const backdrop = h('div', { class: 'sc-modal-backdrop', onClick: () => this.close() });
    this.el.textContent = '';
    this.el.append(backdrop, dialog);
    this.dialog = dialog;
    body.scrollTop = scroll;
  }

  private row(label: string, control: HTMLElement, hint?: string, wide = false): HTMLElement {
    const id = control.dataset.labelFor;
    return h(
      'div',
      { class: `sc-set-row${wide ? ' sc-set-row--wide' : ''}` },
      h('div', { class: 'sc-set-row__label' }, id ? h('label', { for: id }, label) : h('span', { id: `${control.dataset.labelId ?? ''}` }, label), hint ? h('small', null, hint) : null),
      control,
    );
  }

  private slider(
    fk: FocusKey,
    value: number,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
    onChange: (v: number) => void,
  ): HTMLElement {
    const id = `sc-set-${fk}`;
    const out = h('output', { class: 'sc-range__val', for: id }, fmt(value));
    const input = h('input', {
      id,
      class: 'sc-range__input',
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
      'data-fk': fk,
    });
    const paint = (v: number) => input.style.setProperty('--fill', `${(((v - min) / (max - min)) * 100).toFixed(2)}%`);
    paint(value);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = fmt(v);
      paint(v);
      onChange(v);
    });
    isolateKeys(input);
    const wrap = h('div', { class: 'sc-range' }, input, out);
    wrap.dataset.labelFor = id;
    return wrap;
  }

  private toggle(fk: FocusKey, on: boolean, onChange: (v: boolean) => void, disabled = false): HTMLElement {
    const labelId = `sc-set-${fk}-label`;
    const btn = h(
      'button',
      { class: 'sc-switch', type: 'button', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-labelledby': labelId, 'data-fk': fk, disabled },
      h('span', { class: 'sc-switch__track' }, h('span', { class: 'sc-switch__thumb' })),
      h('span', { class: 'sc-switch__text' }, on ? t('on') : t('off')),
    );
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('aria-checked') !== 'true';
      btn.setAttribute('aria-checked', next ? 'true' : 'false');
      (btn.querySelector('.sc-switch__text') as HTMLElement).textContent = next ? t('on') : t('off');
      onChange(next);
    });
    btn.dataset.labelId = labelId;
    return btn;
  }

  private segmented<V extends string>(fk: FocusKey, value: V, options: Array<[V, string]>, onChange: (v: V) => void): HTMLElement {
    const labelId = `sc-set-${fk}-label`;
    const group = h('div', { class: 'sc-seg', role: 'radiogroup', 'aria-labelledby': labelId });
    const buttons = options.map(([v, label]) =>
      h('button', { class: 'sc-seg__opt', type: 'button', role: 'radio', 'aria-checked': v === value ? 'true' : 'false', 'data-fk': `${fk}-${v}`, lang: fk === 'lang' ? v : undefined }, label),
    );
    buttons.forEach((b, i) => {
      b.addEventListener('click', () => {
        buttons.forEach((o, j) => o.setAttribute('aria-checked', i === j ? 'true' : 'false'));
        onChange(options[i][0]);
      });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[n].focus();
        buttons[n].click();
      });
    });
    group.append(...buttons);
    group.dataset.labelId = labelId;
    return group;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.openFlag || !this.dialog) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    const tab = (e.target as HTMLElement | null)?.closest('[role="tab"]');
    if (tab && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopPropagation();
      this.cycleTab(e.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (e.key === 'Tab') {
      // Minimal focus trap.
      const f = Array.from(this.dialog.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.hasAttribute('disabled') && x.tabIndex >= 0);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
}
