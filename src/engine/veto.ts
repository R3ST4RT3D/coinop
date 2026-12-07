import type { MapPoolDataset, MatchFormat, TeamMapPool } from '../types/tournament';

export const DEFAULT_ACTIVE_MAP_POOL = [
  'Ancient',
  'Anubis',
  'Cache',
  'Dust2',
  'Inferno',
  'Mirage',
  'Nuke',
] as const;

export interface VetoPrediction {
  winProbA: number;
  maps: string[];
  mapWinProbsA: number[];
  usedVeto: boolean;
}

const PRIOR_MAPS = 8;
const MAX_MAP_EDGE_ELO = 110;
const EXPECTED_SHARE = 1 / 7;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function eloToProb(diff: number): number {
  return clamp(1 / (1 + Math.pow(10, -diff / 400)), 0.05, 0.95);
}

/**
 * Computes a team's Bayesian-shrunk relative Elo edge on a specific map.
 * Applies a mild unfamiliarity penalty if a team with >=12 maps actively avoids a map (permaban).
 */
function getTeamMapEdgeElo(pool: TeamMapPool | undefined, mapName: string): number {
  if (!pool || pool.totalMaps <= 0) return 0;
  const rec = pool.maps?.[mapName];

  if (!rec || rec.played <= 0) {
    // Unplayed map for a well-sampled team is almost always their permaban
    if (pool.totalMaps >= 12) {
      const confidence = Math.min(1, (pool.totalMaps - 10) / 25);
      return -Math.round(35 * confidence);
    }
    return 0;
  }

  const winRate = rec.wins / rec.played;
  const totalRounds = rec.roundsFor + rec.roundsAgainst;
  const roundRate = totalRounds > 0 ? rec.roundsFor / totalRounds : winRate;

  const blendedRate = winRate * 0.65 + roundRate * 0.35;
  const shrunkRate = (blendedRate * rec.played + 0.5 * PRIOR_MAPS) / (rec.played + PRIOR_MAPS);

  return clamp((shrunkRate - 0.5) * 320, -MAX_MAP_EDGE_ELO, MAX_MAP_EDGE_ELO);
}

/**
 * Returns ban priority for a map:
 * - Uses explicit Liquipedia veto logs when available.
 * - Otherwise infers permabans from map avoidance rate (maps played far below the 1/7 average).
 */
function getBanHabitScore(pool: TeamMapPool | undefined, mapName: string): number {
  if (!pool) return 0;
  const rec = pool.maps?.[mapName];

  if (pool.totalVetoes > 0 && rec && rec.firstBans > 0) {
    const banRate = rec.firstBans / pool.totalVetoes;
    const confidence = pool.totalVetoes / (pool.totalVetoes + 4);
    return banRate * confidence * 120;
  }

  if (pool.totalMaps >= 8) {
    const played = rec?.played ?? 0;
    const share = played / pool.totalMaps;
    if (share < EXPECTED_SHARE) {
      const avoidance = (EXPECTED_SHARE - share) / EXPECTED_SHARE; // 1.0 when 0 played
      const confidence = pool.totalMaps / (pool.totalMaps + 10);
      return avoidance * confidence * 110;
    }
  }

  return 0;
}

/**
 * Returns pick priority for a map:
 * - Uses explicit Liquipedia first-pick logs when available.
 * - Otherwise favors maps played frequently with above-average results.
 */
function getPickHabitScore(pool: TeamMapPool | undefined, mapName: string): number {
  if (!pool) return 0;
  const rec = pool.maps?.[mapName];
  if (!rec || rec.played <= 0) return 0;

  if (pool.totalVetoes > 0 && rec.firstPicks > 0) {
    const pickRate = rec.firstPicks / pool.totalVetoes;
    const confidence = pool.totalVetoes / (pool.totalVetoes + 4);
    return pickRate * confidence * 75;
  }

  if (pool.totalMaps >= 8) {
    const share = rec.played / pool.totalMaps;
    if (share > EXPECTED_SHARE) {
      const preference = clamp((share - EXPECTED_SHARE) / EXPECTED_SHARE, 0, 1.5);
      const confidence = pool.totalMaps / (pool.totalMaps + 10);
      return preference * confidence * 45;
    }
  }

  return 0;
}

