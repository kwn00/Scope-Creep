import type { Lang } from '../../types';
import { getLang } from '../../i18n';
import type { ScreenCtx, ScreenView, TitleInfo } from '../context';
import { h, isTouchOnly, kbd, svg, type Child } from '../dom';
import { ICON } from '../icons';
import { markSvg } from '../brand';
import { closedOf, t, txt } from '../strings';

/** Every key of the game, as a list (settings, first briefing). */
export function keyList(): HTMLElement {
  const item = (keys: Child[], label: string) => h('li', { class: 'sc-keylist__item' }, h('span', { class: 'sc-keylist__label' }, label), h('span', { class: 'sc-keylist__keys' }, keys));
  const or = () => h('span', { class: 'sc-keylist__or' }, '/');
  return h(
    'ul',
    { class: 'sc-keylist' },
    item([kbd('W'), kbd('A'), kbd('S'), kbd('D')], t('kMove')),
    item([h('span', { class: 'sc-kbd sc-kbd--wide' }, svg(ICON.mouse), t('keyMouse'))], t('kLook')),
    item([kbd(t('keyClick'), true), or(), kbd('E')], t('kGrab')),
    item([kbd(t('keyWheel'), true), or(), kbd('Q'), kbd('F')], t('kRotate')),
    item([kbd(t('keySpace'), true)], t('kJump')),
    item([kbd('R')], t('kRestart')),
    item([kbd('Esc', true)], t('kPause')),
  );
}

export function brandLockup(): HTMLElement {
  return h(
    'div',
    { class: 'sc-lockup' },
    svg(markSvg(), 'sc-mark'),
    h('span', { class: 'sc-lockup__text' }, h('b', null, 'Parallax & Partners'), h('small', null, t('est'))),
  );
}

export function langToggle(ctx: ScreenCtx): HTMLElement {
  const cur = getLang();
  const opt = (lang: Lang, label: string) =>
    h(
      'button',
      {
        class: 'sc-lang__opt', type: 'button', role: 'radio', lang, 'aria-checked': cur === lang ? 'true' : 'false', 'data-fk': `title-lang-${lang}`,
        onClick: () => {
          const s = ctx.settings();
          if (s.lang !== lang) ctx.changeSettings({ ...s, lang });
        },
      },
      label,
    );
  return h('div', { class: 'sc-lang', role: 'radiogroup', 'aria-label': t('language') }, opt('en', 'English'), opt('ko', '한국어'));
}

/** A row of key hints for the bottom edge of menus. */
export function footHints(items: Array<[Child[], string]>): HTMLElement {
  return h('div', { class: 'sc-foot__hints', 'aria-hidden': 'true' }, items.map(([keys, label]) => h('span', { class: 'sc-foot__hint' }, keys, label)));
}

export function menuItem(fk: string, label: string, onClick: () => void, opts: { sub?: string; primary?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
  return h(
    'button',
    { class: `sc-menu__item${opts.primary ? ' is-primary' : ''}`, type: 'button', 'data-fk': fk, disabled: opts.disabled, onClick },
    svg(markSvg(), 'sc-mark sc-menu__mark'),
    h('span', { class: 'sc-menu__label' }, label),
    opts.sub ? h('span', { class: 'sc-menu__sub' }, opts.sub) : null,
  );
}

export function titleScreen(ctx: ScreenCtx, info: TitleInfo): ScreenView {
  const { continueLevel, levels, progress } = info;
  const ev = ctx.events;
  const done = levels.filter((l) => progress.completed[l.id]).length;
  const first = [...levels].sort((a, b) => a.order - b.order)[0];

  const primary = continueLevel
    ? menuItem('title-primary', t('continue'), () => ev.onStart(), { primary: true, sub: `${continueLevel.ticket}  ${txt(continueLevel.title)}` })
    : menuItem('title-primary', t('start'), () => ev.onStart(), { primary: true, sub: t('startSub') });

  const touch = isTouchOnly() ? h('p', { class: 'sc-notice', role: 'note' }, svg(ICON.monitor), h('span', null, t('touchNotice'))) : null;

  const el = h(
    'section',
    { class: 'sc-screen sc-title', 'aria-label': 'Scope Creep' },
    h('div', { class: 'sc-title__shade', 'aria-hidden': 'true' }),
    h('header', { class: 'sc-top' }, brandLockup(), langToggle(ctx)),
    h(
      'main',
      { class: 'sc-title__main' },
      h('h1', { class: 'sc-visually-hidden' }, 'Scope Creep'),
      h('p', { class: 'sc-title__tagline' }, t('tagline')),
      h(
        'nav',
        { class: 'sc-menu', 'aria-label': 'Scope Creep' },
        primary,
        continueLevel && first ? menuItem('title-new', t('newGame'), () => ev.onSelectLevel(first.id)) : null,
        menuItem('title-levels', t('levelSelect'), () => ctx.goLevelSelect(), { disabled: !ctx.canLevelSelect(), sub: done > 0 ? closedOf(done, levels.length) : undefined }),
        menuItem('title-settings', t('settings'), () => ctx.openSettings()),
      ),
      touch,
    ),
    h('footer', { class: 'sc-foot' }, footHints([[[kbd('↑'), kbd('↓')], t('hMove')], [[kbd('↵')], t('hSelect')]])),
  );

  return { el, initialFocus: primary };
}
