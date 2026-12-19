import type { Lang } from '../../types';
import { getLang } from '../../i18n';
import type { ScreenCtx, ScreenView, TitleInfo } from '../context';
import { h, isTouchOnly, kbd, svg, type Child } from '../dom';
import { ICON } from '../icons';
import { Logo } from '../logo';
import { t, ticketOf, txt } from '../strings';

export function howToPlay(): HTMLElement {
  const item = (keys: Child[], label: string) => h('li', { class: 'sc-howto__item' }, h('span', { class: 'sc-howto__keys' }, keys), h('span', { class: 'sc-howto__label' }, label));
  const or = () => h('span', { class: 'sc-howto__or' }, '/');
  return h(
    'section',
    { class: 'sc-howto', 'aria-label': t('howToPlay') },
    h('h2', { class: 'sc-howto__title' }, t('howToPlay')),
    h(
      'ul',
      { class: 'sc-howto__list' },
      item([kbd('W'), kbd('A'), kbd('S'), kbd('D')], t('kMove')),
      item([h('span', { class: 'sc-kbd sc-kbd--wide sc-kbd--icon' }, svg(ICON.mouse), t('keyMouse'))], t('kLook')),
      item([kbd(t('keyClick'), true), or(), kbd('E')], t('kGrab')),
      item([kbd(t('keyWheel'), true), or(), kbd('Q'), kbd('F')], t('kRotate')),
      item([kbd(t('keySpace'), true)], t('kJump')),
      item([kbd('R')], t('kRestart')),
      item([kbd('Esc', true)], t('kPause')),
    ),
  );
}

export function langToggle(ctx: ScreenCtx): HTMLElement {
  const cur = getLang();
  const opt = (lang: Lang, label: string) =>
    h(
      'button',
      {
        class: 'sc-seg__opt',
        type: 'button',
        role: 'radio',
        lang,
        'aria-checked': cur === lang ? 'true' : 'false',
        'data-fk': `title-lang-${lang}`,
        onClick: () => {
          const s = ctx.settings();
          if (s.lang !== lang) ctx.changeSettings({ ...s, lang });
        },
      },
      label,
    );
  return h(
    'div',
    { class: 'sc-seg sc-seg--compact sc-langtoggle', role: 'radiogroup', 'aria-label': t('language') },
    svg(ICON.globe, 'sc-icon sc-langtoggle__icon'),
    opt('en', 'EN'),
    opt('ko', '한국어'),
  );
}

export function titleScreen(ctx: ScreenCtx, info: TitleInfo): ScreenView {
  const { continueLevel, levels, progress } = info;
  const ev = ctx.events;
  const logo = new Logo();

  const doneCount = levels.filter((l) => progress.completed[l.id]).length;

  const primary = continueLevel
    ? h(
        'button',
        { class: 'sc-btn sc-btn--primary sc-btn--xl', type: 'button', 'data-fk': 'title-primary', onClick: () => ev.onStart() },
        svg(ICON.play),
        h('span', { class: 'sc-btn__stack' }, h('span', null, t('continue')), h('small', null, `${continueLevel.ticket} · ${txt(continueLevel.title)}`)),
      )
    : h(
        'button',
        { class: 'sc-btn sc-btn--primary sc-btn--xl', type: 'button', 'data-fk': 'title-primary', onClick: () => ev.onStart() },
        svg(ICON.play),
        h('span', { class: 'sc-btn__stack' }, h('span', null, t('start')), h('small', null, t('startSub'))),
      );

  const first = [...levels].sort((a, b) => a.order - b.order)[0];
  const secondary = h(
    'div',
    { class: 'sc-title__row' },
    continueLevel && first
      ? h('button', { class: 'sc-btn', type: 'button', 'data-fk': 'title-new', onClick: () => ev.onSelectLevel(first.id) }, svg(ICON.restart), t('newGame'))
      : null,
    h(
      'button',
      { class: 'sc-btn', type: 'button', 'data-fk': 'title-levels', disabled: !ctx.canLevelSelect(), onClick: () => ctx.goLevelSelect() },
      svg(ICON.grid),
      t('levelSelect'),
    ),
    h('button', { class: 'sc-btn', type: 'button', 'data-fk': 'title-settings', onClick: () => ctx.openSettings() }, svg(ICON.sliders), t('settings')),
  );

  const touch = isTouchOnly()
    ? h('div', { class: 'sc-notice', role: 'note' }, svg(ICON.monitor, 'sc-icon sc-notice__icon'), h('span', null, t('touchNotice')))
    : null;

  const koName = t('logoKo');

  const el = h(
    'section',
    { class: 'sc-screen sc-title', 'aria-label': 'Scope Creep' },
    h(
      'div',
      { class: 'sc-title__bg', 'aria-hidden': 'true' },
      h('div', { class: 'sc-title__sun' }),
      h('div', { class: 'sc-title__floor' }, h('div', { class: 'sc-title__grid' })),
      h('div', { class: 'sc-title__horizon' }),
    ),
    h(
      'header',
      { class: 'sc-topbar' },
      h(
        'div',
        { class: 'sc-brand' },
        h('span', { class: 'sc-brand__mark' }, svg(ICON.box)),
        h('span', { class: 'sc-brand__name' }, t('brand')),
        h('span', { class: 'sc-brand__sep' }, '/'),
        h('span', { class: 'sc-brand__portal' }, t('portal')),
      ),
      langToggle(ctx),
    ),
    h(
      'main',
      { class: 'sc-title__main' },
      h('h1', { class: 'sc-visually-hidden' }, 'Scope Creep'),
      logo.el,
      koName ? h('p', { class: 'sc-title__ko', lang: 'ko' }, koName) : null,
      h('p', { class: 'sc-title__tagline' }, t('tagline')),
      h('div', { class: 'sc-title__actions' }, primary, secondary),
      levels.length && doneCount > 0
        ? h(
            'div',
            { class: 'sc-progress' },
            h('span', { class: 'sc-progress__bar', style: `--p:${(doneCount / levels.length).toFixed(3)}` }),
            h('span', { class: 'sc-progress__text' }, ticketOf(doneCount, levels.length)),
          )
        : null,
      touch,
    ),
    h(
      'aside',
      { class: 'sc-sticky sc-title__memo', 'aria-label': t('memoFrom') },
      h('span', { class: 'sc-sticky__tape', 'aria-hidden': 'true' }),
      h('p', null, t('titleMemo')),
      h('p', { class: 'sc-sticky__sig' }, t('fromManagement')),
    ),
    h('footer', { class: 'sc-title__foot' }, howToPlay()),
  );

  return {
    el,
    initialFocus: primary,
    mounted: () => logo.start(),
    destroy: () => logo.stop(),
  };
}
