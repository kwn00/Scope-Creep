#!/usr/bin/env node
/**
 * Bakes the light of the levels (docs/GRAPHICS.md §4): app → scene export → tools/lightbaker → .scb.
 *
 *   node scripts/gfx/bake.mjs [levelId…] [options]          (no ids: every campaign level)
 *
 *   --preview            quick look (~10 s per level); same as --quality preview
 *   --quality q          preview | draft | final (default) | ultra
 *   --dist dir           reuse a build made by this script (default: build into .bake/dist first)
 *   --threads n          baker threads (default: all cores)
 *   --raw dir            scenes and raw arrays (default .bake)
 *   --out dir            packed files (default public/gfx/bake; the manifest is refreshed only for the default)
 *   --no-export          bake again from the scene.json / scene.bin that are already there
 *   --export-only        stop after the export
 *   --no-pack            leave the raw arrays, write no .scb
 *   --views              also render views of scripts/gfx/views.json from the baked data (PNG, no game needed)
 *
 * The exporter (src/lighting/export.ts) is not part of the shipped game: the build made here adds it.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOL = path.join(ROOT, 'tools/lightbaker');
const VALUED = ['--quality', '--dist', '--threads', '--raw', '--out', '--size', '--exposure'];
const args = process.argv.slice(2);
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['dist', 'export-only', 'exposure', 'no-export', 'no-pack', 'out', 'preview', 'quality', 'raw', 'size', 'threads', 'views', 'cam', 'mode'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const has = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const RAW = path.resolve(opt('--raw', path.join(ROOT, '.bake')));
const DEFAULT_OUT = path.join(ROOT, 'public/gfx/bake');
const OUT = path.resolve(opt('--out', DEFAULT_OUT));
const QUALITY = has('--preview') ? 'preview' : opt('--quality', 'final');
const ids = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const levels = ids.length ? ids : fs.readdirSync(path.join(ROOT, 'src/levels')).map((f) => /^sc([1-9]\d\d)\.ts$/.exec(f)?.[1]).filter(Boolean).sort().map((n) => `sc-${n}`);
const secs = (t0) => `${((performance.now() - t0) / 1000).toFixed(1)} s`;

/** Production build plus the exporter. */
async function build(dist) {
  const vite = await import('vite');
  await vite.build({
    root: ROOT,
    logLevel: 'warn',
    build: { outDir: dist, emptyOutDir: true },
    plugins: [{
      name: 'scope-creep:bake-export',
      transform(code, id) {
        return id.replace(/\\/g, '/').endsWith('/src/main.ts') ? { code: `import './lighting/export';\n${code}`, map: null } : null;
      },
    }],
  });
}

function hasExporter(dist) {
  const dir = path.join(dist, 'assets');
  return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith('.js') && fs.readFileSync(path.join(dir, f), 'utf8').includes('__scopeBake'));
}

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

/** Load one level in the game and write its scene.json + scene.bin. */
async function exportLevel(page, base, id) {
  const t0 = performance.now();
  page.on('pageerror', (e) => console.error('  page error:', String(e)));
  await page.goto(`${base}/?test=1&bake=1&q=high`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 300000 });
  if (!(await page.evaluate(() => !!window.__scopeBake))) throw new Error('this build has no exporter: run without --dist, or build it with this script');
  await page.evaluate(async (lid) => { await window.__scope.load(lid); }, id);
  const got = await page.evaluate(() => window.__scopeBake.level());
  if (got !== id) throw new Error(`${id}: the game published the receivers of ${got}`);
  const { json, info } = await page.evaluate(() => window.__scopeBake.export());
  const bin = Buffer.alloc(info.binBytes);
  const CHUNK = 6 * 1024 * 1024;
  for (let o = 0; o < info.binBytes; o += CHUNK) {
    bin.write(await page.evaluate(([a, n]) => window.__scopeBake.read(a, n), [o, CHUNK]), o, 'base64');
  }
  const dir = path.join(RAW, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scene.json'), json);
  fs.writeFileSync(path.join(dir, 'scene.bin'), bin);
  console.log(`${id}: exported ${info.triangles} triangles, ${info.meshes} meshes, ${info.materials} materials, ${info.lights} lights (${(info.binBytes / 1e6).toFixed(1)} MB) in ${secs(t0)}`);
  for (const l of info.lamps) console.log(`  lamp ${l.kind}: flux ${l.flux} -> ${l.target}`);
  for (const w of info.warnings) console.log(`  warning: ${w}`);
}

