#!/usr/bin/env node
/**
 * Dumps the printed and the screen atlas (drawn by src/art/decor/atlas.ts on a canvas) to
 * node_modules/.cache/decor/atlas-print.png and atlas-screen.png, so that the turntable (render.py) shows real
 * labels, books and screens. Run again after changing atlas.ts.
 *
 *   node tools/blender/atlas.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'node_modules/.cache/decor');
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return req('/opt/node-tools/node_modules/playwright'); } })();

const b = await rolldown({ input: path.join(ROOT, 'src/art/decor/atlas.ts'), platform: 'browser', logLevel: 'silent', transform: { define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' } } });
const { output } = await b.generate({ format: 'iife', name: 'A' });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<canvas></canvas>');
  await page.addScriptTag({ content: output[0].code });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, fn] of [['print', 'printTexture'], ['screen', 'screenTexture']]) {
    const url = await page.evaluate((f) => globalThis.A?.[f]?.()?.image?.toDataURL?.('image/png') ?? eval(`A.${f}().image.toDataURL('image/png')`), fn);
    const f = path.join(OUT, `atlas-${name}.png`);
    fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${path.relative(ROOT, f)}  ${(fs.statSync(f).size / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
}
