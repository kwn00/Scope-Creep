/**
 * Graphics tiers: what each Quality turns on, and a first-boot guess of the right tier for this GPU.
 *
 *   low     today's look: direct render to the canvas, no post FX, 1× pixels, 1024 shadow map.
 *   medium  integrated GPUs: HDR pipeline, half-res GTAO (8 samples), bloom, FXAA, 1024 shadows.
 *   high    mid-range laptop GPU @1080p/60: 4× MSAA HDR, half-res GTAO (16), bloom, grain, 2048 shadows,
 *           per-level captured environment probe (reflections + bounce light).
 *   ultra   strong GPUs: full-res GTAO (24), 4096 shadows, edge chromatic aberration, up to 2× pixels and a
 *           baked irradiance probe grid (position-dependent diffuse GI) on top of the environment probe.
 */
import type { Quality } from '../types';

export interface QualityProfile {
  /** HDR post pipeline on (false = render straight to the canvas). */
  post: boolean;
  /** MSAA samples of the HDR target (0 = FXAA instead). */
  msaa: number;
  /** AO resolution relative to the internal render size (0 = AO off). */
  aoScale: number;
  aoSamples: number;
  /** Bloom mip levels (0 = off). */
  bloomLevels: number;
  grain: boolean;
  chroma: boolean;
  /** Cap for window.devicePixelRatio. */
  maxPixelRatio: number;
  /** Cap for the drawing-buffer pixel count (keeps 4K / high-DPI screens within the tier's budget). */
  maxPixels: number;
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
    post: false, msaa: 0, aoScale: 0, aoSamples: 0, bloomLevels: 0, grain: false, chroma: false,
    maxPixelRatio: 1, maxPixels: 2.1e6, shadowMapSize: 1024, shadowRadius: 1.6, shadowHalf: 18, envProbe: false, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  medium: {
    post: true, msaa: 0, aoScale: 0.5, aoSamples: 8, bloomLevels: 5, grain: false, chroma: false,
    maxPixelRatio: 1, maxPixels: 2.1e6, shadowMapSize: 1024, shadowRadius: 2.0, shadowHalf: 16, envProbe: true, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  high: {
    post: true, msaa: 4, aoScale: 0.5, aoSamples: 16, bloomLevels: 6, grain: true, chroma: false,
    maxPixelRatio: 1.5, maxPixels: 2.8e6, shadowMapSize: 2048, shadowRadius: 2.4, shadowHalf: 18, envProbe: true, giSpacing: 0, giMaxProbes: 0, giBounces: 0, dynamicRes: true,
  },
  ultra: {
    post: true, msaa: 4, aoScale: 1, aoSamples: 24, bloomLevels: 6, grain: true, chroma: true,
    maxPixelRatio: 2, maxPixels: 4.2e6, shadowMapSize: 4096, shadowRadius: 2.6, shadowHalf: 20, envProbe: true, giSpacing: 2.6, giMaxProbes: 260, giBounces: 0, dynamicRes: true,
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

/** First-boot guess from the actual GPU. Never throws; falls back to 'high'. */
export function detectQuality(): Quality {
  try {
    if (typeof document === 'undefined') return 'high';
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const halfFloat = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (!halfFloat) return 'low';
    const tier = classifyGpu(name);
    if (coarse && tier !== 'low') return 'medium';
    return tier;
  } catch {
    return 'high';
  }
}