function heterogeneousSeriesProb(mapProbs: number[], format: MatchFormat): number {
  if (format === 'BO1') return mapProbs[0] ?? 0.5;

  if (format === 'BO3' && mapProbs.length >= 3) {
    const [p1, p2, p3] = mapProbs;
    return p1 * p2 + p1 * (1 - p2) * p3 + (1 - p1) * p2 * p3;
  }

  const n = mapProbs.length;
  const needed = Math.floor(n / 2) + 1;
  let dp = new Float64Array(n + 1);
  dp[0] = 1;

  for (let i = 0; i < n; i += 1) {
    const p = mapProbs[i];
    const next = new Float64Array(n + 1);
    for (let w = 0; w <= i; w += 1) {
      next[w] += dp[w] * (1 - p);
      next[w + 1] += dp[w] * p;
    }
    dp = next;
  }

  let total = 0;
  for (let w = needed; w <= n; w += 1) {
    total += dp[w];
  }
  return clamp(total, 0.01, 0.99);
}

export function predictVetoAndWinProb(
  teamAId: string,
  teamBId: string,
  ratingA: number,
  ratingB: number,
  format: MatchFormat,
  mapPools: MapPoolDataset | null | undefined,
  higherSeedIsA = true,
): VetoPrediction {
  const poolA = mapPools?.teams?.[teamAId];
  const poolB = mapPools?.teams?.[teamBId];

  if (!mapPools || ((!poolA || poolA.totalMaps === 0) && (!poolB || poolB.totalMaps === 0))) {
    const p = eloToProb(ratingA - ratingB);
    const seriesProb =
      format === 'BO1'
        ? p
        : format === 'BO3'
          ? p * p * (3 - 2 * p)
          : p * p * p * (10 - 15 * p + 6 * p * p);
    return {
      winProbA: seriesProb,
      maps: [],
      mapWinProbsA: [],
      usedVeto: false,
    };
  }

  const activePool =
    mapPools.activeMapPool?.length === 7
      ? mapPools.activeMapPool
      : [...DEFAULT_ACTIVE_MAP_POOL];

  const edgeAOverB = new Map<string, number>();
  for (const mapName of activePool) {
    const edgeA = getTeamMapEdgeElo(poolA, mapName);
    const edgeB = getTeamMapEdgeElo(poolB, mapName);
    edgeAOverB.set(mapName, edgeA - edgeB);
  }

  const remaining = [...activePool];
  const picked: string[] = [];

  const banFor = (isTeamA: boolean) => {
    if (remaining.length <= 1) return;
    let bestIdx = 0;
    let worstUtility = Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const m = remaining[i];
      const rel = edgeAOverB.get(m) ?? 0;
      const teamEdge = isTeamA ? rel : -rel;
      const habitPenalty = getBanHabitScore(isTeamA ? poolA : poolB, m);
      const utility = teamEdge - habitPenalty;
      if (utility < worstUtility) {
        worstUtility = utility;
        bestIdx = i;
      }
    }
    remaining.splice(bestIdx, 1);
  };

  const pickFor = (isTeamA: boolean) => {
    if (remaining.length === 0) return;
    let bestIdx = 0;
    let bestUtility = -Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const m = remaining[i];
      const rel = edgeAOverB.get(m) ?? 0;
      const teamEdge = isTeamA ? rel : -rel;
      const habitBonus = getPickHabitScore(isTeamA ? poolA : poolB, m);
      const utility = teamEdge + habitBonus;
      if (utility > bestUtility) {
        bestUtility = utility;
        bestIdx = i;
      }
    }
    const [chosen] = remaining.splice(bestIdx, 1);
    if (chosen) picked.push(chosen);
  };

  const hi = higherSeedIsA;
  const lo = !higherSeedIsA;

  if (format === 'BO1') {
    banFor(hi);
    banFor(hi);
    banFor(lo);
    banFor(lo);
    banFor(lo);
    banFor(hi);
    if (remaining[0]) picked.push(remaining[0]);
  } else if (format === 'BO3') {
    banFor(hi);
    banFor(lo);
    pickFor(hi);
    pickFor(lo);
    banFor(lo);
    banFor(hi);
    if (remaining[0]) picked.push(remaining[0]);
  } else {
    banFor(hi);
    banFor(lo);
    pickFor(hi);
    pickFor(lo);
    pickFor(hi);
    pickFor(lo);
    if (remaining[0]) picked.push(remaining[0]);
  }

  const baseDiff = ratingA - ratingB;
  const mapWinProbsA = picked.map((mapName) => {
    const mapEdge = edgeAOverB.get(mapName) ?? 0;
    return eloToProb(baseDiff + mapEdge);
  });

  return {
    winProbA: heterogeneousSeriesProb(mapWinProbsA, format),
    maps: picked,
    mapWinProbsA,
    usedVeto: true,
  };
}