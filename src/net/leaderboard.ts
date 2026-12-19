// STUB — replaced by the Net owner.
import type { LeaderboardClient } from '../types';
export function createLeaderboard(): LeaderboardClient {
  return { enabled: false, top: async () => [], submit: async () => ({ ok: false, reason: 'disabled' }), stats: async () => null };
}
