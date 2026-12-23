#!/usr/bin/env node
/**
 * Builds the Blender decor templates of every level → public/gfx/decor/<levelId>.glb.gz
 *
 *   node scripts/gfx/decor.mjs [levelId…] [--kind a,b] [options]
 *
 *   --kind a,b     (re)build only these kinds; everything else is taken from the cache or the existing file
 *   --force        ignore the cache for the kinds that are built
 *   --defs FILE    extra pseudo-levels: JSON [{ id, elements: [DecorDef…] }] (used by tools/blender/gallery.mjs);
 *                  with it only the named levels are built
 *   --dist DIR     write into a private vite build (DIR/gfx/decor + DIR/gfx/manifest.json) instead of
 *                  public/ — use this while modelling, several people share the working tree
 *   --jobs N       Blender processes (default 2)
 *   --python PATH  Python with bpy (default $SCOPE_BPY, else the project's scratch venv, else python3)
 *   --list         print the templates each level needs and whether they are built, then exit
 *   --check        exit 1 when a file in the target is missing templates or has stale ones
 *
 * Steps: bundle src/levels with rolldown → unique (kind, variant, size) per level → tools/blender/build.py
 * (cached in node_modules/.cache/decor by content hash) → quantise, meshopt-compress, one node per template.
 * Kinds without a generator, and generators that fail, are left out: the game then uses its procedural model.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { rolldown } from 'rolldown';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const BL = path.join(ROOT, 'tools/blender');
const CACHE = path.join(ROOT, 'node_modules/.cache/decor');
const args = process.argv.slice(2);
/** A misspelt option (or --help) must not start an hour of work. */
const odd = args.find((a) => a.startsWith('--') && !['check', 'defs', 'dist', 'force', 'jobs', 'kind', 'list', 'python'].includes(a.slice(2)));
if (odd) { console.error(`unknown option ${odd}: the options are explained at the head of this script`); process.exit(2); }
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const WITH_VALUE = new Set(['--kind', '--dist', '--jobs', '--python', '--defs']);
const wanted = args.filter((a, i) => !a.startsWith('--') && !WITH_VALUE.has(args[i - 1]));
const ONLY = opt('--kind', null)?.split(',') ?? null;
const DIST = opt('--dist', null);
const GFX = DIST ? path.resolve(DIST, 'gfx') : path.join(ROOT, 'public/gfx');
const OUT = path.join(GFX, 'decor');
const JOBS = Math.max(1, Number(opt('--jobs', '2')));
const PY = opt('--python', null) ?? process.env.SCOPE_BPY ?? 'python3';
/** Bump when the container layout or the quantisation changes. */
const FORMAT = 3;

const sha = (...parts) => { const h = createHash('sha1'); for (const p of parts) h.update(p).update('\0'); return h.digest('hex').slice(0, 20); };
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

// ───────────────────────────── game data ─────────────────────────────

async function bundle(src) {
  const b = await rolldown({
    input: '\0decor-entry', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'entry', resolveId: (s) => (s === '\0decor-entry' ? s : null), load: (id) => (id === '\0decor-entry' ? { code: src, moduleType: 'ts' } : null) }],
  });
  const { output } = await b.generate({ format: 'esm' });
  await b.close();
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `game-${process.pid}.mjs`);
  fs.writeFileSync(f, output[0].code);
  try { return await import(f); } finally { fs.rmSync(f, { force: true }); }
}
const files = fs.readdirSync(path.join(ROOT, 'src/levels')).filter((f) => /^sc\d+\.ts$/.test(f)).sort();
const q = (p) => JSON.stringify(path.join(ROOT, p));
const game = await bundle(`${files.map((f, i) => `import { level as l${i} } from ${q('src/levels/' + f)};`).join('\n')}
export { decorKey, decorBox, decorVariant } from ${q('src/art/decor/key.ts')};
export { ATLAS_CELLS, atlasCell } from ${q('src/art/decor/atlas.ts')};
export const LEVELS = [${files.map((_, i) => 'l' + i)}];`);

