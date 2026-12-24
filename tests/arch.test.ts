/**
 * Architecture kit (src/game/arch): runs the pure generator over the sample rooms and over single pieces. No WebGL.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { solveArch } from '../src/game/arch';
import { GALLERY } from '../src/game/arch/gallery';
import { layoutText } from '../src/game/arch/font';
import { draw } from '../src/game/arch/graphic';
import { keyOf, type MatRef } from '../src/game/arch/mesh';
import { atlasRects, newSkin, skinFace, UAX, VAX, type Skin } from '../src/game/arch/skin';
import { Region, type R4 } from '../src/game/arch/surface';
import { analyzeLevel } from '../src/game/detail/analyze';
import { generateDetail } from '../src/game/detail';
import { layoutStatic } from '../src/lighting/layout';
import { tessellate } from '../src/lighting/tessellate';
import { probeZones } from '../src/lighting/zones';
import { LEVELS } from '../src/levels';
import { arch, ArchRoom, archRoom, lettering } from '../src/levels/arch';
import type { ArchBox, ArchDef, LevelDef } from '../src/types';

const CASES = GALLERY.map((d) => [d.id, d] as const);

function refined(def: (typeof GALLERY)[number]): { tris: number; verts: number; meshes: number } {
  const r = solveArch(def)!;
  let tris = 0, verts = 0, meshes = 0;
  for (const b of r.ctx.sink.buckets.values()) {
    if (!b.idx.length || b.key === 'emit') continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setIndex(b.idx);
    const t = tessellate(g, 0.4837);
    tris += t.index!.count / 3;
    verts += t.getAttribute('position').count;
    meshes++;
  }
  return { tris, verts, meshes };
}

describe('architecture kit', () => {
  it.each(CASES)('%s: every piece builds, inside the budget', (_, def) => {
    const r = solveArch(def)!;
    expect(r.warnings).toEqual([]);
    const m = refined(def);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.ARCH_STATS) console.log(def.id, m, r.stats, `patches ${r.skins.patches.length} overlays ${r.skins.overlays.length}`);
    expect(m.tris).toBeLessThanOrEqual(62_500); // a room full of samples; a round lamp alone is about 900
    expect(m.meshes).toBeLessThanOrEqual(14);
  });

  it.each(CASES)('%s: geometry is sound', (_, def) => {
    const r = solveArch(def)!;
    const a = analyzeLevel(def).bounds;
    for (const b of r.ctx.sink.buckets.values()) {
      expect(b.nrm.length).toBe(b.pos.length);
      expect(b.col.length).toBe(b.pos.length);
      expect(b.uv.length / 2).toBe(b.pos.length / 3);
      const n = b.pos.length / 3;
      for (let i = 0; i < b.pos.length; i++) if (!Number.isFinite(b.pos[i]) || !Number.isFinite(b.nrm[i])) throw new Error(`${b.key}: not a number at ${i}`);
      for (const i of b.idx) if (i >= n) throw new Error(`${b.key}: index out of range`);
      for (let i = 0; i < b.nrm.length; i += 3) {
        const l = Math.hypot(b.nrm[i], b.nrm[i + 1], b.nrm[i + 2]);
        if (Math.abs(l - 1) > 0.06) throw new Error(`${b.key}: normal of length ${l}`);
      }
      // nothing leaves the building
      for (let i = 0; i < b.pos.length; i += 3) {
        if (b.pos[i] < a.x0 - 0.05 || b.pos[i] > a.x1 + 0.05 || b.pos[i + 1] < a.y0 - 0.05 || b.pos[i + 1] > a.y1 + 0.05 || b.pos[i + 2] < a.z0 - 0.05 || b.pos[i + 2] > a.z1 + 0.05) {
          throw new Error(`${b.key} reaches ${b.pos.slice(i, i + 3).map((v) => v.toFixed(2))}`);
        }
      }
    }
  });

  it('detail keeps its hands off', () => {
    for (const def of GALLERY) expect(() => generateDetail(def, 'high')).not.toThrow();
  });
});

// ───────────────────────────── skins ─────────────────────────────

const quadArea = (s: Skin): number => {
  let a = 0;
  const v = (i: number): THREE.Vector3 => new THREE.Vector3(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]);
  for (let t = 0; t < s.idx.length; t += 3) a += v(s.idx[t + 1]).sub(v(s.idx[t])).cross(v(s.idx[t + 2]).sub(v(s.idx[t]))).length() / 2;
  return a;
};

describe('skins on the faces of solids', () => {
  it.each(CASES)('%s: patches replace exactly what they cover, light included', (_, def) => {
    const r = solveArch(def)!;
    const layout = layoutStatic(def);
    let lit = 0;
    for (const l of layout.solids) {
      const s = def.solids[l.index];
      if (s.material === 'glass') continue;
      for (const rect of atlasRects(l, s.pos)) {
        const parts = new Map<string, Skin>();
        const into = (m: MatRef | null): Skin => {
          const k = m ? keyOf(m) : 'base';
          let p = parts.get(k);
          if (!p) parts.set(k, (p = newSkin(true)));
          return p;
        };
        skinFace(rect, r.skins.patches, null, 1, into);
        const want = (rect.u[rect.u.length - 1] - rect.u[0] + rect.rim[0] + rect.rim[1]) * (rect.v[rect.v.length - 1] - rect.v[0] + rect.rim[2] + rect.rim[3]);
        // the layout is ours to read, not to guess: visible faces have texels
        if (l.lightmapped && !rect.dark) lit++;
        const got = [...parts.values()].reduce((a, p) => a + quadArea(p), 0);
        expect(Math.abs(got - want)).toBeLessThan(1e-3 + want * 1e-4);
        for (const p of parts.values()) {
          // faces look out of the solid
          const n = new THREE.Vector3(p.nrm[0], p.nrm[1], p.nrm[2]);
          const v = (i: number): THREE.Vector3 => new THREE.Vector3(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
          for (let t = 0; t < p.idx.length; t += 3) expect(v(p.idx[t + 1]).sub(v(p.idx[t])).cross(v(p.idx[t + 2]).sub(v(p.idx[t]))).dot(n)).toBeGreaterThan(-1e-9);
          for (let i = 0; i < p.uv1.length; i++) if (p.uv1[i] < 0 || p.uv1[i] > 1) throw new Error('uv1 outside the atlas');
        }
      }
    }
    // one chart is the shared dark texel
    expect(lit).toBe(layout.stats.charts - 1);
  });

  it('cladding stays within the limits of the art bible', () => {
    for (const def of GALLERY) {
      const r = solveArch(def)!;
      for (const p of r.skins.patches) if (p.axis !== 1 && p.r[1] < 2.4) expect(p.offset).toBeLessThanOrEqual(0.03);
    }
  });

  it('a level without arch is what it was', () => {
    expect(solveArch({ ...GALLERY[0], visual: undefined })).toBeNull();
  });
});

describe('regions', () => {
  const holes: R4[] = [[2, 0, 3, 2], [4, 1, 5, 2]];
  const g = new Region([0, 0, 6, 3], null, holes);
  it('leave out the holes', () => {
    expect(g.area()).toBeCloseTo(18 - 2 - 1);
    expect(g.rects().reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0)).toBeCloseTo(15);
    expect(g.column(2.2, 2.8)).toEqual([[2, 3]]);
    expect(g.row(0.1, 0.9)).toEqual([[0, 2], [3, 6]]);
    expect(g.has(4.5, 1.5)).toBe(false);
  });
  it('walk around their border', () => {
    const l = g.edges().reduce((a, e) => a + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
    // outline with the door, and the window
    expect(l).toBeCloseTo(18 + 4 + 4);
  });
});

describe('lettering', () => {
  it('keeps its height and has every glyph the signs need', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:-+=/%&!?#') expect(layoutText(ch, 1).strokes.length, ch).toBeGreaterThan(0);
    const t = draw({ t: 'text', text: 'SCOPE 42', h: 0.8, x: 0, y: 0, color: '#000000' });
    expect(Math.min(...t.map((p) => p[1]))).toBeCloseTo(0, 3);
    expect(Math.max(...t.map((p) => p[1]))).toBeCloseTo(0.8, 3);
  });
});

describe('paint', () => {
  it('over other paint gets a layer of its own, beside it does not', () => {
    const A = archRoom({ x0: -6, z0: -10, x1: 6, z1: 0, height: 3.6 });
    const def = { ...GALLERY[0], visual: { arch: arch(
      A.paint('s', [0, 0], [{ t: 'rect', x: 0, y: 1, w: 2, h: 1, color: '#ff0000' }, { t: 'rect', x: 2, y: 1, w: 1, h: 1, color: '#00ff00' }]),
      A.paint('s', [0, 0], [lettering('70', 0.5, '#0000ff', { x: 0.4, y: 1.2 })]),
    ) } };
    expect(solveArch(def)!.skins.overlays.map((o) => o.layer)).toEqual([0, 0, 1]);
  });
});

describe('anamorphic graphics', () => {
  it('close from the eye point', () => {
    // a ring thrown at a corner of a room: every painted point must lie on the ring when seen from the eye
    const base = GALLERY[0];
    const eye: [number, number, number] = [-3, 1.6, -2], look: [number, number, number] = [3, 1.8, -8];
    const A = new ArchRoom(archRoom({ x0: -6, z0: -10, x1: 6, z1: 0, height: 3.6 }).box);
    const def = { ...base, visual: { arch: arch(A.anamorph(eye, look, [{ t: 'circle', x: 0, y: 0, r: 1.5, hole: 1.2, color: '#ff0066' }])) } };
    const r = solveArch(def)!;
    expect(r.skins.overlays.length).toBeGreaterThan(1);
    const d = new THREE.Vector3(...look).sub(new THREE.Vector3(...eye));
    const dist = d.length();
    d.normalize();
    const right = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, d);
    for (const o of r.skins.overlays) for (let i = 0; i < o.tris.length; i += 2) {
      const p = [0, 0, 0];
      p[o.axis] = o.plane;
      p[UAX[o.axis]] = o.tris[i];
      p[VAX[o.axis]] = o.tris[i + 1];
      const v = new THREE.Vector3(p[0], p[1], p[2]).sub(new THREE.Vector3(...eye));
      const k = dist / v.dot(d);
      const q = Math.hypot(v.dot(right) * k, v.dot(up) * k);
      expect(q).toBeGreaterThan(1.19);
      expect(q).toBeLessThan(1.51);
    }
  });
});

describe('in the rooms of the campaign', () => {
  // the same generous dressing on every room the light probes find
  const dressing = (box: ArchBox): ArchDef[] => {
    const A = new ArchRoom(box);
    return arch(
      A.skin({ floor: 'terrazzo', walls: 'limewash' }),
      A.wall('n', { kind: 'field', finish: 'marbleGreen', size: [1.2, 2.4], joint: 'brass', edge: 'brass' }),
      A.wall('s', { kind: 'panelling', mat: 'oak', y: [0, 1.4] }),
      A.wall('e', { kind: 'slats', mat: 'walnut' }),
      A.wall('w', { kind: 'tiles', pattern: 'hex', colors: ['#224466', '#88aacc'], y: [0.4, 2.4] }),
      A.wall('all', { kind: 'moulding', profile: 'skirtTall', mat: 'oak' }, { kind: 'moulding', profile: 'cornice', mat: 'paint#ffffff' }, { kind: 'piers', mat: 'paint', every: 3 }),
      A.top({ kind: 'coffers', mat: 'paint', grid: [2, 2], glow: {} }),
      A.add({ kind: 'inlay', pattern: 'grid', mat: 'brass' }, { kind: 'columns', mat: 'metal' }),
    );
  };
  it.each(LEVELS.map((l) => [l.level.id, l.level] as const))('%s: pieces fit, and leave doors and signs free', (_, level) => {
    for (const z of probeZones(level).slice(0, 4)) {
      const box = [...z.min, ...z.max] as ArchBox;
      if (box[4] - box[1] < 2.2) continue;
      const def: LevelDef = { ...level, visual: { arch: dressing(box) } };
      const r = solveArch(def)!;
      expect(r.warnings).toEqual([]);
      const pos = [...r.ctx.sink.buckets.values()].filter((b) => b.key !== 'emit').flatMap((b) => { const o: number[][] = []; for (let i = 0; i < b.pos.length; i += 3) o.push([b.pos[i], b.pos[i + 1], b.pos[i + 2]]); return o; });
      for (const o of r.ctx.a.openings) {
        // (shafts have "doorways" that reach below the floor)
        if (o.kind === 'window' || Math.abs(o.y0 - box[1]) > 0.05) continue;
        // the clear opening and half a metre in front of it
        const d = o.t / 2 + 0.5;
        const inside = pos.filter((p) => {
          const s = o.axis === 'x' ? p[0] : p[2], c = o.axis === 'x' ? p[2] : p[0];
          return s > o.s0 + 0.01 && s < o.s1 - 0.01 && p[1] > o.y0 + 0.02 && p[1] < Math.min(o.y1, o.y0 + 2.6) - 0.01 && Math.abs(c - o.c) < d;
        });
        expect(inside.slice(0, 3), `${o.kind} at ${o.c}, ${o.s0}`).toEqual([]);
      }
      // nothing modelled comes through a sign that hangs on one of the four walls
      for (const e of level.elements) {
        if (e.type !== 'sign' || e.style === 'neon') continue;
        const n = [Math.sin(((e.rotY ?? 0) * Math.PI) / 180), Math.cos(((e.rotY ?? 0) * Math.PI) / 180)];
        const hit = pos.filter((p) => {
          const dx = p[0] - e.pos[0], dz = p[2] - e.pos[2];
          const out = dx * n[0] + dz * n[1], along = Math.abs(dx * n[1] - dz * n[0]);
          return out > 0.001 && out < 0.03 && along < e.size[0] / 2 - 0.02 && Math.abs(p[1] - e.pos[1]) < e.size[1] / 2 - 0.02;
        });
        expect(hit.slice(0, 2), `sign at ${e.pos}`).toEqual([]);
      }
    }
  }, 30_000);
});
