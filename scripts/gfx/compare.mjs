#!/usr/bin/env node
/**
 * Do two builds draw the same picture? Renders the same views with both and writes, per view, before | after | difference (× gain),
 * with the mean and the largest difference and the share of pixels that differ by more than 2 and more than 8 of 255.
 *
 *   node scripts/gfx/compare.mjs --a <dist> --b <dist> --out <dir> [--levels sc-101,sc-104] [--views name,name] [--n 5] [--q high]
 *        [--w 1280 --h 720] [--aa 8] [--gain 8] [--hidden] [--ref]
 *
 *   --hidden   also checks in build b, from the views and 30 random places per level, that nothing visible was left out by
 *              the occlusion test (src/render/occlusion.ts): draws only what was left out against the depth of the rest
 *   --ref      also draws build b with every mesh whole and nothing simplified, and measures both builds against that
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const A = opt('--a', null);
const B = path.resolve(opt('--b', path.join(ROOT, 'dist')));
const OUT = path.resolve(opt('--out', path.join(ROOT, 'e2e-artifacts/compare')));
const VIEWS = JSON.parse(fs.readFileSync(path.join(HERE, 'views.json'), 'utf8'));
const LEVELS = opt('--levels', 'sc-101').split(',');
const ONLY = opt('--views', '').split(',').filter(Boolean);
const N = Number(opt('--n', '5'));
const Q = opt('--q', 'high');
const W = Number(opt('--w', '1280')), H = Number(opt('--h', '720'));
const AA = Number(opt('--aa', '8'));
const GAIN = Number(opt('--gain', '8'));
fs.mkdirSync(OUT, { recursive: true });

const servers = [];
async function serve(dist) {
  const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const p = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dist, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
  servers.push(p);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 200) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  return base;
}
process.on('exit', () => { for (const s of servers) try { s.kill(); } catch { /* gone */ } });

