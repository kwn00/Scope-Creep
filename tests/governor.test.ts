/** The quality governor and the choice of a tier, on make-believe machines (fixtures/machine.ts). */
import { describe, expect, it } from 'vitest';
import { costOf, goalFor, QualityGovernor } from '../src/render/governor';
import { pickTier, predict, reconsider, stillValid, timeFrame, type Measurement } from '../src/render/autoTier';
import { changes, MACHINES, simulate, type Sample } from './fixtures/machine';

const run = (name: string): { g: QualityGovernor; s: Sample[]; c: Sample[] } => {
  const m = MACHINES[name];
  const g = new QualityGovernor(0.6);
  const s = simulate(g, m, m.seconds);
  return { g, s, c: changes(s) };
};
const full = (g: QualityGovernor): void => expect([g.scale, g.featureLevel]).toEqual([1, 0]);
const fps = (s: Sample[]): number => {
  const tail = s.slice(-120);
  return 1000 / (tail.reduce((a, x) => a + x.interval, 0) / tail.length);
};

describe('quality governor', () => {
  it('leaves fast machines alone at any refresh rate, hitches or not', () => {
    for (const name of ['fast desktop, 60 Hz', 'fast desktop, 144 Hz', 'good laptop, 144 Hz']) {
      const { g, c } = run(name);
      full(g);
      expect(c, name).toHaveLength(0);
    }
  });
  it('gives up a little resolution for the full rate of a fast display, if a little is enough', () => {
    const { g, s, c } = run('good laptop, 120 Hz');
    expect(g.scale).toBeGreaterThanOrEqual(0.85);
    expect(g.featureLevel).toBe(0);
    expect(fps(s)).toBeGreaterThan(115);
    expect(c.length).toBeLessThanOrEqual(2);
  });
  it('reacts within a second and lowers the resolution before anything else', () => {
    for (const name of ['slow, timer', 'slow, no timer', 'very slow, no timer']) {
      const { g, s, c } = run(name);
      expect(c[0].t, name).toBeLessThan(1);
      expect(c[0].level, name).toBe(0);
      let level = 0;
      for (const x of s) {
        if (x.level > 0) expect(x.scale).toBeCloseTo(0.6, 5);
        expect(x.level - level).toBeLessThanOrEqual(1);
        level = x.level;
      }
      expect(g.scale, name).toBeCloseTo(0.6, 5);
    }
    // the lowest setting is reached soon, and held
    const { c, s } = run('very slow, no timer');
    expect(c[c.length - 1].t).toBeLessThan(3.5);
    expect(s[s.length - 1].level).toBe(3);
  });
  it('takes a stumbling page for what it is', () => {
    // play begins with a few long frames, and now and then there is another handful: no timer to clear the GPU
    const g = new QualityGovernor(0.6);
    g.interrupt();
    const hitches: Array<[number, number]> = [];
    for (const at of [0.05, 15, 32]) for (let i = 0; i < 7; i++) hitches.push([at + i * 0.09, i % 2 ? 66 : 33]);
    const s = simulate(g, { hz: 60, gpu: 3, timer: false, hitches }, 50);
    full(g);
    const low = s.filter((x) => x.scale < 0.95 || x.level > 0).reduce((t, x) => t + x.interval, 0) / 1000;
    expect(low).toBeLessThan(10); // seconds of fifty below the full picture
    // half a second in which nothing came on time, after a long time without any trouble (measured on a machine with other work to do)
    const calm = new QualityGovernor(0.6);
    const stall = [17, 17, 150, 50, 66, 100, 100].map((ms, i): [number, number] => [12 + i * 0.05, ms]);
    expect(changes(simulate(calm, { hz: 60, gpu: 3, timer: false, hitches: stall }, 20))).toHaveLength(0);
    // even if it was fooled for a moment it is back soon
    const h = new QualityGovernor(0.6);
    simulate(h, { hz: 60, gpu: 40, timer: false }, 1.5);
    expect(h.scale).toBeLessThan(0.75);
    const back = simulate(h, { hz: 60, gpu: 3, timer: false }, 15);
    full(h);
    expect(back.find((x) => x.scale === 1 && x.level === 0)!.t).toBeLessThan(13);
  });
  it('settles instead of oscillating', () => {
    expect(run('slow, timer').c.length).toBeLessThanOrEqual(2);
    // without a timer it has to try: ever more seldom
    for (const name of ['borderline, no timer', 'slow, no timer']) {
      const { s, c } = run(name);
      const m = MACHINES[name];
      expect(fps(s), name).toBeGreaterThan(55);
      expect(c.filter((x) => x.t > m.seconds / 2).length, name).toBeLessThanOrEqual(5);
      const late = s.filter((x) => x.t > 15 && x.interval > 22).length / s.length;
      expect(late, name).toBeLessThan(0.02);
    }
    expect(run('heavy and light rooms').c.length).toBeLessThan(16);
  });
  it('does not touch the picture when the GPU is not to blame', () => {
    const a = run('busy main thread, timer');
    full(a.g);
    expect(a.c).toHaveLength(0);
    expect(a.g.state.bound).toBe('other');
    // no timer, or an energy saver that looks like a slow GPU: tries once, puts everything back, leaves it for minutes
    for (const name of ['busy main thread, no timer', 'energy saver 30 fps, timer', 'energy saver 30 fps, no timer']) {
      const { g, c } = run(name);
      full(g);
      expect(c[c.length - 1].t, name).toBeLessThan(6);
    }
  });
  it('finds out a timer that lies', () => {
    const { s, g } = run('timer that lies (tiles)');
    expect(g.scale).toBeLessThan(1);
    expect(fps(s)).toBeGreaterThan(55);
  });
  it('recovers completely when the load goes away', () => {
    for (const name of ['load comes and goes', 'load comes and goes, no timer']) {
      const { g, s } = run(name);
      full(g);
      expect(s.some((x) => x.scale < 1), name).toBe(true);
    }
    expect(run('load comes and goes').c.at(-1)!.t).toBeLessThan(32);
  });
  it('ignores pauses, and what came before them', () => {
    const g = new QualityGovernor(0.6);
    for (let i = 0; i < 600; i++) g.update(16.7);
    for (let i = 0; i < 40; i++) g.update(1000); // a tab in the background
    g.interrupt();
    for (let i = 0; i < 5; i++) g.update(300); // the first frames after it
    for (let i = 0; i < 600; i++) g.update(16.7);
    full(g);
  });
  it('holds every display to a rhythm of 60 frames or a little more', () => {
    expect([60, 75, 90, 120, 144, 165, 240].map((hz) => Math.round(1000 / goalFor(1000 / hz)))).toEqual([60, 75, 90, 60, 72, 83, 80]);
  });
});

