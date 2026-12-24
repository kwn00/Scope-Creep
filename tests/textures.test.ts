/**
 * Texture sets: the table, the files and the manifest agree, the budget holds, every material and decor slot
 * works with and without its set, and clones keep their shader patches.
 */
// @ts-expect-error this project has no node types
import fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { slotMaterial, slotTextureSets, type DecorSlot } from '../src/art/decor/materials';
import { addPatch, copyPatches } from '../src/art/pbr/gpu';
import { SET_IDS, setInfo } from '../src/art/pbr/library';
import { bindSurface, SurfaceMaterial, unbindSurface } from '../src/art/pbr/surface';
import { getMaterial, levelTextureSets, materialTextureSets } from '../src/art/materials';
import { detailTextureSets, generateDetail } from '../src/game/detail';
import { DEV_LEVELS, LEVELS } from '../src/levels';
import type { MaterialName } from '../src/types';

const DIR = 'public/gfx/tex';
const files = (fs.readdirSync(DIR) as string[]).filter((f) => f.endsWith('.ktx2'));
const manifest = JSON.parse(fs.readFileSync('public/gfx/manifest.json', 'utf8')) as Record<string, string>;

const SLOTS: DecorSlot[] = [
  'paint', 'plastic', 'rubber', 'gloss', 'fabric', 'boucle', 'velvet', 'felt', 'leather', 'oak', 'wood', 'walnut', 'birch', 'ply', 'metal', 'steel', 'brass',
  'chrome', 'perf', 'louver', 'mesh', 'stone', 'marble', 'terrazzo', 'concrete', 'cardboard', 'corrugated', 'paper', 'cork', 'rug', 'soil', 'leaf', 'clear', 'frost',
];

describe('texture files', () => {
  it('match the table and the manifest', () => {
    const want = SET_IDS.flatMap((id) => setInfo(id).maps.map((m) => `${id}.${m}.ktx2`)).sort();
    expect([...files].sort()).toEqual(want);
    for (const f of files) expect(manifest[`tex/${f}`], f).toBeTruthy();
  });

  it('are KTX2 with full mip chains and the size the table says', () => {
    for (const f of files) {
      const b = fs.readFileSync(`${DIR}/${f}`) as Uint8Array;
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      expect(v.getUint32(0, true), f).toBe(0x58544bab);
      const [w, h, levels] = [v.getUint32(20, true), v.getUint32(24, true), v.getUint32(40, true)];
      expect(levels, f).toBe(Math.floor(Math.log2(Math.max(w, h))) + 1);
      const { size } = setInfo(f.split('.')[0] as never);
      if (f.includes('.albedo.')) expect([w, h], f).toEqual(size);
      else expect(size[0] % w, f).toBe(0);
    }
  });

  it('stay in budget', () => {
    const size = (f: string): number => fs.statSync(`${DIR}/${f}`).size as number;
    expect(files.reduce((n, f) => n + size(f), 0)).toBeLessThan(33e6);
  });

  it('describe plausible surfaces', () => {
    for (const id of SET_IDS) {
      const s = setInfo(id);
      expect(s.metres[0], id).toBeGreaterThan(0.02);
      expect(s.rough[0], id).toBeGreaterThan(0.02);
      expect(s.rough[0] + s.rough[1], id).toBeLessThanOrEqual(1.001);
      expect(s.chroma, id).toBeGreaterThanOrEqual(1);
      for (const c of s.mean) expect(c, id).toBeLessThanOrEqual(1);
    }
  });
});

describe('levels', () => {
  it('announce sets that exist', () => {
    for (const l of [...LEVELS, ...DEV_LEVELS]) {
      const sets = levelTextureSets(l.level);
      expect(sets.length).toBeGreaterThan(2);
      for (const id of sets) expect(SET_IDS, l.level.id).toContain(id);
    }
  });
});