/** A handful of views spread over the level, unless they were named. */
const viewsOf = (id) => {
  const all = VIEWS[id] ?? [];
  if (ONLY.length) return all.filter((v) => ONLY.includes(v.name));
  return Array.from({ length: Math.min(N, all.length) }, (_, i) => all[Math.floor((i * all.length) / Math.min(N, all.length))]);
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const shots = new Map();
for (const [key, dist] of [['a', A && path.resolve(A)], ['b', B], ['ref', args.includes('--ref') && B]]) {
  if (!dist) continue;
  const base = await serve(dist);
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log(`${key} pageerror ${e}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`${key} ${m.type()} ${m.text().slice(0, 300)}`); });
  await page.goto(`${base}/?test=1&q=${Q}&aa=${AA}${key === 'ref' ? '&pieces=off' : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 600000 });
  await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
  for (const id of LEVELS) {
    const t0 = Date.now();
    await page.evaluate(async (l) => { await window.__scope.load(l); }, id);
    const loadMs = Date.now() - t0;
    let calls = 0, tris = 0;
    for (const v of viewsOf(id)) {
      const c = await page.evaluate((v) => {
        const aim = () => { window.__scope.teleport([v.pos[0] + 0.013, v.pos[1], v.pos[2] + 0.017], v.yaw ?? 0, v.pitch ?? 0); if (v.target) window.__scope.lookAt(v.target); };
        aim(); window.__scope.step(1); aim();
        window.__scopeDev.game.renderClock = 100; // holograms, screens and lift arrows stand still at the same moment
        window.__scope.render();
        const r = window.__scopeDev.game.renderer.info.render;
        return { calls: r.calls, tris: r.triangles, occ: window.__scopeDev.game.runtime.lighting.stats.occlusion ?? null };
      }, v);
      calls = Math.max(calls, c.calls); tris = Math.max(tris, c.tris);
      console.log(`${key} ${id} ${v.name}: calls ${c.calls} tris ${c.tris} ${c.occ ? `hidden ${c.occ.hidden}/${c.occ.items} in ${c.occ.ms.toFixed(2)} ms` : ''}`);
      const file = path.join(OUT, `${id}-${v.name}-${key}.png`);
      await page.screenshot({ path: file, timeout: 240000 });
      shots.set(`${id}|${v.name}|${key}`, file);
    }
    console.log(`${key} ${id} load ${loadMs} ms, worst view ${calls} calls ${tris} triangles`);
    if (key === 'b' && args.includes('--hidden')) {
      const r = await page.evaluate(({ views }) => {
        const g = window.__scopeDev.game, api = window.__scope, L = g.runtime.lighting, occ = L.occlusion, r = g.renderer;
        if (!occ) return null;
        const RT = g.pipeline.main.constructor, Basic = g.pipeline.hook.material.constructor, Color = g.scene.background.constructor;
        const w = 640, h = 360;
        const rt = new RT(w, h, { depthBuffer: true });
        const solid = new Basic({ color: 0x000000, side: 2, toneMapped: false, fog: false });
        const red = new Basic({ color: 0xff0000, side: 2, toneMapped: false, fog: false, depthWrite: false });
        red.polygonOffset = true; red.polygonOffsetFactor = 1; red.polygonOffsetUnits = 4;
        // green and blue: how far away it is
        red.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'float far = 1.0 / gl_FragCoord.w; gl_FragColor = vec4(1.0, floor(far * 4.0) / 255.0, fract(far * 4.0), 1.0);'); };
        // Is a wall in the way of the middle of each red pixel? Then the rasteriser let it through: a hairline between two walls, not the culling.
        // And is there anything at that distance that was left out? Huge triangles cut off at the edge of the picture get depths out of thin air here.
        const leftOut = () => {
          const out = [];
          for (const c of chunks?.list ?? []) for (let q = 0; q < c.pieces.length; q++) if (occ.picture.look(c.boxes, q * 6) === 1) out.push(c.boxes.subarray(q * 6, q * 6 + 6));
          for (const i of occ.items) if (i.mesh.scHidden) out.push(i.box);
          return out;
        };
        const judge = () => {
          const P = g.camera.projectionMatrix.elements, M = g.camera.matrixWorld.elements;
          const boxes = [...occ.walls, ...occ.doors.filter((d) => d.shut()).map((d) => d.box)];
          let crack = 0, noise = 0; const open = [], gone = leftOut();
          for (let i = 0; i < buf.length; i += 4) {
            if (buf[i] <= 60) continue;
            const x = (i / 4) % w, y = Math.floor(i / 4 / w), far = (buf[i + 1] + buf[i + 2] / 255) / 4;
            const v = [((x + 0.5) / w * 2 - 1) / P[0], ((y + 0.5) / h * 2 - 1) / P[5], -1];
            const d = [0, 1, 2].map((k) => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2]);
            const hit = boxes.some(({ c, h: H, r: Q }) => {
              let a = 0, b = far - 0.01;
              for (let k = 0; k < 3; k++) {
                const n = Q ? [Q[k], Q[3 + k], Q[6 + k]] : [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
                const o = n[0] * (M[12] - c[0]) + n[1] * (M[13] - c[1]) + n[2] * (M[14] - c[2]), s = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
                if (Math.abs(s) < 1e-9) { if (Math.abs(o) > H[k]) return false; continue; }
                const t0 = (-H[k] - o) / s, t1 = (H[k] - o) / s;
                a = Math.max(a, Math.min(t0, t1)); b = Math.min(b, Math.max(t0, t1));
              }
              return a < b;
            });
            const at = [0, 1, 2].map((k) => M[12 + k] + d[k] * far);
            if (hit) crack++;
            else if (!gone.some((b) => at.every((t, k) => t > b[k] - 0.03 && t < b[k + 3] + 0.03))) noise++;
            else open.push(`${x},${y} at ${far.toFixed(2)} m`);
          }
          return { crack, noise, open };
        };
        const buf = new Uint8Array(w * h * 4);
        const min = L.layout.min, max = L.layout.max;
        let seed = 5; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        const poses = views.map((v) => ({ p: v.pos, yaw: v.yaw ?? 0, pitch: v.pitch ?? 0, name: v.name }));
        while (poses.length < views.length + 30) {
          const p = [0, 1, 2].map((k) => min[k] + rnd() * (max[k] - min[k]));
          if (L.layout.indoorAir(p[0], p[1] + 1.6, p[2])) poses.push({ p, yaw: rnd() * 360, pitch: rnd() * 80 - 40, name: `random${poses.length}` });
        }
        const bad = []; let cracks = 0, noises = 0, hidden = 0, items = 0, calls = 0, callsAll = 0, tris = 0, trisAll = 0;
        const all = []; g.scene.traverse((o) => { if (o.isMesh || o.isPoints) all.push(o); });
        const clear = all.filter((o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return m.transparent || o.name.startsWith('sc:') || o.isPoints; });
        const chunks = L.chunks, tests = new Map(occ.meshes.map((m) => [m, m.intersectsFrustum]));
        const bg = g.scene.background, cc = r.getClearColor(new Color()), ca = r.getClearAlpha();
        const count = () => { r.readRenderTargetPixels(rt, 0, 0, w, h, buf); let n = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i] > 60) n++; return n; };
        for (const q of poses) {
          api.teleport(q.p, q.yaw, q.pitch);
          g.updateCamera(1);
          const was = clear.map((o) => o.visible); for (const o of clear) o.visible = false;
          g.scene.background = null; r.setClearColor(0, 1);
          r.info.autoReset = false; r.info.reset();
          // 1. what the game draws, black
          g.seen(() => { r.setRenderTarget(rt); g.scene.overrideMaterial = solid; r.autoClear = true; r.render(g.scene, g.camera); });
          calls += r.info.render.calls; tris += r.info.render.triangles;
          const left = occ.meshes.filter((m) => m.scHidden);
          hidden += left.length + (chunks?.stats.hidden ?? 0); items += occ.meshes.length + (chunks?.stats.pieces ?? 0);
          // 2. what it leaves out because of walls, red, against that depth
          const red2 = (only) => {
            for (const m of occ.meshes) m.intersectsFrustum = left.includes(m) && (!only || m === only) ? (f) => m.constructor.prototype.intersectsFrustum.call(m, f) : () => false;
            const masks = all.map((o) => [o, o.layers.mask]);
            for (const [o] of masks) if (!tests.has(o) && !(o.userData.scPiece && o.name.endsWith('~'))) o.layers.mask = 0;
            if (only) for (const [o] of masks) if (o !== only) o.layers.mask = 0;
            if (chunks) chunks.inverted = true;
            g.seen(() => { r.setRenderTarget(rt); g.scene.overrideMaterial = red; r.autoClear = false; r.clear(true, false, false); r.render(g.scene, g.camera); });
            if (chunks) chunks.inverted = false;
            for (const [o, m] of masks) o.layers.mask = m;
            for (const [m, f] of tests) m.intersectsFrustum = f;
            return count();
          };
          const n = red2(null);
          const why = judge();
          callsAll += r.info.render.calls; trisAll += r.info.render.triangles;
          if (n) {
            const who = [];
            for (const m of [...left, ...(chunks ? all.filter((o) => o.userData.scPiece && o.name.endsWith('~')) : [])]) { const k = red2(m); if (k) who.push(`${m.name} ${k}`); }
            cracks += why.crack; noises += why.noise; if (why.open.length) bad.push(`${q.name} ${why.open.length} of ${n}px (${why.open.slice(0, 3).join(' | ')}) at ${q.p.map((x) => x.toFixed(2))} ${q.yaw.toFixed(0)} ${q.pitch.toFixed(0)} [${who.slice(0, 5).join(', ')}]`);
          }
          clear.forEach((o, i) => { o.visible = was[i]; });
          g.scene.overrideMaterial = null; r.autoClear = true; g.scene.background = bg; r.setClearColor(cc, ca); r.info.autoReset = true; r.setRenderTarget(null);
        }
        rt.dispose();
        return { poses: poses.length, bad, cracks, noises, hidden: hidden / poses.length, items: items / poses.length, calls: calls / poses.length, callsAll: callsAll / poses.length, tris: tris / poses.length, trisAll: trisAll / poses.length };
      }, { views: VIEWS[id] ?? [] });
      if (r) console.log(`b ${id} occlusion: ${r.poses} places, ${r.hidden.toFixed(0)} of ${r.items.toFixed(0)} things left out on average, draws ${r.callsAll.toFixed(0)} → ${r.calls.toFixed(0)}, triangles ${(r.trisAll / 1000).toFixed(0)}k → ${(r.tris / 1000).toFixed(0)}k; visible pixels lost: ${r.bad.length ? r.bad.join('; ') : 'none'} (besides, over all places: ${r.cracks} in hairlines between walls, ${r.noises} where nothing was left out)`);
    }
  }
  await page.close();
}

