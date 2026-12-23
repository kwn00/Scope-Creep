#!/usr/bin/env node
/**
 * Look probe: renders the spawn view plus every view of scripts/gfx/views.json and reports the cost of
 * each frame (draw calls and triangles; scripts/gfx/cost.mjs is the exact audit) and the sampler count of every shader.
 *
 *   node scripts/gfx/shots.mjs --dist <dir> --out <dir> [--levels sc-101,sc-104] [--only name,name]
 *        [--at "name:x,y,z,yaw,pitch;…"] [--q high,low] [--views file.json] [--w 1280 --h 720] [--aa 4] [--nospawn] [--noshot] [--hud] [--sheet]
 *
 * About 6 s per view at 1280x720 with --aa 4 (sub-frames), 1.5 s with --w 960 --h 540 --aa 2 (drafts), plus
 * 20 s per run. Keep a run under a minute with --only, and run it through scripts/gfx/slot.sh when others
 * are using the machine. The first view of a level includes shader compilation.
 *
 * Build first: `npx vite build --outDir <dir> --emptyOutDir`. A view is { name, pos:[x,y,z], yaw, pitch }
 * (feet position, degrees) or { name, pos, target:[x,y,z] }. Uses SwiftShader: looks are faithful, speed is not.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['dist', 'out', 'levels', 'only', 'at', 'q', 'views', 'w', 'h', 'aa', 'nospawn', 'noshot', 'hud', 'sheet'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const OUT = path.resolve(opt('--out', path.join(ROOT, 'e2e-artifacts/shots')));
const VIEWS = JSON.parse(fs.readFileSync(opt('--views', path.join(HERE, 'views.json')), 'utf8'));
const LEVELS = opt('--levels', Object.keys(VIEWS).join(',')).split(',');
const QS = opt('--q', 'high').split(',');
const ONLY = opt('--only', null);
const W = Number(opt('--w', '1280'));
const H = Number(opt('--h', '720'));
const AA = Math.max(1, Number(opt('--aa', '4')));
/** Extra views from the command line: name:x,y,z,yaw,pitch;name:… (feet position, degrees). Only these, unless --only names others. */
const AT = opt('--at', '').split(';').filter(Boolean).map((v, i) => { const [n, p] = v.includes(':') ? v.split(':') : [`at${i + 1}`, v]; const [x, y, z, yaw = 0, pitch = 0] = p.split(',').map(Number); return { name: n.trim(), pos: [x, y, z], yaw, pitch }; });
const NOSPAWN = args.includes('--nospawn');
const NOSHOT = args.includes('--noshot');
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();

function freePort() {
  return new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
async function waitHttp(url) { for (let i = 0; i < 200; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('no server'); }

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch {} });
await waitHttp(base + '/');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
fs.mkdirSync(OUT, { recursive: true });

const frameInfo = () => page.evaluate(() => {
  const g = window.__scopeDev.game; const r = g.renderer;
  r.info.autoReset = false; r.info.reset();
  window.__scope.render();
  const res = { calls: r.info.render.calls, tris: r.info.render.triangles };
  r.info.autoReset = true;
  return res;
});

