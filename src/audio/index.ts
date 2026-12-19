import type { AudioEngine } from '../types';
import { WebAudioEngine } from './engine';

/**
 * Create the game's audio engine: fully procedural Web Audio (no asset files).
 * Inert until `unlock()` is called from a user gesture; every method is a safe no-op before that.
 */
export function createAudio(): AudioEngine {
  return new WebAudioEngine();
}

export { WebAudioEngine } from './engine';
export type { WebAudioEngineOptions } from './engine';
