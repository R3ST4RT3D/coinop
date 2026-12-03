import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_POOL,
  STAGE_1_2_FORMAT,
  type PickEmCard,
  type TeamProfile,
} from '../types';
import { createInitialSwissState } from '../swiss';
import { evaluatePlayoffPickEm, solvePlayoffs } from '../playoffs';
import { runSwissMonteCarlo } from '../montecarlo';
import {
  analyzeCollisions,
  computeRootingGuide,
  evaluatePickEmCard,
  optimizePickEmCard,
} from '../optimizer';

function makeField(divergentMarket = false): TeamProfile[] {
  return Array.from({ length: 16 }, (_, idx) => {
    const seed = idx + 1;
    const fundamentalRating = 1920 - idx * 32;
    // Optionally invert middle/top ratings in Market model to test Minimax hedging
    const marketRating = divergentMarket
      ? 1920 - ((15 - idx) * 20 + (idx % 3) * 45)
      : fundamentalRating;

    return {
      id: `T${seed}`,
      name: `Team ${seed}`,
      badge: { tag: `T${seed}`, primary: '#f5a623', accent: '#12171d' },
      initialSeed: seed,
      marketRating,
      fundamentalRating,
      mapOffsets: {
        Dust2: (idx % 4) * 15 - 20,
        Mirage: ((idx + 1) % 4) * 15 - 20,
        Nuke: ((idx + 2) % 4) * 15 - 20,
      },
    };
  });
}

describe('Exact 128-State Playoff Solver', () => {
  it('computes exact probability totals and optimal Playoff Pick\'Em card', () => {
    const top8 = makeField().slice(0, 8);
    const result = solvePlayoffs(top8, DEFAULT_MAP_POOL, { grandFinalFormat: 'bo5' });

    expect(result.outcomes).toHaveLength(128);

    const totalOutcomeProb = result.outcomes.reduce((acc, o) => acc + o.prob, 0);
    const totalChampProb = Object.values(result.teamOdds).reduce((acc, t) => acc + t.winMajor, 0);
    const totalFinalProb = Object.values(result.teamOdds).reduce((acc, t) => acc + t.makeFinal, 0);
    const totalSemisProb = Object.values(result.teamOdds).reduce((acc, t) => acc + t.makeSemis, 0);

    expect(totalOutcomeProb).toBeCloseTo(1, 10);
    expect(totalChampProb).toBeCloseTo(1, 10);
    expect(totalFinalProb).toBeCloseTo(2, 10);
    expect(totalSemisProb).toBeCloseTo(4, 10);
    expect(result.teamOdds.T1.winMajor).toBeGreaterThan(result.teamOdds.T8.winMajor);

    // Optimal card must beat an all-underdog bracket on Diamond sweep probability
    const underdogCard = {
      qfWinners: ['T8', 'T5', 'T7', 'T6'] as [string, string, string, string],
      sfWinners: ['T8', 'T7'] as [string, string],
      champion: 'T8',
    };
    const underdogEval = evaluatePlayoffPickEm(underdogCard, result.outcomes);
    expect(result.optimalPickEm.diamondSweepProb).toBeGreaterThan(underdogEval.diamondSweepProb);
  });

  it('conditions cleanly on locked Quarterfinal upsets', () => {
    const top8 = makeField().slice(0, 8);
    const result = solvePlayoffs(top8, DEFAULT_MAP_POOL, {
      lockedWinners: { QF1: 'T8' },
    });

    expect(result.outcomes).toHaveLength(64);
    expect(result.teamOdds.T1.makeSemis).toBe(0);
    expect(result.teamOdds.T1.winMajor).toBe(0);
    expect(result.teamOdds.T8.makeSemis).toBeCloseTo(1, 10);
  });
});

