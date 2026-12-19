import { clamp, type NoiseBank } from './dsp';

/** |d ln(scale)/dt| below this is treated as "not scaling". */
const RATE_EPS = 0.05;
/** |rate| at which the whoosh reaches full loudness. */
const RATE_FULL = 3.2;
/** Overall loudness of the whoosh at full rate. */
const LEVEL = 0.34;
/** Seconds without an update before the whoosh fades by itself (caller stopped calling). */
const STALE_AFTER = 0.25;
/** Seconds of silence after which the loop's sources are torn down to save CPU. */
const IDLE_TEARDOWN = 2.5;
/** Min seconds between automation updates of the frequency params. */
const FREQ_UPDATE_INTERVAL = 1 / 30;

interface LoopNodes {
  noise: AudioBufferSourceNode;
  band: BiquadFilterNode;
  tone: OscillatorNode;
  out: GainNode;
  all: AudioNode[];
}

/**
 * Continuous "scaling" whoosh: band-passed pink noise plus a soft sine-like tone (fundamental with
 * a touch of octave so it stays audible on laptop speakers when it goes low) whose pitch follows
 * log(scale) — bigger is lower — and whose loudness follows |rate|.
 *
 * `update()` is designed to be called every frame: a handful of float ops, and AudioParam
 * automation only when a target actually moved. The sources exist only while audible (plus a
 * short idle grace period) and a watchdog fades the sound out if the caller stops updating.
 */
export class ScalingLoop {
  private nodes: LoopNodes | null = null;
  private wave: PeriodicWave | null = null;
  private level = 0;
  private toneHz = 0;
  private bandHz = 0;
  private lastFreqUpdate = -1;
  private lastCall = 0;
  private silentSince = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    private readonly bank: NoiseBank,
  ) {}

  update(rate: number, scale: number): void {
    const r = rate < 0 ? -rate : rate;
    const target = r < RATE_EPS ? 0 : Math.pow(Math.min(1, (r - RATE_EPS) / RATE_FULL), 0.6);
    if (target === 0 && this.nodes === null) return; // idle fast path
    const now = this.ctx.currentTime;
    this.lastCall = now;
    if (this.nodes === null) this.build(now);
    const n = this.nodes!;

    if (target > 0) {
      const ls = Math.log2(clamp(scale, 0.01, 1000));
      const toneHz = clamp(300 * Math.pow(2, -0.42 * ls), 62, 1100);
      const bright = 1 + 0.9 * Math.min(1, r / RATE_FULL);
      const bandHz = clamp(1300 * Math.pow(2, -0.33 * ls) * bright * (rate > 0 ? 0.85 : 1.2), 160, 7500);
      if (now - this.lastFreqUpdate >= FREQ_UPDATE_INTERVAL || this.level === 0) {
        if (this.level === 0 || Math.abs(toneHz - this.toneHz) > this.toneHz * 0.003) {
          // Jump straight to the right pitch when fading in from silence.
          const tc = this.level === 0 ? 0.005 : 0.05;
          n.tone.frequency.setTargetAtTime(toneHz, now, tc);
          this.toneHz = toneHz;
        }
        if (this.level === 0 || Math.abs(bandHz - this.bandHz) > this.bandHz * 0.01) {
          n.band.frequency.setTargetAtTime(bandHz, now, this.level === 0 ? 0.005 : 0.07);
          this.bandHz = bandHz;
        }
        this.lastFreqUpdate = now;
      }
    }

    if (Math.abs(target - this.level) > 0.015 || (target === 0) !== (this.level === 0)) {
      const tc = target > this.level ? 0.045 : 0.12;
      n.out.gain.setTargetAtTime(target * LEVEL, now, tc);
      if (target === 0 && this.level !== 0) this.silentSince = now;
      this.level = target;
    }
    if (target > 0) this.ensureWatchdog();
  }

  /** Fade out immediately (e.g. pause, drop). */
  silence(): void {
    if (!this.nodes || this.level === 0) return;
    const now = this.ctx.currentTime;
    this.nodes.out.gain.setTargetAtTime(0, now, 0.06);
    this.level = 0;
    this.silentSince = now;
  }

  dispose(): void {
    this.stopWatchdog();
    this.teardown();
  }

  private build(now: number): void {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.dest);

    const noise = ctx.createBufferSource();
    noise.buffer = this.bank.pink;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    band.frequency.value = 1300;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.75;
    noise.connect(band);
    band.connect(noiseGain);
    noiseGain.connect(out);

    const tone = ctx.createOscillator();
    this.wave ??= ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0]), new Float32Array([0, 1, 0.3, 0.06]));
    tone.setPeriodicWave(this.wave);
    tone.frequency.value = 300;
    const toneGain = ctx.createGain();
    toneGain.gain.value = 0.3;
    tone.connect(toneGain);
    toneGain.connect(out);

    noise.start(now, Math.random() * 2);
    tone.start(now);
    this.nodes = { noise, band, tone, out, all: [noise, band, noiseGain, tone, toneGain, out] };
    this.level = 0;
  }

  private teardown(): void {
    const n = this.nodes;
    if (!n) return;
    this.nodes = null;
    this.level = 0;
    const at = this.ctx.currentTime + 0.05;
    n.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    try {
      n.noise.stop(at);
      n.tone.stop(at);
    } catch {
      /* already stopped */
    }
    n.tone.onended = () => {
      for (const node of n.all) node.disconnect();
    };
  }

  private ensureWatchdog(): void {
    if (this.watchdog !== null) return;
    this.watchdog = setInterval(this.checkIdle, 100);
  }

  private stopWatchdog(): void {
    if (this.watchdog === null) return;
    clearInterval(this.watchdog);
    this.watchdog = null;
  }

  private readonly checkIdle = (): void => {
    const now = this.ctx.currentTime;
    if (this.level > 0 && now - this.lastCall > STALE_AFTER) this.silence();
    if (this.level === 0 && now - this.silentSince > IDLE_TEARDOWN) {
      this.teardown();
      this.stopWatchdog();
    }
  };
}