if (A) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  for (const id of LEVELS) for (const v of viewsOf(id)) for (const [from, to] of args.includes('--ref') ? [['a', 'b'], ['ref', 'a'], ['ref', 'b']] : [['a', 'b']]) {
    const read = (k) => `data:image/png;base64,${fs.readFileSync(shots.get(`${id}|${v.name}|${k}`)).toString('base64')}`;
    const r = await page.evaluate(async ({ a, b, gain }) => {
      const load = async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height); };
      const [p, q] = [await load(a), await load(b)];
      const w = p.width, h = p.height;
      const d = new ImageData(w, h);
      let sum = 0, max = 0, over2 = 0, over8 = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        let m = 0;
        for (let k = 0; k < 3; k++) { const e = Math.abs(p.data[i + k] - q.data[i + k]); d.data[i + k] = Math.min(255, e * gain); m = Math.max(m, e); sum += e; }
        d.data[i + 3] = 255;
        max = Math.max(max, m); if (m > 2) over2++; if (m > 8) over8++;
      }
      const c = document.createElement('canvas'); c.width = w; c.height = h * 3;
      const x = c.getContext('2d'); x.putImageData(p, 0, 0); x.putImageData(q, 0, h); x.putImageData(d, 0, h * 2);
      return { mean: sum / (w * h * 3), max, over2: over2 / (w * h), over8: over8 / (w * h), url: c.toDataURL('image/png') };
    }, { a: read(from), b: read(to), gain: GAIN });
    fs.writeFileSync(path.join(OUT, `${id}-${v.name}-${from === 'a' ? '' : `${from}-${to}-`}diff.png`), Buffer.from(r.url.split(',')[1], 'base64'));
    console.log(`diff ${id} ${v.name} ${from} → ${to}: mean ${r.mean.toFixed(3)} / 255, max ${r.max}, > 2: ${(r.over2 * 100).toFixed(2)} %, > 8: ${(r.over8 * 100).toFixed(3)} %`);
  }
}
await browser.close();
for (const s of servers) s.kill();
process.exit(0);
