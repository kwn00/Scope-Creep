/**
 * Static validation of every level module (campaign + dev). Runs in node — no WebGL / physics.
 */
import { describe, expect, it } from 'vitest';
import { LEVELS, DEV_LEVELS } from '../src/levels';
import { PROP_CATALOG } from '../src/catalog';
import type { ElementDef, LevelModule, PropDef, SolidDef, SolveStep, Txt, Vec3 } from '../src/types';

const ALL: LevelModule[] = [...LEVELS, ...DEV_LEVELS];
const ALLOWED_OPS = new Set<SolveStep['op']>(['walkTo', 'move', 'look', 'lookAt', 'grab', 'drop', 'rotate', 'wait', 'expect', 'shot']);
const SIGN_STYLES = new Set(['memo', 'poster', 'ticket', 'arrow', 'label', 'neon']);

function isBilingual(t: Txt | undefined): boolean {
  return !!t && typeof t === 'object' && typeof t.en === 'string' && typeof t.ko === 'string' && t.en.trim().length > 0 && t.ko.trim().length > 0;
}

/** Conservative world AABB of a (possibly rotated) solid. */
function solidBounds(s: SolidDef): { min: Vec3; max: Vec3 } {
  const [hx, hy, hz] = [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
  const r = s.rot ?? [0, 0, 0];
  if (r[0] === 0 && r[1] === 0 && r[2] === 0) {
    return { min: [s.pos[0] - hx, s.pos[1] - hy, s.pos[2] - hz], max: [s.pos[0] + hx, s.pos[1] + hy, s.pos[2] + hz] };
  }
  const d = Math.hypot(hx, hy, hz);
  return { min: [s.pos[0] - d, s.pos[1] - d, s.pos[2] - d], max: [s.pos[0] + d, s.pos[1] + d, s.pos[2] + d] };
}

function levelBounds(solids: SolidDef[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of solids) {
    const b = solidBounds(s);
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.min[i]);
      max[i] = Math.max(max[i], b.max[i]);
    }
  }
  return { min, max };
}

function inside(p: Vec3, b: { min: Vec3; max: Vec3 }, margin = 0.01): boolean {
  return p.every((v, i) => v >= b.min[i] - margin && v <= b.max[i] + margin);
}

function allProps(m: LevelModule): PropDef[] {
  const rewards = m.level.elements.filter((e): e is Extract<ElementDef, { type: 'illusion' }> => e.type === 'illusion').map((e) => e.reward);
  return [...m.level.props, ...rewards];
}

describe('level registry', () => {
  it('has at least the dev sandbox', () => {
    expect(DEV_LEVELS.length).toBeGreaterThan(0);
  });

  it('level ids are unique and well-formed', () => {
    const ids = ALL.map((m) => m.level.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('campaign order values are unique and contiguous from 1', () => {
    const orders = LEVELS.map((m) => m.level.order).sort((a, b) => a - b);
    orders.forEach((o, i) => expect(o).toBe(i + 1));
  });

  it('dev levels are out of the campaign order', () => {
    for (const m of DEV_LEVELS) expect(m.level.order).toBeLessThan(1);
  });
});

describe.each(ALL.map((m) => [m.level.id, m] as const))('level %s', (_id, m) => {
  const L = m.level;

  it('ticket matches id and texts are bilingual', () => {
    expect(L.ticket.toLowerCase()).toBe(L.id);
    expect(isBilingual(L.title), 'title').toBe(true);
    expect(isBilingual(L.objective), 'objective').toBe(true);
    for (const e of L.elements) {
      if (e.type === 'sign') {
        expect(isBilingual(e.text), `sign "${typeof e.text === 'string' ? e.text : e.text.en}"`).toBe(true);
        if (e.style) expect(SIGN_STYLES.has(e.style)).toBe(true);
      }
      if (e.type === 'hint') expect(isBilingual(e.text), 'hint').toBe(true);
    }
    for (const p of allProps(m)) {
      if (p.label && typeof p.label === 'object') expect(isBilingual(p.label), `label of ${p.id}`).toBe(true);
    }
  });

  it('ids are unique within the level', () => {
    const propIds = allProps(m).map((p) => p.id);
    expect(new Set(propIds).size, `prop ids ${propIds.join(',')}`).toBe(propIds.length);
    const elIds = L.elements.filter((e): e is Extract<ElementDef, { id: string }> => 'id' in e).map((e) => `${e.type}:${e.id}`);
    expect(new Set(elIds).size).toBe(elIds.length);
    for (const p of allProps(m)) expect(PROP_CATALOG[p.kind], `kind ${p.kind}`).toBeDefined();
  });

  it('every door requirement is produced by a plate, beam or illusion', () => {
    const produced = new Set<string>();
    for (const e of L.elements) {
      if (e.type === 'plate' || e.type === 'beam') produced.add(e.signal);
      if (e.type === 'illusion' && e.signal) produced.add(e.signal);
    }
    for (const e of L.elements) {
      if (e.type !== 'door') continue;
      for (const r of e.requires) expect(produced.has(r), `door ${e.id} requires unknown signal "${r}"`).toBe(true);
      expect(e.width).toBeGreaterThan(0);
      expect(e.height).toBeGreaterThan(0);
    }
    for (const s of m.solution) {
      if (s.op === 'expect' && s.signal !== undefined) expect(produced.has(s.signal), `solution expects unknown signal "${s.signal}"`).toBe(true);
    }
  });

  it('has exactly one exit', () => {
    expect(L.elements.filter((e) => e.type === 'exit').length).toBe(1);
  });

  it('spawn, props and key points lie within the solid bounds', () => {
    expect(L.solids.length).toBeGreaterThan(0);
    for (const s of L.solids) for (const v of s.size) expect(v).toBeGreaterThan(0);
    const b = levelBounds(L.solids);
    expect(inside(L.spawn.pos, b), `spawn ${L.spawn.pos}`).toBe(true);
    for (const p of allProps(m)) expect(inside(p.pos, b), `prop ${p.id} at ${p.pos}`).toBe(true);
    for (const e of L.elements) {
      if (e.type === 'exit' || e.type === 'plate' || e.type === 'door') expect(inside(e.pos, b), `${e.type} at ${e.pos}`).toBe(true);
      if (e.type === 'illusion') expect(inside(e.viewpoint, b), `viewpoint ${e.viewpoint}`).toBe(true);
    }
    expect(L.killY ?? -20).toBeLessThan(L.spawn.pos[1] - 2);
  });

  it('keeps point lights within budget (≤ 6)', () => {
    expect(L.elements.filter((e) => e.type === 'light').length).toBeLessThanOrEqual(6);
  });

  it('has a human-achievable solution (no teleports, known ops, known props)', () => {
    expect(m.solution.length).toBeGreaterThan(0);
    const propIds = new Set(allProps(m).map((p) => p.id));
    for (const s of m.solution) {
      expect(ALLOWED_OPS.has(s.op), `op ${(s as { op: string }).op}`).toBe(true);
      expect(JSON.stringify(s)).not.toMatch(/teleport/i);
      if (s.op === 'grab' && s.expect) expect(propIds.has(s.expect), `grab expects unknown prop ${s.expect}`).toBe(true);
      if (s.op === 'walkTo') expect(s.to.length).toBe(2);
    }
  });
});