const atlas = Object.fromEntries(game.ATLAS_CELLS.map((n) => { const c = game.atlasCell(n); return [n, { atlas: c.atlas, aspect: +c.aspect.toFixed(5), rect: c.rect.map((x) => +x.toFixed(7)) }]; }));
writeIfChanged(path.join(BL, 'kit/atlas.json'), JSON.stringify(atlas, null, 1) + '\n');
function writeIfChanged(f, s) { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) atomic(f, s); }
function atomic(f, data) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.${process.pid}`; fs.writeFileSync(t, data); fs.renameSync(t, f); }

const extra = opt('--defs', null) ? JSON.parse(fs.readFileSync(opt('--defs'), 'utf8')) : [];
const levels = [...game.LEVELS, ...extra].filter((l) => (wanted.length ? wanted.includes(l.id) : extra.length ? extra.includes(l) : true)).map((l) => {
  const need = new Map();
  let items = 0;
  for (const e of l.elements) {
    if (e.type !== 'decor') continue;
    items++;
    const key = game.decorKey(e);
    const b = game.decorBox(e);
    const t = need.get(key);
    if (t) t.count++;
    else need.set(key, { key, kind: e.kind, variant: game.decorVariant(e), size: [b.w, b.h, b.d], count: 1 });
  }
  return { id: l.id, items, need };
}).filter((l) => l.items || wanted.includes(l.id));

// ───────────────────────────── template hashes ─────────────────────────────

const listing = spawnSync(PY, [path.join(BL, 'build.py'), '--list'], { encoding: 'utf8', maxBuffer: 1 << 26 });
if (listing.status !== 0) { console.error(listing.stderr || listing.error); process.exit(2); }
if (listing.stderr.includes('failed to import')) console.error(listing.stderr);
const reg = JSON.parse(listing.stdout.trim().split('\n').pop());
const KDIR = path.join(BL, 'kinds');
const shared = fs.readdirSync(KDIR).filter((f) => /^_(?!_).*\.py$/.test(f)).sort().map((f) => fs.readFileSync(path.join(KDIR, f), 'utf8')).join('\0');
const src = new Map();
/** Landmarks live in one file per level (tools/blender/landmarks), everything else in the file of its kind. */
const own = (variant) => { const f = path.join(BL, 'landmarks', `l${Math.floor(variant / 10)}.py`); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; };
const kindHash = (kind, variant) => {
  const d = reg.kinds[kind];
  if (!d) return null;
  if (!src.has(d.file)) src.set(d.file, fs.readFileSync(path.join(KDIR, d.file), 'utf8'));
  return sha(String(reg.version), src.get(d.file), shared, String(d.rev), ...(kind === 'landmark' ? [own(variant)] : []));
};
const seedOf = (key) => parseInt(sha(key).slice(0, 7), 16);
const hashOf = (t) => { const h = kindHash(t.kind, t.variant); return h && sha(h, t.key); };

// ───────────────────────────── GLB reading (reuse of unchanged templates) ─────────────────────────────

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

/** key → packed template (see pack()) from an existing file. */
function readGlb(file) {
  const out = new Map();
  if (!fs.existsSync(file)) return out;
  try {
    const buf = zlib.gunzipSync(fs.readFileSync(file));
    const jl = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
    if (json.asset?.extras?.format !== FORMAT) return out;
    const bin = buf.subarray(20 + jl + 8);
    const views = json.bufferViews.map((v) => {
      const x = v.extensions.EXT_meshopt_compression;
      const dst = new Uint8Array(x.count * x.byteStride);
      MeshoptDecoder.decodeGltfBuffer(dst, x.count, x.byteStride, bin.subarray(x.byteOffset, x.byteOffset + x.byteLength), x.mode, x.filter);
      return { dst, stride: x.byteStride };
    });
    const view = (acc) => {
      const a = json.accessors[acc];
      const { dst, stride } = views[a.bufferView];
      return { data: dst.slice(a.byteOffset, a.byteOffset + a.count * stride), count: a.count, a };
    };
    for (const n of json.nodes) {
      if (!n.extras?.key) continue;
      out.set(n.extras.key, {
        key: n.extras.key, hash: n.extras.hash, accent: n.extras.accent, scale: n.scale[0], tris: n.extras.tris, verts: n.extras.verts,
        prims: json.meshes[n.mesh].primitives.map((p) => {
          const pos = view(p.attributes.POSITION);
          const ix = view(p.indices);
          return {
            slot: json.materials[p.material].name, extras: p.extras, count: pos.count, min: pos.a.min, max: pos.a.max,
            position: pos.data, normal: view(p.attributes.NORMAL).data, uv: view(p.attributes.TEXCOORD_0).data, color: view(p.attributes.COLOR_0).data,
            index: ix.a.componentType === 5125 ? new Uint32Array(ix.data.buffer) : Uint32Array.from(new Uint16Array(ix.data.buffer)),
          };
        }),
      });
    }
  } catch (e) {
    console.warn(`cannot reuse ${file}: ${e.message}`);
  }
  return out;
}

// ───────────────────────────── packing ─────────────────────────────

const snorm = (x) => Math.max(-32767, Math.min(32767, Math.round(x * 32767)));
const PLAIN = new Set(['paint', 'plastic', 'rubber', 'gloss', 'chrome', 'metal', 'steel', 'glow', 'clear', 'soil']);
const POS_BITS = 14; // 0.1 mm steps on a 1.6 m desk: invisible, and the low bits compress away
const POS_STEP = 1 << (15 - POS_BITS);

/** Raw build output → quantised, cache-ordered arrays. */
function pack(raw, hash) {
  const head = JSON.parse(fs.readFileSync(raw + '.json', 'utf8'));
  const bin = fs.readFileSync(raw + '.bin');
  const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
  const parts = head.parts.map((p) => {
    const n = p.vertices, o = p.offset;
    return { slot: p.slot, n, accent: p.accent, P: new Float32Array(ab, o, n * 3), N: new Float32Array(ab, o + n * 12, n * 3), U: new Float32Array(ab, o + n * 24, n * 2), C: new Float32Array(ab, o + n * 32, n * 3), K: new Float32Array(ab, o + n * 44, n), I: new Uint32Array(ab, o + n * 48, p.indices) };
  });
  let scale = 1e-6;
  for (const p of parts) for (const x of p.P) scale = Math.max(scale, Math.abs(x));
  const prims = parts.map((p) => {
    // vertex cache + fetch order; accent vertices must stay first, so the order is made per group
    const idx = p.I.slice();
    const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, true);
    let order = Array.from({ length: p.n }, (_, i) => i).filter((i) => remap[i] !== 0xffffffff).sort((a, b) => remap[a] - remap[b]);
    if (p.accent && p.accent < p.n) order = [...order.filter((i) => i < p.accent), ...order.filter((i) => i >= p.accent)];
    const back = new Uint32Array(p.n);
    order.forEach((i, k) => { back[i] = k; });
    const inv = new Uint32Array(unique);
    for (let i = 0; i < p.n; i++) if (remap[i] !== 0xffffffff) inv[remap[i]] = i;
    for (let i = 0; i < idx.length; i++) idx[i] = back[inv[idx[i]]];
    const n = order.length;
    const position = new Int16Array(n * 4), color = new Uint8Array(n * 4), uv = new Uint16Array(n * 2);
    const nf = new Float32Array(n * 4);
    let c = 1e-6, u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const i of order) {
      c = Math.max(c, p.C[i * 3], p.C[i * 3 + 1], p.C[i * 3 + 2]);
      u0 = Math.min(u0, p.U[i * 2]); u1 = Math.max(u1, p.U[i * 2]); v0 = Math.min(v0, p.U[i * 2 + 1]); v1 = Math.max(v1, p.U[i * 2 + 1]);
    }
    const su = Math.max(1e-6, u1 - u0), sv = Math.max(1e-6, v1 - v0);
    // texture steps of a fraction of a millimetre are enough for metric UVs; coarser grids compress better
    const step = p.slot.startsWith('atlas:') || p.slot === 'leaf' ? 0.0004 : PLAIN.has(p.slot) ? 0.0006 : 0.0002;
    const uq = (s) => { let k = 65535; while (k > 511 && s / (k >> 1) < step) k >>= 1; return 65535 / k; };
    const qu = uq(su), qv = uq(sv);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    order.forEach((i, k) => {
      for (let a = 0; a < 3; a++) {
        const s = Math.max(-32767, Math.min(32767, Math.round(snorm(p.P[i * 3 + a] / scale) / POS_STEP) * POS_STEP));
        position[k * 4 + a] = s;
        min[a] = Math.min(min[a], s); max[a] = Math.max(max[a], s);
        nf[k * 4 + a] = p.N[i * 3 + a];
        color[k * 4 + a] = Math.round(Math.sqrt(p.C[i * 3 + a] / c) * 255); // gamma 2: fine steps in the darks
      }
      color[k * 4 + 3] = Math.round(p.K[i] * 63) * 4 + 3; // crevice shading
      uv[k * 2] = Math.min(65535, Math.round(Math.round(((p.U[i * 2] - u0) / su) * (65535 / qu)) * qu));
      uv[k * 2 + 1] = Math.min(65535, Math.round(Math.round(((p.U[i * 2 + 1] - v0) / sv) * (65535 / qv)) * qv));
    });
    const accent = p.accent ? order.filter((i) => i < p.accent).length : 0;
    return {
      slot: p.slot, count: n, min, max, index: idx,
      extras: { uv: [u0, v0, su, sv].map((x) => +x.toPrecision(8)), col: +c.toPrecision(6), ...(accent ? { accent } : {}) },
      position: new Uint8Array(position.buffer), color, uv: new Uint8Array(uv.buffer),
      normal: MeshoptEncoder.encodeFilterOct(nf, n, 8, 10), octed: true,
    };
  });
  return { key: head.key, hash, accent: head.accent.map((x) => +x.toFixed(5)), scale, tris: head.stats.tris, verts: prims.reduce((s, p) => s + p.count, 0), prims };
}

/** One GLB with a node per template. All templates share one compressed view per attribute. */
function writeGlb(levelId, tpls) {
  const json = {
    asset: { version: '2.0', generator: 'scope-creep decor', extras: { format: FORMAT, level: levelId } },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
  };
  const mats = new Map();
  const chunks = [];
  let off = 0, raw = 0;
  const VIEWS = { position: [8, null], normal: [8, 'OCTAHEDRAL'], uv: [4, null], color: [4, null], index: [2, null], index32: [4, null] };
  const streams = Object.fromEntries(Object.keys(VIEWS).map((k, i) => [k, { id: i, bytes: 0, parts: [] }]));
  const put = (name, bytes) => { const s = streams[name]; const o = s.bytes; s.parts.push(bytes); s.bytes += bytes.length; return { bufferView: name, byteOffset: o }; };
  const acc = (a) => { json.accessors.push(a); return json.accessors.length - 1; };
  for (const t of tpls) {
    const primitives = t.prims.map((p) => {
      if (!mats.has(p.slot)) { mats.set(p.slot, json.materials.length); json.materials.push({ name: p.slot }); }
      const wide = p.count > 65535;
      const ix = new Uint8Array((wide ? Uint32Array : Uint16Array).from(p.index).buffer);
      const n = p.count;
      return {
        attributes: {
          POSITION: acc({ ...put('position', p.position), componentType: 5122, normalized: true, count: n, type: 'VEC3', min: p.min, max: p.max }),
          NORMAL: acc({ ...put('normal', p.octed ? p.normal : encodeOctAgain(p.normal, n)), componentType: 5122, normalized: true, count: n, type: 'VEC3' }),
          TEXCOORD_0: acc({ ...put('uv', p.uv), componentType: 5123, normalized: true, count: n, type: 'VEC2' }),
          COLOR_0: acc({ ...put('color', p.color), componentType: 5121, normalized: true, count: n, type: 'VEC4' }),
        },
        indices: acc({ ...put(wide ? 'index32' : 'index', ix), componentType: wide ? 5125 : 5123, count: p.index.length, type: 'SCALAR' }),
        material: mats.get(p.slot), extras: p.extras,
      };
    });
    json.scenes[0].nodes.push(json.nodes.length);
    json.nodes.push({ name: t.key, mesh: json.meshes.length, scale: [t.scale, t.scale, t.scale], extras: { key: t.key, hash: t.hash, accent: t.accent, tris: t.tris, verts: t.verts } });
    json.meshes.push({ primitives });
  }
  const viewId = {};
  for (const [name, [stride, filter]] of Object.entries(VIEWS)) {
    const s = streams[name];
    if (!s.bytes) continue;
    const isIndex = name.startsWith('index');
    const src = Buffer.concat(s.parts);
    const count = src.length / stride;
    const enc = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(src), count, stride, isIndex ? 'TRIANGLES' : 'ATTRIBUTES', isIndex ? undefined : 1);
    const e = { buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode: isIndex ? 'TRIANGLES' : 'ATTRIBUTES', ...(filter ? { filter } : {}) };
    viewId[name] = json.bufferViews.length;
    json.bufferViews.push({ buffer: 1, byteOffset: raw, byteLength: src.length, ...(isIndex ? {} : { byteStride: stride }), target: isIndex ? 34963 : 34962, extensions: { EXT_meshopt_compression: e } });
    const pad = (4 - (enc.length % 4)) % 4;
    chunks.push(enc, new Uint8Array(pad));
    off += enc.length + pad;
    raw += src.length + ((4 - (src.length % 4)) % 4);
  }
  for (const a of json.accessors) a.bufferView = viewId[a.bufferView];
  json.buffers.push({ byteLength: off }, { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } });
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const h = Buffer.alloc(20);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + bin.length, 8); h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const h2 = Buffer.alloc(8);
  h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, js, h2, bin]);
}

/** Decoded snorm16 normals (from an existing GLB) → octahedral again. */
function encodeOctAgain(bytes, n) {
  const s = new Int16Array(bytes.buffer, bytes.byteOffset, n * 4);
  const f = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) f[i * 4 + a] = s[i * 4 + a] / 32767;
  return MeshoptEncoder.encodeFilterOct(f, n, 8, 10);
}

// ───────────────────────────── plan ─────────────────────────────

const old = new Map(levels.map((l) => [l.id, readGlb(path.join(OUT, `${l.id}.glb.gz`))]));
const all = new Map();
for (const l of levels) for (const t of l.need.values()) if (!all.has(t.key)) all.set(t.key, { ...t, hash: hashOf(t) });

if (flag('--list') || flag('--check')) {
  let bad = 0;
  for (const l of levels) {
    let ok = 0, stale = 0, missing = 0, none = 0;
    for (const t of l.need.values()) {
      const h = all.get(t.key).hash;
      const o = old.get(l.id).get(t.key);
      const st = !h ? 'procedural' : !o ? 'MISSING' : o.hash === h ? 'ok' : 'STALE';
      if (st === 'ok') ok++; else if (st === 'STALE') stale++; else if (st === 'MISSING') missing++; else none++;
      if (flag('--list')) console.log(`${l.id}  ${st.padEnd(10)} ×${String(t.count).padEnd(3)} ${t.key}${o ? `  ${o.tris} tris` : ''}`);
    }
    bad += missing + stale;
    console.log(`${l.id}: ${ok} built, ${stale} stale, ${missing} missing, ${none} without a generator`);
  }
  process.exit(flag('--check') && bad ? 1 : 0);
}

// ───────────────────────────── build ─────────────────────────────

const TPL = path.join(CACHE, 'tpl');
for (const f of fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : []) {
  const pid = +(/^jobs-(\d+)-/.exec(f)?.[1] ?? 0); // left behind by an interrupted run
  if (pid && !fs.existsSync(`/proc/${pid}`)) fs.rmSync(path.join(CACHE, f), { force: true });
}
const base = (t) => path.join(TPL, `${t.kind}-${t.hash}`);
const jobs = [];
for (const t of all.values()) {
  if (!t.hash) continue;
  const mine = !ONLY || ONLY.includes(t.kind);
  if (!mine) continue;
  const reuse = [...old.values()].some((m) => m.get(t.key)?.hash === t.hash);
  if (!flag('--force') && (fs.existsSync(base(t) + '.json') || reuse)) continue;
  jobs.push({ key: t.key, kind: t.kind, variant: t.variant, size: t.size, detail: 2, seed: seedOf(t.key), out: base(t) });
}
const failed = new Map();
const noted = [];
const t0 = Date.now();
if (jobs.length) {
  console.log(`building ${jobs.length} templates with ${Math.min(JOBS, jobs.length)} Blender process(es)…`);
  jobs.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  const queue = jobs.slice();
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(JOBS, jobs.length) }, async (_, w) => {
    // small batches keep both workers busy and survive a crashing process
    while (queue.length) {
      const batch = queue.splice(0, Math.max(1, Math.min(6, Math.ceil(queue.length / (JOBS * 2)))));
      const f = path.join(CACHE, `jobs-${process.pid}-${w}.json`);
      fs.writeFileSync(f, JSON.stringify(batch));
      const seen = new Set();
      await new Promise((res) => {
        const p = spawn('nice', ['-n', '10', PY, '-W', 'ignore', path.join(BL, 'build.py'), f], { stdio: ['ignore', 'pipe', 'pipe'] });
        let buf = '', err = '';
        p.stderr.on('data', (d) => { err += d; });
        p.stdout.on('data', (d) => {
          buf += d;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            if (!line.startsWith('{')) continue;
            const r = JSON.parse(line);
            seen.add(r.key);
            done++;
            if (r.ok && r.notes.length) noted.push(`${r.key}: ${r.notes.join('; ')}`);
            if (r.ok) console.log(`  [${done}/${jobs.length}] ${r.key}  ${r.tris} tris ${r.verts} verts  ${(r.ms / 1000).toFixed(1)} s${r.notes.length ? `  ! ${r.notes.join('; ')}` : ''}`);
            else { failed.set(r.key, r.error); console.error(`  [${done}/${jobs.length}] ${r.key} FAILED\n${r.error}`); }
          }
        });
        p.on('close', (code) => {
          for (const j of batch) if (!seen.has(j.key)) { failed.set(j.key, `Blender process ended with ${code}\n${err.slice(-2000)}`); console.error(`  ${j.key} FAILED (process ended with ${code})\n${err.slice(-1500)}`); }
          res();
        });
      });
      fs.rmSync(f, { force: true });
    }
  }));
  console.log(`built in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${failed.size} failed`);
  if (noted.length) console.log(`${noted.length} templates with notes (outside the box, gaps, budget), fix or declare them (k.overflow, k.gap):\n${noted.map((n) => `  ! ${n}`).join('\n')}`);
}

// ───────────────────────────── write ─────────────────────────────

const packed = new Map();
const outFiles = [];
for (const l of levels) {
  const tpls = [];
  let stale = 0;
  for (const key of [...l.need.keys()].sort()) {
    const t = all.get(key);
    if (!t.hash) continue;
    if (!packed.has(key)) {
      let p = null;
      if (fs.existsSync(base(t) + '.json')) p = pack(base(t), t.hash);
      else p = [...old.values()].map((m) => m.get(key)).find((o) => o?.hash === t.hash) ?? null;
      packed.set(key, p);
    }
    // not rebuilt (another kind, or failed): the previous version is better than none
    const p = packed.get(key) ?? old.get(l.id).get(key);
    if (!p) continue;
    if (p.hash !== t.hash) stale++;
    tpls.push(p);
  }
  tpls.sort((a, b) => (a.key < b.key ? -1 : 1));
  const f = path.join(OUT, `${l.id}.glb.gz`);
  if (!tpls.length) { if (fs.existsSync(f)) fs.rmSync(f); continue; }
  const glb = zlib.gzipSync(writeGlb(l.id, tpls), { level: 9 });
  if (!fs.existsSync(f) || !fs.readFileSync(f).equals(glb)) atomic(f, glb);
  outFiles.push(f);
  const inst = [...l.need.values()].reduce((s, t) => { const p = tpls.find((x) => x.key === t.key); return p ? [s[0] + p.tris * t.count, s[1] + p.verts * t.count, s[2] + t.count] : s; }, [0, 0, 0]);
  for (const t of tpls) if (t.tris > 25000) console.log(`  ! ${l.id}: ${t.key} has ${t.tris} triangles, 25000 are allowed (tests/decor-glb.test.ts)`);
  const top = tpls.map((t) => [t.key, t.verts]).sort((a, b) => b[1] - a[1])[0];
  console.log(`${l.id}: ${tpls.length}/${l.need.size} templates, ${mb(glb.length)}${glb.length > 5e6 ? ' (OVER the 5 MB budget)' : ''}, placed ${inst[2]}/${l.items} items = ${(inst[0] / 1000).toFixed(0)}k tris, ${(inst[1] / 1000).toFixed(0)}k vertices${stale ? `, ${stale} stale` : ''}  (heaviest ${top[0]}: ${top[1]} vertices)`);
}

// ───────────────────────────── manifest ─────────────────────────────

if (!DIST) spawnSync(process.execPath, [path.join(HERE, 'manifest.mjs')], { stdio: 'inherit' });
else {
  const mf = path.join(GFX, 'manifest.json');
  const m = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : {};
  for (const f of fs.readdirSync(OUT).filter((x) => x.endsWith('.glb.gz'))) m[`decor/${f}`] = createHash('sha256').update(fs.readFileSync(path.join(OUT, f))).digest('hex').slice(0, 10);
  atomic(mf, JSON.stringify(m, null, 1) + '\n');
}
if (failed.size) process.exitCode = 1;
