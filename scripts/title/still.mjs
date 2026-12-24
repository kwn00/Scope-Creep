#!/usr/bin/env node
/**
 * First frame of the title scene as a picture (shown before the live scene is ready, and instead of it on 'low'), and
 * the picture for link previews made from the same scene.
 *
 *   node scripts/title/still.mjs --dist <build> [--png dir]
 *
 *   src/title/still.webp        2240 × 960 (21:9: narrower windows crop the sides like the live camera does), ≤ 190 KB
 *   src/title/still-tall.webp   1200 × 2400, for windows below 17:10: they crop top and bottom, again like the live camera, ≤ 190 KB
 *   public/og.jpg          1200 × 630
 */
import path from 'node:path';
import { ROOT, gamePage, launch, opt, serve, webp, write } from '../ui/lib.mjs';

const { base, stop } = await serve(opt('--dist', path.join(ROOT, 'dist')));
const browser = await launch();
// one page for both sizes: the game is large, two of them side by side may not fit into memory
const page = await gamePage(browser, base, { w: 2240, h: 960, aa: 8 });
page.setDefaultTimeout(600000); // without a GPU one picture of this size takes minutes
await page.evaluate(() => window.__scope.load('sc-title'));
const shot = async (w, h, t) => {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForFunction((x) => window.__scopeDev.game.camera.aspect.toFixed(3) === x, (w / h).toFixed(3));
  await page.evaluate((time) => {
    const { title } = window.__scopeDev;
    title.stage.start(true);
    title.stage.apply(title.poseAt(time));
    window.__scope.render();
  }, t);
  return page.screenshot({ timeout: 600000 });
};
const still = await shot(2240, 960, 0);
write(path.join(ROOT, 'src/title/still.webp'), await webp(browser, still, [2240, 960], 190 * 1024));
const tall = await shot(1200, 2400, 0);
write(path.join(ROOT, 'src/title/still-tall.webp'), await webp(browser, tall, [1200, 2400], 190 * 1024));
const og = await shot(1200, 630, 0);
if (opt('--png')) { write(path.join(opt('--png'), 'still.png'), still); write(path.join(opt('--png'), 'still-tall.png'), tall); write(path.join(opt('--png'), 'og-raw.png'), og); }
// the link preview: the aligned word, nothing else needed
write(path.join(ROOT, 'public/og.jpg'), await webp(browser, og, [1200, 630], 240 * 1024, [0, 0, 1, 1], 'image/jpeg'));
await browser.close();
stop();
process.exit(0);
