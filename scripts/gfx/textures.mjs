#!/usr/bin/env node
/**
 * Texture sets: tools/textures/*.py → KTX2 in public/gfx/tex + tools/textures/sets.json + manifest.
 *
 *   node scripts/gfx/textures.mjs [set …]              generate, encode, update the manifest
 *   node scripts/gfx/textures.mjs [set …] --encode     pack and encode again from the last run's pixels
 *   node scripts/gfx/textures.mjs --check              sizes and consistency of what is in public/gfx/tex
 *   node scripts/gfx/textures.mjs --gallery <out dir> [--mats wood,slot:fabric] [--views sphere,near,room,graze,far] [--q high]
 *                                                      renders the sets with the game's materials (SwiftShader)
 *   node scripts/gfx/textures.mjs --gallery <out dir> --finishes brick,zellige@#2f7d6b,oakPlank^90 [--q high] [--views near,mid,far]
 *                                                      architectural finishes: 0.4 m, 3 m and 12 m side by side
 *
 * Environment: TEX_PY    python with numpy, scipy, numba, Pillow
 *              TEX_WORK  scratch folder of the generators (default <tmp>/scope-creep-tex)
 *              KTXENC    encoder binary (tools/textures/ktxenc/build.sh <dir>)
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOLS = path.join(ROOT, 'tools/textures');
const TEX = path.join(ROOT, 'public/gfx/tex');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

function check() {
  const table = JSON.parse(fs.readFileSync(path.join(TOOLS, 'sets.json'), 'utf8'));
  let total = 0;
  let bad = 0;
  const known = new Set();
  for (const [name, s] of Object.entries(table)) {
    let bytes = 0;
    for (const m of s.maps) {
      const f = `${name}.${m}.ktx2`;
      known.add(f);
      const p = path.join(TEX, f);
      if (!fs.existsSync(p)) { console.log(`missing ${f}`); bad++; continue; }
      bytes += fs.statSync(p).size;
    }
    total += bytes;
    console.log(`${name.padEnd(14)} ${s.metres.join(' × ').padEnd(16)} m  ${s.size.join('×').padEnd(10)} ${(bytes / 1024).toFixed(0).padStart(5)} KB  ${s.maps.join(' ')}`);
  }
  for (const f of fs.readdirSync(TEX)) if (!known.has(f)) { console.log(`not in sets.json: ${f}`); bad++; }
  console.log(`${Object.keys(table).length} sets, ${(total / 1e6).toFixed(2)} MB${bad ? `, ${bad} problems` : ''}`);
  return bad;
}

async function gallery(out) {
  const { createServer } = await import('vite');
  const req = createRequire(import.meta.url);
  const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();
  const mats = opt('--mats', 'wood,carpet,carpetDark,wall,concrete,tile,ceiling,cardboard,metal,slot:fabric,slot:oak,slot:walnut,slot:leather,slot:plastic,slot:paint').split(',');
  const views = opt('--views', 'sphere,near,room,graze,far').split(',');
  const q = opt('--q', 'high');
  fs.mkdirSync(out, { recursive: true });
  const cache = fs.mkdtempSync(path.join(out, '.vite-'));
  const server = await createServer({ root: ROOT, configFile: false, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    const url = `http://127.0.0.1:${server.httpServer.address().port}/tools/textures/gallery/index.html`;
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
    await page.goto(url);
    await page.waitForFunction(() => window.gallery, null, { timeout: 120000 });
    const finishes = opt('--finishes', null)?.split(',');
    for (const finish of finishes ?? []) {
      const vs = args.includes('--views') ? views : undefined;
      await page.setViewportSize({ width: 720 * (vs?.length ?? 3), height: 620 });
      const samplers = await page.evaluate((o) => window.gallery.finish(o), { finish, q, views: vs });
      await page.screenshot({ path: path.join(out, `${finish.replace(/[^\w.-]/g, '_')}.jpg`), quality: 92, type: 'jpeg' });
      console.log(`${finish}: max samplers so far ${samplers}`);
    }
    for (const mat of finishes ? [] : mats) {
      const files = [];
      let samplers = 0;
      for (const view of views) {
        samplers = await page.evaluate((o) => window.gallery.shot(o), { mat, view, q });
        const f = path.join(out, `${mat.replace(':', '-')}-${view}.png`);
        await page.screenshot({ path: f });
        files.push(f);
      }
      console.log(`${mat}: ${files.length} views, max samplers so far ${samplers}`);
    }
    console.log(JSON.stringify(await page.evaluate(() => window.gallery.info())));
    if (errors.length) console.log('errors:', [...new Set(errors)].slice(0, 8).join('\n'));
  } finally {
    await browser?.close();
    await server.close();
    fs.rmSync(cache, { recursive: true, force: true });
  }
}

if (args.includes('--check')) process.exit(check() ? 1 : 0);
else if (args.includes('--gallery')) {
  await gallery(path.resolve(opt('--gallery')));
  process.exit(0);
} else {
  const r = spawnSync(process.env.TEX_PY ?? 'python3', [path.join(TOOLS, 'build.py'), ...args], { stdio: 'inherit', cwd: TOOLS, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  if (r.status !== 0) process.exit(r.status ?? 1);
  spawnSync(process.execPath, [path.join(ROOT, 'scripts/gfx/manifest.mjs')], { stdio: 'inherit' });
}
