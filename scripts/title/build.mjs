#!/usr/bin/env node
/**
 * Builds everything the title scene (src/title) needs. Re-run after a change of layout.json, level.ts or set.py.
 *
 *   node scripts/title/build.mjs [--set] [--decor] [--bake [quality]] [--still] [--threads n]     (no flag: all four)
 *
 *   --set     letters, desk, hall          scripts/title/set.py (Blender)  → public/gfx/decor/sc-title.set.gz
 *   --decor   furniture of the level       scripts/gfx/decor.mjs           → public/gfx/decor/sc-title.glb.gz
 *   --bake    light                        scripts/gfx/bake.mjs            → public/gfx/bake/sc-title.scb
 *   --still   first frame, 21:9            scripts/title/still.mjs         → src/title/still.webp, public/og.jpg
 *
 * Python with bpy: $SCOPE_BPY. Run it through scripts/gfx/slot.sh when others use the machine.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { rolldown } from 'rolldown';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
const steps = ['--set', '--decor', '--bake', '--still'].filter((s) => args.includes(s));
const on = (s) => !steps.length || steps.includes(s);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const PY = process.env.SCOPE_BPY ?? 'python3';
const run = (cmd, argv, extra = {}) => {
  const r = spawnSync(cmd, argv, { cwd: ROOT, stdio: 'inherit', ...extra });
  if (r.status !== 0) throw new Error(`${path.basename(argv[0] ?? cmd)} failed (${r.status ?? r.error})`);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-title-'));

/** Quantised, cache-ordered, meshopt-compressed streams behind a JSON header (reader: src/title/set.ts). */
async function pack(dir) {
  await MeshoptEncoder.ready;
  const chunks = [];
  const head = { version: 1, meshes: [] };
  let off = 0;
  const put = (bytes, count, stride, mode, filter) => {
    const enc = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode, mode === 'TRIANGLES' ? undefined : 1);
    chunks.push(enc);
    const at = off;
    off += enc.length;
    return { at, len: enc.length, count, stride, mode, ...(filter ? { filter } : {}) };
  };
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const raw = fs.readFileSync(path.join(dir, `${j.name}.bin`));
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    for (const p of j.parts) {
      const n = p.vertices;
      let o = p.offset;
      const F = (k) => { const a = new Float32Array(ab, o, n * k); o += n * k * 4; return a; };
      const P = F(3), N = F(3), U = F(2), C = F(3);
      const idx = new Uint32Array(ab, o, p.indices).slice();
      const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, true);
      const inv = new Uint32Array(unique);
      for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) inv[remap[i]] = i;
      const range = (a, k) => { const lo = Array(k).fill(Infinity), hi = Array(k).fill(-Infinity); for (const i of inv) for (let c = 0; c < k; c++) { lo[c] = Math.min(lo[c], a[i * k + c]); hi[c] = Math.max(hi[c], a[i * k + c]); } return [lo, hi]; };
      const [p0, p1] = range(P, 3), [u0, u1] = range(U, 2);
      const [, c1] = range(C, 3);
      const cm = Math.max(1e-6, ...c1);
      const ps = Math.max(...p1.map((x, c) => x - p0[c]), 1e-6), us = u1.map((x, c) => Math.max(1e-6, x - u0[c]));
      const pos = new Uint16Array(unique * 4), uv = new Uint16Array(unique * 2), col = new Uint8Array(unique * 4), nf = new Float32Array(unique * 4);
      inv.forEach((i, v) => {
        for (let c = 0; c < 3; c++) {
          pos[v * 4 + c] = Math.round(((P[i * 3 + c] - p0[c]) / ps) * 65535);
          nf[v * 4 + c] = N[i * 3 + c];
          col[v * 4 + c] = Math.round(Math.sqrt(Math.max(0, C[i * 3 + c] / cm)) * 255);
        }
        for (let c = 0; c < 2; c++) uv[v * 2 + c] = Math.round(((U[i * 2 + c] - u0[c]) / us[c]) * 65535);
      });
      const wide = unique > 65535;
      const ix = wide ? idx : Uint16Array.from(idx);
      head.meshes.push({
        name: j.name, slot: p.slot, vertices: unique, indices: idx.length, pos: [...p0, ps], uv: [...u0, ...us], col: cm,
        streams: {
          position: put(new Uint8Array(pos.buffer), unique, 8, 'ATTRIBUTES'),
          normal: put(MeshoptEncoder.encodeFilterOct(nf, unique, 4, 8), unique, 4, 'ATTRIBUTES', 'OCTAHEDRAL'),
          uv: put(new Uint8Array(uv.buffer), unique, 4, 'ATTRIBUTES'),
          color: put(new Uint8Array(col.buffer), unique, 4, 'ATTRIBUTES'),
          index: put(new Uint8Array(ix.buffer), idx.length, wide ? 4 : 2, 'TRIANGLES'),
        },
      });
    }
  }
  let js = Buffer.from(JSON.stringify(head));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const h = Buffer.alloc(8);
  h.write('SCT1', 0, 'latin1');
  h.writeUInt32LE(js.length, 4);
  const body = zlib.gzipSync(Buffer.concat([h, js, ...chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))]), { level: 9 });
  const out = path.join(ROOT, 'public/gfx/decor/sc-title.set.gz');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, body);
  const tris = head.meshes.reduce((s, m) => s + m.indices / 3, 0), verts = head.meshes.reduce((s, m) => s + m.vertices, 0);
  console.log(`title set: ${head.meshes.length} meshes, ${tris} triangles, ${verts} vertices, ${(body.length / 1024).toFixed(0)} KB`);
}

async function levelDef() {
  const f = path.join(tmp, 'level.mjs');
  const b = await rolldown({ input: path.join(ROOT, 'src/title/level.ts'), platform: 'node', logLevel: 'silent' });
  await b.write({ file: f, format: 'esm' });
  await b.close();
  return (await import(f)).level;
}

try {
  if (on('--set')) {
    run(PY, ['-W', 'ignore', path.join(HERE, 'set.py'), path.join(tmp, 'set')]);
    await pack(path.join(tmp, 'set'));
    run(process.execPath, ['scripts/gfx/manifest.mjs']);
  }
  if (on('--decor')) {
    const def = await levelDef();
    const f = path.join(tmp, 'defs.json');
    fs.writeFileSync(f, JSON.stringify([{ id: def.id, elements: def.elements }]));
    run(process.execPath, ['scripts/gfx/decor.mjs', def.id, '--defs', f]);
  }
  if (on('--bake')) run(process.execPath, ['scripts/gfx/bake.mjs', 'sc-title', '--quality', opt('--bake', 'final'), '--threads', opt('--threads', '2'), ...(args.includes('--dist') ? ['--dist', opt('--dist')] : [])]);
  if (on('--still')) run(process.execPath, ['scripts/title/still.mjs']);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
