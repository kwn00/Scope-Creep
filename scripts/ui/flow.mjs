#!/usr/bin/env node
/**
 * Plays the real flow (no ?test) in a browser and takes pictures of every screen:
 * title → directory → briefing → play → pause → settings → restart → solve → results → next level → title.
 *
 *   node scripts/ui/flow.mjs --dist <build> --out <dir> [--size 1280x720] [--lang en|ko] [--q low|high] [--full]
 *
 * The level is solved through window.__scope with its own scripted solution. `--full` waits for the live title scene
 * (needs --q medium or better). `--ending` plays only the exit of the last level and the ending screen. `--fps n` caps the frame rate (default 2). Fails on any console error, a wrong state or an accessibility problem.
 */
import fs from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';
import { ROOT, flag, launch, opt, serve } from './lib.mjs';

/** The level's own scripted solution (src/levels/scNNN.ts). */
async function solution(id) {
  const f = path.join(ROOT, `node_modules/.cache/flow-${process.pid}.mjs`);
  const b = await rolldown({ input: path.join(ROOT, `src/levels/${id.replace('-', '')}.ts`), platform: 'node', logLevel: 'silent' });
  await b.write({ file: f, format: 'esm' });
  await b.close();
  try { return (await import(f)).solution; } finally { fs.rmSync(f, { force: true }); }
}

/** Runs in the page: one step of a solution through the debug API. */
function play(s) {
  const api = window.__scope;
  if (s.op === 'walkTo') {
    let best = Infinity, stuck = 0;
    for (let i = 0; i < (s.maxSteps ?? 900); i++) {
      const p = api.state().player;
      const dx = s.to[0] - p.pos[0], dz = s.to[1] - p.pos[2], d = Math.hypot(dx, dz);
      if (d <= (s.tol ?? 0.35)) return true;
      api.look((Math.atan2(-dx, -dz) * 180) / Math.PI, p.pitch);
      if (d < best - 0.01) { best = d; stuck = 0; } else stuck++;
      const jump = !!s.jump && stuck > 10 && p.grounded;
      if (jump) stuck = 0;
      api.move({ forward: Math.min(1, Math.max(0.12, d / 0.9)), jump }, 1);
      if (api.state().complete) return true;
    }
    return false;
  }
  if (s.op === 'move') api.move({ forward: s.forward ?? 0, right: s.right ?? 0, jump: !!s.jump }, s.steps);
  else if (s.op === 'look') api.look(s.yaw, s.pitch);
  else if (s.op === 'lookAt') api.lookAt(s.target);
  else if (s.op === 'grab') return api.grab();
  else if (s.op === 'drop') api.drop();
  else if (s.op === 'rotate') api.rotateHeld(s.steps);
  else if (s.op === 'wait') api.step(s.steps);
  return true;
}

