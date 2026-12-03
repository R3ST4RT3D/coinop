import type { MapName, MatchFormat, TeamProfile, VetoResult, VetoStep } from './types';

const ELO_SCALE = 400;

/**
 * Effective rating for a team on a specific map.
 * Combines base model rating + user gut-check slider - stand-in penalty + map offset.
 */
export function getEffectiveMapRating(
  team: TeamProfile,
  map: MapName,
  model: 'market' | 'fundamental' = 'fundamental',
  formShock = 0,
): number {
  const base = model === 'market' ? team.marketRating : team.fundamentalRating;
  const standIn = team.standInPenalty ?? 0;
  const gutOffset = team.formOffset ?? 0;
  const mapDelta = team.mapOffsets[map] ?? 0;
  return base + gutOffset + formShock - standIn + mapDelta;
}

/**
 * Standard logistic (Bradley-Terry / Elo) win probability for Team 1 over Team 2.
 */
export function eloWinProbability(rating1: number, rating2: number): number {
  const diff = rating1 - rating2;
  return 1 / (1 + Math.pow(10, -diff / ELO_SCALE));
}

/**
 * Exact probability of winning a series given ordered map win probabilities.
 * - BO1: p1
 * - BO3: exact probability of winning >= 2 of 3 maps
 * - BO5: exact DP probability of winning >= 3 of 5 maps
 */
export function exactSeriesWinProbability(mapWinProbs: number[]): number {
  const n = mapWinProbs.length;
  if (n === 1) return mapWinProbs[0];

  if (n === 3) {
    const [p1, p2, p3] = mapWinProbs;
    return p1 * p2 + (p1 * (1 - p2) + (1 - p1) * p2) * p3;
  }

  // Exact dynamic programming for BO5 (or any odd-length series)
  const needed = Math.floor(n / 2) + 1;
  let dp = new Array<number>(n + 1).fill(0);
  dp[0] = 1;

  for (const p of mapWinProbs) {
    const next = new Array<number>(n + 1).fill(0);
    for (let wins = 0; wins < n; wins++) {
      if (dp[wins] === 0) continue;
      next[wins] += dp[wins] * (1 - p);
      next[wins + 1] += dp[wins] * p;
    }
    dp = next;
  }

  let total = 0;
  for (let w = needed; w <= n; w++) {
    total += dp[w];
  }
  return total;
}

interface VetoActionSpec {
  actor: 'A' | 'B';
  action: 'ban' | 'pick';
}

const VETO_SEQUENCES: Record<MatchFormat, readonly VetoActionSpec[]> = {
  // Valve Major BO1: A bans 2, B bans 3, A bans 1, remaining 1 is played
  bo1: [
    { actor: 'A', action: 'ban' },
    { actor: 'A', action: 'ban' },
    { actor: 'B', action: 'ban' },
    { actor: 'B', action: 'ban' },
    { actor: 'B', action: 'ban' },
    { actor: 'A', action: 'ban' },
  ],
  // Valve Major BO3: A ban, B ban, A pick, B pick, A ban, B ban, decider
  bo3: [
    { actor: 'A', action: 'ban' },
    { actor: 'B', action: 'ban' },
    { actor: 'A', action: 'pick' },
    { actor: 'B', action: 'pick' },
    { actor: 'A', action: 'ban' },
    { actor: 'B', action: 'ban' },
  ],
  // Major Grand Final BO5: A ban, B ban, A pick, B pick, A pick, B pick, decider
  bo5: [
    { actor: 'A', action: 'ban' },
    { actor: 'B', action: 'ban' },
    { actor: 'A', action: 'pick' },
    { actor: 'B', action: 'pick' },
    { actor: 'A', action: 'pick' },
    { actor: 'B', action: 'pick' },
  ],
};

