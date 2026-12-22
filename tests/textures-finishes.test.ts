/**
 * Architectural finishes: every name has a surface, its texture sets exist and are announced to the preloader,
 * materials are shared per look, and the budgets of docs/GRAPHICS.md hold.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { collectFinishes, faceFinish, finishMaterial, finishTextureSets, isFinishName, levelTextureSets, setMaterialQuality } from '../src/art/materials';
import { FINISHES } from '../src/art/pbr/finishes';
import { releaseSets, SET_IDS, setInfo, trackClone } from '../src/art/pbr/library';
import { ribTexture, type RibProfile } from '../src/art/pbr/ribs';
import { specSets, type SurfaceMaterial } from '../src/art/pbr/surface';
import type { FinishName, SolidDef } from '../src/types';

const NAMES = Object.keys(FINISHES) as FinishName[];
const white = new THREE.Color('#ffffff');

describe('finishes', () => {
  it('use texture sets that are part of the build', () => {
    expect(NAMES.length).toBe(41);
    for (const n of NAMES) {
      const ids = finishTextureSets(n);
      expect(ids.length, n).toBeGreaterThan(0);
      for (const id of ids) {
        expect(SET_IDS, n).toContain(id);
        const share = setInfo(id).share;
        if (share) expect(SET_IDS, `${n} → ${id}`).toContain(share);
      }
    }
  });

  it('are one shared material per look, bare structure without files', () => {
    const a = finishMaterial('zellige');
    expect(finishMaterial({ name: 'zellige' })).toBe(a);
    expect(finishMaterial({ name: 'zellige', tint: '#112233' })).not.toBe(a);
    expect(finishMaterial({ name: 'zellige', turn: 90 })).not.toBe(a);
    expect(finishMaterial('zellige', { vertexColors: true }).vertexColors).toBe(true);
    for (const n of NAMES) {
      const m = finishMaterial(n) as SurfaceMaterial;
      expect(m.userData.shared, n).toBe(true);
      expect(m.name).toBe(`finish:${n}`);
      // nothing is loaded in Node: the shader still draws joints, ribs and cells, without touching a missing map
      expect(m.defines, n).toHaveProperty('SC_SURFACE');
      expect(m.defines, n).not.toHaveProperty('SC_ALBEDO');
      expect(m.defines, n).not.toHaveProperty('SC_RELIEF');
    }
  });

  it('follow the quality tier in place', () => {
    const m = finishMaterial('woodSlat') as SurfaceMaterial;
    expect(m.defines).toMatchObject({ SC_STEPS: 8, SC_VIEW: '' });
    setMaterialQuality('low');
    expect(finishMaterial('woodSlat')).toBe(m);
    expect(m.defines).toMatchObject({ SC_STEPS: 0 });
    expect(m.defines).not.toHaveProperty('SC_VIEW');
    setMaterialQuality('high');
    expect(m.defines).toMatchObject({ SC_STEPS: 8 });
  });

  it('are found wherever a level names them', () => {
    const solids = [
      { pos: [0, 0, 0], size: [1, 1, 1], material: 'wall', finish: 'brick' },
      { pos: [0, 0, 0], size: [1, 1, 1], material: 'wall', finish: { pz: { name: 'zellige', tint: '#fff' }, py: 'terrazzo' } },
    ] as SolidDef[];
    const visual = { arch: [{ kind: 'panel', finish: { name: 'woodSlat' } }, { kind: 'floor', finish: 'herringbone' }] };
    expect([...collectFinishes([solids.map((s) => s.finish), visual])].sort()).toEqual(['brick', 'herringbone', 'terrazzo', 'woodSlat', 'zellige']);
    const sets = levelTextureSets({ solids, visual });
    for (const id of ['brick', 'zellige', 'terrazzo', 'oak', 'parquet']) expect(sets).toContain(id);
    expect(faceFinish(solids[1].finish, 'py')).toBe('terrazzo');
    expect(faceFinish(solids[1].finish, 'nx')).toBeUndefined();
    expect(faceFinish(solids[0].finish, 'nx')).toBe('brick');
    expect(faceFinish({ name: 'brick' }, 'nx')).toEqual({ name: 'brick' });
    expect(isFinishName('toString')).toBe(false);
  });

  it('need at most eight samplers and stay in the download budget', () => {
    for (const n of NAMES) {
      const s = FINISHES[n].surface(white);
      const maps = 3 + (s.floor ? 3 : 0) + (s.drift || s.vary ? 1 : 0) + (s.detail ? 1 : 0) + (s.ribs ? 1 : 0);
      expect(maps, n).toBeLessThanOrEqual(8);
      const bytes = [...new Set(specSets(s).flatMap((id) => [id, setInfo(id).share ?? id]))].reduce((b, id) => b + setInfo(id).bytes, 0);
      expect(bytes, n).toBeLessThan(1.7e6);
    }
  });
});

describe('releasing', () => {
  it('knows which clones belong to a set and forgets disposed ones', () => {
    const t = new THREE.Texture();
    let freed = 0;
    t.addEventListener('dispose', () => freed++);
    trackClone('oak', t);
    // nothing is loaded in Node, so nothing is released
    expect(releaseSets(new Set())).toBe(0);
    expect(freed).toBe(0);
    t.dispose();
    expect(freed).toBe(1);
  });
});

describe('rib profiles', () => {
  it('are closed: the normal averages out, depth reaches from front to back', () => {
    for (const p of ['slat', 'scallop', 'reed', 'bead', 'wave'] as RibProfile[]) {
      const { texture, period, depth } = ribTexture(p);
      const d = texture.image.data as unknown as Uint8Array;
      let nx = 0;
      let lo = 255;
      let hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        nx += d[i] - 127.5;
        lo = Math.min(lo, d[i + 2]);
        hi = Math.max(hi, d[i + 2]);
      }
      expect(Math.abs(nx / (d.length / 4)), p).toBeLessThan(1);
      expect(lo, p).toBeLessThan(12);
      expect(hi, p).toBeGreaterThan(235);
      expect(period, p).toBeGreaterThan(depth);
    }
  });
});
