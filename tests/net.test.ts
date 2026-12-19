import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_ID_STORAGE_KEY,
  DEFAULT_TOP_LIMIT,
  LeaderboardError,
  MAX_TOP_LIMIT,
  REQUEST_TIMEOUT_MS,
  STATS_CACHE_TTL_MS,
  TOP_CACHE_TTL_MS,
  createLeaderboard,
  isOfflineReason,
  mapRows,
  mapSubmit,
  resolveConfig,
  sanitizeName,
} from '../src/net/leaderboard';
import { randomUuid } from '../src/net/clientId';
import { submitReasonText } from '../src/net/messages';

// ───────────────────────────── fixtures ─────────────────────────────

const SUPA_URL = 'https://demo-project.supabase.co';
const JWT_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJl';
const PUB_KEY = 'sb_publishable_9xQkTt3s1mFv_abcdef';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  clear(): void { this.m.clear(); }
  getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string): void { this.m.delete(k); }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
}

interface Call {
  url: string;
  fn: string;
  init: RequestInit;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

type Handler = (fn: string, body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

const BOARD = [
  { rank: 1, player_name: 'Ada', time_ms: 41_234, is_you: false },
  { rank: 2, player_name: '김인턴', time_ms: 52_000, is_you: true },
];

/** Default fake server for all three RPCs. */
const defaultHandler: Handler = (fn) => {
  switch (fn) {
    case 'sc_leaderboard': return json(BOARD);
    case 'sc_submit_run': return json({ ok: true, rank: 2, best_ms: 52_000 });
    case 'sc_stats': return json([{ level_id: 'sc-101', completions: 12 }, { level_id: 'sc-102', completions: 0 }]);
    default: return json({ message: 'not found' }, 404);
  }
};

function installFetch(handler: Handler = defaultHandler) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const i = init ?? {};
    const call: Call = {
      url,
      fn: url.slice(url.lastIndexOf('/') + 1),
      init: i,
      headers: { ...(i.headers as Record<string, string>) },
      body: i.body ? (JSON.parse(String(i.body)) as Record<string, unknown>) : {},
    };
    calls.push(call);
    return handler(call.fn, call.body, i);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls, count: (fn?: string) => (fn ? calls.filter((c) => c.fn === fn).length : calls.length) };
}

function configure(url: string | undefined, key: string | undefined): void {
  vi.stubEnv('VITE_SUPABASE_URL', url);
  vi.stubEnv('VITE_SUPABASE_KEY', key);
}

