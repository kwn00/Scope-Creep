import type { LevelMeta } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, svg } from '../dom';
import { markSvg } from '../brand';
import { estimateLabel, MEMO_QUIPS, pick, t, txt } from '../strings';
import { keyList } from './title';

/** The briefing: a printed work order, held up in front of the room it is about. */
export function introScreen(ctx: ScreenCtx, level: LevelMeta): ScreenView {
  let fired = false;
  const dismiss = (e: Event) => {
    // Must stay synchronous: the App requests pointer lock inside onIntroDismissed().
    if (fired) return;
    if (e instanceof MouseEvent && e.button !== 0) return;
    fired = true;
    window.setTimeout(() => (fired = false), 400);
    ctx.events.onIntroDismissed();
  };

  const start = h('button', { class: 'sc-btn sc-btn--primary sc-order__start', type: 'button', 'data-fk': 'intro-start' }, t('clickToStart'));
  const field = (label: string, value: string) => h('div', null, h('dt', null, label), h('dd', null, value));

  const order = h(
    'article',
    { class: 'sc-order', 'aria-labelledby': 'sc-intro-title' },
    h('header', { class: 'sc-order__head' }, svg(markSvg(), 'sc-mark'), h('b', null, 'Parallax & Partners'), h('span', null, t('workOrder'))),
    h('div', { class: 'sc-order__no sc-num' }, level.ticket),
    h('h1', { class: 'sc-order__title', id: 'sc-intro-title' }, txt(level.title)),
    h('p', { class: 'sc-order__obj' }, txt(level.objective)),
    h('dl', { class: 'sc-order__fields' }, field(t('assignee'), t('assigneeYou')), field(t('estimate'), estimateLabel(level.parSeconds)), field(t('priority'), t('priorityValue')), field(t('signature'), t('signatureValue'))),
    h('aside', { class: 'sc-order__note', 'aria-hidden': 'true' }, pick(MEMO_QUIPS, level.order - 1)),
    level.order <= 1 ? h('div', { class: 'sc-order__keys' }, keyList()) : null,
    h('footer', { class: 'sc-order__foot' }, start, h('small', null, t('clickToStartSub'))),
  );

  const el = h('section', { class: 'sc-screen sc-intro', onClick: dismiss }, h('div', { class: 'sc-intro__shade', 'aria-hidden': 'true' }), order);
  return {
    el,
    initialFocus: null,
    onKey: (e) => {
      // Enter / Space count as user activation for pointer lock as well.
      if ((e.key === 'Enter' || e.key === ' ') && document.activeElement !== start) {
        e.preventDefault();
        dismiss(e);
      }
    },
  };
}
