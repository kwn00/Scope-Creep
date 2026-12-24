/**
 * Graphics work must never change gameplay. This compares everything that affects play in every level
 * (colliders, props, interactive elements, spawn, solutions) with the frozen fixture. If a gameplay
 * change is intended, regenerate it: `npx vitest run tests/gameplay-freeze.test.ts -u`.
 * Furniture that stops the player (`blocksPlayer`) may move and is not part of it: walkable.test.ts checks that it does
 * not touch a solution, block a way or put anything out of reach.
 */
import { describe, expect, it } from 'vitest';
import { DEV_LEVELS, LEVELS } from '../src/levels';

const VISUAL_ONLY = new Set(['light', 'decor']);

const canon = (v: unknown): unknown => {
  if (typeof v === 'number') return Math.round(v * 1e4) / 1e4 + 0;
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)]));
  }
  return v;
};
const S = (v: unknown): string => JSON.stringify(canon(v));

function snapshot(): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    [...LEVELS, ...DEV_LEVELS].map(({ level: l, solution }) => [
      l.id,
      {
        colliders: l.solids.filter((s) => s.collide !== false).map((s) => S({ p: s.pos, s: s.size, r: s.rot ?? [0, 0, 0], l: s.layer ?? 'world' })).sort(),
        props: l.props.map(S).sort(),
        elements: l.elements.filter((e) => !VISUAL_ONLY.has(e.type) && e.type !== 'sign').map(S).sort(),
        collidingDecor: l.elements.filter((e) => e.type === 'decor' && e.collide).map(S).sort(),
        rules: S({ spawn: l.spawn, killY: l.killY, title: l.title, objective: l.objective, par: l.parSeconds, order: l.order }),
        solution: solution.map(S),
      },
    ]),
  );
}

describe('gameplay is frozen while graphics change', () => {
  const now = snapshot();
  it.each(Object.keys(now))('%s', async (id) => {
    await expect(JSON.stringify(now[id], null, 1) + '\n').toMatchFileSnapshot(`fixtures/gameplay/${id}.json`);
  });
});
