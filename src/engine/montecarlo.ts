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
    advance: number;     // 3-1 or 3-2
    qualify: number;     // 3-0 + 3-1 + 3-2
    eliminated: number;  // 1-3 or 2-3
    zeroThree: number;
    expectedWins: number;
  }
  
  export interface SwissMonteCarloResult {
    numSims: number;
    model: 'market' | 'fundamental';
    teamIds: string[];
    teamIndexById: Record<string, number>;
    /**
     * Compact outcome matrix of length numSims * 16:
     * outcomes[sim * 16 + teamIdx] in {0=0-3, 1=1-3/2-3, 2=3-1/3-2, 3=3-0}.
     */
    outcomes: Uint8Array;
    /** Flattened 16x16 count of sims where i and j collided in the 2-0 pool */
    metInTwoZero: Int32Array;
    /** Flattened 16x16 count of sims where i and j collided in the 0-2 pool */
    metInZeroTwo: Int32Array;
    teamOdds: Record<string, TeamSwissOdds>;
  }
  
  export interface SwissMonteCarloOptions {
    numSims?: number;
    model?: 'market' | 'fundamental';
    /**
     * Correlated stage form shock std-dev in Elo points (e.g. 25–35 models hot/cold
     * LAN streaks across the whole stage; 0 = pure static ratings).
     */
    formShockStdDev?: number;
    seed?: number;
    /** Optional mid-stage starting state for live Major tracking */
    initialState?: SwissState;
    /**
     * Optional locked winners for matches in `initialState.round` (live partial
     * rounds or counterfactual "Who to Root For" branches).
     * Key format: `${teamAId}::${teamBId}` -> winnerId.
     */
    lockedCurrentRoundWinners?: Record<string, string>;
  }
  
  /**
   * Deterministic Mulberry32 PRNG for reproducible Monte Carlo runs and tests.
   */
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
    mapDiffs: number[]; // Effective map rating diff (teamA - teamB) on played maps
  }
  
  function precomputeMatchups(
    teams: readonly TeamProfile[],
    mapPool: readonly MapName[],
    model: 'market' | 'fundamental',
    formats: readonly MatchFormat[],
  ): Record<MatchFormat, PrecomputedMatchup[]> {
    const n = teams.length;
    const tables = {} as Record<MatchFormat, PrecomputedMatchup[]>;
  
    for (const format of formats) {
      const table = new Array<PrecomputedMatchup>(n * n);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const veto = simulateVeto(teams[i], teams[j], mapPool, format, { model });
          const mapDiffs = veto.playedMaps.map(
            (m) =>
              getEffectiveMapRating(teams[i], m, model) -
              getEffectiveMapRating(teams[j], m, model),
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
  
  /**
   * Runs N correlated Valve Swiss simulations starting from Round 1 or any live
   * mid-stage SwissState, storing compact outcome matrices for Pick'Em optimization.
   */
  export function runSwissMonteCarlo(
    teams: readonly TeamProfile[],
    mapPool: readonly MapName[],
    formatConfig: StageFormatConfig,
    options?: SwissMonteCarloOptions,
  ): SwissMonteCarloResult {
    if (teams.length !== 16) {
      throw new Error(`Swiss Monte Carlo requires exactly 16 teams, got ${teams.length}`);
    }
  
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
    const matchupTables = precomputeMatchups(teams, mapPool, model, usedFormats);
  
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
    // Pre-generate the immediate round's matches once since startState is fixed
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
                pA = eloWinProbability(pre.mapDiffs[0] + shockDelta, 0);
              } else {
                const mapProbs = pre.mapDiffs.map((d) => eloWinProbability(d + shockDelta, 0));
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