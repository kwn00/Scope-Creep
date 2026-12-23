#!/usr/bin/env node
/**
 * Moments probe: plays short scenes of the game through the test API and saves each one as a contact sheet of
 * consecutive frames, so that motion can be judged from pictures (scripts/gfx/shots.mjs judges places).
 *
 *   scripts/gfx/slot.sh node scripts/gfx/moments.mjs --dist <dir> --out <dir> [--scenes grow,land] [--q high,low]
 *        [--w 800 --h 450] [--aa 3] [--cols 3] [--frames] [--cost] [--list]
 *
 * A scene plays the level's own scripted solution up to a step (`from`), then its timeline: simulation, world effects
 * (src/ui/world) and elements all advance by the same time between two pictures, as they do in play. Every picture
 * carries its time. `--frames` also writes the single frames, `--cost` counts draw calls with and without the effects.
 * About 1 s per picture (SwiftShader) plus 20 s per level: let it use one of the machine's job slots.
 *
 * Build first: `npx vite build --outDir <dir> --emptyOutDir`.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DIST = path.resolve(opt('--dist', path.join(ROOT, 'dist')));
const OUT = path.resolve(opt('--out', path.join(ROOT, 'e2e-artifacts/moments')));
const QS = opt('--q', 'high').split(',');
const W = Number(opt('--w', '800'));
const H = Number(opt('--h', '450'));
const AA = Math.max(1, Number(opt('--aa', '3')));
const COLS = Number(opt('--cols', '3'));
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();

/**
 * from: the first step of the solution that is NOT played (`nth`: the nth step that matches).
 * setup: more steps before the first picture. at: { picture index: steps }, played right before that picture.
 * every: simulation steps (1/60 s) between two pictures, a number or a list. pan: look from one target to another
 * over the given pictures, frame by frame. rest: steps to wait before `setup` (default 60). fov: a longer lens.
 * from another place: cam { eye, target } takes the picture from there while the player stays where he is.
 */
