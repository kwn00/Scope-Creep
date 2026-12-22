#!/usr/bin/env node
/**
 * Hero props build: tools/blender/props/<kind>.py (Blender as a Python module) → raw meshes and maps →
 * KTX2 textures + meshopt-compressed GLB in public/gfx/props → manifest.
 *
 *   node scripts/gfx/props.mjs [kind …] [--skip-build] [--geometry] [--textures]
 *
 *   --skip-build   pack what is already in the raw folder
 *   --geometry     only the GLBs; --textures: only the KTX2 files
 *
 * Environment: PROPS_PY   python with bpy, numpy, numba, scipy, opencv-python-headless, Pillow
 *              PROPS_RAW  scratch folder for the raw output (default: <tmp>/scope-creep-props)
 *              KTXENC     encoder binary (tools/textures/ktxenc/build.sh <dir>)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOLS = path.join(ROOT, 'tools/blender/props');
const OUT = path.join(ROOT, 'public/gfx/props');
const RAW = path.resolve(process.env.PROPS_RAW ?? path.join(os.tmpdir(), 'scope-creep-props'));
const PY = process.env.PROPS_PY ?? 'python3';
const KTXENC = process.env.KTXENC ?? 'ktxenc';
const KINDS = ['crate', 'mvp', 'mug', 'ball', 'duck', 'plank', 'cabinet', 'binder', 'die', 'cone'];

const args = process.argv.slice(2);
const flag = (f) => args.includes(`--${f}`);
const want = args.filter((a) => !a.startsWith('--'));
const kinds = want.length ? want.filter((k) => KINDS.includes(k)) : KINDS;
const doGeo = flag('geometry') || !flag('textures');
const doTex = flag('textures') || !flag('geometry');

const run = (cmd, argv, env = {}) => {
  const r = spawnSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PROPS_OUT: RAW, ...env } });
  if (r.status !== 0) throw new Error(`${path.basename(argv[0] ?? cmd)} failed (${r.status ?? r.signal})`);
};

// ───────────────────────────── GLB ─────────────────────────────
const align = (n, a) => (n + a - 1) & ~(a - 1);

/** Quantise, weld identical vertices, order for the vertex cache, compress. */
function packGlb(kind) {
  const js = JSON.parse(fs.readFileSync(path.join(RAW, `${kind}.json`), 'utf8'));
  const raw = fs.readFileSync(path.join(RAW, `${kind}.bin`));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const chunks = [];
  let bytes = 0; // compressed buffer
  let fallback = 0; // virtual uncompressed buffer
  const views = [];
  const accessors = [];
  const view = (src, count, stride, mode, filter, target) => {
    const enc = MeshoptEncoder.encodeGltfBuffer(src, count, stride, mode);
    const at = align(bytes, 4);
    if (at > bytes) chunks.push(new Uint8Array(at - bytes));
    chunks.push(enc);
    bytes = at + enc.length;
    const off = align(fallback, 4);
    fallback = off + count * stride;
    const v = { buffer: 1, byteOffset: off, byteLength: count * stride, target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: at, byteLength: enc.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } } };
    if (target === 34962) v.byteStride = stride;
    views.push(v);
    return views.length - 1;
  };
  const materials = [];
  const primitives = [];
  let tris = 0;
  for (const p of js.prims) {
    const n = p.vertices;
    const F = (off, k) => new Float32Array(buf, off, n * k);
    const pos = F(p.position, 3), nor = F(p.normal, 3), uv = F(p.uv, 2), ink = F(p.ink, 2), col = F(p.color, 3);
    const hasInk = ink.some((v) => v > 0);
    const hasCol = col.some((v) => Math.abs(v - 1) > 1e-3);
    const u16 = (v) => Math.max(0, Math.min(65535, Math.round(v * 65535)));
    const idx = new Uint32Array(buf.slice(p.index, p.index + p.indices * 4));
    // weld
    const seen = new Map();
    const remap = new Uint32Array(n);
    const keep = [];
    for (let i = 0; i < n; i++) {
      const k = [pos[i * 3] * 1e6, pos[i * 3 + 1] * 1e6, pos[i * 3 + 2] * 1e6, nor[i * 3] * 2047, nor[i * 3 + 1] * 2047, nor[i * 3 + 2] * 2047, u16(uv[i * 2]), u16(uv[i * 2 + 1]), hasInk ? u16(ink[i * 2]) : 0, hasInk ? u16(ink[i * 2 + 1]) : 0, hasCol ? col[i * 3] * 255 : 0, hasCol ? col[i * 3 + 1] * 255 : 0, hasCol ? col[i * 3 + 2] * 255 : 0].map(Math.round).join();
      let j = seen.get(k);
      if (j === undefined) {
        j = keep.length;
        seen.set(k, j);
        keep.push(i);
      }
      remap[i] = j;
    }
    for (let i = 0; i < idx.length; i++) idx[i] = remap[idx[i]];
    const [order, unique] = MeshoptEncoder.reorderMesh(idx, true, true); // rewrites idx, order: old → new
    const src = new Uint32Array(unique);
    for (let i = 0; i < keep.length; i++) if (order[i] !== 0xffffffff) src[order[i]] = keep[i];
    const pick = (a, k, fill = 0, kk = k) => {
      const o = new Float32Array(unique * kk).fill(fill);
      for (let i = 0; i < unique; i++) for (let c = 0; c < k; c++) o[i * kk + c] = a[src[i] * k + c];
      return o;
    };
    const attributes = {};
    const acc = (bv, type, componentType, extra = {}) => {
      accessors.push({ bufferView: bv, componentType, type, count: unique, ...extra });
      return accessors.length - 1;
    };
    const P = pick(pos, 3);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const PF = MeshoptEncoder.encodeFilterExp(P, unique, 12, 15, 'SharedVector');
    for (let i = 0; i < unique; i++) for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c], P[i * 3 + c]);
      hi[c] = Math.max(hi[c], P[i * 3 + c]);
    }
    attributes.POSITION = acc(view(PF, unique, 12, 'ATTRIBUTES', 'EXPONENTIAL', 34962), 'VEC3', 5126, { min: lo, max: hi });
    const NF = MeshoptEncoder.encodeFilterOct(pick(nor, 3, 0, 4), unique, 8, 12);
    attributes.NORMAL = acc(view(NF, unique, 8, 'ATTRIBUTES', 'OCTAHEDRAL', 34962), 'VEC3', 5122, { normalized: true });
    const uvBuf = (a) => {
      const o = new Uint16Array(unique * 2);
      for (let i = 0; i < unique; i++) for (let c = 0; c < 2; c++) o[i * 2 + c] = u16(a[src[i] * 2 + c]);
      return new Uint8Array(o.buffer);
    };
    attributes.TEXCOORD_0 = acc(view(uvBuf(uv), unique, 4, 'ATTRIBUTES', null, 34962), 'VEC2', 5123, { normalized: true });
    if (hasInk) attributes.TEXCOORD_1 = acc(view(uvBuf(ink), unique, 4, 'ATTRIBUTES', null, 34962), 'VEC2', 5123, { normalized: true });
    if (hasCol) {
      const o = new Uint8Array(unique * 4).fill(255);
      for (let i = 0; i < unique; i++) for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.max(0, Math.min(255, Math.round(col[src[i] * 3 + c] * 255)));
      attributes.COLOR_0 = acc(view(o, unique, 4, 'ATTRIBUTES', null, 34962), 'VEC4', 5121, { normalized: true });
    }
    const wide = unique > 65535;
    const ib = wide ? new Uint8Array(idx.buffer) : new Uint8Array(new Uint16Array(idx).buffer);
    const iv = view(ib, idx.length, wide ? 4 : 2, 'TRIANGLES', null, 34963);
    accessors.push({ bufferView: iv, componentType: wide ? 5125 : 5123, type: 'SCALAR', count: idx.length });
    materials.push({ name: p.slot });
    primitives.push({ attributes, indices: accessors.length - 1, material: materials.length - 1, mode: 4 });
    tris += idx.length / 3;
  }
  bytes = align(bytes, 4);
  const doc = {
    asset: { version: '2.0', generator: 'scope-creep props' },
    extensionsUsed: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
    extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: kind, mesh: 0, extras: { hero: js.info } }],
    meshes: [{ name: kind, primitives }],
    materials,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bytes }, { byteLength: align(fallback, 4), extensions: { EXT_meshopt_compression: { fallback: true } } }],
  };
  let json = Buffer.from(JSON.stringify(doc));
  json = Buffer.concat([json, Buffer.alloc(align(json.length, 4) - json.length, 0x20)]);
  const body = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const bin = Buffer.concat([body, Buffer.alloc(bytes - body.length)]);
  const head = Buffer.alloc(12 + 8);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bin.length, 0);
  bh.write('BIN\0', 4, 'latin1');
  const glb = Buffer.concat([head, json, bh, bin]);
  fs.writeFileSync(path.join(OUT, `${kind}.glb`), glb);
  console.log(`${kind}.glb: ${tris} triangles, ${(glb.length / 1024).toFixed(0)} KB`);
}

