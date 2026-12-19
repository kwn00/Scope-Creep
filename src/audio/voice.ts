import type { Sfx } from '../types';
import { clamp, type NoiseBank } from './dsp';

/** Number of time constants after which an exponential decay is treated as silent (≈ −60 dB). */
const TAIL = 7;
/** Fade applied when a voice is stolen, long enough to never click. */
const KILL_FADE = 0.025;

export type NoiseColor = keyof NoiseBank;

/** Attack → (hold) → exponential release envelope on a gain param. */
export interface EnvOpts {
  /** Start time (context seconds). */
  t: number;
  /** Linear attack, seconds (default 2 ms). */
  a?: number;
  /** Hold at peak before the release starts, seconds (default 0). */
  hold?: number;
  /** Release time constant, seconds. */
  tau: number;
  /** Peak gain. */
  g: number;
}

export interface ToneOpts extends EnvOpts {
  type?: OscillatorType;
  f: number;
  /** Optional exponential glide target frequency. */
  f2?: number;
  glide?: number;
  detune?: number;
  dest?: AudioNode;
}

export interface NoiseOpts extends EnvOpts {
  color?: NoiseColor;
  filter?: BiquadFilterType;
  f: number;
  f2?: number;
  glide?: number;
  q?: number;
  rate?: number;
  dest?: AudioNode;
}

export interface BellOpts extends EnvOpts {
  f: number;
  /** Modulator / carrier frequency ratio. */
  ratio: number;
  /** Peak modulation index (in multiples of the carrier frequency). */
  index: number;
  /** Time constant of the index decay (brightness fades faster than loudness). */
  indexTau: number;
  dest?: AudioNode;
}

/**
 * One fire-and-forget sound effect instance. Recipes build their small node graph through the
 * helpers below; every node is tracked and disconnected once the last source has ended, and the
 * whole voice can be faded out instantly when the engine needs to steal it.
 */
