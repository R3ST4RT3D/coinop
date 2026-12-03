import { resolveEngineConfig, type EngineConfig, type PartialEngineConfig } from './config';
import type {
  MapName,
  MatchFormat,
  StageFormatConfig,
  SwissMatch,
  SwissState,
  TeamProfile,
} from './types';
import {
  applyRoundResults,
  createInitialSwissState,
  generateRoundMatches,
} from './swiss';
import {
  eloWinProbability,
  exactSeriesWinProbability,
  getEffectiveMapRating,
  simulateVeto,
} from './veto';

export const OUTCOME_ZERO_THREE = 0;
export const OUTCOME_ELIMINATED = 1; // 1-3 or 2-3
export const OUTCOME_ADVANCE = 2;    // 3-1 or 3-2 (scores in Advance slot)
export const OUTCOME_THREE_ZERO = 3;

export interface TeamSwissOdds {
  teamId: string;
  threeZero: number;
  advance: number;
  qualify: number;
  eliminated: number;
  zeroThree: number;
  expectedWins: number;
}

export interface SwissMonteCarloResult {
  numSims: number;
  model: 'market' | 'fundamental';
  teamIds: string[];
  teamIndexById: Record<string, number>;
  outcomes: Uint8Array;
  metInTwoZero: Int32Array;
  metInZeroTwo: Int32Array;
  teamOdds: Record<string, TeamSwissOdds>;
}

export interface SwissMonteCarloOptions {
  numSims?: number;
  model?: 'market' | 'fundamental';
  formShockStdDev?: number;
  seed?: number;
  initialState?: SwissState;
  lockedCurrentRoundWinners?: Record<string, string>;
  config?: PartialEngineConfig;
}

export function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleStandardNormal(rng: () => number): number {
  let u1 = rng();
  const u2 = rng();
  if (u1 < 1e-12) u1 = 1e-12;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

interface PrecomputedMatchup {
  baseProb: number;
  mapDiffs: number[];
}

function precomputeMatchups(
  teams: readonly TeamProfile[],
  mapPool: readonly MapName[],
  model: 'market' | 'fundamental',
  formats: readonly MatchFormat[],
  cfg: EngineConfig,
): Record<MatchFormat, PrecomputedMatchup[]> {
  const n = teams.length;
  const tables = {} as Record<MatchFormat, PrecomputedMatchup[]>;

  for (const format of formats) {
    const table = new Array<PrecomputedMatchup>(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const veto = simulateVeto(teams[i], teams[j], mapPool, format, {
          model,
          config: cfg,
        });
        const mapDiffs = veto.playedMaps.map(
          (m) =>
            getEffectiveMapRating(teams[i], m, model, 0, cfg) -
            getEffectiveMapRating(teams[j], m, model, 0, cfg),
        );
        table[i * n + j] = {
          baseProb: veto.seriesWinProbForHigherSeed,
          mapDiffs,
        };
      }
    }
    tables[format] = table;
  }

  return tables;
}

function lookupLockedWinner(
  locked: Record<string, string> | undefined,
  teamAId: string,
  teamBId: string,
): string | undefined {
  if (!locked) return undefined;
  return locked[`${teamAId}::${teamBId}`] ?? locked[`${teamBId}::${teamAId}`];
}

