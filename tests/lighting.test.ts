/**
 * Baked lighting: codec round trip, lightmap layout (deterministic, no overlaps, padding) and freshness of
 * the bakes that ship with the campaign levels.
 */
// @ts-expect-error this project has no node types
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeScb, encodeScb, fromHalf, packRGB9E5, readScbHeader, unpackRGB9E5, type ScbSource } from '../src/lighting/codec';
import { layoutStatic } from '../src/lighting/layout';
import { defHash } from '../src/lighting/receivers';
import { bakeInputs, staleInputs, type BakeInputs } from '../src/lighting/inputs';
import { beamsOf } from '../src/lighting/level';
import { ATTRS, buildLods, lodReady } from '../src/render/lod';
import type { LevelDef } from '../src/types';
import { LEVELS, DEV_LEVELS } from '../src/levels';

const manifest = JSON.parse(fs.readFileSync(new URL('../public/gfx/manifest.json', import.meta.url), 'utf8')) as Record<string, string>;

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Smooth HDR gradients with a hard edge, a black area and unused texels: what a lightmap looks like. */
function synthetic(): ScbSource {
  const w = 96;
  const h = 64;
  const lmL0 = new Float32Array(w * h * 3);
  const lmL1 = new Float32Array(w * h * 3);
  const lmValid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = (x < 48 ? 0.02 : 1.6) * Math.exp(Math.sin(x * 0.11) + Math.cos(y * 0.07)) * (y < 6 ? 0 : 1);
      lmL0.set([v, v * 0.9, v * (0.6 + 0.3 * Math.sin(y * 0.1))], i * 3);
      const a = x * 0.05;
      lmL1.set([0.7 * Math.sin(a), 0.7 * Math.cos(a), 0.2], i * 3);
      lmValid[i] = x > 90 ? 0 : 1;
    }
  }
  const n = 500;
  const vtxL0 = new Float32Array(n * 3);
  const vtxL1 = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = 0.3 + 0.25 * Math.sin(i * 0.7);
    vtxL0.set([v, v, v * 1.2], i * 3);
    vtxL1.set([0, 0.5, -0.5], i * 3);
  }
  const dims: [number, number, number] = [7, 4, 5];
  const c = dims[0] * dims[1] * dims[2];
  const volL0 = new Float32Array(c * 3).map((_, i) => 0.1 + (i % 17) * 0.05);
  const volL1 = new Float32Array(c * 3).fill(0.25);
  return {
    levelId: 'sc-test', geomHash: 'g', layoutHash: 'l', defHash: 'd', lightmap: { width: w, height: h }, vertexCount: n,
    volume: { min: [0, 0, 0], max: [3.5, 2, 2.5], dims }, meta: { hello: 'world' },
    lmL0, lmL1, lmValid, vtxL0, vtxL1, volL0, volL1, volValid: new Uint8Array(c).fill(1),
  };
}

describe('scb codec', () => {
  it('stores RGB9E5 with less than 1 % error', () => {
    for (const c of [[0, 0, 0], [0.001, 0.002, 0.0005], [1, 1, 1], [0.25, 3, 60], [200, 100, 5]] as const) {
      const u = unpackRGB9E5(packRGB9E5(c[0], c[1], c[2]));
      const m = Math.max(...c);
      for (let k = 0; k < 3; k++) expect(Math.abs(u[k] - c[k])).toBeLessThanOrEqual(m * 0.004 + 1e-7);
    }
  });

  it('round-trips lightmap, vertices and volume without visible error', () => {
    const src = synthetic();
    const file = encodeScb(src);
    const { header } = readScbHeader(file);
    expect(header.levelId).toBe('sc-test');
    expect(header.layoutHash).toBe('l');
    expect(header.meta).toMatchObject({ hello: 'world' });
    const d = decodeScb(file);
    expect(d.lm0.length).toBe(96 * 64);
    let worst = 0;
    for (let i = 0; i < d.lm0.length; i++) {
      if (!src.lmValid[i]) continue;
      const a = lum(src.lmL0[i * 3], src.lmL0[i * 3 + 1], src.lmL0[i * 3 + 2]);
      const b = lum(...(unpackRGB9E5(d.lm0[i]) as [number, number, number]));
      if (a < 0.002) expect(b).toBeLessThan(0.004);
      else worst = Math.max(worst, Math.abs(Math.log2(b / a)));
      for (let k = 0; k < 3; k++) expect(Math.abs((d.lm1[i * 4 + k] / 255) * 2 - 1 - src.lmL1[i * 3 + k])).toBeLessThan(0.05);
    }
    expect(worst).toBeLessThan(0.05); // stops
    for (let i = 0; i < src.vertexCount; i++) {
      expect(Math.abs(fromHalf(d.vtx0[i * 4]) - src.vtxL0[i * 3])).toBeLessThan(0.02);
      expect(Math.abs(d.vtx1[i * 4 + 1] / 127 - 0.5)).toBeLessThan(0.04);
    }
    for (let i = 0; i < d.vol0.length; i++) {
      const u = unpackRGB9E5(d.vol0[i]);
      expect(Math.abs(u[0] - src.volL0[i * 3])).toBeLessThan(0.05);
    }
  });

  it('does not let nearly black texels tint the light next to them', () => {
    const src = synthetic();
    const w = 96;
    // a dim, saturated red strip (light caught under a brass sill) on an evenly white wall
    for (let y = 0; y < 64; y++) for (let x = 0; x < w; x++) src.lmL0.set(y >= 30 && y <= 32 ? [0.004, 0.0002, 0] : [1, 1, 1], (y * w + x) * 3);
    src.lmValid.fill(1);
    const d = decodeScb(encodeScb(src));
    for (let y = 8; y < 60; y++) {
      if (y >= 30 && y <= 32) continue;
      const u = unpackRGB9E5(d.lm0[y * w + 40]);
      expect(u[0] / u[1], `row ${y}`).toBeLessThan(1.04);
    }
  });

  it('refuses broken files instead of returning wrong light', () => {
    const file = encodeScb(synthetic());
    expect(() => decodeScb(file.slice(0, 20))).toThrow();
    for (const f of [0.3, 0.6, 0.95]) expect(() => decodeScb(file.slice(0, Math.floor(file.length * f))), `cut at ${f}`).toThrow();
    // what a static host answers for a missing file
    expect(() => decodeScb(new TextEncoder().encode('<!doctype html><html><body>Not found</body></html>'))).toThrow();
  });
});