describe('Swiss Monte Carlo Engine', () => {
  it('is reproducible with identical seeds and obeys exact Valve distribution totals', () => {
    const teams = makeField();
    const run1 = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 1000,
      formShockStdDev: 25,
      seed: 4242,
    });
    const run2 = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 1000,
      formShockStdDev: 25,
      seed: 4242,
    });

    expect(run1.outcomes).toEqual(run2.outcomes);

    const odds = Object.values(run1.teamOdds);
    expect(odds.reduce((s, t) => s + t.threeZero, 0)).toBeCloseTo(2, 6);
    expect(odds.reduce((s, t) => s + t.advance, 0)).toBeCloseTo(6, 6);
    expect(odds.reduce((s, t) => s + t.qualify, 0)).toBeCloseTo(8, 6);
    expect(odds.reduce((s, t) => s + t.eliminated, 0)).toBeCloseTo(6, 6);
    expect(odds.reduce((s, t) => s + t.zeroThree, 0)).toBeCloseTo(2, 6);

    expect(run1.teamOdds.T1.qualify).toBeGreaterThan(run1.teamOdds.T16.qualify);
  });

  it('respects locked partial-round winners in live tracking mode', () => {
    const teams = makeField();
    const mc = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 400,
      seed: 101,
      lockedCurrentRoundWinners: { 'T1::T9': 'T9' }, // Seed 1 loses Round 1
    });

    // After losing Round 1, T1 cannot go 3-0 and T9 cannot go 0-3
    expect(mc.teamOdds.T1.threeZero).toBe(0);
    expect(mc.teamOdds.T9.zeroThree).toBe(0);
  });
});

describe('Pick\'Em Optimizer, Collision Radar & Rooting Guide', () => {
  it('enforces exact CS2 scoring where a 3-0 finish scores 0 in the Advance slot', () => {
    const teams = makeField();
    const mc = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 600,
      seed: 777,
    });

    const card: PickEmCard = {
      threeZero: ['T1', 'T2'],
      advance: ['T3', 'T4', 'T5', 'T6', 'T7', 'T8'],
      zeroThree: ['T15', 'T16'],
    };

    const evaluated = evaluatePickEmCard(card, mc);
    // T3's hit rate in the Advance slot must equal its exact 3-1/3-2 rate, NOT qualify (which includes 3-0)
    expect(evaluated.slotHitRates.T3).toBeCloseTo(mc.teamOdds.T3.advance, 6);
    expect(evaluated.slotHitRates.T1).toBeCloseTo(mc.teamOdds.T1.threeZero, 6);
    expect(evaluated.slotHitRates.T16).toBeCloseTo(mc.teamOdds.T16.zeroThree, 6);
    expect(evaluated.scoreDistribution.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it('optimizes Pass Rate and improves worst-case pass rate under Minimax hedging', () => {
    const teams = makeField(true);
    const mcF = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 1200,
      model: 'fundamental',
      seed: 11,
    });
    const mcM = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 1200,
      model: 'market',
      seed: 12,
    });

    const singleOpt = optimizePickEmCard(mcF, { objective: 'passRate' });
    const singleWorstCase = Math.min(
      singleOpt.primaryEval.passRate,
      evaluatePickEmCard(singleOpt.card, mcM).passRate,
    );

    const minimaxOpt = optimizePickEmCard(mcF, {
      objective: 'minimax',
      mcSecondary: mcM,
    });

    expect(minimaxOpt.minimaxPassRate!).toBeGreaterThanOrEqual(singleWorstCase);
  });

  it('flags critical Round 1 conflicts in Collision Radar and ranks live Rooting Guide swings', () => {
    const teams = makeField();
    const state = createInitialSwissState(teams);
    const mc = runSwissMonteCarlo(teams, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      numSims: 800,
      seed: 55,
    });

    // T1 plays T9 in Round 1 (1v9) => putting both in 3-0 is a guaranteed conflict
    const badCard: PickEmCard = {
      threeZero: ['T1', 'T9'],
      advance: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
      zeroThree: ['T15', 'T16'],
    };

    const report = analyzeCollisions(badCard, mc, state, STAGE_1_2_FORMAT);
    expect(report.threeZeroPair.directCurrentRoundMatch).toBe(true);
    expect(report.threeZeroPair.probBothHit).toBe(0);
    expect(report.threeZeroPair.severity).toBe('critical');

    const guide = computeRootingGuide(badCard, teams, state, DEFAULT_MAP_POOL, STAGE_1_2_FORMAT, {
      simsPerBranch: 400,
      seed: 88,
    });
    expect(guide).toHaveLength(8);
    expect(guide[0].swing).toBeGreaterThanOrEqual(guide[guide.length - 1].swing);
    expect(guide[0].swing).toBeGreaterThan(0);
  });
});