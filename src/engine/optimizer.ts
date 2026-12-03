import type {
    MapName,
    PickEmCard,
    StageFormatConfig,
    SwissState,
    TeamProfile,
  } from './types';
  import { generateRoundMatches } from './swiss';
  import {
    OUTCOME_ADVANCE,
    OUTCOME_THREE_ZERO,
    OUTCOME_ZERO_THREE,
    runSwissMonteCarlo,
    type SwissMonteCarloResult,
  } from './montecarlo';
  
  // Bucket IDs match outcome codes directly so hit(outcome, bucket) is bucket !== 1 && outcome === bucket
  const BUCKET_ZERO_THREE = OUTCOME_ZERO_THREE; // 0 (size 2)
  const BUCKET_BENCH = 1;                       // 1 (size 6, unpicked)
  const BUCKET_ADVANCE = OUTCOME_ADVANCE;       // 2 (size 6)
  const BUCKET_THREE_ZERO = OUTCOME_THREE_ZERO; // 3 (size 2)
  
  export interface PickEmEvaluation {
    card: PickEmCard;
    passRate: number;           // P(score >= 5)
    expectedScore: number;      // E[score] out of 10
    scoreDistribution: number[]; // Length 11: P(score = 0..10)
    slotHitRates: Record<string, number>;
  }
  
  export interface OptimizedPickEmResult {
    objective: 'passRate' | 'minimax';
    card: PickEmCard;
    primaryEval: PickEmEvaluation;
    secondaryEval?: PickEmEvaluation;
    minimaxPassRate?: number;
  }
  
  export interface PairCollisionInsight {
    slot: '3-0' | '0-3';
    teamAId: string;
    teamBId: string;
    directCurrentRoundMatch: boolean;
    probMeetInCriticalPool: number; // 2-0 pool for 3-0 picks, 0-2 pool for 0-3 picks
    probBothHit: number;
    probAtLeastOneHits: number;
    severity: 'critical' | 'warning' | 'ok';
    message: string;
  }
  
  export interface CannibalizationRisk {
    teamId: string;
    probThreeZero: number;
    probAdvance: number;
    message: string;
  }
  
  export interface CollisionReport {
    threeZeroPair: PairCollisionInsight;
    zeroThreePair: PairCollisionInsight;
    advanceCannibalizationRisks: CannibalizationRisk[];
  }
  
  export interface RootingMatchImpact {
    round: number;
    pool: string;
    teamAId: string;
    teamBId: string;
    passRateIfA: number;
    passRateIfB: number;
    swing: number;                // |passRateIfA - passRateIfB|
    rootForTeamId: string | null; // null if swing < 0.5%
  }
  
  function cardToBuckets(card: PickEmCard, teamIndexById: Record<string, number>): Uint8Array {
    const buckets = new Uint8Array(16).fill(BUCKET_BENCH);
    const seen = new Set<string>();
  
    const assign = (ids: readonly string[], bucket: number) => {
      for (const id of ids) {
        const idx = teamIndexById[id];
        if (idx === undefined) {
          throw new Error(`Unknown team ID in Pick'Em card: ${id}`);
        }
        if (seen.has(id)) {
          throw new Error(`Duplicate team ID in Pick'Em card: ${id}`);
        }
        seen.add(id);
        buckets[idx] = bucket;
      }
    };
  
    assign(card.threeZero, BUCKET_THREE_ZERO);
    assign(card.advance, BUCKET_ADVANCE);
    assign(card.zeroThree, BUCKET_ZERO_THREE);
    return buckets;
  }
  
  function bucketsToCard(buckets: Uint8Array, mc: SwissMonteCarloResult): PickEmCard {
    const threeZero: string[] = [];
    const advance: string[] = [];
    const zeroThree: string[] = [];
  
    for (let i = 0; i < 16; i++) {
      const id = mc.teamIds[i];
      if (buckets[i] === BUCKET_THREE_ZERO) threeZero.push(id);
      else if (buckets[i] === BUCKET_ADVANCE) advance.push(id);
      else if (buckets[i] === BUCKET_ZERO_THREE) zeroThree.push(id);
    }
  
    threeZero.sort((a, b) => mc.teamOdds[b].threeZero - mc.teamOdds[a].threeZero);
    advance.sort((a, b) => mc.teamOdds[b].advance - mc.teamOdds[a].advance);
    zeroThree.sort((a, b) => mc.teamOdds[b].zeroThree - mc.teamOdds[a].zeroThree);
  
    return {
      threeZero: [threeZero[0], threeZero[1]],
      advance: [advance[0], advance[1], advance[2], advance[3], advance[4], advance[5]],
      zeroThree: [zeroThree[0], zeroThree[1]],
    };
  }
  
  /**
   * Evaluates a 10-slot CS2 Pick'Em card directly against a correlated Monte Carlo
   * outcome matrix using Valve's exact scoring rules (3-0 scores ONLY in 3-0,
   * 3-1/3-2 scores ONLY in Advance, 0-3 scores ONLY in 0-3; Pass = 5+ correct).
   */
  export function evaluatePickEmCard(
    card: PickEmCard,
    mc: SwissMonteCarloResult,
  ): PickEmEvaluation {
    const buckets = cardToBuckets(card, mc.teamIndexById);
    const distCounts = new Int32Array(11);
    const slotHits = new Int32Array(16);
    let passCount = 0;
    let totalScore = 0;
  
    const { outcomes, numSims } = mc;
    for (let sim = 0; sim < numSims; sim++) {
      const row = sim * 16;
      let score = 0;
      for (let i = 0; i < 16; i++) {
        const b = buckets[i];
        if (b !== BUCKET_BENCH && outcomes[row + i] === b) {
          score++;
          slotHits[i]++;
        }
      }
      distCounts[score]++;
      totalScore += score;
      if (score >= 5) passCount++;
    }
  
    const slotHitRates: Record<string, number> = {};
    for (let i = 0; i < 16; i++) {
      if (buckets[i] !== BUCKET_BENCH) {
        slotHitRates[mc.teamIds[i]] = slotHits[i] / numSims;
      }
    }
  
    return {
      card,
      passRate: passCount / numSims,
      expectedScore: totalScore / numSims,
      scoreDistribution: Array.from(distCounts, (c) => c / numSims),
      slotHitRates,
    };
  }
  
  function buildInitialSeeds(mc: SwissMonteCarloResult): Uint8Array[] {
    const indices = Array.from({ length: 16 }, (_, i) => i);
    const by30 = [...indices].sort(
      (a, b) => mc.teamOdds[mc.teamIds[b]].threeZero - mc.teamOdds[mc.teamIds[a]].threeZero,
    );
    const byAdv = [...indices].sort(
      (a, b) => mc.teamOdds[mc.teamIds[b]].advance - mc.teamOdds[mc.teamIds[a]].advance,
    );
    const by03 = [...indices].sort(
      (a, b) => mc.teamOdds[mc.teamIds[b]].zeroThree - mc.teamOdds[mc.teamIds[a]].zeroThree,
    );
  
    const makeSeed = (pickOrder: 'standard' | 'advanceFirst' | 'splitTop30'): Uint8Array => {
      const b = new Uint8Array(16).fill(BUCKET_BENCH);
      const used = new Set<number>();
  
      const take = (sorted: number[], count: number, bucket: number) => {
        let picked = 0;
        for (const idx of sorted) {
          if (used.has(idx)) continue;
          b[idx] = bucket;
          used.add(idx);
          picked++;
          if (picked === count) break;
        }
      };
  
      if (pickOrder === 'standard') {
        take(by30, 2, BUCKET_THREE_ZERO);
        take(by03, 2, BUCKET_ZERO_THREE);
        take(byAdv, 6, BUCKET_ADVANCE);
      } else if (pickOrder === 'advanceFirst') {
        take(byAdv, 6, BUCKET_ADVANCE);
        take(by30, 2, BUCKET_THREE_ZERO);
        take(by03, 2, BUCKET_ZERO_THREE);
      } else {
        // Put #1 and #3 in 3-0 to seed an alternate basin when #1 and #2 collide in 2-0
        b[by30[0]] = BUCKET_THREE_ZERO;
        b[by30[2]] = BUCKET_THREE_ZERO;
        used.add(by30[0]);
        used.add(by30[2]);
        take(by03, 2, BUCKET_ZERO_THREE);
        take(byAdv, 6, BUCKET_ADVANCE);
      }
  
      return b;
    };
  
    return [makeSeed('standard'), makeSeed('advanceFirst'), makeSeed('splitTop30')];
  }
  
  function computeSimScores(buckets: Uint8Array, mc: SwissMonteCarloResult): Uint8Array {
    const scores = new Uint8Array(mc.numSims);
    const { outcomes, numSims } = mc;
    for (let sim = 0; sim < numSims; sim++) {
      const row = sim * 16;
      let s = 0;
      for (let i = 0; i < 16; i++) {
        const b = buckets[i];
        if (b !== BUCKET_BENCH && outcomes[row + i] === b) s++;
      }
      scores[sim] = s;
    }
    return scores;
  }
  
  function scoreAfterSwap(
    scores: Uint8Array,
    mc: SwissMonteCarloResult,
    idxA: number,
    oldBucketA: number,
    idxB: number,
    oldBucketB: number,
  ): { passRate: number; expectedScore: number } {
    const { outcomes, numSims } = mc;
    let passCount = 0;
    let total = 0;
  
    for (let sim = 0; sim < numSims; sim++) {
      const row = sim * 16;
      const outA = outcomes[row + idxA];
      const outB = outcomes[row + idxB];
  
      const oldHitA = oldBucketA !== BUCKET_BENCH && outA === oldBucketA ? 1 : 0;
      const newHitA = oldBucketB !== BUCKET_BENCH && outA === oldBucketB ? 1 : 0;
      const oldHitB = oldBucketB !== BUCKET_BENCH && outB === oldBucketB ? 1 : 0;
      const newHitB = oldBucketA !== BUCKET_BENCH && outB === oldBucketA ? 1 : 0;
  
      const newScore = scores[sim] - oldHitA + newHitA - oldHitB + newHitB;
      total += newScore;
      if (newScore >= 5) passCount++;
    }
  
    return { passRate: passCount / numSims, expectedScore: total / numSims };
  }
  
  function applySwapToScores(
    scores: Uint8Array,
    mc: SwissMonteCarloResult,
    idxA: number,
    oldBucketA: number,
    idxB: number,
    oldBucketB: number,
  ): void {
    const { outcomes, numSims } = mc;
    for (let sim = 0; sim < numSims; sim++) {
      const row = sim * 16;
      const outA = outcomes[row + idxA];
      const outB = outcomes[row + idxB];
  
      const oldHitA = oldBucketA !== BUCKET_BENCH && outA === oldBucketA ? 1 : 0;
      const newHitA = oldBucketB !== BUCKET_BENCH && outA === oldBucketB ? 1 : 0;
      const oldHitB = oldBucketB !== BUCKET_BENCH && outB === oldBucketB ? 1 : 0;
      const newHitB = oldBucketA !== BUCKET_BENCH && outB === oldBucketA ? 1 : 0;
  
      scores[sim] = scores[sim] - oldHitA + newHitA - oldHitB + newHitB;
    }
  }
  
  /**
   * Multi-start pairwise-swap optimizer over the correlated Swiss outcome matrix.
   * - 'passRate': maximizes P(score >= 5) on mcPrimary
   * - 'minimax':  maximizes min(P_primary(score >= 5), P_secondary(score >= 5))
   */
  export function optimizePickEmCard(
    mcPrimary: SwissMonteCarloResult,
    options?: {
      objective?: 'passRate' | 'minimax';
      mcSecondary?: SwissMonteCarloResult;
    },
  ): OptimizedPickEmResult {
    const objective = options?.objective ?? 'passRate';
    const mcSecondary = options?.mcSecondary;
  
    if (objective === 'minimax' && !mcSecondary) {
      throw new Error('Minimax optimization requires mcSecondary (second model simulation)');
    }
  
    const evalMetric = (
      pass1: number,
      exp1: number,
      pass2?: number,
      exp2?: number,
    ): { primaryMetric: number; tieBreak: number } => {
      if (objective === 'minimax' && pass2 !== undefined && exp2 !== undefined) {
        return {
          primaryMetric: Math.min(pass1, pass2),
          tieBreak: (pass1 + pass2) / 2 + (exp1 + exp2) * 1e-4,
        };
      }
      return { primaryMetric: pass1, tieBreak: exp1 };
    };
  
    let globalBestBuckets: Uint8Array | null = null;
    let globalBestPrimary = -Infinity;
    let globalBestTie = -Infinity;
  
    const seeds = buildInitialSeeds(mcPrimary);
    for (const seedBuckets of seeds) {
      const buckets = new Uint8Array(seedBuckets);
      const scores1 = computeSimScores(buckets, mcPrimary);
      const scores2 = mcSecondary ? computeSimScores(buckets, mcSecondary) : null;
  
      const init1 = scoreAfterSwap(scores1, mcPrimary, 0, buckets[0], 0, buckets[0]);
      const init2 =
        scores2 && mcSecondary
          ? scoreAfterSwap(scores2, mcSecondary, 0, buckets[0], 0, buckets[0])
          : undefined;
      let current = evalMetric(init1.passRate, init1.expectedScore, init2?.passRate, init2?.expectedScore);
  
      for (let iter = 0; iter < 30; iter++) {
        let bestI = -1;
        let bestJ = -1;
        let bestMetric = current;
  
        for (let i = 0; i < 16; i++) {
          for (let j = i + 1; j < 16; j++) {
            if (buckets[i] === buckets[j]) continue;
  
            const r1 = scoreAfterSwap(scores1, mcPrimary, i, buckets[i], j, buckets[j]);
            const r2 =
              scores2 && mcSecondary
                ? scoreAfterSwap(scores2, mcSecondary, i, buckets[i], j, buckets[j])
                : undefined;
            const m = evalMetric(r1.passRate, r1.expectedScore, r2?.passRate, r2?.expectedScore);
  
            if (
              m.primaryMetric > bestMetric.primaryMetric + 1e-9 ||
              (Math.abs(m.primaryMetric - bestMetric.primaryMetric) <= 1e-9 &&
                m.tieBreak > bestMetric.tieBreak + 1e-9)
            ) {
              bestMetric = m;
              bestI = i;
              bestJ = j;
            }
          }
        }
  
        if (bestI === -1) break;
  
        const oldBi = buckets[bestI];
        const oldBj = buckets[bestJ];
        applySwapToScores(scores1, mcPrimary, bestI, oldBi, bestJ, oldBj);
        if (scores2 && mcSecondary) {
          applySwapToScores(scores2, mcSecondary, bestI, oldBi, bestJ, oldBj);
        }
        buckets[bestI] = oldBj;
        buckets[bestJ] = oldBi;
        current = bestMetric;
      }
  
      if (
        current.primaryMetric > globalBestPrimary + 1e-9 ||
        (Math.abs(current.primaryMetric - globalBestPrimary) <= 1e-9 &&
          current.tieBreak > globalBestTie)
      ) {
        globalBestPrimary = current.primaryMetric;
        globalBestTie = current.tieBreak;
        globalBestBuckets = buckets;
      }
    }
  
    const card = bucketsToCard(globalBestBuckets!, mcPrimary);
    const primaryEval = evaluatePickEmCard(card, mcPrimary);
    const secondaryEval = mcSecondary ? evaluatePickEmCard(card, mcSecondary) : undefined;
  
    return {
      objective,
      card,
      primaryEval,
      secondaryEval,
      minimaxPassRate:
        secondaryEval !== undefined
          ? Math.min(primaryEval.passRate, secondaryEval.passRate)
          : undefined,
    };
  }
  
  /**
   * Collision Radar: detects impossible Round 1 self-conflicts, high 2-0 / 0-2
   * collision rates between 3-0 or 0-3 picks, and 3-0 cannibalization risk on Advance picks.
   */
  export function analyzeCollisions(
    card: PickEmCard,
    mc: SwissMonteCarloResult,
    currentState?: SwissState,
    formatConfig?: StageFormatConfig,
  ): CollisionReport {
    const currentMatches =
      currentState && formatConfig && currentState.round <= 5
        ? generateRoundMatches(currentState, formatConfig)
        : [];
  
    const isDirectMatch = (idA: string, idB: string): boolean =>
      currentMatches.some(
        (m) =>
          (m.teamAId === idA && m.teamBId === idB) ||
          (m.teamAId === idB && m.teamBId === idA),
      );
  
    const inspectPair = (
      slot: '3-0' | '0-3',
      pair: readonly [string, string],
      targetOutcome: number,
      collisionMatrix: Int32Array,
    ): PairCollisionInsight => {
      const [teamAId, teamBId] = pair;
      const idxA = mc.teamIndexById[teamAId];
      const idxB = mc.teamIndexById[teamBId];
      const directCurrentRoundMatch = isDirectMatch(teamAId, teamBId);
      const probMeetInCriticalPool = collisionMatrix[idxA * 16 + idxB] / mc.numSims;
  
      let bothHit = 0;
      let atLeastOne = 0;
      const { outcomes, numSims } = mc;
      for (let sim = 0; sim < numSims; sim++) {
        const row = sim * 16;
        const hitA = outcomes[row + idxA] === targetOutcome;
        const hitB = outcomes[row + idxB] === targetOutcome;
        if (hitA && hitB) bothHit++;
        if (hitA || hitB) atLeastOne++;
      }
  
      const poolLabel = slot === '3-0' ? '2-0' : '0-2';
      let severity: 'critical' | 'warning' | 'ok' = 'ok';
      let message = `Clean bracket separation (${(probMeetInCriticalPool * 100).toFixed(1)}% ${poolLabel} collision rate).`;
  
      if (directCurrentRoundMatch) {
        severity = 'critical';
        message = `Direct conflict: ${teamAId} and ${teamBId} play each other this round—both cannot finish ${slot}.`;
      } else if (probMeetInCriticalPool >= 0.35) {
        severity = 'critical';
        message = `High bracket collision: ${teamAId} and ${teamBId} meet in the ${poolLabel} pool in ${(probMeetInCriticalPool * 100).toFixed(1)}% of simulations.`;
      } else if (probMeetInCriticalPool >= 0.15) {
        severity = 'warning';
        message = `Moderate ${poolLabel} collision risk (${(probMeetInCriticalPool * 100).toFixed(1)}%) between ${teamAId} and ${teamBId}.`;
      }
  
      return {
        slot,
        teamAId,
        teamBId,
        directCurrentRoundMatch,
        probMeetInCriticalPool,
        probBothHit: bothHit / numSims,
        probAtLeastOneHits: atLeastOne / numSims,
        severity,
        message,
      };
    };
  
    const advanceCannibalizationRisks: CannibalizationRisk[] = [];
    for (const teamId of card.advance) {
      const odds = mc.teamOdds[teamId];
      if (odds && odds.threeZero >= 0.25) {
        advanceCannibalizationRisks.push({
          teamId,
          probThreeZero: odds.threeZero,
          probAdvance: odds.advance,
          message: `${teamId} goes 3-0 in ${(odds.threeZero * 100).toFixed(1)}% of sims, scoring 0 points in the Advance slot.`,
        });
      }
    }
    advanceCannibalizationRisks.sort((a, b) => b.probThreeZero - a.probThreeZero);
  
    return {
      threeZeroPair: inspectPair('3-0', card.threeZero, OUTCOME_THREE_ZERO, mc.metInTwoZero),
      zeroThreePair: inspectPair('0-3', card.zeroThree, OUTCOME_ZERO_THREE, mc.metInZeroTwo),
      advanceCannibalizationRisks,
    };
  }
  
  /**
   * Live "Who to Root For" calculator: uses Common Random Numbers (identical PRNG
   * seed across A-wins vs B-wins branches) to measure the exact Pick'Em pass-rate
   * swing of every unplayed match in the current round.
   */
  export function computeRootingGuide(
    card: PickEmCard,
    teams: readonly TeamProfile[],
    currentState: SwissState,
    mapPool: readonly MapName[],
    formatConfig: StageFormatConfig,
    options?: {
      model?: 'market' | 'fundamental';
      simsPerBranch?: number;
      formShockStdDev?: number;
      seed?: number;
      lockedCurrentRoundWinners?: Record<string, string>;
    },
  ): RootingMatchImpact[] {
    if (currentState.round > 5) return [];
  
    const matches = generateRoundMatches(currentState, formatConfig);
    const lockedBase = options?.lockedCurrentRoundWinners ?? {};
    const simsPerBranch = options?.simsPerBranch ?? 1000;
    const seed = options?.seed ?? 99123;
    const impacts: RootingMatchImpact[] = [];
  
    for (const match of matches) {
      const key = `${match.teamAId}::${match.teamBId}`;
      const revKey = `${match.teamBId}::${match.teamAId}`;
      if (lockedBase[key] !== undefined || lockedBase[revKey] !== undefined) {
        continue;
      }
  
      const mcA = runSwissMonteCarlo(teams, mapPool, formatConfig, {
        numSims: simsPerBranch,
        model: options?.model,
        formShockStdDev: options?.formShockStdDev,
        seed,
        initialState: currentState,
        lockedCurrentRoundWinners: { ...lockedBase, [key]: match.teamAId },
      });
  
      const mcB = runSwissMonteCarlo(teams, mapPool, formatConfig, {
        numSims: simsPerBranch,
        model: options?.model,
        formShockStdDev: options?.formShockStdDev,
        seed,
        initialState: currentState,
        lockedCurrentRoundWinners: { ...lockedBase, [key]: match.teamBId },
      });
  
      const passRateIfA = evaluatePickEmCard(card, mcA).passRate;
      const passRateIfB = evaluatePickEmCard(card, mcB).passRate;
      const swing = Math.abs(passRateIfA - passRateIfB);
  
      impacts.push({
        round: match.round,
        pool: match.pool,
        teamAId: match.teamAId,
        teamBId: match.teamBId,
        passRateIfA,
        passRateIfB,
        swing,
        rootForTeamId:
          swing < 0.005 ? null : passRateIfA > passRateIfB ? match.teamAId : match.teamBId,
      });
    }
  
    impacts.sort((a, b) => b.swing - a.swing);
    return impacts;
  }