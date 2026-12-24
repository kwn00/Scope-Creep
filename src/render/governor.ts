/**
 * Adaptive quality: keeps the picture as good as this machine can draw it in time.
 *
 * Fed once per frame of realtime play with the interval since the last one, the time the GPU took (where the browser
 * tells, gpuTimer.ts) and the time of the main thread. What the player sees, late frames, decides THAT something has
 * to change; the GPU time decides what and how far.
 *
 * 1. The goal is a steady rhythm of 60 frames or more: 16.7 ms on 60 and 120 Hz, 13.9 on 144, 13.3 on 75. A display
 *    that could go faster gets its full rate when a small cut in resolution (≥ 0.85) is enough, never at the price of
 *    a worse picture.
 * 2. Too slow: resolution first, in one jump to where the cost model says it fits (`min` at the lowest), then features,
 *    one at a time:
 *      level 1  no screen-space reflections      (the material's probe reflection stays)
 *      level 2  + no ray-marched light           (analytic haze takes over)
 *      level 3  + single-slice ambient occlusion
 *    The first step comes within half a second, the lowest setting within about three.
 * 3. Recovery takes the same way back. With a GPU timer only when the next setting is predicted to fit with room to
 *    spare; without one it is tried. Every step down doubles the wait before the next attempt (2 s … 90 s), so the
 *    picture does not flip back and forth.
 * 4. Some slowness is not the GPU's: a busy main thread, a browser that saves energy, a background tab. If the
 *    GPU time does not explain the late frames nothing is lowered; if there is no timer and lowering changes nothing,
 *    the full picture comes back and stays.
 */
export const MAX_FEATURE_LEVEL = 3;

export type Bound = 'gpu' | 'other' | null;

export interface GovernorState {
  scale: number;
  featureLevel: number;
  frameMs: number;
  /** Median GPU time (ms), null while unknown. */
  gpuMs: number | null;
  /** Frame time this display is held to. */
  goalMs: number;
  /** What the late frames are blamed on. */
  bound: Bound;
}

/** Share of a frame that does not follow the internal resolution, and what the features cost of the rest. */
const FIXED = 0.3;
const FEATURES = [1, 0.84, 0.72, 0.66] as const;
/** Relative cost of a setting; 1 = everything at full resolution. */
export function costOf(scale: number, level: number): number {
  return FIXED + (1 - FIXED) * scale * scale * FEATURES[level];
}

const N = 64;
const LATE = 1.3;          // × goal: this frame missed its slot
const AIM = 0.88;          // × goal: what a lowered setting is meant to take
const ROOM = 0.76;         // × goal: what a raised setting may take
const HITCH = 700;         // ms: a pause (tab switch, load), says nothing about the GPU
const RATES = [240, 165, 144, 120, 100, 90, 75];
const WAIT0 = 2000;
const EVIDENCE = 200;      // ms: without a timer most frames are late for this much longer before anything is lowered
const DOUBT = 550;         // ms: the same when all was well for the last seconds: a sudden stall is seldom the GPU's fault
const SETTLE = 350;        // ms: play begins, or goes on: textures go up, sounds start
const WAIT_MAX = 90000;
const floor20 = (v: number): number => Math.floor(v * 20 + 1e-6) / 20;
const round20 = (v: number): number => Math.round(v * 20) / 20;

/** Slowest acceptable rhythm of a display: the first multiple of its period that is at least 11 ms. */
export function goalFor(period: number): number {
  return period * Math.max(1, Math.ceil(11 / period - 1e-3));
}

export class QualityGovernor {
  scale = 1;
  /** Features switched off so far (0 = everything the tier has). */
  featureLevel = 0;
  min: number;
  /** Highest scale that is used without a GPU timer that vouches for more. */
  private start = 1;

  /** Last intervals and GPU times, newest at `head − 1`. */
  private readonly dt = new Float32Array(N);
  private readonly gpu = new Float32Array(N);
  private readonly sorted = new Float32Array(N);
  private head = 0;
  private count = 0;
  private gpuCount = 0;
  /** Frames to forget after a change or a pause, and for how long (ms) after a pause. */
  private skip = 4;
  private deaf = 0;
  /** How long most frames have been late (ms). */
  private trouble = 0;
  private sinceChange = 0;
  private sinceLower = 1e9;
  private steady = 0;
  /** Time in which frames were in time since the setting was changed (ms), stumbles or not. */
  private well = 0;
  private wait = WAIT0;
  /** Raised lately without having come down again: go on faster. `last` = the setting that held before the last raise. */
  private climbing = false;
  private last: { scale: number; level: number } | null = null;
  /** A setting of this cost was tried and was too much: not again for `blockFor` ms, next time longer. */
  private block = Infinity;
  private blockFor = 0;
  private blockNext = 30000;
  private avg = 16.7;
  private gpuMs: number | null = null;
  /** Shortest period the display has shown. */
  private period = 1000 / 60;
  /** Descent in progress: interval before it, and the setting it started from. */
  private before: { ms: number; scale: number; level: number } | null = null;
  /** Lowering has been shown to be useless: hands off for this long (ms), next time longer. */
  private handsOff = 0;
  private penalty = 120000;
  private bound: Bound = null;
  /** The timer contradicts what is seen (tile-based GPUs, some drivers): do without it. */
  private distrust = false;
  private innocentFor = 0;
  /** Trying for the display's own rate with a slightly lower resolution. */
  private rate: 'no' | 'on' | 'failed' = 'no';

