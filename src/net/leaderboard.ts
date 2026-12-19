/**
 * Leaderboard client: Supabase PostgREST RPCs over plain `fetch` (no SDK, no runtime deps).
 *
 * Server contract (supabase/migrations/*_scope_creep_init.sql):
 *   POST {URL}/rest/v1/rpc/sc_submit_run  {p_level, p_name, p_time_ms, p_client} → json {ok, rank?, best_ms?, reason?}
 *   POST {URL}/rest/v1/rpc/sc_leaderboard {p_level, p_limit, p_client}           → [{rank, player_name, time_ms, is_you}]
 *   POST {URL}/rest/v1/rpc/sc_stats       {}                                     → [{level_id, completions}]
 *
 * Behaviour:
 *   - Configured from VITE_SUPABASE_URL / VITE_SUPABASE_KEY. Missing or invalid ⇒ `enabled === false`
 *     and every call resolves to an inert value (top ⇒ [], submit ⇒ {ok:false, reason:'disabled'},
 *     stats ⇒ null). Nothing here ever throws synchronously.
 *   - top()/stats() reject with a `LeaderboardError` on network/HTTP/timeout/parse failure
 *     (the App maps any rejection to 'offline'). submit() never rejects: failures resolve to
 *     {ok:false, reason:'network' | 'http_<status>' | 'bad_response' | <server reason>}.
 *   - Every request is bounded by a 6 s AbortController timeout.
 *   - top() results are cached in memory for 10 s per (level, limit); concurrent identical calls
 *     share one request; a submit for a level invalidates that level's cache (including results of
 *     requests that were already in flight when the submit started).
 *   - Identical concurrent/repeated successful submits (same level, name, time) hit the network once.
 */
import type { LeaderboardClient, LeaderboardRow } from '../types';
import { getClientId } from './clientId';

export { getClientId, CLIENT_ID_STORAGE_KEY } from './clientId';
export { submitReasonText } from './messages';

export const REQUEST_TIMEOUT_MS = 6_000;
export const TOP_CACHE_TTL_MS = 10_000;
export const STATS_CACHE_TTL_MS = 30_000;
export const NAME_MAX_LENGTH = 16;
export const DEFAULT_TOP_LIMIT = 10;
export const MAX_TOP_LIMIT = 50;
/** Mirrors the server: time_ms ∈ (0, 3 600 000]. */
export const MAX_TIME_MS = 3_600_000;

const LEVEL_ID_RE = /^[a-z0-9-]{1,32}$/;
const UNKNOWN_NAME = '???';

export type LeaderboardErrorCode = 'timeout' | 'network' | 'bad_response' | `http_${number}`;

/** Rejection type of top()/stats(). `code` is machine-readable; `message` is for logs only. */
export class LeaderboardError extends Error {
  readonly code: LeaderboardErrorCode;
  readonly status: number | undefined;
  constructor(code: LeaderboardErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'LeaderboardError';
    this.code = code;
    this.status = status;
  }
}

/** Return type of submit(); a structural superset of the LeaderboardClient contract. */
export interface SubmitResult {
  ok: boolean;
  rank?: number;
  /** The player's best time on this level after this submit (server-side), when ok. */
  bestMs?: number;
  reason?: string;
}

/**
 * True when a submit `reason` means "couldn't talk to the service" (show 'offline'), as opposed to
 * the server deliberately rejecting the run (show 'rejected').
 */
export function isOfflineReason(reason: string | undefined): boolean {
  return reason === 'disabled' || reason === 'network' || reason === 'timeout' ||
    reason === 'bad_response' || (reason !== undefined && reason.startsWith('http_'));
}

// ───────────────────────────── name sanitising ─────────────────────────────

/** Invisible / unrenderable code points: controls, private use, lone surrogates, and format chars
 *  (bidi overrides, zero-width spaces, BOM…) except ZWNJ/ZWJ which real scripts & emoji need. */
