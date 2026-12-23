#!/usr/bin/env node
/**
 * What a level costs: GPU memory (every texture, render target and buffer the page allocates), bytes
 * downloaded and load time, each level in a fresh page (cold cache).
 *
 *   node scripts/gfx/cost.mjs --dist <dir> [--levels sc-101,sc-104] [--q high] [--w 1920 --h 1080] [--top] [--files] [--out file.json]
 *
 * --top lists the biggest textures by name, --files every texture file with its size and whether the level draws with it.
 *
 * GPU numbers come from wrapping the WebGL calls, so they hold for any driver up to padding / alignment.
 * Load times are software rendering (SwiftShader): only good for comparing two builds.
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
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['dist', 'files', 'h', 'levels', 'out', 'q', 'top', 'w'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const LEVELS = opt('--levels', 'sc-101,sc-102,sc-103,sc-104,sc-105,sc-106,sc-107,sc-108,sc-109,sc-110').split(',');
const QS = opt('--q', 'high').split(',');
const viewport = { width: Number(opt('--w', '1920')), height: Number(opt('--h', '1080')) };
const OUT = opt('--out', null);

/** Runs in the page before anything else: keeps a ledger of GL allocations. */
function ledger() {
  const live = { tex: new Map(), rb: new Map(), buf: new Map() };
  window.__glLedger = (nameOf) => {
    if (nameOf) return [...live.tex].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 30).map(([x, v]) => `${nameOf(x) ?? '?'} ${v.what} ${(v.bytes / 1048576).toFixed(1)}`);
    const sum = (m) => [...m.values()].reduce((a, v) => a + v.bytes, 0);
    const top = [...live.tex.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 14).map((v) => `${v.what} ${(v.bytes / 1048576).toFixed(1)}`);
    return { textures: sum(live.tex), renderbuffers: sum(live.rb), buffers: sum(live.buf), nTextures: live.tex.size, top };
  };
  const P = WebGL2RenderingContext.prototype;
  const BPP = {
    0x8229: 1, 0x822b: 2, 0x8051: 3, 0x8057: 2, 0x8058: 4, 0x8c43: 4, 0x8c41: 3, 0x8c3a: 4, 0x8c3d: 4, 0x8059: 4,
    0x822d: 2, 0x822f: 4, 0x881a: 8, 0x881b: 6, 0x822e: 4, 0x8230: 8, 0x8814: 16, 0x8815: 12,
    0x81a5: 2, 0x81a6: 4, 0x88f0: 4, 0x8cac: 4, 0x8cad: 8, 0x1908: 4, 0x1907: 3, 0x1903: 1, 0x8227: 2,
    0x8232: 1, 0x8234: 2, 0x8236: 4, 0x8238: 2, 0x823a: 4, 0x823c: 8, 0x8d7c: 4, 0x8d76: 8, 0x8d70: 16,
  };
  const blockBytes = (f) => ([0x83f0, 0x83f1, 0x8c4c, 0x8c4d, 0x9274, 0x9275, 0x8dbb, 0x8dbc].includes(f) ? 0.5 : 1);
  const bpp = (f) => BPP[f] ?? (f >= 0x83f0 ? blockBytes(f) : 4);
  const state = new WeakMap();
  const st = (gl) => { let s = state.get(gl); if (!s) state.set(gl, (s = { unit: 0, tex: new Map(), rb: null, buf: new Map() })); return s; };
  const wrap = (name, fn) => { const o = P[name]; if (o) P[name] = function (...a) { try { fn(this, a); } catch { /* bookkeeping only */ } return o.apply(this, a); }; };
  const base = (t) => (t >= 0x8515 && t <= 0x851a ? 0x8513 : t);
  wrap('activeTexture', (gl, [u]) => { st(gl).unit = u; });
  wrap('bindTexture', (gl, [t, x]) => { st(gl).tex.set(`${st(gl).unit}:${t}`, x); });
  const cur = (gl, t) => st(gl).tex.get(`${st(gl).unit}:${base(t)}`);
  const setTex = (gl, t, bytes, what, level) => {
    const x = cur(gl, t); if (!x) return;
    const e = live.tex.get(x) ?? { parts: {}, bytes: 0, what: '' };
    e.parts[level] = bytes; e.bytes = Object.values(e.parts).reduce((a, b) => a + b, 0);
    if (what) e.what = what;
    live.tex.set(x, e);
  };
  const chain = (lv, w, h, d, f, vol) => { let b = 0; for (let i = 0; i < lv; i++) b += Math.max(1, w >> i) * Math.max(1, h >> i) * (vol ? Math.max(1, d >> i) : d) * bpp(f); return b; };
  const hex = (f) => '0x' + f.toString(16);
  wrap('texStorage2D', (gl, [t, lv, f, w, h]) => setTex(gl, t, chain(lv, w, h, t === 0x8513 ? 6 : 1, f, false), `${w}x${h} ${hex(f)}`, 's'));
  wrap('texStorage3D', (gl, [t, lv, f, w, h, d]) => setTex(gl, t, chain(lv, w, h, d, f, t === 0x806f), `${w}x${h}x${d} ${hex(f)}`, 's'));
  wrap('texImage2D', (gl, a) => {
    const [t, lv, f] = a; let w, h;
    if (a.length >= 8) { w = a[3]; h = a[4]; } else { const s = a[5]; w = s.videoWidth ?? s.naturalWidth ?? s.width; h = s.videoHeight ?? s.naturalHeight ?? s.height; }
    setTex(gl, t, w * h * bpp(f), lv === 0 ? `${w}x${h} ${hex(f)}` : '', `${t}:${lv}`);
  });
  wrap('texImage3D', (gl, [t, lv, f, w, h, d]) => setTex(gl, t, w * h * d * bpp(f), `${w}x${h}x${d} ${hex(f)}`, `${lv}`));
  wrap('compressedTexImage2D', (gl, a) => setTex(gl, a[0], a[6]?.byteLength ?? 0, a[1] === 0 ? `${a[3]}x${a[4]} ${hex(a[2])}` : '', `${a[0]}:${a[1]}`));
  wrap('generateMipmap', (gl, [t]) => { const x = cur(gl, t); const e = x && live.tex.get(x); if (e && !('s' in e.parts)) { const b = Object.entries(e.parts).filter(([k]) => k.endsWith(':0')).reduce((s, [, v]) => s + v, 0); setTex(gl, t, b / 3, '', 'mips'); } });
  wrap('deleteTexture', (gl, [x]) => { live.tex.delete(x); });
  wrap('bindRenderbuffer', (gl, [, x]) => { st(gl).rb = x; });
  wrap('renderbufferStorage', (gl, [, f, w, h]) => { if (st(gl).rb) live.rb.set(st(gl).rb, { bytes: w * h * bpp(f) }); });
  wrap('renderbufferStorageMultisample', (gl, [, s, f, w, h]) => { if (st(gl).rb) live.rb.set(st(gl).rb, { bytes: Math.max(1, s) * w * h * bpp(f) }); });
  wrap('deleteRenderbuffer', (gl, [x]) => { live.rb.delete(x); });
  wrap('bindBuffer', (gl, [t, x]) => { st(gl).buf.set(t, x); });
  wrap('bufferData', (gl, [t, d]) => { const x = st(gl).buf.get(t); if (x) live.buf.set(x, { bytes: typeof d === 'number' ? d : d.byteLength }); });
  wrap('deleteBuffer', (gl, [x]) => { live.buf.delete(x); });
}