  constructor(min = 0.6) {
    this.min = min;
  }

  /** New tier, canvas size or machine state: start at `start` (≤ 1) and never go below `min`. */
  configure(min: number, start = 1): void {
    this.min = Math.min(min, start);
    this.start = start;
    this.reset();
  }

  reset(): void {
    this.scale = round20(this.start);
    this.featureLevel = 0;
    this.wait = WAIT0;
    this.climbing = false;
    this.last = null;
    this.block = Infinity;
    this.blockFor = 0;
    this.blockNext = 30000;
    this.before = null;
    this.handsOff = 0;
    this.penalty = 120000;
    this.bound = null;
    this.distrust = false;
    this.innocentFor = 0;
    this.sinceLower = 1e9;
    this.well = 0;
    this.rate = 'no';
    this.gpuMs = null;
    this.avg = 1000 / 60;
    this.forget(4);
  }

  /** Play was interrupted (pause, hidden tab, level load): what came before says nothing about the next frames. */
  interrupt(): void {
    this.forget(6);
    this.deaf = SETTLE;
  }

  /**
   * Start from a measurement instead of from full quality: `ms` = one whole frame at the start scale with all features
   * (Game.calibrate). Slow machines begin where they would have ended after seconds of stutter; whatever turns out to be
   * too pessimistic is taken back by update() as usual.
   */
  prime(ms: number): void {
    const { scale } = this;
    this.reset();
    this.scale = scale;
    const goal = this.goal * AIM;
    if (!(ms > goal)) return;
    const unit = ms / costOf(this.scale, 0);
    this.scale = this.fit(goal / unit, 0);
    while (unit * costOf(this.scale, this.featureLevel) > this.goal && this.featureLevel < MAX_FEATURE_LEVEL) this.featureLevel++;
  }

  private get goal(): number {
    return goalFor(this.period);
  }

  /** Smoothed frame time (ms). */
  get frameMs(): number {
    return this.avg;
  }

  get state(): GovernorState {
    return { scale: this.scale, featureLevel: this.featureLevel, frameMs: this.avg, gpuMs: this.gpuMs, goalMs: this.goal, bound: this.bound };
  }

  /** At the bottom and still late: this tier is too much for the machine. */
  get exhausted(): boolean {
    return this.scale <= this.min + 1e-3 && this.featureLevel === MAX_FEATURE_LEVEL && this.bound !== 'other' && this.avg > this.goal * 1.5;
  }

  /**
   * @param interval real time since the previous rendered frame (ms)
   * @param gpu      GPU time of the newest finished measurement (ms), null when there is none
   * @param cpu      time the main thread spent on the last frame (ms)
   * @returns true when scale or level changed
   */
  update(interval: number, gpu: number | null = null, cpu = 0): boolean {
    if (!(interval > 0)) return false;
    this.handsOff -= interval;
    if (this.blockFor > 0 && (this.blockFor -= interval) <= 0) this.block = Infinity;
    if (interval > HITCH) {
      // a tab in the background, a debugger, a level load. A machine that slow is dealt with before play (tiers)
      this.forget(4);
      return false;
    }
    this.avg += (Math.min(interval, this.avg * 2.5) - this.avg) * 0.1;
    this.deaf -= interval;
    if (this.skip > 0 || this.deaf > 0) {
      this.skip--;
      return false;
    }
    this.dt[this.head] = interval;
    this.gpu[this.head] = gpu ?? -1;
    if (gpu !== null) this.gpuCount++;
    this.head = (this.head + 1) % N;
    this.count++;
    this.sinceChange += interval;
    this.sinceLower += interval;
    this.watchDisplay();

    const goal = this.goal;
    // the newest 8 frames, or a third of a second when they are short
    let n = 0;
    let span = 0;
    let late = 0; // frames that missed their slot
    const have = Math.min(this.count, N);
    while (n < have && (n < 8 || span < 330)) {
      const d = this.dt[(this.head - 1 - n + N) % N];
      span += d;
      if (d > goal * LATE) late++;
      n++;
    }
    if (n < 8) return false;
    const seen = this.median(this.dt, n);
    this.gpuMs = this.gpuCount >= 5 ? this.median(this.gpu, Math.min(have, 24)) : null;
    const timed = this.distrust ? null : this.gpuMs;

    // Without a timer the pattern has to tell: a GPU that is too slow is late with nearly every frame, a page that stumbles with some.
    if (late >= (timed !== null ? Math.max(3, n * 0.35) : Math.max(4, n * 0.55))) {
      this.trouble += interval;
      if (timed === null && !this.before && this.trouble < (this.well > 6000 ? DOUBT : EVIDENCE)) return false;
      return this.tooSlow(seen, timed, cpu, span);
    }
    this.trouble = 0;
    this.innocentFor = 0;
    if (late <= n * 0.05) {
      this.steady += interval;
      this.well += interval;
      if (this.bound === 'gpu' && this.steady > 3000) this.bound = null;
      return this.inTime(seen, timed, interval, span / n);
    }
    this.steady = 0;
    return false;
  }