function runVetoOrder(
  teamA: TeamProfile,
  teamB: TeamProfile,
  higherSeedId: string,
  mapPool: readonly MapName[],
  format: MatchFormat,
  winProbHigher: Record<MapName, number>,
): VetoResult {
  const remaining: MapName[] = [...mapPool];
  const playedMaps: MapName[] = [];
  const steps: VetoStep[] = [];

  const getProbForActor = (actor: 'A' | 'B', map: MapName): number => {
    const actorTeam = actor === 'A' ? teamA : teamB;
    const pHigher = winProbHigher[map];
    return actorTeam.id === higherSeedId ? pHigher : 1 - pHigher;
  };

  for (const spec of VETO_SEQUENCES[format]) {
    let chosenIdx = 0;
    let bestMetric = spec.action === 'ban' ? Infinity : -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const m = remaining[i];
      const pActor = getProbForActor(spec.actor, m);
      if (spec.action === 'ban' && pActor < bestMetric) {
        bestMetric = pActor;
        chosenIdx = i;
      } else if (spec.action === 'pick' && pActor > bestMetric) {
        bestMetric = pActor;
        chosenIdx = i;
      }
    }

    const [chosenMap] = remaining.splice(chosenIdx, 1);
    const actorTeam = spec.actor === 'A' ? teamA : teamB;
    if (spec.action === 'pick') {
      playedMaps.push(chosenMap);
    }

    steps.push({
      actor: spec.actor,
      teamId: actorTeam.id,
      action: spec.action,
      map: chosenMap,
      teamAWinProb: winProbHigher[chosenMap],
    });
  }

  // Final remaining map is the decider (or the sole BO1 map)
  const decider = remaining[0];
  playedMaps.push(decider);
  steps.push({
    actor: 'DECIDER',
    teamId: null,
    action: 'decider',
    map: decider,
    teamAWinProb: winProbHigher[decider],
  });

  const mapWinProbsForHigherSeed = playedMaps.map((m) => winProbHigher[m]);
  const seriesWinProbForHigherSeed = exactSeriesWinProbability(mapWinProbsForHigherSeed);

  return {
    format,
    higherSeedId,
    lowerSeedId: teamA.id === higherSeedId ? teamB.id : teamA.id,
    higherSeedRole: teamA.id === higherSeedId ? 'A' : 'B',
    playedMaps,
    mapWinProbsForHigherSeed,
    seriesWinProbForHigherSeed,
    steps,
  };
}

/**
 * Simulates a 7-map Valve Major veto where the higher seed evaluates acting as
 * Team A vs Team B and selects the role maximizing its series win probability.
 */
export function simulateVeto(
  higherSeed: TeamProfile,
  lowerSeed: TeamProfile,
  mapPool: readonly MapName[],
  format: MatchFormat,
  options?: {
    model?: 'market' | 'fundamental';
    higherSeedShock?: number;
    lowerSeedShock?: number;
  },
): VetoResult {
  if (mapPool.length !== 7) {
    throw new Error(`Valve Major veto requires exactly 7 maps, got ${mapPool.length}`);
  }

  const model = options?.model ?? 'fundamental';
  const shockH = options?.higherSeedShock ?? 0;
  const shockL = options?.lowerSeedShock ?? 0;

  const winProbHigher = {} as Record<MapName, number>;
  for (const map of mapPool) {
    const rH = getEffectiveMapRating(higherSeed, map, model, shockH);
    const rL = getEffectiveMapRating(lowerSeed, map, model, shockL);
    winProbHigher[map] = eloWinProbability(rH, rL);
  }

  const asTeamA = runVetoOrder(higherSeed, lowerSeed, higherSeed.id, mapPool, format, winProbHigher);
  const asTeamB = runVetoOrder(lowerSeed, higherSeed, higherSeed.id, mapPool, format, winProbHigher);

  return asTeamA.seriesWinProbForHigherSeed >= asTeamB.seriesWinProbForHigherSeed
    ? asTeamA
    : asTeamB;
}