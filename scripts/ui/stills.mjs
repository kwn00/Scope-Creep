#!/usr/bin/env node
/**
 * Pictures of the levels for level select, briefing and loading, rendered from the game. Run it again whenever the
 * look of a level has changed (order: bake → build → this → build).
 *
 *   node scripts/ui/stills.mjs --dist <build> [levelId…] [--out src/ui/stills] [--view n] [--draft] [--png dir]
 *        [--size 1600x900] [--aa 10]
 *
 *   <id>.webp     1600 × 900, ≤ 150 KB       <id>.s.webp   480 × 270, ≤ 30 KB (thumbnail)
 *
 * The camera is the first view of the level in src/ui/world/beauty.json (`--view 1`: the second one …). About 20 s per
 * level in software rendering; use scripts/gfx/slot.sh when others work on the machine.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, flag, gamePage, launch, opt, serve, webp, write } from './lib.mjs';

const views = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/ui/world/beauty.json'), 'utf8'));
const ids = process.argv.slice(2).filter((a) => /^sc-\d+$/.test(a));
const out = path.resolve(opt('--out', path.join(ROOT, 'src/ui/stills')));
const n = Number(opt('--view', '0'));
const draft = flag('--draft');
const { base, stop } = await serve(opt('--dist', path.join(ROOT, 'dist')));
const browser = await launch();
const [w, h] = opt('--size', '1600x900').split('x').map(Number);
const page = await gamePage(browser, base, draft ? { w: 800, h: 450, aa: 2 } : { w, h, aa: Number(opt('--aa', '10')) });
for (const id of ids.length ? ids : Object.keys(views)) {
  const v = views[id]?.[n];
  if (!v) continue;
  await page.evaluate((lid) => window.__scope.load(lid), id);
  await page.evaluate((view) => {
    const { game, beauty } = window.__scopeDev;
    game.mode = 'complete';
    beauty.pose(view, 0);
    window.__scope.render();
  }, v);
  const png = await page.screenshot({ timeout: 600000 });
  if (opt('--png')) write(path.join(path.resolve(opt('--png')), `${id}-${n}.png`), png);
  if (draft) continue;
  write(path.join(out, `${id}.webp`), await webp(browser, png, [w, h], 150 * 1024));
  write(path.join(out, `${id}.s.webp`), await webp(browser, png, [480, 270], 30 * 1024));
}
await browser.close();
stop();
process.exit(0);