/** Serve the build and export every level. */
async function exportLevels(dist) {
  const req = createRequire(import.meta.url);
  const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dist, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
  const stop = () => { try { server.kill(); } catch { /* gone */ } };
  process.on('exit', stop);
  let browser;
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(base + '/')).ok) break; } catch { /* not yet */ }
      if (i > 200) throw new Error('vite preview did not start');
      await new Promise((r) => setTimeout(r, 150));
    }
    const launch = () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    browser = await launch();
    // a fresh page per level (memory), and more tries: on a busy machine the system may kill the renderer
    for (const id of levels) {
      for (let attempt = 1; ; attempt++) {
        const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
        try {
          await exportLevel(page, base, id);
          break;
        } catch (e) {
          if (attempt === 3 || !/crash|closed|timeout/i.test(String(e))) throw e;
          console.log(`${id}: ${String(e.message ?? e).split('\n')[0]} (trying again)`);
          await new Promise((r) => setTimeout(r, 15000 * attempt));
          if (!browser.isConnected()) browser = await launch();
        } finally {
          await page.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser?.close();
    stop();
  }
}

/** Release build of the baker (a no-op when nothing changed). */
function cargo() {
  const r = spawnSync('cargo', ['build', '--release', '--quiet'], { cwd: TOOL, stdio: 'inherit' });
  if (r.error) throw new Error(`cargo is needed to build tools/lightbaker (${r.error.message})`);
  if (r.status !== 0) throw new Error('tools/lightbaker does not build');
  const bin = path.join(TOOL, 'target/release', process.platform === 'win32' ? 'lightbaker.exe' : 'lightbaker');
  if (!fs.existsSync(bin)) throw new Error(`missing ${bin}`);
  return bin;
}

function run(bin, argv) {
  const r = spawnSync(bin, argv, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`lightbaker ${argv[0]} failed`);
}

const t00 = performance.now();
if (!has('--no-export')) {
  const dist = path.resolve(opt('--dist', path.join(RAW, 'dist')));
  if (!args.includes('--dist')) {
    const t0 = performance.now();
    await build(dist);
    console.log(`build: ${secs(t0)}`);
  } else if (!hasExporter(dist)) {
    console.log(`${dist} has no exporter, building it`);
    if (dist === path.join(ROOT, 'dist')) throw new Error('--dist must not be the deployable build');
    await build(dist);
  }
  await exportLevels(dist);
}
if (!has('--export-only')) {
  const bin = cargo();
  const threads = opt('--threads', String(os.availableParallelism?.() ?? os.cpus().length));
  const pack = has('--no-pack') ? null : (await import(pathToFileURL(path.join(ROOT, 'scripts/gfx/pack.mjs')).href)).packLevel;
  const table = [];
  for (const id of levels) {
    const dir = path.join(RAW, id);
    const t0 = performance.now();
    run(bin, ['bake', dir, dir, '--quality', QUALITY, '--threads', threads]);
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
    let size = '';
    if (pack) {
      const p = await pack(id, { raw: RAW, out: OUT });
      size = `${(p.bytes / 1e6).toFixed(2)} MB`;
    }
    const L = r.luminance;
    table.push({
      level: id, seconds: +((performance.now() - t0) / 1000).toFixed(1), size, texels: r.lightmap.texels, vertices: r.vertices.count,
      floor: L.floor?.p50, wall: L.wall?.p50, ceiling: L.ceiling?.p50, p10: L.lightmap?.p10, p99: L.lightmap?.p99, volume: L.volume?.p50,
    });
    if (has('--views')) {
      const views = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/gfx/views.json'), 'utf8'))[id] ?? [];
      const cams = [];
      for (const v of views) {
        const eye = [v.pos[0], v.pos[1] + 1.62, v.pos[2]];
        let { yaw = 0, pitch = 0 } = v;
        if (v.target) {
          const d = v.target.map((x, k) => x - eye[k]);
          yaw = (Math.atan2(-d[0], -d[2]) * 180) / Math.PI;
          pitch = (Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI;
        }
        cams.push('--cam', [...eye, yaw, pitch].join(','));
      }
      if (cams.length) run(bin, ['view', dir, dir, path.join(dir, 'view.png'), ...cams, '--mode', 'baked,light', '--threads', threads, '--size', opt('--size', '960x540'), '--exposure', opt('--exposure', '1')]);
      run(bin, ['atlas', dir, dir, path.join(dir, 'atlas')]);
    }
  }
  console.log('\nmedian L0 (irradiance / π) per surface kind; p10 / p99 over the whole lightmap');
  console.table(table);
  if (pack && OUT === DEFAULT_OUT) spawnSync(process.execPath, [path.join(ROOT, 'scripts/gfx/manifest.mjs')], { stdio: 'inherit' });
}
console.log(`total ${secs(t00)}`);
process.exit(0);
