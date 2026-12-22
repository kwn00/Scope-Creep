#!/usr/bin/env node
/**
 * Private build with the sample rooms of ./gallery.ts as developer levels, plus their baked light and pictures.
 *
 *   node src/game/arch/build-gallery.mjs --out DIR [--build] [--decor] [--bake draft] [--shots] [--levels sc-901,…] [--threads 2]
 *
 * Everything goes to DIR (dist, raw bakes, shots); nothing under public/ changes. Run --bake and --shots through
 * scripts/gfx/slot.sh on a shared machine.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const has = (n) => args.includes(n);
const OUT = path.resolve(opt('--out', '/tmp/arch-gallery'));
const DIST = path.join(OUT, 'dist');
const EXTRA = opt('--extra', ''); // another module that exports GALLERY
const ids = opt('--levels', 'sc-901,sc-902,sc-903,sc-904,sc-905,sc-906');
const run = (cmd, argv) => {
  const r = spawnSync(cmd, argv, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (has('--build')) {
  const vite = await import('vite');
  const keep = path.join(OUT, 'keep');
  // bakes and models of earlier runs survive a new build
  for (const d of ['bake', 'decor']) {
    const from = path.join(DIST, 'gfx', d);
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.join(keep, d), { recursive: true });
      for (const f of fs.readdirSync(from)) if (/^sc-9/.test(f)) fs.copyFileSync(path.join(from, f), path.join(keep, d, f));
    }
  }
  await vite.build({
    root: ROOT, logLevel: 'warn', build: { outDir: DIST, emptyOutDir: true },
    plugins: [{
      name: 'arch-gallery',
      transform(code, id) {
        const f = id.replace(/\\/g, '/');
        if (f.endsWith('/src/main.ts')) return { code: `import './lighting/export';\n${code}`, map: null };
        if (f.endsWith('/src/levels/index.ts')) {
          return { code: `import { GALLERY as __g } from ${JSON.stringify(EXTRA ? path.resolve(EXTRA) : '/src/game/arch/gallery.ts')};\n${code}\nDEV_LEVELS.push(...__g.map((level) => ({ level, solution: [] })));\n`, map: null };
        }
        return null;
      },
    }],
  });
  if (fs.existsSync(keep)) for (const d of fs.readdirSync(keep)) for (const f of fs.readdirSync(path.join(keep, d))) {
    fs.mkdirSync(path.join(DIST, 'gfx', d), { recursive: true });
    fs.copyFileSync(path.join(keep, d, f), path.join(DIST, 'gfx', d, f));
  }
  run(process.execPath, ['scripts/gfx/manifest.mjs', '--root', path.join(DIST, 'gfx')]);
}
if (has('--decor')) {
  // Blender models for the furniture in the samples
  const { rolldown } = await import('rolldown');
  const b = await rolldown({ input: EXTRA ? path.resolve(EXTRA) : path.join(ROOT, 'src/game/arch/gallery.ts'), platform: 'node', logLevel: 'silent' });
  const js = path.join(OUT, 'levels.mjs');
  await b.write({ file: js, format: 'esm', codeSplitting: false });
  await b.close();
  const { GALLERY } = await import(js);
  const defs = path.join(OUT, 'levels.json');
  fs.writeFileSync(defs, JSON.stringify(GALLERY.map((l) => ({ id: l.id, elements: l.elements.filter((e) => e.type === 'decor') }))));
  run(process.execPath, ['scripts/gfx/decor.mjs', ...ids.split(',').filter((i) => GALLERY.some((l) => l.id === i)), '--defs', defs, '--dist', DIST, '--jobs', '1']);
}
if (has('--bake')) {
  run(process.execPath, ['scripts/gfx/bake.mjs', ...ids.split(','), '--dist', DIST, '--raw', path.join(OUT, 'bake'), '--out', path.join(DIST, 'gfx/bake'), '--quality', opt('--bake', 'draft'), '--threads', opt('--threads', '2')]);
  run(process.execPath, ['scripts/gfx/manifest.mjs', '--root', path.join(DIST, 'gfx')]);
}
if (has('--shots')) {
  const pass = ['--w', '--h', '--aa', '--only', '--q'].flatMap((n) => (has(n) ? [n, opt(n)] : []));
  run(process.execPath, ['scripts/gfx/shots.mjs', '--dist', DIST, '--out', path.join(OUT, opt('--name', 'shots')), '--levels', ids, '--views', opt('--views', path.join(ROOT, 'src/game/arch/gallery.views.json')), ...pass, ...(has('--sheet') ? ['--sheet'] : []), ...(has('--nospawn') ? ['--nospawn'] : [])]);
}