describe('a fast display in front of a slow GPU', () => {
  const idle = (g: QualityGovernor, ms: number, n = 60, noise = 0.1): void => { for (let i = 0; i < n; i++) g.idle(ms + ((i * 7) % 5 - 2) * noise * 0.5); };
  it('is recognised while nothing is drawn, and the frames come out at its rhythm', () => {
    for (const hz of [144, 165, 240]) {
      for (const gpu of [14, 18, 24, 30]) {
        for (const timer of [true, false]) {
          const g = new QualityGovernor(0.6);
          idle(g, 1000 / hz);
          g.prime(gpu);
          const s = simulate(g, { hz, gpu, timer }, 30);
          // what does not fit even at the bottom is not the governor's fault
          if (gpu * costOf(0.6, 3) < g.state.goalMs * 0.9) expect(fps(s), `${hz} Hz, ${gpu} ms, timer ${timer}`).toBeGreaterThan(60);
        }
      }
    }
  });
  it('is not invented by a busy page', () => {
    const g = new QualityGovernor(0.6);
    for (let i = 0; i < 400; i++) g.idle([16.7, 33.4, 12.1, 21.3, 50][i % 5]); // loading: frames late, then early
    expect(g.state.goalMs).toBeCloseTo(1000 / 60, 3);
    idle(g, 1000 / 60);
    expect(g.state.goalMs).toBeCloseTo(1000 / 60, 3);
  });
});

describe('governor started from a measurement', () => {
  it('leaves fast machines alone and starts slow ones lower', () => {
    const g = new QualityGovernor(0.6);
    g.prime(6);
    expect(g.state).toMatchObject({ scale: 1, featureLevel: 0 });
    g.prime(17);
    expect(g.scale).toBeLessThan(1);
    expect(g.scale).toBeGreaterThan(0.6);
    expect(g.featureLevel).toBe(0);
    g.prime(45);
    expect(g.scale).toBe(0.6);
    expect(g.featureLevel).toBeGreaterThan(0);
  });
  it('still recovers when the measurement was too pessimistic', () => {
    for (const timer of [true, false]) {
      const g = new QualityGovernor(0.6);
      g.prime(45);
      simulate(g, { hz: 60, gpu: 7, timer }, 90);
      full(g);
    }
  });
  it('starts below full resolution on a large canvas and goes up when the GPU has the time', () => {
    const g = new QualityGovernor(0.6);
    g.configure(0.6 * 0.82, 0.82);
    expect(g.scale).toBeCloseTo(0.8, 5);
    simulate(g, { hz: 60, gpu: 18, timer: false }, 30);
    expect(g.scale).toBeLessThanOrEqual(0.85); // unknown: stays
    simulate(g, { hz: 60, gpu: 8, timer: true }, 30);
    full(g);
  });
});

