import type { LevelMeta } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, svg } from '../dom';
import { ICON } from '../icons';
import { estimateLabel, MEMO_QUIPS, pick, t, txt } from '../strings';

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

  const start = h(
    'button',
    { class: 'sc-intro__start', type: 'button', 'data-fk': 'intro-start' },
    h('span', { class: 'sc-intro__start-main' }, svg(ICON.play), t('clickToStart')),
    h('small', null, t('clickToStartSub')),
  );

  const meta = (label: string, value: HTMLElement | string, icon?: string) =>
    h('div', { class: 'sc-intro__meta-item' }, h('dt', null, label), h('dd', null, icon ? svg(icon) : null, value));

  const card = h(
    'article',
    { class: 'sc-intro__card sc-card', 'aria-labelledby': 'sc-intro-title' },
    h(
      'div',
      { class: 'sc-intro__head' },
      h('span', { class: 'sc-key sc-key--lg' }, svg(ICON.box), level.ticket),
      h('span', { class: 'sc-chip' }, t('story')),
      h('span', { class: 'sc-chip sc-chip--progress' }, h('span', { class: 'sc-dot sc-dot--pulse' }), t('inProgress')),
    ),
    h('h1', { class: 'sc-intro__title', id: 'sc-intro-title' }, txt(level.title)),
    h('div', { class: 'sc-eyebrow' }, svg(ICON.target), t('objective')),
    h('p', { class: 'sc-intro__obj' }, txt(level.objective)),
    h(
      'dl',
      { class: 'sc-intro__meta' },
      meta(t('assignee'), h('span', { class: 'sc-avatar-row' }, h('span', { class: 'sc-avatar' }, svg(ICON.user)), t('assigneeYou'))),
      meta(t('estimate'), estimateLabel(level.parSeconds), ICON.clock),
      meta(t('priority'), h('span', { class: 'sc-prio' }, t('priorityValue')), ICON.priority),
    ),
    h(
      'aside',
      { class: 'sc-sticky sc-sticky--card', 'aria-hidden': 'true' },
      h('span', { class: 'sc-sticky__tape' }),
      h('p', null, pick(MEMO_QUIPS, level.order - 1)),
      h('p', { class: 'sc-sticky__sig' }, t('fromManagement')),
    ),
    start,
  );

  const el = h('section', { class: 'sc-screen sc-intro', onClick: dismiss }, card);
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
