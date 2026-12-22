import type { LevelMeta } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, kbd } from '../dom';
import { formatMs } from '../format';
import { t, txt } from '../strings';
import { footHints, keyList, menuItem } from './title';

export function pauseScreen(ctx: ScreenCtx, level: LevelMeta): ScreenView {
  const ev = ctx.events;
  const resume = menuItem('pause-resume', t('resume'), () => ev.onResume(), { primary: true });
  const secs = ctx.elapsed();
  const el = h(
    'section',
    { class: 'sc-screen sc-pause' },
    h('div', { class: 'sc-pause__shade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'sc-pause__main', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sc-pause-title' },
      h('h2', { class: 'sc-pause__title', id: 'sc-pause-title' }, t('paused')),
      h('p', { class: 'sc-pause__sub' }, t('pausedSub')),
      h(
        'nav',
        { class: 'sc-menu' },
        resume,
        menuItem('pause-restart', t('restart'), () => ev.onRestart()),
        menuItem('pause-settings', t('settings'), () => ctx.openSettings()),
        menuItem('pause-quit', t('quit'), () => ev.onQuitToTitle()),
      ),
    ),
    h(
      'aside',
      { class: 'sc-pause__side' },
      h('div', { class: 'sc-pause__ticket' }, h('span', { class: 'sc-num' }, level.ticket), h('b', null, txt(level.title))),
      h('p', null, txt(level.objective)),
      h('dl', { class: 'sc-pause__time' }, h('dt', null, t('elapsed')), h('dd', { class: 'sc-num' }, formatMs(secs * 1000))),
      keyList(),
    ),
    h('footer', { class: 'sc-foot' }, footHints([[[kbd('↑'), kbd('↓')], t('hMove')], [[kbd('↵')], t('hSelect')]])),
  );
  return { el, initialFocus: resume };
}