const PLATE_VIEW = { op: 'teleport', pos: [1.5, 0, -7.7], yaw: 0, pitch: 40 };
const PLATE_CAM = { eye: [2.2, 3.7, -8.3], target: [5.3, 0.3, -10.7] };
const SCENES = [
  {
    id: 'aim', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: [1, 3, 3, 6, 10], shots: 6,
    setup: [{ op: 'look', yaw: 60, pitch: -10 }, { op: 'wait', steps: 6 }], at: { 1: [{ op: 'aimAt', prop: 'crate' }] },
  },
  {
    id: 'grow', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: [7, 7, 7, 7, 7, 7, 7, 7, 7, 20, 40], shots: 12,
    setup: [{ op: 'grab' }], pan: { from: 0, to: 9, targets: ['now', [-0.5, 0, -8.0], [3.6, 0.2, -10.2], [7.0, 2.05, -11.4]] },
  },
  {
    id: 'shrink', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: 7, shots: 9,
    setup: [{ op: 'look', yaw: 0, pitch: -14 }, { op: 'aimAt', prop: 'crate' }, { op: 'grab' }, { op: 'lookAt', target: [-1.6, 0.3, -9] }, { op: 'wait', steps: 20 }], pan: { from: 0, to: 5, targets: ['now', [-2.62, 0, -4.62]] }, at: { 6: [{ op: 'drop' }] },
  },
  {
    id: 'refuse', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: [4, 3, 3, 3, 4, 6, 8, 10], shots: 9,
    setup: [{ op: 'grab' }, { op: 'teleport', pos: [6.66, 0, -6.2], yaw: -90, pitch: 0 }, { op: 'wait', steps: 8 }], at: { 1: [{ op: 'drop' }] },
  },
  {
    id: 'release', level: 'sc-101', from: { op: 'drop', nth: 2 }, every: [2, 2, 3, 3, 3, 3, 4, 4, 6, 8, 12], shots: 12, at: { 1: [{ op: 'drop' }] },
  },
  {
    id: 'plate', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: [6, 6, 4, 4, 4, 4, 4, 4, 6, 6, 10], shots: 12,
    setup: [{ op: 'place', prop: 'crate', pos: [5.5, 1.75, -10.6], scale: 2.85 }, PLATE_VIEW], cam: PLATE_CAM,
  },
  {
    id: 'plate-wrong', level: 'sc-101', from: { op: 'grab', expect: 'crate' }, every: [8, 6, 6, 6, 6, 6, 6, 8, 10, 14, 14], shots: 12,
    setup: [{ op: 'place', prop: 'crate', pos: [5.5, 1.3, -10.6], scale: 2.1 }, PLATE_VIEW], cam: PLATE_CAM,
  },
  {
    id: 'door', level: 'sc-101', from: { op: 'drop', nth: 1 }, every: [15, 4, 4, 5, 5, 5, 6, 6, 8, 12, 20], shots: 12, fov: 46,
    setup: [{ op: 'drop' }, { op: 'teleport', pos: [0.6, 0, 3.6], target: 'door:0' }],
  },
  {
    id: 'door-light', level: 'sc-101', from: { op: 'drop', nth: 2 }, every: [36, 4, 4, 5, 5, 5, 6, 10], shots: 9, cam: 'spill:1', setup: [{ op: 'drop' }],
  },
  {
    id: 'huge', level: 'sc-110', from: { op: 'drop', nth: 1 }, every: [3, 4, 4, 4, 4, 4, 5, 6, 8, 12, 20], shots: 12, at: { 1: [{ op: 'drop' }] },
  },
  {
    id: 'huge-fall', level: 'sc-110', from: { op: 'drop', nth: 1 }, every: [8, 8, 4, 3, 3, 4, 4, 6, 8, 12, 20], shots: 12,
    setup: [{ op: 'drop' }, { op: 'tick', steps: 60 }, { op: 'place', prop: 'crate', pos: [-0.6, 3.5, -5.2], scale: 8 }, { op: 'teleport', pos: [4.6, 0, -0.9], target: [-0.4, 1.7, -5.4] }],
  },
  {
    id: 'tiny', level: 'sc-101', from: { op: 'drop', nth: 1 }, every: [3, 3, 3, 3, 4, 5, 6, 10], shots: 9, fov: 50,
    setup: [{ op: 'drop' }, { op: 'wait', steps: 10 }, { op: 'place', prop: 'crate', pos: [-2.2, 0.75, -5.0], scale: 0.35 }, { op: 'teleport', pos: [-2.6, 0, -4.2], target: [-2.2, 0.1, -5.0] }],
  },
  {
    id: 'beam', level: 'sc-106', from: { op: 'grab', expect: 'cabinet' }, every: [4, 3, 3, 4, 6, 6, 6, 8, 10, 14, 20], shots: 12,
    setup: [{ op: 'grab' }, { op: 'rotate', steps: -6 }, { op: 'teleport', pos: [6.3, 0, -11.0], yaw: 0, pitch: -14 }], pan: { from: 0, to: 4, targets: ['now', [6.3, 2.6, -18]] }, at: { 7: [{ op: 'drop' }] },
  },
  {
    id: 'beam-close', level: 'sc-106', from: { op: 'grab', expect: 'bag' }, every: [6, 2, 3, 3, 4, 6, 10, 20, 2, 3, 6], shots: 12, fov: 44,
    setup: [{ op: 'teleport', pos: [-1.5, 0, -1.9], target: [-0.02, 1.0, -3.3] }],
    at: { 2: [{ op: 'place', prop: 'bag', pos: [0.52, 0.64, -3.3], scale: 2.3 }], 9: [{ op: 'place', prop: 'bag', pos: [-4, 0.5, -12], scale: 0.3 }] },
  },
  {
    id: 'barrier', level: 'sc-107', from: { op: 'walkTo', nth: 2 }, every: [6, 5, 3, 3, 4, 4, 5, 6, 8, 12, 20], shots: 12,
    setup: [{ op: 'look', yaw: 180, pitch: -6 }], walk: { from: 0, to: 2, forward: 1 }, at: { 3: [{ op: 'aimAt', prop: 'crate' }] },
  },
  {
    id: 'barrier-hit', level: 'sc-107', from: { op: 'grab', expect: 'crate', nth: 2 }, every: [5, 4, 4, 4, 4, 4, 6, 8, 12], shots: 9,
    setup: [{ op: 'place', prop: 'crate', pos: [0.4, 1.4, -6.2], scale: 1, vel: [0, 0.4, 5.5] }, { op: 'teleport', pos: [-1.2, 0, -7.6], target: [0.4, 1.2, -5.0] }],
  },
  {
    id: 'illusion', level: 'sc-108', from: { op: 'lookAt', nth: 1 }, every: [6, 9, 3, 3, 4, 4, 4, 4, 4, 3, 3, 4, 8, 16], shots: 15, fov: 30,
    setup: [{ op: 'look', yaw: 60, pitch: -8 }, { op: 'wait', steps: 2 }], at: { 1: [{ op: 'play', steps: 1 }] },
  },
  {
    id: 'illusion-side', level: 'sc-108', from: { op: 'wait', nth: 1 }, every: [3, 3, 3, 3, 3, 3, 3, 3, 3, 6, 12], shots: 12, fov: 46, cam: 'illusion', rest: 0,
  },
  {
    id: 'lift', level: 'sc-101', from: { op: 'end', back: 4 }, every: [10, 10, 10, 10, 12, 14, 16, 18, 20, 16, 14, 12, 12, 10, 10, 8, 8, 8, 8, 8], shots: 21, exit: true, rest: 0,
  },
  {
    id: 'start', level: 'sc-101', from: { op: 'shot', nth: 1 }, every: [10, 6, 6, 6, 6, 6, 8, 12], shots: 9, begin: true, rest: 0,
  },
  {
    id: 'start-beam', level: 'sc-110', from: { op: 'shot', nth: 1 }, every: [10, 6, 6, 6, 6, 6, 8, 12], shots: 9, begin: true, rest: 0,
  },
];

