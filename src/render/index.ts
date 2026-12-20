/**
 * Render module: HDR post pipeline, quality tiers / GPU auto-detect, dynamic resolution.
 * Lighting presets, shadows and the per-level environment probe live in src/art/environment.ts.
 */
export { RenderPipeline, DEFAULT_GRADE, supportsHdr, type GradeParams, type PipelineStats } from './pipeline';
export { QUALITY_PROFILES, qualityProfile, detectQuality, classifyGpu, isQuality, type QualityProfile } from './quality';
export { DynamicResolution } from './dynres';
