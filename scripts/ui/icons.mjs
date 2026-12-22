#!/usr/bin/env node
/** public/apple-touch-icon.png (180 × 180) from public/favicon.svg, without the rounded corners (iOS cuts its own). */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, chromium, write } from './lib.mjs';

const svg = fs.readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8').replace(/ rx="\d+"/, '');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(`<style>body{margin:0}svg{display:block;width:180px;height:180px}</style>${svg}`);
write(path.join(ROOT, 'public/apple-touch-icon.png'), await page.screenshot());
await browser.close();
