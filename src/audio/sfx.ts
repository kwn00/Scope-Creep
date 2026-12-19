import type { Sfx } from '../types';
import { clamp, rand } from './dsp';
import type { Voice } from './voice';

/**
 * Procedural sound-effect recipes. One shared palette: soft sine "thups", pink-noise air, FM
 * tines/bells for anything that signals progress, gentle square/saw only for warnings.
 *
 * Every recipe receives `p` (pitch multiplier, already clamped) and schedules from `t`.
 */
export interface SfxBuild {
  v: Voice;
  t: number;
  p: number;
}

export interface SfxDef {
  /** Base output level of the voice (multiplied by the caller's volume). */
  gain: number;
  /** Reverb send amount (0 = dry). */
  reverb: number;
  /** Max simultaneous voices of this sound (oldest is stolen). */
  maxVoices: number;
  /** Min seconds between two triggers of this sound (extra triggers are dropped). */
  minInterval: number;
  /** Steal priority: low-priority voices are stolen first when the global cap is hit. */
  priority: number;
  build(b: SfxBuild): void;
}

// Note frequencies (Hz).
const E5 = 659.26;
const B5 = 987.77;
const C5 = 523.25;
const G5 = 783.99;
const C6 = 1046.5;
const D4 = 293.66;
const FS4 = 369.99;
const A4 = 440;
const CS5 = 554.37;

/** Short mechanical contact click. */
function click(v: Voice, t: number, p: number, g: number): void {
  v.noise({ color: 'white', filter: 'highpass', f: 2600, q: 0.5, t, a: 0.0005, tau: 0.005, g: 0.4 * g });
  v.tone({ type: 'square', f: 1900 * p, t, a: 0.0005, tau: 0.003, g: 0.06 * g });
  v.tone({ type: 'sine', f: 260 * p, f2: 140 * p, glide: 0.03, t, a: 0.001, tau: 0.022, g: 0.32 * g });
}

/** Servo motor whirr with a closing clunk; `up` = opening (pitch rises). */
function servo(v: Voice, t: number, p: number, up: boolean): void {
  const dur = 0.64;
  const lo = 92 * p;
  const hi = 150 * p;
  const bp = v.filter('bandpass', up ? 520 : 820, 2.6);
  bp.frequency.setValueAtTime(up ? 520 : 820, t);
  bp.frequency.linearRampToValueAtTime(up ? 820 : 520, t + dur);
  // Motor: two slightly detuned saws with a fast gear "flutter" on the amplitude.
  const motor = v.gain(0);
  motor.connect(bp);
  const g = motor.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(0.5, t + 0.07);
  g.setValueAtTime(0.5, t + dur - 0.09);
  g.linearRampToValueAtTime(0, t + dur);
  for (const det of [0, 11]) {
    v.tone({ type: 'sawtooth', f: up ? lo : hi, f2: up ? hi : lo, glide: dur, detune: det, t, a: 0.01, hold: dur - 0.05, tau: 0.02, g: 0.5, dest: motor });
  }
  const flutter = v.gain(0.16);
  flutter.connect(g);
  v.tone({ type: 'sine', f: 31, t, a: 0.001, hold: dur, tau: 0.02, g: 1, dest: flutter });
  // Gear hiss.
  v.noise({ color: 'pink', filter: 'bandpass', f: 1500 * p, q: 1.4, t, a: 0.08, hold: dur - 0.16, tau: 0.03, g: 0.08 });
  // Unlatch tick at the start, clunk at the end of travel.
  v.noise({ color: 'white', filter: 'highpass', f: 3000, t, a: 0.0005, tau: 0.004, g: 0.18 });
  const te = t + dur + 0.02;
  const heavy = up ? 1 : 1.25;
  v.tone({ type: 'sine', f: 125 * p, f2: 52 * p, glide: 0.08, t: te, a: 0.002, tau: 0.055 * heavy, g: 0.5 * heavy });
  v.noise({ color: 'pink', filter: 'lowpass', f: 1600, q: 0.5, t: te, a: 0.001, tau: 0.02, g: 0.3 * heavy });
  v.bell({ f: 1380 * p, ratio: 1.41, index: 2.2, indexTau: 0.03, t: te + 0.004, a: 0.001, tau: 0.07, g: 0.05 });
}

