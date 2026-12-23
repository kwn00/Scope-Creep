/**
 * Graphics tiers: what each Quality turns on, and a first-boot guess of the right tier for this GPU.
 *
 *   low     direct render to the canvas (same tone curve), 1× pixels, 1024 shadow map.
 *   medium  integrated GPUs: temporal pipeline (TAA, half-res AO, bloom, auto exposure), ≤ 2.1 MP.
 *   high    Apple silicon / mid-range GPUs: + screen-space reflections, ray-marched light, 2.8 MP shown on up to 4.2 MP.
 *   ultra   strong GPUs: more samples everywhere, 4096 shadows, 4.2 MP shown on up to 8.3 MP.
 *
 * Anti-aliasing is temporal on every pipeline tier (see passes/taa.ts); dynamic resolution lowers the
 * internal resolution and the temporal resolve upsamples it. So a large screen gets a canvas of its own size (up to
 * `maxOutput`) filled from `maxPixels` drawn ones, instead of a small canvas that the browser stretches; a GPU that
 * proves to have the time draws all of them (governor.ts).
 */
import type { Quality } from '../types';

export interface QualityProfile {
  /** HDR post pipeline on (false = render straight to the canvas). */
  post: boolean;
  /** Ambient occlusion, half resolution: slices × steps (0 = off). Each step fetches both directions. */
  aoSlices: number;
  aoSteps: number;
  /** Contact detail: a fine occlusion slice (last 13 cm) and screen-space contact shadows of the sun. */
  contact: boolean;
  /** Screen-space reflections, half resolution: march steps (0 = off) and bisection steps. */
  ssrSteps: number;
  ssrRefine: number;
  /** Ray-marched haze and sun shafts, half resolution: steps (0 = off). */
  volumetricSteps: number;
  /** Bloom mip levels (0 = off). */
  bloomLevels: number;
  grain: boolean;
  chroma: boolean;
  /** Cap for window.devicePixelRatio. */
  maxPixelRatio: number;
  /** Pixels drawn per frame to begin with (keeps 4K / high-DPI screens within the tier's budget). */
  maxPixels: number;
  /** Cap for the pixels of the canvas; the temporal resolve fills them. */
  maxOutput: number;
  shadowMapSize: number;
  /** PCF filter radius in shadow texels. */
  shadowRadius: number;
  /** Half extent (m) of the sun's ortho shadow frustum. */
  shadowHalf: number;
  /** Per-level captured environment probe (reflections + one-bounce indirect light). */
  envProbe: boolean;
  /**
   * Baked irradiance probe grid (position-dependent diffuse GI: sun bounce, colour bleeding, light
   * from emissive panels). Target probe spacing in metres (0 = off) and a cap on the probe count.
   */
  giSpacing: number;
  giMaxProbes: number;
  /** Extra indirect bounces baked into the grid (each one re-renders every probe). */
  giBounces: number;
  /** Dynamic resolution in realtime play. */
  dynamicRes: boolean;
}

export const QUALITY_PROFILES: Record<Quality, QualityProfile> = {
  low: {
    post: false, aoSlices: 0, aoSteps: 0, contact: false, ssrSteps: 0, ssrRefine: 0, volumetricSteps: 0, bloomLevels: 0, grain: false, chroma: false,
    maxPixelRatio: 1, maxPixels: 2.1e6, maxOutput: 2.1e6, shadowMapSize: 1024, shadowRadius: 1.6, shadowHalf: 18, envProbe: false, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  medium: {
    post: true, aoSlices: 1, aoSteps: 4, contact: false, ssrSteps: 0, ssrRefine: 0, volumetricSteps: 0, bloomLevels: 6, grain: false, chroma: false,
    maxPixelRatio: 1, maxPixels: 2.1e6, maxOutput: 2.8e6, shadowMapSize: 1024, shadowRadius: 2.0, shadowHalf: 16, envProbe: true, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  high: {
    post: true, aoSlices: 2, aoSteps: 4, contact: true, ssrSteps: 28, ssrRefine: 5, volumetricSteps: 14, bloomLevels: 7, grain: true, chroma: false,
    maxPixelRatio: 2, maxPixels: 2.8e6, maxOutput: 4.2e6, shadowMapSize: 2048, shadowRadius: 2.4, shadowHalf: 18, envProbe: true, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  ultra: {
    post: true, aoSlices: 3, aoSteps: 5, contact: true, ssrSteps: 48, ssrRefine: 6, volumetricSteps: 24, bloomLevels: 7, grain: true, chroma: true,
    maxPixelRatio: 2, maxPixels: 4.2e6, maxOutput: 8.4e6, shadowMapSize: 4096, shadowRadius: 2.6, shadowHalf: 20, envProbe: true, giSpacing: 2.6, giMaxProbes: 260, giBounces: 0, dynamicRes: true,
  },
};

export function qualityProfile(q: Quality): QualityProfile {
  return QUALITY_PROFILES[q] ?? QUALITY_PROFILES.high;
}

export function isQuality(v: unknown): v is Quality {
  return v === 'low' || v === 'medium' || v === 'high' || v === 'ultra';
}

/**
 * Classify a WebGL renderer string (WEBGL_debug_renderer_info) into a starting tier.
 * Software rasterisers and mobile / old Intel parts → low; modern integrated → medium;
 * discrete GPUs and Apple silicon → high. Unknown strings → high (dynamic resolution has our back).
 */
export function classifyGpu(renderer: string): Quality {
  const s = renderer.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|virgl|svga3d/.test(s)) return 'low';
  if (/\bmali\b|powervr|videocore|adreno|\bsgx\b|tegra/.test(s)) return 'low';
  // Intel: Arc is discrete; Iris Xe / UHD 7xx are decent integrated parts; HD/UHD 6xx and older are slow.
  if (/intel/.test(s)) {
    if (/\barc\b/.test(s)) return 'high';
    if (/iris\(r\) xe|iris xe|uhd graphics 7\d\d|graphics 7\d\d/.test(s)) return 'medium';
    if (/hd graphics|uhd graphics|gma|iris/.test(s)) return 'low';
    return 'medium';
  }
  if (/apple (m\d|gpu)/.test(s)) return 'high';
  if (/nvidia|geforce|rtx|gtx|quadro|tesla/.test(s)) {
    if (/\bmx\s?\d{3}\b|geforce \d{3}m\b|gt \d{3}/.test(s)) return 'medium';
    return 'high';
  }
  if (/amd|radeon|ati/.test(s)) {
    if (/radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|radeon r\d|radeon hd/.test(s)) return 'medium';
    return 'high';
  }
  return 'high';
}

/** Name of a context's GPU ('' when the browser hides it). */
export function gpuName(gl: WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? '');
  } catch {
    return '';
  }
}

/**
 * First-boot guess from the actual GPU: where the measurement of the first load starts (autoTier.ts). Never throws;
 * falls back to 'high'.
 */
export function detectQuality(): Quality {
  try {
    if (typeof document === 'undefined') return 'high';
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
    if (!gl) return 'low';
    const name = gpuName(gl);
    const halfFloat = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    // four targets at once and textures of 4096 are what the pipeline and the atlases are built for
    const roomy = (gl.getParameter(gl.MAX_DRAW_BUFFERS) as number) >= 4 && (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) >= 4096;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (!halfFloat || !roomy) return 'low';
    const tier = classifyGpu(name);
    if (coarse && tier !== 'low') return 'medium';
    return tier;
  } catch {
    return 'high';
  }
}
