import type { AudioEngine, Sfx } from '../types';
import { clamp, createNoiseBank, createRoomImpulse, num, volumeCurve, type NoiseBank } from './dsp';
import { MusicPlayer } from './music';
import { ScalingLoop } from './scaling';
import { SFX } from './sfx';
import { Voice } from './voice';

/** Hard cap on simultaneous one-shot voices. */
const MAX_VOICES = 28;
/** Bus levels. Music sits well under the effects (≈ −16 dB RMS vs. a typical sfx, ≈ −30 dB vs. sfx peaks). */
const SFX_LEVEL = 0.8;
const LOOPS_LEVEL = 0.8;
const MUSIC_LEVEL = 0.08;
const MUSIC_REVERB = 0.4;
const REVERB_RETURN = 0.6;
const REVERB_SECONDS = 1.4;
const REVERB_RT60 = 1.15;
/** Pause treatment of the music: muffled ("through the wall") and ducked. */
const MUSIC_PAUSED_CUTOFF = 650;
const MUSIC_OPEN_CUTOFF = 18000;
const MUSIC_PAUSED_GAIN = 0.45;
/** After asking a suspended context to resume, sounds are still accepted for this long (ms). */
const RESUME_GRACE_MS = 400;

export interface WebAudioEngineOptions {
  /** Context factory (tests inject an OfflineAudioContext). Default: realtime AudioContext. */
  createContext?: () => BaseAudioContext | null;
  /** Suspend the context while the tab is hidden (default true for realtime contexts). */
  manageVisibility?: boolean;
}

interface Graph {
  master: GainNode;
  sfx: GainNode;
  loops: GainNode;
  music: GainNode;
  musicDuck: GainNode;
  musicMuffle: BiquadFilterNode;
  reverbIn: GainNode;
}

function defaultContext(): BaseAudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    return new Ctor();
  }
}

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function isRealtime(ctx: BaseAudioContext): ctx is AudioContext {
  return !(typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) && 'resume' in ctx;
}

/**
 * Fully procedural Web Audio engine.
 *
 *   voices ──────┬──────────────────► sfx ──┐
 *                └► send ─┐                 │
 *   scaling loop ─────────┼─────────► loops ┼─► master ─► compressor ─► destination
 *   music ─► muffle ─► duck ─┬──► music bus ┤
 *                            └► send ─┐     │
 *                       reverbIn ◄────┴─────┘ (mono convolver + Haas widening) ─► master
 *
 * Nothing touches Web Audio before `unlock()`; until then every call only records state
 * (volume, music on/off, paused) which is applied on unlock. No method ever throws.
 */
export class WebAudioEngine implements AudioEngine {
  private ctx: BaseAudioContext | null = null;
  private dead = false;
  private graph: Graph | null = null;
  private bank: NoiseBank | null = null;
  private scaling: ScalingLoop | null = null;
  private music: MusicPlayer | null = null;
  private readonly voices: Voice[] = [];
  private readonly lastPlayed = new Map<Sfx, number>();
  private volume = 1;
  private musicWanted = false;
  private paused = false;
  private hiddenSuspended = false;
  private resumeRequestedAt = -Infinity;

  constructor(private readonly opts: WebAudioEngineOptions = {}) {}

  /** The underlying context (null before unlock). For tests and tooling. */
  get context(): BaseAudioContext | null {
    return this.ctx;
  }

  /** The music player (null before unlock). For tests and tooling. */
  get musicPlayer(): MusicPlayer | null {
    return this.music;
  }

  get activeVoices(): number {
    return this.voices.length;
  }

  unlock(): void {
    if (this.dead) return;
    try {
      if (!this.ctx && !this.init()) return;
      this.resume();
    } catch (err) {
      this.fail(err);
    }
  }