export const SFX: Record<Sfx, SfxDef> = {
  // Soft "thup" + rising blip.
  grab: {
    gain: 0.7, reverb: 0.06, maxVoices: 3, minInterval: 0.04, priority: 2,
    build({ v, t, p }) {
      v.tone({ type: 'sine', f: 200 * p, f2: 78 * p, glide: 0.06, t, a: 0.003, tau: 0.035, g: 0.55 });
      v.noise({ color: 'pink', filter: 'lowpass', f: 1100 * p, f2: 300 * p, glide: 0.05, q: 0.5, t, a: 0.002, tau: 0.022, g: 0.4 });
      v.tone({ type: 'triangle', f: 470 * p, f2: 940 * p, glide: 0.075, t: t + 0.022, a: 0.006, tau: 0.045, g: 0.2 });
      v.tone({ type: 'sine', f: 940 * p, f2: 1410 * p, glide: 0.06, t: t + 0.04, a: 0.004, tau: 0.032, g: 0.07 });
    },
  },

  // Release: falling blip + airy puff.
  drop: {
    gain: 0.6, reverb: 0.06, maxVoices: 3, minInterval: 0.04, priority: 2,
    build({ v, t, p }) {
      v.tone({ type: 'triangle', f: 880 * p, f2: 430 * p, glide: 0.085, t, a: 0.004, tau: 0.042, g: 0.18 });
      v.noise({ color: 'pink', filter: 'bandpass', f: 1700 * p, f2: 600 * p, glide: 0.08, q: 0.9, t, a: 0.004, tau: 0.03, g: 0.3 });
      v.tone({ type: 'sine', f: 160 * p, f2: 92 * p, glide: 0.05, t: t + 0.008, a: 0.003, tau: 0.03, g: 0.3 });
    },
  },

  // Impact. Lower pitch = heavier prop: deeper, longer, plus rumble and sub boom.
  land: {
    gain: 0.85, reverb: 0.1, maxVoices: 6, minInterval: 0.025, priority: 1,
    build({ v, t, p }) {
      const w = clamp(1 / p, 0.3, 4);
      const sw = Math.sqrt(w);
      v.tone({ type: 'sine', f: clamp(155 * p, 40, 900), f2: clamp(54 * p, 28, 300), glide: 0.07 * sw, t, a: 0.002, tau: 0.045 * Math.pow(w, 0.8), g: 0.6 });
      v.noise({ color: 'pink', filter: 'lowpass', f: clamp(2400 * p, 260, 9000), f2: clamp(520 * p, 120, 3000), glide: 0.05 * sw, q: 0.5, t, a: 0.001, tau: 0.017 * sw, g: 0.5 });
      // Material knock (cardboard / wood body resonance).
      v.noise({ color: 'white', filter: 'bandpass', f: clamp(720 * p, 140, 5000), q: 2.4, t, a: 0.001, tau: 0.012 * sw, g: 0.3 });
      if (w > 1.4) {
        const k = clamp((w - 1.4) / 2.2, 0, 1);
        v.noise({ color: 'brown', filter: 'lowpass', f: 240, q: 0.3, t: t + 0.004, a: 0.008, tau: 0.11 * w, g: 0.55 * k });
        v.tone({ type: 'sine', f: 66, f2: 34, glide: 0.35, t, a: 0.004, tau: 0.15 * w, g: 0.5 * k });
      }
    },
  },

  // Mechanical click + two-note chime up.
  plateOn: {
    gain: 0.6, reverb: 0.2, maxVoices: 3, minInterval: 0.05, priority: 2,
    build({ v, t, p }) {
      click(v, t, p, 1);
      v.bell({ f: E5 * p, ratio: 4, index: 1.4, indexTau: 0.07, t: t + 0.04, a: 0.002, tau: 0.32, g: 0.17 });
      v.bell({ f: B5 * p, ratio: 4, index: 1.2, indexTau: 0.07, t: t + 0.12, a: 0.002, tau: 0.42, g: 0.15 });
    },
  },

  // Click + chime down (duller).
  plateOff: {
    gain: 0.55, reverb: 0.18, maxVoices: 3, minInterval: 0.05, priority: 2,
    build({ v, t, p }) {
      click(v, t, p * 0.9, 0.9);
      v.bell({ f: B5 * p, ratio: 4, index: 0.9, indexTau: 0.05, t: t + 0.04, a: 0.002, tau: 0.26, g: 0.13 });
      v.bell({ f: E5 * p, ratio: 4, index: 0.8, indexTau: 0.05, t: t + 0.12, a: 0.002, tau: 0.34, g: 0.13 });
    },
  },

  doorOpen: {
    gain: 0.55, reverb: 0.14, maxVoices: 4, minInterval: 0.08, priority: 2,
    build({ v, t, p }) { servo(v, t, p, true); },
  },

  doorClose: {
    gain: 0.55, reverb: 0.14, maxVoices: 4, minInterval: 0.08, priority: 2,
    build({ v, t, p }) { servo(v, t, p, false); },
  },

  // Zappy laser blip.
  beamBreak: {
    gain: 0.75, reverb: 0.12, maxVoices: 3, minInterval: 0.06, priority: 2,
    build({ v, t, p }) {
      const lp = v.filter('lowpass', 4200, 2);
      v.tone({ type: 'sawtooth', f: 2600 * p, f2: 360 * p, glide: 0.11, t, a: 0.002, tau: 0.05, g: 0.2, dest: lp });
      v.tone({ type: 'square', f: 1320 * p, t, a: 0.001, tau: 0.02, g: 0.06 });
      v.tone({ type: 'sine', f: 880 * p, f2: 1760 * p, glide: 0.045, t: t + 0.05, a: 0.002, tau: 0.04, g: 0.2 });
    },
  },

  // Scope-field rejection: beating buzz with tremolo, sizzle, and a falling "bzzt-oo".
  fieldReject: {
    gain: 0.55, reverb: 0.12, maxVoices: 2, minInterval: 0.15, priority: 2,
    build({ v, t, p }) {
      const dur = 0.3;
      const bp = v.filter('bandpass', 1000 * p, 1.1);
      const trem = v.gain(0);
      trem.connect(bp);
      const tg = trem.gain;
      tg.setValueAtTime(0, t);
      tg.linearRampToValueAtTime(0.6, t + 0.01);
      tg.setValueAtTime(0.6, t + dur);
      tg.setTargetAtTime(0, t + dur, 0.04);
      const lfo = v.gain(0.4);
      lfo.connect(tg);
      v.tone({ type: 'square', f: 24, t, a: 0.001, hold: dur, tau: 0.03, g: 1, dest: lfo });
      v.tone({ type: 'sawtooth', f: 92 * p, f2: 70 * p, glide: dur + 0.1, t, a: 0.005, hold: dur, tau: 0.04, g: 0.55, dest: trem });
      v.tone({ type: 'sawtooth', f: 97.5 * p, f2: 74 * p, glide: dur + 0.1, t, a: 0.005, hold: dur, tau: 0.04, g: 0.45, dest: trem });
      v.noise({ color: 'white', filter: 'highpass', f: 4200, q: 0.4, t, a: 0.004, hold: dur * 0.6, tau: 0.05, g: 0.12, dest: trem });
      v.tone({ type: 'sine', f: 360 * p, f2: 110 * p, glide: 0.26, t: t + 0.14, a: 0.01, tau: 0.08, g: 0.18 });
    },
  },

  // Sparkly Dmaj9 swell with a rising pentatonic shimmer.
  illusionSolve: {
    gain: 0.6, reverb: 0.45, maxVoices: 1, minInterval: 0.4, priority: 3,
    build({ v, t, p }) {
      const lp = v.filter('lowpass', 500, 1);
      lp.frequency.setValueAtTime(500, t);
      lp.frequency.exponentialRampToValueAtTime(4200, t + 0.6);
      for (const f of [D4, FS4, A4, CS5, E5]) {
        v.tone({ type: 'triangle', f: f * p, t, a: 0.45, hold: 0.15, tau: 0.55, g: 0.07, dest: lp });
        v.tone({ type: 'sine', f: f * p, detune: 7, t, a: 0.5, hold: 0.1, tau: 0.6, g: 0.06, dest: lp });
      }
      v.tone({ type: 'sine', f: (D4 / 2) * p, t, a: 0.35, hold: 0.2, tau: 0.5, g: 0.16 });
      v.noise({ color: 'pink', filter: 'bandpass', f: 400 * p, f2: 5200 * p, glide: 0.55, q: 1.3, t, a: 0.48, tau: 0.12, g: 0.16 });
      // Shimmer: D major pentatonic from A5 upward.
      const shimmer = [880, 987.77, 1174.66, 1318.51, 1479.98, 1760, 1975.53, 2349.32, 2637.02];
      for (let i = 0; i < shimmer.length; i++) {
        const pan = v.panner(i % 2 === 0 ? -0.45 : 0.45);
        v.bell({ f: shimmer[i]! * p, ratio: 3.5, index: 1.1, indexTau: 0.05, t: t + 0.16 + i * 0.055, a: 0.002, tau: 0.35, g: 0.085 - i * 0.005, dest: pan });
      }
    },
  },

  // Elevator "ding" followed by a short, cheerful jingle.
  levelComplete: {
    gain: 0.65, reverb: 0.32, maxVoices: 1, minInterval: 0.5, priority: 3,
    build({ v, t, p }) {
      // The ding: glassy bell with an inharmonic shimmer partial.
      v.bell({ f: C6 * p, ratio: 4, index: 2.2, indexTau: 0.12, t, a: 0.002, tau: 0.75, g: 0.26 });
      v.tone({ type: 'sine', f: C6 * 2.76 * p, t, a: 0.002, tau: 0.12, g: 0.05 });
      // Jingle: Rhodes-ish arpeggio C5 E5 G5 → C6 chord over a soft root.
      const j = t + 0.42;
      const step = 0.105;
      [C5, E5, G5].forEach((f, i) => {
        v.bell({ f: f * p, ratio: 1, index: 1.6, indexTau: 0.09, t: j + i * step, a: 0.003, tau: 0.22, g: 0.16 });
      });
      const c = j + 3 * step + 0.02;
      for (const f of [E5, G5, C6]) {
        v.bell({ f: f * p, ratio: 1, index: 1.4, indexTau: 0.12, t: c, a: 0.004, tau: 0.6, g: 0.12 });
      }
      v.bell({ f: (C6 * 2) * p, ratio: 3.5, index: 0.8, indexTau: 0.05, t: c + 0.06, a: 0.002, tau: 0.35, g: 0.04 });
      v.tone({ type: 'triangle', f: (C5 / 4) * p, t: c, a: 0.01, tau: 0.45, g: 0.22 });
    },
  },

  // Very soft carpet footstep: heel thump + toe scuff, randomised every time.
  step: {
    gain: 0.28, reverb: 0, maxVoices: 3, minInterval: 0.07, priority: 0,
    build({ v, t, p }) {
      const pp = p * rand(0.88, 1.12);
      const g = rand(0.8, 1.1);
      const pan = v.panner(rand(-0.12, 0.12));
      v.noise({ color: 'pink', filter: 'lowpass', f: 520 * pp, q: 0.8, t, a: 0.004, tau: 0.028, g: 0.55 * g, dest: pan });
      v.tone({ type: 'sine', f: 88 * pp, f2: 56 * pp, glide: 0.04, t, a: 0.003, tau: 0.03, g: 0.3 * g, dest: pan });
      v.noise({ color: 'pink', filter: 'bandpass', f: 1150 * pp, q: 0.8, t: t + rand(0.04, 0.065), a: 0.007, tau: 0.022, g: 0.16 * g, dest: pan });
    },
  },

  // Soft upward air push.
  jump: {
    gain: 0.4, reverb: 0.04, maxVoices: 2, minInterval: 0.12, priority: 1,
    build({ v, t, p }) {
      v.noise({ color: 'pink', filter: 'bandpass', f: 320 * p, f2: 1150 * p, glide: 0.13, q: 0.9, t, a: 0.016, tau: 0.05, g: 0.42 });
      v.tone({ type: 'sine', f: 165 * p, f2: 310 * p, glide: 0.1, t, a: 0.004, tau: 0.04, g: 0.22 });
    },
  },

  uiClick: {
    gain: 0.45, reverb: 0.05, maxVoices: 2, minInterval: 0.03, priority: 1,
    build({ v, t, p }) {
      v.tone({ type: 'sine', f: 1650 * p, f2: 1100 * p, glide: 0.02, t, a: 0.001, tau: 0.016, g: 0.3 });
      v.tone({ type: 'triangle', f: 540 * p, t, a: 0.001, tau: 0.018, g: 0.16 });
      v.noise({ color: 'white', filter: 'highpass', f: 3500, q: 0.4, t, a: 0.0005, tau: 0.003, g: 0.22 });
    },
  },

  uiHover: {
    gain: 0.3, reverb: 0, maxVoices: 1, minInterval: 0.04, priority: 0,
    build({ v, t, p }) {
      v.tone({ type: 'sine', f: 2350 * p, t, a: 0.002, tau: 0.011, g: 0.12 });
      v.tone({ type: 'triangle', f: 1175 * p, t, a: 0.002, tau: 0.014, g: 0.06 });
    },
  },

  // Two-note "nope".
  deny: {
    gain: 0.5, reverb: 0.06, maxVoices: 2, minInterval: 0.12, priority: 2,
    build({ v, t, p }) {
      const lp = v.filter('lowpass', 1500, 1);
      v.tone({ type: 'square', f: 233.08 * p, t, a: 0.004, hold: 0.06, tau: 0.025, g: 0.16, dest: lp });
      v.tone({ type: 'sine', f: 233.08 * p, t, a: 0.004, hold: 0.06, tau: 0.025, g: 0.2 });
      v.tone({ type: 'square', f: 174.61 * p, t: t + 0.12, a: 0.004, hold: 0.08, tau: 0.05, g: 0.16, dest: lp });
      v.tone({ type: 'sine', f: 174.61 * p, t: t + 0.12, a: 0.004, hold: 0.08, tau: 0.05, g: 0.2 });
    },
  },
};
