/**
 * Toast stack (bottom-centre). Kinds: hint (dark pill), memo (sticky note from Management),
 * warn (amber), good (green). Identical visible toasts are refreshed instead of duplicated.
 * The container is an aria-live region so hints are announced to screen readers.
 */
import type { Txt } from '../types';
import { h, svg } from './dom';
import { ICON } from './icons';
import { t, txt } from './strings';

export type ToastKind = 'hint' | 'memo' | 'warn' | 'good';

interface ToastItem {
  text: Txt;
  key: string;
  kind: ToastKind;
  el: HTMLElement;
  body: HTMLElement;
  head: HTMLElement | null;
  timer: number;
  ms: number;
}

const MAX_VISIBLE = 4;
const LEAVE_MS = 320;

function defaultMs(text: string, kind: ToastKind): number {
  const base = kind === 'memo' ? 3600 : 2600;
  return Math.min(10000, Math.max(3200, base + text.length * 55));
}

function keyOf(text: Txt): string {
  return typeof text === 'string' ? text : `${text.en}\u0000${text.ko}`;
}

export class Toasts {
  readonly el: HTMLElement;
  private items: ToastItem[] = [];

  constructor() {
    this.el = h('div', { class: 'sc-toasts', role: 'status', 'aria-live': 'polite', 'aria-relevant': 'additions' });
  }

  show(text: Txt, opts?: { ms?: number; kind?: ToastKind }): void {
    const kind = opts?.kind ?? 'hint';
    const key = keyOf(text);
    const resolved = txt(text);
    const ms = opts?.ms ?? defaultMs(resolved, kind);

    const existing = this.items.find((i) => i.key === key && i.kind === kind);
    if (existing) {
      existing.ms = ms;
      this.arm(existing);
      existing.el.classList.remove('is-bump');
      void existing.el.offsetWidth; // restart the bump animation
      existing.el.classList.add('is-bump');
      return;
    }

    while (this.items.length >= MAX_VISIBLE) this.dismiss(this.items[0]);

    const body = h('div', { class: 'sc-toast__text' }, resolved);
    let head: HTMLElement | null = null;
    let el: HTMLElement;
    if (kind === 'memo') {
      head = h('div', { class: 'sc-toast__head' }, t('memoFrom'));
      el = h('div', { class: 'sc-toast sc-toast--memo' }, h('span', { class: 'sc-toast__pin', 'aria-hidden': 'true' }), head, body);
      el.style.setProperty('--tilt', `${(Math.random() * 2.4 - 1.2).toFixed(2)}deg`);
    } else {
      const icon = kind === 'warn' ? ICON.alert : kind === 'good' ? ICON.check : ICON.info;
      el = h('div', { class: `sc-toast sc-toast--${kind}` }, svg(icon, 'sc-icon sc-toast__icon'), body);
    }
    const item: ToastItem = { text, key, kind, el, body, head, timer: 0, ms };
    this.items.push(item);
    this.el.appendChild(el);
    this.arm(item);
  }

  relocalize(): void {
    for (const i of this.items) {
      i.body.textContent = txt(i.text);
      if (i.head) i.head.textContent = t('memoFrom');
    }
  }

  clear(): void {
    for (const i of [...this.items]) this.dismiss(i);
  }

  private arm(item: ToastItem): void {
    clearTimeout(item.timer);
    item.timer = window.setTimeout(() => this.dismiss(item), item.ms);
  }

  private dismiss(item: ToastItem): void {
    const idx = this.items.indexOf(item);
    if (idx < 0) return;
    this.items.splice(idx, 1);
    clearTimeout(item.timer);
    // Collapse height smoothly so the remaining toasts glide into place.
    item.el.style.height = `${item.el.offsetHeight}px`;
    item.el.classList.add('is-leaving');
    requestAnimationFrame(() => {
      item.el.style.height = '0px';
    });
    window.setTimeout(() => item.el.remove(), LEAVE_MS);
  }
}
