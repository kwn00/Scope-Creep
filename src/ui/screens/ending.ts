import type { EndingSummary } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, svg } from '../dom';
import { formatMs } from '../format';
import { markSvg } from '../brand';
import { credits, t } from '../strings';

/** After the last level: the finale stays on screen, the credits stand beside it. */
export function endingScreen(ctx: ScreenCtx, summary: EndingSummary): ScreenView {
  const back = h('button', { class: 'sc-btn sc-btn--primary sc-btn--lg', type: 'button', 'data-fk': 'ending-back', onClick: () => ctx.events.onQuitToTitle() }, t('backToTitle'));
  const el = h(
    'section',
    { class: 'sc-screen sc-ending' },
    h('div', { class: 'sc-ending__shade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'sc-ending__main' },
      svg(markSvg(), 'sc-mark'),
      h('h1', { class: 'sc-ending__title' }, t('delivered')),
      h('p', { class: 'sc-ending__sub' }, t('deliveredSub')),
      h(
        'dl',
        { class: 'sc-ending__stats' },
        h('div', null, h('dt', null, t('totalBest')), h('dd', { class: 'sc-num' }, formatMs(summary.totalBestMs))),
        h('div', null, h('dt', null, t('ticketsClosed')), h('dd', { class: 'sc-num' }, `${summary.levelsCompleted} / ${summary.levelsTotal}`)),
      ),
      back,
    ),
    h(
      'aside',
      { class: 'sc-credits', 'aria-label': t('credits') },
      h('dl', null, credits().map(([role, who]) => h('div', null, h('dt', null, role), h('dd', null, who)))),
      h('p', null, t('thanks')),
    ),
  );
  return { el, initialFocus: back };
}
