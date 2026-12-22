#!/usr/bin/env node
/** The render of doors.py as src/ui/doors.webp (a touch more contrast, less orange): node scripts/ui/doors.mjs RENDER.png */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, chromium, webp, write } from './lib.mjs';

const png = fs.readFileSync(process.argv[2]);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.setContent(`<style>body{margin:0}img{display:block;filter:contrast(1.16) saturate(0.93)}</style><img src="data:image/png;base64,${png.toString('base64')}">`);
await page.waitForFunction(() => document.images[0].complete);
write(path.join(ROOT, 'src/ui/doors.webp'), await webp(browser, await page.screenshot(), [1920, 1080], 130 * 1024));
await browser.close();