  play(name: Sfx, opts?: { volume?: number; pitch?: number }): void {
    const ctx = this.ctx;
    const graph = this.graph;
    if (!ctx || !graph || !this.bank) return;
    try {
      // Never queue a burst for later — except right after unlock, while resume() is settling
      // (Safari reports 'suspended' for a moment even inside the gesture).
      if (isRealtime(ctx) && ctx.state !== 'running' && (this.hiddenSuspended || nowMs() - this.resumeRequestedAt > RESUME_GRACE_MS)) return;
      const def = SFX[name];
      if (!def) return;
      const vol = clamp(num(opts?.volume, 1), 0, 2);
      if (vol < 0.002) return;
      const pitch = clamp(num(opts?.pitch, 1), 0.25, 4);
      const now = ctx.currentTime;

      const last = this.lastPlayed.get(name);
      if (last !== undefined && now - last < def.minInterval && now >= last) return;

      // Per-sound cap: steal the oldest of the same sound.
      let same = 0;
      let oldestSame: Voice | null = null;
      let live = 0;
      for (const v of this.voices) {
        if (v.dying) continue;
        live++;
        if (v.name === name) {
          same++;
          if (!oldestSame || v.startTime < oldestSame.startTime) oldestSame = v;
        }
      }
      if (same >= def.maxVoices && oldestSame) {
        oldestSame.kill(now);
        live--;
      }
      // Global cap: steal the lowest-priority, oldest voice — or drop this one if it matters less.
      if (live >= MAX_VOICES) {
        let victim: Voice | null = null;
        for (const v of this.voices) {
          if (v.dying) continue;
          if (!victim || v.priority < victim.priority || (v.priority === victim.priority && v.startTime < victim.startTime)) victim = v;
        }
        if (!victim || victim.priority > def.priority) return;
        victim.kill(now);
      }

      this.lastPlayed.set(name, now);
      const voice = new Voice(ctx, name, def.priority, this.bank, graph.sfx, def.gain * vol, this.onVoiceDone);
      this.voices.push(voice);
      try {
        if (def.reverb > 0) voice.send(graph.reverbIn, def.reverb);
        def.build({ v: voice, t: now + 0.001, p: pitch });
      } finally {
        voice.commit(); // disposes as soon as its sources end, even if the recipe threw
      }
    } catch (err) {
      this.report(err);
    }
  }

  setScaling(rate: number, scale: number): void {
    const loop = this.scaling;
    if (!loop) return;
    try {
      loop.update(num(rate, 0), num(scale, 1));
    } catch (err) {
      this.report(err);
    }
  }

  setMusic(on: boolean): void {
    this.musicWanted = !!on;
    if (!this.music) return;
    try {
      if (this.musicWanted) this.music.start();
      else this.music.stop();
    } catch (err) {
      this.report(err);
    }
  }

