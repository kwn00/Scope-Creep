/**
 * Animated blue noise for every stochastic effect (AO slices, reflection rays, light shafts).
 *
 * 64×64 void-and-cluster mask (sigma 1.9, toroidal), stored as base64. Each frame adds a step
 * of the R2 sequence: every pixel then walks a low-discrepancy sequence over time while the pattern of
 * each single frame stays blue in space, which is exactly what the temporal filter wants.
 */
import * as THREE from 'three';

export const NOISE_SIZE = 64;

const MASK =
  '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'
  + "5Q==";

export function blueNoiseBytes(): Uint8Array<ArrayBuffer> {
  const bin = atob(MASK);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let texture: THREE.DataTexture | null = null;
/** Shared by all pipelines, never disposed (4 KB). */
export function blueNoiseTexture(): THREE.DataTexture {
  if (!texture) {
    texture = new THREE.DataTexture(blueNoiseBytes(), NOISE_SIZE, NOISE_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.unpackAlignment = 1;
    texture.name = 'sc:blueNoise';
    texture.needsUpdate = true;
  }
  return texture;
}

/** Per-frame phase for uNoisePhase: the R2 sequence, wrapped to keep float precision. */
export function noisePhase(frame: number, out: THREE.Vector2): THREE.Vector2 {
  const k = frame % 4096;
  return out.set((k * 0.7548776662466927) % 1, (k * 0.5698402909980532) % 1);
}

export const NOISE_GLSL = /* glsl */ `
uniform sampler2D tNoise;
uniform vec2 uNoisePhase;
float scNoise(vec2 px) { return fract(texelFetch(tNoise, ivec2(px) & 63, 0).r + uNoisePhase.x); }
/** Two values: the second one comes from a far-away part of the mask. */
vec2 scNoise2(vec2 px) {
  ivec2 p = ivec2(px);
  return fract(vec2(texelFetch(tNoise, p & 63, 0).r, texelFetch(tNoise, (p + ivec2(37, 17)) & 63, 0).r) + uNoisePhase);
}`;
