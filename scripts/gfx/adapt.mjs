#!/usr/bin/env node
/**
 * The quality governor in the running game, on a machine whose speed is made up: drawing is switched off (a frame then costs a few
 * milliseconds here) and every frame is held up as long as that many pixels and features would take on the pretended GPU.
 * Plays a level for a while and prints when the game changed its resolution, features or tier.
 *
 *   node scripts/gfx/adapt.mjs --dist <dir> [--level sc-109] [--only name] [--seconds 25] [--out dir]
 *
 * Without a GPU timer the delay blocks the frame itself; with one it is also what the timer reports.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const LEVEL = opt('--level', 'sc-109');
const ONLY = opt('--only', null);
const SECONDS = Number(opt('--seconds', '25'));
const OUT = opt('--out', null);

/** ms = GPU time of a frame of tier 'high' at 1280 × 720 with everything on; peak = times that from second 8 to 14. */
const MACHINES = {
  fast: { ms: 3, timer: true },
  'fast, no timer': { ms: 3 },
  'fast, busy for six seconds': { ms: 6, peak: 5, timer: true },
  slow: { ms: 26, timer: true },
  'slow, no timer': { ms: 26 },
  'very slow, no timer': { ms: 95 },
  'hidden for a while': { ms: 6, hide: true },
};

const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 200) throw e; await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

for (const [name, m] of Object.entries(MACHINES)) {
  if (ONLY && !name.includes(ONLY)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const notes = [];
  page.on('pageerror', (e) => notes.push('pageerror ' + e));
  page.on('console', (x) => { if (x.type() === 'error') notes.push(x.text()); });
  await page.addInitScript((m) => {
    // A locked pointer makes a headless browser send itself mouse moves without end: gigabytes of them while frames are slow
    // here. The game goes on without the lock.
    Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('no pointer here', 'NotAllowedError'));
    localStorage.setItem('scope-creep:v1', JSON.stringify({ settings: { quality: 'high', music: false, masterVolume: 0 }, progress: { unlocked: 10, best: {}, completed: {} } }));
    // as if a first visit had guessed 'high'; it is up to the measurement now
    localStorage.setItem('scope-creep:tier', JSON.stringify({ by: 'auto', tier: 'high' }));
    const P = WebGL2RenderingContext.prototype;
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear', 'clearBufferfv', 'blitFramebuffer', 'generateMipmap']) P[n] = () => {};
    const T = (window.__adapt = { log: [], peak: 1, t0: 0 });
    // what the pretended GPU would take for the frame that has just been submitted
    const TIER = { low: 0.32, medium: 0.6, high: 1, ultra: 1.6 };
    const FEATURE = [1, 0.82, 0.74, 0.65];
    const cost = () => {
      const s = window.__scopeRender?.stats();
      if (!s) return 0;
      const p = s.pipeline;
      const px = p ? (p.width * p.height) / 921600 : (s.pixelRatio * s.pixelRatio * innerWidth * innerHeight) / 921600;
      return m.ms * T.peak * TIER[s.quality] * (0.3 + 0.7 * px * FEATURE[p?.featureLevel ?? 0]);
    };
    const hold = (ms) => { const e = performance.now() + ms; while (performance.now() < e); };
    // timing behind the loading bar waits for a fence: it falls when the pretended GPU is done
    P.fenceSync = () => ({ at: performance.now() + cost() });
    P.clientWaitSync = function (f) { return performance.now() >= f.at ? this.ALREADY_SIGNALED : this.TIMEOUT_EXPIRED; };
    P.deleteSync = () => {};
    const ext = P.getExtension;
    const ELAPSED = 0x88bf;
    P.getExtension = function (n) { return n === 'WEBGL_multi_draw' ? null : n === 'EXT_disjoint_timer_query_webgl2' ? (m.timer ? { TIME_ELAPSED_EXT: ELAPSED, GPU_DISJOINT_EXT: 0x8fbb } : null) : ext.call(this, n); };
    P.createQuery = () => ({ ms: 0, at: 0 });
    let open = null;
    P.beginQuery = (t, q) => { open = q; };
    P.endQuery = () => { open.ms = cost(); open.at = performance.now() + 25; };
    P.getQueryParameter = function (q, w) { return w === this.QUERY_RESULT_AVAILABLE ? performance.now() >= q.at : q.ms * 1e6; };
    const par = P.getParameter;
    P.getParameter = function (x) { return x === 0x8fbb ? false : par.call(this, x); };
    const raf = window.requestAnimationFrame.bind(window);
    let last = 0;
    const tick = (t) => {
      raf(tick);
      const s = window.__scopeRender?.stats();
      if (T.t0) {
        hold(Math.max(0, cost() - 4));
        T.log.push([Math.round(performance.now() - T.t0), Math.round((t - last) * 10) / 10, s.scale, s.pipeline?.featureLevel ?? 0, s.quality, s.governor.bound]);
      }
      last = t;
    };
    raf(tick);
  }, m);
  await page.goto(`${base}/?level=${LEVEL}`, { waitUntil: 'load' });
  await page.waitForFunction(() => { const d = document.querySelector('.sc-doors'); if (d?.classList.contains('is-shut')) window.__adapt.shut = true; return window.__adapt.shut && !d.classList.contains('is-shut'); }, null, { timeout: 600000, polling: 100 });
  const start = await page.evaluate(() => { const s = window.__scopeRender.stats(); return `${s.quality} ${s.scale} −${s.pipeline?.featureLevel ?? 0}, remembered ${localStorage.getItem('scope-creep:tier')}`; });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.__adapt.t0 = performance.now(); });
  const until = Date.now() + SECONDS * 1000;
  if (m.peak) { await page.waitForTimeout(8000); await page.evaluate((p) => { window.__adapt.peak = p; }, m.peak); await page.waitForTimeout(6000); await page.evaluate(() => { window.__adapt.peak = 1; }); }
  if (m.hide) {
    await page.waitForTimeout(5000);
    const other = await ctx.newPage(); // the game's tab goes to the back
    await other.bringToFront();
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await other.waitForTimeout(5000);
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await page.bringToFront();
    await other.close();
  }
  await page.waitForTimeout(Math.max(500, until - Date.now()));
  const log = await page.evaluate(() => window.__adapt.log);
  const ch = log.filter((x, i) => i > 0 && (x[2] !== log[i - 1][2] || x[3] !== log[i - 1][3] || x[4] !== log[i - 1][4]));
  const tail = log.slice(-60);
  const mean = tail.reduce((a, x) => a + x[1], 0) / tail.length;
  console.log(`\n${name} (${m.ms} ms${m.peak ? `, × ${m.peak} from 8 to 14 s` : ''}${m.timer ? ', timer' : ''})\n   behind the doors: ${start}`);
  console.log(`   play: ${ch.length} changes ${ch.slice(0, 14).map((c) => `${(c[0] / 1000).toFixed(1)}s ${c[2]}${c[3] ? `/−${c[3]}` : ''}`).join(' → ')}; at the end ${tail.at(-1)[2]}/−${tail.at(-1)[3]} ${tail.at(-1)[4]}, ${(1000 / mean).toFixed(0)} fps, blamed on ${tail.at(-1)[5] ?? '–'}`);
  if (notes.length) console.log('   ' + [...new Set(notes)].slice(0, 5).join('\n   '));
  if (OUT) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, `adapt-${name.replace(/[^a-z]+/g, '-')}.json`), JSON.stringify(log)); }
  await ctx.close();
}
await browser.close();
server.kill();
process.exit(0);
