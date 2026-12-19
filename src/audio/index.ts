// STUB — replaced by the Audio owner.
import type { AudioEngine } from '../types';
export function createAudio(): AudioEngine {
  const noop = () => {};
  return { unlock: noop, play: noop, setScaling: noop, setMusic: noop, setMasterVolume: noop, setPaused: noop };
}
