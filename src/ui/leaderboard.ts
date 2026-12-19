/** Leaderboard list renderer shared by the level-complete card and the level-select drawer. */
import { h, replaceChildren, svg } from './dom';
import type { LbState } from './context';
import { formatMs } from './format';
import { ICON } from './icons';
import { rankLabel, t } from './strings';

const SKELETON_ROWS = 6;

export function renderLeaderboard(list: HTMLElement, state: LbState): void {
  list.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
  if (state === 'loading') {
    const rows: HTMLElement[] = [];
    for (let i = 0; i < SKELETON_ROWS; i++) {
      rows.push(
        h(
          'li',
          { class: 'sc-lb__row sc-lb__row--skeleton', style: `--i:${i}` },
          h('span', { class: 'sc-skel sc-skel--rank' }),
          h('span', { class: 'sc-skel sc-skel--name', style: `width:${46 + ((i * 37) % 38)}%` }),
          h('span', { class: 'sc-skel sc-skel--time' }),
        ),
      );
    }
    replaceChildren(list, rows, h('li', { class: 'sc-visually-hidden' }, t('lbLoading')));
    return;
  }
  if (state === 'offline') {
    replaceChildren(
      list,
      h('li', { class: 'sc-lb__empty sc-lb__empty--offline' }, svg(ICON.cloudOff, 'sc-icon sc-lb__empty-icon'), h('strong', null, t('lbOffline')), h('span', null, t('lbOfflineSub'))),
    );
    return;
  }
  if (state.length === 0) {
    replaceChildren(list, h('li', { class: 'sc-lb__empty' }, svg(ICON.trophy, 'sc-icon sc-lb__empty-icon'), h('span', null, t('lbEmpty'))));
    return;
  }
  replaceChildren(
    list,
    state.map((r, i) =>
      h(
        'li',
        { class: `sc-lb__row${r.isYou ? ' is-you' : ''}${r.rank <= 3 ? ` is-top${r.rank}` : ''}`, style: `--i:${i}` },
        h('span', { class: 'sc-lb__rank', 'aria-label': rankLabel(r.rank) }, String(r.rank)),
        h('span', { class: 'sc-lb__name' }, h('span', { class: 'sc-lb__name-text' }, r.name), r.isYou ? h('span', { class: 'sc-lb__you' }, t('you')) : null),
        h('span', { class: 'sc-lb__time' }, formatMs(r.timeMs)),
      ),
    ),
  );
}