describe('lightmap layout', () => {
  for (const { level } of [...LEVELS, ...DEV_LEVELS]) {
    it(`${level.id}: charts stay apart and fit`, { timeout: 30_000 }, () => {
      const L = layoutStatic(level);
      expect(L.width).toBeLessThanOrEqual(2048);
      expect(L.height).toBeLessThanOrEqual(2048);
      expect(L.texelsPerMetre).toBeGreaterThan(5);
      const owner = new Int32Array(L.width * L.height).fill(-1);
      let chart = 0;
      let clash = 0;
      let off = 0;
      for (const s of L.solids) {
        const uv = s.uv1;
        // a chart = all triangles that share vertices
        const group = new Int32Array(uv.length / 2).map((_, i) => i);
        const root = (i: number): number => { while (group[i] !== i) i = group[i]; return i; };
        for (let t = 0; t < s.indices.length; t += 3) for (const k of [1, 2]) group[root(s.indices[t + k])] = root(s.indices[t]);
        const boxes = new Map<number, [number, number, number, number]>();
        for (let i = 0; i < group.length; i++) {
          const u = uv[i * 2] * L.width - 0.5;
          const v = uv[i * 2 + 1] * L.height - 0.5;
          const r = boxes.get(root(i)) ?? [Infinity, -Infinity, Infinity, -Infinity];
          boxes.set(root(i), [Math.min(r[0], u), Math.max(r[1], u), Math.min(r[2], v), Math.max(r[3], v)]);
        }
        for (const [x0, x1, y0, y1] of boxes.values()) {
          if (x1 - x0 < 1e-3 || y1 - y0 < 1e-3) continue; // hidden: shares the dead texel
          for (const e of [x0, x1, y0, y1]) if (Math.abs(e - Math.round(e)) > 0.02) off++;
          chart++;
          // the chart plus one texel around it belongs to nobody else (two free texels between charts)
          for (let y = Math.max(0, Math.round(y0) - 1); y <= Math.min(L.height - 1, Math.round(y1) + 1); y++) {
            for (let x = Math.max(0, Math.round(x0) - 1); x <= Math.min(L.width - 1, Math.round(x1) + 1); x++) {
              const i = y * L.width + x;
              if (owner[i] >= 0) clash++;
              owner[i] = chart;
            }
          }
        }
      }
      expect(chart).toBeGreaterThan(5);
      expect(off).toBe(0);
      expect(clash).toBe(0);
    });
  }

  it('is deterministic', () => {
    const def = LEVELS[0].level;
    const a = layoutStatic(def);
    const b = layoutStatic(JSON.parse(JSON.stringify(def)) as typeof def);
    expect(b.hash).toBe(a.hash);
    expect(b.width).toBe(a.width);
  });
});

