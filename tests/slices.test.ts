/** Long work in small pieces (src/render/slices.ts): what happens while one job waits. */
import { describe, expect, it } from 'vitest';
import { run, runInSlices, type Steps } from '../src/render/slices';

const later = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const busy = (ms: number): void => { const e = performance.now() + ms; while (performance.now() < e); };

describe('work in slices', () => {
  it('fills the waits of one job with another, which can be finished afterwards', async () => {
    const log: string[] = [];
    let open: () => void = () => {};
    const lit = new Promise<void>((r) => { open = r; });
    function* side(): Steps<true> {
      for (let i = 0; i < 4; i++) { log.push(`side ${i}`); yield; }
      yield lit; // not before the main job has got that far
      log.push('side after the lamps');
      yield;
      return true;
    }
    function* main(): Steps<string> {
      log.push('main starts');
      yield;
      yield later(40);
      log.push('lamps on');
      open();
      yield;
      yield later(20);
      log.push('main ends');
      return 'done';
    }
    const s = side();
    expect(await runInSlices(main(), { meanwhile: s })).toBe('done');
    expect(s.next().done, 'finished on the side').toBe(true);
    expect(await runInSlices(s)).toBeUndefined(); // callers must not take this for 'not wanted any more'
    expect(log).toEqual(['main starts', 'side 0', 'side 1', 'side 2', 'side 3', 'lamps on', 'side after the lamps', 'main ends']);
  });

  it('goes on as soon as the wait is over, however much there is left to do on the side', async () => {
    let n = 0;
    function* endless(): Steps { for (;;) { n++; busy(1); yield; } }
    function* main(): Steps<number> { yield later(30); return performance.now(); }
    const t = performance.now();
    const at = await runInSlices(main(), { meanwhile: endless(), slice: 5 });
    expect(n).toBeGreaterThan(2);
    expect(at! - t).toBeLessThan(400);
  });

  it('stops when it is not wanted any more, and passes errors on', async () => {
    let closed = false;
    let wanted = true;
    function* main(): Steps<true> { try { yield later(5); wanted = false; yield later(5); return true; } finally { closed = true; } }
    expect(await runInSlices(main(), { alive: () => wanted })).toBeUndefined();
    expect(closed).toBe(true);
    function* bad(): Steps { yield Promise.reject(new Error('no')); }
    await expect(runInSlices(bad(), { meanwhile: main() })).rejects.toThrow('no');
    expect(run((function* (): Steps<number> { yield later(1e6); return 3; })())).toBe(3); // all at once: waits for nothing
  });
});
