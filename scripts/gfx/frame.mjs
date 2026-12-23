#!/usr/bin/env node
/**
 * What one frame of play costs: every pass with its target, draw calls, triangles, uniform and texture traffic, a relative time
 * (SwiftShader, gl.finish() around each pass), overdraw of opaque and transparent things, and the work of the main thread
 * (time per frame with drawing stubbed out, busiest functions, bytes allocated).
 *
 *   node scripts/gfx/frame.mjs --dist <dir> [--levels sc-101,sc-110] [--views name,name] [--q high] [--sizes 1920x1080,2560x1440]
 *        [--dpr 1] [--nocpu] [--notime] [--md] [--out file.json]
 *
 * --md prints the passes as a table with what they fetch and write (counted from the shaders, see PASSES below).
 *
 * Times are software rendering: only good for comparing passes with each other and two builds on an idle machine. Counts
 * are exact. Run it through scripts/gfx/slot.sh.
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
const has = (n) => args.includes(n);
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const VIEWS = JSON.parse(fs.readFileSync(path.join(HERE, 'views.json'), 'utf8'));
const LEVELS = opt('--levels', 'sc-101,sc-110').split(',');
const ONLY = opt('--views', '').split(',').filter(Boolean);
const QS = opt('--q', 'high').split(',');
const SIZES = opt('--sizes', '1920x1080').split(',').map((s) => s.split('x').map(Number));
const DPR = Number(opt('--dpr', '1'));
const OUT = opt('--out', null);

/**
 * Counted from the shaders of 'high': texture fetches and instructions per pixel of the pass (typical – worst), bytes read
 * per pixel before caches, bytes written. The scene's numbers are for one layer: plaster or decor in baked light, a third
 * of it facing the sun. ALU = scalar operations, rounded; good to a third at best.
 */
const PASSES = {
  opaque: { what: 'G-buffer: colour, normal + depth, reflectance, probe light', fmt: 'RGBA16F ×2, RGBA8, R11G11B10F, D24', fetch: '12–40', f: 18, read: 60, write: 28, alu: 700, overdraw: 'opaque' },
  'sc:half': { what: 'depth, normal of one texel in four', fmt: 'R32F, RGBA16F', fetch: '3', f: 3, read: 16, write: 12, alu: 20 },
  'sc:halfColor': { what: 'colour for blurry reflections, mips', fmt: 'RGBA16F', fetch: '4', f: 4, read: 32, write: 11, alu: 30 },
  'sc:ao': { what: 'occlusion 3 × 4 × 2, contact shadow of the sun', fmt: 'RG8', fetch: '26–34', f: 28, read: 116, write: 2, alu: 420 },
  'sc:aoBlur': { what: 'one direction', fmt: 'RG8', fetch: '11', f: 11, read: 38, write: 2, alu: 90 },
  'sc:ssrTrace': { what: 'reflected rays, glossy pixels only', fmt: 'RGBA16F, R16F', fetch: '2 (rough) – 46', f: 12, read: 60, write: 10, alu: 180 },
  'sc:ssrResolve': { what: 'filter and history, glossy pixels only', fmt: 'RGBA16F', fetch: '1 (rough) – 73', f: 19, read: 120, write: 8, alu: 260 },
  'sc:lighting': { what: 'occlusion and reflections onto the colour', fmt: 'RGBA16F', fetch: '15 (rough) – 20', f: 16, read: 90, write: 8, alu: 170 },
  transparent: { what: 'glass, decals, light beams over it', fmt: 'RGBA16F', fetch: '3–20', f: 10, read: 40, write: 16, alu: 400, overdraw: 'transparent' },
  'sc:glass': { what: 'reflections on panes', fmt: 'RGBA16F', fetch: '≤ 26', f: 20, read: 84, write: 16, alu: 260, overdraw: 'transparent' },
  'sc:velocity': { what: 'motion of what moves', fmt: 'RG16F', fetch: '0', f: 0, read: 0, write: 4, alu: 10 },
  'sc:volumetric': { what: 'haze and shafts, 14 steps', fmt: 'RGBA16F', fetch: '23', f: 23, read: 64, write: 8, alu: 330 },
  'sc:volumetricBlur': { what: 'one direction', fmt: 'RGBA16F', fetch: '14', f: 14, read: 84, write: 8, alu: 70 },
  'sc:volumetricApply': { what: 'haze over the picture', fmt: 'RGBA16F', fetch: '9', f: 9, read: 64, write: 8, alu: 60 },
  'sc:taa': { what: 'temporal resolve and upsampling', fmt: 'RGBA16F', fetch: '25–29', f: 26, read: 170, write: 8, alu: 480 },
  'sc:bloomPrefilter': { what: 'bright parts, log luminance', fmt: 'RGBA16F', fetch: '13', f: 13, read: 104, write: 8, alu: 190 },
  'sc:bloomDown': { what: 'six smaller levels', fmt: 'RGBA16F', fetch: '13', f: 13, read: 104, write: 8, alu: 60 },
  'sc:bloomUp': { what: 'and back up', fmt: 'RGBA16F', fetch: '9', f: 9, read: 72, write: 16, alu: 40 },
  'sc:exposure': { what: 'one texel', fmt: 'RGBA16F', fetch: '55', f: 55, read: 440, write: 8, alu: 500 },
  'sc:output': { what: 'sharpen, bloom, exposure, tone curve, grade, grain', fmt: 'canvas RGBA8', fetch: '13', f: 13, read: 104, write: 4, alu: 260 },
};