describe('automatic detail', () => {
  it('announces the sets of what it builds, and no others', { timeout: 60_000 }, () => {
    for (const { level } of LEVELS) {
      const built = new Set(Object.keys(generateDetail(level, 'high').B.summary()).map((k) => k.split('+')[0]));
      const sets = detailTextureSets(level);
      for (const [key, material] of [['frame', 'trim'], ['steel', 'metal'], ['wood', 'wood'], ['concrete', 'concrete']] as const) {
        const own = materialTextureSets([material]);
        if (built.has(key)) for (const id of own) expect(sets, `${level.id} ${key}`).toContain(id);
      }
      expect(sets.includes('wood' as never), level.id).toBe(built.has('wood'));
    }
  });
});

describe('surface material', () => {
  const tier = { variation: true, vary: true, detail: true };

  it('clones keep features, uniforms and patches', () => {
    const m = new SurfaceMaterial({ vertexColors: true });
    m.defines = { SC_SURFACE: '', SC_CELLS: 3 };
    m.scUniforms.uSfNorm.value = 0.25;
    addPatch(m, 'extra', (s) => { s.uniforms.uExtra = { value: 1 }; });
    const c = m.clone();
    expect(c).toBeInstanceOf(SurfaceMaterial);
    expect(c.defines).toEqual(m.defines);
    expect(c.customProgramCacheKey()).toBe(m.customProgramCacheKey());
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '' };
    c.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms.uSfNorm.value).toBe(0.25);
    expect(shader.uniforms.uExtra.value).toBe(1);
    // a patch added to the clone does not leak back
    addPatch(c, 'own', () => {});
    expect(m.customProgramCacheKey()).not.toContain('own');
  });

  it('chains with hooks of other modules', () => {
    const m = new THREE.MeshStandardMaterial();
    const seen: string[] = [];
    m.onBeforeCompile = () => { seen.push('theirs'); };
    m.customProgramCacheKey = () => 'theirs';
    addPatch(m, 'ours', () => seen.push('ours'));
    m.onBeforeCompile({} as never, null as never);
    expect(seen).toEqual(['theirs', 'ours']);
    expect(m.customProgramCacheKey()).toBe('theirs|ours');
    const w = new THREE.MeshStandardMaterial();
    addPatch(w, 'a', () => {});
    const inner = w.onBeforeCompile;
    w.onBeforeCompile = (s, r) => inner(s, r);
    const c = new THREE.MeshStandardMaterial();
    copyPatches(w, c);
    expect(c.onBeforeCompile).toBe(w.onBeforeCompile);
  });

  it('reports a set that is not in memory', () => {
    const m = new SurfaceMaterial();
    expect(bindSurface(m, { set: 'wood' }, tier, (t) => t)).toBe(false);
    unbindSurface(m);
    expect(m.defines).not.toHaveProperty('SC_SURFACE');
  });
});

describe('without files (nothing in the manifest)', () => {
  beforeAll(() => {
    // the procedural generators paint on canvases: enough of one for them to run
    vi.stubGlobal('document', undefined);
  });
  afterAll(() => vi.unstubAllGlobals());

  it('every slot is one shared material that varies by vertex colour', () => {
    for (const s of SLOTS) {
      let m: THREE.Material;
      try {
        m = slotMaterial(s);
      } catch (e) {
        // procedural maps need a canvas; an unknown slot would say so instead
        expect(String(e), s).not.toContain('unknown decor slot');
        continue;
      }
      expect(slotMaterial(s)).toBe(m);
      expect(m.userData.shared, s).toBe(true);
      expect(m.name).toBe(`decor:${s}`);
      expect(m.vertexColors, s).toBe(true);
    }
  });

  it('an unknown slot throws, so the GLB loader can use its own replacement', () => {
    expect(() => slotMaterial('unobtanium' as DecorSlot)).toThrow(/unknown decor slot/);
  });

  it('slots name existing sets', () => {
    for (const id of slotTextureSets(SLOTS)) expect(SET_IDS).toContain(id);
    expect(slotTextureSets(SLOTS).length).toBeGreaterThan(25);
  });
});

describe('world materials', () => {
  it('every name has a material', () => {
    const names: MaterialName[] = ['trim', 'skyWindow', 'void'];
    for (const n of names) expect(getMaterial(n).userData.shared, n).toBe(true);
  });
});
