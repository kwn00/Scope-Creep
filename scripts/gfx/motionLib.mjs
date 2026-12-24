/** Pictures, numbers and the page side of the stability probe (motion.mjs). */
import fs from 'node:fs';
import zlib from 'node:zlib';

/** Tile size (px). */
export const T = 40;

// ───────────────────────────── pictures ─────────────────────────────

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
/** RGB bytes, top row first → PNG. */
export function png(file, w, h, rgb) {
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}

// ───────────────────────────── numbers ─────────────────────────────

export const luma = (f) => { const n = f.length / 3, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = 0.2126 * f[i * 3] + 0.7152 * f[i * 3 + 1] + 0.0722 * f[i * 3 + 2]; return o; };
export function blur9(a, w, h) {
  const pass = (src, n, m, step, stride) => {
    const o = new Float32Array(src.length);
    for (let j = 0; j < m; j++) {
      let s = 0;
      const at = (i) => src[j * stride + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = -4; i <= 4; i++) s += at(i);
      for (let i = 0; i < n; i++) { o[j * stride + i * step] = s / 9; s += at(i + 5) - at(i - 4); }
    }
    return o;
  };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}
export const r2 = (x) => Math.round(x * 100) / 100;
export function spread(a) {
  const s = Float32Array.from(a, Math.abs).sort();
  const q = (p) => r2(s[Math.min(s.length - 1, Math.floor(p * s.length))]);
  return { mean: r2(s.reduce((x, y) => x + y, 0) / s.length), p99: q(0.99), p999: q(0.999) };
}
export const share = (a, t) => { let n = 0; for (const v of a) if (Math.abs(v) > t) n++; return Math.round((n / a.length) * 1e5) / 1e3; }; // %
/** How much of the reference's detail is in the picture: projection of its gradients. */
export function sharp(f, r, w, h) {
  let a = 0, b = 0;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    const rx = r[i + 1] - r[i], ry = r[i + w] - r[i];
    a += (f[i + 1] - f[i]) * rx + (f[i + w] - f[i]) * ry;
    b += rx * rx + ry * ry;
  }
  return Math.round((a / b) * 1000) / 1000;
}
export const minus = (a, b) => a.map((v, i) => v - b[i]);
/** Low and high frequencies of the error. */
export function errors(f, r, w, h) {
  const e = minus(f, r), lo = blur9(e, w, h);
  return { e, ghost: { ...spread(lo), over4: share(lo, 4) }, rough: spread(minus(e, lo)) };
}

// ───────────────────────────── in the page ─────────────────────────────