/** In the page: records one frame. */
function recorder() {
  const P = WebGL2RenderingContext.prototype;
  const real = {};
  const names = Object.getOwnPropertyNames(P).filter((n) => { try { return typeof P[n] === 'function'; } catch { return false; } });
  for (const n of names) real[n] = P[n];
  const progName = new WeakMap();
  let rec = null;
  let prog = null;
  let vp = [0, 0, 1, 1];
  // finish() is only a flush in Chrome: reading a pixel of what is bound waits until it has been drawn
  const one = [new Uint8Array(16), new Float32Array(4)];
  const wait = (gl) => {
    real.getError.call(gl);
    real.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one[0]);
    if (real.getError.call(gl)) { real.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, one[1]); real.getError.call(gl); }
  };
  const seg = () => rec.passes[rec.passes.length - 1];
  const open = (gl, fbo) => {
    if (rec.finish && rec.passes.length) { wait(gl); const now = performance.now(); seg().ms += now - rec.t; }
    rec.passes.push({ fbo, progs: {}, draws: 0, tris: 0, uniforms: 0, uniformBytes: 0, textures: 0, state: 0, upload: 0, vaos: 0, programs: 0, px: 0, clears: 0, ms: 0, w: 0, h: 0 });
    if (rec.finish) rec.t = performance.now();
  };
  const tris = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : 0);
  const draw = (gl, mode, n, inst) => {
    const s = seg();
    s.draws++;
    s.tris += tris(mode, n) * inst;
    s.w = vp[2]; s.h = vp[3];
    const name = progName.get(prog) ?? '?';
    s.progs[name] = (s.progs[name] ?? 0) + 1;
  };
  const spy = {
    linkProgram(p) {
      const fs = real.getAttachedShaders.call(this, p)?.map((x) => real.getShaderSource.call(this, x) ?? '') ?? [];
      const nm = fs.map((x) => /#define SHADER_NAME (\S+)/.exec(x)?.[1]).find(Boolean) ?? 'raw';
      progName.set(p, nm);
    },
    useProgram(p) { if (rec) seg().programs++; prog = p; },
    viewport(x, y, w, h) { vp = [x, y, w, h]; },
    bindFramebuffer(t, f) { if (rec) open(this, f); },
    drawElements(m, n) { if (rec) draw(this, m, n, 1); },
    drawArrays(m, a, n) { if (rec) draw(this, m, n, 1); },
    drawElementsInstanced(m, n, t, o, i) { if (rec) draw(this, m, n, i); },
    drawArraysInstanced(m, a, n, i) { if (rec) draw(this, m, n, i); },
    clear() { if (rec) seg().clears++; },
    bindTexture() { if (rec) seg().textures++; },
    bindVertexArray() { if (rec) seg().vaos++; },
    bufferData(t, d) { if (rec) seg().upload += typeof d === 'number' ? d : d.byteLength; },
    bufferSubData(t, o, d) { if (rec) seg().upload += d.byteLength; },
  };
  for (const n of names) if (/^uniform(Matrix)?\d/.test(n)) spy[n] = function (loc, ...v) { if (rec) { const s = seg(); s.uniforms++; const a = v[v.length - 1]; s.uniformBytes += a && a.length !== undefined ? a.length * 4 : v.length * 4; } };
  for (const n of ['enable', 'disable', 'depthFunc', 'depthMask', 'colorMask', 'cullFace', 'frontFace', 'blendFunc', 'blendFuncSeparate', 'blendEquation', 'blendEquationSeparate', 'polygonOffset', 'activeTexture', 'texParameteri', 'drawBuffers', 'scissor']) {
    spy[n] = function () { if (rec) seg().state++; };
  }
  for (const [n, f] of Object.entries(spy)) P[n] = function (...a) { f.apply(this, a); return real[n].apply(this, a); };
  const getExtension = P.getExtension;
  let muted = false;
  P.getExtension = function (n) {
    const x = getExtension.call(this, n);
    if (n === 'WEBGL_multi_draw' && x && !x.spied) {
      const gl = this, o = x.multiDrawElementsWEBGL.bind(x);
      Object.defineProperty(x, 'spied', { value: true });
      x.multiDrawElementsWEBGL = (m, c, co, t, f, fo, n) => { if (rec) { let k = 0; for (let i = 0; i < n; i++) k += c[co + i]; draw(gl, m, k, 1); seg().ranges = (seg().ranges ?? 0) + n; } if (!muted) o(m, c, co, t, f, fo, n); };
    }
    return x;
  };

  window.__frame = {
    record(gl, fn, finish) {
      rec = { passes: [], finish, t: 0 };
      open(gl, 'start');
      if (finish) { wait(gl); rec.t = performance.now(); }
      fn();
      if (finish) { wait(gl); seg().ms += performance.now() - rec.t; }
      const out = rec.passes.filter((p) => p.draws || p.clears || p.uniforms).map((p) => ({ ...p, fbo: undefined }));
      rec = null;
      return out;
    },
    /** Drawing costs nothing between these two: what is left is the main thread's own work. */
    mute() {
      muted = true;
      for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear', 'clearBufferfv', 'generateMipmap', 'blitFramebuffer', 'copyTexSubImage2D', 'copyTexSubImage3D']) P[n] = () => {};
    },
    restore() {
      muted = false;
      for (const n of names) P[n] = real[n];
      for (const [n, f] of Object.entries(spy)) P[n] = function (...a) { f.apply(this, a); return real[n].apply(this, a); };
    },
  };
}

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const port = await freePort();
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* gone */ } });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 200) throw e; await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });

const all = [];
const r1 = (v) => Math.round(v * 10) / 10;
for (const q of QS) {
  const ctx = await browser.newContext({ viewport: { width: SIZES[0][0], height: SIZES[0][1] }, deviceScaleFactor: DPR });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  await page.addInitScript(recorder);
  const cdp = await ctx.newCDPSession(page);
  // time the thread really had, whatever else the machine is doing
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const script = async () => { const { metrics } = await cdp.send('Performance.getMetrics'); return metrics.find((m) => m.name === 'ThreadTime').value * 1000; };
  await page.goto(`${base}/?test=1&q=${q}&aa=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 600000 });
  for (const id of LEVELS) {
    await page.evaluate(async (l) => { await window.__scope.load(l); }, id);
    const views = [{ name: 'spawn' }, ...(VIEWS[id] ?? [])].filter((v) => !ONLY.length || ONLY.includes(v.name));
    for (const [w, h] of SIZES) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
      for (const v of views) {
        const row = await page.evaluate(async ({ v, time }) => {
          const g = window.__scopeDev.game;
          const api = window.__scope;
          if (v.pos) {
            const aim = () => { api.teleport([v.pos[0] + 0.013, v.pos[1], v.pos[2] + 0.017], v.yaw ?? 0, v.pitch ?? 0); if (v.target) api.lookAt(v.target); };
            aim(); api.step(1); aim();
          }
          const gl = g.renderer.getContext();
          // the frames of play, not the converged ones of a screenshot
          g.testMode = false; g.mode = 'playing'; g.running = false;
          for (let i = 0; i < 4; i++) g.renderFrame(1 / 60);
          const passes = window.__frame.record(gl, () => g.renderFrame(1 / 60), time);
          const info = g.renderDebug();

          // overdraw: additive white with the depth test as in the real pass
          const pipe = g.pipeline;
          let over = null;
          if (pipe) {
            // three's classes and constants, taken from what the game has made with them
            const T = {
              WebGLRenderTarget: pipe.main.constructor, MeshBasicMaterial: pipe.hook.material.constructor, Color: g.renderer.getClearColor(new g.scene.background.constructor()).constructor,
              HalfFloatType: 1016, CustomBlending: 5, OneFactor: 201, AddEquation: 100,
              DataUtils: { fromHalfFloat: (v) => { const e = (v >> 10) & 31, f = v & 1023; return e === 0 ? (f / 1024) * 2 ** -14 : e === 31 ? 65504 : (1 + f / 1024) * 2 ** (e - 15); } },
            };
            const W = 480, H = Math.round(480 * gl.drawingBufferHeight / gl.drawingBufferWidth);
            const rt = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, depthBuffer: true });
            const mat = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
            mat.blending = T.CustomBlending; mat.blendSrc = T.OneFactor; mat.blendDst = T.OneFactor; mat.blendEquation = T.AddEquation;
            const hidden = [];
            const opaque = [], clear = [];
            g.scene.traverse((o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!m || !o.visible) return; if (o.name.startsWith('sc:')) { hidden.push(o); return; } (m.transparent ? clear : opaque).push(o); });
            for (const o of hidden) o.visible = false;
            const r = g.renderer, bg = g.scene.background; g.scene.background = null;
            const draw = () => (g.seen ? g.seen(() => r.render(g.scene, g.camera)) : r.render(g.scene, g.camera));
            const mean = () => { const b = new Uint16Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, b); let s = 0; for (let i = 0; i < b.length; i += 4) s += T.DataUtils.fromHalfFloat(b[i]); return s / (W * H); };
            const layers = (list) => { const m = list.map((o) => o.visible); for (const o of list) o.visible = false; return () => list.forEach((o, i) => { o.visible = m[i]; }); };
            const cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha(); r.setClearColor(0, 0);
            const ov = g.scene.overrideMaterial;
            r.setRenderTarget(rt);
            let back = layers(clear);
            g.scene.overrideMaterial = mat;
            r.autoClear = true; draw();
            const opaqueLayers = mean();
            back();
            // transparent ones over the depth of the opaque ones
            back = layers(opaque.filter((o) => !o.children.length));
            const masks = opaque.filter((o) => o.children.length).map((o) => [o, o.layers.mask]); for (const [o] of masks) o.layers.mask = 0;
            mat.depthWrite = false; r.autoClear = false; r.clear(true, false, false); draw();
            const clearLayers = mean();
            for (const [o, m] of masks) o.layers.mask = m;
            back(); r.autoClear = true; g.scene.overrideMaterial = ov; g.scene.background = bg; r.setClearColor(cc, ca); r.setRenderTarget(null);
            for (const o of hidden) o.visible = true;
            rt.dispose(); mat.dispose();
            over = { opaque: Math.round(opaqueLayers * 100) / 100, transparent: Math.round(clearLayers * 100) / 100 };
          }
          return { passes, info, over };
        }, { v, time: !has('--notime') });
        const o = { q, level: id, view: v.name, size: `${w}x${h}`, ...row };
        // names: a pass is called after its shader; the two halves of the scene are told apart by what they surround
        let lit = false;
        for (const p of o.passes) {
          const n = Object.keys(p.progs);
          p.name = n.length === 1 && /^(sc|title|mb|ext):|Tiles|sunC/.test(n[0]) ? n[0] : n.length ? (lit ? 'transparent' : 'opaque') : 'clear';
          if (n.includes('sc:lighting')) { lit = true; p.name = 'transparent'; }
          if (n.length === 2 && n.includes('sc:volumetricApply')) p.name = 'sc:volumetricApply';
        }
        const pipe = o.info.pipeline;
        console.log(`\n${q} ${id} ${v.name} ${w}x${h}@${DPR} internal ${pipe?.width}x${pipe?.height} out ${pipe?.output} targets ${pipe?.targetsMB} MB  overdraw ${JSON.stringify(o.over)}`);
        const t = { draws: 0, tris: 0, uniforms: 0, textures: 0, state: 0, ms: 0, upload: 0 };
        for (const p of o.passes) {
          for (const k of Object.keys(t)) t[k] += p[k];
          console.log(`  ${p.name.padEnd(24)} ${`${p.w}x${p.h}`.padEnd(10)} draws ${String(p.draws).padStart(4)}${p.ranges ? ` (+${p.ranges} ranges)` : ''} tris ${String(Math.round(p.tris)).padStart(8)} uniforms ${String(p.uniforms).padStart(5)} (${(p.uniformBytes / 1024).toFixed(1)}K) tex ${String(p.textures).padStart(4)} state ${String(p.state).padStart(4)} prog ${String(p.programs).padStart(3)} up ${(p.upload / 1024).toFixed(1)}K  ${r1(p.ms)} ms`);
        }
        console.log(`  ${'TOTAL'.padEnd(35)} draws ${t.draws} tris ${Math.round(t.tris)} uniforms ${t.uniforms} tex ${t.textures} state ${t.state} upload ${(t.upload / 1024).toFixed(1)}K  ${r1(t.ms)} ms`);
        o.total = t;
        all.push(o);
        if (has('--md')) {
          const by = new Map();
          // the lighting composite is the first draw into the target of the transparents: a row of its own
          const rows = o.passes.flatMap((p) => (p.progs?.['sc:lighting'] ? [{ ...p, name: 'sc:lighting', draws: 1 }, p] : [p]));
          for (const p of rows) { if (!PASSES[p.name] || !p.draws) continue; const e = by.get(p.name) ?? { mp: 0, draws: 0, sizes: new Set() }; e.mp += (p.w * p.h) / 1e6; e.draws += p.draws; e.sizes.add(`${p.w}×${p.h}`); by.set(p.name, e); }
          let F = 0, R = 0, Wr = 0, Al = 0;
          console.log(`\n| pass | does | size | target | fetches / px | MP | M fetches | MB read | MB written | G ALU |\n|---|---|---|---|---|---|---|---|---|---|`);
          for (const [n, e] of by) {
            const c = PASSES[n];
            const k = c.overdraw ? o.over?.[c.overdraw] ?? 1 : 1;
            const mp = e.mp * k;
            const f = mp * c.f, rd = mp * c.read, wr = mp * c.write, al = (mp * c.alu) / 1000;
            F += f; R += rd; Wr += wr; Al += al;
            console.log(`| ${n.replace('sc:', '')} | ${c.what} | ${e.sizes.size > 2 ? `${[...e.sizes][0]} …` : [...e.sizes].join(', ')} | ${c.fmt} | ${c.fetch} | ${mp.toFixed(2)} | ${f.toFixed(1)} | ${rd.toFixed(0)} | ${wr.toFixed(0)} | ${al.toFixed(2)} |`);
          }
          console.log(`| **sum** | | | | | | **${F.toFixed(0)}** | **${R.toFixed(0)}** | **${Wr.toFixed(0)}** | **${Al.toFixed(1)}** |`);
        }
      }
    }
    if (!has('--nocpu')) {
      // the main thread alone
      const v = views[views.length - 1];
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
      await page.evaluate(() => { const g = window.__scopeDev.game; for (let i = 0; i < 30; i++) g.renderFrame(1 / 60); window.__frame.mute(); });
      const loop = () => {
        const g = window.__scopeDev.game;
        for (let i = 0; i < 300; i++) { g.debugLook(g.runtime.player.yaw + 0.007, g.runtime.player.pitch); g.stepOnce(null); g.renderFrame(1 / 60); }
      };
      await page.evaluate(loop);
      let cpu = Infinity;
      for (let k = 0; k < 3; k++) { const a = await script(); await page.evaluate(loop); cpu = Math.min(cpu, (await script() - a) / 300); }
      await cdp.send('HeapProfiler.enable');
      await cdp.send('Profiler.start');
      const ms = await page.evaluate(() => {
        const g = window.__scopeDev.game;
        let yaw = 0;
        const times = [];
        for (let i = 0; i < 300; i++) {
          yaw += 0.4; // look around: visibility, levels of detail and uniforms change like in play
          window.__scopeDev.game.debugLook((g.runtime.player.yaw) + 0.007, g.runtime.player.pitch);
          const t = performance.now(); g.stepOnce(null); g.renderFrame(1 / 60); times.push(performance.now() - t);
        }
        times.sort((a, b) => a - b);
        return { median: times[150], p95: times[285] };
      });
      const { profile } = await cdp.send('Profiler.stop');
      const self = new Map();
      const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((s, i) => { const f = byId.get(s).callFrame; const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('-')[0]}:${f.lineNumber + 1}:${f.columnNumber}`; self.set(k, (self.get(k) ?? 0) + dt[i]); });
      const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, us]) => [k, r1(us / 300) / 1000]);
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      await page.evaluate(() => { const g = window.__scopeDev.game; for (let i = 0; i < 300; i++) { g.stepOnce(null); g.renderFrame(1 / 60); } });
      const { profile: heap } = await cdp.send('HeapProfiler.stopSampling');
      const alloc = new Map();
      let bytes = 0;
      const walk = (n) => { const s = n.selfSize; if (s) { bytes += s; const f = n.callFrame; const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('-')[0]}:${f.lineNumber + 1}:${f.columnNumber}`; alloc.set(k, (alloc.get(k) ?? 0) + s); } n.children.forEach(walk); };
      walk(heap.head);
      await page.evaluate(() => window.__frame.restore());
      const topA = [...alloc].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, b]) => [k, Math.round(b / 300)]);
      console.log(`\n${q} ${id} main thread (view ${v.name}): ${cpu.toFixed(2)} ms of its own time per frame (profiled: median ${ms.median.toFixed(2)} ms, p95 ${ms.p95.toFixed(2)} ms), ${Math.round(bytes / 300)} bytes allocated per frame`);
      for (const [k, us] of top) console.log(`   ${us.toFixed(3)} ms  ${k}`);
      for (const [k, b] of topA) console.log(`   ${b} B  ${k}`);
      all.push({ q, level: id, own: cpu, cpu: ms, top, bytesPerFrame: Math.round(bytes / 300), topA });
    }
    await page.evaluate(() => { const g = window.__scopeDev.game; g.testMode = true; });
  }
  await ctx.close();
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(all, null, 1));
await browser.close();
server.kill();
process.exit(0);
