import type { Lang, Txt } from './types';

let current: Lang = (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ko')) ? 'ko' : 'en';

export function getLang(): Lang { return current; }
export function setLang(l: Lang): void { current = l; }

/** Resolve a bilingual text in the current language. */
export function tx(t: Txt | undefined | null): string {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  return t[current] ?? t.en;
}

/** Printed quotes instead of typewriter ones: "word" → “word”, it's → it’s. */
export function curly(s: string): string {
  return s.replace(/(^|[\s([{\]:·—–])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s([{\]:·—–])'(?=\S)/g, '$1‘').replace(/'/g, '’');
}
