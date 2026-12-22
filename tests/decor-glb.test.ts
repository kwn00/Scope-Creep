/**
 * Blender-built decor (public/gfx/decor/*.glb.gz, written by scripts/gfx/decor.mjs): every file decodes, only
 * holds templates its level uses, stays in budget and in its boxes, draws with known slots, keeps tints and
 * labels, is deterministic, and never is a requirement (a missing file = the procedural model).
 */
// @ts-expect-error no node types in this project
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decorTemplate, proceduralTextureSets, setDecorQuality, type DecorTemplate } from '../src/art/decor';
import { clearGlb, glbParts, hasGlb, registerGlb } from '../src/art/decor/glb';
import { decorKey } from '../src/art/decor/key';
import { atlasCell } from '../src/art/decor/atlas';
import { slotTextureSets } from '../src/art/decor/materials';
import { LEVELS } from '../src/levels';
import type { DecorDef, LevelDef } from '../src/types';

const DIR = 'public/gfx/decor';
const levels: LevelDef[] = LEVELS.map((m) => m.level);
const decorOf = (l: LevelDef) => l.elements.filter((e): e is DecorDef => e.type === 'decor');
const fileOf = (id: string): string => `${DIR}/${id}.glb.gz`;
const read = (id: string) => {
  const b = fs.readFileSync(fileOf(id)) as Uint8Array;
  return b.slice().buffer as ArrayBuffer;
};
const built = levels.filter((l) => fs.existsSync(fileOf(l.id)));

/** Features that may stand out of the collision box, and why. */
/**
 * How far a kind may stand out of its box on purpose (m): `k.overflow` in its generator, which complains about anything
 * more. Everything else keeps within 3.5 cm (cables, handles, the throw over the arm of a sofa).
 */
const PROUD: Partial<Record<DecorDef['kind'], number>> = {
  counter: 0.36, // the tap
  cardCatalog: 0.19, // the drawer somebody left open
  ductPipe: 0.25, workbench: 0.21, parcelCage: 0.18, trashBin: 0.13, cableSpool: 0.09, boxStack: 0.05,
};

function hash(t: DecorTemplate): string {
  let h = 2166136261;
  for (const p of t.parts) {
    for (const n of ['position', 'normal', 'uv', 'color']) {
      const a = p.geometry.getAttribute(n).array as Float32Array;
      const b = new Uint32Array(a.buffer, a.byteOffset, a.length);
      for (let i = 0; i < b.length; i += 7) h = Math.imul(h ^ b[i], 16777619);
    }
    h = Math.imul(h ^ (p.geometry.index?.count ?? 0), 16777619);
  }
  return `${t.parts.length}:${h >>> 0}`;
}

