/**
 * What the player sees while the game is not ready to be seen.
 *
 *   still   the first frame of the title scene as a picture. It is on screen from the first paint (index.html) and
 *           lies under the title menu until the live scene, which starts with the very same frame, fades in.
 *   doors   the lift between two floors: doors close, the ticket and the real loading progress show on them, doors
 *           open on a level that is loaded, lit and drawn. Nothing half finished is ever visible.
 */
import type { LevelMeta } from '../types';
import { h, prefersReducedMotion, svg } from './dom';
import { markSvg } from './brand';
import { LOADING_QUIPS, pick, t, txt } from './strings';

const CLOSE_MS = 620;
const OPEN_MS = 900;

const wait = (ms: number): Promise<void> => new Promise((res) => window.setTimeout(res, ms));

export class Cover {
  readonly el: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly key: HTMLElement;
  private readonly name: HTMLElement;
  private readonly lead: HTMLElement;
  private readonly quip: HTMLElement;
  private readonly pct: HTMLElement;
  private level: LevelMeta | null = null;
  private shut = false;
  private ready: Promise<void> = Promise.resolve();
  private progress = 0;
  private seq = 0;
  private quips = 0;
  /** The doors begin to open: what is behind them may be used from now on. */
  onOpen: (() => void) | null = null;

  constructor() {
    this.fill = h('i');
    this.bar = h('div', { class: 'sc-doors__bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, this.fill);
    this.key = h('span', { class: 'sc-doors__key' });
    this.name = h('span', { class: 'sc-doors__name' });
    this.lead = h('span', { class: 'sc-doors__lead' });
    this.quip = h('span');
    this.pct = h('span', { class: 'sc-num' });
    this.el = h(
      'div',
      { class: 'sc-doors' },
      h('div', { class: 'sc-doors__leaf sc-doors__leaf--l' }, h('div', { class: 'sc-doors__art' })),
      h('div', { class: 'sc-doors__leaf sc-doors__leaf--r' }, h('div', { class: 'sc-doors__art' })),
      h(
        'div',
        { class: 'sc-doors__plate' },
        h('div', { class: 'sc-doors__head' }, svg(markSvg(), 'sc-mark'), this.lead),
        // where the lift is going is read out once; the progress bar tells how far it is to those who ask
        h('div', { class: 'sc-doors__floor', 'aria-live': 'polite' }, this.key, this.name),
        this.bar,
        h('div', { class: 'sc-doors__meta', 'aria-hidden': 'true' }, this.quip, this.pct),
      ),
    );
    this.el.hidden = true;
  }

  get closed(): boolean {
    return this.shut;
  }

  /** Close the doors in front of the current picture. Resolves when nothing behind them is visible any more. */
  close(level: LevelMeta | null): Promise<void> {
    this.level = level;
    this.progress = 0;
    this.quips = (this.quips + 1) % 97;
    this.paint();
    if (this.shut) return this.ready;
    this.shut = true;
    this.seq++;
    this.el.hidden = false;
    void this.el.offsetWidth; // start the transition from the open position
    this.el.classList.add('is-shut');
    this.ready = wait(prefersReducedMotion() ? 220 : CLOSE_MS);
    return this.ready;
  }

  /** Loading progress 0 … 1, never backwards. */
  set(p: number): void {
    const v = Math.max(this.progress, Math.min(1, p));
    if (v === this.progress && v > 0) return;
    this.progress = v;
    this.paint();
  }

  /** Open on whatever is behind. */
  async open(): Promise<void> {
    if (!this.shut) return;
    const seq = this.seq;
    await this.ready;
    if (seq !== this.seq || !this.shut) return;
    this.shut = false;
    this.el.classList.remove('is-shut');
    this.onOpen?.();
    await wait(prefersReducedMotion() ? 260 : OPEN_MS);
    if (!this.shut) this.el.hidden = true;
  }

  relocalize(): void {
    this.paint();
  }

  private paint(): void {
    const l = this.level;
    this.lead.textContent = l ? t('goingTo') : t('brand');
    this.key.textContent = l?.ticket ?? '';
    this.name.textContent = l ? txt(l.title) : t('setting');
    const pc = Math.round(this.progress * 100);
    this.fill.style.transform = `scaleX(${this.progress.toFixed(3)})`;
    this.pct.textContent = `${pc}%`;
    this.bar.setAttribute('aria-valuenow', String(pc));
    this.bar.setAttribute('aria-label', t('loading'));
    const n = LOADING_QUIPS.length;
    this.quip.textContent = pick(LOADING_QUIPS, this.quips + Math.min(n - 1, Math.floor(this.progress * 3)));
  }
}

/** The still picture under the title, and the thin line that says the live scene is on its way. */
export class StillLayer {
  readonly el: HTMLElement;
  private readonly bar: HTMLElement;
  private hideTimer = 0;

  /**
   * `boot`: the splash of index.html; its picture is adopted so that nothing flickers when the script takes over. `wide` and `tall`
   * for windows on both sides of 17:10: the camera of the title keeps the whole word in view and shows more above and below it instead.
   */
  constructor(wide: string, tall: string, boot: HTMLElement | null) {
    const img = boot?.querySelector('picture') ?? h('picture', null, h('source', { srcset: wide, media: '(min-aspect-ratio: 17/10)' }), h('img', { src: tall, alt: '' }));
    img.querySelector('img')!.className = 'sc-still__img';
    this.bar = h('i');
    this.el = h('div', { class: 'sc-still', 'aria-hidden': 'true' }, img, h('div', { class: 'sc-still__bar' }, this.bar));
    boot?.remove();
  }

  show(instant = false): void {
    clearTimeout(this.hideTimer);
    this.el.hidden = false;
    this.el.classList.toggle('no-anim', instant);
    void this.el.offsetWidth;
    this.el.classList.remove('is-gone');
  }

  /** Cross-fade to what is behind it. */
  fade(): void {
    this.el.classList.remove('no-anim');
    this.el.classList.add('is-gone');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.el.hidden = true;
    }, 1600);
  }

  progress(p: number | null): void {
    this.el.classList.toggle('is-loading', p !== null && p < 1);
    if (p !== null) this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, p)).toFixed(3)})`;
  }
}
