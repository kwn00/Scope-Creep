/** Shared by the picture scripts: a private preview server, a browser, the game in test mode, PNG → WebP. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
export const flag = (n) => args.includes(n);
export const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const req = createRequire(import.meta.url);
export const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

/** Serve a finished build. Returns { base, stop }. */
export async function serve(dist) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', path.resolve(dist), '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
  const stop = () => { try { server.kill(); } catch { /* gone */ } };
  process.on('exit', stop);
  for (let i = 0; i < 200; i++) {
    try { if ((await fetch(base + '/')).ok) return { base, stop }; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('vite preview did not start');
}

export const launch = () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** The game in test mode, nothing on screen but the canvas. */
export async function gamePage(browser, base, { w, h, aa = 8, q = 'high' }) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => console.error('page error:', String(e)));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text().slice(0, 300)); });
  await page.goto(`${base}/?test=1&q=${q}&aa=${aa}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scope?.ready === true, null, { timeout: 300000 });
  await page.addStyleTag({ content: 'body *:not(canvas){visibility:hidden !important} canvas{visibility:visible !important}' });
  return page;
}

/**
 * Encode a PNG as WebP at `size` [w, h], as good as `maxBytes` allows. Uses the browser's encoder: no extra packages.
 * `crop` (0‥1 of the source): x, y, w, h.
 */
export async function webp(browser, png, size, maxBytes, crop = [0, 0, 1, 1], type = 'image/webp') {
  const page = await browser.newPage();
  await page.setContent('<canvas></canvas>');
  const b64 = await page.evaluate(async ([src, [w, h], max, [cx, cy, cw, ch], type]) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.querySelector('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, cx * img.width, cy * img.height, cw * img.width, ch * img.height, 0, 0, w, h);
    let lo = 0.3, hi = 0.92, best = null;
    for (let i = 0; i < 7; i++) {
      const q = (lo + hi) / 2;
      const b = await new Promise((r) => c.toBlob(r, type, q));
      if (b.size <= max) { best = b; lo = q; } else hi = q;
    }
    best ??= await new Promise((r) => c.toBlob(r, type, 0.3));
    const a = new Uint8Array(await best.arrayBuffer());
    let s = '';
    for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
    return btoa(s);
  }, [`data:image/png;base64,${png.toString('base64')}`, size, maxBytes, crop, type]);
  await page.close();
  return Buffer.from(b64, 'base64');
}

export function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log(`${path.relative(ROOT, file)}  ${(data.length / 1024).toFixed(0)} KB`);
}
