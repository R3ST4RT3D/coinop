import { describe, expect, it } from 'vitest';
import { PGL_SINGAPORE_2026_STAGE3 } from '../../data/presets';
import {
  applyRoundResults,
  createInitialSwissState,
  generateRoundMatches,
} from '../swiss';
import { runSwissMonteCarlo } from '../montecarlo';
import { evaluatePickEmCard, optimizePickEmCard } from '../optimizer';

describe('PGL Major Singapore 2026 Stage 3 Preset', () => {
  it('generates the exact 8 official BO3 Round 1 matchups', () => {
    const preset = PGL_SINGAPORE_2026_STAGE3;
    const state = createInitialSwissState(preset.teams);
    const round1 = generateRoundMatches(state, preset.formatConfig);

    expect(round1).toHaveLength(8);
    expect(round1.every((m) => m.format === 'bo3')).toBe(true);
    expect(round1.map((m) => [m.teamAId, m.teamBId])).toEqual([
      ['MOUZ', 'FUT'],
      ['VIT', 'G2'],
      ['FUR', 'NIP'],
      ['AUR', '1WIN'],
      ['TS', 'AST'],
      ['BB', 'NEM'],
      ['FLC', '100T'],
      ['LEG', 'NAVI'],
    ]);
  });

  it('applies real Round 1 upsets and produces valid Round 2 pairings + Minimax Pick\'Em', () => {
    const preset = PGL_SINGAPORE_2026_STAGE3;
    const state0 = createInitialSwissState(preset.teams);
    const r1 = generateRoundMatches(state0, preset.formatConfig);
    const r1Completed = r1.map((m) => ({
      ...m,
      winnerId: preset.liveRound1Winners![`${m.teamAId}::${m.teamBId}`],
    }));

    const stateAfterR1 = applyRoundResults(state0, r1Completed);
    expect(stateAfterR1.round).toBe(2);

    const r2 = generateRoundMatches(stateAfterR1, preset.formatConfig);
    expect(r2).toHaveLength(8);
    expect(r2.filter((m) => m.pool === '1-0')).toHaveLength(4);
    expect(r2.filter((m) => m.pool === '0-1')).toHaveLength(4);

    const mcF = runSwissMonteCarlo(preset.teams, preset.mapPool, preset.formatConfig, {
      numSims: 1000,
      model: 'fundamental',
      formShockStdDev: 25,
      seed: 2026,
    });
    const mcM = runSwissMonteCarlo(preset.teams, preset.mapPool, preset.formatConfig, {
      numSims: 1000,
      model: 'market',
      formShockStdDev: 25,
      seed: 2027,
    });

    const opt = optimizePickEmCard(mcF, { objective: 'minimax', mcSecondary: mcM });
    const defaultWorstCase = Math.min(
      evaluatePickEmCard(preset.defaultCard, mcF).passRate,
      evaluatePickEmCard(preset.defaultCard, mcM).passRate,
    );

    expect(opt.minimaxPassRate!).toBeGreaterThanOrEqual(defaultWorstCase);
    expect(opt.minimaxPassRate!).toBeGreaterThan(0);
    expect(opt.minimaxPassRate!).toBeLessThanOrEqual(1);
    expect(opt.card.threeZero).toHaveLength(2);
    expect(opt.card.advance).toHaveLength(6);
    expect(opt.card.zeroThree).toHaveLength(2);
  });
});