export class Voice {
  readonly out: GainNode;
  readonly startTime: number;
  endTime: number;
  dying = false;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private live = 0;
  private committed = false;
  private disposed = false;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly name: Sfx,
    readonly priority: number,
    private readonly bank: NoiseBank,
    dest: AudioNode,
    readonly level: number,
    private readonly onDone: (v: Voice) => void,
  ) {
    this.startTime = ctx.currentTime;
    this.endTime = this.startTime;
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(dest);
  }

  /** Extra parallel send (e.g. to the reverb). */
  send(dest: AudioNode, amount: number): void {
    const g = this.gain(amount);
    this.out.connect(g);
    g.connect(dest);
  }

  gain(value = 0): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    this.nodes.push(g);
    return g;
  }

  /** A filter feeding `dest` (default the voice output). */
  filter(type: BiquadFilterType, f: number, q = 0.7, dest: AudioNode = this.out): BiquadFilterNode {
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = this.safeFreq(f);
    flt.Q.value = q;
    flt.connect(dest);
    this.nodes.push(flt);
    return flt;
  }

  /** A stereo position feeding `dest`; falls back to a pass-through where unsupported. */
  panner(pan: number, dest: AudioNode = this.out): AudioNode {
    const ctx = this.ctx;
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(dest);
      this.nodes.push(p);
      return p;
    }
    const g = this.gain(1);
    g.connect(dest);
    return g;
  }

  /** Oscillator with optional exponential pitch glide and an amplitude envelope. */
  tone(o: ToneOpts): void {
    const osc = this.ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    const f = this.safeFreq(o.f);
    osc.frequency.setValueAtTime(f, o.t);
    if (o.f2 !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(this.safeFreq(o.f2), o.t + Math.max(0.002, o.glide ?? 0.1));
    }
    if (o.detune) osc.detune.value = o.detune;
    const g = this.gain(0);
    osc.connect(g);
    g.connect(o.dest ?? this.out);
    this.source(osc, o.t, this.env(g.gain, o));
  }

  /** Filtered noise burst (random start offset so repeats never sound identical). */
  noise(o: NoiseOpts): void {
    const buf = this.bank[o.color ?? 'white'];
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    if (o.rate !== undefined) src.playbackRate.value = clamp(o.rate, 0.05, 8);
    const flt = this.ctx.createBiquadFilter();
    flt.type = o.filter ?? 'bandpass';
    flt.Q.value = o.q ?? 0.8;
    flt.frequency.setValueAtTime(this.safeFreq(o.f), o.t);
    if (o.f2 !== undefined) {
      flt.frequency.exponentialRampToValueAtTime(this.safeFreq(o.f2), o.t + Math.max(0.002, o.glide ?? 0.1));
    }
    this.nodes.push(flt);
    const g = this.gain(0);
    src.connect(flt);
    flt.connect(g);
    g.connect(o.dest ?? this.out);
    this.source(src, o.t, this.env(g.gain, o), Math.random() * (buf.duration * 0.9));
  }

  /** Two-operator FM bell / tine: bright attack that mellows as the index decays. */
  bell(o: BellOpts): void {
    const ctx = this.ctx;
    const f = this.safeFreq(o.f);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = Math.min(f * o.ratio, ctx.sampleRate * 0.45);
    const mg = this.gain(0);
    mg.gain.setValueAtTime(o.index * f, o.t);
    mg.gain.setTargetAtTime(o.index * f * 0.08, o.t, Math.max(0.005, o.indexTau));
    mod.connect(mg);
    mg.connect(car.frequency);
    const g = this.gain(0);
    car.connect(g);
    g.connect(o.dest ?? this.out);
    const end = this.env(g.gain, o);
    this.source(car, o.t, end);
    this.source(mod, o.t, end);
  }

  /** Called once the recipe is built. */
  commit(): void {
    this.committed = true;
    if (this.live === 0) this.dispose();
  }

  /** Steal this voice: quick fade, then stop everything. */
  kill(now: number): void {
    if (this.dying || this.disposed) return;
    this.dying = true;
    const p = this.out.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(this.level, now);
    p.linearRampToValueAtTime(0, now + KILL_FADE);
    const stopAt = now + KILL_FADE + 0.005;
    for (const s of this.sources) {
      try {
        s.stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
    if (stopAt < this.endTime) this.endTime = stopAt;
  }

  private env(p: AudioParam, o: EnvOpts): number {
    const a = Math.max(0.0005, o.a ?? 0.002);
    const hold = Math.max(0, o.hold ?? 0);
    const tau = Math.max(0.001, o.tau);
    p.setValueAtTime(0, o.t);
    p.linearRampToValueAtTime(o.g, o.t + a);
    if (hold > 0) p.setValueAtTime(o.g, o.t + a + hold);
    p.setTargetAtTime(0, o.t + a + hold, tau);
    const end = o.t + a + hold + tau * TAIL;
    if (end > this.endTime) this.endTime = end;
    return end;
  }

  private source(src: AudioScheduledSourceNode, start: number, stop: number, offset?: number): void {
    this.sources.push(src);
    this.live++;
    src.onended = this.onSourceEnded;
    if (offset !== undefined && src instanceof AudioBufferSourceNode) src.start(start, offset);
    else src.start(start);
    src.stop(stop);
  }

  private readonly onSourceEnded = (): void => {
    this.live--;
    if (this.live <= 0 && this.committed) this.dispose();
  };

  private safeFreq(f: number): number {
    return clamp(Number.isFinite(f) ? f : 440, 10, this.ctx.sampleRate * 0.48);
  }

  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sources) {
      s.onended = null;
      s.disconnect();
    }
    for (const n of this.nodes) n.disconnect();
    this.out.disconnect();
    this.sources.length = 0;
    this.nodes.length = 0;
    this.onDone(this);
  }
}
