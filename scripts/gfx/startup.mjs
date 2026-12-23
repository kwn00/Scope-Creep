#!/usr/bin/env node
/**
 * The first minute of a player, measured in the real game (no test mode): page → menu → live title → level → play.
 * Reports when each thing appears, every main-thread task over 50 ms with its phase, and the frames of the first seconds of play.
 *
 *   node scripts/gfx/startup.mjs --dist <dir> [--levels sc-101,sc-110] [--q high] [--w 1280 --h 720] [--title] [--play 8]
 *        [--mute] [--profile] [--memory] [--heap] [--out file.json]
 *
 *   --title     start at the menu, wait for the live title scene, then open the level from there
 *   --mute      nothing is drawn: what is left is the scripts' own work, the part that is the same on a machine with a GPU
 *   --memory    the memory of every browser process over time
 *   --heap      what the page's memory consists of when play begins and when it ends (Chrome's own accounting)
 *   --profile   sample the main thread and name the functions behind the longest tasks (build with --minify false)
 *
 * Every level in a fresh page with a cold cache. The machine has no GPU: times that wait for drawing are only good for
 * comparing builds on an idle machine, the scripts' own share is real.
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
const LEVELS = opt('--levels', 'sc-101').split(',');
const Q = opt('--q', 'high');
const viewport = { width: Number(opt('--w', '1280')), height: Number(opt('--h', '720')) };
const PLAY = Number(opt('--play', '8'));
const TITLE = args.includes('--title');
const PROFILE = args.includes('--profile');
const OUT = opt('--out', null);

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const port = await freePort();
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 200) throw e; await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** Largest memory of the page's and of the GPU process so far (MB). */
const peak = { renderer: 0, gpu: 0 };
/** --memory: every process of the browser over time. */
const timeline = [];
/** No process may take more than this (MB). */
const LIMIT = Number(opt('--limit', '3200'));
const t0 = Date.now();
const watch = setInterval(() => {
  try {
    const mine = new Set([process.pid]);
    const all = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).map((d) => { try { const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); return { pid: Number(d), ppid: Number(st.slice(st.lastIndexOf(')') + 2).split(' ')[1]) }; } catch { return null; } }).filter(Boolean);
    for (let n = -1; n !== mine.size; ) { n = mine.size; for (const p of all) if (mine.has(p.ppid)) mine.add(p.pid); }
    const now = [];
    timeline.push([Math.round((Date.now() - t0) / 1000), now]);
    for (const pid of mine) {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      const type = /--type=([a-z-]+)/.exec(cmd)?.[1];
      const rss = Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
      if (rss > 150 && pid !== process.pid) now.push(`${type ?? 'browser'}${/utility-sub-type=([\w.]+)/.exec(cmd)?.[1] ?? ''}:${pid} ${Math.round(rss)}`);
      const k = cmd.includes('--type=renderer') ? 'renderer' : cmd.includes('--type=gpu-process') ? 'gpu' : null;
      if (k) peak[k] = Math.max(peak[k], rss);
      if (rss > LIMIT) {
        console.log(`${type ?? 'browser'} ${pid} holds ${Math.round(rss)} MB: stopped, others work on this machine`);
        for (const [t, l] of timeline.filter((_, i) => i % 6 === 0)) console.log(`   ${t}s ${l.join('  ')}`);
        process.exit(1);
      }
    }
  } catch { /* a process ended meanwhile */ }
}, 500);
watch.unref();

/** Chrome's own list of what holds memory: allocator → MB, for the page's process. */
async function heap() {
  const s = await browser.newBrowserCDPSession();
  const events = [];
  s.on('Tracing.dataCollected', (e) => events.push(...e.value));
  const done = new Promise((r) => s.once('Tracing.tracingComplete', r));
  await s.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } });
  await s.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' });
  await s.send('Tracing.end');
  await done;
  await s.detach();
  const names = new Map(events.filter((e) => e.name === 'process_name').map((e) => [e.pid, e.args.name]));
  const out = {};
  for (const e of events) {
    const all = e.args?.dumps?.allocators;
    if (!all || !/Renderer/.test(names.get(e.pid) ?? 'Renderer')) continue;
    for (const [n, a] of Object.entries(all)) {
      const size = a.attrs?.size ? parseInt(a.attrs.size.value, 16) / 1048576 : 0;
      if (size > 8 && n.split('/').length <= 3) out[n] = Math.max(out[n] ?? 0, Math.round(size));
    }
  }
  return out;
}