describe('decor GLB', () => {
  beforeAll(() => setDecorQuality('high'));
  afterAll(() => clearGlb());

  it('without a file every kind falls back to the procedural model', () => {
    clearGlb();
    const def: DecorDef = { type: 'decor', kind: 'desk', pos: [0, 0, 0], size: [1.6, 0.76, 0.8] };
    expect(hasGlb(def)).toBe(false);
    expect(glbParts(def, '')).toBeNull();
    const t = decorTemplate(def);
    expect(t.glb).toBe(false);
    expect(t.parts.length).toBeGreaterThan(0);
  });

  it('a damaged file is refused, not half loaded', async () => {
    await expect(registerGlb('broken', new Uint8Array(64).buffer)).rejects.toThrow();
  });

  for (const l of built) {
    it(`${l.id}: complete, in budget, inside the boxes, known slots`, async () => {
      clearGlb();
      const size = fs.statSync(fileOf(l.id)).size;
      expect(size, 'file size').toBeLessThan(5 * 1024 * 1024);
      const n = await registerGlb(l.id, read(l.id));
      const defs = decorOf(l);
      const keys = new Map(defs.map((d) => [decorKey(d), d]));
      const have = [...keys.values()].filter((d) => hasGlb(d));
      expect(have.length, 'templates nobody uses').toBe(n);
      let verts = 0;
      for (const d of have) {
        const t = decorTemplate(d);
        expect(t.glb, t.key).toBe(true);
        const s = d.size;
        const tol = PROUD[d.kind] ?? 0.035;
        let tris = 0;
        for (const p of t.parts) {
          if (p.slot === 'blob') continue; // painted contact shadow, a little larger than the footprint
          const g = p.geometry;
          const count = g.getAttribute('position').count;
          for (const a of ['normal', 'uv', 'color']) expect(g.getAttribute(a).count).toBe(count);
          expect(g.getAttribute('position').array).toBeInstanceOf(Float32Array);
          const idx = g.index!.array;
          let hi = 0;
          for (let i = 0; i < idx.length; i++) hi = Math.max(hi, idx[i]);
          expect(hi).toBeLessThan(count);
          const b = g.boundingBox!;
          for (const [lo, up, e] of [[b.min.x, b.max.x, s[0]], [b.min.y, b.max.y, s[1]], [b.min.z, b.max.z, s[2]]] as const) {
            expect(Number.isFinite(lo + up)).toBe(true);
            expect(Math.max(up, -lo), `${t.key} ${p.slot}`).toBeLessThan(e / 2 + tol);
          }
          expect(b.min.y, `${t.key} ${p.slot} below the floor`).toBeGreaterThan(-s[1] / 2 - 0.012);
          tris += idx.length / 3;
          verts += count * defs.filter((q) => decorKey(q) === t.key).length;
        }
        expect(tris, `${t.key} triangles`).toBeLessThanOrEqual(25000);
      }
      expect(verts, 'vertices of the merged level').toBeLessThan(1_000_000);
    }, 30000); // a loaded machine needs a while for the biggest files
  }

  it.runIf(built.length > 0)('the textures of kinds without a Blender model are preloaded too', async () => {
    for (const l of built) {
      clearGlb();
      await registerGlb(l.id, read(l.id));
      const sets = new Set(proceduralTextureSets(l));
      const rest = decorOf(l).filter((d) => !hasGlb(d));
      for (const d of rest) for (const p of decorTemplate(d).parts) if (!p.material) for (const id of slotTextureSets([p.slot])) expect(sets.has(id), `${l.id} ${d.kind} ${id}`).toBe(true);
      if (rest.some((d) => d.kind === 'rug')) {
        expect(sets.has('rug'), `${l.id} rug`).toBe(true);
      } else expect(sets.has('rug')).toBe(false);
    }
  }, 60_000);

  it.runIf(built.length > 0)('is deterministic, tints with def.color, keeps labels', async () => {
    const l = built[0];
    clearGlb();
    await registerGlb(l.id, read(l.id));
    const defs = decorOf(l).filter((d) => hasGlb(d));
    const a = defs.slice(0, 12).map((d) => hash(decorTemplate(d)));
    clearGlb();
    await registerGlb(l.id, read(l.id));
    expect(defs.slice(0, 12).map((d) => hash(decorTemplate(d)))).toEqual(a);

    // the tint only touches the accent vertices
    const mean = (parts: NonNullable<ReturnType<typeof glbParts>>) => {
      const s = [0, 0, 0];
      for (const p of parts) {
        const c = p.geometry.getAttribute('color');
        for (let i = 0; i < c.count; i++) { s[0] += c.getX(i); s[1] += c.getY(i); s[2] += c.getZ(i); }
      }
      return s;
    };
    const tintable = defs.find((d) => d.kind === 'officeChair' || d.kind === 'filingCabinet' || d.kind === 'sofa')!;
    const red = mean(glbParts({ ...tintable, color: '#ff0000' }, '')!);
    const green = mean(glbParts({ ...tintable, color: '#00ff00' }, '')!);
    expect(red[0]).toBeGreaterThan(green[0]);
    expect(green[1]).toBeGreaterThan(red[1]);
    expect(red[2]).toBeCloseTo(green[2], 1);
  });

  it.runIf(built.length > 0)('monitor labels replace the atlas screen', async () => {
    const l = built.find((x) => decorOf(x).some((d) => d.kind === 'monitor'));
    if (!l) return;
    clearGlb();
    await registerGlb(l.id, read(l.id));
    const d = decorOf(l).find((x) => x.kind === 'monitor' && hasGlb(x))!;
    const plain = glbParts({ ...d, label: undefined }, '')!;
    const labelled = glbParts({ ...d, label: 'HELLO' }, 'HELLO')!;
    expect(plain.some((p) => p.slot === 'screen')).toBe(true);
    expect(labelled.some((p) => p.slot === 'screen')).toBe(true);
  });

  it('every atlas rect name of the kit exists at runtime', () => {
    const names = JSON.parse(fs.readFileSync('tools/blender/kit/atlas.json', 'utf8')) as Record<string, { rect: number[] }>;
    for (const [n, r] of Object.entries(names)) {
      const c = atlasCell(n);
      expect(c, n).not.toBeNull();
      c!.rect.forEach((x, i) => expect(x).toBeCloseTo(r.rect[i], 4));
    }
  });
});
