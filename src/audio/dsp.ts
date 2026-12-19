/**
 * Small DSP helpers shared by the audio modules: numeric guards, pitch maths and the procedurally
 * generated buffers (noise colours, room impulse response). Buffers are built once per context.
 */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Coerce a possibly-bad numeric input (undefined, NaN, ±Infinity) to a safe finite value. */
export function num(v: number | undefined | null, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** MIDI note number → frequency in Hz (A4 = 69 = 440 Hz). */
export const mtof = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length) % items.length]!;
}

/** Perceptual volume curve for a 0…1 slider (≈ audio taper). */
export const volumeCurve = (v: number): number => {
  const c = clamp(v, 0, 1);
  return c * c;
};

export interface NoiseBank {
  /** Flat spectrum: clicks, hats, fizz. */
  readonly white: AudioBuffer;
  /** −3 dB/oct: soft air, footsteps, whooshes. */
  readonly pink: AudioBuffer;
  /** −6 dB/oct: rumbles. */
  readonly brown: AudioBuffer;
}

const NOISE_SECONDS = 2.5;
const LOOP_XFADE = 2048;

/**
 * Seamlessly loopable mono noise buffers. The tail is cross-faded into the head so a looping
 * source has no discontinuity (matters for the coloured noises, which wander).
 */
export function createNoiseBank(ctx: BaseAudioContext): NoiseBank {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * NOISE_SECONDS);
  const total = len + LOOP_XFADE;
  const white = new Float32Array(total);
  const pink = new Float32Array(total);
  const brown = new Float32Array(total);

  // Paul Kellet's refined pink filter; leaky integrator for brown.
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < total; i++) {
    const w = Math.random() * 2 - 1;
    white[i] = w * 0.9;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    br = (br + 0.02 * w) / 1.02;
    brown[i] = br * 3.5;
  }
  return {
    white: toLoopBuffer(ctx, white, len),
    pink: toLoopBuffer(ctx, pink, len),
    brown: toLoopBuffer(ctx, brown, len),
  };
}

function toLoopBuffer(ctx: BaseAudioContext, src: Float32Array, len: number): AudioBuffer {
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const out = buf.getChannelData(0);
  let peak = 1e-6;
  for (let i = 0; i < len; i++) {
    let s = src[i]!;
    if (i < LOOP_XFADE) {
      const k = i / LOOP_XFADE;
      s = s * k + src[len + i]! * (1 - k);
    }
    out[i] = s;
    const a = s < 0 ? -s : s;
    if (a > peak) peak = a;
  }
  const norm = 0.95 / peak;
  for (let i = 0; i < len; i++) out[i]! *= norm;
  return buf;
}

/**
 * Impulse response of a small, softly furnished room: a few early reflections followed by
 * a decorrelated exponential tail that darkens over time (high frequencies die first).
 */
export function createRoomImpulse(ctx: BaseAudioContext, seconds: number, rt60: number, channels: 1 | 2 = 2): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(channels, len, sr);
  const pre = Math.floor(0.012 * sr);
  const k = Math.log(1000) / rt60; // amplitude falls 60 dB over rt60
  for (let ch = 0; ch < channels; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const coef = 0.85 - 0.7 * Math.min(1, t / rt60); // bright → dark
      lp += (Math.random() * 2 - 1 - lp) * coef;
      const fadeIn = i - pre < 96 ? (i - pre) / 96 : 1;
      d[i] = lp * Math.exp(-k * t) * fadeIn;
    }
    for (let r = 0; r < 7; r++) {
      const at = pre + Math.floor(sr * (0.003 + Math.random() * 0.035));
      if (at < len) d[at]! += (Math.random() < 0.5 ? -1 : 1) * (0.55 - r * 0.06);
    }
  }
  return buf;
}
