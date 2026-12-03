import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_POOL,
  STAGE_1_2_FORMAT,
  STAGE_3_FORMAT,
  type TeamProfile,
} from '../types';
import { exactSeriesWinProbability, simulateVeto } from '../veto';
import {
  applyRoundResults,
  createInitialSwissState,
  generateRoundMatches,
  getDifficultyScore,
  getFinalStandings,
  pairPool,
} from '../swiss';

function makeMockTeams(): TeamProfile[] {
  return Array.from({ length: 16 }, (_, idx) => {
    const seed = idx + 1;
    return {
      id: `T${seed}`,
      name: `Team ${seed}`,
      badge: { tag: `T${seed}`, primary: '#f5a623', accent: '#12171d' },
      initialSeed: seed,
      marketRating: 1800 - idx * 25,
      fundamentalRating: 1800 - idx * 25,
      mapOffsets: {},
    };
  });
}

describe('7-Map Veto & Series Math Engine', () => {
  it('computes exact BO1, BO3, and BO5 series probabilities', () => {
    // Symmetric 50/50 maps always equal 0.5 regardless of series length
    expect(exactSeriesWinProbability([0.5])).toBeCloseTo(0.5, 6);
    expect(exactSeriesWinProbability([0.5, 0.5, 0.5])).toBeCloseTo(0.5, 6);
    expect(exactSeriesWinProbability([0.5, 0.5, 0.5, 0.5, 0.5])).toBeCloseTo(0.5, 6);

    // Identical 60% maps:
    // BO3 = 0.6^2 * (3 - 2*0.6) = 0.648
    // BO5 = 0.6^3 * (10 - 15*0.6 + 6*0.6^2) = 0.68256
    expect(exactSeriesWinProbability([0.6, 0.6, 0.6])).toBeCloseTo(0.648, 6);
    expect(exactSeriesWinProbability([0.6, 0.6, 0.6, 0.6, 0.6])).toBeCloseTo(0.68256, 6);

    // Asymmetric BO3: maps [0.7, 0.4, 0.5]
    // 2-0: 0.28 | 2-1: (0.7*0.6 + 0.3*0.4)*0.5 = 0.54*0.5 = 0.27 => Total 0.55
    expect(exactSeriesWinProbability([0.7, 0.4, 0.5])).toBeCloseTo(0.55, 6);
  });

  it('executes Valve BO1, BO3, and BO5 veto sequences with permaban protection', () => {
    const teamA: TeamProfile = {
      id: 'VIT',
      name: 'Vitality',
      badge: { tag: 'VIT', primary: '#facc15', accent: '#111827' },
      initialSeed: 1,
      marketRating: 1850,
      fundamentalRating: 1850,
      mapOffsets: { Ancient: -200, Dust2: 90, Inferno: 70, Mirage: 40 },
    };

    const teamB: TeamProfile = {
      id: 'FUR',
      name: 'FURIA',
      badge: { tag: 'FUR', primary: '#e5e7eb', accent: '#09090b' },
      initialSeed: 2,
      marketRating: 1800,
      fundamentalRating: 1800,
      mapOffsets: { Anubis: -200, Nuke: 85, Cache: 60, Mirage: 30 },
    };

    const bo1 = simulateVeto(teamA, teamB, DEFAULT_MAP_POOL, 'bo1');
    expect(bo1.playedMaps).toHaveLength(1);
    expect(bo1.steps).toHaveLength(7);
    expect(bo1.playedMaps).not.toContain('Ancient');
    expect(bo1.playedMaps).not.toContain('Anubis');

    const bo3 = simulateVeto(teamA, teamB, DEFAULT_MAP_POOL, 'bo3');
    expect(bo3.playedMaps).toHaveLength(3);
    expect(bo3.steps).toHaveLength(7);
    // Both teams should remove their permabans and pick their top maps
    expect(bo3.playedMaps).not.toContain('Ancient');
    expect(bo3.playedMaps).not.toContain('Anubis');
    expect(bo3.playedMaps).toContain('Dust2');
    expect(bo3.playedMaps).toContain('Nuke');

    const bo5 = simulateVeto(teamA, teamB, DEFAULT_MAP_POOL, 'bo5');
    expect(bo5.playedMaps).toHaveLength(5);
    expect(bo5.steps).toHaveLength(7);
    expect(bo5.playedMaps).not.toContain('Ancient');
    expect(bo5.playedMaps).not.toContain('Anubis');
  });
});