  private tooSlow(seen: number, timed: number | null, cpu: number, span: number): boolean {
    this.steady = 0;
    if (this.rate === 'on') {
      // the display's own rate was a bonus: give the resolution back before anything else is judged
      this.rate = 'failed';
      return this.set(Math.max(this.scale, round20(this.start)), this.featureLevel);
    }
    const { goal } = this;
    if (timed !== null && timed < goal * 0.9 && timed < seen * 0.7) {
      // the GPU was done long before: main thread, compositor, energy saver
      this.bound = 'other';
      this.innocentFor += this.dt[(this.head - 1 + N) % N];
      if (this.innocentFor < 3000 || cpu > seen * 0.5) return false;
      this.distrust = true; // nothing else explains it: believe the clock on the wall
      this.innocentFor = 0;
      return false;
    }
    if (this.handsOff > 0) return false;
    if (timed === null && this.before) {
      // Did the last steps help at all? A display that waits for its next refresh hides a gain until it is worth a whole
      // period: from two periods per frame only half the work is sure to show.
      const b = this.before;
      const expected = costOf(this.scale, this.featureLevel) / costOf(b.scale, b.level);
      const k = Math.max(2, Math.round(b.ms / this.period));
      if (expected < (k - 1) / k && seen > b.ms * 0.93) {
        this.bound = 'other';
        this.handsOff = this.penalty;
        this.penalty = Math.min(this.penalty * 2, 600000);
        this.before = null;
        return this.set(b.scale, b.level);
      }
    }
    if (this.sinceChange < 300 && span < 300) return false;
    this.bound = 'gpu';
    if (this.scale <= this.min + 1e-3 && this.featureLevel >= MAX_FEATURE_LEVEL) return false;
    // several steps down in a row are one retreat
    if (!this.before || this.climbing) this.wait = Math.min(this.sinceLower < 120000 ? this.wait * 2 : WAIT0, WAIT_MAX);
    this.sinceLower = 0;
    if (this.climbing && this.last && this.sinceChange < 6000) {
      // the last raise was one too many: back to what held, and leave it at that for a while
      this.climbing = false;
      this.block = costOf(this.scale, this.featureLevel);
      this.blockFor = this.blockNext;
      this.blockNext = Math.min(this.blockNext * 2, 600000);
      return this.set(this.last.scale, this.last.level);
    }
    this.climbing = false;
    this.before ??= { ms: seen, scale: this.scale, level: this.featureLevel };
    if (this.scale > this.min + 1e-3) {
      // a display that waits for the next refresh shows up to a period more than the frame took
      const took = timed ?? (seen < goal * 2.2 ? goal * 1.3 : seen - this.period * 0.5);
      const s = this.fit(((goal * AIM) / took) * costOf(this.scale, this.featureLevel), this.featureLevel);
      return this.set(Math.min(s, round20(this.scale - 0.05)), this.featureLevel);
    }
    return this.set(this.scale, this.featureLevel + 1);
  }

