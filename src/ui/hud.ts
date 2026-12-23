/**
 * In-game HUD: crosshair, ticket and objective, timer, readout of the held object, contextual key hints, and a slight
 * vignette while something enormous is held. Type stands on soft shades instead of boxes, away from the middle.
 * setTimer / setCrosshair / setHoldInfo are called every frame by the engine, so they only touch
 * the DOM when the *displayed* value changes and never allocate on the fast path.
 */
import type { CrosshairState, LevelMeta } from '../types';
import { h, kbd, replaceChildren, type Child } from './dom';
import { formatMass, formatScale, massKey, PAD2 } from './format';
import { t, txt } from './strings';

/** `ride`: the level is over, the lift takes the player away: only the final time stays. */
export type HudMode = 'off' | 'play' | 'paused' | 'ride';
type HintKind = 'intro' | 'grab' | 'hold';

const HINT_MS: Record<HintKind, number> = { intro: 7000, grab: 2800, hold: 4200 };

export class Hud {
  readonly el: HTMLElement;

  private mode: HudMode = 'off';
  private level: LevelMeta | null = null;

  // ticket card
  private readonly ticketKey: HTMLElement;
  private readonly ticketTitle: HTMLElement;
  private readonly ticketObj: HTMLElement;

  // timer
  private readonly timerEl: HTMLElement;
  private readonly mmNode = document.createTextNode('00');
  private readonly ssNode = document.createTextNode('00');
  private readonly csNode = document.createTextNode('00');
  private lastCs = -1;
  private lastTotal = 0;
  private lastSec = -1;
  private lastMin = -1;
  private timerVisible = true;

  // crosshair
  private readonly crosshair: HTMLElement;
  private chState: CrosshairState = 'idle';

  // hold readout
  private readonly holdEl: HTMLElement;
  private readonly holdScaleNode = document.createTextNode('');
  private readonly holdMassNode = document.createTextNode('');
  private holdShown = false;
  private stampTimer = 0;
  private lastScaleQ = Number.NaN;
  private lastMassQ = Number.NaN;
  private lastScale = 1;
  private lastMass = 0;

  // key hints
  private readonly hintsEl: HTMLElement;
  private hintKind: HintKind | null = null;
  private hintTimer = 0;
  private grabHintsLeft = 2;
  private holdHintsLeft = 3;

  private readonly vignette = h('div', { class: 'sc-hud__vignette', 'aria-hidden': 'true' });
  private vignetteQ = 0;

  constructor() {
    this.ticketKey = h('span', { class: 'sc-hud-ticket__key sc-num' });
    this.ticketTitle = h('span', { class: 'sc-hud-ticket__title' });
    this.ticketObj = h('div', { class: 'sc-hud-ticket__obj' });
    const ticket = h('div', { class: 'sc-hud-ticket' }, h('div', { class: 'sc-hud-ticket__head' }, this.ticketKey, this.ticketTitle), this.ticketObj);

    this.timerEl = h(
      'div',
      { class: 'sc-hud-timer sc-num', 'aria-hidden': 'true' },
      h('span', { class: 'sc-hud-timer__val' }, this.mmNode, ':', this.ssNode, h('span', { class: 'sc-hud-timer__cs' }, '.', this.csNode)),
    );

    this.crosshair = h(
      'div',
      { class: 'sc-ch', 'data-state': 'idle', 'aria-hidden': 'true' },
      h('span', { class: 'sc-ch__ring' }),
      h('span', { class: 'sc-ch__corner sc-ch__corner--tl' }),
      h('span', { class: 'sc-ch__corner sc-ch__corner--tr' }),
      h('span', { class: 'sc-ch__corner sc-ch__corner--bl' }),
      h('span', { class: 'sc-ch__corner sc-ch__corner--br' }),
      h('span', { class: 'sc-ch__slash' }),
      h('span', { class: 'sc-ch__dot' }),
    );

    this.holdEl = h(
      'div',
      { class: 'sc-hold', 'aria-hidden': 'true' },
      h('span', { class: 'sc-hold__scale' }, this.holdScaleNode),
      h('span', { class: 'sc-hold__mass' }, this.holdMassNode),
    );

    this.hintsEl = h('div', { class: 'sc-keys', 'aria-hidden': 'true' });

    this.el = h(
      'div',
      { class: 'sc-hud', 'data-mode': 'off' },
      this.vignette,
      h('div', { class: 'sc-hud__shade', 'aria-hidden': 'true' }),
      ticket,
      this.timerEl,
      h('div', { class: 'sc-hud-center' }, this.crosshair, this.holdEl),
      this.hintsEl,
    );
  }

  setLevel(level: LevelMeta): void {
    const changed = this.level?.id !== level.id;
    this.level = level;
    this.renderTicket();
    if (changed) {
      this.setTimer(0);
      this.setHoldInfo(null);
      this.setCrosshair('idle');
    }
  }

