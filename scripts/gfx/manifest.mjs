#!/usr/bin/env node
/**
 * Writes public/gfx/manifest.json: `path → short content hash` for every file under public/gfx.
 * `--root DIR` does the same for the gfx folder of a private build.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg > 0 ? path.resolve(process.argv[rootArg + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/gfx');
// several people publish side by side: one at a time, or an older listing could overwrite a newer one
const lock = path.join(os.tmpdir(), `scope-creep-manifest-${createHash('sha1').update(ROOT).digest('hex').slice(0, 10)}`);
for (let i = 0; ; i++) {
  try { fs.mkdirSync(lock); break; } catch {
    let age = Infinity;
    try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
    if (age > 60000) { fs.rmSync(lock, { recursive: true, force: true }); continue; } // left behind by a killed run
    await new Promise((r) => setTimeout(r, 200));
  }
}
process.on('exit', () => fs.rmSync(lock, { recursive: true, force: true }));
const out = {};
let bytes = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (fs.statSync(p).isDirectory()) walk(p); // follows links (private builds)
    else {
      const rel = path.relative(ROOT, p).split(path.sep).join('/');
      if (rel === 'manifest.json' || rel.startsWith('basis/')) continue;
      const buf = fs.readFileSync(p);
      bytes += buf.length;
      out[rel] = createHash('sha256').update(buf).digest('hex').slice(0, 10);
    }
  }
};
walk(ROOT);
const tmp = path.join(ROOT, `.manifest-${process.pid}.json`);
fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + '\n');
fs.renameSync(tmp, path.join(ROOT, 'manifest.json'));
console.log(`manifest: ${Object.keys(out).length} files, ${(bytes / 1e6).toFixed(1)} MB`);
