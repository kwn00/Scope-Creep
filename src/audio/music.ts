import { clamp, mtof, pick, rand, type NoiseBank } from './dsp';

/**
 * Generative "elevator lounge / lo-fi office" background music.
 *
 * A look-ahead scheduler (timer every ~90 ms, scheduling ~0.5 s ahead on the audio clock) walks
 * a 16th-note grid with a gentle swing. Jazz progressions (maj9 / m9 / 13 / sus / lydian) are
 * voice-led on an FM Rhodes with stereo tremolo and tape "wow", over a soft triangle bass, brushed
 * noise hats, an occasional sine kick and sparse vibraphone twinkles. Arrangement density, the
 * progression and occasionally the key evolve every 8-bar phrase, so it never audibly loops.
 *
 * CPU: ~100 short-lived nodes per bar (≈3 s), each note disconnects itself when it ends; nothing
 * runs while the music is off.
 */

const BPM = 76;
const S16 = 60 / BPM / 4; // seconds per 16th note
const SWING = 0.2 * S16; // off-16ths are late by this much (~60% swing)
const LOOKAHEAD = 0.5;
const TICK_MS = 90;
const FADE_IN_TAU = 0.9;
const FADE_OUT_TAU = 0.3;
const TEARDOWN_MS = 2400;
const WOW_CENTS = 6;
const WOW_RATE = 2 * Math.PI * 0.11;

type Quality = 'maj9' | 'm9' | 'm11' | 'dom13' | 'sus' | 'lyd' | 'six9';

/** Rootless voicings (intervals above the chord root; the bass supplies the root). */
const QUALITY: Record<Quality, readonly number[]> = {
  maj9: [4, 7, 11, 14],
  m9: [3, 7, 10, 14],
  m11: [3, 10, 14, 17],
  dom13: [4, 10, 14, 21],
  sus: [5, 10, 14, 19],
  lyd: [4, 7, 11, 18],
  six9: [4, 9, 14, 19],
};

interface Chord { r: number; q: Quality }

/** Progressions in scale-degree semitones relative to the key. One chord per bar. */
const PROGRESSIONS: readonly (readonly Chord[])[] = [
  [{ r: 0, q: 'maj9' }, { r: 9, q: 'm9' }, { r: 2, q: 'm9' }, { r: 7, q: 'dom13' }],
  [{ r: 2, q: 'm9' }, { r: 7, q: 'dom13' }, { r: 0, q: 'maj9' }, { r: 0, q: 'six9' }],
  [{ r: 5, q: 'maj9' }, { r: 4, q: 'm9' }, { r: 2, q: 'm11' }, { r: 7, q: 'sus' }],
  [{ r: 0, q: 'maj9' }, { r: 5, q: 'lyd' }, { r: 4, q: 'm9' }, { r: 9, q: 'm9' }],
  [{ r: 9, q: 'm9' }, { r: 2, q: 'm11' }, { r: 7, q: 'sus' }, { r: 0, q: 'maj9' }],
  [{ r: 5, q: 'lyd' }, { r: 7, q: 'sus' }, { r: 4, q: 'm9' }, { r: 9, q: 'm11' }],
];

/** Comping rhythms: [startStep, lengthSteps, velocity]. */
type Hit = readonly [number, number, number];
const COMP_PAD: readonly Hit[] = [[0, 16, 0.5]];
const COMP_PATTERNS: readonly (readonly Hit[])[] = [
  [[0, 6, 0.7], [6, 10, 0.55]],
  [[0, 3, 0.68], [3, 7, 0.5], [10, 6, 0.56]],
  [[2, 6, 0.62], [8, 8, 0.55]],
  [[0, 10, 0.7], [10, 6, 0.5]],
  [[0, 4, 0.66], [6, 2, 0.45], [8, 8, 0.58]],
  [[0, 14, 0.62], [14, 2, 0.42]],
];

/** Bass rhythms: [startStep, lengthSteps, degree] — 0 root, 7 fifth, -1 approach to next root. */
type BassHit = readonly [number, number, number];
const BASS_SPARSE: readonly BassHit[] = [[0, 12, 0], [12, 4, 7]];
const BASS_PATTERNS: readonly (readonly BassHit[])[] = [
  [[0, 8, 0], [8, 6, 7], [14, 2, -1]],
  [[0, 6, 0], [6, 4, 0], [10, 4, 7], [14, 2, -1]],
  [[0, 10, 0], [10, 6, 7]],
  [[0, 3, 0], [3, 7, 0], [10, 4, 7], [14, 2, -1]],
];