const INVISIBLE_RE = /[\p{Cc}\p{Co}\p{Cs}]|(?![\u200C\u200D])\p{Cf}/gu;
const WHITESPACE_RE = /\s/gu;
const MULTISPACE_RE = / {2,}/g;

/**
 * Normalises a player name the same way the server validates it (and a bit stricter):
 * NFC, whitespace → single spaces, invisible/control chars removed, trimmed, max 16 code points
 * (the server counts code points, so emoji / Hangul are never split into invalid halves).
 * Returns '' when nothing usable remains.
 */
export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  let s = raw.normalize('NFC')
    .replace(WHITESPACE_RE, ' ')
    .replace(INVISIBLE_RE, '')
    .replace(MULTISPACE_RE, ' ')
    .trim();
  // Cheap path: UTF-16 length ≤ max ⇒ code-point length ≤ max.
  if (s.length > NAME_MAX_LENGTH) {
    const cps = Array.from(s);
    if (cps.length > NAME_MAX_LENGTH) s = cps.slice(0, NAME_MAX_LENGTH).join('').trimEnd();
  }
  return s;
}

// ───────────────────────────── configuration ─────────────────────────────

interface NetConfig {
  /** Base URL of the PostgREST RPC endpoint, e.g. https://xyz.supabase.co/rest/v1/rpc */
  rpcBase: string;
  headers: Readonly<Record<string, string>>;
}

/** Builds the request config from raw env values, or null when unusable. Exported for tests/tools. */
export function resolveConfig(rawUrl: unknown, rawKey: unknown): NetConfig | null {
  const urlStr = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!urlStr || !key) return null;
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  // Tolerate "https://x.supabase.co/", ".../rest/v1" and ".../rest/v1/".
  const path = url.pathname.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  const headers: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // Legacy anon keys are JWTs and double as the bearer token. New publishable keys
  // (sb_publishable_…) are not JWTs and must NOT be sent as a Bearer token.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return { rpcBase: `${url.origin}${path}/rest/v1/rpc`, headers };
}

function readEnvConfig(): NetConfig | null {
  try {
    return resolveConfig(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);
  } catch {
    return null;
  }
}

// ───────────────────────────── transport ─────────────────────────────

