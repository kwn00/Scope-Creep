/**
 * Allocation-light formatters for HUD values. Everything here is safe to call every frame.
 */
import { getLang } from '../i18n';

/** "00" … "99" lookup so the per-frame timer never allocates. */
export const PAD2: readonly string[] = Array.from({ length: 100 }, (_, i) => (i < 10 ? `0${i}` : `${i}`));

/** mm:ss.cs from milliseconds. null/NaN ⇒ em dash. */
export function formatMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const totalCs = Math.max(0, Math.floor(ms / 10 + 1e-6));
  const cs = totalCs % 100;
  const sec = Math.floor(totalCs / 100) % 60;
  const min = Math.floor(totalCs / 6000);
  return `${min < 100 ? PAD2[min] : min}:${PAD2[sec]}.${PAD2[cs]}`;
}

/** "4:00" from seconds. */
export function formatPar(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${PAD2[s % 60]}`;
}

/** Thousands grouping without Intl (fast, deterministic). */
export function group(n: number): string {
  const neg = n < 0;
  let s = String(Math.abs(Math.round(n)));
  if (s.length > 3) {
    let out = '';
    let i = s.length % 3 || 3;
    out = s.slice(0, i);
    for (; i < s.length; i += 3) out += ',' + s.slice(i, i + 3);
    s = out;
  }
  return neg ? '-' + s : s;
}

/** "×3.40" */
export function formatScale(scale: number): string {
  const q = Math.round(scale * 100);
  const whole = Math.floor(q / 100);
  return `×${whole}.${PAD2[q - whole * 100]}`;
}

/**
 * Display-quantised mass so the HUD only re-renders when the shown text changes.
 * Returns an integer key that is unique per displayed value.
 */
export function massKey(kg: number): number {
  if (kg < 1) return Math.round(kg * 1000);                     // grams
  if (kg < 10) return 1e4 + Math.round(kg * 10);                 // 0.1 kg
  if (kg < 10000) return 1e6 + Math.round(kg);                   // 1 kg
  if (kg < 100000) return 1e8 + Math.round(kg / 100);            // 0.1 t
  return 1e10 + Math.round(kg / 1000);                           // 1 t
}

export function formatMass(kg: number): string {
  const ko = getLang() === 'ko';
  const tUnit = ko ? '톤' : ' t';
  if (kg < 1) return `${Math.max(1, Math.round(kg * 1000))} g`;
  if (kg < 10) return `${(Math.round(kg * 10) / 10).toFixed(1)} kg`;
  if (kg < 10000) return `${group(kg)} kg`;
  if (kg < 100000) return `${(Math.round(kg / 100) / 10).toFixed(1)}${tUnit}`;
  return `${group(kg / 1000)}${tUnit}`;
}