  private inTime(seen: number, timed: number | null, interval: number, mean: number): boolean {
    this.before = null;
    const { goal } = this;
    const top = timed !== null ? 1 : round20(this.start);
    if (this.scale < top - 1e-3 || this.featureLevel > 0) {
      if (this.rate === 'on') return false;
      if (this.steady < (this.climbing ? WAIT0 : this.wait)) return false;
      // without a timer the interval is an upper bound of the GPU time: enough on a display faster than the goal
      const took = timed ?? (seen < goal * 0.8 ? seen : null);
      const now = costOf(this.scale, this.featureLevel);
      const can = Math.min(this.block - 0.01, took === null ? Infinity : ((goal * ROOM) / took) * now);
      if (this.featureLevel > 0) {
        if (costOf(this.scale, this.featureLevel - 1) > can) return false;
        return this.raise(this.scale, this.featureLevel - 1);
      }
      // at most a fifth at a time with a prediction or after a first retreat, a tenth without
      const s = Math.min(top, round20(this.scale + (took === null && this.wait > WAIT0 ? 0.1 : 0.2)), can === Infinity ? 1 : this.fit(can, 0));
      if (s < this.scale + 0.049) return false;
      return this.raise(s, 0);
    }
    this.wait = this.sinceLower > 120000 ? Math.max(WAIT0, this.wait - interval * 0.25) : this.wait;
    // all of the picture, in time: is the display's own rate within reach?
    if (this.rate === 'no' && timed !== null && this.period < goal * 0.8 && this.steady > 3000 && mean > this.period * 1.12) {
      if (timed < this.period * 0.8) return false; // the GPU is not what holds it back
      const s = this.fit(((this.period * 0.84) / timed) * costOf(this.scale, 0), 0);
      if (s >= 0.85 - 1e-3 && s < this.scale) {
        this.rate = 'on';
        return this.set(s, 0);
      }
    }
    if (this.rate === 'on' && this.steady > 2500 && mean > this.period * 1.12) {
      this.rate = 'failed';
      return this.set(top, 0);
    }
    return false;
  }

  private raise(scale: number, level: number): boolean {
    this.last = { scale: this.scale, level: this.featureLevel };
    this.climbing = true;
    return this.set(scale, level);
  }

  private set(scale: number, level: number): boolean {
    const s = Math.min(1, Math.max(this.min, round20(scale)));
    if (Math.abs(s - this.scale) < 1e-3 && level === this.featureLevel) return false;
    this.scale = s;
    this.featureLevel = level;
    this.sinceChange = 0;
    this.steady = this.well = 0;
    this.avg = Math.min(this.avg, this.goal * 1.2);
    // frames in flight were drawn with the old setting, and new render targets cost the first one a little
    this.forget(3);
    return true;
  }

  /** Largest scale whose cost is at most `cost`. */
  private fit(cost: number, level: number): number {
    const q = (cost - FIXED) / ((1 - FIXED) * FEATURES[level]);
    return Math.min(1, Math.max(this.min, q > 0 ? floor20(Math.sqrt(q)) : this.min));
  }

  private forget(frames: number): void {
    this.trouble = 0;
    this.head = this.count = this.gpuCount = 0;
    this.skip = frames;
  }

  /** The display's period shows itself whenever some frames are early enough: remember the shortest that repeats. */
  private watchDisplay(): void {
    if (this.count < 24 || this.count % 16) return;
    this.median(this.dt, 24); // leaves the newest 24 in order
    const p = this.sorted[4];
    if (p > this.period * 0.9 || p < 3 || this.sorted[5] - this.sorted[1] > p * 0.12) return;
    // the usual rates; anything else is a variable one and taken as it is
    this.period = RATES.map((hz) => 1000 / hz).find((k) => Math.abs(p - k) < k * 0.04) ?? Math.max(4, p);
  }

  /**
   * An animation frame in which nothing was drawn (loading, a screen in front of the picture). Those come as fast as the display goes, so
   * they show its rate even on a machine that never draws that fast: 20.8 ms are three refreshes of a 144 Hz display, late, and yet nearly
   * on time for 60 Hz. Only the usual rates count, the main thread is busy at such times.
   */
  idle(interval: number): void {
    const q = this.quiet;
    q[this.quietCount++ % q.length] = interval;
    if (this.quietCount < q.length || this.quietCount % 6) return;
    const s = this.quietSorted;
    s.set(q);
    s.sort();
    if (s[5] - s[1] > s[4] * 0.06) return;
    const p = RATES.map((hz) => 1000 / hz).find((k) => Math.abs(s[4] - k) < k * 0.04);
    if (p && p < this.period * 0.9) this.period = p;
  }
  private readonly quiet = new Float32Array(24);
  private readonly quietSorted = new Float32Array(24);
  private quietCount = 0;

  /** How many such frames there have been. After 30 in a row the rate is known. */
  get quietFrames(): number {
    return this.quietCount;
  }

  /** Median of the newest `n` entries (missing GPU times are left out). */
  private median(ring: Float32Array, n: number): number {
    const s = this.sorted;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const v = ring[(this.head - 1 - i + N) % N];
      if (v < 0) continue;
      let j = m++;
      while (j > 0 && s[j - 1] > v) {
        s[j] = s[j - 1];
        j--;
      }
      s[j] = v;
    }
    return m ? s[m >> 1] : 0;
  }
}

/** Older name, still used by the game loop. */
export { QualityGovernor as DynamicResolution };
