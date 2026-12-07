import type {
  MapPoolDataset,
  MatchFormat,
  ModelMode,
  StageId,
  Team,
  TournamentData,
  TournamentMatch,
} from '../types/tournament';
import { predictVetoAndWinProb, type VetoPrediction } from './veto';

export interface TeamRating {
  teamId: string;
  baseRating: number;
  preMajorFormElo: number;
  majorMomentumElo: number;
  liveRating: number;
  activeRating: number;
  formDelta: number;
  warmupBonus: number;
  matchesPlayed: number;
}

const STAGE_ORDER: readonly StageId[] = ['stage1', 'stage2', 'stage3', 'playoffs'];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getFormatWeight(format: MatchFormat): number {
  if (format === 'BO1') return 0.5;
  if (format === 'BO5') return 1.2;
  return 1.0;
}

function getDominanceMultiplier(match: TournamentMatch): number {
  if (match.mapScores && match.mapScores.length > 0) {
    let totalDiff = 0;
    for (const map of match.mapScores) {
      totalDiff += Math.abs(map.scoreA - map.scoreB);
    }
    const avgDiff = totalDiff / match.mapScores.length;
    return clamp(1 + (avgDiff - 4) * 0.04, 0.9, 1.35);
  }

  if (match.scoreA !== null && match.scoreB !== null) {
    const diff = Math.abs(match.scoreA - match.scoreB);
    if (match.format === 'BO3') {
      return diff >= 2 ? 1.18 : 0.96;
    }
    if (match.format === 'BO5') {
      if (diff >= 3) return 1.25;
      if (diff === 2) return 1.1;
      return 0.96;
    }
  }

  return 1.0;
}

function getWarmupBonus(team: Team, targetStageId: StageId): number {
  if (targetStageId === 'stage2' && team.entryStage === 'stage1') {
    return 12;
  }
  if (targetStageId === 'stage3') {
    if (team.entryStage === 'stage1') return 16;
    if (team.entryStage === 'stage2') return 12;
  }
  return 0;
}

export function expectedMapWinProb(ratingA: number, ratingB: number): number {
  const raw = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return clamp(raw, 0.05, 0.95);
}

export function matchWinProbability(
  ratingA: number,
  ratingB: number,
  format: MatchFormat,
): number {
  const p = expectedMapWinProb(ratingA, ratingB);
  if (format === 'BO1') return p;
  if (format === 'BO3') {
    return p * p * (3 - 2 * p);
  }
  return p * p * p * (10 - 15 * p + 6 * p * p);
}

/**
 * Unified matchup win-probability entry point shared by the Monte Carlo worker
 * and UI match cards so displayed odds always match simulated odds.
 */
export function seriesWinProbability(
  teamAId: string | null,
  teamBId: string | null,
  ratingA: number,
  ratingB: number,
  format: MatchFormat,
  mode: ModelMode,
  mapPools?: MapPoolDataset | null,
  higherSeedIsA = true,
): VetoPrediction {
  if (mode === 'pre-major' || !teamAId || !teamBId || !mapPools) {
    return {
      winProbA: matchWinProbability(ratingA, ratingB, format),
      maps: [],
      mapWinProbsA: [],
      usedVeto: false,
    };
  }

  return predictVetoAndWinProb(
    teamAId,
    teamBId,
    ratingA,
    ratingB,
    format,
    mapPools,
    higherSeedIsA,
  );
}

export function computeTeamRatings(
  tournament: TournamentData,
  mode: ModelMode,
  targetStageId: StageId = 'playoffs',
): Record<string, TeamRating> {
  const ratings: Record<string, TeamRating> = {};

  for (const team of Object.values(tournament.teams)) {
    const base = team.preMajorVrs + (team.rosterPenaltyElo ?? 0);
    const form60 = mode === 'live' ? (team.preMajorFormElo ?? 0) : 0;

    ratings[team.id] = {
      teamId: team.id,
      baseRating: base,
      preMajorFormElo: form60,
      majorMomentumElo: 0,
      liveRating: base + form60,
      activeRating: base + form60,
      formDelta: Math.round(form60),
      warmupBonus: 0,
      matchesPlayed: 0,
    };
  }

  if (mode === 'pre-major') {
    return ratings;
  }

  const maxStageIdx = STAGE_ORDER.indexOf(targetStageId);
  const stagesToProcess = STAGE_ORDER.slice(0, maxStageIdx + 1);

  for (const stageId of stagesToProcess) {
    const stage = tournament.stages[stageId];
    if (!stage) continue;

    const completedMatches = stage.matches
      .filter((m) => m.locked && m.winnerId && m.teamAId && m.teamBId)
      .slice()
      .sort((a, b) => a.round - b.round);

    for (const match of completedMatches) {
      const rA = ratings[match.teamAId!];
      const rB = ratings[match.teamBId!];
      if (!rA || !rB) continue;

      const expectedA = expectedMapWinProb(rA.liveRating, rB.liveRating);
      const actualA = match.winnerId === match.teamAId ? 1 : 0;
      const k = 42 * getFormatWeight(match.format) * getDominanceMultiplier(match);
      const shift = k * (actualA - expectedA);

      rA.liveRating += shift;
      rB.liveRating -= shift;
      rA.majorMomentumElo += shift;
      rB.majorMomentumElo -= shift;
      rA.matchesPlayed += 1;
      rB.matchesPlayed += 1;
    }
  }

  for (const team of Object.values(tournament.teams)) {
    const entry = ratings[team.id];
    const warmup = getWarmupBonus(team, targetStageId);
    entry.warmupBonus = warmup;
    entry.majorMomentumElo = Math.round(entry.majorMomentumElo);
    entry.formDelta = Math.round(entry.liveRating - entry.baseRating);
    entry.activeRating = entry.liveRating + warmup;
  }

  return ratings;
}