const [W, H] = opt('--size', '1280x720').split('x').map(Number);
const lang = opt('--lang', 'en');
const q = opt('--q', 'low');
const out = path.resolve(opt('--out', 'flow'));
fs.mkdirSync(out, { recursive: true });
const { base, stop } = await serve(opt('--dist', 'dist'));
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: flag('--reduced') ? 'reduce' : 'no-preference' });
// software rendering: a few frames a second are enough to see every state, more would only starve the machine
await ctx.addInitScript(([gap, slow]) => {
  // `slow`: more than a second between two frames until __pace(). The title takes those for a tab in the background; at two frames a second
  // it would rightly decide that this machine is too slow for the live scene and show its picture again.
  const usual = gap;
  if (slow) gap = 1100;
  window.__pace = () => { gap = usual; };
  const raf = window.requestAnimationFrame.bind(window);
  let next = 0;
  let parked = [];
  // while a picture is taken nothing new is drawn: the canvas keeps its last frame
  window.__hold = (on) => { window.__held = on; if (!on) { const p = parked; parked = []; p.forEach((fn) => raf(fn)); } };
  const go = (fn) => { if (window.__held) parked.push(fn); else raf(fn); };
  window.requestAnimationFrame = (fn) => {
    const now = performance.now();
    if (now >= next) { next = now + gap; go(fn); return 0; }
    return window.setTimeout(() => go(fn), next - now);
  };
  window.cancelAnimationFrame = (id) => window.clearTimeout(id);
}, [1000 / Number(opt('--fps', '2')), flag('--full')]);
// a locked pointer floods a headless browser with events until it runs out of memory; the game handles a refusal
await ctx.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.reject(new DOMException('no pointer here', 'NotSupportedError')); });
await ctx.addInitScript(([lang, q, unlocked]) => {
  if (localStorage.getItem('scope-creep:v1')) return;
  localStorage.setItem('scope-creep:v1', JSON.stringify({
    settings: { lang, quality: q, sensitivity: 1, invertY: false, fov: 75, masterVolume: 0, music: false, showTimer: true },
    progress: unlocked ? { unlocked: 4, best: { 'sc-101': 97420, 'sc-102': 151230, 'sc-103': 208110 }, completed: { 'sc-101': true, 'sc-102': true, 'sc-103': true } } : undefined,
    clientId: 'flow-test-client',
  }));
}, [lang, q, flag('--unlocked')]);
// large windows: render the world at half size, the interface stays sharp
if (opt('--scale')) await ctx.addInitScript((k) => { if (!localStorage.getItem('scope-creep:gfx')) localStorage.setItem('scope-creep:gfx', JSON.stringify({ renderScale: k })); }, Number(opt('--scale')));
const page = await ctx.newPage();
page.setDefaultTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text()); });
page.on('requestfailed', (r) => { if (!/supabase/.test(r.url())) errors.push('request ' + r.url()); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
let n = 0;
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
const shot = async (name) => { await page.evaluate(() => window.__hold(true)); await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`), timeout: 240000 }); await page.evaluate(() => window.__hold(false)); log('shot', name); };
const screen = (k, ms = 120000) => page.waitForFunction((k) => document.querySelector('.sc-ui')?.dataset.screen === k, k, { timeout: ms });
const doorsOpen = () => page.waitForFunction(() => document.querySelector('.sc-doors')?.hidden === true, null, { timeout: 240000 });
const fail = [];
const check = (ok, what) => { if (!ok) { fail.push(what); log('FAIL', what); } };

/** Names, focus order and contrast of what is on screen. */
async function audit(name) {
  const r = await page.evaluate(() => {
    const root = document.querySelector('.sc-modal-layer.is-open') ?? document.querySelector('.sc-screen:not(.is-leaving)');
    const bad = [];
    if (!root) return ['no screen'];
    const seen = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !e.closest('[inert]'); };
    for (const e of root.querySelectorAll('button, input, a')) {
      if (!seen(e)) continue;
      const label = e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ?? '').split(' ').map((i) => document.getElementById(i)?.textContent ?? '').join('') || e.textContent.trim() || (e.id && document.querySelector(`label[for="${e.id}"]`)?.textContent);
      if (!label) bad.push(`no name: ${e.className}`);
      const b = e.getBoundingClientRect();
      if (Math.min(b.width, b.height) < 24) bad.push(`target ${Math.round(b.width)}×${Math.round(b.height)}: ${label}`);
    }
    for (const e of root.querySelectorAll('*')) {
      if (!seen(e) || e.children.length || !e.textContent.trim()) continue;
      const b = e.getBoundingClientRect();
      if (e.closest('.sc-visually-hidden')) continue;
      if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1) { if (!e.closest('.sc-strip, .sc-sheet__body, .sc-lb')) bad.push(`outside the window: ${e.textContent.trim().slice(0, 30)}`); }
      if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow === 'hidden' && !e.className.includes('name-text')) bad.push(`cut off: ${e.textContent.trim().slice(0, 30)}`);
    }
    return bad;
  });
  for (const x of r) check(false, `${name}: ${x}`);
  await contrast(name);
}

/**
 * Contrast of every text against the pixels really behind it: a second picture is taken with the letters transparent
 * (their shadow stays), then the text colour is compared with the least favourable 10 % of the pixels in its box.
 * WCAG AA: 4.5, large text 3. Disabled controls are exempt.
 */
async function contrast(name, sel = null) {
  let items = await page.evaluate((sel) => {
    window.__seen = [];
    const root = sel ? document.querySelector(sel) : document.querySelector('.sc-modal-layer.is-open') ?? document.querySelector('.sc-screen:not(.is-leaving)');
    if (!root) return [];
    const out = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement;
      if (!n.data.trim() || e.closest('.sc-visually-hidden, [inert], [disabled], [aria-disabled="true"], .is-locked')) continue;
      const s = getComputedStyle(e);
      if (s.visibility === 'hidden') continue;
      let alpha = 1;
      let fading = false; // caught half way in or out: says nothing about the finished state
      for (let x = e; x; x = x.parentElement) {
        const o = Number(getComputedStyle(x).opacity);
        alpha *= o;
        fading ||= o < 1 && x.getAnimations().some((a) => a.playState === 'running');
      }
      if (fading) continue;
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      c.fillStyle = s.color;
      c.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
      alpha *= a / 255;
      if (alpha < 0.05) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const px = parseFloat(s.fontSize);
      const box = e.closest('.sc-sheet__body, .sc-lb')?.getBoundingClientRect(); // scrolled out of sight does not count
      for (const q of range.getClientRects()) {
        if (q.width < 3 || q.right < 0 || q.bottom < 0 || q.left > innerWidth || q.top > innerHeight || (box && (q.top < box.top || q.bottom > box.bottom))) continue;
        out.push({ t: n.data.trim().slice(0, 32), c: [r, g, b], alpha, r: [q.left, q.top + q.height * 0.15, q.width, q.height * 0.7], big: px >= 24 || (px >= 18.6 && Number(s.fontWeight) >= 700) });
        window.__seen.push({ e, alpha: alpha / (a / 255) });
      }
    }
    document.documentElement.insertAdjacentHTML('beforeend', '<style id="x-bare">.sc-ui * { color: transparent !important; transition: none !important; }</style>');
    return out;
  }, sel);
  await page.evaluate(() => window.__hold(true));
  const bare = await page.screenshot({ timeout: 240000 });
  // what went away while the picture was taken (a hint that timed out took its backdrop along) says nothing
  const still = await page.evaluate(() => window.__seen.map(({ e, alpha }) => {
    let a = 1;
    for (let x = e; x; x = x.parentElement) a *= Number(getComputedStyle(x).opacity);
    return e.isConnected && Math.abs(a - alpha) < 0.02;
  }));
  items = items.filter((_, i) => still[i]);
  const low = await page.evaluate(async ([b64, items]) => {
    window.__hold(false);
    document.getElementById('x-bare')?.remove();
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const lin = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const bad = [];
    let worst = 21;
    for (const it of items) {
      const [x, y, w, h] = it.r.map(Math.round);
      const d = g.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data;
      const ks = [];
      for (let i = 0; i < d.length; i += 4) {
        const mix = it.c.map((v, k) => v * it.alpha + d[i + k] * (1 - it.alpha));
        const a = lum(...mix);
        const b = lum(d[i], d[i + 1], d[i + 2]);
        ks.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      ks.sort((a, b) => a - b);
      const k = ks[Math.floor(ks.length * 0.1)];
      worst = Math.min(worst, k);
      if (k < (it.big ? 3 : 4.5)) bad.push(`${k.toFixed(1)}: ${it.t}`);
    }
    return { bad, worst, n: items.length };
  }, [bare.toString('base64'), items]);
  log('contrast', name, `${low.n} texts, lowest ${low.worst.toFixed(1)}`);
  for (const x of low.bad) check(false, `${name}: contrast ${x}`);
}

/** `--ending`: only the last level's exit, the results without a next level, the ending and back to the title. */
async function ending() {
  await page.goto(`${base}/?level=sc-110`, { waitUntil: 'commit' });
  await screen('intro', 300000);
  await doorsOpen();
  await page.waitForTimeout(900);
  await shot('last-briefing');
  await page.keyboard.press('Enter');
  await screen('playing');
  await page.evaluate(() => {
    const s = window.__scope;
    s.setRealtime(false);
    s.teleport([8.3, 12.05, -44], -90, 0);
    for (let i = 0; i < 60 && !s.state().complete; i++) s.move({ forward: 1 }, 15);
    s.setRealtime(true);
  });
  check(await page.evaluate(() => window.__scope.state().complete), 'the last lift ends the level');
  await screen('complete');
  await page.waitForTimeout(2600);
  await shot('last-results');
  await audit('last-results');
  await page.locator('[data-fk="complete-next"]').click();
  await screen('ending');
  await page.waitForTimeout(3000);
  await shot('ending');
  await audit('ending');
  await page.keyboard.press('Enter');
  await screen('title');
  await page.waitForTimeout(900);
  await shot('title-after-ending');
}
async function finish() {
  log('errors', errors.length, errors.slice(0, 8));
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ size: [W, H], lang, q, errors, fail }, null, 2));
  await browser.close();
  stop();
  console.log(fail.length || errors.length ? 'FAILED' : 'PASSED');
  process.exit(fail.length || errors.length ? 1 : 0);
}
if (flag('--ending')) {
  await ending();
  await finish();
}

log('open');
await page.goto(base + (opt('--query', '')), { waitUntil: 'commit' });
await page.waitForSelector('#sc-boot img, .sc-still__img');
await shot('first-paint');
await screen('title');
await page.waitForTimeout(900);
await shot('title-still');
await audit('title');
await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 240000 });
if (flag('--full')) {
  await page.waitForFunction(() => document.querySelector('.sc-still')?.hidden === true, null, { timeout: 300000 });
  await shot('title-live');
  await page.waitForTimeout(3000);
  await shot('title-live-later');
}
// keyboard: down to the directory
await page.keyboard.press('ArrowDown');
await shot('title-keys');
const isLive = () => page.evaluate(() => document.querySelector('.sc-still')?.hidden === true);
const live = await isLive();
await page.locator('[data-fk="title-levels"]').click();
await screen('levels');
await page.waitForTimeout(1100);
await shot('directory');
await audit('directory');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(900);
await shot('directory-keys');
if (flag('--unlocked')) {
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.locator('[data-fk="dir-board"]').click();
  await page.waitForTimeout(800);
  await shot('directory-board');
  await audit('directory-board');
  await page.keyboard.press('Escape');
}
await page.keyboard.press('Escape');
await screen('title');
// (without a GPU the live scene gives up after a few seconds and the picture comes back: only then it may be there)
if (live) check(await isLive(), 'the title scene is still alive after a look at the directory');
else if (flag('--full')) check(false, 'the title scene was alive before the directory');
else log('not checked: the title scene after a look at the directory (it was the still picture before)');
await page.evaluate(() => window.__pace());
await page.locator('[data-fk="title-settings"]').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(700);
check(await page.evaluate(() => !!document.activeElement?.closest('.sc-modal-layer')), 'settings take the focus');
for (const tab of ['graphics', 'controls', 'audio', 'general']) {
  await page.locator(`[data-fk="tab-${tab}"]`).click();
  await page.waitForTimeout(150);
  await shot(`settings-${tab}`);
  await audit(`settings-${tab}`);
}
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
check(await page.evaluate(() => document.activeElement?.dataset.fk === 'title-settings'), 'focus returns to the settings button');

const id = opt('--level', 'sc-101');
await page.locator('[data-fk="title-levels"]').click();
await screen('levels');
const tile = page.locator(`[data-level="${id}"]`);
await tile.click();
await page.locator('[data-fk="dir-play"]').click();
await page.waitForTimeout(750);
// whoever cannot wait presses keys on the screen behind the doors: nothing may come of it
for (const k of ['ArrowRight', 'Enter', 'Escape', 'Tab', 'Enter']) await page.keyboard.press(k);
await shot('doors');
await screen('intro', 300000);
await doorsOpen();
await page.waitForTimeout(900);
await shot('briefing');
await audit('briefing');
await page.mouse.click(W * 0.8, H * 0.5);
await screen('playing');
await page.waitForTimeout(1200);
await shot('playing');
await contrast('hud', '.sc-hud');
// hold something for the readout
const st = await page.evaluate(() => window.__scope.state());
log('level', st.levelId, 'time', st.time);
check(st.levelId === id, `the chosen level opened (${st.levelId})`);
await page.keyboard.press('Escape');
await screen('pause');
await page.waitForTimeout(700);
await shot('pause');
await audit('pause');
await page.locator('[data-fk="pause-settings"]').click();
await page.waitForTimeout(700);
await shot('pause-settings');
await page.locator('[data-fk="done"]').click();
await page.waitForTimeout(350);
await page.locator('[data-fk="pause-restart"]').click();
await screen('playing');
check((await page.evaluate(() => window.__scope.state().time)) < 3, 'restart sets the timer back');

// solve it: the scripted solution, step by step, with a picture while something is held
await page.evaluate(() => window.__scope.setRealtime(false));
let held = 0;
for (const step of await solution(id)) {
  const ok = await page.evaluate(play, step);
  check(ok, `solution step ${JSON.stringify(step)}`);
  if (!ok) break;
  const h = await page.evaluate(() => window.__scope.state().held);
  if (h && step.op.startsWith('look') && held++ < 3) {
    await page.waitForTimeout(500);
    await shot(`holding-${held}`);
  }
  if (await page.evaluate(() => window.__scope.state().complete)) break;
}
await page.evaluate(() => { for (let i = 0; i < 40 && !window.__scope.state().complete; i++) window.__scope.move({ forward: 1 }, 15); window.__scope.setRealtime(true); });
check(await page.evaluate(() => window.__scope.state().complete), 'level completes in the lift');
await page.waitForFunction(() => document.querySelector('.sc-hud')?.dataset.mode === 'ride');
await page.keyboard.press('Enter'); // ends the ride, and only that
await screen('complete');
await page.waitForTimeout(2600);
check(await page.evaluate(() => document.querySelector('.sc-ui').dataset.screen === 'complete'), 'the key that ends the ride does not leave the results');
await shot('results');
await audit('results');
await page.locator('[data-fk="complete-next"]').click();
await page.waitForTimeout(800);
await page.keyboard.press('Enter');
await shot('doors-next');
await page.waitForFunction(() => Number(document.querySelector('.sc-doors__bar')?.getAttribute('aria-valuenow')) > 60 || document.querySelector('.sc-ui').dataset.screen === 'intro');
for (const k of ['Enter', 'Tab', 'Enter']) await page.keyboard.press(k);
await screen('intro', 300000);
await doorsOpen();
await page.waitForTimeout(900);
const after = `sc-${Number(id.slice(3)) + 1}`;
check(await page.evaluate((l) => window.__scope.state().levelId === l, after), `the next level is the next one (${after})`);
await shot('briefing-next');
await page.keyboard.press('Enter');
await screen('playing');
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await screen('pause');
await page.locator('[data-fk="pause-quit"]').click();
await screen('title');
await page.waitForTimeout(900);
await shot('title-again');
await finish();