/** Major pentatonic offsets for the twinkle melody. */
const PENTA = [0, 2, 4, 7, 9];

const ascending = (a: number, b: number): number => a - b;

interface MusicGraph {
  rhodes: GainNode;
  bass: GainNode;
  drums: GainNode;
  twinkleL: AudioNode;
  twinkleR: AudioNode;
  fade: GainNode;
  lfos: OscillatorNode[];
  all: AudioNode[];
}

export class MusicPlayer {
  private g: MusicGraph | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;
  private playing = false;

  // Musical position.
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  private rep = 0;
  private phrase = 0;
  private key = 5; // F
  private intensity = 0;
  private prog: readonly Chord[] = PROGRESSIONS[0]!;
  private nextProg: readonly Chord[] = PROGRESSIONS[1]!;

  // Per-bar plan.
  private comp: readonly Hit[] = COMP_PAD;
  private bassLine: readonly BassHit[] = BASS_SPARSE;
  private voicing: number[] = [57, 60, 64, 67];
  private readonly scratch: number[] = [0, 0, 0, 0];
  private readonly tmp: number[] = [0, 0, 0, 0];
  private rootPc = 5;
  private nextRootPc = 5;
  private melody = 5;
  private twinkleSide = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly bank: NoiseBank,
  ) {}

  get isPlaying(): boolean {
    return this.playing;
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    const now = this.ctx.currentTime;
    if (this.teardownTimer !== null) {
      // Restarted during a fade-out: just fade back in, the groove never stopped.
      clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    } else {
      this.g = this.buildGraph(now);
      this.resetPosition();
      this.nextTime = now + 0.08;
      this.timer = setInterval(this.tick, TICK_MS);
    }
    const fade = this.g!.fade.gain;
    fade.cancelScheduledValues(now);
    fade.setTargetAtTime(1, now, FADE_IN_TAU);
    this.tick();
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    const g = this.g;
    if (!g) return;
    const now = this.ctx.currentTime;
    g.fade.gain.cancelScheduledValues(now);
    g.fade.gain.setTargetAtTime(0, now, FADE_OUT_TAU);
    this.teardownTimer = setTimeout(this.teardown, TEARDOWN_MS);
  }

  dispose(): void {
    this.playing = false;
    if (this.teardownTimer !== null) clearTimeout(this.teardownTimer);
    this.teardown();
  }

  /** Schedule every grid step that starts before `until` (context time). */
  pump(until: number): void {
    if (!this.g) return;
    while (this.nextTime < until) {
      this.scheduleStep(this.nextTime);
      this.advance();
      this.nextTime += S16;
    }
  }

  private readonly tick = (): void => {
    if (!this.g) return;
    const ctx = this.ctx;
    if ('state' in ctx && ctx.state !== 'running' && !(isOffline(ctx))) return;
    const now = ctx.currentTime;
    if (this.nextTime < now + 0.01) {
      // Fell behind (main-thread stall, throttled timer): slip the grid instead of bursting
      // the missed notes all at once. The musical position just resumes where it was.
      const missed = Math.ceil((now + 0.03 - this.nextTime) / S16);
      this.nextTime += missed * S16;
    }
    this.pump(now + LOOKAHEAD);
  };

  private readonly teardown = (): void => {
    this.teardownTimer = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const g = this.g;
    this.g = null;
    if (!g) return;
    for (const o of g.lfos) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const n of g.all) n.disconnect();
  };

  // ───────────────────────────── graph ─────────────────────────────

  private buildGraph(now: number): MusicGraph {
    const ctx = this.ctx;
    const all: AudioNode[] = [];
    const node = <T extends AudioNode>(n: T): T => {
      all.push(n);
      return n;
    };
    const gain = (v: number): GainNode => {
      const g = node(ctx.createGain());
      g.gain.value = v;
      return g;
    };
    const panner = (v: number, dest: AudioNode): AudioNode => {
      if (typeof ctx.createStereoPanner === 'function') {
        const p = node(ctx.createStereoPanner());
        p.pan.value = v;
        p.connect(dest);
        return p;
      }
      const g = gain(1);
      g.connect(dest);
      return g;
    };

    const fade = gain(0);
    fade.connect(this.out);

    // Gentle lo-fi tilt on the whole mix.
    const tone = node(ctx.createBiquadFilter());
    tone.type = 'lowpass';
    tone.frequency.value = 9000;
    tone.Q.value = 0;
    tone.connect(fade);

    // Rhodes → warm lowpass → auto-pan tremolo.
    const rhodes = gain(1);
    const rhodesLp = node(ctx.createBiquadFilter());
    rhodesLp.type = 'lowpass';
    rhodesLp.frequency.value = 2600;
    rhodesLp.Q.value = 0;
    rhodes.connect(rhodesLp);
    const lfos: OscillatorNode[] = [];
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = node(ctx.createStereoPanner());
      rhodesLp.connect(pan);
      pan.connect(tone);
      const trem = node(ctx.createOscillator());
      trem.frequency.value = 0.42;
      const depth = gain(0.32);
      trem.connect(depth);
      depth.connect(pan.pan);
      lfos.push(trem);
    } else {
      rhodesLp.connect(tone);
    }

    const bass = gain(1);
    bass.connect(tone);
    const drums = gain(1);
    drums.connect(tone);
    const twinkleL = panner(-0.5, tone);
    const twinkleR = panner(0.5, tone);

    for (const o of lfos) o.start(now);
    return { rhodes, bass, drums, twinkleL, twinkleR, fade, lfos, all };
  }

  // ───────────────────────────── composition ─────────────────────────────

  private resetPosition(): void {
    this.step = 0;
    this.bar = 0;
    this.rep = 0;
    this.phrase = 0;
    this.intensity = 0;
    this.key = pick([5, 3, 10, 0, 2]);
    this.prog = pick(PROGRESSIONS);
    this.nextProg = this.pickNextProg();
    this.melody = 5;
  }

  private pickNextProg(): readonly Chord[] {
    let p = pick(PROGRESSIONS);
    if (p === this.prog) p = PROGRESSIONS[(PROGRESSIONS.indexOf(p) + 1) % PROGRESSIONS.length]!;
    return p;
  }

  /** Move the grid position forward one 16th, rolling bars / phrases. */
  private advance(): void {
    this.step++;
    if (this.step < 16) return;
    this.step = 0;
    this.bar++;
    if (this.bar < 4) return;
    this.bar = 0;
    this.rep++;
    if (this.rep < 2) return;
    this.rep = 0;
    this.phrase++;
    this.prog = this.nextProg;
    this.nextProg = this.pickNextProg();
    // Arrangement arc: build up, then breathe.
    if (this.phrase <= 3) this.intensity = this.phrase;
    else if (Math.random() < 0.14) this.intensity = Math.random() < 0.5 ? 0 : 1;
    else this.intensity = this.intensity < 2 ? 2 : Math.random() < 0.6 ? 3 : 2;
    // Occasional gentle modulation.
    if (this.phrase % 4 === 0 && Math.random() < 0.5) this.key = (this.key + pick([5, 7, 2, 10])) % 12;
  }

  private planBar(): void {
    const chord = this.prog[this.bar]!;
    const nextChord = this.bar < 3 ? this.prog[this.bar + 1]! : this.rep === 0 ? this.prog[0]! : this.nextProg[0]!;
    this.rootPc = (this.key + chord.r) % 12;
    this.nextRootPc = (this.key + nextChord.r) % 12;

    const iv = QUALITY[chord.q];
    for (let i = 0; i < 4; i++) this.scratch[i] = (this.rootPc + iv[i]!) % 12;
    this.voiceLead(this.scratch);

    this.comp = this.intensity === 0 ? COMP_PAD : pick(COMP_PATTERNS);
    this.bassLine = this.intensity <= 1 ? BASS_SPARSE : pick(BASS_PATTERNS);
  }

  /** Pick the register for the chord's pitch classes that moves the least from the last voicing. */
  private voiceLead(pcs: readonly number[]): void {
    const prev = this.voicing;
    let bestCost = Infinity;
    let bestLo = 55;
    const tmp = this.tmp;
    for (let lo = 52; lo <= 63; lo++) {
      for (let i = 0; i < 4; i++) tmp[i] = lo + ((pcs[i]! - lo) % 12 + 12) % 12;
      tmp.sort(ascending);
      let cost = 0;
      let sum = 0;
      for (let i = 0; i < 4; i++) {
        cost += Math.abs(tmp[i]! - prev[i]!);
        sum += tmp[i]!;
      }
      cost += 0.35 * Math.abs(sum / 4 - 62);
      if (cost < bestCost) {
        bestCost = cost;
        bestLo = lo;
      }
    }
    const v = this.voicing;
    for (let i = 0; i < 4; i++) v[i] = bestLo + ((pcs[i]! - bestLo) % 12 + 12) % 12;
    v.sort(ascending);
  }

  private scheduleStep(gridTime: number): void {
    const step = this.step;
    if (step === 0) this.planBar();
    const t = gridTime + (step & 1 ? SWING : 0);
    const level = this.intensity;

    // Rhodes comping.
    for (const [at, len, vel] of this.comp) {
      if (at !== step) continue;
      const dur = len * S16 + 0.05;
      const up = Math.random() < 0.7;
      const v = vel * rand(0.9, 1.08);
      for (let i = 0; i < 4; i++) {
        const idx = up ? i : 3 - i;
        this.rhodes(t + i * rand(0.006, 0.014) + rand(0, 0.004), this.voicing[idx]!, v * (idx === 3 ? 1 : 0.88), dur);
      }
      if (level === 0) this.rhodes(t, 41 + ((this.rootPc - 5 + 12) % 12), v * 0.75, dur);
    }

    // Bass.
    if (level >= 1) {
      for (const [at, len, deg] of this.bassLine) {
        if (at !== step) continue;
        const rootMidi = 40 + ((this.rootPc - 4 + 12) % 12); // E2..D#3
        let midi: number;
        if (deg === -1) {
          const nextMidi = 40 + ((this.nextRootPc - 4 + 12) % 12);
          midi = nextMidi === rootMidi ? rootMidi + 7 : nextMidi + (Math.random() < 0.6 ? -1 : 1);
        } else {
          midi = rootMidi + deg;
          if (midi > 55) midi -= 12;
        }
        this.bassNote(t + rand(0, 0.006), midi, (step === 0 ? 0.9 : 0.72) * rand(0.92, 1.05), len * S16);
      }
    }

    // Brushed kit.
    if (level >= 2) {
      if ((step & 1) === 0) this.hat(t + rand(-0.003, 0.004), (step & 3) === 2 ? 0.8 : 0.5);
      else if (Math.random() < 0.18) this.hat(t, 0.28);
      if (step === 4 || step === 12) this.swish(t, rand(0.5, 0.65));
    }
    if (level >= 3) {
      if (step === 0) this.kick(t, 0.85);
      else if (step === 10 && Math.random() < 0.7) this.kick(t, 0.6);
      else if (step === 7 && Math.random() < 0.15) this.kick(t, 0.4);
    }

    // Vibraphone twinkles: a slow random walk on the key's major pentatonic.
    if ((step & 1) === 0 && level >= 2 && Math.random() < (level === 3 ? 0.11 : 0.05)) {
      this.melody = clamp(this.melody + pick([-2, -1, -1, 1, 1, 2]), 0, 9);
      let midi = 72 + this.key + PENTA[this.melody % 5]! + Math.floor(this.melody / 5) * 12;
      while (midi > 91) midi -= 12; // stay within C5…G6
      this.twinkleSide = !this.twinkleSide;
      this.twinkle(t, midi, rand(0.35, 0.6), this.twinkleSide);
    }
  }

  // ───────────────────────────── instruments ─────────────────────────────

  /** Two-operator FM electric piano: barky attack mellowing into a sine-like body. */
  private rhodes(t: number, midi: number, vel: number, dur: number): void {
    const g = this.g!;
    const ctx = this.ctx;
    const f = mtof(midi);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f;
    const mg = ctx.createGain();
    const mp = mg.gain;
    mp.setValueAtTime(f * (0.7 + 1.6 * vel), t);
    mp.setTargetAtTime(f * 0.4, t, 0.06);
    mp.setTargetAtTime(f * 0.12, t + 0.25, 0.9);
    mod.connect(mg);
    mg.connect(car.frequency);
    // Tape wow: a slow global drift sampled at the strike (constant per note keeps the
    // oscillators on Chrome's cheap k-rate detune path).
    const wow = WOW_CENTS * Math.sin(t * WOW_RATE);
    car.detune.value = wow;
    mod.detune.value = wow;
    const amp = ctx.createGain();
    const ap = amp.gain;
    const peak = vel * 0.15;
    const decay = clamp(1.7 * Math.pow(220 / f, 0.45), 0.5, 2.6);
    ap.value = 0;
    ap.setValueAtTime(0, t);
    ap.linearRampToValueAtTime(peak, t + 0.005);
    ap.setTargetAtTime(0, t + 0.005, decay);
    ap.setTargetAtTime(0, t + dur, 0.1);
    car.connect(amp);
    amp.connect(g.rhodes);
    const end = t + dur + 0.75;
    car.start(t);
    mod.start(t);
    car.stop(end);
    mod.stop(end);
    car.onended = () => {
      car.disconnect();
      mod.disconnect();
      mg.disconnect();
      amp.disconnect();
    };
  }

  private bassNote(t: number, midi: number, vel: number, dur: number): void {
    const ctx = this.ctx;
    const f = mtof(midi);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520 + 320 * vel;
    lp.Q.value = 0;
    const amp = ctx.createGain();
    const ap = amp.gain;
    ap.value = 0;
    ap.setValueAtTime(0, t);
    ap.linearRampToValueAtTime(vel * 0.34, t + 0.012);
    ap.setTargetAtTime(vel * 0.2, t + 0.012, 0.22);
    ap.setTargetAtTime(0, t + Math.max(0.05, dur - 0.03), 0.045);
    osc.connect(lp);
    lp.connect(amp);
    amp.connect(this.g!.bass);
    osc.start(t);
    osc.stop(t + dur + 0.35);
    osc.onended = () => {
      osc.disconnect();
      lp.disconnect();
      amp.disconnect();
    };
  }

  private noiseHit(t: number, type: BiquadFilterType, f: number, q: number, attack: number, tau: number, peak: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.bank.white;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    flt.Q.value = q;
    const amp = ctx.createGain();
    const ap = amp.gain;
    ap.value = 0;
    ap.setValueAtTime(0, t);
    ap.linearRampToValueAtTime(peak, t + attack);
    ap.setTargetAtTime(0, t + attack, tau);
    src.connect(flt);
    flt.connect(amp);
    amp.connect(this.g!.drums);
    const len = attack + tau * 7;
    src.start(t, Math.random() * (this.bank.white.duration - len - 0.05));
    src.stop(t + len);
    src.onended = () => {
      src.disconnect();
      flt.disconnect();
      amp.disconnect();
    };
  }

  private hat(t: number, vel: number): void {
    this.noiseHit(t, 'bandpass', rand(6800, 8200), 0.7, 0.002, 0.028, vel * 0.11);
  }

  private swish(t: number, vel: number): void {
    this.noiseHit(t, 'bandpass', rand(3400, 4200), 0.6, 0.045, 0.075, vel * 0.075);
  }

  private kick(t: number, vel: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.09);
    const amp = ctx.createGain();
    const ap = amp.gain;
    ap.value = 0;
    ap.setValueAtTime(0, t);
    ap.linearRampToValueAtTime(vel * 0.5, t + 0.003);
    ap.setTargetAtTime(0, t + 0.003, 0.1);
    osc.connect(amp);
    amp.connect(this.g!.drums);
    osc.start(t);
    osc.stop(t + 0.75);
    osc.onended = () => {
      osc.disconnect();
      amp.disconnect();
    };
  }

  /** Soft vibraphone / celesta tone (FM ratio 4). */
  private twinkle(t: number, midi: number, vel: number, right: boolean): void {
    const g = this.g!;
    const ctx = this.ctx;
    const f = mtof(midi);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f * 4;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 1.3 * vel, t);
    mg.gain.setTargetAtTime(f * 0.05, t, 0.09);
    mod.connect(mg);
    mg.connect(car.frequency);
    const amp = ctx.createGain();
    const ap = amp.gain;
    ap.value = 0;
    ap.setValueAtTime(0, t);
    ap.linearRampToValueAtTime(vel * 0.075, t + 0.004);
    ap.setTargetAtTime(0, t + 0.004, 0.55);
    car.connect(amp);
    amp.connect(right ? g.twinkleR : g.twinkleL);
    const end = t + 0.004 + 0.55 * 7;
    car.start(t);
    mod.start(t);
    car.stop(end);
    mod.stop(end);
    car.onended = () => {
      car.disconnect();
      mod.disconnect();
      mg.disconnect();
      amp.disconnect();
    };
  }
}

function isOffline(ctx: BaseAudioContext): boolean {
  return typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
}