// ───────────────────────────── main ─────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(RAW, 'preview'), { recursive: true });
await MeshoptEncoder.ready;
if (!flag('skip-build')) {
  if (doTex) run(PY, [path.join(TOOLS, 'detail.py')]);
  for (const k of kinds) run(PY, [path.join(TOOLS, `${k}.py`)]);
}
if (doGeo) for (const k of kinds) packGlb(k);
if (doTex) {
  const maps = kinds.flatMap((k) => ['albedo', 'normal', 'orm'].map((m) => `${k}.${m}`));
  const src = fs.readFileSync(path.join(ROOT, 'src/art/heroProps.ts'), 'utf8');
  const used = new Set([...src.matchAll(/detail: '([\w-]+)'/g)].map((m) => m[1]));
  const detail = fs.readdirSync(RAW).filter((f) => /^detail-.*\.png$/.test(f)).map((f) => f.slice(0, -4)).filter((f) => used.has(f.slice(7)));
  run(PY, [path.join(TOOLS, 'encode.py'), RAW, OUT, KTXENC, path.join(RAW, 'tmp'), ...(want.length && !flag('details') ? [] : detail), ...maps]);
}
run(process.execPath, [path.join(ROOT, 'scripts/gfx/manifest.mjs')]);
const total = fs.readdirSync(OUT).reduce((a, f) => a + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`props: ${(total / 1e6).toFixed(2)} MB`);
