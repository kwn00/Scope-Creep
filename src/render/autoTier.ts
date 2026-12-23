/**
 * Which graphics tier suits this machine, from a measurement instead of from the name of its GPU.
 *
 * The name gives the tier the first load starts with (quality.ts). Behind the loading bar the game then times a few real
 * frames (Game.calibrate) and this module says what they mean: how long a frame of every other tier would take here. The
 * result is kept apart from the settings (`scope-creep:tier`), together with what was measured, so a choice of the player is never
 * touched and a new GPU or a much larger window is measured again.
 */
import type { Quality } from '../types';
import { costOf } from './governor';
import { QUALITY_PROFILES } from './quality';

/** Time of one drawn pixel compared with 'high' (passes and materials, counted from the shaders). */
const PER_PIXEL: Record<Quality, number> = { low: 0.32, medium: 0.6, high: 1, ultra: 1.6 };
/** A tier is used when its frame fits into this (ms) … */
const FITS = 14.5;
/** … and 'ultra' only when there is this much room: nobody misses it, everybody hears the fan. */
const EASY = 6.5;
/** Resolution at which a tier still beats the full one below it. */
const WORTH = 0.72;

export interface Measurement {
  tier: Quality;
  /** Time of a whole frame with all features (ms). */
  ms: number;
  /** Pixels drawn and pixels shown. */
  drawn: number;
  shown: number;
}

const start = (q: Quality, shown: number): number => Math.min(1, Math.sqrt(QUALITY_PROFILES[q].maxPixels / Math.max(1, shown)));

/** Expected time of a frame of tier `q` at `scale` of its own starting resolution. `shown` = pixels of the canvas in that tier. */
export function predict(m: Measurement, q: Quality, shown = m.shown, scale = 1): number {
  const s = start(q, shown) * scale;
  const unit = m.ms / (PER_PIXEL[m.tier] * costOf(Math.sqrt(m.drawn / m.shown), 0) * m.shown);
  return unit * PER_PIXEL[q] * costOf(s, 0) * shown;
}

/** The best tier this machine can hold at 60 frames. `room` < 1: with that much to spare. */
export function pickTier(m: Measurement, room = 1): Quality {
  if (!(m.ms > 0)) return m.tier;
  if (predict(m, 'ultra') < EASY * room) return 'ultra';
  if (predict(m, 'high', m.shown, WORTH) < FITS * room) return 'high';
  if (predict(m, 'medium', m.shown, WORTH) < FITS * room) return 'medium';
  return 'low';
}

const ORDER: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];
/**
 * A measurement on a later visit, in the tier that was found before: the tier to use now. It only ever goes up, and only when there is
 * plenty of room: the first time something else may have kept the machine busy. A tier that failed in play is not tried again.
 */
export function reconsider(r: TierRecord, m: Measurement): Quality {
  if (r.failed) return r.tier;
  const t = pickTier(m, 0.7);
  return ORDER.indexOf(t) > ORDER.indexOf(r.tier) ? t : r.tier;
}

// ───────────────────────────── measuring ─────────────────────────────

/** Resolution (share of the full one) of the frames that feel the way. */
const SMALL = 0.35;
/** A full frame that would take longer than this (ms) is not drawn at all: what it says is known from the small ones. */
const HOPELESS = 120;
/** All full frames together (ms), and how many. */
const BUDGET = 450;
const FRAMES = 14;
/** Small frames before a machine is given up. */
const TRIES = 5;

/**
 * Time of a full frame (ms), null when given up. `draw` draws one at a share of the resolution and resolves when the GPU has
 * finished it, with the time that took; null: stop. The first frame still uploads things and does not count. The next are small as well: a
 * machine that is slow with those never gets a full one, or measuring would be the longest wait of the whole load.
 */
export async function timeFrame(draw: (scale: number) => Promise<number | null>, full: number): Promise<number | null> {
  const small = Math.min(full, SMALL);
  if ((await draw(small)) === null) return null;
  // the best of a few: anything can hold up a single frame, and it would brand the machine as slow
  let best = Infinity;
  let guess = Infinity;
  for (let i = 0, sum = 0; i < TRIES && guess > HOPELESS && (i < 2 || sum < BUDGET * 2); i++) {
    const t = await draw(small);
    if (t === null) return null;
    sum += t;
    best = Math.min(best, t);
    guess = (best / costOf(small, 0)) * costOf(full, 0);
  }
  if (guess > HOPELESS) return guess;
  const times: number[] = [];
  let sum = 0;
  // the first full frame makes the render targets grow: not counted either
  for (let i = 0; i <= FRAMES && (i < 7 || sum < BUDGET); i++) {
    const t = await draw(full);
    if (t === null) return null;
    sum += t;
    if (i) times.push(t);
    else if (t > 4 * HOPELESS) return guess; // something else is in the way: do not wait for more of it
  }
  // a third of the way up: frames that something else held up are at the far end
  return times.sort((a, b) => a - b)[Math.floor(times.length / 3)];
}

// ───────────────────────────── what is remembered ─────────────────────────────

export const TIER_KEY = 'scope-creep:tier';

export interface TierRecord {
  /** 'auto': found by measuring; 'player': chosen in the settings, hands off. */
  by: 'auto' | 'player';
  tier: Quality;
  /** GPU and size of the measurement: another GPU or a window twice as large is measured again. */
  gpu?: string;
  shown?: number;
  ms?: number;
  /** The tier above was too much in play, whatever a measurement says. */
  failed?: boolean;
}

export function readTier(): TierRecord | null {
  try {
    const r = JSON.parse(localStorage.getItem(TIER_KEY) ?? 'null') as TierRecord | null;
    return r && (r.by === 'auto' || r.by === 'player') && r.tier in QUALITY_PROFILES ? r : null;
  } catch {
    return null;
  }
}

export function writeTier(r: TierRecord): void {
  try {
    localStorage.setItem(TIER_KEY, JSON.stringify(r));
  } catch {
    /* private mode: measured again next time */
  }
}

/** Does a remembered measurement still describe this machine? */
export function stillValid(r: TierRecord | null, gpu: string, shown: number): boolean {
  return !!r && r.by === 'auto' && r.gpu === gpu && !!r.shown && shown < r.shown * 1.8 && shown > r.shown / 1.8;
}
