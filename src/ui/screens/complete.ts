import type { LevelResult } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, isolateKeys, kbd, prefersReducedMotion, svg } from '../dom';
import { formatMs } from '../format';
import { ICON } from '../icons';
import { renderLeaderboard } from '../leaderboard';
import { DONE_COMMENTS, overParBy, pick, sentLabel, t, txt } from '../strings';

export interface NameState {
  value: string;
  /** Name that was last confirmed as sent (disables re-submitting the same name). */
  sent: string | null;
}

const NAME_MAX = 16;

export function completeScreen(ctx: ScreenCtx, result: LevelResult, name: NameState): ScreenView {
  const ev = ctx.events;
  const { level, timeMs, bestMs, isNewBest, hasNext } = result;

  // ── results column ──
  const timeEl = h('div', { class: 'sc-complete__time sc-mono' }, formatMs(timeMs));
  const par = level.parSeconds ? level.parSeconds * 1000 : null;

  const facts: HTMLElement[] = [];
  if (bestMs == null) {
    facts.push(h('div', { class: 'sc-fact' }, h('dt', null, t('prevBest')), h('dd', null, t('firstClear'))));
  } else {
    const delta = timeMs - bestMs;
    facts.push(
      h(
        'div',
        { class: 'sc-fact' },
        h('dt', null, t('prevBest')),
        h(
          'dd',
          null,
          h('span', { class: 'sc-mono' }, formatMs(bestMs)),
          h('span', { class: `sc-delta ${delta <= 0 ? 'is-good' : 'is-bad'}` }, `${delta <= 0 ? '−' : '+'}${formatMs(Math.abs(delta))}`),
        ),
      ),
    );
  }
  if (par != null) {
    const under = timeMs <= par;
    facts.push(
      h(
        'div',
        { class: 'sc-fact' },
        h('dt', null, t('par')),
        h(
          'dd',
          null,
          h('span', { class: 'sc-mono' }, formatMs(par).replace(/\.00$/, '')),
          under
            ? h('span', { class: 'sc-chip sc-chip--done sc-chip--sm' }, svg(ICON.check), t('underPar'))
            : h('span', { class: 'sc-chip sc-chip--sm' }, overParBy(formatMs(timeMs - par))),
        ),
      ),
    );
  }

  const primary = h(
    'button',
    { class: 'sc-btn sc-btn--primary sc-btn--lg', type: 'button', 'data-fk': 'complete-next', onClick: () => ev.onNextLevel() },
    h('span', null, hasNext ? t('next') : t('finish')),
    svg(ICON.arrowRight),
    h('span', { class: 'sc-btn__kbd' }, kbd('↵')),
  );

  const results = h(
    'div',
    { class: 'sc-complete__results' },
    h(
      'div',
      { class: 'sc-complete__head' },
      h('span', { class: 'sc-key' }, level.ticket),
      h('span', { class: 'sc-complete__level' }, txt(level.title)),
    ),
    h('h2', { class: 'sc-complete__title' }, svg(ICON.check, 'sc-icon sc-complete__check'), t('resolved')),
    h('div', { class: 'sc-stamp', 'aria-hidden': 'true' }, t('stampDone')),
    h(
      'div',
      { class: 'sc-complete__timebox' },
      h('div', { class: 'sc-eyebrow' }, svg(ICON.clock), t('time')),
      h('div', { class: 'sc-complete__timeline' }, timeEl, isNewBest ? h('span', { class: 'sc-newbest' }, svg(ICON.sparkle), t('newBest')) : null),
    ),
    h('dl', { class: 'sc-facts' }, facts),
    h(
      'div',
      { class: 'sc-activity' },
      h('div', { class: 'sc-eyebrow' }, t('activity')),
      h(
        'ol',
        { class: 'sc-activity__list' },
        h(
          'li',
          { class: 'sc-activity__item' },
          h('span', { class: 'sc-avatar' }, svg(ICON.user)),
          h(
            'div',
            { class: 'sc-activity__body' },
            h('b', null, t('you')),
            ' ',
            t('changedStatus'),
            h('span', { class: 'sc-activity__flow' }, h('span', { class: 'sc-chip sc-chip--progress sc-chip--sm' }, t('inProgress')), svg(ICON.arrowRight), h('span', { class: 'sc-chip sc-chip--done sc-chip--sm' }, t('statusDone'))),
            h('time', null, t('justNow')),
          ),
        ),
        h(
          'li',
          { class: 'sc-activity__item' },
          h('span', { class: 'sc-avatar sc-avatar--mgmt', 'aria-hidden': 'true' }, 'M'),
          h('div', { class: 'sc-activity__body' }, h('b', null, t('management')), h('p', { class: 'sc-activity__comment' }, `“${pick(DONE_COMMENTS, level.order - 1)}”`)),
        ),
      ),
    ),
    h(
      'div',
      { class: 'sc-complete__actions' },
      primary,
      h('button', { class: 'sc-btn', type: 'button', 'data-fk': 'complete-retry', onClick: () => ev.onRestart() }, svg(ICON.restart), t('retry')),
      h('button', { class: 'sc-btn sc-btn--quiet', type: 'button', 'data-fk': 'complete-menu', onClick: () => ev.onQuitToTitle() }, svg(ICON.grid), t('menu')),
    ),
  );

  // ── leaderboard column ──
  const list = h('ol', { class: 'sc-lb__list' });
  renderLeaderboard(list, ctx.leaderboard(level.id));

  const input = h('input', {
    id: 'sc-name',
    class: 'sc-input',
    type: 'text',
    maxlength: String(NAME_MAX),
    autocomplete: 'nickname',
    spellcheck: 'false',
    placeholder: t('namePlaceholder'),
    value: name.value,
    'data-fk': 'complete-name',
  });
  isolateKeys(input);
  const submitLabel = h('span', null, t('submit'));
  const submitBtn = h('button', { class: 'sc-btn sc-btn--dark', type: 'submit', 'data-fk': 'complete-submit' }, h('span', { class: 'sc-spinner', 'aria-hidden': 'true' }), svg(ICON.send), submitLabel);
  const status = h('p', { class: 'sc-nameform__status', 'aria-live': 'polite' });
  const count = h('span', { class: 'sc-nameform__count sc-mono' });
  const form = h(
    'form',
    { class: 'sc-nameform', novalidate: true },
    h('label', { class: 'sc-nameform__label', for: 'sc-name' }, t('nameLabel'), count),
    h('div', { class: 'sc-nameform__row' }, input, submitBtn),
    status,
  );

  const paintSubmit = () => {
    const { state, rank } = ctx.submitState();
    const cur = input.value.trim();
    form.dataset.state = state;
    submitBtn.disabled = state === 'sending' || cur.length === 0 || (state === 'sent' && cur === name.sent);
    submitLabel.textContent = state === 'sending' ? t('sending') : t('submit');
    count.textContent = `${input.value.length}/${NAME_MAX}`;
    status.className = `sc-nameform__status is-${state}`;
    status.replaceChildren(
      state === 'sent'
        ? h('span', null, svg(ICON.check), sentLabel(rank))
        : state === 'offline'
          ? h('span', null, svg(ICON.cloudOff), t('submitOffline'))
          : state === 'rejected'
            ? h('span', null, svg(ICON.alert), t('submitRejected'))
            : h('span', null, t('submitIdle')),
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
      input.classList.remove('is-shake');
      void input.offsetWidth;
      input.classList.add('is-shake');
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
    'div',
    { class: 'sc-complete__board' },
    h('div', { class: 'sc-eyebrow' }, svg(ICON.trophy), t('leaderboard'), h('span', { class: 'sc-eyebrow__muted' }, ' · ', t('top10'))),
    h('div', { class: 'sc-lb' }, list),
    form,
  );

  const el = h(
    'section',
    { class: 'sc-screen sc-complete' },
    h('div', { class: `sc-complete__card sc-card${isNewBest ? ' is-newbest' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('resolved') }, results, board),
  );

  let raf = 0;
  return {
    el,
    initialFocus: primary,
    mounted: () => {
      if (prefersReducedMotion() || el.classList.contains('no-anim')) return;
      const start = performance.now();
      const dur = Math.min(900, 380 + timeMs / 400);
      const tick = (now: number) => {
        const k = Math.min(1, (now - start) / dur);
        const e = 1 - Math.pow(1 - k, 3);
        timeEl.textContent = formatMs(timeMs * e);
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
