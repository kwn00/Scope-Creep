/**
 * A make-believe computer for the governor: a display that shows a frame at its next refresh, a GPU whose time follows
 * the internal resolution and the features, a main thread, noise, and things that happen to all of them. No randomness
 * from outside, so every run is the same.
 */
import type { QualityGovernor } from '../../src/render/governor';

/** What the features cost of the work that follows the resolution. The governor has its own idea of it. */
const FEATURES = [1, 0.82, 0.74, 0.65];

export interface Machine {
  /** Refresh rate of the display. */
  hz: number;
  /** GPU time (ms) of a frame at full resolution with everything on. */
  gpu: number;
  /** Main thread time per frame (ms). */
  cpu?: number;
  /** Does the browser tell the GPU time? `lies`: it reports this share of the truth. */
  timer?: boolean;
  lies?: number;
  /** Share of the GPU time that does not follow the resolution (the governor's own model says 0.3). */
  fixed?: number;
  /** Relative noise of the GPU time. */
  noise?: number;
  /** Browser draws at most this often (energy saver). */
  throttle?: number;
  /** Load over time: factor on the GPU time at second t. */
  load?(t: number): number;
  /** A single long frame (ms) at these seconds. */
  hitches?: Array<[number, number]>;
}

export interface Sample { t: number; interval: number; scale: number; level: number; gpu: number }

export function simulate(g: QualityGovernor, m: Machine, seconds: number, from = 0): Sample[] {
  const out: Sample[] = [];
  const period = 1000 / Math.min(m.hz, m.throttle ?? 1e9);
  const fixed = m.fixed ?? 0.3;
  let seed = 7;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  const hitches = [...(m.hitches ?? [])];
  const pending: number[] = [];
  let t = from * 1000;
  while (t < (from + seconds) * 1000) {
    const gpu = m.gpu * (m.load?.(t / 1000) ?? 1) * (fixed + (1 - fixed) * g.scale * g.scale * FEATURES[g.featureLevel]) * (1 + (m.noise ?? 0.06) * 2 * rnd());
    const work = Math.max(gpu, m.cpu ?? 4) + 0.4;
    let interval = Math.ceil(work / period - 1e-6) * period;
    if (hitches.length && t / 1000 >= hitches[0][0]) interval += hitches.shift()![1];
    interval += rnd() * 0.3;
    t += interval;
    // results arrive two frames later
    pending.push(gpu * (m.lies ?? 1));
    const told = m.timer && pending.length > 2 ? pending.shift()! : null;
    g.update(interval, told, m.cpu ?? 4);
    out.push({ t: t / 1000, interval, scale: g.scale, level: g.featureLevel, gpu });
  }
  return out;
}

/** Moments at which the setting changed. */
export function changes(s: readonly Sample[]): Sample[] {
  return s.filter((x, i) => i > 0 && (x.scale !== s[i - 1].scale || x.level !== s[i - 1].level));
}

export const MACHINES: Record<string, Machine & { seconds: number; what: string }> = {
  'fast desktop, 60 Hz': { what: 'nothing may change', hz: 60, gpu: 5, timer: true, seconds: 60, hitches: [[10, 300], [20, 900]] },
  'fast desktop, 144 Hz': { what: 'nothing may change', hz: 144, gpu: 5, timer: true, seconds: 60 },
  'good laptop, 144 Hz': { what: '9 ms do not fit into 6.9: full picture, 72 frames', hz: 144, gpu: 9.5, timer: true, seconds: 60 },
  'good laptop, 120 Hz': { what: '8 ms nearly fit into 8.3: a tenth less resolution buys 120 frames', hz: 120, gpu: 8.1, timer: true, seconds: 60 },
  'borderline, no timer': { what: 'settles, seldom tries again', hz: 60, gpu: 17.5, seconds: 180 },
  'slow, timer': { what: 'reacts within a second, stays', hz: 60, gpu: 27, timer: true, seconds: 60 },
  'slow, no timer': { what: 'the same from frame intervals alone', hz: 60, gpu: 27, seconds: 120 },
  'very slow, no timer': { what: 'resolution first, then features', hz: 60, gpu: 60, seconds: 60 },
  'busy main thread, timer': { what: 'the GPU is innocent: keep the picture', hz: 60, gpu: 6, cpu: 28, timer: true, seconds: 60 },
  'busy main thread, no timer': { what: 'tries, sees that it does not help, puts the picture back', hz: 60, gpu: 6, cpu: 28, seconds: 120 },
  'energy saver 30 fps, timer': { what: 'keep the picture', hz: 60, gpu: 6, throttle: 30, timer: true, seconds: 60 },
  'energy saver 30 fps, no timer': { what: 'puts the picture back', hz: 60, gpu: 6, throttle: 30, seconds: 120 },
  'timer that lies (tiles)': { what: 'the timer says 5 ms while frames take 30: is found out', hz: 60, gpu: 30, timer: true, lies: 0.17, seconds: 60 },
  'load comes and goes': { what: 'ten seconds of something else on the GPU, then full recovery', hz: 60, gpu: 9, timer: true, seconds: 90, load: (t) => (t > 15 && t < 25 ? 3 : 1) },
  'load comes and goes, no timer': { what: 'the same without a timer', hz: 60, gpu: 9, seconds: 120, load: (t) => (t > 15 && t < 25 ? 3 : 1) },
  'heavy and light rooms': { what: 'walking between two rooms every 12 s', hz: 60, gpu: 13, timer: true, seconds: 240, load: (t) => (Math.floor(t / 12) % 2 ? 1.6 : 0.8) },
};
