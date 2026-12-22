#!/usr/bin/env node
/**
 * Automated playtests: runs each level's scripted `solution` through window.__scope.
 *
 *   npm run build && node scripts/e2e.mjs [levelId…] [--shots] [--headed] [--list] [--dist <dir>] [--out <dir>]
 *
 * Starts `vite preview` on a free port (expects a fresh `npm run build`), opens Chromium
 * (SwiftShader WebGL, 1280×720) at /?test=1 and for every level (default: LEVELS + DEV_LEVELS):
 *   - executes the SolveSteps in-page (walkTo = per-step steering toward the target),
 *   - fails on any failed `expect`, refused grab/drop, walkTo timeout or uncaught page error,
 *   - requires `complete` within 600 extra steps after the script.
 * Writes e2e-artifacts/report.json and (with --shots) e2e-artifacts/<level>/*.png.
 * Prints one PASS/FAIL line per level (with the failing step and a state snapshot on failure) and a
 * summary table. Console errors are attributed to the level that produced them (reported, not
 * fatal); uncaught page errors fail the level. After a failed level the page is reloaded so one
 * broken level can't cascade into the next. Exit code 1 if any level fails.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
/** Value of a `--flag <value>` option (also removes both tokens from `args`). */
function takeOpt(name) {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1];
  args.splice(i, 2);
  return v ? path.resolve(v) : null;
}
// --dist <dir>: serve a build from another directory (parallel builds: `vite build --outDir <dir>`).
// --out <dir>: write screenshots/report elsewhere.
const DIST = takeOpt('--dist') ?? path.join(ROOT, 'dist');
const OUT = takeOpt('--out') ?? path.join(ROOT, 'e2e-artifacts');
const SHOTS = args.includes('--shots');
// --q low|medium|high|ultra: graphics tier (default: what the game picks).
const qi = args.indexOf('--q');
const TIER = qi >= 0 ? args.splice(qi, 2)[1] : null;
const HEADED = args.includes('--headed');
const LIST = args.includes('--list');
const onlyIds = args.filter((a) => !a.startsWith('--'));