const rows = [];
for (const id of LEVELS) {
  peak.renderer = peak.gpu = 0;
  timeline.length = 0;
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const notes = [];
  page.on('crash', () => { console.log('the page crashed'); for (const [t, l] of timeline) console.log(`   ${t}s ${l.join('  ')}`); process.exit(1); });
  page.on('pageerror', (e) => notes.push('pageerror ' + e));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') notes.push(`${m.type()} ${m.text()}`); });
  await page.addInitScript((q) => {
    // A locked pointer makes a headless browser send itself mouse moves without end: gigabytes of them while frames are slow
    // here. The game goes on without the lock.
    Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('no pointer here', 'NotAllowedError'));
    try {
      const s = JSON.parse(localStorage.getItem('scope-creep:v1') ?? '{}');
      s.settings = { ...(s.settings ?? {}), quality: q, music: false, masterVolume: 0 };
      s.progress = { unlocked: 10, best: {}, completed: {} };
      localStorage.setItem('scope-creep:v1', JSON.stringify(s));
    } catch { /* blocked */ }
    const T = (window.__startup = { tasks: [], frames: [], at: {} });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) T.tasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
    const seen = (k) => { T.at[k] ??= performance.now(); };
    let last = 0;
    const tick = (t) => {
      requestAnimationFrame(tick);
      if (T.recording) T.frames.push(t - last);
      last = t;
      if (window.__scope?.ready) seen('engine');
      const doors = document.querySelector('.sc-doors');
      if (doors?.classList.contains('is-shut')) T.shut = true;
      else if (T.shut) seen('level');
      const still = document.querySelector('.sc-still');
      if (still && (still.classList.contains('is-gone') || still.hidden)) seen('title');
    };
    requestAnimationFrame(tick);
  }, Q);
  if (args.includes('--mute')) await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype;
    const ext = P.getExtension;
    P.getExtension = function (n) { return n === 'WEBGL_multi_draw' ? null : ext.call(this, n); };
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear', 'clearBufferfv', 'blitFramebuffer', 'generateMipmap']) P[n] = () => {};
  });
  let cdp = null;
  let offset = 0;
  if (PROFILE) {
    cdp = await ctx.newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  }
  const go = page.goto(`${base}/${TITLE ? '' : `?level=${id}`}`, { waitUntil: 'commit' });
  if (cdp) { await go; await cdp.send('Profiler.start'); }
  await go;
  if (TITLE) {
    await page.waitForFunction(() => window.__startup.at.title, null, { timeout: 900000 });
    await page.waitForTimeout(4000);
    await page.evaluate((l) => { window.__startup.at.opened = performance.now(); window.__startup.shut = false; window.__scopeOpen?.(l); }, id);
    // the menu's own button starts the first level
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__startup.at.level, null, { timeout: 900000, polling: 100 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const T = window.__startup; T.at.play = performance.now(); });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  await page.evaluate(() => { window.__startup.recording = true; });
  const heaps = args.includes('--heap') ? [await heap()] : null;
  // walk and look around
  await page.keyboard.down('w');
  await page.waitForTimeout(PLAY * 1000);
  await page.keyboard.up('w');
  if (heaps) {
    heaps.push(await heap());
    const [a, b] = heaps;
    console.log('   memory of the page, MB, start → end of play');
    for (const n of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort((x, y) => Math.abs((b[y] ?? 0) - (a[y] ?? 0)) - Math.abs((b[x] ?? 0) - (a[x] ?? 0))).slice(0, 24)) console.log(`     ${n}: ${a[n] ?? 0} → ${b[n] ?? 0}`);
  }
  if (args.includes('--memory')) for (const [t, l] of timeline.filter((_, i) => i % 3 === 0)) console.log(`   ${t}s ${l.join('  ')}`);
  const res = await page.evaluate(() => { const T = window.__startup; T.recording = false; const s = window.__scopeRender?.stats(); return { at: T.at, tasks: T.tasks, frames: T.frames, now: performance.now(), stats: { quality: s?.quality, scale: s?.scale, frameMs: s?.frameMs, chunks: s?.lighting?.chunks, probeMs: s?.lighting?.probeMs, shadow: s?.lighting?.shadow, level: s?.pipeline?.featureLevel }, ext: window.__scopeExterior, marks: performance.getEntriesByType('measure').map((m) => [m.name, Math.round(m.startTime), Math.round(m.duration)]) }; });
  const ms = (v) => (v === undefined ? '–' : `${(v / 1000).toFixed(1)} s`);
  const phase = (t) => (t >= res.at.play ? 'play' : t >= (res.at.level ?? 1e12) ? 'intro' : t >= (res.at.engine ?? 1e12) ? 'level' : 'boot');
  const by = {};
  for (const [t, d] of res.tasks) { const k = phase(t); (by[k] ??= []).push(d); }
  const frames = [...res.frames].sort((a, b) => a - b);
  console.log(`\n${id} ${Q} ${viewport.width}x${viewport.height}: engine ${ms(res.at.engine)}  title ${ms(res.at.title)}  level shown ${ms(res.at.level)}${res.at.opened ? ` (${ms(res.at.level - res.at.opened)} after the click)` : ''}`);
  for (const [k, l] of Object.entries(by)) console.log(`   ${k.padEnd(6)} longest task ${Math.round(Math.max(...l))} ms, ${l.length} over 50 ms, blocked ${Math.round(l.reduce((a, d) => a + d - 50, 0))} ms`);
  const worst = [...res.tasks].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, d]) => `${Math.round(d)}@${Math.round(t)}`);
  console.log(`   longest tasks: ${worst.join(' ')}`);
  console.log(`   memory at most: page ${Math.round(peak.renderer)} MB, GPU process ${Math.round(peak.gpu)} MB`);
  console.log(`   play: ${frames.length} frames, median ${Math.round(frames[frames.length >> 1] ?? 0)} ms, worst ${Math.round(frames[frames.length - 1] ?? 0)} ms`);
  console.log(`   ${JSON.stringify(res.stats)}\n   exterior ${JSON.stringify(res.ext)}`);
  if (res.marks.length) console.log('   ' + res.marks.map(([n, t, d]) => `${n} ${d}@${t}`).join('  '));
  if (notes.length) console.log('   ' + [...new Set(notes)].slice(0, 8).join('\n   '));
  if (cdp) {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const page0 = await page.evaluate(() => performance.now());
    offset = metrics.find((m) => m.name === 'Timestamp').value * 1000 - page0;
    const { profile } = await cdp.send('Profiler.stop');
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const times = [];
    let t = profile.startTime;
    profile.timeDeltas.forEach((d) => { t += d; times.push(t / 1000 - offset); });
    const label = (n) => `${n.callFrame.functionName || 'anon'}:${n.callFrame.lineNumber + 1}`;
    // what the main thread does in every phase of loading: idle = it waits for workers, the driver or a download
    for (const [name, from, long] of res.marks) {
      const own = new Map();
      for (let i = 0; i < times.length; i++) if (times[i] >= from && times[i] <= from + long) { const l = label(nodes.get(profile.samples[i])).replace(/^\((\w[\w ]*)\):0$/, '$1'); own.set(l, (own.get(l) ?? 0) + profile.timeDeltas[i] / 1000); }
      const of = (k) => Math.round(own.get(k) ?? 0);
      const rest = [...own].filter(([k]) => !['idle', 'program', 'garbage collector'].includes(k)).sort((a, b) => b[1] - a[1]);
      console.log(`   ${name} ${long} ms: scripts ${Math.round(rest.reduce((a, [, v]) => a + v, 0))}, browser ${of('program')}, garbage ${of('garbage collector')}, idle ${of('idle')}; most: ${rest.slice(0, 14).map(([k, v]) => `${k} ${Math.round(v)}`).join(' · ')}`);
    }
    for (const [s, d] of [...res.tasks].sort((a, b) => b[1] - a[1]).slice(0, 14)) {
      const total = new Map();
      const self = new Map();
      for (let i = 0; i < times.length; i++) {
        if (times[i] < s || times[i] > s + d) continue;
        const dt = profile.timeDeltas[i] / 1000;
        const seen = new Set();
        const own = label(nodes.get(profile.samples[i]));
        self.set(own, (self.get(own) ?? 0) + dt);
        for (let n = profile.samples[i]; n !== undefined; n = parent.get(n)) { const l = label(nodes.get(n)); if (!seen.has(l)) { seen.add(l); total.set(l, (total.get(l) ?? 0) + dt); } }
      }
      const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, v]) => `${n} ${Math.round(v)}`).join(' · ');
      console.log(`   ${phase(s)} @${Math.round(s)} ${Math.round(d)} ms\n      total: ${top(total, 16)}\n      self:  ${top(self, 8)}`);
    }
  }
  rows.push({ level: id, q: Q, ...res, frames });
  await ctx.close();
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(rows));
await browser.close();
server.kill();
process.exit(0);