  setMasterVolume(v: number): void {
    this.volume = clamp(num(v, 1), 0, 1);
    const ctx = this.ctx;
    const g = this.graph;
    if (!ctx || !g) return;
    try {
      g.master.gain.setTargetAtTime(volumeCurve(this.volume), ctx.currentTime, 0.04);
    } catch (err) {
      this.report(err);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = !!paused;
    const ctx = this.ctx;
    const g = this.graph;
    if (!ctx || !g) return;
    try {
      const now = ctx.currentTime;
      const p = this.paused;
      g.musicMuffle.frequency.setTargetAtTime(p ? MUSIC_PAUSED_CUTOFF : MUSIC_OPEN_CUTOFF, now, p ? 0.07 : 0.18);
      g.musicDuck.gain.setTargetAtTime(p ? MUSIC_PAUSED_GAIN : 1, now, p ? 0.08 : 0.2);
      g.loops.gain.setTargetAtTime(p ? 0 : LOOPS_LEVEL, now, 0.04);
      if (p) this.scaling?.silence();
    } catch (err) {
      this.report(err);
    }
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  private init(): boolean {
    const ctx = (this.opts.createContext ?? defaultContext)();
    if (!ctx) {
      this.dead = true;
      return false;
    }
    this.ctx = ctx;
    const now = ctx.currentTime;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = volumeCurve(this.volume);
    master.connect(comp);

    const sfx = ctx.createGain();
    sfx.gain.value = SFX_LEVEL;
    sfx.connect(master);

    const loops = ctx.createGain();
    loops.gain.value = this.paused ? 0 : LOOPS_LEVEL;
    loops.connect(master);

    const music = ctx.createGain();
    music.gain.value = MUSIC_LEVEL;
    music.connect(master);
    const musicDuck = ctx.createGain();
    musicDuck.gain.value = this.paused ? MUSIC_PAUSED_GAIN : 1;
    musicDuck.connect(music);
    const musicMuffle = ctx.createBiquadFilter();
    musicMuffle.type = 'lowpass';
    musicMuffle.Q.value = 0;
    musicMuffle.frequency.value = this.paused ? MUSIC_PAUSED_CUTOFF : MUSIC_OPEN_CUTOFF;
    musicMuffle.connect(musicDuck);

    // Shared room reverb: ONE mono convolution (half the cost of a stereo one) widened with a
    // short Haas delay on the right channel. Silent input lets the convolver idle between sounds.
    const reverbIn = ctx.createGain();
    reverbIn.gain.value = 1;
    reverbIn.channelCount = 1;
    reverbIn.channelCountMode = 'explicit';
    reverbIn.channelInterpretation = 'speakers';
    const convolver = ctx.createConvolver();
    convolver.channelCount = 1;
    convolver.channelCountMode = 'explicit';
    convolver.buffer = createRoomImpulse(ctx, REVERB_SECONDS, REVERB_RT60, 1);
    const widen = ctx.createDelay(0.05);
    widen.delayTime.value = 0.013;
    const stereo = ctx.createChannelMerger(2);
    const reverbOut = ctx.createGain();
    reverbOut.gain.value = REVERB_RETURN;
    reverbIn.connect(convolver);
    convolver.connect(stereo, 0, 0);
    convolver.connect(widen);
    widen.connect(stereo, 0, 1);
    stereo.connect(reverbOut);
    reverbOut.connect(master);
    // Music's reverb send is post-muffle so pausing darkens the tail too.
    const musicVerb = ctx.createGain();
    musicVerb.gain.value = MUSIC_LEVEL * MUSIC_REVERB;
    musicDuck.connect(musicVerb);
    musicVerb.connect(reverbIn);

    this.graph = { master, sfx, loops, music, musicDuck, musicMuffle, reverbIn };
    this.bank = createNoiseBank(ctx);
    this.scaling = new ScalingLoop(ctx, loops, this.bank);
    this.music = new MusicPlayer(ctx, musicMuffle, this.bank);

    if (isRealtime(ctx)) {
      // iOS/Safari: playing a buffer inside the gesture is what actually unlocks output.
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(ctx.destination);
      silent.onended = () => silent.disconnect();
      silent.start(now);
      if (this.opts.manageVisibility !== false && typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.onVisibility);
      }
    }
    if (this.musicWanted) this.music.start();
    return true;
  }

  private resume(): void {
    const ctx = this.ctx;
    if (!ctx || !isRealtime(ctx) || this.hiddenSuspended) return;
    if (ctx.state !== 'running') {
      this.resumeRequestedAt = nowMs();
      ctx.resume().catch(() => {});
    }
  }

  private readonly onVisibility = (): void => {
    const ctx = this.ctx;
    if (!ctx || !isRealtime(ctx)) return;
    if (document.visibilityState === 'hidden') {
      if (ctx.state === 'running') {
        this.hiddenSuspended = true;
        ctx.suspend().catch(() => {});
      }
    } else if (this.hiddenSuspended) {
      this.hiddenSuspended = false;
      ctx.resume().catch(() => {});
    }
  };

  private readonly onVoiceDone = (v: Voice): void => {
    const i = this.voices.indexOf(v);
    if (i >= 0) {
      this.voices[i] = this.voices[this.voices.length - 1]!;
      this.voices.pop();
    }
  };

  private fail(err: unknown): void {
    this.report(err);
    this.dead = true;
  }

  private report(err: unknown): void {
    if (import.meta.env?.DEV) console.warn('[audio]', err);
  }
}
