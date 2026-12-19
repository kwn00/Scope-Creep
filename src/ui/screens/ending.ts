import type { EndingSummary } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, prefersReducedMotion, svg } from '../dom';
import { formatMs } from '../format';
import { ICON } from '../icons';
import { credits, t } from '../strings';

const CONFETTI_COLORS = ['#ff5a36', '#ffd84d', '#38c6b5', '#7c9cff', '#ff9ec2', '#ffffff'];

function confetti(count: number): HTMLElement {
  const wrap = h('div', { class: 'sc-confetti', 'aria-hidden': 'true' });
  // Deterministic pseudo-random so re-renders look the same.
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < count; i++) {
    const kind = rnd() < 0.35 ? 'note' : rnd() < 0.5 ? 'strip' : 'dot';
    const piece = h('i', { class: `sc-confetti__p sc-confetti__p--${kind}` });
    const s = piece.style;
    s.setProperty('--x', `${(rnd() * 100).toFixed(2)}vw`);
    s.setProperty('--drift', `${(rnd() * 16 - 8).toFixed(2)}vw`);
    s.setProperty('--rot', `${Math.round(rnd() * 720 - 360)}deg`);
    s.setProperty('--dur', `${(6 + rnd() * 6).toFixed(2)}s`);
    s.setProperty('--delay', `${(-rnd() * 12).toFixed(2)}s`);
    s.setProperty('--size', `${(0.5 + rnd() * 0.9).toFixed(2)}`);
    s.setProperty('--c', CONFETTI_COLORS[Math.floor(rnd() * CONFETTI_COLORS.length)]);
    wrap.appendChild(piece);
  }
  return wrap;
}

export function endingScreen(ctx: ScreenCtx, summary: EndingSummary): ScreenView {
  const back = h('button', { class: 'sc-btn sc-btn--primary sc-btn--lg', type: 'button', 'data-fk': 'ending-back', onClick: () => ctx.events.onQuitToTitle() }, svg(ICON.arrowLeft), t('backToTitle'));
  const el = h(
    'section',
    { class: 'sc-screen sc-ending' },
    h('div', { class: 'sc-ending__rays', 'aria-hidden': 'true' }),
    prefersReducedMotion() ? null : confetti(64),
    h(
      'div',
      { class: 'sc-ending__card sc-card' },
      h('div', { class: 'sc-stamp sc-stamp--shipped', 'aria-hidden': 'true' }, 'SHIPPED'),
      h('div', { class: 'sc-eyebrow' }, svg(ICON.flag), t('brand')),
      h('h1', { class: 'sc-ending__title' }, t('delivered')),
      h('p', { class: 'sc-ending__sub' }, t('deliveredSub')),
      h(
        'div',
        { class: 'sc-ending__stats' },
        h('div', { class: 'sc-stat' }, h('span', { class: 'sc-stat__label' }, svg(ICON.clock), t('totalBest')), h('b', { class: 'sc-stat__value sc-mono' }, formatMs(summary.totalBestMs))),
        h(
          'div',
          { class: 'sc-stat' },
          h('span', { class: 'sc-stat__label' }, svg(ICON.check), t('ticketsClosed')),
          h('b', { class: 'sc-stat__value sc-mono' }, `${summary.levelsCompleted}`, h('span', { class: 'sc-stat__of' }, ` / ${summary.levelsTotal}`)),
        ),
      ),
      h(
        'div',
        { class: 'sc-credits' },
        h('h2', { class: 'sc-credits__title' }, t('credits')),
        h(
          'dl',
          { class: 'sc-credits__list' },
          credits().map(([role, who]) => h('div', { class: 'sc-credits__row' }, h('dt', null, role), h('dd', null, who))),
        ),
      ),
      h('p', { class: 'sc-ending__thanks' }, t('thanks')),
      back,
    ),
  );
  return { el, initialFocus: back };
}
