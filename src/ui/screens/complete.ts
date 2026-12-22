import type { LevelResult } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, isolateKeys, kbd, prefersReducedMotion, svg } from '../dom';
import { formatMs, formatPar } from '../format';
import { ICON } from '../icons';
import { renderLeaderboard } from '../leaderboard';
import { DONE_COMMENTS, overParBy, pick, sentLabel, t, txt } from '../strings';
import { footHints } from './title';

export interface NameState {
  value: string;
  /** Name that was last confirmed as sent (disables re-submitting the same name). */
  sent: string | null;
}

const NAME_MAX = 16;

/** Results, laid over a slow shot of the room as the player left it. */
export function completeScreen(ctx: ScreenCtx, result: LevelResult, name: NameState): ScreenView {
  const ev = ctx.events;
  const { level, timeMs, bestMs, isNewBest, hasNext } = result;
  const par = level.parSeconds ? level.parSeconds * 1000 : null;

  const timeEl = h('div', { class: 'sc-done__time sc-num', 'aria-label': `${t('time')} ${formatMs(timeMs)}` }, formatMs(timeMs));
  const facts: HTMLElement[] = [];
  if (bestMs == null) facts.push(h('div', null, h('dt', null, t('best')), h('dd', null, t('firstClear'))));
  else {
    const delta = timeMs - bestMs;
    facts.push(
      h(
        'div',
        null,
        h('dt', null, t('prevBest')),
        h('dd', null, h('span', { class: 'sc-num' }, formatMs(bestMs)), h('span', { class: `sc-done__delta sc-num ${delta <= 0 ? 'is-good' : 'is-bad'}` }, `${delta <= 0 ? '−' : '+'}${formatMs(Math.abs(delta))}`)),
      ),
    );
  }
  if (par != null) {
    facts.push(
      h(
        'div',
        null,
        h('dt', null, t('par')),
        h('dd', null, h('span', { class: 'sc-num' }, formatPar(par / 1000)), h('span', { class: `sc-done__delta ${timeMs <= par ? 'is-good' : 'is-bad'}` }, timeMs <= par ? t('underPar') : overParBy(formatMs(timeMs - par)))),
      ),
    );
  }

  const primary = h('button', { class: 'sc-btn sc-btn--primary sc-btn--lg', type: 'button', 'data-fk': 'complete-next', onClick: () => ev.onNextLevel() }, h('span', null, hasNext ? t('next') : t('finish')), svg(ICON.arrowRight));

  const left = h(
    'div',
    { class: 'sc-done__main' },
    h('p', { class: 'sc-done__over' }, svg(ICON.check), t('resolved')),
    h('h2', { class: 'sc-done__name' }, h('span', { class: 'sc-num' }, level.ticket), txt(level.title)),
    h('div', { class: 'sc-done__clock' }, timeEl, isNewBest ? h('span', { class: 'sc-chip sc-chip--best' }, t('newBest')) : null),
    h('dl', { class: 'sc-done__facts' }, facts),
    h('figure', { class: 'sc-done__note' }, h('blockquote', null, pick(DONE_COMMENTS, level.order - 1)), h('figcaption', null, t('management'))),
    h(
      'div',
      { class: 'sc-done__actions' },
      primary,
      h('button', { class: 'sc-btn', type: 'button', 'data-fk': 'complete-retry', onClick: () => ev.onRestart() }, svg(ICON.restart), t('retry')),
      h('button', { class: 'sc-btn sc-btn--quiet', type: 'button', 'data-fk': 'complete-menu', onClick: () => ev.onQuitToTitle() }, t('menu')),
    ),
  );

  // ── leaderboard ──
  const list = h('ol', { class: 'sc-lb__list' });
  renderLeaderboard(list, ctx.leaderboard(level.id));

  const input = h('input', {
    id: 'sc-name', class: 'sc-input', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'nickname', spellcheck: 'false', 'aria-describedby': 'sc-name-status',
    placeholder: t('namePlaceholder'), value: name.value, 'data-fk': 'complete-name',
  });
  isolateKeys(input);
  const submitLabel = h('span', null, t('submit'));
  const submitBtn = h('button', { class: 'sc-btn', type: 'submit', 'data-fk': 'complete-submit' }, submitLabel);
  const status = h('p', { class: 'sc-nameform__status', id: 'sc-name-status', 'aria-live': 'polite' });
  const form = h(
    'form',
    { class: 'sc-nameform', novalidate: true },
    h('label', { for: 'sc-name' }, t('nameLabel')),
    h('div', { class: 'sc-nameform__row' }, input, submitBtn),
    status,
  );

  const paintSubmit = () => {
    const { state, rank } = ctx.submitState();
    const cur = input.value.trim();
    submitBtn.disabled = state === 'sending' || cur.length === 0 || (state === 'sent' && cur === name.sent);
    submitLabel.textContent = state === 'sending' ? t('sending') : t('submit');
    status.className = `sc-nameform__status is-${state}`;
    status.replaceChildren(
      ...(state === 'sent' ? [svg(ICON.check), sentLabel(rank)]
        : state === 'offline' ? [svg(ICON.cloudOff), t('submitOffline')]
          : state === 'rejected' ? [svg(ICON.alert), t('submitRejected')]
            : [t('submitIdle')]),
    );
  };

  input.addEventListener('input', () => {
    name.value = input.value.slice(0, NAME_MAX);
    paintSubmit();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim().slice(0, NAME_MAX);
    if (!v) {
      input.focus();
      return;
    }
    if (ctx.submitState().state === 'sending') return;
    name.value = v;
    input.value = v;
    ev.onSubmitName(v);
    paintSubmit();
  });
  paintSubmit();

  const board = h(
    'aside',
    { class: 'sc-done__board', 'aria-label': t('leaderboard') },
    h('header', { class: 'sc-panelhead' }, h('div', null, h('small', null, t('top10')), h('span', null, t('leaderboard')))),
    h('div', { class: 'sc-lb' }, list),
    form,
  );

  const el = h(
    'section',
    { class: 'sc-screen sc-done', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('resolved') },
    h('div', { class: 'sc-done__shade', 'aria-hidden': 'true' }),
    left,
    board,
    h('footer', { class: 'sc-foot' }, footHints([[[kbd('↵')], hasNext ? t('next') : t('finish')]])),
  );

  let raf = 0;
  return {
    el,
    initialFocus: primary,
    mounted: () => {
      if (prefersReducedMotion() || el.classList.contains('no-anim')) return;
      const start = performance.now();
      const dur = Math.min(1100, 480 + timeMs / 400);
      const tick = (now: number) => {
        const k = Math.max(0, Math.min(1, (now - start) / dur));
        timeEl.textContent = formatMs(timeMs * (1 - Math.pow(1 - k, 4)));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    destroy: () => cancelAnimationFrame(raf),
    onKey: (e) => {
      if (e.key !== 'Enter' || e.repeat) return;
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.closest('button') || tgt.closest('input'))) return; // native handling
      e.preventDefault();
      ev.onNextLevel();
    },
    onLeaderboard: (id) => {
      if (id === level.id) renderLeaderboard(list, ctx.leaderboard(id));
    },
    onSubmitState: () => {
      const s = ctx.submitState().state;
      if (s === 'sent') name.sent = input.value.trim();
      paintSubmit();
    },
  };
}
