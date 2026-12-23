#!/usr/bin/env node
/**
 * Baked light files (public/gfx/bake/*.scb) written before the range coder → the same values in the current, smaller
 * form (src/lighting/codec.ts). No new bake, nothing about the light changes: every file is decoded again and compared.
 *
 *   node scripts/gfx/repack.mjs [levelId …] [--dir public/gfx/bake] [--check]
 *
 * --check only reports. Updates the manifest when it has written something.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const i = args.indexOf('--dir');
const DIR = path.resolve(i >= 0 ? args.splice(i, 2)[1] : path.join(ROOT, 'public/gfx/bake'));
const check = args.includes('--check');
const only = args.filter((a) => !a.startsWith('--'));
const { decodeScb, recodeScb } = await import(pathToFileURL(path.join(ROOT, 'src/lighting/codec.ts')).href);
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
let before = 0, after = 0, written = 0;
for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.scb')).sort()) {
  if (only.length && !only.includes(f.slice(0, -4))) continue;
  const file = path.join(DIR, f);
  const old = new Uint8Array(fs.readFileSync(file));
  const t0 = performance.now();
  const next = recodeScb(old);
  before += old.length;
  after += (next ?? old).length;
  if (!next) { console.log(`${f}: ${(old.length / 1048576).toFixed(2)} MB, current`); continue; }
  const t1 = performance.now();
  const a = decodeScb(old), t2 = performance.now(), b = decodeScb(next), t3 = performance.now();
  for (const k of ['lm0', 'lm1', 'vtx0', 'vtx1', 'vol0', 'vol1']) if (!same(a[k], b[k])) throw new Error(`${f}: ${k} differs after repacking`);
  for (const k of ['levelId', 'geomHash', 'layoutHash', 'defHash', 'vertexCount']) if (a.header[k] !== b.header[k]) throw new Error(`${f}: header field ${k} differs`);
  if (JSON.stringify(a.header.meta) !== JSON.stringify(b.header.meta)) throw new Error(`${f}: header differs`);
  console.log(`${f}: ${(old.length / 1048576).toFixed(2)} → ${(next.length / 1048576).toFixed(2)} MB (coded in ${Math.round(t1 - t0)} ms, read in ${Math.round(t3 - t2)} ms, was ${Math.round(t2 - t1)} ms), identical`);
  if (!check) { fs.writeFileSync(file, next); written++; }
}
console.log(`${(before / 1048576).toFixed(2)} → ${(after / 1048576).toFixed(2)} MB`);
if (written && DIR === path.join(ROOT, 'public/gfx/bake')) execFileSync(process.execPath, [path.join(ROOT, 'scripts/gfx/manifest.mjs')], { stdio: 'inherit' });
