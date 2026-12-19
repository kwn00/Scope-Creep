// STUB — replaced by the UI owner.
import type { UIController } from '../types';
export function createUI(): UIController {
  const noop = () => {};
  return { mount: noop, setLang: noop, showTitle: noop, showLevelSelect: noop, showLevelIntro: noop, showPlaying: noop, showPause: noop,
    showLevelComplete: noop, showEnding: noop, showSettings: noop, setTimer: noop, setCrosshair: noop, setHoldInfo: noop, toast: noop,
    setLeaderboard: noop, setSubmitState: noop, setLoading: noop };
}
