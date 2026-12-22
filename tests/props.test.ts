/**
 * The shipped hero props (public/gfx/props): every model must match its frozen collider, use known shading
 * slots, stay inside the budget, and the procedural fallback must keep working without them.
 */
// @ts-expect-error this project has no node types
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { finishGeometry, HERO_KINDS, heroAsset, heroMaterial, heroPlanned, levelPropKinds, SLOTS, type HeroAsset, type HeroInfo } from '../src/art/heroProps';
import { PROP_CATALOG } from '../src/catalog';
import { LEVELS } from '../src/levels';
import type { PropKind } from '../src/types';

const DIR = 'public/gfx/props';
const manifest = JSON.parse(fs.readFileSync('public/gfx/manifest.json', 'utf8')) as Record<string, string>;

/** Parts that leave the collider on purpose (metres at scale 1): soft or thin things a hand would bend. */
const POKES: Partial<Record<PropKind, { max: Partial<Record<'x' | 'y' | 'z', number>>; why: string }>> = {
  mug: { max: { x: 0.036 }, why: 'handle' },
  mvp: { max: { y: 0.008, x: 0.004, z: 0.004 }, why: 'ribbon and bow' },
  crate: { max: { x: 0.0035 }, why: 'tape ends' },
};

function halfExtents(kind: PropKind): THREE.Vector3 {
  const c = PROP_CATALOG[kind].collider;
  if (c.shape === 'box') return new THREE.Vector3(...c.half);
  if (c.shape === 'ball') return new THREE.Vector3(c.radius, c.radius, c.radius);
  return new THREE.Vector3(c.radius, c.halfHeight, c.radius);
}

interface Loaded {
  info: HeroInfo;
  parts: { slot: string; geometry: THREE.BufferGeometry }[];
}

const cache = new Map<PropKind, Promise<Loaded>>();
function load(kind: PropKind): Promise<Loaded> {
  let p = cache.get(kind);
  if (!p) {
    p = (async () => {
      const b = fs.readFileSync(`${DIR}/${kind}.glb`) as Uint8Array;
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
      const out: Loaded = { info: {}, parts: [] };
      gltf.scene.traverse((o) => {
        if (o.userData.hero) out.info = o.userData.hero as HeroInfo;
        const m = o as THREE.Mesh;
        if (m.isMesh) out.parts.push({ slot: (m.material as THREE.Material).name, geometry: m.geometry });
      });
      return out;
    })();
    cache.set(kind, p);
  }
  return p;
}

