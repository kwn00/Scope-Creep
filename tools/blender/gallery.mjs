#!/usr/bin/env node
/**
 * In-game check: shows decor in a plain room of the real engine, the Blender model next to the procedural
 * fallback it replaces.
 *
 *   node tools/blender/gallery.mjs --dist <private vite build> --out <dir> KIND[:variant[:WxHxD[:#color]]] …
 *        [--preset office] [--w 1280 --h 720] [--q high] [--dist-cam 2.2] [--yaw 35] [--only new]
 *
 * Example: node tools/blender/gallery.mjs --dist /tmp/me/dist --out /tmp/me/g desk:0:1.6x0.76x0.8 desk:1
 * Build the app first: npx vite build --outDir /tmp/me/dist --emptyOutDir
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const VAL = new Set(['--dist', '--out', '--preset', '--w', '--h', '--q', '--dist-cam', '--yaw', '--pitch', '--only', '--at']);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const items = args.filter((a, i) => !a.startsWith('--') && !VAL.has(args[i - 1]));
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const OUT = path.resolve(opt('--out', 'gallery'));
const W = +opt('--w', 1280), H = +opt('--h', 720);
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();

const SIZES = JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `
import { rolldown } from 'rolldown';
const b = await rolldown({ input: ${JSON.stringify(path.join(ROOT, 'src/levels/builders.ts'))}, platform: 'node', logLevel: 'silent' });
const { output } = await b.generate({ format: 'esm' });
const m = await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'));
console.log(JSON.stringify(m.DECOR_SIZE));`], { cwd: ROOT, encoding: 'utf8' }).stdout.trim());

const defs = items.map((s) => {
  const [kind, v, size, color] = s.split(':');
  return { type: 'decor', kind, variant: +(v || 0), size: size ? size.split('x').map(Number) : SIZES[kind], color };
});
const level = (id, d) => {
  const [w, h, dd] = d.size;
  const S = Math.max(4, w + 2, dd + 2), t = 0.2, hh = Math.max(3, h + 0.6);
  const wall = (pos, size, material = 'wall') => ({ shape: 'box', pos, size, material });
  return {
    id, order: 0, title: { en: id, ko: id }, ticket: id, objective: { en: '', ko: '' }, lighting: opt('--preset', 'office'),
    spawn: { pos: [0, 0, S / 2 - 0.5], yaw: 0 }, killY: -10,
    solids: [wall([0, -t / 2, 0], [S * 2, t, S * 2], 'carpet'), wall([0, hh + t / 2, 0], [S * 2, t, S * 2], 'ceiling'), wall([0, hh / 2, -S - t / 2], [S * 2, hh, t]), wall([0, hh / 2, S + t / 2], [S * 2, hh, t]), wall([-S - t / 2, hh / 2, 0], [t, hh, S * 2]), wall([S + t / 2, hh / 2, 0], [t, hh, S * 2])],
    props: [],
    elements: [{ ...d, pos: [0, h / 2, 0] }, { type: 'light', pos: [-1.6, hh - 0.35, 1.8], intensity: 9, distance: 12 }, { type: 'light', pos: [1.9, hh - 0.35, 0.6], intensity: 6, distance: 12 }, { type: 'exit', pos: [S - 1, 0, S - 1] }],
  };
};
const ids = defs.map((d, i) => `gallery-${i}`);
fs.mkdirSync(OUT, { recursive: true });
const defsFile = path.join(OUT, 'defs.json');
fs.writeFileSync(defsFile, JSON.stringify(defs.map((d, i) => ({ id: ids[i], elements: [{ ...d, pos: [0, 0, 0] }] }))));
const b = spawnSync(process.execPath, [path.join(ROOT, 'scripts/gfx/decor.mjs'), ...ids, '--defs', defsFile, '--dist', DIST], { stdio: 'inherit' });
if (b.status) process.exit(b.status);

const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const srv = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => srv.kill());
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 100)); }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text()); });
await page.goto(`http://127.0.0.1:${port}/?test=1&q=${opt('--q', 'high')}`);
await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 120000 });
await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
for (let i = 0; i < defs.length; i++) {
  const d = defs[i];
  const shots = [];
  for (const mode of opt('--only', null) ? [opt('--only')] : ['old', 'new']) {
    const def = level(mode === 'new' ? ids[i] : `${ids[i]}-old`, d);
    const stats = await page.evaluate(async ({ def, cam }) => {
      const g = window.__scopeDev.game;
      if (g.prepare) await g.prepare(def);
      g.load(def);
      const s = def.elements[0].size;
      const at = cam.at ?? [0, s[1] * 0.5, 0];
      const R = cam.dist ?? Math.max(0.85, Math.hypot(s[0], s[1], s[2]) * 0.78);
      const y = (cam.yaw * Math.PI) / 180;
      window.__scope.teleport([Math.sin(y) * R, 0, Math.cos(y) * R], 0, 0);
      window.__scope.lookAt(at);
      window.__scope.step(1);
      window.__scope.teleport([Math.sin(y) * R, 0, Math.cos(y) * R], 0, 0);
      window.__scope.lookAt(at);
      window.__scope.render();
      window.__scope.render();
      let st = null;
      g.scene.traverse((o) => { if (o.name === 'decor:batch') st = o.userData.stats; });
      return st && { calls: st.drawCalls, tris: st.triangles, verts: st.vertices };
    }, { def, cam: { yaw: +opt('--yaw', 35), dist: opt('--dist-cam', null) ? +opt('--dist-cam') : null, at: opt('--at', null)?.split(',').map(Number) ?? null } });
    const f = path.join(OUT, `${i}-${d.kind}-${d.variant}-${mode}.png`);
    await page.screenshot({ path: f, timeout: 240000 });
    shots.push(f);
    console.log(d.kind, d.variant, mode, JSON.stringify(stats));
  }
}
const files = fs.readdirSync(OUT).filter((f) => /^\d+-.*\.png$/.test(f)).sort((a, b2) => parseInt(a) - parseInt(b2) || (a.includes('-old') ? -1 : 1));
const sp = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await sp.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:1fr 1fr;gap:4px}img{width:100%;display:block}</style>${files.map((f) => `<img src="data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}">`).join('')}`);
await sp.screenshot({ path: path.join(OUT, 'sheet.jpg'), type: 'jpeg', quality: 88, fullPage: true });
await browser.close();
srv.kill();
process.exit(0);
