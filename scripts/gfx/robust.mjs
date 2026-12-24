#!/usr/bin/env node
/**
 * Browsers and GPUs that lack something, or lose everything in the middle: does the game work, fall back, or at least say
 * why not? Takes a picture of every case and prints what the page reported.
 *
 *   node scripts/gfx/robust.mjs --dist <dir> --out <dir> [--level sc-103] [--only name]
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
const OUT = path.resolve(opt('--out', path.join(ROOT, 'e2e-artifacts/robust')));
const LEVEL = opt('--level', 'sc-103');
const ONLY = opt('--only', null);
fs.mkdirSync(OUT, { recursive: true });

/** `lack` runs in the page before the game. `test`: load through the debug interface at this tier. */
const CASES = {
  'no-webgl2': { game: true, lack: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : g.call(this, t, ...a); }; } },
  'no-float-targets': { q: 'high', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getExtension; P.getExtension = function (n) { return /color_buffer/.test(n) ? null : g.call(this, n); }; const s = P.getSupportedExtensions; P.getSupportedExtensions = function () { return s.call(this).filter((n) => !/color_buffer/.test(n)); }; const c = P.checkFramebufferStatus; void c; } },
  'no-float32-targets': { q: 'high', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getExtension; P.getExtension = function (n) { return n === 'EXT_color_buffer_float' ? null : g.call(this, n); }; } },
  'small-textures': { q: 'high', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getParameter; P.getParameter = function (p) { const v = g.call(this, p); return p === this.MAX_TEXTURE_SIZE || p === this.MAX_CUBE_MAP_TEXTURE_SIZE || p === this.MAX_RENDERBUFFER_SIZE ? Math.min(v, 2048) : v; }; const chk = (n) => { const o = P[n]; P[n] = function (...a) { const big = n === 'texStorage2D' ? Math.max(a[3], a[4]) : Math.max(typeof a[3] === 'number' && a.length > 6 ? a[3] : 0, typeof a[4] === 'number' && a.length > 6 ? a[4] : 0); if (big > 2048) (window.__tooBig ??= []).push(`${n} ${a.slice(3, 5)}`); return o.apply(this, a); }; }; chk('texStorage2D'); chk('texImage2D'); } },
  'three-draw-buffers': { q: 'high', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getParameter; P.getParameter = function (p) { return p === this.MAX_DRAW_BUFFERS || p === this.MAX_COLOR_ATTACHMENTS ? 3 : g.call(this, p); }; } },
  'no-parallel-compile': { q: 'medium', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getExtension; P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? null : g.call(this, n); }; } },
  'phone-gpu': { game: true, wait: 'level', lack: () => { const P = WebGL2RenderingContext.prototype, g = P.getParameter; P.getParameter = function (p) { return p === 0x9246 ? 'Adreno (TM) 740' : g.call(this, p); }; } },
  'no-workers': { q: 'low', lack: () => { window.Worker = class { constructor() { throw new Error('blocked'); } }; } },
  'lost-and-restored': { q: 'high', lose: 900 },
  'lost-while-loading': { game: true, wait: 'level', quality: 'low', loseAt: [20, 64, 80] },
  'lost-for-good': { game: true, wait: 'level', quality: 'low', lose: -1 },
};

const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 200) throw e; await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

for (const [name, c] of Object.entries(CASES)) {
  if (ONLY && !ONLY.split(',').includes(name)) continue;
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  const notes = [];
  page.on('pageerror', (e) => notes.push('pageerror ' + e));
  page.on('console', (x) => { if (x.type() === 'error' || x.type() === 'warning') notes.push(`${x.type()} ${x.text().slice(0, 220)}`); });
  // a locked pointer floods a headless browser with mouse moves (see startup.mjs)
  await page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('no pointer here', 'NotAllowedError')); });
  if (c.lack) await page.addInitScript(c.lack);
  if (c.quality) await page.addInitScript((q) => { localStorage.setItem('scope-creep:v1', JSON.stringify({ settings: { quality: q } })); localStorage.setItem('scope-creep:tier', JSON.stringify({ by: 'player', tier: q })); }, c.quality);
  let state = '';
  const shot = async (n) => page.screenshot({ path: path.join(OUT, `${n}.png`), timeout: 240000 });
  try {
    if (c.game) {
      await page.goto(`${base}/?level=${LEVEL}`, { waitUntil: 'load' });
      for (const at of c.loseAt ?? []) {
        // the first one hits the downloads, the others the level that is being built; every time it starts again
        await page.waitForFunction((p) => Number(document.querySelector('.sc-doors__bar')?.getAttribute('aria-valuenow')) >= p, at, { timeout: 600000, polling: 20 });
        await page.evaluate(async () => {
          const x = document.querySelector('.sc-stage canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
          x.loseContext();
          await new Promise((r) => setTimeout(r, 400));
          x.restoreContext();
        });
      }
      if (c.wait === 'level') {
        await page.waitForFunction(() => { const d = document.querySelector('.sc-doors'); if (d?.classList.contains('is-shut')) window.__shut = true; return window.__shut && !d.classList.contains('is-shut'); }, null, { timeout: 600000, polling: 200 });
        await page.waitForTimeout(1500);
      } else await page.waitForTimeout(6000);
    } else {
      await page.goto(`${base}/?test=1&q=${c.q}&aa=2`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 600000 });
      await page.evaluate(async (l) => { await window.__scope.load(l); window.__scope.render(); }, LEVEL);
    }
    if (c.lose) {
      await shot(`${name}-before`);
      const px = await page.evaluate(async (ms) => {
        const canvas = document.querySelector('canvas');
        const gl = canvas.getContext('webgl2');
        const x = gl.getExtension('WEBGL_lose_context');
        x.loseContext();
        await new Promise((r) => setTimeout(r, Math.abs(ms)));
        if (ms > 0) { x.restoreContext(); await new Promise((r) => setTimeout(r, 1500)); }
        return gl.isContextLost();
      }, c.lose);
      state += ` lost: ${px};`;
      if (c.lose < 0) await page.waitForTimeout(11500);
      else await page.evaluate(() => { window.__scope.render(); });
    }
    state += await page.evaluate(() => {
      const s = window.__scopeRender?.stats?.();
      const text = [...document.querySelectorAll('[role=alert]')].map((e) => e.innerText).join(' | ');
      return ` ${s ? `tier ${s.quality}, pipeline ${s.pipeline ? `on (failed: ${s.pipeline.failed.join() || 'none'})` : 'off'}, baked ${s.lighting?.baked}` : 'no renderer'}${text ? `; says: ${text.replace(/\n+/g, ' / ')}` : ''}${window.__tooBig ? `; too big: ${window.__tooBig.join()}` : ''}`;
    });
  } catch (e) {
    state += ` FAILED ${String(e).split('\n')[0]}`;
  }
  await shot(name);
  console.log(`${name}:${state}`);
  for (const n of [...new Set(notes)].slice(0, 6)) console.log(`   ${n}`);
  await ctx.close();
}
await browser.close();
server.kill();
process.exit(0);
