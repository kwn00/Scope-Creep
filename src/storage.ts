/**
 * Local persistence (localStorage key `scope-creep:v1`): settings, progress, player name, client id.
 * Every read is validated/sanitised so a corrupted or hand-edited save can never crash the game, and
 * every write is best-effort (private mode / blocked storage just means nothing persists).
 */
import type { Lang, Progress, Quality, Settings } from './types';
import { getLang } from './i18n';

export const STORAGE_KEY = 'scope-creep:v1';

export interface SaveData {
  settings: Settings;
  progress: Progress;
  playerName: string | null;
  clientId: string;
}

export function defaultSettings(): Settings {
  return {
    lang: getLang(),
    sensitivity: 1,
    invertY: false,
    fov: 75,
    quality: 'high',
    masterVolume: 0.8,
    music: true,
    showTimer: true,
  };
}

export function defaultProgress(): Progress {
  return { unlocked: 1, best: {}, completed: {} };
}

function num(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function sanitizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const lang: Lang = r.lang === 'ko' || r.lang === 'en' ? r.lang : d.lang;
  return {
    lang,
    sensitivity: num(r.sensitivity, 0.2, 3, d.sensitivity),
    invertY: bool(r.invertY, d.invertY),
    fov: num(r.fov, 60, 100, d.fov),
    quality: r.quality === 'low' || r.quality === 'medium' || r.quality === 'high' || r.quality === 'ultra' ? r.quality : d.quality,
    masterVolume: num(r.masterVolume, 0, 1, d.masterVolume),
    music: bool(r.music, d.music),
    showTimer: bool(r.showTimer, d.showTimer),
  };
}

export function sanitizeProgress(raw: unknown): Progress {
  const p = defaultProgress();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  p.unlocked = Math.floor(num(r.unlocked, 1, 9999, 1));
  if (r.best && typeof r.best === 'object') {
    for (const [k, v] of Object.entries(r.best as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) p.best[k] = Math.round(v);
    }
  }
  if (r.completed && typeof r.completed === 'object') {
    for (const [k, v] of Object.entries(r.completed as Record<string, unknown>)) {
      if (v === true) p.completed[k] = true;
    }
  }
  return p;
}

/** Trim + collapse whitespace, max 16 chars. Empty ⇒ null. */
export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, 16);
  return s.length ? s : null;
}

function newClientId(): string {
  const c = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') {
    try { return c.randomUUID(); } catch { /* insecure context */ }
  }
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export interface LoadSaveOptions {
  /**
   * First boot only (no settings saved yet): pick the graphics tier, e.g. from the GPU
   * (src/render/quality.ts detectQuality). A saved choice is never overridden.
   */
  detectQuality?: () => Quality;
}

/** Load (and sanitise) the save. Never throws. */
export function loadSave(opts: LoadSaveOptions = {}): SaveData {
  let raw: unknown = null;
  try {
    const txt = storage()?.getItem(STORAGE_KEY);
    raw = txt ? JSON.parse(txt) : null;
  } catch {
    raw = null;
  }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const clientId = typeof r.clientId === 'string' && r.clientId.length >= 8 ? r.clientId : newClientId();
  const data: SaveData = {
    settings: sanitizeSettings(r.settings),
    progress: sanitizeProgress(r.progress),
    playerName: sanitizeName(r.playerName),
    clientId,
  };
  const savedQuality = !!r.settings && typeof r.settings === 'object' && (r.settings as Record<string, unknown>).quality !== undefined;
  let dirty = r.clientId !== clientId;
  if (!savedQuality && opts.detectQuality) {
    try {
      data.settings.quality = opts.detectQuality();
      dirty = true;
    } catch {
      /* keep the default tier */
    }
  }
  if (dirty) writeSave(data);
  return data;
}

/** Persist the whole save (best-effort). */
export function writeSave(data: SaveData): void {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* quota / blocked storage: ignore */
  }
}

export interface CompletionRecord {
  prevBestMs: number | null;
  isNewBest: boolean;
}

/**
 * Record a finished level in `progress` (mutates): best time, completed flag, unlock next order.
 * Does not write to storage — call writeSave afterwards.
 */
export function recordCompletion(progress: Progress, level: { id: string; order: number }, timeMs: number): CompletionRecord {
  const prev = progress.best[level.id];
  const prevBestMs = typeof prev === 'number' ? prev : null;
  const isNewBest = prevBestMs === null || timeMs < prevBestMs;
  if (isNewBest) progress.best[level.id] = Math.round(timeMs);
  progress.completed[level.id] = true;
  if (level.order >= 1) progress.unlocked = Math.max(progress.unlocked, level.order + 1);
  return { prevBestMs, isNewBest };
}
