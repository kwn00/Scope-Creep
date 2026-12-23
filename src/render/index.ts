/**
 * Render module: temporal HDR pipeline, quality tiers / GPU auto-detect, adaptive quality governor.
 * Lighting presets, shadows and reflection probes live in src/art/environment.ts.
 */
export { RenderPipeline, supportsHdr, type FrameInfo, type PipelineStats, type DynamicSun } from './pipeline';
export { DEFAULT_GRADE, type GradeParams } from './grade';
export { installGBuffer } from './gbuffer';
export type { LightCone, LightVolume } from './passes/volumetric';
export { QUALITY_PROFILES, qualityProfile, detectQuality, classifyGpu, gpuName, isQuality, type QualityProfile } from './quality';
export { pickTier, predict, readTier, reconsider, stillValid, writeTier, TIER_KEY, type Measurement, type TierRecord, timeFrame } from './autoTier';
export { GpuTimer } from './gpuTimer';
export { QualityGovernor, DynamicResolution, MAX_FEATURE_LEVEL, type GovernorState } from './governor';
export { DirectView } from './direct';