if (args.includes('--list')) {
  for (const s of SCENES) console.log(s.id.padEnd(14), s.level);
  process.exit(0);
}
const WANT = opt('--scenes', SCENES.map((s) => s.id).join(',')).split(',');

function freePort() {
  return new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
async function waitHttp(url) { for (let i = 0; i < 200; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('no server'); }

/** Installed in the page. */
function install() {
  const api = window.__scope, dev = window.__scopeDev;
  const { game, fx } = dev;
  const DT = 1 / 60;
  const D = 180 / Math.PI;
  const P = {};
  window.__m = P;

  /** Effects as in play, but driven from here. */
  P.fx = (on) => {
    if (fx.manual) { fx.manual(on); return; }
    // before the effects had a manual mode: do what play() does, without its own clock
    fx.on = on;
    if (on) game.scene.add(fx.outline.object, fx.puffs.points);
    else { fx.outline.object.removeFromParent(); fx.puffs.points.removeFromParent(); }
  };
  /** Builds from before the effects were part of the game's frame. */
  P.advance = (dt) => { if (!fx.manual) fx.frame(dt); };
  /** Everything that has a clock moves on by n steps, in frames of 1/60 s. */
  P.tick = (n, input) => {
    for (let i = 0; i < n; i++) {
      game.stepOnce(input ?? { forward: 0, right: 0, jump: false });
      game.renderClock += DT;
      // poses, elements and effects without drawing: a picture is only made where one is wanted
      const draw = game.draw;
      game.draw = () => {};
      try { P.advance(DT); game.renderFrame(DT, 1); } finally { delete game.draw; if (game.draw !== draw) game.draw = draw; }
    }
  };
  // a step of no length: zero would mean "a still picture", which shows where everything ends up
  P.draw = () => {
    let cam = P.sc?.cam;
    if (typeof cam === 'string' && cam.startsWith('spill:')) {
      // from the darker side of a door, a few steps away
      const m = fx.spill.list[Number(cam.slice(6))].mesh, z = Math.sign(m.geometry.attributes.position.getZ(2));
      const at = (x, y, d) => { const v = m.position.clone().set(x, y, d * z); return m.localToWorld(v).toArray(); };
      cam = { eye: at(1.5, 1.75, 4.6), target: at(-0.1, 0.55, 0.6) };
    }
    if (cam === 'illusion') {
      const r = game.level.elements.find((e) => e.type === 'illusion').reward.pos;
      cam = { eye: [r[0] + 2.4, r[1] + 1, r[2] + 3.4], target: r };
    }
    const player = game.runtime.player;
    const eye = player.eye;
    if (cam) {
      // only the camera asks with an interpolation factor: elements still see the player where he is
      const d = cam.target.map((v, i) => v - cam.eye[i]), look = [player.yaw, player.pitch];
      player.eye = function (out, alpha) { return alpha === undefined ? eye.call(this, out) : out.set(...cam.eye); };
      player.setLook(Math.atan2(-d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2])));
      try { game.renderFrame(1e-6, 1); } finally { player.eye = eye; player.setLook(...look); }
    } else game.renderFrame(1e-6, 1);
  };

  const prop = (id) => game.runtime.props.get(id);
  const target = (t) => {
    if (typeof t === 'string' && t.startsWith('door:')) {
      const d = game.runtime.doors[Number(t.slice(5))].def;
      return [d.pos[0], d.pos[1] + d.height * 0.52, d.pos[2]];
    }
    return t;
  };
  P.op = (s) => {
    switch (s.op) {
      case 'walkTo': {
        const tol = s.tol ?? 0.35;
        let best = Infinity, since = 0;
        for (let i = 0; i < (s.maxSteps ?? 900); i++) {
          const p = api.state().player;
          const dx = s.to[0] - p.pos[0], dz = s.to[1] - p.pos[2], d = Math.hypot(dx, dz);
          if (d <= tol) return;
          api.look(Math.atan2(-dx, -dz) * D, p.pitch);
          if (d < best - 0.01) { best = d; since = 0; } else since++;
          const jump = !!s.jump && since > 10 && p.grounded;
          if (jump) since = 0;
          api.move({ forward: Math.min(1, Math.max(0.12, d / 0.9)), jump }, 1);
          if (api.state().complete) return;
        }
        throw new Error('walkTo timed out ' + JSON.stringify(s.to));
      }
      case 'move': api.move({ forward: s.forward ?? 0, right: s.right ?? 0, jump: !!s.jump }, s.steps); return;
      case 'look': api.look(s.yaw, s.pitch); return;
      case 'lookAt': api.lookAt(target(s.target)); return;
      case 'aimAt': { const c = prop(s.prop).curPos; api.lookAt([c.x, c.y, c.z]); return; }
      case 'grab': if (!api.grab()) throw new Error('grab failed'); return;
      case 'drop': api.drop(); return;
      case 'rotate': api.rotateHeld(s.steps); return;
      case 'wait': api.step(s.steps); return;
      case 'tick': P.tick(s.steps); return; // like wait, with everything that is drawn
      case 'teleport': api.teleport(s.pos, s.yaw ?? 0, s.pitch ?? 0); api.step(1); api.teleport(s.pos, s.yaw ?? 0, s.pitch ?? 0); if (s.target) api.lookAt(target(s.target)); return;
      case 'place': {
        const p = prop(s.prop);
        game.runtime.props.place(p, s.pos, p.mesh.quaternion.clone().identity(), s.scale ?? p.scale);
        if (s.vel) p.body.setLinvel({ x: s.vel[0], y: s.vel[1], z: s.vel[2] }, true);
        return;
      }
      default: return; // shot, expect
    }
  };

  /** Load the level and play its solution up to the scene. */
  P.prepare = async (sc) => {
    P.fx(false);
    await api.load(sc.level);
    const steps = window.__scopeSolutions[sc.level];
    let n = steps.length - (sc.from.back ?? 0);
    if (sc.from.op !== 'end') {
      let k = sc.from.nth ?? 1;
      n = steps.findIndex((s) => s.op === sc.from.op && (sc.from.expect === undefined || s.expect === sc.from.expect) && --k === 0);
      if (n < 0) throw new Error('no such step in the solution');
    }
    for (let i = 0; i < n; i++) P.op(steps[i]);
    P.next = steps.slice(n);
    P.fx(true);
    P.tick(sc.rest ?? 60); // whatever the solution stirred up settles
    for (const s of sc.setup ?? []) P.op(s);
    game.camera.fov = sc.fov ?? 75;
    game.camera.updateProjectionMatrix();
    if (sc.begin && fx.arrive) fx.arrive();
    game.renderClock = 20;
    P.sc = sc;
    P.i = 0;
    P.t = 0;
    P.path = null;
    P.advance(0);
    game.draw = () => {};
    try { game.renderFrame(1e-6, 1); } finally { delete game.draw; }
  };

  const ease = (x) => x * x * (3 - 2 * x);
  /** Advance to picture i of the scene; returns its time in ms. */
  P.shot = (i) => {
    const sc = P.sc;
    const n = i === 0 ? 0 : Array.isArray(sc.every) ? sc.every[Math.min(i - 1, sc.every.length - 1)] : sc.every;
    for (const s of sc.at?.[i] ?? []) if (s.op !== 'play') P.op(s); else P.op(P.next.shift());
    for (let k = 0; k < n; k++) {
      if (sc.pan && i > sc.pan.from && i <= sc.pan.to) {
        P.path ??= sc.pan.targets.map((t) => {
          if (t === 'now') { const p = api.state().player; return [p.yaw, p.pitch]; }
          const e = api.state().player.eye;
          const dx = t[0] - e[0], dy = t[1] - e[1], dz = t[2] - e[2];
          return [Math.atan2(-dx, -dz) * D, Math.atan2(dy, Math.hypot(dx, dz)) * D];
        });
        const f = ((i - 1 - sc.pan.from) + (k + 1) / n) / (sc.pan.to - sc.pan.from) * (P.path.length - 1);
        const a = Math.min(P.path.length - 2, Math.floor(f)), u = ease(Math.min(1, f - a));
        const [y0, p0] = P.path[a], [y1, p1] = P.path[a + 1];
        const dy = ((y1 - y0 + 540) % 360) - 180;
        api.look(y0 + dy * u, p0 + (p1 - p0) * u);
      }
      let input = null;
      if (sc.walk && i > sc.walk.from && i <= sc.walk.to) input = { forward: sc.walk.forward, right: 0, jump: false };
      if (sc.exit && !game.complete) {
        const p = api.state().player;
        while (P.next.length > 1 && (P.next[0].op !== 'walkTo' || Math.hypot(P.next[0].to[0] - p.pos[0], P.next[0].to[1] - p.pos[2]) < 0.35)) P.next.shift();
        const w = P.next[0];
        if (w?.op === 'walkTo') { const dx = w.to[0] - p.pos[0], dz = w.to[1] - p.pos[2]; api.look(Math.atan2(-dx, -dz) * D, p.pitch); }
        input = { forward: 1, right: 0, jump: false };
      } else if (sc.exit) {
        // in the car: turn round to the closing doors, as the shot behind the results starts from there
        const p = api.state().player;
        P.turn ??= p.yaw;
        P.turned = Math.min(1, (P.turned ?? 0) + 1 / 34);
        api.look(P.turn + 180 * ease(P.turned), 2);
      }
      P.tick(1, input);
      P.t += 1000 / 60;
    }
    P.draw();
    return P.t;
  };
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', DIST, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch {} });
await waitHttp(base + '/');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let page = null;
async function open(q) {
  await page?.close().catch(() => {});
  page = await browser.newPage({ viewport: { width: W, height: H }, reducedMotion: args.includes('--still') ? 'reduce' : 'no-preference' });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e?.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  await page.goto(`${base}/?test=1&q=${q}&aa=${AA}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope && window.__scope.ready === true, null, { timeout: 300000 });
  await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
  await page.evaluate(install);
}
fs.mkdirSync(OUT, { recursive: true });

/** Draw calls of the picture as it is now, with or without the effects. */
const calls = (fx) => page.evaluate((on) => {
  const g = window.__scopeDev.game, r = g.renderer;
  const hidden = [];
  const decorate = g.decorate;
  if (!on) {
    g.decorate = null; // or they would show themselves again
    g.scene.traverse((o) => { if ((o.name.startsWith('fx:') || o.name === 'outline:object') && o.visible) { hidden.push(o); o.visible = false; } });
  }
  r.info.autoReset = false; r.info.reset();
  g.renderFrame(1e-6, 1);
  const n = r.info.render.calls;
  r.info.autoReset = true;
  for (const o of hidden) o.visible = true;
  g.decorate = decorate;
  return n;
}, fx);

for (const q of QS) {
  await open(q);
  const todo = SCENES.filter((s) => WANT.includes(s.id)).map((sc) => ({ sc, again: false }));
  for (let job = todo.shift(); job; job = todo.shift()) {
    const { sc } = job;
    const t0 = Date.now();
    const shots = [];
    let extra = [0, 0];
    try {
      await page.evaluate((s) => window.__m.prepare(s), sc);
      for (let i = 0; i < sc.shots; i++) {
        const t = await page.evaluate((k) => window.__m.shot(k), i);
        shots.push({ t, png: await page.screenshot({ timeout: 240000 }) });
        if (args.includes('--cost')) {
          const a = await calls(true), b = await calls(false);
          extra = [Math.max(extra[0], a - b), extra[1] + (a - b) / sc.shots];
        }
      }
    } catch (e) {
      if (/crash|closed/i.test(String(e)) && !job.again) { // the machine ran out of memory: a new page, once more
        console.log(`${q} ${sc.id}: page crashed, once more`);
        await open(q);
        todo.unshift({ sc, again: true });
        continue;
      }
      errors.push(`${sc.id}: ${String(e?.message ?? e)}`);
      console.log(`${q} ${sc.id}: FAILED ${String(e?.message ?? e).split('\n')[0]}`);
      if (!shots.length) continue;
    }
    if (args.includes('--spill')) console.log('   light through doors:', JSON.stringify(await page.evaluate(() => (window.__scopeDev.fx.spill?.list ?? []).map((s) => [s.door.id, s.worth, ...s.mat.uniforms.uGain.value.toArray().map((v) => Math.round(v * 100) / 100)]))));
    const imgs = shots.map((s, i) => `<figure><img src="data:image/png;base64,${s.png.toString('base64')}"><figcaption>${i + 1} · ${(s.t / 1000).toFixed(2)} s</figcaption></figure>`).join('');
    const sp = await browser.newPage({ viewport: { width: COLS * 640, height: 720 } });
    await sp.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(${COLS},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:5px;top:5px;font:600 13px sans-serif;color:#fff;background:#000a;padding:2px 6px}</style>${imgs}`);
    await sp.screenshot({ timeout: 240000, path: path.join(OUT, `${sc.id}-${q}.jpg`), type: 'jpeg', quality: 88, fullPage: true });
    await sp.close();
    if (args.includes('--frames')) shots.forEach((s, i) => fs.writeFileSync(path.join(OUT, `${sc.id}-${q}-${String(i + 1).padStart(2, '0')}.png`), s.png));
    console.log(`${q} ${sc.id}: ${shots.length} pictures, ${((Date.now() - t0) / 1000).toFixed(0)} s${args.includes('--cost') ? `, effects cost ${extra[1].toFixed(1)} draw calls on average, ${extra[0]} at most` : ''}`);
  }
}
if (errors.length) console.log(`errors / warnings: ${errors.length}\n  ${[...new Set(errors)].slice(0, 12).join('\n  ')}`);
await browser.close();
server.kill();
process.exit(errors.some((e) => e.startsWith('pageerror')) ? 1 : 0);
