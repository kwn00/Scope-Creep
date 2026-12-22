#!/usr/bin/env node
/**
 * Raw baker output → public/gfx/bake/<levelId>.scb (docs/GRAPHICS.md §4, codec: src/lighting/codec.ts).
 *
 *   node scripts/gfx/pack.mjs <levelId…> [--raw .bake] [--out public/gfx/bake] [--check]
 *
 * Needs scene.json and the raw arrays in <raw>/<levelId>/. --check decodes the file again and prints the
 * errors against the raw data. Run scripts/gfx/manifest.mjs afterwards (loaders skip files that are not listed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Encode one level. Returns { file, bytes, header, ms }. */
export async function packLevel(levelId, { raw = path.join(ROOT, '.bake'), out = path.join(ROOT, 'public/gfx/bake'), check = false } = {}) {
  const codec = await import(pathToFileURL(path.join(ROOT, 'src/lighting/codec.ts')).href);
  const dir = path.join(raw, levelId);
  const scene = JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8'));
  const bytes = (n) => { const b = fs.readFileSync(path.join(dir, n)); return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  const f32 = (n, len) => {
    const a = new Float32Array(bytes(n).buffer);
    if (a.length !== len) throw new Error(`${levelId}/${n}: ${a.length} values, expected ${len}`);
    for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0;
    return a;
  };
  const { width: w, height: h } = scene.lightmap;
  const nv = scene.vertexCount ?? Math.max(0, ...scene.meshes.filter((m) => m.role === 'vertex').map((m) => m.vertexOffset + m.position.count / 3));
  const cells = scene.volume.dims.reduce((a, b) => a * b, 1);
  const R = scene.receivers ?? {};
  const meta = { table: R.table ?? [], sun: scene.sun, sky: scene.sky, ...(R.inputs ? { inputs: R.inputs } : {}) };
  const report = path.join(dir, 'report.json');
  if (fs.existsSync(report)) meta.report = slim(JSON.parse(fs.readFileSync(report, 'utf8')));
  const src = {
    levelId, geomHash: scene.geomHash, layoutHash: R.layoutHash ?? '', defHash: R.defHash ?? '',
    lightmap: { width: w, height: h }, vertexCount: nv, volume: scene.volume, meta,
    lmL0: f32('lm_l0.f32', w * h * 3), lmL1: f32('lm_l1.f32', w * h * 3), lmValid: bytes('lm_valid.u8'),
    vtxL0: f32('vtx_l0.f32', nv * 3), vtxL1: f32('vtx_l1.f32', nv * 3),
    volL0: f32('vol_l0.f32', cells * 3), volL1: f32('vol_l1.f32', cells * 3), volValid: bytes('vol_valid.u8'),
  };
  const t0 = performance.now();
  const file = codec.encodeScb(src);
  const ms = Math.round(performance.now() - t0);
  fs.mkdirSync(out, { recursive: true });
  const target = path.join(out, `${levelId}.scb`);
  fs.writeFileSync(target, file);
  const header = codec.readScbHeader(file).header;
  const res = { file: target, bytes: file.length, ms, header };
  if (check) res.check = verify(codec, src, file);
  return res;
}

/** Settings and timings only: no long lists in a shipped file. */
function slim(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  return out;
}

function verify(codec, src, file) {
  const t0 = performance.now();
  const d = codec.decodeScb(file);
  const ms = Math.round(performance.now() - t0);
  const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const stat = (n, valid, ref, got) => {
    let s = 0, c = 0;
    const worst = [];
    for (let i = 0; i < n; i++) {
      if (valid && !valid[i]) continue;
      const a = lum(ref[i * 3], ref[i * 3 + 1], ref[i * 3 + 2]);
      if (a < 1e-3) continue;
      const e = Math.log2(Math.max(lum(...got(i)), 1e-6) / a);
      s += e * e;
      c++;
      worst.push(Math.abs(e));
    }
    worst.sort((a, b) => a - b);
    return { rmsStops: +Math.sqrt(s / Math.max(1, c)).toFixed(4), p99: +(worst[Math.floor(c * 0.99)] ?? 0).toFixed(4), n: c };
  };
  return {
    decodeMs: ms,
    lightmap: stat(d.lm0.length, src.lmValid, src.lmL0, (i) => codec.unpackRGB9E5(d.lm0[i])),
    vertices: stat(src.vertexCount, null, src.vtxL0, (i) => [codec.fromHalf(d.vtx0[i * 4]), codec.fromHalf(d.vtx0[i * 4 + 1]), codec.fromHalf(d.vtx0[i * 4 + 2])]),
    volume: stat(d.vol0.length, src.volValid, src.volL0, (i) => codec.unpackRGB9E5(d.vol0[i])),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? path.resolve(args[i + 1]) : d; };
  const raw = opt('--raw', path.join(ROOT, '.bake'));
  const out = opt('--out', path.join(ROOT, 'public/gfx/bake'));
  const check = args.includes('--check');
  const ids = args.filter((a, i) => !a.startsWith('--') && !['--raw', '--out'].includes(args[i - 1]));
  if (!ids.length) {
    console.error('usage: node scripts/gfx/pack.mjs <levelId…> [--raw dir] [--out dir] [--check]');
    process.exit(2);
  }
  for (const id of ids) {
    const r = await packLevel(id, { raw, out, check });
    const parts = r.header.sections.reduce((m, s) => { const k = s.name.split('.')[0]; m[k] = (m[k] ?? 0) + s.len; return m; }, {});
    console.log(`${id}: ${(r.bytes / 1e6).toFixed(2)} MB in ${r.ms} ms (lightmap ${(parts.lm / 1e3) | 0} kB, vertices ${(parts.vt / 1e3) | 0} kB, volume ${(parts.vo / 1e3) | 0} kB), L0 median ${r.header.stats.p50}`);
    if (r.check) console.log('  ', JSON.stringify(r.check));
  }
}
