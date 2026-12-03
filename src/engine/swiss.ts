import type {
    PoolKey,
    StageFormatConfig,
    SwissMatch,
    SwissState,
    SwissTeamState,
  } from './types';
  
  /**
   * Official Valve Major Supplemental Rulebook 15-row Priority Table
   * for 6-team Swiss pools in Rounds 4 and 5 (0-based indices for Seeds 1..6).
   */
  export const VALVE_PRIORITY_TABLE_6: readonly (readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ])[] = [
    [[0, 5], [1, 4], [2, 3]], // Priority 1:  1v6, 2v5, 3v4
    [[0, 5], [1, 3], [2, 4]], // Priority 2:  1v6, 2v4, 3v5
    [[0, 4], [1, 5], [2, 3]], // Priority 3:  1v5, 2v6, 3v4
    [[0, 4], [1, 3], [2, 5]], // Priority 4:  1v5, 2v4, 3v6
    [[0, 3], [1, 5], [2, 4]], // Priority 5:  1v4, 2v6, 3v5
    [[0, 3], [1, 4], [2, 5]], // Priority 6:  1v4, 2v5, 3v6
    [[0, 5], [1, 2], [3, 4]], // Priority 7:  1v6, 2v3, 4v5
    [[0, 4], [1, 2], [3, 5]], // Priority 8:  1v5, 2v3, 4v6
    [[0, 2], [1, 5], [3, 4]], // Priority 9:  1v3, 2v6, 4v5
    [[0, 2], [1, 4], [3, 5]], // Priority 10: 1v3, 2v5, 4v6
    [[0, 3], [1, 2], [4, 5]], // Priority 11: 1v4, 2v3, 5v6
    [[0, 2], [1, 3], [4, 5]], // Priority 12: 1v3, 2v4, 5v6
    [[0, 1], [2, 5], [3, 4]], // Priority 13: 1v2, 3v6, 4v5
    [[0, 1], [2, 4], [3, 5]], // Priority 14: 1v2, 3v5, 4v6
    [[0, 1], [2, 3], [4, 5]], // Priority 15: 1v2, 3v4, 5v6
  ] as const;
  
  export function createInitialSwissState(
    teams: readonly { id: string; initialSeed: number }[],
  ): SwissState {
    if (teams.length !== 16) {
      throw new Error(`Valve Swiss stage requires exactly 16 teams, got ${teams.length}`);
    }
  
    const teamMap: Record<string, SwissTeamState> = {};
    for (const t of teams) {
      teamMap[t.id] = {
        id: t.id,
        initialSeed: t.initialSeed,
        wins: 0,
        losses: 0,
        opponents: [],
      };
    }
  
    return {
      round: 1,
      teams: teamMap,
      matches: [],
    };
  }
  
  /**
   * Valve Difficulty Score (Buchholz):
   * Sum of (opponent.wins - opponent.losses) across all opponents faced in this stage.
   */
  export function getDifficultyScore(teamId: string, state: SwissState): number {
    const team = state.teams[teamId];
    let score = 0;
    for (const oppId of team.opponents) {
      const opp = state.teams[oppId];
      score += opp.wins - opp.losses;
    }
    return score;
  }
  
  /**
   * Mid-stage and final seeding comparator:
   * 1. Current W-L differential (wins - losses, descending)
   * 2. Wins (descending)
   * 3. Difficulty Score / Buchholz (descending)
   * 4. Initial stage seed (ascending: Seed 1 > Seed 2)
   */
  export function compareTeamsBySeed(aId: string, bId: string, state: SwissState): number {
    const a = state.teams[aId];
    const b = state.teams[bId];
  
    const diffA = a.wins - a.losses;
    const diffB = b.wins - b.losses;
    if (diffA !== diffB) return diffB - diffA;
  
    if (a.wins !== b.wins) return b.wins - a.wins;
  
    const buchA = getDifficultyScore(aId, state);
    const buchB = getDifficultyScore(bId, state);
    if (buchA !== buchB) return buchB - buchA;
  
    return a.initialSeed - b.initialSeed;
  }
  
  export function rankTeamIds(teamIds: readonly string[], state: SwissState): string[] {
    return [...teamIds].sort((a, b) => compareTeamsBySeed(a, b, state));
  }
  
  export function hasPlayed(aId: string, bId: string, state: SwissState): boolean {
    return state.teams[aId].opponents.includes(bId);
  }
  
  /**
   * Rounds 2–3 high-vs-low non-rematch pairing with backtracking so the highest
   * available seed always faces the lowest valid non-rematch seed without forcing
   * a rematch later in the pool.
   */
  function pairHighLowNoRematch(
    sortedIds: readonly string[],
    state: SwissState,
  ): [string, string][] | null {
    if (sortedIds.length === 0) return [];
  
    const high = sortedIds[0];
    // Try pairing highest seed from lowest opponent upward
    for (let i = sortedIds.length - 1; i >= 1; i--) {
      const low = sortedIds[i];
      if (hasPlayed(high, low, state)) continue;
  
      const rest = sortedIds.filter((_, idx) => idx !== 0 && idx !== i);
      const subPairs = pairHighLowNoRematch(rest, state);
      if (subPairs !== null) {
        return [[high, low], ...subPairs];
      }
    }
  
    return null;
  }
  
  /**
   * Generates exact Valve pairings for a single W-L pool.
   */
  export function pairPool(
    poolTeamIds: readonly string[],
    state: SwissState,
    round: number,
  ): [string, string][] {
    const sorted = rankTeamIds(poolTeamIds, state);
  
    // Round 1: Fixed initial matchups 1v9, 2v10, ..., 8v16
    if (round === 1) {
      const pairs: [string, string][] = [];
      for (let i = 0; i < 8; i++) {
        pairs.push([sorted[i], sorted[i + 8]]);
      }
      return pairs;
    }
  
    // Rounds 4 & 5: 6-team pools use Valve's 15-row Priority Table
    if (sorted.length === 6) {
      for (const row of VALVE_PRIORITY_TABLE_6) {
        const valid = row.every(([i, j]) => !hasPlayed(sorted[i], sorted[j], state));
        if (valid) {
          return row.map(([i, j]) => [sorted[i], sorted[j]]);
        }
      }
      // Unreachable in valid 16-team Swiss, fallback to Priority 1
      return VALVE_PRIORITY_TABLE_6[0].map(([i, j]) => [sorted[i], sorted[j]]);
    }
  
    // Rounds 2 & 3 (4-team or 8-team pools): highest vs lowest non-rematch
    const rematchFree = pairHighLowNoRematch(sorted, state);
    if (rematchFree !== null) {
      return rematchFree;
    }
  
    // Ultimate fallback (only if rematches are mathematically unavoidable)
    const fallback: [string, string][] = [];
    for (let i = 0; i < sorted.length / 2; i++) {
      fallback.push([sorted[i], sorted[sorted.length - 1 - i]]);
    }
    return fallback;
  }
  
  /**
   * Generates all scheduled matches for the current Swiss round.
   */
  export function generateRoundMatches(
    state: SwissState,
    formatConfig: StageFormatConfig,
  ): SwissMatch[] {
    if (state.round > 5) return [];
  
    // Group active teams (neither 3 wins nor 3 losses) by W-L pool
    const pools = new Map<PoolKey, string[]>();
    for (const team of Object.values(state.teams)) {
      if (team.wins >= 3 || team.losses >= 3) continue;
      const key = `${team.wins}-${team.losses}` as PoolKey;
      const list = pools.get(key) ?? [];
      list.push(team.id);
      pools.set(key, list);
    }
  
    // Order pools from highest wins to lowest wins (e.g. 2-0, 1-1, 0-2)
    const orderedPoolKeys = [...pools.keys()].sort((a, b) => {
      const [wa] = a.split('-').map(Number);
      const [wb] = b.split('-').map(Number);
      return wb - wa;
    });
  
    const roundMatches: SwissMatch[] = [];
    for (const pool of orderedPoolKeys) {
      const teamIds = pools.get(pool)!;
      const pairs = pairPool(teamIds, state, state.round);
      const format = formatConfig[pool];
  
      for (const [teamAId, teamBId] of pairs) {
        roundMatches.push({
          round: state.round,
          pool,
          format,
          teamAId,
          teamBId,
        });
      }
    }
  
    return roundMatches;
  }
  
  /**
   * Applies a full round of completed match results and advances the Swiss state.
   * Returns a new state object (does not mutate the input state).
   */
  export function applyRoundResults(
    state: SwissState,
    completedMatches: readonly SwissMatch[],
  ): SwissState {
    const nextTeams: Record<string, SwissTeamState> = {};
    for (const [id, team] of Object.entries(state.teams)) {
      nextTeams[id] = {
        ...team,
        opponents: [...team.opponents],
      };
    }
  
    const recorded: SwissMatch[] = [];
    for (const match of completedMatches) {
      if (!match.winnerId) {
        throw new Error(`Match ${match.teamAId} vs ${match.teamBId} is missing winnerId`);
      }
      if (match.winnerId !== match.teamAId && match.winnerId !== match.teamBId) {
        throw new Error(`Invalid winnerId ${match.winnerId} for match ${match.teamAId} vs ${match.teamBId}`);
      }
  
      const loserId = match.winnerId === match.teamAId ? match.teamBId : match.teamAId;
      nextTeams[match.winnerId].wins += 1;
      nextTeams[loserId].losses += 1;
      nextTeams[match.teamAId].opponents.push(match.teamBId);
      nextTeams[match.teamBId].opponents.push(match.teamAId);
      recorded.push({ ...match });
    }
  
    return {
      round: state.round + 1,
      teams: nextTeams,
      matches: [...state.matches, ...recorded],
    };
  }
  
  /**
   * Returns final 1–16 stage standings ordered by W-L, Buchholz, and Initial Seed.
   * Seeds 1–8 advance; Seeds 9–16 are eliminated.
   */
  export function getFinalStandings(state: SwissState): SwissTeamState[] {
    const rankedIds = rankTeamIds(Object.keys(state.teams), state);
    return rankedIds.map((id) => state.teams[id]);
  }