export function runSwissMonteCarlo(
  teams: readonly TeamProfile[],
  mapPool: readonly MapName[],
  formatConfig: StageFormatConfig,
  options?: SwissMonteCarloOptions,
): SwissMonteCarloResult {
  if (teams.length !== 16) {
    throw new Error(`Swiss Monte Carlo requires exactly 16 teams, got ${teams.length}`);
  }

  const cfg = resolveEngineConfig(options?.config);
  const numSims = options?.numSims ?? 5000;
  const model = options?.model ?? 'fundamental';
  const formShockStdDev = options?.formShockStdDev ?? 0;
  const rng = createPrng(options?.seed ?? 20261203);
  const startState = options?.initialState ?? createInitialSwissState(teams);
  const locked = options?.lockedCurrentRoundWinners;

  const teamIds = teams.map((t) => t.id);
  const teamIndexById: Record<string, number> = {};
  for (let i = 0; i < 16; i++) {
    teamIndexById[teamIds[i]] = i;
  }

  const usedFormats = Array.from(new Set(Object.values(formatConfig)));
  const matchupTables = precomputeMatchups(teams, mapPool, model, usedFormats, cfg);

  const outcomes = new Uint8Array(numSims * 16);
  const metInTwoZero = new Int32Array(16 * 16);
  const metInZeroTwo = new Int32Array(16 * 16);

  const count30 = new Int32Array(16);
  const countAdv = new Int32Array(16);
  const countElim = new Int32Array(16);
  const count03 = new Int32Array(16);
  const totalWins = new Float64Array(16);

  const shocks = new Float64Array(16);
  const baseRound = startState.round;
  const firstRoundMatches = baseRound <= 5 ? generateRoundMatches(startState, formatConfig) : [];

  for (let sim = 0; sim < numSims; sim++) {
    if (formShockStdDev > 0) {
      for (let i = 0; i < 16; i++) {
        shocks[i] = sampleStandardNormal(rng) * formShockStdDev;
      }
    }

    let simState = startState;

    while (simState.round <= 5) {
      const matches =
        simState.round === baseRound
          ? firstRoundMatches
          : generateRoundMatches(simState, formatConfig);

      const completed: SwissMatch[] = new Array(matches.length);

      for (let mIdx = 0; mIdx < matches.length; mIdx++) {
        const match = matches[mIdx];
        const idxA = teamIndexById[match.teamAId];
        const idxB = teamIndexById[match.teamBId];

        if (match.pool === '2-0') {
          metInTwoZero[idxA * 16 + idxB]++;
          metInTwoZero[idxB * 16 + idxA]++;
        } else if (match.pool === '0-2') {
          metInZeroTwo[idxA * 16 + idxB]++;
          metInZeroTwo[idxB * 16 + idxA]++;
        }

        let winnerId =
          simState.round === baseRound
            ? lookupLockedWinner(locked, match.teamAId, match.teamBId)
            : undefined;

        if (winnerId === undefined) {
          const pre = matchupTables[match.format][idxA * 16 + idxB];
          let pA = pre.baseProb;

          if (formShockStdDev > 0) {
            const shockDelta = shocks[idxA] - shocks[idxB];
            if (pre.mapDiffs.length === 1) {
              pA = eloWinProbability(pre.mapDiffs[0] + shockDelta, 0, cfg.eloScale);
            } else {
              const mapProbs = pre.mapDiffs.map((d) =>
                eloWinProbability(d + shockDelta, 0, cfg.eloScale),
              );
              pA = exactSeriesWinProbability(mapProbs);
            }
          }

          winnerId = rng() < pA ? match.teamAId : match.teamBId;
        }

        completed[mIdx] = { ...match, winnerId };
      }

      simState = applyRoundResults(simState, completed);
    }

    const rowOffset = sim * 16;
    for (let i = 0; i < 16; i++) {
      const t = simState.teams[teamIds[i]];
      totalWins[i] += t.wins;

      if (t.wins === 3 && t.losses === 0) {
        outcomes[rowOffset + i] = OUTCOME_THREE_ZERO;
        count30[i]++;
      } else if (t.wins === 3) {
        outcomes[rowOffset + i] = OUTCOME_ADVANCE;
        countAdv[i]++;
      } else if (t.losses === 3 && t.wins === 0) {
        outcomes[rowOffset + i] = OUTCOME_ZERO_THREE;
        count03[i]++;
      } else {
        outcomes[rowOffset + i] = OUTCOME_ELIMINATED;
        countElim[i]++;
      }
    }
  }

  const teamOdds: Record<string, TeamSwissOdds> = {};
  for (let i = 0; i < 16; i++) {
    const id = teamIds[i];
    const p30 = count30[i] / numSims;
    const pAdv = countAdv[i] / numSims;
    teamOdds[id] = {
      teamId: id,
      threeZero: p30,
      advance: pAdv,
      qualify: p30 + pAdv,
      eliminated: countElim[i] / numSims,
      zeroThree: count03[i] / numSims,
      expectedWins: totalWins[i] / numSims,
    };
  }

  return {
    numSims,
    model,
    teamIds,
    teamIndexById,
    outcomes,
    metInTwoZero,
    metInZeroTwo,
    teamOdds,
  };
}