async function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try {
    return req('playwright');
  } catch {
    /* fall through */
  }
  try {
    return await import('playwright');
  } catch {
    /* fall through */
  }
  const globalDirs = [process.env.NODE_PATH, '/opt/node-tools/node_modules', '/usr/local/lib/node_modules']
    .filter(Boolean)
    .flatMap((p) => p.split(path.delimiter));
  for (const dir of globalDirs) {
    try {
      return createRequire(path.join(dir, 'noop.js'))('playwright');
    } catch {
      /* next */
    }
  }
  throw new Error('playwright is not installed (expected a global install)');
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not come up at ${url}`);
}

/** Installed in the page: executes one SolveStep synchronously. Returns { ok, msg? }. */
function installRunner() {
  const api = window.__scope;
  const fmt = (v) => (Array.isArray(v) ? `[${v.map((n) => Math.round(n * 100) / 100).join(', ')}]` : String(v));
  window.__e2eStep = (s) => {
    switch (s.op) {
      case 'walkTo': {
        const tol = s.tol ?? 0.35;
        const max = s.maxSteps ?? 900;
        let best = Infinity;
        let sinceBest = 0;
        for (let i = 0; i < max; i++) {
          const p = api.state().player;
          const dx = s.to[0] - p.pos[0];
          const dz = s.to[1] - p.pos[2];
          const d = Math.hypot(dx, dz);
          if (d <= tol) return { ok: true, steps: i };
          const yaw = (Math.atan2(-dx, -dz) * 180) / Math.PI;
          api.look(yaw, p.pitch);
          if (d < best - 0.01) { best = d; sinceBest = 0; } else sinceBest++;
          const jump = !!s.jump && sinceBest > 10 && p.grounded;
          if (jump) sinceBest = 0;
          const forward = Math.min(1, Math.max(0.12, d / 0.9));
          api.move({ forward, jump }, 1);
        }
        const p = api.state().player;
        return { ok: false, msg: `walkTo ${fmt(s.to)} timed out at ${fmt(p.pos)} after ${max} steps` };
      }
      case 'move':
        api.move({ forward: s.forward ?? 0, right: s.right ?? 0, jump: !!s.jump }, s.steps);
        return { ok: true };
      case 'look':
        api.look(s.yaw, s.pitch);
        return { ok: true };
      case 'lookAt':
        api.lookAt(s.target);
        return { ok: true };
      case 'grab': {
        const ok = api.grab();
        const st = api.state();
        if (!ok) return { ok: false, msg: `grab failed (aim: ${st.aim.propId ?? 'nothing'} @ ${st.aim.dist})` };
        if (s.expect && st.held !== s.expect) return { ok: false, msg: `grabbed ${st.held}, expected ${s.expect}` };
        return { ok: true, scale: st.heldScale };
      }
      case 'drop': {
        const before = api.state().held;
        api.drop();
        const after = api.state().held;
        if (before && after) return { ok: false, msg: `drop of ${before} refused (no room)` };
        return { ok: true };
      }
      case 'rotate':
        api.rotateHeld(s.steps);
        return { ok: true };
      case 'wait':
        api.step(s.steps);
        return { ok: true };
      case 'expect': {
        const st = api.state();
        const errs = [];
        if (s.signal !== undefined) {
          const v = st.signals[s.signal] === true;
          const want = s.value ?? true;
          if (v !== want) errs.push(`signal ${s.signal}=${v}, expected ${want}`);
        }
        if (s.complete !== undefined && st.complete !== s.complete) errs.push(`complete=${st.complete}, expected ${s.complete}`);
        if (s.heldScaleMin !== undefined && !(st.heldScale !== null && st.heldScale >= s.heldScaleMin)) errs.push(`heldScale=${st.heldScale} < ${s.heldScaleMin}`);
        if (s.heldScaleMax !== undefined && !(st.heldScale !== null && st.heldScale <= s.heldScaleMax)) errs.push(`heldScale=${st.heldScale} > ${s.heldScaleMax}`);
        return errs.length ? { ok: false, msg: errs.join('; ') } : { ok: true };
      }
      default:
        return { ok: false, msg: `unknown op ${s.op}` };
    }
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error(`${DIST}/index.html not found — run \`npm run build\` first (or vite build --outDir <dir> with --dist <dir>).`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = await loadPlaywright();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [vite, 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));
  const cleanup = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
  process.on('exit', cleanup);

  let browser;
  const report = { startedAt: new Date().toISOString(), base, levels: [] };
  let failed = 0;
  try {
    await waitForHttp(base + '/', 30000);
    browser = await chromium.launch({
      headless: !HEADED,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.stack ?? e)));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    const openPage = async () => {
      await page.goto(`${base}/?test=1&aa=4${TIER ? `&q=${TIER}` : ''}`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__scope && window.__scope.ready === true, null, { timeout: 90000 });
      await page.evaluate(installRunner);
    };
    await openPage();
    const allIds = await page.evaluate(() => window.__scope.levelIds());
    if (LIST) {
      console.log(allIds.join('\n'));
      return;
    }
    const ids = onlyIds.length ? onlyIds : allIds;

    for (const id of ids) {
      const t0 = Date.now();
      const entry = { id, pass: false, error: null, failedStep: null, steps: 0, simSeconds: 0, shots: [], log: [], consoleErrors: [] };
      report.levels.push(entry);
      const errCountBefore = pageErrors.length;
      const consoleBefore = consoleErrors.length;
      const shotDir = path.join(OUT, id);
      if (SHOTS) fs.mkdirSync(shotDir, { recursive: true });
      const shoot = async (name) => {
        if (!SHOTS) return;
        // The simulation is frozen in test mode, so waiting only lets HUD CSS transitions settle
        // (hold readout / hints fading after a drop) before the frame is captured.
        await page.waitForTimeout(400);
        await page.evaluate(() => window.__scope.render());
        const file = path.join(shotDir, `${name}.png`);
        await page.screenshot({ path: file, timeout: 240000 });
        entry.shots.push(path.relative(ROOT, file));
      };
      try {
        if (!allIds.includes(id)) throw new Error(`unknown level id "${id}"`);
        await page.evaluate((lid) => window.__scope.load(lid), id);
        const steps = await page.evaluate((lid) => (window.__scopeSolutions || {})[lid], id);
        if (!Array.isArray(steps)) throw new Error('no solution exported');
        for (let i = 0; i < steps.length; i++) {
          const s = steps[i];
          if (s.op === 'shot') {
            await shoot(s.name);
            continue;
          }
          if (s.op === 'teleport') throw new Error(`step ${i}: teleport is not allowed in solutions`);
          const r = await page.evaluate((st) => window.__e2eStep(st), s);
          entry.log.push({ i, op: s.op, ...(r.steps !== undefined ? { steps: r.steps } : {}), ...(r.scale !== undefined ? { scale: r.scale } : {}) });
          entry.steps = i + 1;
          if (pageErrors.length > errCountBefore) {
            entry.failedStep = { index: i, step: s };
            throw new Error(`page error during step ${i} (${s.op}): ${pageErrors[pageErrors.length - 1]}`);
          }
          if (!r.ok) {
            entry.failedStep = { index: i, step: s };
            throw new Error(`step ${i} (${s.op}): ${r.msg}`);
          }
        }
        const done = await page.evaluate(() => {
          const api = window.__scope;
          for (let i = 0; i <= 600; i++) {
            if (api.state().complete) return { ok: true, extra: i };
            api.step(1);
          }
          return { ok: false };
        });
        if (!done.ok) {
          const st = await page.evaluate(() => window.__scope.state());
          throw new Error(`level not complete 600 steps after the script (player at [${st.player.pos.join(', ')}])`);
        }
        entry.pass = true;
      } catch (e) {
        entry.error = String(e?.message ?? e);
        failed++;
      }
      const st = await page.evaluate(() => window.__scope.state()).catch(() => null);
      if (st) {
        entry.simSeconds = st.time;
        entry.finalState = { player: st.player, held: st.held, heldScale: st.heldScale, signals: st.signals, doors: st.doors, complete: st.complete };
      }
      await shoot('final').catch(() => {});
      entry.consoleErrors = consoleErrors.slice(consoleBefore);
      entry.durationMs = Date.now() - t0;
      const head = `${entry.pass ? 'PASS' : 'FAIL'}  ${id}  (${(entry.durationMs / 1000).toFixed(1)}s wall, ${entry.simSeconds}s sim, ${entry.steps} script steps)`;
      const lines = [head];
      if (entry.error) lines.push(`      ${entry.error}`);
      if (!entry.pass && entry.failedStep) lines.push(`      failing step: ${JSON.stringify(entry.failedStep.step)}`);
      if (!entry.pass && st && st.levelId === id) {
        const p = st.player;
        lines.push(`      player feet [${p.pos.join(', ')}] yaw ${p.yaw}° pitch ${p.pitch}° grounded=${p.grounded}; held=${st.held ?? '-'}${st.heldScale ? ` ×${st.heldScale}` : ''}; aim=${st.aim.propId ?? '-'}`);
        lines.push(`      signals ${JSON.stringify(st.signals)}  doors ${JSON.stringify(st.doors)}`);
      }
      for (const c of entry.consoleErrors.slice(0, 5)) lines.push(`      console error: ${c}`);
      console.log(lines.join('\n'));
      if (!entry.pass && ids.indexOf(id) < ids.length - 1) {
        // Fresh page for the next level so a crash here can't cascade.
        await openPage().catch((e) => console.error('      (page reload failed:', e?.message ?? e, ')'));
      }
    }
    report.consoleErrors = consoleErrors.slice(0, 50);
    report.pageErrors = pageErrors.slice(0, 50);
  } catch (e) {
    console.error('e2e harness error:', e?.stack ?? e);
    if (serverLog) console.error(serverLog);
    failed++;
    report.harnessError = String(e?.message ?? e);
  } finally {
    report.finishedAt = new Date().toISOString();
    report.failed = failed;
    if (!LIST) fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    if (browser) await browser.close().catch(() => {});
    cleanup();
  }
  if (LIST) process.exit(0);
  const total = report.levels.length;
  const passed = report.levels.filter((l) => l.pass).length;
  if (total > 1) {
    console.log('\n  level        result  sim s    wall s');
    for (const l of report.levels) {
      console.log(`  ${l.id.padEnd(12)} ${(l.pass ? 'PASS' : 'FAIL').padEnd(7)} ${String(l.simSeconds).padStart(6)}  ${((l.durationMs ?? 0) / 1000).toFixed(1).padStart(7)}`);
    }
  }
  console.log(`\n${passed}/${total} levels passed${report.harnessError ? ' (harness error)' : ''} — report: ${path.relative(process.cwd(), path.join(OUT, 'report.json'))}`);
  process.exit(failed || passed < total ? 1 : 0);
}

main();