async function rpc(cfg: NetConfig, fn: string, body: Readonly<Record<string, unknown>>): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await globalThis.fetch(`${cfg.rpcBase}/${fn}`, {
      method: 'POST',
      headers: cfg.headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
      credentials: 'omit',
      mode: 'cors',
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 200);
      } catch {
        /* ignore */
      }
      throw new LeaderboardError(
        `http_${res.status}`,
        `${fn}: HTTP ${res.status}${detail ? ` — ${detail}` : ''}`,
        res.status,
      );
    }
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new LeaderboardError('bad_response', `${fn}: response is not JSON`, res.status);
    }
  } catch (err) {
    if (err instanceof LeaderboardError) throw err;
    if (ctrl.signal.aborted) {
      throw new LeaderboardError('timeout', `${fn}: timed out after ${REQUEST_TIMEOUT_MS} ms`);
    }
    throw new LeaderboardError('network', `${fn}: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

// ───────────────────────────── response mapping ─────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toNumber(v: unknown): number {
  return typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
}

/** Maps sc_leaderboard rows → LeaderboardRow[]. Malformed rows are dropped. Exported for tests. */
export function mapRows(data: unknown): LeaderboardRow[] {
  if (!Array.isArray(data)) throw new LeaderboardError('bad_response', 'sc_leaderboard: expected an array');
  const out: LeaderboardRow[] = [];
  for (let i = 0; i < data.length; i++) {
    const r: unknown = data[i];
    if (!isRecord(r)) continue;
    const timeMs = toNumber(r.time_ms);
    if (!Number.isFinite(timeMs) || timeMs <= 0) continue;
    const rank = toNumber(r.rank);
    out.push({
      rank: Number.isFinite(rank) && rank >= 1 ? Math.floor(rank) : out.length + 1,
      // Names are sanitised server-side too; re-sanitise for display so nothing invisible or
      // direction-flipping (bidi overrides) can reach the UI from a hand-crafted API call.
      name: sanitizeName(r.player_name) || UNKNOWN_NAME,
      timeMs: Math.round(timeMs),
      isYou: r.is_you === true,
    });
  }
  return out;
}

/** Maps sc_stats rows → { levelId: completions }. Exported for tests. */
export function mapStats(data: unknown): Record<string, number> {
  if (!Array.isArray(data)) throw new LeaderboardError('bad_response', 'sc_stats: expected an array');
  const out: Record<string, number> = {};
  for (const r of data as unknown[]) {
    if (!isRecord(r) || typeof r.level_id !== 'string') continue;
    const n = toNumber(r.completions);
    out[r.level_id] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return out;
}

/** Maps the sc_submit_run json result. Exported for tests. */
export function mapSubmit(data: unknown): SubmitResult {
  // PostgREST returns a scalar `json` result as the bare value; tolerate wrapped shapes too.
  let d: unknown = Array.isArray(data) ? data[0] : data;
  if (isRecord(d) && !('ok' in d) && isRecord(d.sc_submit_run)) d = d.sc_submit_run;
  if (!isRecord(d) || typeof d.ok !== 'boolean') return { ok: false, reason: 'bad_response' };
  if (!d.ok) return { ok: false, reason: typeof d.reason === 'string' && d.reason ? d.reason : 'rejected' };
  const res: SubmitResult = { ok: true };
  const rank = toNumber(d.rank);
  if (Number.isFinite(rank) && rank >= 1) res.rank = Math.floor(rank);
  const best = toNumber(d.best_ms);
  if (Number.isFinite(best) && best > 0) res.bestMs = Math.round(best);
  return res;
}

function cloneRows(rows: readonly LeaderboardRow[]): LeaderboardRow[] {
  const out = new Array<LeaderboardRow>(rows.length);
  for (let i = 0; i < rows.length; i++) out[i] = { ...rows[i] };
  return out;
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_TOP_LIMIT;
  return Math.min(MAX_TOP_LIMIT, Math.max(1, Math.floor(limit)));
}

// ───────────────────────────── client ─────────────────────────────

const DISABLED_CLIENT: LeaderboardClient = Object.freeze({
  enabled: false,
  top: () => Promise.resolve([]),
  submit: () => Promise.resolve({ ok: false, reason: 'disabled' }),
  stats: () => Promise.resolve(null),
});

interface TopEntry { at: number; rows: LeaderboardRow[] }

function createEnabledClient(cfg: NetConfig): LeaderboardClient {
  /** key `${level}|${limit}` → last good result */
  const topCache = new Map<string, TopEntry>();
  const topInflight = new Map<string, Promise<LeaderboardRow[]>>();
  /** Bumped on every invalidation so stale in-flight responses don't repopulate the cache. */
  const levelGen = new Map<string, number>();
  const submits = new Map<string, Promise<SubmitResult>>();
  let statsCache: { at: number; data: Record<string, number> } | null = null;
  let statsInflight: Promise<Record<string, number>> | null = null;
  let statsGen = 0;

  const fresh = (at: number, ttl: number): boolean => {
    const age = Date.now() - at;
    return age >= 0 && age < ttl;
  };

  const invalidateLevel = (levelId: string): void => {
    levelGen.set(levelId, (levelGen.get(levelId) ?? 0) + 1);
    const prefix = `${levelId}|`;
    for (const k of topCache.keys()) if (k.startsWith(prefix)) topCache.delete(k);
    for (const k of topInflight.keys()) if (k.startsWith(prefix)) topInflight.delete(k);
    statsGen++;
    statsCache = null;
    statsInflight = null;
  };

  const top = (levelId: string, limit?: number): Promise<LeaderboardRow[]> => {
    if (typeof levelId !== 'string' || !LEVEL_ID_RE.test(levelId)) return Promise.resolve([]);
    const lim = clampLimit(limit);
    const key = `${levelId}|${lim}`;

    const hit = topCache.get(key);
    if (hit && fresh(hit.at, TOP_CACHE_TTL_MS)) return Promise.resolve(cloneRows(hit.rows));

    let pending = topInflight.get(key);
    if (!pending) {
      const gen = levelGen.get(levelId) ?? 0;
      const p: Promise<LeaderboardRow[]> = rpc(cfg, 'sc_leaderboard', {
        p_level: levelId,
        p_limit: lim,
        p_client: getClientId(),
      })
        .then(mapRows)
        .then((rows) => {
          if ((levelGen.get(levelId) ?? 0) === gen) topCache.set(key, { at: Date.now(), rows });
          return rows;
        })
        .finally(() => {
          if (topInflight.get(key) === p) topInflight.delete(key);
        });
      topInflight.set(key, p);
      pending = p;
    }
    return pending.then(cloneRows);
  };

  const submit = (levelId: string, name: string, timeMs: number): Promise<SubmitResult> => {
    const cleanName = sanitizeName(name);
    if (!cleanName) return Promise.resolve({ ok: false, reason: 'bad_name' });
    if (typeof levelId !== 'string' || !LEVEL_ID_RE.test(levelId)) {
      return Promise.resolve({ ok: false, reason: 'unknown_level' });
    }
    const t = typeof timeMs === 'number' ? Math.round(timeMs) : NaN;
    if (!Number.isFinite(t) || t <= 0 || t > MAX_TIME_MS) return Promise.resolve({ ok: false, reason: 'bad_time' });

    const dedupeKey = `${levelId}\n${cleanName}\n${t}`;
    let pending = submits.get(dedupeKey);
    if (!pending) {
      invalidateLevel(levelId);
      const p: Promise<SubmitResult> = rpc(cfg, 'sc_submit_run', {
        p_level: levelId,
        p_name: cleanName,
        p_time_ms: t,
        p_client: getClientId(),
      })
        .then(mapSubmit)
        .catch((err: unknown): SubmitResult => ({
          ok: false,
          // 'http_<status>' / 'bad_response' pass through; timeouts and transport failures are
          // both 'network' (from the player's point of view both simply mean "offline").
          reason: err instanceof LeaderboardError && err.code !== 'timeout' ? err.code : 'network',
        }))
        .then((res) => {
          // Whatever happened, the board for this level may have changed.
          invalidateLevel(levelId);
          // Only successful submits are remembered; failures may be retried.
          if (!res.ok && submits.get(dedupeKey) === p) submits.delete(dedupeKey);
          return res;
        });
      submits.set(dedupeKey, p);
      pending = p;
    }
    return pending.then((r) => ({ ...r }));
  };

  const stats = (): Promise<Record<string, number> | null> => {
    if (statsCache && fresh(statsCache.at, STATS_CACHE_TTL_MS)) return Promise.resolve({ ...statsCache.data });
    if (!statsInflight) {
      const gen = statsGen;
      const p: Promise<Record<string, number>> = rpc(cfg, 'sc_stats', {})
        .then(mapStats)
        .then((data) => {
          if (statsGen === gen) statsCache = { at: Date.now(), data };
          return data;
        })
        .finally(() => {
          if (statsInflight === p) statsInflight = null;
        });
      statsInflight = p;
    }
    return statsInflight.then((d) => ({ ...d }));
  };

  return Object.freeze({ enabled: true, top, submit, stats });
}

/**
 * Creates the leaderboard client from VITE_SUPABASE_URL / VITE_SUPABASE_KEY.
 * Safe to call anywhere (never throws); returns an inert client when not configured.
 */
export function createLeaderboard(): LeaderboardClient {
  const cfg = readEnvConfig();
  return cfg ? createEnabledClient(cfg) : DISABLED_CLIENT;
}
