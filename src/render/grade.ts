/**
 * The look of a lighting preset, as data (presets live in src/art/environment.ts). Spread DEFAULT_GRADE
 * and override: every field has a sensible default, and `__scopeDev.game.debugGrade({...})` tries values live.
 */
import type { ToneMapName } from './tonemap';

export interface GradeParams {
  // ── exposure ──
  /** Linear multiplier before the tone curve (pipeline tiers; 'low' uses renderer.toneMappingExposure). */
  exposure: number;
  /** Automatic exposure: average luminance (after `exposure`) that needs no correction … */
  autoKey: number;
  /** … how much of the difference is corrected (0 = off, 1 = all) and the limit in stops. */
  autoStrength: number;
  autoMaxEv: number;

  // ── colour ──
  /** Tone curve (see tonemap.ts). */
  curve: ToneMapName;
  /** Superseded by `curve`, ignored. */
  toneMap?: string;
  /** White balance, −1 (cooler) … 1 (warmer), and −1 (greener) … 1 (more magenta). */
  temperature: number;
  tint: number;
  /** Shadows / mids / highlights in display space; neutral = [0,0,0], [1,1,1], [1,1,1]. */
  lift: readonly [number, number, number];
  gamma: readonly [number, number, number];
  gain: readonly [number, number, number];
  /** 0 = linear, 1 = full smoothstep S-curve (applied in sRGB). */
  contrast: number;
  /** 1 = unchanged. */
  saturation: number;
  /** Multipliers for shadows / highlights (split tone). '#ffffff' = neutral. */
  shadowTint: string;
  highlightTint: string;

  // ── lens and film ──
  vignette: number;
  grain: number;
  /** Lateral colour fringe in the outer corners only (ultra). */
  chroma: number;
  /** Post-resolve sharpening, 0 … 1. */
  sharpen: number;
  /** Amount of light that leaves its pixel; 1 ≈ 3.5 %. */
  bloom: number;
  /** Brightness (after exposure: 1 ≈ sunlit white paper) where bloom starts, half-width of the soft knee. */
  bloomThreshold: number;
  bloomKnee: number;
  /** Width of the falloff: how much each level hands on to the next larger one (0.4 tight … 0.85 wide). */
  bloomScatter: number;
  /** Warm fringe right around highlights, like light scattered back from the film base. */
  halation: number;
  /** Superseded by bloomScatter, ignored. */
  bloomRadius?: number;
  bloomFalloff?: number;

  // ── ambient occlusion ──
  /** Strength 0 … 1, world radius (m), exponent (> 1 = darker), thin-occluder compensation 0 … 0.7. */
  ao: number;
  aoRadius: number;
  aoPower: number;
  aoThin: number;
  /** Superseded by aoThin, ignored. */
  aoThickness?: number;

  // ── screen-space reflections (high / ultra) ──
  /** 1 = physically plausible, 0 = off. */
  ssr: number;
  /** Roughness where they start to fade / are gone. */
  ssrRoughness: readonly [number, number];
  /** Longest ray (m). */
  ssrDistance: number;

  // ── air ──
  /** Height haze: linear HDR colour, density at baseHeight, falloff per metre. Also the medium of the light shafts. */
  haze: { color: string; intensity: number; density: number; baseHeight: number; falloff: number; maxDist: number } | null;
  /** Brightness of ray-marched sun shafts (high / ultra), 0 = off; anisotropy 0 (even) … 0.8 (towards the sun). */
  shafts: number;
  shaftAnisotropy: number;
  /** Gain of the baked light volume in the haze (soft pools under lamps). */
  volumeGlow: number;
}

export const DEFAULT_GRADE: GradeParams = {
  exposure: 1,
  autoKey: 0.24,
  autoStrength: 0.4,
  autoMaxEv: 0.8,
  curve: 'filmic',
  temperature: 0,
  tint: 0,
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  contrast: 0.12,
  saturation: 1.05,
  shadowTint: '#ffffff',
  highlightTint: '#ffffff',
  vignette: 0.22,
  grain: 0.022,
  chroma: 0.5,
  sharpen: 0.35,
  bloom: 1,
  bloomThreshold: 1.6,
  bloomKnee: 0.8,
  bloomScatter: 0.68,
  halation: 0.35,
  ao: 1,
  aoRadius: 0.55,
  aoPower: 1.8,
  aoThin: 0.12,
  ssr: 1,
  ssrRoughness: [0.26, 0.5],
  ssrDistance: 16,
  haze: null,
  shafts: 1,
  shaftAnisotropy: 0.45,
  volumeGlow: 1,
};

type M3 = readonly number[]; // row-major
const mul = (a: M3, b: M3): number[] => {
  const o = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
};
const RGB_TO_LMS: M3 = [0.390405, 0.549941, 0.00892632, 0.0708416, 0.963172, 0.00135775, 0.0231082, 0.128021, 0.936245];
const LMS_TO_RGB: M3 = [2.85847, -1.62879, -0.024891, -0.210182, 1.1582, 0.000324281, -0.041812, -0.118169, 1.06867];

/** Row-major 3×3 linear-RGB matrix that moves the white point (von Kries in LMS). Grey keeps its luminance. */
export function whiteBalance(temperature: number, tint: number): number[] {
  const t = temperature * 0.6;
  const g = tint * 0.6;
  // positive temperature = warmer picture ⇒ the reference white moves towards blue
  const x = 0.31271 - t * (t < 0 ? 0.1 : 0.05);
  const y = 2.87 * x - 3 * x * x - 0.27509507 + g * 0.05;
  const X = x / y;
  const Z = (1 - x - y) / y;
  const lms = [0.7328 * X + 0.4296 - 0.1624 * Z, -0.7036 * X + 1.6975 + 0.0061 * Z, 0.003 * X + 0.0136 + 0.9834 * Z];
  const d = [0.949237 / lms[0], 1.03542 / lms[1], 1.08728 / lms[2]];
  const m = mul(LMS_TO_RGB, mul([d[0], 0, 0, 0, d[1], 0, 0, 0, d[2]], RGB_TO_LMS));
  const grey = 0.2126 * (m[0] + m[1] + m[2]) + 0.7152 * (m[3] + m[4] + m[5]) + 0.0722 * (m[6] + m[7] + m[8]);
  return m.map((v) => v / grey);
}
