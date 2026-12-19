/**
 * Level registry (owned by Engine).
 *
 * Campaign levels are discovered automatically: every `src/levels/scNNN.ts` with NNN ≥ 100 that
 * exports `level: LevelDef` and `solution: SolveStep[]` is included, ordered by `level.order`.
 * Level authors never need to edit this file.
 */
import type { LevelDef, LevelModule, SolveStep } from '../types';
import * as sc000 from './sc000';

interface RawModule { level?: LevelDef; solution?: SolveStep[] }

const discovered = import.meta.glob<RawModule>('./sc[1-9][0-9][0-9].ts', { eager: true });

function toModule(path: string, m: RawModule): LevelModule {
  if (!m.level || !Array.isArray(m.solution)) throw new Error(`Level module ${path} must export { level, solution }`);
  return { level: m.level, solution: m.solution };
}

/** Campaign levels, in play order. */
export const LEVELS: LevelModule[] = Object.entries(discovered)
  .map(([path, m]) => toModule(path, m))
  .sort((a, b) => a.level.order - b.level.order);

/** Developer-only levels (reachable via ?level=<id>, included in e2e runs). */
export const DEV_LEVELS: LevelModule[] = [{ level: sc000.level, solution: sc000.solution }];
