#!/usr/bin/env node
/**
 * Finds furniture and props that float: every decor item and every resting prop must touch something, below
 * it, behind it or (hanging things) above it. Works on the triangles that are really drawn.
 *
 *   node scripts/gfx/check-support.mjs --dist <dir> [--levels sc-101,…] [--gap 0.02] [--all]
 *
 * Prints one line per floating item: the smallest gap found in each direction and how much of the item's foot
 * has something under it. `--all` also lists items that stand on less than half of their feet. Exit code 1
 * when something floats.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['all', 'dist', 'gap', 'levels', 'out'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const GAP = Number(opt('--gap', '0.02'));
const LEVELS = opt('--levels', fs.readdirSync(path.join(ROOT, 'src/levels')).map((f) => /^sc(\d\d\d)\.ts$/.exec(f)?.[1]).filter(Boolean).sort().map((n) => `sc-${n}`).join(',')).split(',');
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();
const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/')).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)); }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** Runs in the page. */
function audit(gapMax) {
  const rt = window.__scopeDev.game.runtime;
  const P = [], owner = [];
  const items = [];
  const push = (geo, m, id) => {
    const p = geo.getAttribute('position'), ix = geo.index, e = m.elements;
    const v = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      v[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; v[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; v[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    const n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i++) { const k = (ix ? ix.getX(i) : i) * 3; P.push(v[k], v[k + 1], v[k + 2]); }
    for (let i = 0; i < n / 3; i++) owner.push(id);
    return v;
  };
  const elements = rt.elements.filter((x) => x.inst && x.def && x.def.type === 'decor');
  rt.root.updateMatrixWorld(true);
  const skip = new Set();
  rt.root.traverse((o) => { if (o.name === 'decor:batch') o.traverse((c) => skip.add(c)); });
  for (const pr of rt.props.list) pr.mesh.traverse((c) => skip.add(c));
  rt.root.traverse((o) => {
    if (!o.isMesh || skip.has(o) || !o.visible || o.isInstancedMesh) return;
    const g = o.geometry; if (!g.getAttribute('position')) return;
    if (/glow|decal|hook|shadow|field/i.test(o.name)) return;
    push(g, o.matrixWorld, -1);
  });
  elements.forEach((el) => {
    const vs = [];
    for (const part of el.inst.tpl.parts) if (part.slot !== 'blob') vs.push(push(part.geometry, el.inst.matrix, items.length));
    items.push({ name: el.def.kind + (el.inst.tpl.glb ? '' : ' (procedural)'), at: el.def.pos, rotY: el.def.rotY ?? 0, vs });
  });
  for (const pr of rt.props.list) {
    const vs = [];
    pr.mesh.traverse((c) => { if (c.isMesh) vs.push(push(c.geometry, c.matrixWorld, items.length)); });
    const w = pr.mesh.matrixWorld.elements;
    items.push({ name: 'PROP ' + (pr.def?.id ?? pr.id ?? '?'), at: [w[12], w[13], w[14]], rotY: 0, vs });
  }
  const T = new Float32Array(P), N = owner.length;
  const ray = (o, d, max, own, list) => {
    let best = max;
    for (const t of list) {
      if (owner[t] === own) continue;
      const k = t * 9;
      const ax = T[k], ay = T[k + 1], az = T[k + 2];
      const e1x = T[k + 3] - ax, e1y = T[k + 4] - ay, e1z = T[k + 5] - az, e2x = T[k + 6] - ax, e2y = T[k + 7] - ay, e2z = T[k + 8] - az;
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det, tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az;
      const u = (tx * px + ty * py + tz * pz) * inv; if (u < -1e-4 || u > 1.0001) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const w = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (w < -1e-4 || u + w > 1.0001) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist >= 0 && dist < best) best = dist;
    }
    return best;
  };
  const out = [];
  const REACH = 0.6, IN = 0.03;
  items.forEach((it, id) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const v of it.vs) for (let i = 0; i < v.length; i++) { const a = i % 3; if (v[i] < lo[a]) lo[a] = v[i]; if (v[i] > hi[a]) hi[a] = v[i]; }
    if (hi[0] < lo[0]) return;
    const list = [];
    for (let t = 0; t < N; t++) {
      if (owner[t] === id) continue;
      const k = t * 9; let ok = true;
      for (let a = 0; a < 3 && ok; a++) { const m = Math.min(T[k + a], T[k + 3 + a], T[k + 6 + a]), M = Math.max(T[k + a], T[k + 3 + a], T[k + 6 + a]); if (M < lo[a] - REACH || m > hi[a] + REACH) ok = false; }
      if (ok) list.push(t);
    }
    const r = (it.rotY * Math.PI) / 180;
    const back = [-Math.sin(r), 0, -Math.cos(r)];
    const dirs = { down: [0, -1, 0], back, up: [0, 1, 0] };
    const res = {};
    let feet = 0, held = 0;
    for (const [k, d] of Object.entries(dirs)) {
      // the outermost vertices in this direction, thinned to a grid
      let ext = -1e9;
      for (const v of it.vs) for (let i = 0; i < v.length; i += 3) ext = Math.max(ext, v[i] * d[0] + v[i + 1] * d[1] + v[i + 2] * d[2]);
      const seen = new Map();
      for (const v of it.vs) for (let i = 0; i < v.length; i += 3) {
        if (v[i] * d[0] + v[i + 1] * d[1] + v[i + 2] * d[2] < ext - 0.012) continue;
        const key = `${Math.round(v[i] / 0.08)},${Math.round(v[i + 1] / 0.08)},${Math.round(v[i + 2] / 0.08)}`;
        if (!seen.has(key)) seen.set(key, [v[i], v[i + 1], v[i + 2]]);
      }
      let best = REACH;
      for (const p of [...seen.values()].slice(0, 160)) {
        const g = ray([p[0] - d[0] * IN, p[1] - d[1] * IN, p[2] - d[2] * IN], d, REACH, id, list) - IN;
        best = Math.min(best, Math.abs(g) < 0.0305 && g < 0 ? 0 : g);
        if (k === 'down') { feet++; if (g <= gapMax) held++; }
      }
      res[k] = Math.round(best * 1000) / 1000;
    }
    out.push({ name: it.name, at: it.at.map((x) => Math.round(x * 100) / 100), bottom: Math.round(lo[1] * 1000) / 1000, ...res, feet: feet ? Math.round((held / feet) * 100) : 0 });
  });
  return out;
}

let bad = 0;
for (const id of LEVELS) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`${base}/?test=1&q=low`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 300000 });
  await page.evaluate(async (l) => { await window.__scope.load(l); window.__scope.step(30); }, id);
  const r = await page.evaluate(audit, GAP);
  const float = r.filter((x) => Math.min(x.down, x.back, x.up) > GAP);
  const half = r.filter((x) => !float.includes(x) && x.down <= GAP && x.feet < 50 && x.back > GAP && x.up > GAP);
  bad += float.length;
  console.log(`${id}: ${r.length} items, ${float.length} floating, ${half.length} standing on less than half of their feet`);
  for (const x of float) console.log(`  FLOATS ${x.name} at ${x.at.join(', ')} (bottom ${x.bottom}): below ${x.down} m, behind ${x.back} m, above ${x.up} m`);
  if (args.includes('--all')) for (const x of half) console.log(`  half   ${x.name} at ${x.at.join(', ')}: ${x.feet}% of the feet supported`);
  await page.close();
}
await browser.close();
server.kill();
process.exit(bad ? 1 : 0);
