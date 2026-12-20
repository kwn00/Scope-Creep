/**
 * Dynamic resolution controller. Feed it the real frame interval every rendered frame of realtime
 * play; it returns the internal render scale (0.6 … 1, steps of 0.05).
 *
 * - smoothed frame time > 22 ms ⇒ drop 0.1 (quickly: 0.6 s cooldown) and remember that ceiling.
 * - < 13 ms ⇒ raise 0.1.
 * - on a 60 Hz vsync'd display frame time never goes below ~16.7 ms, so after 3 s of steady
 *   < 18 ms frames the scale creeps up 0.05 — unless it recently failed at that level (10 s memory).
 */
export class DynamicResolution {
  scale = 1;
  readonly min: number;
  private avg = 16.7;
  private samples = 0;
  private cooldown = 0;
  private steady = 0;
  private ceiling = 1;
  private ceilingTtl = 0;

  constructor(min = 0.6) {
    this.min = min;
  }

  reset(): void {
    this.scale = 1;
    this.avg = 16.7;
    this.samples = 0;
    this.cooldown = 0;
    this.steady = 0;
    this.ceiling = 1;
    this.ceilingTtl = 0;
  }

  /** Smoothed frame time (ms), for debugging. */
  get frameMs(): number {
    return this.avg;
  }

  /** @param dtMs real time since the previous rendered frame. Returns true when the scale changed. */
  update(dtMs: number): boolean {
    // tab switches / loading hitches say nothing about GPU load; single spikes are clamped
    if (!(dtMs > 0) || dtMs > 1000) return false;
    const d = Math.min(dtMs, 100);
    this.samples++;
    this.avg += (d - this.avg) * 0.08;
    if (this.samples < 20) return false;
    this.ceilingTtl -= dtMs;
    if (this.ceilingTtl <= 0) this.ceiling = 1;
    this.cooldown -= dtMs;
    if (this.cooldown > 0) return false;
    const before = this.scale;
    if (this.avg > 22 && this.scale > this.min + 1e-3) {
      this.ceiling = Math.max(this.min, this.scale - 0.05);
      this.ceilingTtl = 10000;
      this.scale = Math.max(this.min, this.scale - 0.1);
      this.cooldown = 600;
      this.steady = 0;
    } else if (this.avg < 13 && this.scale < 1) {
      this.scale = Math.min(1, this.scale + 0.1);
      this.cooldown = 1000;
      this.steady = 0;
    } else if (this.avg < 18 && this.scale < 1) {
      this.steady += dtMs;
      if (this.steady > 3000 && this.scale + 0.05 <= this.ceiling + 1e-3) {
        this.scale = Math.min(1, this.scale + 0.05);
        this.cooldown = 1500;
        this.steady = 0;
      }
    } else {
      this.steady = 0;
    }
    this.scale = Math.round(this.scale * 20) / 20;
    if (this.scale !== before) {
      // the new scale needs a few frames before its timing means anything
      this.avg = Math.min(this.avg, 20);
      return true;
    }
    return false;
  }
}