describe('hero props', () => {
  it('ships a complete, versioned set within the budget', () => {
    let total = 0;
    for (const f of fs.readdirSync(DIR) as string[]) {
      total += fs.statSync(`${DIR}/${f}`).size;
      expect(manifest[`props/${f}`], `${f} is missing from the manifest (npm run gfx:manifest)`).toBeTruthy();
    }
    for (const kind of HERO_KINDS) {
      for (const f of [`${kind}.glb`, `${kind}.albedo.ktx2`, `${kind}.normal.ktx2`, `${kind}.orm.ktx2`]) expect(fs.existsSync(`${DIR}/${f}`), f).toBe(true);
      for (const s of Object.values(SLOTS[kind]!)) expect(fs.existsSync(`${DIR}/detail-${s.detail}.ktx2`), s.detail).toBe(true);
    }
    expect(total / 1e6).toBeLessThan(8.4);
  });

  it.each([...HERO_KINDS])('%s matches its collider', async (kind) => {
    const { parts } = await load(kind);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    let far = 0;
    let low = Infinity;
    let tris = 0;
    for (const { geometry } of parts) {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        box.expandByPoint(v);
        far = Math.max(far, v.length());
        low = Math.min(low, v.y);
      }
      tris += geometry.index!.count / 3;
    }
    const half = halfExtents(kind);
    const poke = POKES[kind]?.max ?? {};
    for (const a of ['x', 'y', 'z'] as const) {
      const tol = Math.max(half[a] * 0.012, 0.0004);
      expect(box.max[a], `+${a}`).toBeLessThanOrEqual(half[a] + Math.max(tol, poke[a] ?? 0));
      expect(-box.min[a], `-${a}`).toBeLessThanOrEqual(half[a] + Math.max(tol, poke[a] ?? 0));
      // … and no gap between the visible skin and the collider (the duck is a duck, not a ball)
      if (kind !== 'duck') expect(Math.max(box.max[a], -box.min[a]), `gap ${a}`).toBeGreaterThanOrEqual(half[a] * 0.99);
    }
    // everything stands on the bottom of its collider: neither floating nor sunk into the floor
    expect(Math.abs(low + half.y)).toBeLessThan(half.y * 0.015);
    if (PROP_CATALOG[kind].collider.shape === 'ball') expect(far).toBeLessThan(half.x * 1.12);
    expect(tris).toBeLessThan(22000);
  });

  it.each([...HERO_KINDS])('%s has valid shading data', async (kind) => {
    const { parts, info } = await load(kind);
    expect(parts.length).toBeGreaterThan(0);
    for (const { slot, geometry } of parts) {
      expect(Object.keys(SLOTS[kind]!), `slot ${slot}`).toContain(slot);
      const uv = geometry.getAttribute('uv');
      const n = geometry.getAttribute('normal');
      expect(uv.count).toBe(geometry.getAttribute('position').count);
      const l = new THREE.Vector3();
      for (let i = 0; i < n.count; i += 7) {
        l.fromBufferAttribute(n, i);
        expect(l.length()).toBeGreaterThan(0.95);
        expect(Number.isFinite(uv.getX(i)) && uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1).toBe(true);
      }
    }
    if (parts.some((p) => p.geometry.getAttribute('uv1'))) {
      expect(info.ink?.aspect).toBeGreaterThan(0);
      for (const r of Object.values(info.ink!.regions)) {
        expect(r[0] + r[2]).toBeLessThanOrEqual(1.0001);
        expect(r[1] + r[3]).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it('winds every triangle outwards', async () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
    for (const kind of HERO_KINDS) {
      let bad = 0;
      let all = 0;
      for (const { geometry } of (await load(kind)).parts) {
        const p = geometry.getAttribute('position'), q = geometry.getAttribute('normal'), ix = geometry.index!;
        for (let i = 0; i < ix.count; i += 3) {
          a.fromBufferAttribute(p, ix.getX(i));
          b.fromBufferAttribute(p, ix.getX(i + 1));
          c.fromBufferAttribute(p, ix.getX(i + 2));
          e.subVectors(b, a).cross(f.subVectors(c, a));
          if (e.length() < 1e-9) continue;
          n.fromBufferAttribute(q, ix.getX(i));
          n.add(f.fromBufferAttribute(q, ix.getX(i + 1))).add(f.fromBufferAttribute(q, ix.getX(i + 2)));
          all++;
          if (e.dot(n) < 0) bad++;
        }
      }
      expect(bad / all, `${kind}: ${bad} of ${all} triangles`).toBeLessThan(0.002);
    }
  });

  it('knows which models a level needs', () => {
    for (const { level: def } of LEVELS) {
      const kinds = levelPropKinds(def);
      for (const p of def.props) expect(kinds).toContain(p.kind);
      for (const k of kinds) expect(SLOTS[k], k).toBeTruthy();
    }
  });

  it('falls back when nothing is loaded and keeps its shading through clones and later hooks', async () => {
    expect(heroAsset('crate')).toBeNull();
    expect(heroPlanned('crate')).toBe(false); // the manifest is not reachable here
    const { parts, info } = await load('crate');
    for (const p of parts) finishGeometry(p.geometry);
    const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const asset: HeroAsset = { kind: 'crate', info, parts, albedo: tex, normal: tex, orm: null };
    for (const tier of [0, 1, 2, 3]) {
      const m = heroMaterial(asset, 'board', tier, null);
      const run = (mat: THREE.Material): { frag: string; calls: number } => {
        const lib = THREE.ShaderLib[(mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? 'physical' : 'standard'];
        const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
        mat.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
        for (const u of ['uHpOrm', 'uHpDetail', 'uHpK']) expect(shader.uniforms).toHaveProperty(u);
        return { frag: shader.fragmentShader, calls: shader.fragmentShader.split('uniform sampler2D uHpOrm').length - 1 };
      };
      expect(run(m).calls).toBe(1);
      const c = m.clone();
      let hooked = 0;
      const prev = c.onBeforeCompile;
      c.onBeforeCompile = (s, r) => {
        prev.call(c, s, r);
        hooked++;
      };
      expect(run(c).calls).toBe(1); // wrapped hooks must not patch twice
      expect(hooked).toBe(1);
      expect(c.customProgramCacheKey()).toContain('hero:');
      expect(run(m).frag).toContain('hpDet');
    }
  });
});
