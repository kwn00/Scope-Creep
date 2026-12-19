/** Boot loading overlay. Visually identical to the static #sc-boot splash in index.html so the hand-off is seamless. */
import { h } from './dom';
import { LOADING_QUIPS, pick, t } from './strings';

export class Loading {
  readonly el: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly label: HTMLElement;
  private readonly quip: HTMLElement;
  private progress: number | null = null;
  private visible = true;
  private hideTimer = 0;
  /** True once the App has driven the bar with a number at least once. */
  used = false;

  constructor() {
    this.fill = h('span', { class: 'sc-loading__fill' });
    this.label = h('span', { class: 'sc-loading__pct sc-mono' });
    this.quip = h('span', { class: 'sc-loading__quip' });
    this.el = h(
      'div',
      { class: 'sc-loading is-indeterminate', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' },
      h(
        'div',
        { class: 'sc-loading__inner' },
        h('div', { class: 'sc-loading__word', 'aria-hidden': 'true' }, h('span', null, 'SCOPE'), h('span', { class: 'sc-loading__word-b' }, 'CREEP')),
        h('div', { class: 'sc-loading__track' }, this.fill),
        h('div', { class: 'sc-loading__meta' }, this.quip, this.label),
      ),
    );
    this.relocalize();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  set(progress: number | null): void {
    if (progress == null) {
      this.hide();
      return;
    }
    this.used = true;
    const p = Math.max(0, Math.min(1, progress));
    this.progress = p;
    clearTimeout(this.hideTimer);
    this.visible = true;
    this.el.hidden = false;
    this.el.classList.remove('is-done', 'is-indeterminate');
    this.fill.style.transform = `scaleX(${p.toFixed(4)})`;
    this.el.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    this.relocalize();
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.el.classList.add('is-done');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.visible) this.el.hidden = true;
    }, 500);
  }

  relocalize(): void {
    const p = this.progress;
    this.el.setAttribute('aria-label', t('loading'));
    this.label.textContent = p == null ? '' : `${Math.round(p * 100)}%`;
    this.quip.textContent = p == null ? t('loading') : pick(LOADING_QUIPS, Math.min(LOADING_QUIPS.length - 1, Math.floor(p * LOADING_QUIPS.length)));
  }
}
