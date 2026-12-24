#!/usr/bin/env node
/**
 * Stability probe: what a player sees from one frame to the next. Drives the real temporal pipeline (no extra
 * sub-frames, history as in play) with a fixed step of 1/60 s along the camera paths of scripts/gfx/motion.json, and
 * compares single frames with a supersampled picture of the same moment from a second pipeline.
 *
 *   node scripts/gfx/motion.mjs --dist <dir> --out <dir> [--only lift,ceo] [--q high] [--ref 24] [--scale 0.7] [--w 800 --h 450]
 *        [--tiles <out dir of an earlier run>] [--grade '{"ssr":0}'] [--list]
 *
 * Needs a slot (scripts/gfx/slot.sh): about 5 minutes per place without a GPU. Film grain is off, the rest of the
 * picture is what reaches the canvas; all numbers are in steps of an 8-bit display.
 *
 *   still   standing still for 0.5 s, then 12 frames     flicker = standard deviation of a pixel over time
 *   walk    walking, last frames of the leg              crawl   = change of the error from one frame to the next
 *   turn    walking and turning                          ghost   = error left after a 9 × 9 blur (trails, lag)
 *   stop    1, 2, 4, 8, 16 frames after a quick turn     sharp   = share of the reference's gradients that is there
 *                                                        rough   = error finer than 9 pixels (noise, stairs)
 *
 * mean / p99 / p999 = average, 99 % and 99.9 % of the pixels are below. Pictures per place and leg: the worst tiles over
 * six frames next to the reference (<name>-<leg>.png), a map of where it is unstable (-map), the last frame and its reference.
 * With --tiles the same spots as in an earlier run are cut out, for before / after.
 *
 * A path is { name, level, pos | title, yaw, pitch, legs: [{ kind, n, forward, right, yaw, pitch, keep }], screen, at, hold, open }:
 * yaw / pitch of a leg in degrees per second; `screen` [w, h] and `at` [x, y] show a window of a larger screen (the pixel
 * density of 1080p for the price of 720p; --w 800 --h 450 shows the middle of it and takes half the time); `hold` picks up a prop first; `open` opens the doors that wait for a signal; `blur` switches the optional motion blur on (its reference is sharp).
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, opt, flag, serve, ROOT } from '../ui/lib.mjs';
import { errors, install, luma, mapPicture, minus, png, share, sharp, spread, strip, worst } from './motionLib.mjs';

const HERE = path.join(ROOT, 'scripts/gfx');
const OUT = path.resolve(opt('--out', path.join(ROOT, 'e2e-artifacts/motion')));
const PATHS = JSON.parse(fs.readFileSync(opt('--paths', path.join(HERE, 'motion.json')), 'utf8'));
const ONLY = opt('--only', '').split(',').filter(Boolean);
const Q = opt('--q', 'high');
const REF = Number(opt('--ref', '24'));
const SCALE = Number(opt('--scale', '1'));
const TILES = opt('--tiles', null);
const GRADE = JSON.parse(opt('--grade', '{}'));
const list = PATHS.filter((p) => !ONLY.length || ONLY.includes(p.name));
if (flag('--list')) {
  for (const p of PATHS) console.log(`${p.name.padEnd(14)} ${p.level.padEnd(9)} ${p.what ?? ''}`);
  process.exit(0);
}
fs.mkdirSync(OUT, { recursive: true });

// ───────────────────────────── run ─────────────────────────────

const { base, stop } = await serve(opt('--dist', path.join(ROOT, 'dist')));
const browser = await launch();
const W = Number(opt('--w', '1280')), H = Number(opt('--h', '720'));
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(900000);
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text().slice(0, 300)); });
// The game's own loop is parked while steps are measured: it would move the clock on by real time between two of them, and
// everything that is animated would count as flicker.
await page.addInitScript(() => {
  const raf = window.requestAnimationFrame.bind(window);
  let parked = null;
  window.requestAnimationFrame = (f) => (parked ? (parked.push(f), 0) : raf(f));
  window.__park = (on) => {
    const wake = parked;
    parked = on ? wake ?? [] : null;
    if (!on) for (const f of wake ?? []) raf(f);
  };
});
await page.goto(`${base}/?test=1&q=${Q}&aa=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__scope?.ready === true);
await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
await page.evaluate(install);
const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64'));

/** A later run of single paths into the same folder adds to the report. */
const report = fs.existsSync(path.join(OUT, 'report.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'report.json'), 'utf8')) : {};
for (const p of list) {
  const t0 = Date.now();
  let info;
  try {
    info = await page.evaluate(([p, o]) => window.__motion.start(p, o), [p, { scale: SCALE, ref: REF, grade: GRADE }]);
  } catch (e) {
    console.log(`${p.name}: ${String(e.message).split('\n')[0]}`);
    continue;
  }
  await page.evaluate(() => { window.__park(true); return new Promise((r) => setTimeout(r, 200)); });
  const { w, h } = info;
  const old = TILES ? JSON.parse(fs.readFileSync(path.join(TILES, 'report.json'), 'utf8'))[p.name] : null;
  const R = (report[p.name] = { level: p.level, size: [w, h], legs: {} });
  const step = async (leg, want) => { const s = await page.evaluate(([l, k]) => window.__motion.step(l, k), [leg, want]); return s && bytes(s); };
  const ref = async () => bytes(await page.evaluate(() => window.__motion.ref()));
  const save = (name, f) => png(path.join(OUT, `${p.name}-${name}.png`), w, h, f);
  for (const leg of p.legs) {
    const id = leg.name ?? leg.kind;
    const frames = [], refs = [];
    const rec = {};
    let map;
    if (leg.kind === 'stop') {
      // the quick turn itself, then hold still
      for (let i = 0; i < leg.n; i++) await step(leg, false);
      const marks = [1, 2, 4, 8, 16];
      for (let i = 1; i <= 16; i++) { const f = await step({}, marks.includes(i)); if (f) frames.push(f); }
      const r = await ref();
      refs.push(r);
      const rl = luma(r);
      rec.frames = {};
      map = new Float32Array(w * h);
      marks.forEach((m, i) => {
        const l = luma(frames[i]), e = errors(l, rl, w, h);
        rec.frames[m] = { sharp: sharp(l, rl, w, h), ghost: e.ghost, rough: e.rough };
        if (m === 2 || m === 4) for (let k = 0; k < map.length; k++) map[k] = Math.max(map[k], Math.abs(e.e[k]) / 2);
      });
    } else {
      const still = leg.kind === 'still';
      const keep = leg.keep ?? (still ? 12 : 5);
      for (let i = 0; i < leg.n; i++) {
        const want = i >= leg.n - keep;
        const f = await step(leg, want);
        if (f) { frames.push(f); if (!still || i === leg.n - 1) refs.push(await ref()); }
      }
      const L = frames.map(luma), RL = refs.map(luma);
      map = new Float32Array(w * h);
      if (still) {
        for (let k = 0; k < map.length; k++) {
          let m = 0, s = 0;
          for (const f of L) { m += f[k]; s += f[k] * f[k]; }
          m /= L.length;
          map[k] = Math.sqrt(Math.max(0, s / L.length - m * m));
        }
        rec.flicker = { ...spread(map), over1: share(map, 1), over3: share(map, 3) };
      } else {
        const E = L.map((f, i) => minus(f, RL[i]));
        for (let i = 1; i < E.length; i++) for (let k = 0; k < map.length; k++) { const d = E[i][k] - E[i - 1][k]; map[k] += d * d; }
        for (let k = 0; k < map.length; k++) map[k] = Math.sqrt(map[k] / (E.length - 1));
        rec.crawl = { ...spread(map), over4: share(map, 4), over12: share(map, 12) };
      }
      const l = L[L.length - 1], r = RL[RL.length - 1], e = errors(l, r, w, h);
      Object.assign(rec, { sharp: sharp(l, r, w, h), ghost: e.ghost, rough: e.rough });
    }
    const tiles = old?.legs[id]?.tiles ?? worst(map, w, h, 5);
    R.legs[id] = { ...rec, tiles };
    strip(path.join(OUT, `${p.name}-${id}.png`), w, h, frames.length > 6 ? frames.slice(-6) : frames, refs, tiles);
    mapPicture(path.join(OUT, `${p.name}-${id}-map.png`), w, h, frames[frames.length - 1], map, leg.kind === 'still' ? 60 : 12);
    save(`${id}-last`, frames[frames.length - 1]);
    save(`${id}-ref`, refs[refs.length - 1]);
    const s = (o) => (o ? Object.values(o).join(' ') : '');
    if (rec.frames) for (const [m, f] of Object.entries(rec.frames)) console.log(`${p.name} ${id} +${m}: sharp ${f.sharp}  ghost ${s(f.ghost)}  rough ${s(f.rough)}`);
    else console.log(`${p.name} ${id}: ${rec.flicker ? `flicker ${s(rec.flicker)}` : `crawl ${s(rec.crawl)}`}  sharp ${rec.sharp}  ghost ${s(rec.ghost)}  rough ${s(rec.rough)}`);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  }
  await page.evaluate(() => window.__park(false));
  console.log(`${p.name}: ${Math.round((Date.now() - t0) / 1000)} s`);
}
if (problems.length) console.log('page:', [...new Set(problems)].slice(0, 12).join('\n'));
await browser.close();
stop();
process.exit(0);
