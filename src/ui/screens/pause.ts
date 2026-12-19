import type { LevelMeta } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, svg } from '../dom';
import { ICON } from '../icons';
import { t, txt } from '../strings';

export function pauseScreen(ctx: ScreenCtx, level: LevelMeta): ScreenView {
  const ev = ctx.events;
  const resume = h('button', { class: 'sc-btn sc-btn--primary sc-btn--block', type: 'button', 'data-fk': 'pause-resume', onClick: () => ev.onResume() }, svg(ICON.play), t('resume'));
  const el = h(
    'section',
    { class: 'sc-screen sc-pause' },
    h(
      'div',
      { class: 'sc-pause__card sc-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sc-pause-title' },
      h('div', { class: 'sc-pause__ticket' }, h('span', { class: 'sc-key' }, level.ticket), h('span', null, txt(level.title))),
      h('h2', { class: 'sc-pause__title', id: 'sc-pause-title' }, h('span', { class: 'sc-pause__icon', 'aria-hidden': 'true' }), t('paused')),
      h('p', { class: 'sc-pause__sub' }, t('pausedSub')),
      h(
        'div',
        { class: 'sc-menu' },
        resume,
        h('button', { class: 'sc-btn sc-btn--block', type: 'button', 'data-fk': 'pause-restart', onClick: () => ev.onRestart() }, svg(ICON.restart), h('span', { class: 'sc-grow' }, t('restart'))),
        h('button', { class: 'sc-btn sc-btn--block', type: 'button', 'data-fk': 'pause-settings', onClick: () => ctx.openSettings() }, svg(ICON.sliders), h('span', { class: 'sc-grow' }, t('settings'))),
        h('button', { class: 'sc-btn sc-btn--block sc-btn--quiet', type: 'button', 'data-fk': 'pause-quit', onClick: () => ev.onQuitToTitle() }, svg(ICON.exit), h('span', { class: 'sc-grow' }, t('quit'))),
      ),
    ),
  );
  return { el, initialFocus: resume };
}
