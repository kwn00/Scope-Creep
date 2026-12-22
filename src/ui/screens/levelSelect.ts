import type { LevelMeta, Progress } from '../../types';
import type { ScreenCtx, ScreenView } from '../context';
import { h, kbd, svg } from '../dom';
import { formatMs, formatPar } from '../format';
import { ICON } from '../icons';
import { renderLeaderboard } from '../leaderboard';
import { preload, still, thumb } from '../media';
import { blockedBy, closedOf, t, txt } from '../strings';
import { brandLockup, footHints } from './title';

type Status = 'done' | 'todo' | 'locked';

export interface DirectoryState {
  /** Selected level and whether its leaderboard is open: survives a change of language. */
  level: string | null;
  board: boolean;
}

/**
 * The directory in the lobby: one picture as large as the window, the department it belongs to on the left, all
 * departments in a strip along the bottom.
 */
export function levelSelectScreen(ctx: ScreenCtx, levelsIn: LevelMeta[], progress: Progress, state: DirectoryState): ScreenView {
  const ev = ctx.events;
  const levels = [...levelsIn].sort((a, b) => a.order - b.order);
  const statusOf = (l: LevelMeta): Status => (progress.completed[l.id] ? 'done' : l.order <= progress.unlocked ? 'todo' : 'locked');
  const doneCount = levels.filter((l) => progress.completed[l.id]).length;
  const start = levels.find((l) => l.id === state.level) ?? levels.find((l) => statusOf(l) === 'todo') ?? levels.find((l) => statusOf(l) === 'done') ?? levels[0];
  let current: LevelMeta = start;

  // ── picture ──
  const stage = h('div', { class: 'sc-dir__stage', 'aria-hidden': 'true' });
  let shown = '';
  const showPicture = (l: LevelMeta, instant = false): void => {
    const locked = statusOf(l) === 'locked';
    if (shown === l.id) return;
    shown = l.id;
    const url = still(l.id) ?? thumb(l.id);
    const pic = h('div', { class: `sc-dir__pic${locked ? ' is-locked' : ''}${instant ? ' no-anim' : ''}`, 'data-order': String(l.order % 5) });
    if (url) {
      // the thumbnail is there at once, the large picture replaces it when it is decoded
      const small = thumb(l.id);
      if (small && small !== url) pic.style.backgroundImage = `url("${small}")`;
      // (it stays underneath: the style may need a moment longer than the decoder)
      void preload(url).then(() => { pic.style.backgroundImage = small && small !== url ? `url("${url}"), url("${small}")` : `url("${url}")`; });
    }
    stage.appendChild(pic);
    const old = Array.from(stage.children).slice(0, -1);
    window.setTimeout(() => old.forEach((o) => o.remove()), 700);
  };

  // ── details ──
  const info = h('div', { class: 'sc-dir__info', 'aria-live': 'polite' });
  const play = h('button', { class: 'sc-btn sc-btn--primary', type: 'button', 'data-fk': 'dir-play', onClick: () => ev.onSelectLevel(current.id) });
  const boardBtn = h('button', { class: 'sc-btn', type: 'button', 'data-fk': 'dir-board', 'aria-expanded': 'false', onClick: () => setBoard(!state.board) }, svg(ICON.trophy), t('leaderboard'));
  const paintInfo = (): void => {
    const l = current;
    const st = statusOf(l);
    const best = progress.best[l.id];
    const prev = levels[levels.indexOf(l) - 1];
    info.replaceChildren(
      h('div', { class: 'sc-dir__key' }, h('span', { class: 'sc-num' }, l.ticket), statusChip(st)),
      h('h2', { class: 'sc-dir__name' }, txt(l.title)),
      h('p', { class: 'sc-dir__obj' }, st === 'locked' ? t('lockedSub') : txt(l.objective)),
      st === 'locked'
        ? h('p', { class: 'sc-dir__blocked' }, svg(ICON.lock), prev ? blockedBy(prev.ticket) : t('statusLocked'))
        : h(
            'dl',
            { class: 'sc-dir__stats' },
            h('div', null, h('dt', null, t('best')), h('dd', { class: best != null ? 'sc-num' : 'is-none' }, best != null ? formatMs(best) : t('noTime'))),
            l.parSeconds ? h('div', null, h('dt', null, t('par')), h('dd', { class: 'sc-num' }, formatPar(l.parSeconds))) : null,
          ),
    );
    play.replaceChildren(svg(ICON.arrowRight), h('span', null, st === 'done' ? t('again') : t('play')));
    play.disabled = st === 'locked';
    boardBtn.disabled = st === 'locked';
  };

  // ── leaderboard ──
  const lbTitle = h('span');
  const lbList = h('ol', { class: 'sc-lb__list' });
  const board = h(
    'aside',
    { class: 'sc-dir__board', 'aria-label': t('leaderboard') },
    h(
      'header',
      { class: 'sc-panelhead' },
      h('div', null, h('small', null, `${t('leaderboard')}, ${t('top10').toLowerCase()}`), lbTitle),
      h('button', { class: 'sc-iconbtn', type: 'button', 'aria-label': t('close'), 'data-fk': 'lb-close', onClick: () => setBoard(false, true) }, svg(ICON.x)),
    ),
    h('div', { class: 'sc-lb' }, lbList),
  );
  const paintBoard = (ask: boolean): void => {
    lbTitle.textContent = `${current.ticket}  ${txt(current.title)}`;
    renderLeaderboard(lbList, ctx.leaderboard(current.id));
    if (ask && statusOf(current) !== 'locked') ev.onOpenLeaderboard(current.id);
  };
  const setBoard = (open: boolean, focusBack = false): void => {
    state.board = open;
    board.classList.toggle('is-open', open);
    board.inert = !open;
    boardBtn.setAttribute('aria-expanded', String(open));
    if (open) paintBoard(true);
    else if (focusBack) boardBtn.focus({ preventScroll: true });
  };

  // ── strip ──
  const tiles = levels.map((l) => {
    const st = statusOf(l);
    const url = thumb(l.id);
    return h(
      'button',
      {
        class: `sc-tile sc-tile--${st}`, type: 'button', 'data-fk': `lvl-${l.id}`, 'data-level': l.id,
        'aria-label': `${l.ticket} ${txt(l.title)}, ${st === 'done' ? t('statusDone') : st === 'todo' ? t('statusTodo') : t('statusLocked')}`,
        onFocus: () => select(l),
        onPointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') void preload(still(l.id)); },
        onClick: () => { if (current.id === l.id && picked && st !== 'locked') ev.onSelectLevel(l.id); else { select(l); picked = true; } },
      },
      h('span', { class: 'sc-tile__pic', style: url ? `background-image:url("${url}")` : undefined, 'data-order': String(l.order % 5) }, st === 'locked' ? svg(ICON.lock) : st === 'done' ? svg(ICON.check) : null),
      h('span', { class: 'sc-tile__key sc-num' }, l.ticket),
      h('span', { class: 'sc-tile__name' }, txt(l.title)),
    );
  });
  // a click on another picture selects it, a second one goes there
  let picked = false;
  const select = (l: LevelMeta, instant = false): void => {
    if (l.id === current.id && !instant) return;
    picked = false;
    current = l;
    state.level = l.id;
    for (const tile of tiles) {
      const on = tile.dataset.level === l.id;
      tile.classList.toggle('is-current', on);
      if (on) tile.setAttribute('aria-current', 'true');
      else tile.removeAttribute('aria-current');
    }
    showPicture(l, instant);
    paintInfo();
    if (state.board) paintBoard(true);
    // neighbours are the likely next ones
    const i = levels.indexOf(l);
    for (const n of [levels[i + 1], levels[i - 1]]) if (n) void preload(still(n.id));
  };

  const back = h('button', { class: 'sc-btn sc-btn--quiet', type: 'button', 'data-fk': 'levels-back', onClick: () => ctx.goTitle() }, svg(ICON.arrowLeft), t('back'));
  const el = h(
    'section',
    { class: 'sc-screen sc-dir' },
    stage,
    h('div', { class: 'sc-dir__shade', 'aria-hidden': 'true' }),
    h('header', { class: 'sc-top' }, brandLockup(), h('div', { class: 'sc-dir__head' }, h('h1', null, t('directory')), h('span', null, closedOf(doneCount, levels.length)))),
    h('div', { class: 'sc-dir__body' }, info, h('div', { class: 'sc-dir__actions' }, play, boardBtn, back)),
    board,
    h('nav', { class: 'sc-strip', 'aria-label': t('levelSelect') }, tiles),
    h('footer', { class: 'sc-foot' }, footHints([[[kbd('←'), kbd('→')], t('hBrowse')], [[kbd('↵')], t('play')], [[kbd('Esc', true)], t('hBack')]])),
  );
  select(start, true);
  setBoard(state.board);

  return {
    el,
    initialFocus: tiles[levels.indexOf(start)] ?? back,
    mounted: () => tiles[levels.indexOf(start)]?.scrollIntoView?.({ block: 'nearest', inline: 'center' }),
    onKey: (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (state.board) setBoard(false, true);
        else ctx.goTitle();
      } else if (e.key === 'Enter' && (document.activeElement as HTMLElement | null)?.classList.contains('sc-tile')) {
        e.preventDefault();
        if (statusOf(current) !== 'locked') ev.onSelectLevel(current.id);
      }
    },
    onLeaderboard: (id) => {
      if (id === current.id) renderLeaderboard(lbList, ctx.leaderboard(id));
    },
  };
}

function statusChip(s: Status): HTMLElement {
  return h('span', { class: `sc-chip sc-chip--${s}` }, s === 'done' ? svg(ICON.check) : s === 'locked' ? svg(ICON.lock) : null, s === 'done' ? t('statusDone') : s === 'todo' ? t('statusTodo') : t('statusLocked'));
}
