import type { LeaderboardRow, LevelMeta, Progress, Settings, UIEvents } from '../types';

export type LbState = LeaderboardRow[] | 'loading' | 'offline';
export type SubmitState = 'idle' | 'sending' | 'sent' | 'offline' | 'rejected';

export interface TitleInfo {
  continueLevel: LevelMeta | null;
  levels: LevelMeta[];
  progress: Progress;
}

/** What screens may use from the UI root. */
export interface ScreenCtx {
  readonly events: UIEvents;
  settings(): Settings;
  changeSettings(next: Settings): void;
  openSettings(): void;
  /** Re-show the title from the last showTitle() info (internal navigation). */
  goTitle(): void;
  /** Show level select from cached levels/progress (internal navigation). */
  goLevelSelect(): void;
  canLevelSelect(): boolean;
  leaderboard(levelId: string): LbState;
  submitState(): { state: SubmitState; rank?: number };
  /** Level time shown last (seconds). */
  elapsed(): number;
}

/** A rendered screen. Re-created on language change. */
export interface ScreenView {
  el: HTMLElement;
  /** Element to focus when shown (keyboard users). */
  initialFocus?: HTMLElement | null;
  /** Called right after the element is inserted into the document. */
  mounted?(): void;
  destroy?(): void;
  /** Screen-specific keyboard handling (only while no modal is open). */
  onKey?(e: KeyboardEvent): void;
  onLeaderboard?(levelId: string): void;
  onSubmitState?(): void;
}