describe('shipped bakes', () => {
  const dir = new URL('../public/gfx/bake/', import.meta.url);
  for (const { level } of LEVELS) {
    const file = new URL(`${level.id}.scb`, dir);
    it.skipIf(!fs.existsSync(file))(`${level.id} is up to date`, () => {
      const { header } = readScbHeader(new Uint8Array(fs.readFileSync(file)));
      const hint = `run: node scripts/gfx/bake.mjs ${level.id}`;
      expect(header.layoutHash, `lightmap layout changed, ${hint}`).toBe(layoutStatic(level).hash);
      // files from before inputs.ts know nothing about presets, finishes and colours
      const inputs = header.meta.inputs as BakeInputs | undefined;
      expect(header.defHash, `level definition changed, ${hint}`).toBe(defHash(level, !inputs));
      if (inputs) expect(staleInputs(level, inputs, manifest[`decor/${level.id}.glb.gz`] ?? null), hint).toEqual([]);
    });
  }

  it('are all of the same generation', () => {
    const have = LEVELS.map((l) => new URL(`${l.level.id}.scb`, dir)).filter((f) => fs.existsSync(f)).map((f) => !!readScbHeader(new Uint8Array(fs.readFileSync(f))).header.meta.inputs);
    expect(new Set(have).size, 'some bakes are older than others, run: node scripts/gfx/bake.mjs').toBeLessThanOrEqual(1);
  });
});

describe('bake inputs', () => {
  const level = LEVELS[0].level;
  const base = bakeInputs(level, ['oak', 'plaster'], 'abc');
  const changed = (patch: Partial<LevelDef>): LevelDef => ({ ...level, ...patch });

  it('are the same for the same sources', () => {
    expect(staleInputs(level, base, 'abc')).toEqual([]);
    expect(staleInputs(level, JSON.parse(JSON.stringify(base)) as BakeInputs, 'abc')).toEqual([]);
  });
  it('notice presets, finishes, colours and models', () => {
    expect(staleInputs(changed({ lighting: 'evening' }), base, 'abc')).toContain('lighting preset');
    expect(staleInputs(changed({ solids: level.solids.map((s, i) => (i ? s : { ...s, finish: 'brick' as const })) }), base, 'abc')).toContain('finishes');
    expect(staleInputs(level, base, 'xyz')).toContain('decor models');
    expect(staleInputs(level, { ...base, sets: { oak: [0.9, 0.1, 0.1] } }, 'abc')).toEqual(['colour of texture set oak']);
  });
  it('ignore what is only the look of the picture', () => {
    const v = { ...level.visual };
    expect(defHash(changed({ visual: { ...v, exposure: 1.2, volumetric: 2, grade: { contrast: 1.1 } } }))).toBe(defHash(changed({ visual: v })));
    expect(defHash(changed({ visual: { ...v, sky: 3 } }))).not.toBe(defHash(changed({ visual: v })));
  });
});

describe('visible beams', () => {
  it('end at the first solid and leave out lamps without a beam', () => {
    const def = {
      ...LEVELS[0].level,
      solids: [{ pos: [0, -0.5, 0], size: [10, 1, 10], material: 'tile' }],
      visual: { lights: [{ kind: 'spot', pos: [0, 3, 0], intensity: 20 }, { kind: 'spot', pos: [0, 3, 0], intensity: 20, beam: 0 }, { kind: 'point', pos: [0, 3, 0], intensity: 20 }] },
    } as unknown as LevelDef;
    const cones = beamsOf(def);
    expect(cones).toHaveLength(1);
    expect(cones[0].length).toBeGreaterThan(3);
    expect(cones[0].length).toBeLessThan(3.6);
  });
});

describe('levels of detail', () => {
  it('keep flat surfaces flat, stay within the error and keep a light gradient', async () => {
    expect(await lodReady()).toBe(true);
    // a 4 × 4 m sheet, finely divided, with a bright spot baked into it
    const n = 65;
    const position = new Float32Array(n * n * 3);
    const attributes = new Float32Array(n * n * ATTRS);
    const index: number[] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      position.set([(x / (n - 1)) * 4, 0, (y / (n - 1)) * 4], i * 3);
      attributes.set([0, 1, 0, 0.7, 0.7, 0.7, Math.exp(-((x - 20) ** 2 + (y - 20) ** 2) / 60)], i * ATTRS);
      if (x < n - 1 && y < n - 1) index.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
    }
    const job = { id: 0, position, attributes, index: Uint32Array.from(index), pieces: [{ start: 0, count: index.length }] };
    const { levels } = buildLods(job);
    expect(levels[0].length).toBeGreaterThan(0);
    let last = index.length;
    let error = 0;
    for (const l of levels[0]) {
      expect(l.index.length).toBeLessThan(last * 0.76);
      expect(l.error).toBeGreaterThan(error);
      last = l.index.length;
      error = l.error;
    }
    // vertices near the spot survive
    const near = [...new Set(levels[0][0].index)].filter((i) => Math.hypot((i % n) - 20, Math.floor(i / n) - 20) < 14).length;
    expect(near).toBeGreaterThan(20);
  });
});