const report = [];
for (const q of QS) {
  await page.goto(`${base}/?test=1&q=${q}&aa=${AA}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope && window.__scope.ready === true, null, { timeout: 300000 });
  if (!args.includes('--hud')) await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
  for (const id of LEVELS) {
    const t0 = Date.now();
    await page.evaluate(async (lid) => { await window.__scope.load(lid); }, id);
    const loadMs = Date.now() - t0;
    const meta = await page.evaluate(() => {
      const game = window.__scopeDev.game; const def = game.level;
      let stats = null;
      game.scene.traverse((o) => { if (o.name === 'decor:batch') stats = o.userData.stats; });
      const s = window.__scope.state();
      return {
        decor: def.elements.filter((e) => e.type === 'decor').length,
        lights: def.elements.filter((e) => e.type === 'light').length,
        batch: stats, pos: s.player.pos, yaw: s.player.yaw, pitch: s.player.pitch,
      };
    });
    console.log(`${q} ${id} load ${loadMs}ms decor ${meta.decor} lights ${meta.lights} batch ${JSON.stringify(meta.batch)}`);
    let maxC = 0, maxT = 0;
    const views = [];
    if (!NOSPAWN) views.push({ name: 'spawn', pos: meta.pos, yaw: meta.yaw, pitch: meta.pitch });
    views.push(...(VIEWS[id] ?? []), ...AT.map((v) => ({ ...v, at: true })));
    let vi = 0;
    for (const v of views) {
      vi++;
      if ((ONLY || AT.length) && !v.at && !(ONLY ?? '').split(',').some((o) => o && v.name.includes(o))) continue;
      // A mesh vertex lying exactly in the camera plane (w = 0, easy to hit with round coordinates) makes
      // SwiftShader draw its triangles with a wrong depth: nudge every view off the round numbers.
      await page.evaluate((v) => { v = { ...v, pos: [v.pos[0] + 0.013, v.pos[1], v.pos[2] + 0.017] }; const aim = () => { window.__scope.teleport(v.pos, v.yaw ?? 0, v.pitch ?? 0); if (v.target) window.__scope.lookAt(v.target); }; aim(); window.__scope.step(1); aim(); }, v);
      const iv = await frameInfo();
      maxC = Math.max(maxC, iv.calls); maxT = Math.max(maxT, iv.tris);
      report.push({ q, id, view: v.name, ...iv });
      console.log(`   ${v.name}: calls ${iv.calls} tris ${iv.tris}`);
      if (!NOSHOT) await page.screenshot({ timeout: 240000, path: path.join(OUT, `${id}-${q}-${String(vi).padStart(2, '0')}-${v.name}.png`) });
    }
    report.push({ q, id, view: 'MAX', calls: maxC, tris: maxT, loadMs, decor: meta.decor, lights: meta.lights });
    // Sampler budget: ANGLE/Metal and D3D11 allow 16 texture units per fragment shader.
    const samplers = await page.evaluate(() => {
      const r = window.__scopeDev.game.renderer, gl = r.getContext();
      const S = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.INT_SAMPLER_3D, gl.UNSIGNED_INT_SAMPLER_3D]);
      return (r.info.programs ?? []).map((p) => {
        let n = 0;
        const count = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < count; i++) { const u = gl.getActiveUniform(p.program, i); if (u && S.has(u.type)) n += u.size; }
        return { name: p.name, samplers: n };
      }).sort((a, b) => b.samplers - a.samplers);
    });
    const over = samplers.filter((p) => p.samplers > 16);
    console.log(`   programs ${samplers.length} max samplers ${samplers[0]?.samplers ?? 0}${over.length ? ' OVER BUDGET: ' + over.map((p) => `${p.name}=${p.samplers}`).join(', ') : ''}`);
    report.push({ q, id, view: 'PROGRAMS', programs: samplers.length, maxSamplers: samplers[0]?.samplers ?? 0, over });
  }
}
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ report, errors: errors.slice(0, 60) }, null, 2));
if (errors.length) console.log('errors/warnings:', errors.length, errors.slice(0, 12));
if (args.includes('--sheet') && !NOSHOT) {
  // one contact sheet per level + tier (two columns)
  for (const q of QS) for (const id of LEVELS) {
    const files = fs.readdirSync(OUT).filter((f) => f.startsWith(`${id}-${q}-`) && f.endsWith('.png')).sort();
    if (!files.length) continue;
    const imgs = files.map((f) => `<figure><img src="${encodeURIComponent(f)}"><figcaption>${f.replace('.png', '')}</figcaption></figure>`).join('');
    const sp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    // from a file: sixty pictures inlined in one page are more than the browser takes
    const html = path.join(OUT, 'sheet.html');
    fs.writeFileSync(html, `<!doctype html><style>body{margin:0;background:#111;display:grid;grid-template-columns:1fr 1fr;gap:6px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:6px;bottom:6px;font:600 14px sans-serif;color:#fff;background:#000a;padding:2px 6px}</style>${imgs}`);
    await sp.goto(pathToFileURL(html).href, { waitUntil: 'load' });
    await sp.screenshot({ timeout: 240000, path: path.join(OUT, `sheet-${id}-${q}.jpg`), type: 'jpeg', quality: 85, fullPage: true });
    await sp.close();
    fs.rmSync(html);
  }
}
await browser.close();
server.kill();
process.exit(0);