const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const MB = (b) => Math.round((b / 1048576) * 10) / 10;
const rows = [];
for (const q of QS) for (const id of LEVELS) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await page.addInitScript(ledger);
  const jobs = [];
  let phase = 'app';
  const got = { app: {}, level: {} };
  page.on('requestfinished', (r) => {
    const p = phase; const u = new URL(r.url());
    if (!u.pathname || u.protocol === 'blob:') return;
    const kind = u.pathname.startsWith('/gfx/') ? u.pathname.split('/')[2] : 'code';
    jobs.push(r.sizes().then((s) => { got[p][kind] = (got[p][kind] ?? 0) + s.responseBodySize; }).catch(() => {}));
  });
  await page.goto(`${base}/?test=1&q=${q}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 300000 });
  await Promise.all(jobs);
  phase = 'level';
  const t0 = Date.now();
  await page.evaluate(async (l) => { await window.__scope.load(l); window.__scope.render(); }, id);
  const loadMs = Date.now() - t0;
  await Promise.all(jobs);
  const gl = await page.evaluate(() => window.__glLedger());
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const row = {
    q, level: id, 'GPU MB': MB(gl.textures + gl.renderbuffers + gl.buffers), textures: MB(gl.textures), 'depth/rb': MB(gl.renderbuffers), buffers: MB(gl.buffers),
    'app MB': MB(sum(got.app)), 'level MB': MB(sum(got.level)), tex: MB((got.level.tex ?? 0)), decor: MB(got.level.decor ?? 0), props: MB(got.level.props ?? 0), bake: MB(got.level.bake ?? 0), 'load s': loadMs / 1000,
  };
  rows.push({ ...row, top: gl.top });
  console.log(JSON.stringify(row));
  const named = await page.evaluate(() => {
    // three's names for the textures on the GPU, found through everything the scene draws with
    const g = window.__scopeDev.game, r = g.renderer, out = new Map(), used = new Set();
    const take = (v, drawn = true) => {
      if (Array.isArray(v)) { for (const x of v) take(x, drawn); return; }
      if (!v?.isTexture) return;
      if (drawn && v.name) used.add(v.name);
      const t = r.properties.get(v).__webglTexture;
      if (t) out.set(t, v.name || v.constructor.name);
    };
    const mat = (m) => { if (!m) return; for (const k in m) { try { take(m[k]); } catch { /* accessor */ } } for (const u of [m.uniforms, m.scUniforms, r.properties.get(m).uniforms]) if (u) for (const k in u) take(u[k]?.value); };
    g.scene.traverse((o) => { for (const m of Array.isArray(o.material) ? o.material : [o.material]) mat(m); });
    const seen = new Set();
    const dig = (o, d) => { if (!o || typeof o !== 'object' || seen.has(o) || d > 4) return; seen.add(o); if (o.isTexture) { take(o, false); return; } if (o.isRenderTarget) { for (const t of o.textures) take(t, false); take(o.depthTexture, false); return; } for (const k of Object.keys(o)) dig(o[k], d + 1); };
    dig(g.pipeline, 0); dig(g.runtime.lighting.shadow, 0); dig(g.runtime.lighting.probes, 0);
    return { top: window.__glLedger((x) => out.get(x)), used: [...used] };
  });
  if (args.includes('--top')) console.log('   ' + named.top.join(' | '));
  if (args.includes('--files')) {
    const files = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/gfx/')).map((e) => [new URL(e.name).pathname.replace('/gfx/', ''), e.encodedBodySize]));
    const used = new Set(named.used.map((n) => n.replace(/^tex:/, 'tex/').replace(/\.ktx2$/, '')));
    const idle = files.filter(([f]) => f.endsWith('.ktx2') && !used.has(f.replace(/\.ktx2$/, '')));
    console.log('   ' + files.sort((a, b) => b[1] - a[1]).map(([f, b]) => `${f} ${(b / 1024).toFixed(0)}K`).join(', '));
    console.log(`   not drawn: ${(idle.reduce((a, [, b]) => a + b, 0) / 1048576).toFixed(1)} MB: ${idle.map(([f, b]) => `${f} ${(b / 1024).toFixed(0)}K`).join(', ')}`);
  }
  await ctx.close();
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(rows, null, 2));
await browser.close();
server.kill();
process.exit(0);
