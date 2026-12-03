import type { StageFormatConfig, SwissMatch, SwissState, TeamProfile } from './types';
import {
  applyRoundResults,
  createInitialSwissState,
  generateRoundMatches,
} from './swiss';

export interface ResolvedLiveProgression {
  activeState: SwissState;
  activeRoundLocks: Record<string, string>;
  completedRoundsCount: number;
}

export function resolveLiveSwissProgression(
  teams: readonly TeamProfile[],
  formatConfig: StageFormatConfig,
  completedByRound: Record<number, Record<string, string>>,
): ResolvedLiveProgression {
  let state = createInitialSwissState(teams);
  let completedRoundsCount = 0;

  while (state.round <= 5) {
    const roundMatches = generateRoundMatches(state, formatConfig);
    if (roundMatches.length === 0) break;

    const roundLocks = completedByRound[state.round] ?? {};
    const resolvedMatches: SwissMatch[] = roundMatches.flatMap((m) => {
      const key = `${m.teamAId}::${m.teamBId}`;
      const revKey = `${m.teamBId}::${m.teamAId}`;
      const winnerId = roundLocks[key] ?? roundLocks[revKey];
      return winnerId ? [{ ...m, winnerId }] : [];
    });

    // If every match in this round is locked, advance to the next Swiss round
    if (resolvedMatches.length === roundMatches.length) {
      state = applyRoundResults(state, resolvedMatches);
      completedRoundsCount++;
    } else {
      return {
        activeState: state,
        activeRoundLocks: roundLocks,
        completedRoundsCount,
      };
    }
  }

  return {
    activeState: state,
    activeRoundLocks: {},
    completedRoundsCount,
  };
}