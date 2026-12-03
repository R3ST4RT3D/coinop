import type { MapName, MatchFormat, TeamProfile } from './types';
import { simulateVeto } from './veto';

export type PlayoffMatchId = 'QF1' | 'QF2' | 'QF3' | 'QF4' | 'SF1' | 'SF2' | 'GF';

export interface PlayoffOutcome {
  mask: number;
  prob: number;
  qfWinners: [string, string, string, string];
  sfWinners: [string, string];
  champion: string;
}

export interface TeamPlayoffOdds {
  teamId: string;
  seed: number;
  makeSemis: number;
  makeFinal: number;
  winMajor: number;
}

export interface PlayoffPickEmCard {
  qfWinners: [string, string, string, string];
  sfWinners: [string, string];
  champion: string;
}

export interface PlayoffPickEmEvaluation {
  card: PlayoffPickEmCard;
  qfPassProb: number;          // P(>= 2 correct QF winners)
  sfPassProb: number;          // P(>= 1 correct SF winner)
  champPassProb: number;       // P(correct Major Champion)
  diamondSweepProb: number;    // P(all 3 playoff coin challenges pass)
  expectedChallengesPassed: number;
}

export interface PlayoffSimulationResult {
  seededTeamIds: string[];
  teamOdds: Record<string, TeamPlayoffOdds>;
  outcomes: PlayoffOutcome[];
  optimalPickEm: PlayoffPickEmEvaluation;
}

export interface SolvePlayoffsOptions {
  model?: 'market' | 'fundamental';
  grandFinalFormat?: MatchFormat; // Major playoffs use BO3 QFs/SFs and BO5 (or BO3) GF
  lockedWinners?: Partial<Record<PlayoffMatchId, string>>;
}

/**
 * Exact 128-state (2^7) Valve Major Playoff bracket solver.
 * Seed order must be length 8: [Seed 1 .. Seed 8].
 * Bracket layout:
 *   Top half:    QF1 (1v8) vs QF2 (4v5) -> SF1
 *   Bottom half: QF3 (2v7) vs QF4 (3v6) -> SF2
 *   Grand Final: SF1 vs SF2 -> GF
 */
export function solvePlayoffs(
  seededTeams: readonly TeamProfile[],
  mapPool: readonly MapName[],
  options?: SolvePlayoffsOptions,
): PlayoffSimulationResult {
  if (seededTeams.length !== 8) {
    throw new Error(`Major playoffs require exactly 8 seeded teams, got ${seededTeams.length}`);
  }

  const model = options?.model ?? 'fundamental';
  const grandFinalFormat = options?.grandFinalFormat ?? 'bo5';
  const locked = options?.lockedWinners ?? {};

  // Cache pairwise win probabilities P(teamIdxA beats teamIdxB | format)
  const probCache = new Map<string, number>();
  const getWinProb = (idxA: number, idxB: number, format: MatchFormat): number => {
    const key = `${idxA}:${idxB}:${format}`;
    const cached = probCache.get(key);
    if (cached !== undefined) return cached;

    // Lower bracket index is the higher seed for Valve veto priority
    const higherIdx = idxA < idxB ? idxA : idxB;
    const lowerIdx = idxA < idxB ? idxB : idxA;
    const veto = simulateVeto(
      seededTeams[higherIdx],
      seededTeams[lowerIdx],
      mapPool,
      format,
      { model },
    );
    const pHigher = veto.seriesWinProbForHigherSeed;
    const pA = idxA === higherIdx ? pHigher : 1 - pHigher;

    probCache.set(key, pA);
    probCache.set(`${idxB}:${idxA}:${format}`, 1 - pA);
    return pA;
  };

  const resolveMatch = (
    matchId: PlayoffMatchId,
    idxA: number,
    idxB: number,
    bit: number,
    format: MatchFormat,
  ): { winnerIdx: number; factor: number } => {
    const winnerIdx = bit === 0 ? idxA : idxB;
    const lockedId = locked[matchId];

    if (lockedId !== undefined) {
      return {
        winnerIdx,
        factor: seededTeams[winnerIdx].id === lockedId ? 1 : 0,
      };
    }

    const pA = getWinProb(idxA, idxB, format);
    return {
      winnerIdx,
      factor: bit === 0 ? pA : 1 - pA,
    };
  };

  const outcomes: PlayoffOutcome[] = [];
  const makeSemis = new Float64Array(8);
  const makeFinal = new Float64Array(8);
  const winMajor = new Float64Array(8);
  let totalProb = 0;

  for (let mask = 0; mask < 128; mask++) {
    let prob = 1;

    const qf1 = resolveMatch('QF1', 0, 7, (mask >> 0) & 1, 'bo3');
    prob *= qf1.factor;
    if (prob === 0) continue;

    const qf2 = resolveMatch('QF2', 3, 4, (mask >> 1) & 1, 'bo3');
    prob *= qf2.factor;
    if (prob === 0) continue;

    const qf3 = resolveMatch('QF3', 1, 6, (mask >> 2) & 1, 'bo3');
    prob *= qf3.factor;
    if (prob === 0) continue;

    const qf4 = resolveMatch('QF4', 2, 5, (mask >> 3) & 1, 'bo3');
    prob *= qf4.factor;
    if (prob === 0) continue;

    const sf1 = resolveMatch('SF1', qf1.winnerIdx, qf2.winnerIdx, (mask >> 4) & 1, 'bo3');
    prob *= sf1.factor;
    if (prob === 0) continue;

    const sf2 = resolveMatch('SF2', qf3.winnerIdx, qf4.winnerIdx, (mask >> 5) & 1, 'bo3');
    prob *= sf2.factor;
    if (prob === 0) continue;

    const gf = resolveMatch('GF', sf1.winnerIdx, sf2.winnerIdx, (mask >> 6) & 1, grandFinalFormat);
    prob *= gf.factor;
    if (prob === 0) continue;

    totalProb += prob;
    makeSemis[qf1.winnerIdx] += prob;
    makeSemis[qf2.winnerIdx] += prob;
    makeSemis[qf3.winnerIdx] += prob;
    makeSemis[qf4.winnerIdx] += prob;
    makeFinal[sf1.winnerIdx] += prob;
    makeFinal[sf2.winnerIdx] += prob;
    winMajor[gf.winnerIdx] += prob;

    outcomes.push({
      mask,
      prob,
      qfWinners: [
        seededTeams[qf1.winnerIdx].id,
        seededTeams[qf2.winnerIdx].id,
        seededTeams[qf3.winnerIdx].id,
        seededTeams[qf4.winnerIdx].id,
      ],
      sfWinners: [seededTeams[sf1.winnerIdx].id, seededTeams[sf2.winnerIdx].id],
      champion: seededTeams[gf.winnerIdx].id,
    });
  }

  if (totalProb === 0) {
    throw new Error('Invalid lockedWinners: no valid playoff bracket matches the locked results');
  }

  const teamOdds: Record<string, TeamPlayoffOdds> = {};
  for (let i = 0; i < 8; i++) {
    const team = seededTeams[i];
    teamOdds[team.id] = {
      teamId: team.id,
      seed: i + 1,
      makeSemis: makeSemis[i],
      makeFinal: makeFinal[i],
      winMajor: winMajor[i],
    };
  }

  const optimalPickEm = optimizePlayoffPickEm(outcomes);

  return {
    seededTeamIds: seededTeams.map((t) => t.id),
    teamOdds,
    outcomes,
    optimalPickEm,
  };
}

