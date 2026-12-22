/**
 * Adaptive quality. Feed it the real frame interval of every rendered frame of realtime play.
 *
 * 1. Internal resolution: 1 … `min` in steps of 0.05 (down 0.1 at a time, quickly; up slowly).
 * 2. When the frame is still over budget at the minimum scale, expensive features go one at a time:
 *      level 1  no screen-space reflections      (the material's probe reflection stays)
 *      level 2  + no ray-marched light           (analytic haze takes over)
 *      level 3  + single-slice ambient occlusion
 * 3. Recovery runs in the opposite order: features first need the scale back at ≥ 0.8 with time to
 *    spare; a level that failed is remembered and not retried for a while (doubling each time), so the
 *    picture does not oscillate.
 *
 * On a vsync'd 60 Hz display a frame never reads faster than ~16.7 ms, so "steady under 18 ms" counts as
 * headroom too, probed carefully.
 */
export const MAX_FEATURE_LEVEL = 3;

export interface GovernorState {
  scale: number;
  featureLevel: number;
  frameMs: number;
}

const OVER = 22;        // ms: clearly missing 60 Hz
const FAST = 13;        // ms: headroom on a high-refresh display
const STEADY = 18;      // ms: holding 60 Hz
const PRIME_TARGET = 13; // ms a frame may take when nothing waits for the display

export class QualityGovernor {
  scale = 1;
  /** Features switched off so far (0 = everything the tier has). */
  featureLevel = 0;
  readonly min: number;
  private avg = 16.7;
  private samples = 0;
  private cooldown = 0;
  private steady = 0;
  private ceiling = 1;
  private ceilingTtl = 0;
  /** Lowest level not allowed to be left yet, for how long, and the next penalty. */
  private levelTtl = 0;
  private levelPenalty = 20000;

  constructor(min = 0.6) {
    this.min = min;
  }

  reset(): void {
    this.scale = 1;
    this.featureLevel = 0;
    this.avg = 16.7;
    this.samples = 0;
    this.cooldown = 0;
    this.steady = 0;
    this.ceiling = 1;
    this.ceilingTtl = 0;
    this.levelTtl = 0;
    this.levelPenalty = 20000;
  }

  /**
   * Start from a measurement instead of from full quality: `ms` = one whole frame at scale 1, all features on
   * (Game.calibrate). Slow machines begin where they would have ended after seconds of stutter; whatever turns
   * out to be too pessimistic is taken back by update() as usual.
   */
  prime(ms: number): void {
    this.reset();
    if (!(ms > PRIME_TARGET)) return;
    // about two thirds of a frame follow the number of pixels
    const fits = Math.sqrt(Math.max(0.05, (PRIME_TARGET / ms - 0.33) / 0.67));
    this.scale = Math.round(Math.min(1, Math.max(this.min, fits)) * 20) / 20;
    let left = ms * (0.33 + 0.67 * this.scale * this.scale);
    while (left > 16 && this.featureLevel < MAX_FEATURE_LEVEL) {
      this.featureLevel++;
      left *= 0.8;
    }
    this.avg = Math.min(left, 20);
    this.levelTtl = this.featureLevel ? 12000 : 0;
  }

  /** Smoothed frame time (ms). */
  get frameMs(): number {
    return this.avg;
  }

  get state(): GovernorState {
    return { scale: this.scale, featureLevel: this.featureLevel, frameMs: this.avg };
  }

  /** @param dtMs real time since the previous rendered frame. Returns true when scale or level changed. */
  update(dtMs: number): boolean {
    // tab switches and loading hitches say nothing about GPU load; a single spike counts as 2.5 frames at most
    if (!(dtMs > 0) || dtMs > 1000) return false;
    this.samples++;
    this.avg += (Math.min(dtMs, 100, this.avg * 2.5) - this.avg) * 0.08;
    this.ceilingTtl -= dtMs;
    this.levelTtl -= dtMs;
    if (this.ceilingTtl <= 0) this.ceiling = 1;
    if (this.samples < 20) return false;
    this.cooldown -= dtMs;
    if (this.cooldown > 0) return false;

    const scale0 = this.scale;
    const level0 = this.featureLevel;
    if (this.avg > OVER) {
      this.steady = 0;
      if (this.scale > this.min + 1e-3) {
        this.ceiling = Math.max(this.min, this.scale - 0.05);
        this.ceilingTtl = 10000;
        this.scale = Math.max(this.min, this.scale - 0.1);
        this.cooldown = 600;
      } else if (this.featureLevel < MAX_FEATURE_LEVEL) {
        this.featureLevel++;
        this.levelTtl = this.levelPenalty;
        this.levelPenalty = Math.min(this.levelPenalty * 2, 240000);
        this.cooldown = 900;
      }
    } else if (this.avg < STEADY) {
      this.steady += dtMs;
      const fast = this.avg < FAST;
      if (this.featureLevel > 0 && this.scale >= 0.8 - 1e-3 && this.levelTtl <= 0 && this.steady > (fast ? 2000 : 4000)) {
        this.featureLevel--;
        this.cooldown = 1500;
        this.steady = 0;
      } else if (this.scale < 1 && fast) {
        this.scale = Math.min(1, this.scale + 0.1);
        this.cooldown = 1000;
        this.steady = Math.min(this.steady, 2000);
      } else if (this.scale < 1 && this.steady > 3000 && this.scale + 0.05 <= this.ceiling + 1e-3) {
        this.scale = Math.min(1, this.scale + 0.05);
        this.cooldown = 1500;
        this.steady = 0;
      }
    } else {
      this.steady = 0;
    }
    this.scale = Math.round(this.scale * 20) / 20;
    if (this.scale !== scale0 || this.featureLevel !== level0) {
      // the new setting needs a few frames before its timing means anything
      this.avg = Math.min(this.avg, 20);
      return true;
    }
    return false;
  }
}

/** Older name, still used by the game loop. */
export { QualityGovernor as DynamicResolution };