describe('measuring behind the loading bar', () => {
  /** A machine whose full frame takes `ms`; the first frame of a level takes longer. Counts what it was asked to draw. */
  const machine = (ms: number, first = 3) => {
    const drawn: number[] = [];
    let spent = 0;
    return {
      drawn,
      get spent() { return spent; },
      draw: (scale: number): Promise<number> => {
        const t = ms * costOf(scale, 0) * (drawn.length ? 1 : first) * (1 + 0.1 * Math.sin(drawn.length * 7));
        drawn.push(scale);
        spent += t;
        return Promise.resolve(t);
      },
    };
  };

  it('times full frames where they are affordable', async () => {
    for (const ms of [2, 7, 16, 60]) {
      const m = machine(ms);
      const t = (await timeFrame(m.draw, 1))!;
      expect(Math.abs(t / ms - 1), `${ms} ms`).toBeLessThan(0.12);
      expect(m.drawn.filter((s) => s === 1).length).toBeGreaterThanOrEqual(4);
      expect(m.spent).toBeLessThan(620);
    }
  });

  it('never draws a full frame on a machine that is slow with a small one, and still knows how slow', async () => {
    for (const ms of [150, 400, 2500]) {
      const m = machine(ms);
      const t = (await timeFrame(m.draw, 1))!;
      expect(Math.max(...m.drawn)).toBeLessThan(0.5);
      expect(m.drawn.length).toBeLessThanOrEqual(ms > 1000 ? 3 : 6);
      expect(Math.abs(t / ms - 1), `${ms} ms`).toBeLessThan(0.12);
      expect(pickTier({ tier: 'high', ms: t, shown: 2e6, drawn: 2e6 })).toBe('low');
    }
  });

  it('does not brand a fast machine because something held up a few frames', async () => {
    const held = (n: number) => [1, 2, 6, 7, 12].includes(n); // the first two that count among them
    let n = 0;
    const t = (await timeFrame((scale) => Promise.resolve(3 * costOf(scale, 0) + (held(n++) ? 300 : 0)), 1))!;
    expect(t).toBeLessThan(3.2);
    expect(pickTier({ tier: 'high', ms: t, shown: 2e6, drawn: 2e6 })).toBe('ultra');
  });

  it('gives up when the level is gone, and does not insist when something else is in the way', async () => {
    let n = 0;
    expect(await timeFrame(() => Promise.resolve(++n < 4 ? 5 : null), 1)).toBeNull();
    expect(n).toBe(4);
    const stuck: number[] = [];
    const t = await timeFrame((s) => { stuck.push(s); return Promise.resolve(s === 1 ? 5000 : 4); }, 1);
    expect(stuck.filter((s) => s === 1)).toHaveLength(1);
    expect(t).toBeLessThan(20);
  });
});

describe('a tier that was found on an earlier visit', () => {
  const m = (ms: number, tier: Measurement['tier'] = 'low'): Measurement => ({ tier, ms, shown: 2e6, drawn: 2e6 });
  it('goes up when there is plenty of room, never down, and not where it failed', () => {
    expect(reconsider({ by: 'auto', tier: 'low' }, m(1))).not.toBe('low');
    expect(reconsider({ by: 'auto', tier: 'low' }, m(12))).toBe('low');
    expect(reconsider({ by: 'auto', tier: 'high' }, m(60, 'high'))).toBe('high'); // the governor sees to that
    expect(reconsider({ by: 'auto', tier: 'low', failed: true }, m(1))).toBe('low');
    // no see-saw: what it goes up to is what the first measurement would have picked as well
    for (let ms = 0.5; ms < 20; ms *= 1.1) {
      const up = reconsider({ by: 'auto', tier: 'low' }, m(ms));
      if (up !== 'low') expect(['low', 'medium', 'high', 'ultra'].indexOf(up)).toBeLessThanOrEqual(['low', 'medium', 'high', 'ultra'].indexOf(pickTier(m(ms))));
    }
  });
});

describe('tier from a measurement', () => {
  const at = (ms: number, tier: Measurement['tier'] = 'high', shown = 2.07e6): Measurement => ({ tier, ms, shown, drawn: shown });
  it('goes by what frames cost, not by names', () => {
    expect(pickTier(at(3))).toBe('ultra');
    expect(pickTier(at(9))).toBe('high');
    expect(pickTier(at(19))).toBe('high'); // at a lower resolution
    expect(pickTier(at(30))).toBe('medium');
    expect(pickTier(at(90))).toBe('low');
  });
  it('finds its way up from a guess that was too low', () => {
    expect(pickTier(at(4, 'medium'))).toBe('high');
    expect(pickTier(at(13, 'medium'))).toBe('high');
    expect(pickTier(at(18, 'medium'))).toBe('medium');
    expect(pickTier(at(2, 'low'))).toBe('high');
  });
  it('predicts more for more pixels', () => {
    const m = at(8);
    expect(predict(m, 'high')).toBeCloseTo(8, 5);
    expect(predict(m, 'high', 4.1e6)).toBeGreaterThan(9);
    expect(predict(m, 'ultra')).toBeGreaterThan(12);
    expect(predict(m, 'low')).toBeLessThan(4);
  });
  it('remembers per GPU and size', () => {
    const r = { by: 'auto' as const, tier: 'high' as const, gpu: 'A', shown: 2e6 };
    expect(stillValid(r, 'A', 2.6e6)).toBe(true);
    expect(stillValid(r, 'B', 2e6)).toBe(false);
    expect(stillValid(r, 'A', 5e6)).toBe(false);
    expect(stillValid({ ...r, by: 'player' }, 'A', 2e6)).toBe(false);
    expect(stillValid(null, 'A', 2e6)).toBe(false);
  });
});