describe('Valve Major Swiss Engine', () => {
  it('generates exact Round 1 pairings (1v9 through 8v16) and respects Stage formats', () => {
    const teams = makeMockTeams();
    const state = createInitialSwissState(teams);

    const s1Matches = generateRoundMatches(state, STAGE_1_2_FORMAT);
    expect(s1Matches).toHaveLength(8);
    expect(s1Matches.map((m) => [m.teamAId, m.teamBId])).toEqual([
      ['T1', 'T9'],
      ['T2', 'T10'],
      ['T3', 'T11'],
      ['T4', 'T12'],
      ['T5', 'T13'],
      ['T6', 'T14'],
      ['T7', 'T15'],
      ['T8', 'T16'],
    ]);
    expect(s1Matches.every((m) => m.format === 'bo1')).toBe(true);

    const s3Matches = generateRoundMatches(state, STAGE_3_FORMAT);
    expect(s3Matches.every((m) => m.format === 'bo3')).toBe(true);
  });

  it('computes Difficulty Score (Buchholz) matching the official Valve rulebook example', () => {
    const teams = makeMockTeams();
    const state = createInitialSwissState(teams);

    // Valve example: Team A faced opponents who are 2-0 (+2) and 1-1 (0) => Buchholz = +2
    state.teams.T2.wins = 2;
    state.teams.T2.losses = 0;
    state.teams.T3.wins = 1;
    state.teams.T3.losses = 1;
    state.teams.T1.opponents = ['T2', 'T3'];

    // Team B faced two 1-1 opponents => Buchholz = 0
    state.teams.T5.wins = 1;
    state.teams.T5.losses = 1;
    state.teams.T6.wins = 1;
    state.teams.T6.losses = 1;
    state.teams.T4.opponents = ['T5', 'T6'];

    expect(getDifficultyScore('T1', state)).toBe(2);
    expect(getDifficultyScore('T4', state)).toBe(0);
  });

  it('uses the 15-row Valve Priority Table in 6-team pools to avoid rematches', () => {
    const teams = makeMockTeams();
    const state = createInitialSwissState(teams);
    const pool = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

    // Round 5 (2-2) pool: 2-2 opponents add 0 to Buchholz, keeping seeds strictly T1..T6
    for (const id of pool) {
      state.teams[id].wins = 2;
      state.teams[id].losses = 2;
    }

    // No rematches => Priority 1: 1v6, 2v5, 3v4
    expect(pairPool(pool, state, 5)).toEqual([
      ['T1', 'T6'],
      ['T2', 'T5'],
      ['T3', 'T4'],
    ]);

    // Block 2v5 => skips Priority 1, picks Priority 2: 1v6, 2v4, 3v5
    state.teams.T2.opponents.push('T5');
    state.teams.T5.opponents.push('T2');
    expect(pairPool(pool, state, 5)).toEqual([
      ['T1', 'T6'],
      ['T2', 'T4'],
      ['T3', 'T5'],
    ]);

    // Also block 1v6 => skips Priorities 1 & 2, picks Priority 3: 1v5, 2v6, 3v4
    state.teams.T1.opponents.push('T6');
    state.teams.T6.opponents.push('T1');
    expect(pairPool(pool, state, 5)).toEqual([
      ['T1', 'T5'],
      ['T2', 'T6'],
      ['T3', 'T4'],
    ]);
  });

  it('completes a full 33-match Swiss stage with zero rematches and exact record distribution', () => {
    const teams = makeMockTeams();
    let state = createInitialSwissState(teams);

    // Simulate all 5 rounds with mixed favorites and upsets to stress-test rematch logic
    for (let round = 1; round <= 5; round++) {
      const matches = generateRoundMatches(state, STAGE_1_2_FORMAT);

      // Verify Round 3 1-1 stays BO1 while 2-0 and 0-2 are BO3
      if (round === 3) {
        for (const m of matches) {
          if (m.pool === '1-1') expect(m.format).toBe('bo1');
          if (m.pool === '2-0' || m.pool === '0-2') expect(m.format).toBe('bo3');
        }
      }

      const completed = matches.map((m, idx) => ({
        ...m,
        // Alternate upsets in Rounds 1 & 2 to create genuine 1-1 rematch pressure
        winnerId: (round + idx) % 3 === 0 ? m.teamBId : m.teamAId,
      }));
      state = applyRoundResults(state, completed);
    }

    expect(state.matches).toHaveLength(33);

    // Confirm zero rematches across all 33 matches
    const seenPairs = new Set<string>();
    for (const m of state.matches) {
      const key = [m.teamAId, m.teamBId].sort().join('::');
      expect(seenPairs.has(key)).toBe(false);
      seenPairs.add(key);
    }

    // Confirm exact Valve Major Swiss outcome counts
    const standings = getFinalStandings(state);
    const counts: Record<string, number> = {};
    for (const t of standings) {
      const rec = `${t.wins}-${t.losses}`;
      counts[rec] = (counts[rec] ?? 0) + 1;
    }

    expect(counts).toEqual({
      '3-0': 2,
      '3-1': 3,
      '3-2': 3,
      '2-3': 3,
      '1-3': 3,
      '0-3': 2,
    });
  });
});