interface Deferred<T> { promise: Promise<T>; resolve(v: T): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

/** A fetch that never answers on its own but honours AbortSignal like the real one. */
const hangingHandler: Handler = (_fn, _body, init) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  });

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('localStorage', storage);
  configure(SUPA_URL, PUB_KEY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ───────────────────────────── enabled / disabled ─────────────────────────────

describe('configuration', () => {
  it.each([
    ['both missing', undefined, undefined],
    ['url missing', undefined, PUB_KEY],
    ['key missing', SUPA_URL, undefined],
    ['empty strings', '', ''],
    ['whitespace only', '   ', '  '],
    ['invalid url', 'not a url', PUB_KEY],
    ['non-http url', 'ftp://demo.supabase.co', PUB_KEY],
  ])('is disabled and inert when %s', async (_label, url, key) => {
    configure(url, key);
    const { fetchMock } = installFetch();
    const lb = createLeaderboard();
    expect(lb.enabled).toBe(false);
    await expect(lb.top('sc-101')).resolves.toEqual([]);
    await expect(lb.submit('sc-101', 'Ada', 42_000)).resolves.toEqual({ ok: false, reason: 'disabled' });
    await expect(lb.stats()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is enabled when both env vars are present', () => {
    installFetch();
    expect(createLeaderboard().enabled).toBe(true);
  });

  it('normalises the base URL (trailing slash, /rest/v1 suffix)', async () => {
    for (const url of [`${SUPA_URL}/`, `${SUPA_URL}//`, `${SUPA_URL}/rest/v1`, `${SUPA_URL}/rest/v1/`, `  ${SUPA_URL}  `]) {
      vi.unstubAllEnvs();
      configure(url, PUB_KEY);
      const { calls } = installFetch();
      await createLeaderboard().top('sc-101');
      expect(calls[0].url).toBe(`${SUPA_URL}/rest/v1/rpc/sc_leaderboard`);
    }
  });

  it('resolveConfig supports self-hosted paths and local http', () => {
    expect(resolveConfig('http://127.0.0.1:54321', PUB_KEY)?.rpcBase).toBe('http://127.0.0.1:54321/rest/v1/rpc');
    expect(resolveConfig('https://example.com/supa/', PUB_KEY)?.rpcBase).toBe('https://example.com/supa/rest/v1/rpc');
    expect(resolveConfig(42, PUB_KEY)).toBeNull();
  });
});

// ───────────────────────────── headers ─────────────────────────────

describe('request headers', () => {
  it('sends a legacy JWT anon key as apikey AND Bearer token', async () => {
    configure(SUPA_URL, JWT_KEY);
    const { calls } = installFetch();
    await createLeaderboard().top('sc-101');
    const { headers, init } = calls[0];
    expect(init.method).toBe('POST');
    expect(headers.apikey).toBe(JWT_KEY);
    expect(headers.Authorization).toBe(`Bearer ${JWT_KEY}`);
    expect(headers['Content-Type']).toBe('application/json');
    expect(init.credentials).toBe('omit');
  });

  it('never sends a publishable key as a Bearer token', async () => {
    configure(SUPA_URL, PUB_KEY);
    const { calls } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await lb.submit('sc-101', 'Ada', 42_000);
    await lb.stats();
    expect(calls).toHaveLength(3);
    for (const c of calls) {
      expect(c.headers.apikey).toBe(PUB_KEY);
      expect(c.headers['Content-Type']).toBe('application/json');
      expect(Object.keys(c.headers).map((k) => k.toLowerCase())).not.toContain('authorization');
    }
  });

  it('posts to the three RPC endpoints with the documented bodies', async () => {
    const { calls } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101', 5);
    await lb.submit('sc-101', 'Ada', 42_000.4);
    await lb.stats();
    const id = storage.getItem(CLIENT_ID_STORAGE_KEY);
    expect(calls.map((c) => c.url)).toEqual([
      `${SUPA_URL}/rest/v1/rpc/sc_leaderboard`,
      `${SUPA_URL}/rest/v1/rpc/sc_submit_run`,
      `${SUPA_URL}/rest/v1/rpc/sc_stats`,
    ]);
    expect(calls[0].body).toEqual({ p_level: 'sc-101', p_limit: 5, p_client: id });
    expect(calls[1].body).toEqual({ p_level: 'sc-101', p_name: 'Ada', p_time_ms: 42_000, p_client: id });
    expect(calls[2].body).toEqual({});
  });
});

// ───────────────────────────── client id ─────────────────────────────

describe('anonymous client id', () => {
  it('is a v4 UUID persisted under scope-creep:client-id and reused across clients', async () => {
    const { calls } = installFetch();
    await createLeaderboard().top('sc-101');
    const id = storage.getItem(CLIENT_ID_STORAGE_KEY);
    expect(id).toMatch(UUID_RE);
    expect(calls[0].body.p_client).toBe(id);

    await createLeaderboard().top('sc-102');
    expect(calls[1].body.p_client).toBe(id);
  });

  it('keeps an existing stored id and replaces a corrupt one', async () => {
    const existing = '0b7f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4';
    storage.setItem(CLIENT_ID_STORAGE_KEY, existing);
    const { calls } = installFetch();
    await createLeaderboard().top('sc-101');
    expect(calls[0].body.p_client).toBe(existing);

    storage.setItem(CLIENT_ID_STORAGE_KEY, 'definitely-not-a-uuid');
    await createLeaderboard().top('sc-102');
    expect(calls[1].body.p_client).toMatch(UUID_RE);
    expect(storage.getItem(CLIENT_ID_STORAGE_KEY)).toBe(calls[1].body.p_client);
  });

  it('falls back to a stable in-memory id when storage throws', async () => {
    const blocked = {
      getItem() { throw new DOMException('blocked', 'SecurityError'); },
      setItem() { throw new DOMException('blocked', 'SecurityError'); },
    };
    vi.stubGlobal('localStorage', blocked);
    const { calls } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await lb.top('sc-102');
    expect(calls[0].body.p_client).toMatch(UUID_RE);
    expect(calls[1].body.p_client).toBe(calls[0].body.p_client);
  });

  it('falls back when even accessing localStorage throws', async () => {
    vi.unstubAllGlobals();
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('blocked', 'SecurityError'); },
    });
    try {
      const { calls } = installFetch();
      await createLeaderboard().top('sc-101');
      expect(calls[0].body.p_client).toMatch(UUID_RE);
    } finally {
      if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('generates valid v4 UUIDs without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array) => b.fill(0xab) });
    expect(randomUuid()).toMatch(UUID_RE);
    vi.stubGlobal('crypto', undefined);
    expect(randomUuid()).toMatch(UUID_RE);
  });
});

// ───────────────────────────── top() ─────────────────────────────

describe('top()', () => {
  it('maps rows to LeaderboardRow', async () => {
    installFetch();
    await expect(createLeaderboard().top('sc-101')).resolves.toEqual([
      { rank: 1, name: 'Ada', timeMs: 41_234, isYou: false },
      { rank: 2, name: '김인턴', timeMs: 52_000, isYou: true },
    ]);
  });

  it('coerces stringified bigints, drops malformed rows and sanitises names', () => {
    expect(mapRows([
      { rank: '1', player_name: ' Ada ', time_ms: '41234', is_you: 'true' },
      null,
      'junk',
      { rank: 2, player_name: 'NoTime', time_ms: null, is_you: false },
      { rank: 3, player_name: 'Negative', time_ms: -5, is_you: false },
      { player_name: '\u202Eevil\u0000', time_ms: 60_000.6, is_you: true },
      { rank: 5, player_name: '\u200B\u0007', time_ms: 70_000 },
    ])).toEqual([
      { rank: 1, name: 'Ada', timeMs: 41_234, isYou: false },
      { rank: 2, name: 'evil', timeMs: 60_001, isYou: true },
      { rank: 5, name: '???', timeMs: 70_000, isYou: false },
    ]);
  });

  it('clamps the limit to 1…50 and defaults to 10', async () => {
    const { calls } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await lb.top('sc-101', 0);
    await lb.top('sc-101', 999);
    await lb.top('sc-101', Number.NaN);
    expect(calls.map((c) => c.body.p_limit)).toEqual([DEFAULT_TOP_LIMIT, 1, MAX_TOP_LIMIT]);
  });

  it('resolves [] for malformed level ids without a request', async () => {
    const { fetchMock } = installFetch();
    const lb = createLeaderboard();
    await expect(lb.top('SC 101; drop table')).resolves.toEqual([]);
    await expect(lb.top(undefined as unknown as string)).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects with http_<status> on HTTP errors', async () => {
    installFetch(() => json({ code: 'PGRST202', message: 'Could not find the function' }, 404));
    const err = await createLeaderboard().top('sc-101').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LeaderboardError);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({ code: 'http_404', status: 404 });
    expect((err as Error).message).toContain('PGRST202');
  });

  it('rejects with network on fetch failure', async () => {
    installFetch(() => { throw new TypeError('Failed to fetch'); });
    await expect(createLeaderboard().top('sc-101')).rejects.toMatchObject({ name: 'LeaderboardError', code: 'network' });
  });

  it('rejects with network when fetch is not available at all', async () => {
    vi.stubGlobal('fetch', undefined);
    await expect(createLeaderboard().top('sc-101')).rejects.toMatchObject({ code: 'network' });
  });

  it('rejects with bad_response on non-JSON or wrongly shaped bodies', async () => {
    installFetch(() => new Response('<html>oops</html>', { status: 200 }));
    await expect(createLeaderboard().top('sc-101')).rejects.toMatchObject({ code: 'bad_response' });
    installFetch(() => json({ not: 'an array' }));
    await expect(createLeaderboard().top('sc-101')).rejects.toMatchObject({ code: 'bad_response' });
  });
});