export function install() {
  const api = window.__scope, dev = window.__scopeDev, g = dev.game, gl = g.renderer.getContext();
  const M = (window.__motion = { twin: null });
  const grab = (M.grab = () => {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const a = new Uint8Array(w * h * 4), o = new Uint8Array(w * h * 3);
    g.renderer.setRenderTarget(null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
    for (let y = 0, k = 0; y < h; y++) for (let x = 0, i = (h - 1 - y) * w * 4; x < w; x++, i += 4) { o[k++] = a[i]; o[k++] = a[i + 1]; o[k++] = a[i + 2]; }
    let s = '';
    for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768));
    return btoa(s);
  });
  M.start = async (p, { scale, ref, grade }) => {
    if (M.level !== p.level) await api.load(p.level);
    // a path that moves things leaves the level changed
    M.level = p.hold || p.legs.some((l) => l.open) ? null : p.level;
    g.testMode = true;
    const cam = g.camera;
    cam.clearViewOffset();
    cam.fov = g.settings.fov; // the title scene has a lens of its own
    cam.updateProjectionMatrix();
    // a smaller window than 1280 × 720 shows the middle of the same part
    if (p.screen) cam.setViewOffset(p.screen[0], p.screen[1], p.at[0] + (1280 - innerWidth) / 2, p.at[1] + (720 - innerHeight) / 2, innerWidth, innerHeight);
    g.debugGrade({ grain: 0, ...grade });
    g.pipeline.setScale(scale);
    g.renderClock = 20; // everything animated (barriers, plates) is at the same point in every run, however long loading took
    // optional motion blur (settings): it takes its time step from the clock
    dev.fx.blur.enable(g.scene, !!p.blur);
    M.clock = p.blur ? performance.now() : null;
    M.yaw = p.yaw ?? 0; M.pitch = p.pitch ?? 0; M.t = p.title;
    if (p.title === undefined) {
      if (p.hold) {
        api.teleport(p.hold.from, 0, 0);
        api.step(5);
        api.lookAt(p.hold.at);
        if (!api.grab()) throw new Error(`cannot pick up: aim ${JSON.stringify(api.state().aim)}`);
      }
      api.teleport(p.pos, M.yaw, M.pitch);
      api.step(20);
      api.look(M.yaw, M.pitch);
    }
    M.count = 0;
    // the picture to compare with: same level, same moment, many sub-frames, no history
    M.twin?.dispose();
    const real = g.pipeline;
    const twin = (M.twin = new real.constructor(g.renderer, real.quality));
    twin.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);
    twin.setGrade({ ...g.rt.env.grade, grain: 0, ...grade });
    twin.samples = ref;
    const eye = { render() {}, configure() {}, dispose() {} };
    Object.defineProperty(eye, 'texture', { get: () => real.exposure.texture });
    Object.defineProperty(eye, 'target', { get: () => real.exposure.target });
    twin.exposure.dispose();
    twin.exposure = eye;
    twin.adapt = () => { for (let k = 0; k < 3; k++) twin.adapted[k] = real.adapted[k]; };
    real.reset = real.snapExposure = true;
    return { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, stats: real.stats(), errors: [] };
  };
  /** One frame of play. */
  M.step = (leg, want) => {
    const dt = 1 / 60;
    if (M.t !== undefined) {
      if (leg.time) M.t += dt * leg.time;
      dev.title.stage.apply(dev.title.poseAt(M.t));
    } else {
      M.yaw += (leg.yaw ?? 0) * dt; M.pitch += (leg.pitch ?? 0) * dt;
      api.look(M.yaw, M.pitch);
      api.move({ forward: leg.forward ?? 0, right: leg.right ?? 0 }, 1);
      if (leg.open) for (const d of g.rt.doors) if (d.def.requires.includes(leg.open)) d.latched = true;
    }
    g.renderClock += dt;
    if (M.count++ < 8) g.pipeline.snapExposure = true; // the eye has been here for a while
    g.testMode = false;
    if (M.clock !== null) {
      M.clock += 1000 * dt;
      performance.now = () => M.clock;
    }
    g.renderFrame(dt, 1);
    delete performance.now;
    g.testMode = true;
    return want ? grab() : null;
  };
  M.ref = () => {
    const real = g.pipeline;
    const t = M.twin.time;
    g.pipeline = M.twin;
    M.twin.time = t;
    try { g.renderFrame(0, 1); } finally { g.pipeline = real; }
    return grab();
  };
}

/** Rows of tiles: the frames, then the reference, enlarged. */
export function strip(file, w, h, frames, refs, tiles) {
  const Z = 5, G = 6, n = frames.length + 1;
  const W2 = n * (T * Z + G) + G * 2, H2 = tiles.length * (T * Z + G) + G;
  const o = new Uint8Array(W2 * H2 * 3).fill(20);
  tiles.forEach(([tx, ty], r) => [...frames, refs[refs.length - 1]].forEach((f, c) => {
    const ox = G + c * (T * Z + G) + (c === n - 1 ? G : 0), oy = G + r * (T * Z + G);
    for (let y = 0; y < T * Z; y++) for (let x = 0; x < T * Z; x++) {
      const s = (Math.min(h - 1, ty + Math.floor(y / Z)) * w + Math.min(w - 1, tx + Math.floor(x / Z))) * 3, d = ((oy + y) * W2 + ox + x) * 3;
      o[d] = f[s]; o[d + 1] = f[s + 1]; o[d + 2] = f[s + 2];
    }
  }));
  png(file, W2, H2, o);
}
/** The tiles with the largest sum, spread over the picture. */
export function worst(map, w, h, n) {
  const all = [];
  for (let y = 0; y + T <= h; y += T / 2) for (let x = 0; x + T <= w; x += T / 2) {
    let s = 0;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const v = map[(y + j) * w + x + i]; s += v * v; }
    all.push([x, y, s]);
  }
  all.sort((a, b) => b[2] - a[2]);
  const out = [];
  for (const t of all) {
    if (out.length === n) break;
    if (out.every((q) => Math.hypot(q[0] - t[0], q[1] - t[1]) > T * 2.2)) out.push(t);
  }
  return out.map(([x, y]) => [x, y]);
}
export function mapPicture(file, w, h, frame, map, gain) {
  const o = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const v = Math.min(255, map[i] * gain), b = 0.3 * (0.21 * frame[i * 3] + 0.72 * frame[i * 3 + 1] + 0.07 * frame[i * 3 + 2]);
    o[i * 3] = Math.min(255, b + v); o[i * 3 + 1] = Math.min(255, b + v * v / 400); o[i * 3 + 2] = b;
  }
  png(file, w, h, o);
}

