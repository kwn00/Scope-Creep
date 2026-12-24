/** Downloads: a stumbling network is asked again, and a file of another version of the site is noticed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const body = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);
const digest = async (s: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body(s))).subarray(0, 5), (b) => b.toString(16).padStart(2, '0')).join('');

/** What the server has right now, by path; a number is a status, 'down' no answer at all. */
let site: Record<string, string | number | 'down'>;
let asked: string[];
const load = async (): Promise<typeof import('../src/assets')> => {
  vi.resetModules();
  return import('../src/assets');
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  asked = [];
  vi.stubGlobal('fetch', async (url: string, o?: RequestInit) => {
    asked.push(`${url}${o?.cache === 'reload' ? ' again' : ''}`);
    const f = site[url.replace('/gfx/', '').split('?')[0]];
    if (f === undefined) return new Response('', { status: 404 });
    if (f === 'down') throw new TypeError('network');
    if (typeof f === 'number') return new Response('', { status: f });
    return new Response(body(f), { headers: { 'content-type': url.endsWith('manifest.json') ? 'application/json' : 'application/octet-stream' } });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('downloads', () => {
  it('asks for the list of files again after a failure', async () => {
    site = { 'manifest.json': 'down' };
    const a = await load();
    const first = a.loadManifest();
    await vi.advanceTimersByTimeAsync(5000);
    await first;
    expect(asked).toHaveLength(3);
    expect(a.hasAsset('decor/x.glb.gz')).toBe(false);
    expect(a.wasUndelivered('decor/x.glb.gz')).toBe(true); // unknown: nobody may remember it as missing
    site = { 'manifest.json': JSON.stringify({ 'decor/x.glb.gz': '1' }) };
    await a.loadManifest();
    expect(a.hasAsset('decor/x.glb.gz')).toBe(true);
    await a.loadManifest();
    expect(asked).toHaveLength(4);
  });

  it('tries a file three times, and remembers that it was the network', async () => {
    site = { 'manifest.json': JSON.stringify({ 'tex/a.ktx2': '1' }), 'tex/a.ktx2': 503 };
    const a = await load();
    await a.loadManifest();
    const p = a.loadBinary('tex/a.ktx2');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBeNull();
    expect(asked).toHaveLength(4);
    expect(a.wasUndelivered('tex/a.ktx2')).toBe(true);
    site['tex/a.ktx2'] = 'pixels';
    expect(await a.loadBinary('tex/a.ktx2')).not.toBeNull();
    expect(a.wasUndelivered('tex/a.ktx2')).toBe(false);
  });

  it('notices that the site was updated while the page was open', async () => {
    site = { 'manifest.json': JSON.stringify({ 'bake/r.scb': await digest('light'), 'bake/s.scb': await digest('old'), 'decor/s.glb.gz': '0123456789' }), 'bake/r.scb': 'light', 'bake/s.scb': 'new', 'decor/s.glb.gz': 'glTF' };
    const a = await load();
    await a.loadManifest();
    expect(await a.loadBinary('bake/r.scb')).not.toBeNull();
    expect(await a.loadBinary('decor/s.glb.gz')).not.toBeNull(); // unpacked by the server: cannot be compared
    expect(a.pageOutdated()).toBe(false);
    expect(await a.loadBinary('bake/s.scb')).not.toBeNull(); // better an odd level than none
    expect(asked.filter((x) => x.includes('s.scb'))).toHaveLength(2);
    expect(asked[asked.length - 1]).toMatch(/ again$/); // past the browser's own copy
    expect(a.pageOutdated()).toBe(true);
  });
});