// ───────────────────────────── timeout ─────────────────────────────

describe('timeout', () => {
  it(`aborts top() after ${REQUEST_TIMEOUT_MS} ms and rejects with timeout`, async () => {
    vi.useFakeTimers();
    const { calls } = installFetch(hangingHandler);
    let settled = false;
    const p = createLeaderboard().top('sc-101');
    p.then(() => { settled = true; }, () => { settled = true; });

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(calls[0].init.signal?.aborted).toBe(false);

    const assertion = expect(p).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(calls[0].init.signal?.aborted).toBe(true);
  });

  it('stats() times out the same way', async () => {
    vi.useFakeTimers();
    installFetch(hangingHandler);
    const assertion = expect(createLeaderboard().stats()).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await assertion;
  });

  it('submit() resolves {ok:false, reason:"network"} on timeout', async () => {
    vi.useFakeTimers();
    installFetch(hangingHandler);
    const p = createLeaderboard().submit('sc-101', 'Ada', 42_000);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await expect(p).resolves.toEqual({ ok: false, reason: 'network' });
  });

  it('clears the timer when the request completes', async () => {
    vi.useFakeTimers();
    installFetch();
    await createLeaderboard().top('sc-101');
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ───────────────────────────── cache ─────────────────────────────

describe('top() cache', () => {
  let now = 1_700_000_000_000;
  beforeEach(() => {
    now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });

  it('serves repeat calls from memory for 10 s, then refetches', async () => {
    const { count } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    now += TOP_CACHE_TTL_MS - 1;
    await lb.top('sc-101');
    expect(count('sc_leaderboard')).toBe(1);
    now += 1;
    await lb.top('sc-101');
    expect(count('sc_leaderboard')).toBe(2);
  });

  it('caches per (level, limit)', async () => {
    const { count } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await lb.top('sc-101', 10);
    await lb.top('sc-101', 20);
    await lb.top('sc-102');
    expect(count('sc_leaderboard')).toBe(3);
  });

  it('is invalidated by submit for that level only', async () => {
    const { count } = installFetch();
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await lb.top('sc-101', 50);
    await lb.top('sc-102');
    expect(count('sc_leaderboard')).toBe(3);

    await lb.submit('sc-101', 'Ada', 42_000);
    await lb.top('sc-101');
    await lb.top('sc-101', 50);
    expect(count('sc_leaderboard')).toBe(5);
    await lb.top('sc-102');
    expect(count('sc_leaderboard')).toBe(5);
  });

  it('is invalidated even when the submit fails', async () => {
    let failSubmit = true;
    const { count } = installFetch((fn, body, init) =>
      fn === 'sc_submit_run' && failSubmit ? json({ message: 'boom' }, 500) : defaultHandler(fn, body, init));
    const lb = createLeaderboard();
    await lb.top('sc-101');
    await expect(lb.submit('sc-101', 'Ada', 42_000)).resolves.toEqual({ ok: false, reason: 'http_500' });
    await lb.top('sc-101');
    expect(count('sc_leaderboard')).toBe(2);
    failSubmit = false;
  });

  it('does not let a response that was in flight during a submit repopulate the cache', async () => {
    const gate = deferred<Response>();
    let first = true;
    const { count } = installFetch((fn, body, init) => {
      if (fn === 'sc_leaderboard' && first) { first = false; return gate.promise; }
      return defaultHandler(fn, body, init);
    });
    const lb = createLeaderboard();
    const stale = lb.top('sc-101');
    await lb.submit('sc-101', 'Ada', 42_000);
    gate.resolve(json([{ rank: 1, player_name: 'Stale', time_ms: 99_999, is_you: false }]));
    await expect(stale).resolves.toHaveLength(1);

    const fresh = await lb.top('sc-101');
    expect(count('sc_leaderboard')).toBe(2);
    expect(fresh.map((r) => r.name)).toEqual(['Ada', '김인턴']);
  });

  it('shares one request between concurrent identical calls', async () => {
    const { count } = installFetch();
    const lb = createLeaderboard();
    const [a, b] = await Promise.all([lb.top('sc-101'), lb.top('sc-101')]);
    expect(count('sc_leaderboard')).toBe(1);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('hands out copies so callers cannot corrupt the cache', async () => {
    installFetch();
    const lb = createLeaderboard();
    const first = await lb.top('sc-101');
    first[0].name = 'Mallory';
    first.pop();
    const again = await lb.top('sc-101');
    expect(again).toHaveLength(2);
    expect(again[0].name).toBe('Ada');
  });

  it('does not cache failures', async () => {
    let fail = true;
    const { count } = installFetch((fn, body, init) => (fail ? json({}, 503) : defaultHandler(fn, body, init)));
    const lb = createLeaderboard();
    await expect(lb.top('sc-101')).rejects.toMatchObject({ code: 'http_503' });
    fail = false;
    await expect(lb.top('sc-101')).resolves.toHaveLength(2);
    expect(count('sc_leaderboard')).toBe(2);
  });

  it('caches stats() for 30 s and invalidates it on submit', async () => {
    const { count } = installFetch();
    const lb = createLeaderboard();
    await lb.stats();
    await lb.stats();
    expect(count('sc_stats')).toBe(1);
    now += STATS_CACHE_TTL_MS;
    await lb.stats();
    expect(count('sc_stats')).toBe(2);
    await lb.submit('sc-101', 'Ada', 42_000);
    await lb.stats();
    expect(count('sc_stats')).toBe(3);
  });
});

// ───────────────────────────── submit() ─────────────────────────────

describe('submit()', () => {
  it('returns ok with rank and best time', async () => {
    installFetch();
    await expect(createLeaderboard().submit('sc-101', 'Ada', 52_000)).resolves.toEqual({ ok: true, rank: 2, bestMs: 52_000 });
  });

  it('passes through server rejection reasons', async () => {
    for (const reason of ['rate_limited', 'bad_time', 'unknown_level', 'bad_name']) {
      installFetch(() => json({ ok: false, reason }));
      const res = await createLeaderboard().submit('sc-101', 'Ada', 42_000);
      expect(res).toEqual({ ok: false, reason });
      expect(isOfflineReason(res.reason)).toBe(false);
    }
  });

  it('maps HTTP errors to http_<status> and network errors to network', async () => {
    installFetch(() => json({ message: 'nope' }, 401));
    const http = await createLeaderboard().submit('sc-101', 'Ada', 42_000);
    expect(http).toEqual({ ok: false, reason: 'http_401' });
    expect(isOfflineReason(http.reason)).toBe(true);

    installFetch(() => { throw new TypeError('NetworkError when attempting to fetch resource.'); });
    const net = await createLeaderboard().submit('sc-101', 'Ada', 42_000);
    expect(net).toEqual({ ok: false, reason: 'network' });
    expect(isOfflineReason(net.reason)).toBe(true);
  });

  it('flags unparseable success bodies as bad_response', async () => {
    installFetch(() => new Response('<!doctype html>', { status: 200 }));
    await expect(createLeaderboard().submit('sc-101', 'Ada', 42_000)).resolves.toEqual({ ok: false, reason: 'bad_response' });
  });

  it('sanitises the name before sending it', async () => {
    const { calls } = installFetch();
    await createLeaderboard().submit('sc-101', '  \u202EThe\tIntern\u0000 of the Month 2026  ', 42_000);
    expect(calls[0].body.p_name).toBe('The Intern of th');
  });

  it('validates locally without touching the network', async () => {
    const { fetchMock } = installFetch();
    const lb = createLeaderboard();
    await expect(lb.submit('sc-101', ' \u0000\u200B ', 42_000)).resolves.toEqual({ ok: false, reason: 'bad_name' });
    await expect(lb.submit('sc-101', 'Ada', Number.NaN)).resolves.toEqual({ ok: false, reason: 'bad_time' });
    await expect(lb.submit('sc-101', 'Ada', 0)).resolves.toEqual({ ok: false, reason: 'bad_time' });
    await expect(lb.submit('sc-101', 'Ada', 3_600_001)).resolves.toEqual({ ok: false, reason: 'bad_time' });
    await expect(lb.submit('Level One', 'Ada', 42_000)).resolves.toEqual({ ok: false, reason: 'unknown_level' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends identical submits only once, but lets failed ones be retried', async () => {
    let fail = false;
    const { count } = installFetch((fn, body, init) => (fail ? json({}, 502) : defaultHandler(fn, body, init)));
    const lb = createLeaderboard();
    const [a, b] = await Promise.all([lb.submit('sc-101', 'Ada', 42_000), lb.submit('sc-101', ' Ada ', 42_000.2)]);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
    await lb.submit('sc-101', 'Ada', 42_000);
    expect(count('sc_submit_run')).toBe(1);

    await lb.submit('sc-101', 'Ada', 41_000); // different time ⇒ new run
    expect(count('sc_submit_run')).toBe(2);

    fail = true;
    await expect(lb.submit('sc-102', 'Ada', 42_000)).resolves.toEqual({ ok: false, reason: 'http_502' });
    fail = false;
    await expect(lb.submit('sc-102', 'Ada', 42_000)).resolves.toMatchObject({ ok: true });
    expect(count('sc_submit_run')).toBe(4);
  });

  it('tolerates wrapped submit payloads', () => {
    expect(mapSubmit([{ ok: true, rank: '3', best_ms: '40000' }])).toEqual({ ok: true, rank: 3, bestMs: 40_000 });
    expect(mapSubmit({ sc_submit_run: { ok: true, rank: 1 } })).toEqual({ ok: true, rank: 1 });
    expect(mapSubmit({ ok: false })).toEqual({ ok: false, reason: 'rejected' });
    expect(mapSubmit(null)).toEqual({ ok: false, reason: 'bad_response' });
  });
});

// ───────────────────────────── stats() ─────────────────────────────

describe('stats()', () => {
  it('maps rows to a levelId → completions record', async () => {
    installFetch((fn) => json([
      { level_id: 'sc-101', completions: '1234' },
      { level_id: 'sc-102', completions: 0 },
      { level_id: 7, completions: 3 },
      { completions: 3 },
    ]));
    await expect(createLeaderboard().stats()).resolves.toEqual({ 'sc-101': 1234, 'sc-102': 0 });
  });

  it('rejects on HTTP/network failure', async () => {
    installFetch(() => json({}, 500));
    await expect(createLeaderboard().stats()).rejects.toMatchObject({ code: 'http_500' });
    installFetch(() => { throw new TypeError('Failed to fetch'); });
    await expect(createLeaderboard().stats()).rejects.toMatchObject({ code: 'network' });
  });
});

// ───────────────────────────── helpers ─────────────────────────────

describe('sanitizeName()', () => {
  it.each([
    ['  Ada  ', 'Ada'],
    ['a\u0000b\u0007c\u007F', 'abc'],
    ['a\tb\n\nc', 'a b c'],
    ['a    b', 'a b'],
    ['\u202Eevil\u202C', 'evil'],
    ['zero\u200Bwidth\uFEFF', 'zerowidth'],
    ['x'.repeat(40), 'x'.repeat(16)],
    ['abcdefghijklmno pqr', 'abcdefghijklmno'],
    ['\u1100\u1161\u11A8', '각'],
    ['👩\u200D💻 dev', '👩\u200D💻 dev'],
    ['', ''],
    ['   ', ''],
  ])('%j → %j', (input, expected) => {
    expect(sanitizeName(input)).toBe(expected);
  });

  it('counts code points, never splitting surrogate pairs', () => {
    const out = sanitizeName('😀'.repeat(20));
    expect(Array.from(out)).toHaveLength(16);
    expect(out).toBe('😀'.repeat(16));
    expect(sanitizeName('\uD800lone')).toBe('lone');
  });

  it('handles non-strings', () => {
    expect(sanitizeName(undefined)).toBe('');
    expect(sanitizeName(42)).toBe('');
  });
});

describe('submitReasonText()', () => {
  it('has natural en/ko text for every reason', () => {
    for (const r of [undefined, 'disabled', 'network', 'timeout', 'bad_response', 'http_500', 'rate_limited',
      'bad_name', 'bad_time', 'unknown_level', 'bad_client', 'something_new']) {
      const t = submitReasonText(r);
      expect(typeof t).toBe('object');
      const { en, ko } = t as { en: string; ko: string };
      expect(en.length).toBeGreaterThan(5);
      expect(ko).toMatch(/[가-힣]/);
    }
    expect(submitReasonText('http_503')).toEqual(submitReasonText('network'));
  });
});

describe('robustness', () => {
  it('never throws synchronously, even with garbage input', () => {
    installFetch();
    const lb = createLeaderboard();
    const bad = null as unknown as string;
    expect(() => lb.top(bad, -Infinity).catch(() => undefined)).not.toThrow();
    expect(() => lb.submit(bad, bad, bad as unknown as number)).not.toThrow();
    expect(() => lb.stats().catch(() => undefined)).not.toThrow();
  });
});
