#!/usr/bin/env node
/**
 * The work loop of a level designer: one level, private build, nothing under public/ or dist/ is touched.
 *
 *   node scripts/gfx/level.mjs sc-101 [--quality preview|draft|final] [--only spawn,desk] [--at "name:x,y,z,yaw,pitch;…"]
 *
 *   --out DIR        work folder (default $LEVEL_WORK, else <tmp>/scope-creep-level/<id>)
 *   --steps a,b      any of build,decor,bake,shots (default: all four). `--steps shots` looks again from other places;
 *                    `--steps build,shots` is enough when only visual.grade / exposure / beams / sign texts changed
 *   --quality q      of the bake: preview (roughest) · draft (default, to judge light) · final (what ships)
 *   --hero           final pictures: 1280x720 with 4 sub-frames per axis instead of 960x540 with 2
 *   --q low,high     graphics tiers of the pictures (default high)
 *   --threads n      of the light baker (default 2)
 *   --publish        afterwards copy this level's decor models and baked light to public/gfx (bake with --quality final!)
 *
 * Heavy steps wait for one of the machine-wide slots of slot.sh by themselves: do not wrap this script in it.
 * Pictures: DIR/shots/<level>-<tier>-NN-<view>.png and DIR/sheet.jpg; the views come from scripts/gfx/views.json.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PUB = path.join(ROOT, 'public');
const args = process.argv.slice(2);
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['at', 'hero', 'only', 'out', 'publish', 'q', 'quality', 'steps', 'threads'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const has = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const id = args[0];
if (!/^sc-[\w-]+$/.test(id ?? '')) { console.error('usage: node scripts/gfx/level.mjs <level id> [options], see the head of the file'); process.exit(2); }
const OUT = path.resolve(opt('--out', process.env.LEVEL_WORK ?? path.join(os.tmpdir(), 'scope-creep-level', id)));
const DIST = path.join(OUT, 'dist');
const steps = opt('--steps', 'build,decor,bake,shots').split(',');
const quality = opt('--quality', 'draft');
const hero = has('--hero');
const mine = [`decor/${id}.glb.gz`, `bake/${id}.scb`];
const hash = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
const t00 = performance.now();
const times = [];

/** Files of other levels and common ones are links into public/; this level's own two files are real. */
function mirror() {
  const link = (from, to) => {
    let old = null;
    try { old = fs.lstatSync(to); } catch { /* not there */ }
    if (old) { if (old.isSymbolicLink() && fs.readlinkSync(to) === from) return; fs.rmSync(to, { recursive: true, force: true }); }
    fs.symlinkSync(from, to);
  };
  fs.mkdirSync(path.join(DIST, 'gfx'), { recursive: true });
  for (const e of fs.readdirSync(PUB)) if (e !== 'gfx') link(path.join(PUB, e), path.join(DIST, e));
  for (const e of fs.readdirSync(path.join(PUB, 'gfx'), { withFileTypes: true })) {
    const from = path.join(PUB, 'gfx', e.name), to = path.join(DIST, 'gfx', e.name);
    if (!e.isDirectory()) { if (e.name !== 'manifest.json') link(from, to); continue; }
    if (e.name !== 'decor' && e.name !== 'bake') { link(from, to); continue; }
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from)) {
      if (!mine.includes(`${e.name}/${f}`)) link(path.join(from, f), path.join(to, f));
      else if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
    }
  }
  manifest();
}
function manifest() {
  const m = JSON.parse(fs.readFileSync(path.join(PUB, 'gfx/manifest.json'), 'utf8'));
  for (const f of mine) { const p = path.join(DIST, 'gfx', f); if (fs.existsSync(p)) m[f] = hash(p); else delete m[f]; }
  fs.writeFileSync(path.join(DIST, 'gfx/manifest.json'), JSON.stringify(m, null, 1) + '\n');
}

