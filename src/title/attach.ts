/**
 * Loads the title scene into the game. The set joins the level right after it is built, before its light, shadows and
 * reflections are captured, so it is lit exactly like architecture of the level itself.
 */
import type { Game } from '../game/Game';
import type { LevelModule } from '../types';
import { level } from './level';
import { buildTitleSet } from './set';

export { TITLE_ID } from './level';

/** Not part of LEVELS or DEV_LEVELS: found by id only (bake, still picture, app.ts). */
export const TITLE_MODULE: LevelModule = { level, solution: [] };

/** Like game.loadAsync(level), plus the modelled set. False when another load took over. */
export async function loadTitle(game: Game, o: { progress?: (f: number) => void } = {}): Promise<boolean> {
  return game.loadAsync(level, {
    ...o,
    dress: (rt) => {
      const set = buildTitleSet();
      if (set) rt.root.add(set);
    },
  });
}