/**
 * Evaluates a Playoff Pick'Em card against exact 128-state outcomes.
 */
export function evaluatePlayoffPickEm(
  card: PlayoffPickEmCard,
  outcomes: readonly PlayoffOutcome[],
): PlayoffPickEmEvaluation {
  let qfPassProb = 0;
  let sfPassProb = 0;
  let champPassProb = 0;
  let diamondSweepProb = 0;

  for (const out of outcomes) {
    let qfHits = 0;
    for (let i = 0; i < 4; i++) {
      if (card.qfWinners[i] === out.qfWinners[i]) qfHits++;
    }

    let sfHits = 0;
    for (let i = 0; i < 2; i++) {
      if (card.sfWinners[i] === out.sfWinners[i]) sfHits++;
    }

    const qfOk = qfHits >= 2;
    const sfOk = sfHits >= 1;
    const champOk = card.champion === out.champion;

    if (qfOk) qfPassProb += out.prob;
    if (sfOk) sfPassProb += out.prob;
    if (champOk) champPassProb += out.prob;
    if (qfOk && sfOk && champOk) diamondSweepProb += out.prob;
  }

  return {
    card,
    qfPassProb,
    sfPassProb,
    champPassProb,
    diamondSweepProb,
    expectedChallengesPassed: qfPassProb + sfPassProb + champPassProb,
  };
}

/**
 * Finds the exact optimal valid Playoff Pick'Em card across all reachable
 * bracket outcomes by maximizing Diamond sweep probability (tie-breaking on
 * expected playoff challenges passed).
 */
export function optimizePlayoffPickEm(
  outcomes: readonly PlayoffOutcome[],
): PlayoffPickEmEvaluation {
  let best: PlayoffPickEmEvaluation | null = null;

  for (const candidate of outcomes) {
    const card: PlayoffPickEmCard = {
      qfWinners: [...candidate.qfWinners] as [string, string, string, string],
      sfWinners: [...candidate.sfWinners] as [string, string],
      champion: candidate.champion,
    };
    const evalResult = evaluatePlayoffPickEm(card, outcomes);

    if (
      best === null ||
      evalResult.diamondSweepProb > best.diamondSweepProb + 1e-12 ||
      (Math.abs(evalResult.diamondSweepProb - best.diamondSweepProb) <= 1e-12 &&
        evalResult.expectedChallengesPassed > best.expectedChallengesPassed)
    ) {
      best = evalResult;
    }
  }

  if (best === null) {
    throw new Error('Cannot optimize Playoff Pick\'Em with zero outcomes');
  }
  return best;
}