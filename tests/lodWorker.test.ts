/** The worker that cuts meshes into pieces (src/render/lod.worker.ts), without a browser: only the order of its answers. */
import { expect, it } from 'vitest';
import type { PlanJob } from '../src/render/lod';

/** A wavy sheet of n × n squares. */
function sheet(id: number, n: number): PlanJob {
  const position = new Float32Array((n + 1) ** 2 * 3);
  const index = new Uint32Array(n * n * 6);
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) position.set([(x * 6) / n, Math.sin(x * 0.3) * 0.01, (y * 6) / n], (y * (n + 1) + x) * 3);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 6) {
    const a = y * (n + 1) + x;
    index.set([a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2], i);
  }
  return { id, position, index, normal: null, color: null, colorSize: 3, light: null, cuts: [], loose: false };
}

it('the pieces of every mesh come before the levels of detail of any: a level waits for the pieces', async () => {
  const said: string[] = [];
  const scope = globalThis as unknown as { self?: unknown };
  const before = scope.self;
  const worker: { onmessage?: (e: { data: PlanJob[] }) => Promise<void>; postMessage(m: { id: number; split?: unknown; lods?: unknown; error?: string }): void } = {
    postMessage: (m) => { said.push(`${m.id} ${m.error ?? [m.split && 'pieces', m.lods && 'levels'].filter(Boolean).join()}`); },
  };
  scope.self = worker;
  try {
    await import('../src/render/lod.worker');
    await worker.onmessage!({ data: [sheet(3, 60), sheet(1, 40), sheet(2, 30)] });
  } finally {
    scope.self = before;
  }
  expect(said).toEqual(['3 pieces', '1 pieces', '2 pieces', '3 levels', '1 levels', '2 levels']);
});