  setMode(mode: HudMode): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    this.el.dataset.mode = mode;
    if (mode === 'play' && prev === 'off') this.flashHints('intro');
    if (mode !== 'play') this.hideHints();
  }

  setTimerVisible(on: boolean): void {
    this.timerVisible = on;
    this.timerEl.classList.toggle('is-hidden', !on);
  }

  setTimer(seconds: number): void {
    const total = seconds > 0 ? Math.floor(seconds * 100 + 1e-6) : 0;
    if (total === this.lastCs) return;
    this.lastCs = total;
    this.lastTotal = total;
    if (!this.timerVisible) {
      this.lastSec = -1; // force a full refresh when shown again
      return;
    }
    const cs = total % 100;
    const secTotal = (total - cs) / 100;
    this.csNode.data = PAD2[cs];
    if (secTotal !== this.lastSec) {
      this.lastSec = secTotal;
      const sec = secTotal % 60;
      this.ssNode.data = PAD2[sec];
      const min = (secTotal - sec) / 60;
      if (min !== this.lastMin) {
        this.lastMin = min;
        this.mmNode.data = min < 100 ? PAD2[min] : String(min);
      }
    }
  }

  setCrosshair(state: CrosshairState): void {
    if (state === this.chState) return;
    this.chState = state;
    this.crosshair.dataset.state = state;
    if (this.mode !== 'play') return;
    if (state === 'grabbable' && this.grabHintsLeft > 0 && this.hintKind !== 'hold') {
      this.grabHintsLeft--;
      this.flashHints('grab');
    } else if (state === 'holding' && this.holdHintsLeft > 0) {
      this.holdHintsLeft--;
      this.flashHints('hold');
    }
  }

  setHoldInfo(info: { scale: number; massKg: number } | null): void {
    if (!info) {
      if (this.holdShown) {
        this.holdShown = false;
        this.holdEl.classList.remove('is-on');
        // what it is now stays for a moment: that is its real size from here on
        this.holdEl.classList.add('is-set');
        clearTimeout(this.stampTimer);
        this.stampTimer = window.setTimeout(() => this.holdEl.classList.remove('is-set'), 620);
        this.setVignette(0);
        // Drop / rotate hints are meaningless once the prop is released.
        if (this.hintKind === 'hold') this.hideHints();
      }
      return;
    }
    if (!this.holdShown) {
      this.holdShown = true;
      this.holdEl.classList.remove('is-set');
      this.holdEl.classList.add('is-on');
    }
    const sq = Math.round(info.scale * 100);
    if (sq !== this.lastScaleQ) {
      this.lastScaleQ = sq;
      this.lastScale = info.scale;
      this.holdScaleNode.data = formatScale(info.scale);
    }
    const mq = massKey(info.massKg);
    if (mq !== this.lastMassQ) {
      this.lastMassQ = mq;
      this.lastMass = info.massKg;
      this.holdMassNode.data = formatMass(info.massKg);
      // from half a tonne on the picture closes in a little: this is heavy
      this.setVignette(Math.min(1, Math.max(0, Math.log10(Math.max(1, info.massKg) / 500) / 2)));
    }
  }

  private setVignette(k: number): void {
    const q = Math.round(k * 20);
    if (q === this.vignetteQ) return;
    this.vignetteQ = q;
    this.vignette.style.opacity = (q / 20).toFixed(2);
  }

  /** Level time shown last (seconds). */
  get seconds(): number {
    return Math.max(0, this.lastTotal) / 100;
  }

  /** Re-render language-dependent parts. */
  relocalize(): void {
    this.renderTicket();
    if (this.holdShown) this.holdMassNode.data = formatMass(this.lastMass);
    if (this.hintKind) this.renderHints(this.hintKind);
    this.lastScaleQ = Math.round(this.lastScale * 100);
  }

  private renderTicket(): void {
    const l = this.level;
    this.ticketKey.textContent = l?.ticket ?? '';
    this.ticketTitle.textContent = txt(l?.title);
    this.ticketObj.textContent = txt(l?.objective);
  }

  private flashHints(kind: HintKind): void {
    this.renderHints(kind);
    this.hintsEl.classList.add('is-on');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hideHints(), HINT_MS[kind]);
  }

  private hideHints(): void {
    clearTimeout(this.hintTimer);
    this.hintsEl.classList.remove('is-on');
    this.hintKind = null;
  }

  private renderHints(kind: HintKind): void {
    this.hintKind = kind;
    const item = (keys: Child[], label: string) => h('span', { class: 'sc-keys__item' }, h('span', { class: 'sc-keys__caps' }, keys), label);
    const slash = h('span', { class: 'sc-keys__or' }, '/');
    let items: HTMLElement[];
    if (kind === 'intro') {
      items = [
        item([kbd('W'), kbd('A'), kbd('S'), kbd('D')], t('kMove')),
        item([kbd(t('keySpace'), true)], t('kJump')),
        item([kbd(t('keyClick'), true), slash.cloneNode(true), kbd('E')], t('kGrab')),
        item([kbd('R')], t('kRestart')),
        item([kbd('Esc', true)], t('kPause')),
      ];
    } else if (kind === 'grab') {
      items = [item([kbd(t('keyClick'), true), slash.cloneNode(true), kbd('E')], t('kGrabShort'))];
    } else {
      items = [
        item([kbd(t('keyClick'), true), slash.cloneNode(true), kbd('E')], t('kDrop')),
        item([kbd(t('keyWheel'), true), slash.cloneNode(true), kbd('Q'), kbd('F')], t('kRotate')),
      ];
    }
    replaceChildren(this.hintsEl, items);
  }
}
