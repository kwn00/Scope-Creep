/**
 * The mark of Parallax & Partners: a square frame seen in perspective. Drawn with true perspective (the far side is
 * 0.55 of the near one, the opening is foreshortened), so it stays convincing at any size.
 */
export const MARK_PATH = 'M3 2 21 6.5v11L3 22Zm2.42 4.74v10.52l9.48-1.33V8.07Z';

export const markSvg = (fill = 'currentColor'): string =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="${fill}" fill-rule="evenodd"><path d="${MARK_PATH}"/></svg>`;
