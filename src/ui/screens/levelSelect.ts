import type { LevelMeta, Progress } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, svg } from '../dom';
import { formatMs } from '../format';
import { ICON } from '../icons';
import { renderLeaderboard } from '../leaderboard';
import { blockedBy, t, txt } from '../strings';

type Status = 'done' | 'todo' | 'locked';

export function levelSelectScreen(ctx: ScreenCtx, levelsIn: LevelMeta[], progress: Progress, openLb: string | null, setOpenLb: (id: string | null) => void): ScreenView {
  const ev = ctx.events;
  const levels = [...levelsIn].sort((a, b) => a.order - b.order);
  const doneCount = levels.filter((l) => progress.completed[l.id]).length;

  // ── leaderboard drawer ──
  const lbTitle = h('div', { class: 'sc-drawer__title' });
  const lbList = h('ol', { class: 'sc-lb__list' });
  const drawer = h(
    'aside',
    { class: 'sc-drawer sc-card', 'aria-label': t('leaderboard'), 'aria-hidden': 'true' },
    h(
      'header',
      { class: 'sc-drawer__head' },
      h('div', null, h('div', { class: 'sc-eyebrow' }, svg(ICON.trophy), t('leaderboard'), ' · ', t('top10')), lbTitle),
      h('button', { class: 'sc-iconbtn', type: 'button', 'aria-label': t('close'), title: t('close'), 'data-fk': 'lb-close', onClick: () => closeLb() }, svg(ICON.x)),
    ),
    h('div', { class: 'sc-lb' }, lbList),
  );
  drawer.inert = true;
  let lbLevel: string | null = null;

  const openLbFor = (level: LevelMeta, fire: boolean) => {
    lbLevel = level.id;
    setOpenLb(level.id);
    lbTitle.replaceChildren(h('span', { class: 'sc-key' }, level.ticket), h('span', null, txt(level.title)));
    renderLeaderboard(lbList, ctx.leaderboard(level.id));
    drawer.classList.add('is-open');
    drawer.inert = false;
    drawer.setAttribute('aria-hidden', 'false');
    grid.querySelectorAll('.sc-tcard').forEach((c) => c.classList.toggle('is-lb', (c as HTMLElement).dataset.level === level.id));
    if (fire) ev.onOpenLeaderboard(level.id);
  };
  const closeLb = () => {
    if (!lbLevel) return;
    const id = lbLevel;
    lbLevel = null;
    setOpenLb(null);
    drawer.classList.remove('is-open');
    drawer.inert = true;
    drawer.setAttribute('aria-hidden', 'true');
    grid.querySelectorAll('.sc-tcard.is-lb').forEach((c) => c.classList.remove('is-lb'));
    grid.querySelector<HTMLElement>(`[data-fk="lb-${id}"]`)?.focus({ preventScroll: true });
  };

  // ── ticket cards ──
  const cards = levels.map((level, idx) => {
    const status: Status = progress.completed[level.id] ? 'done' : level.order <= progress.unlocked ? 'todo' : 'locked';
    const best = progress.best[level.id];
    const prev = levels[idx - 1];
    const chip =
      status === 'done'
        ? h('span', { class: 'sc-chip sc-chip--done' }, svg(ICON.check), t('statusDone'))
        : status === 'todo'
          ? h('span', { class: 'sc-chip sc-chip--todo' }, h('span', { class: 'sc-dot' }), t('statusTodo'))
          : h('span', { class: 'sc-chip sc-chip--locked' }, svg(ICON.lock), t('statusLocked'));

    const main = h(
      'button',
      {
        class: 'sc-tcard__main',
        type: 'button',
        'data-fk': `lvl-${level.id}`,
        disabled: status === 'locked',
        'aria-label': `${level.ticket} ${txt(level.title)}`,
        onClick: () => ev.onSelectLevel(level.id),
      },
      h('div', { class: 'sc-tcard__top' }, h('span', { class: 'sc-key' }, level.ticket), chip),
      h('h3', { class: 'sc-tcard__title' }, txt(level.title)),
      h('p', { class: 'sc-tcard__obj' }, status === 'locked' && prev ? blockedBy(prev.ticket) : txt(level.objective)),
      h(
        'div',
        { class: 'sc-tcard__foot' },
        h('span', { class: 'sc-tcard__stat' }, h('span', { class: 'sc-tcard__label' }, t('best')), h('b', { class: 'sc-mono' }, best != null ? formatMs(best) : '—')),
        level.parSeconds
          ? h('span', { class: 'sc-tcard__stat' }, h('span', { class: 'sc-tcard__label' }, t('par')), h('b', { class: 'sc-mono' }, formatMs(level.parSeconds * 1000).replace(/\.00$/, '')))
          : null,
      ),
    );
    const lbBtn =
      status !== 'locked'
        ? h(
            'button',
            {
              class: 'sc-iconbtn sc-tcard__lb',
              type: 'button',
              'data-fk': `lb-${level.id}`,
              title: t('leaderboard'),
              'aria-label': `${t('leaderboard')} — ${level.ticket}`,
              onClick: () => openLbFor(level, true),
            },
            svg(ICON.trophy),
          )
        : null;
    return h('article', { class: `sc-tcard sc-tcard--${status}`, 'data-level': level.id, style: `--i:${idx}` }, main, lbBtn);
  });

  const grid = h('div', { class: 'sc-levels__grid' }, cards);
  const back = h('button', { class: 'sc-btn sc-btn--ghost', type: 'button', 'data-fk': 'levels-back', onClick: () => ctx.goTitle() }, svg(ICON.arrowLeft), t('back'));

  const el = h(
    'section',
    { class: 'sc-screen sc-levels' },
    h(
      'div',
      { class: 'sc-levels__wrap' },
      h(
        'header',
        { class: 'sc-levels__head' },
        back,
        h('div', { class: 'sc-levels__heading' }, h('h2', null, t('backlog')), h('p', null, t('backlogSub'))),
        h(
          'div',
          { class: 'sc-levels__count' },
          h('span', { class: 'sc-mono' }, `${doneCount}/${levels.length}`),
          h('span', { class: 'sc-levels__count-bar', style: `--p:${levels.length ? (doneCount / levels.length).toFixed(3) : 0}` }),
        ),
      ),
      grid,
    ),
    drawer,
  );

  const firstOpen = grid.querySelector<HTMLElement>('.sc-tcard--todo .sc-tcard__main') ?? grid.querySelector<HTMLElement>('.sc-tcard__main:not([disabled])');

  if (openLb) {
    const l = levels.find((x) => x.id === openLb);
    if (l) openLbFor(l, false);
  }

  return {
    el,
    initialFocus: firstOpen ?? back,
    onKey: (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (lbLevel) closeLb();
        else ctx.goTitle();
      }
    },
    onLeaderboard: (id) => {
      if (id === lbLevel) renderLeaderboard(lbList, ctx.leaderboard(id));
    },
  };
}
