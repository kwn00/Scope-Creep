#!/usr/bin/env node
/**
 * Shows how the quality governor (src/render/governor.ts) behaves on make-believe machines (tests/fixtures/machine.ts):
 * when it reacts, where it settles, how often it changes its mind.
 *
 *   node scripts/gfx/governor.mjs [--only text] [--svg file.svg]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { QualityGovernor } = await load('src/render/governor.ts');
const { MACHINES, simulate, changes } = await load('tests/fixtures/machine.ts');
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const only = opt('--only');
const rows = [];
for (const [name, m] of Object.entries(MACHINES)) {
  if (only && !name.includes(only)) continue;
  const g = new QualityGovernor(0.6);
  const s = simulate(g, m, m.seconds);
  const ch = changes(s);
  const tail = s.slice(-Math.min(300, s.length >> 1));
  const fps = 1000 / (tail.reduce((a, x) => a + x.interval, 0) / tail.length);
  console.log(`\n${name}  (${m.hz} Hz, ${m.gpu} ms${m.timer ? ', timer' : ''}): ${m.what}`);
  console.log(`   ${ch.length} changes: ${ch.slice(0, 16).map((c) => `${c.t.toFixed(1)}s ${c.scale.toFixed(2)}${c.level ? `/−${c.level}` : ''}`).join(' → ')}${ch.length > 16 ? ' …' : ''}`);
  console.log(`   ends at scale ${g.scale.toFixed(2)}, ${g.featureLevel} features off, ${fps.toFixed(0)} fps, blamed on ${g.state.bound ?? '–'}`);
  rows.push({ name, m, s });
}
const svg = opt('--svg');
if (svg) {
  // one strip per machine: frame interval (line), resolution (area), features switched off (bars)
  const W = 1180, H = 92, L = 210;
  const strips = rows.map(({ name, m, s }, i) => {
    const y0 = 34 + i * (H + 16);
    const x = (t) => L + (t / m.seconds) * (W - L - 16);
    const y = (ms) => y0 + H - Math.min(1, ms / 70) * H;
    const line = s.map((q) => `${x(q.t).toFixed(1)},${y(q.interval).toFixed(1)}`).join(' ');
    let area = `M${L},${y0 + H}`;
    for (const q of s) area += `L${x(q.t).toFixed(1)},${(y0 + H - ((q.scale - 0.5) / 0.5) * H).toFixed(1)}`;
    area += `L${x(s.at(-1).t).toFixed(1)},${y0 + H}Z`;
    const bars = s.filter((q) => q.level).map((q) => `<rect x="${(x(q.t) - 1).toFixed(1)}" y="${y0 + H + 2}" width="2" height="${q.level * 3}" fill="#b4472e"/>`).join('');
    return `<g><rect x="${L}" y="${y0}" width="${W - L - 16}" height="${H}" fill="#f4f2ec"/><path d="${area}" fill="#9fcfc6"/><line x1="${L}" x2="${W - 16}" y1="${y(1000 / 60)}" y2="${y(1000 / 60)}" stroke="#888" stroke-dasharray="3 4"/><polyline points="${line}" fill="none" stroke="#1d3a4a" stroke-width="0.8"/>${bars}<text x="12" y="${y0 + 18}" font-weight="700">${name}</text><text x="12" y="${y0 + 36}">${m.hz} Hz, ${m.gpu} ms GPU</text><text x="12" y="${y0 + 52}">${m.seconds} s</text></g>`;
  }).join('');
  fs.writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${50 + rows.length * (H + 16)}" font-family="sans-serif" font-size="12"><rect width="100%" height="100%" fill="#fff"/><text x="12" y="20" font-size="14">Frame interval (line, 0–70 ms, dashes = 16.7), internal resolution (green, 0.5–1), features off (red)</text>${strips}</svg>`);
}