function step(name, heavy, argv) {
  const t0 = performance.now();
  const [cmd, ...rest] = heavy ? ['bash', path.join(HERE, 'slot.sh'), process.execPath, ...argv] : [process.execPath, ...argv];
  const r = spawnSync(cmd, rest, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 28 });
  fs.writeFileSync(path.join(OUT, `${name}.log`), r.stdout + r.stderr);
  times.push(`${name} ${((performance.now() - t0) / 1000).toFixed(0)} s`);
  if (r.status !== 0) { console.error(`${name} failed:\n${(r.stdout + r.stderr).slice(-3500)}`); process.exit(1); }
  return r.stdout + r.stderr;
}

fs.mkdirSync(OUT, { recursive: true });
if (steps.includes('build')) {
  const t0 = performance.now();
  const vite = await import('vite');
  fs.rmSync(path.join(DIST, 'assets'), { recursive: true, force: true });
  await vite.build({
    root: ROOT, logLevel: 'error',
    build: { outDir: DIST, emptyOutDir: false, copyPublicDir: false, minify: false },
    // the scene exporter of the bake is not part of the game (see bake.mjs)
    plugins: [{ name: 'scope-creep:bake-export', transform: (code, f) => (f.replace(/\\/g, '/').endsWith('/src/main.ts') ? { code: `import './lighting/export';\n${code}`, map: null } : null) }],
  });
  mirror();
  times.push(`build ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
if (steps.includes('decor')) {
  const log = step('decor', true, [path.join(HERE, 'decor.mjs'), id, '--dist', DIST]);
  manifest();
  for (const l of log.split('\n')) if (/FAILED|^ {2}! |^sc-|OVER/.test(l)) console.log(l);
}
if (steps.includes('bake')) {
  fs.rmSync(path.join(OUT, 'bake.quality'), { force: true });
  const log = step('bake', true, [path.join(HERE, 'bake.mjs'), id, '--quality', quality, '--dist', DIST, '--raw', path.join(OUT, 'bake'), '--out', path.join(DIST, 'gfx/bake'), '--threads', opt('--threads', '2')]);
  manifest();
  for (const l of log.split('\n')) if (/warning|exported|error/i.test(l)) console.log(l.trim());
  fs.writeFileSync(path.join(OUT, 'bake.quality'), quality);
}
if (steps.includes('shots')) {
  const dir = path.join(OUT, 'shots');
  fs.rmSync(dir, { recursive: true, force: true });
  const log = step('shots', true, [path.join(HERE, 'shots.mjs'), '--dist', DIST, '--out', dir, '--levels', id, '--q', opt('--q', 'high'), '--sheet',
    ...(hero ? ['--w', '1280', '--h', '720', '--aa', '4'] : ['--w', '960', '--h', '540', '--aa', '2']),
    ...(opt('--only', null) ? ['--only', opt('--only')] : []), ...(opt('--at', null) ? ['--at', opt('--at')] : [])]);
  for (const l of log.split('\n')) if (/calls|samplers|error|warn/i.test(l)) console.log(l.trim());
  for (const f of fs.readdirSync(dir)) if (f.startsWith('sheet-')) fs.copyFileSync(path.join(dir, f), path.join(OUT, f.includes('-high') ? 'sheet.jpg' : f));
  console.log(`pictures: ${dir}, sheet: ${path.join(OUT, 'sheet.jpg')}`);
}
if (has('--publish')) {
  const q = path.join(OUT, 'bake.quality');
  if (!fs.existsSync(q) || fs.readFileSync(q, 'utf8') !== 'final') { console.error('not published: the light in this folder is not --quality final'); process.exit(1); }
  for (const f of mine) {
    const from = path.join(DIST, 'gfx', f), to = path.join(PUB, 'gfx', f);
    if (!fs.existsSync(from)) continue;
    fs.copyFileSync(from, `${to}.${process.pid}`);
    fs.renameSync(`${to}.${process.pid}`, to);
  }
  console.log(step('manifest', false, [path.join(HERE, 'manifest.mjs')]).trim());
}
console.log(`${times.join(', ')}; ${((performance.now() - t00) / 1000).toFixed(0)} s together`);
