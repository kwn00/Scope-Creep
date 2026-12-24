/**
 * The modelled part of the title scene: public/gfx/decor/sc-title.set.gz (writer: scripts/title/build.mjs). Geometry per
 * material slot of the decor library, in world coordinates. Nothing is shown when the file is missing: the title then
 * uses its still picture.
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { slotMaterial, slotTextureSets, type DecorSlot } from '../art/decor/materials';
import { addSetProvider } from '../art/materials';
import { hasAsset, loadBinary, registerPreloader, wasUndelivered } from '../assets';
import { TITLE_ID } from './level';

const FILE = 'decor/sc-title.set.gz';

interface Stream { at: number; len: number; count: number; stride: number; mode: string; filter?: string }
interface MeshInfo {
  name: string; slot: string; vertices: number; indices: number;
  pos: [number, number, number, number]; uv: [number, number, number, number]; col: number;
  streams: Record<'position' | 'normal' | 'uv' | 'color' | 'index', Stream>;
}
interface Part { name: string; slot: DecorSlot; geometry: THREE.BufferGeometry }

let parts: Part[] | null = null;
let pending: Promise<void> | null = null;

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const h = new Uint8Array(buf, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;
  if (typeof DecompressionStream !== 'undefined') return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
  return gunzipSync(new Uint8Array(buf)).slice().buffer as ArrayBuffer;
}

/** @internal exported for the tests. */
export async function parseSet(file: ArrayBuffer): Promise<Part[]> {
  const buf = await gunzip(file);
  const bytes = new Uint8Array(buf);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'SCT1') throw new Error('not a title set');
  const jl = new DataView(buf).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + jl))) as { meshes: MeshInfo[] };
  const body = bytes.subarray(8 + jl);
  await MeshoptDecoder.ready;
  const read = (s: Stream): ArrayBuffer => {
    const out = new Uint8Array(s.count * s.stride);
    MeshoptDecoder.decodeGltfBuffer(out, s.count, s.stride, body.subarray(s.at, s.at + s.len), s.mode, s.filter);
    return out.buffer;
  };
  return head.meshes.map((m) => {
    const n = m.vertices;
    const P = new Uint16Array(read(m.streams.position));
    const N = new Int8Array(read(m.streams.normal));
    const U = new Uint16Array(read(m.streams.uv));
    const C = new Uint8Array(read(m.streams.color));
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        pos[i * 3 + c] = m.pos[c] + (P[i * 4 + c] / 65535) * m.pos[3];
        nrm[i * 3 + c] = N[i * 4 + c] / 127;
        const v = C[i * 4 + c] / 255;
        col[i * 3 + c] = v * v * m.col;
      }
      uv[i * 2] = m.uv[0] + (U[i * 2] / 65535) * m.uv[2];
      uv[i * 2 + 1] = m.uv[1] + (U[i * 2 + 1] / 65535) * m.uv[3];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ix = read(m.streams.index);
    g.setIndex(new THREE.BufferAttribute(m.streams.index.stride === 4 ? new Uint32Array(ix) : new Uint16Array(ix), 1));
    return { name: m.name, slot: m.slot as DecorSlot, geometry: g };
  });
}

function load(): Promise<void> {
  return (pending ??= (async () => {
    const file = hasAsset(FILE) ? await loadBinary(FILE) : null;
    if (file) parts = await parseSet(file);
    else if (wasUndelivered(FILE)) pending = null; // the network's fault: the next visit to the title tries again
  })().catch((err) => {
    console.warn('[title] set not available', err);
  }));
}

registerPreloader('title', async (def) => {
  if (def.id === TITLE_ID) await load();
});
addSetProvider(async (def) => {
  if (def.id !== TITLE_ID) return [];
  await load();
  return slotTextureSets((parts ?? []).map((p) => p.slot));
});

export function titleSetReady(): boolean {
  return parts !== null;
}

/** Meshes of the set, or null without the file. The geometry stays in memory for the next visit. */
export function buildTitleSet(): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group();
  group.name = 'title-set';
  for (const p of parts) {
    const mesh = new THREE.Mesh(p.geometry, slotMaterial(p.slot));
    mesh.name = `title:${p.name}:${p.slot}`;
    const clear = p.slot === 'clear';
    mesh.castShadow = !clear && p.slot !== 'glow';
    mesh.receiveShadow = !clear && p.slot !== 'glow';
    if (clear) mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  group.matrixAutoUpdate = false;
  return group;
}
