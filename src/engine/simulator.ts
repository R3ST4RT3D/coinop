import type {
  PlayoffPickEmCard,
  StageConfig,
  SwissPickEmCard,
  TournamentMatch,
} from '../types/tournament';
import { matchWinProbability, type TeamRating } from './ratings';
import { pairSwissPool } from './swiss';

export interface SwissTeamOdds {
  teamId: string;
  p30: number;
  p31: number;
  p32: number;
  pAdvance: number; // Strictly 3-1 + 3-2 (CS2 Pick'Em Advance bucket)
  pQualify: number; // 3-0 + 3-1 + 3-2
  p23: number;
  p13: number;
  p03: number;
}

export interface SwissSimulationResult {
  iterations: number;
  teamOdds: Record<string, SwissTeamOdds>;
  recommendedCard: SwissPickEmCard;
  recommendedPassProb: number;
  cardPassProb: number;
  cardExpectedHits: number;
}

export interface PlayoffTeamOdds {
  teamId: string;
  makeSF: number;
  makeGF: number;
  champion: number;
}

export interface PlayoffSimulationResult {
  iterations: number;
  teamOdds: Record<string, PlayoffTeamOdds>;
  recommendedCard: PlayoffPickEmCard;
  qfPassProb: number;
  sfPassProb: number;
  gfPassProb: number;
  twoOfThreeProb: number;
}

// Outcome codes stored per simulation in a compact Uint8Array
const OUTCOME_3_0 = 0;
const OUTCOME_3_1 = 1;
const OUTCOME_3_2 = 2;
const OUTCOME_2_3 = 3;
const OUTCOME_1_3 = 4;
const OUTCOME_0_3 = 5;

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function evaluateSwissCardOnMatrix(
  matrix: Uint8Array,
  iterations: number,
  teamIndexById: Map<string, number>,
  card: SwissPickEmCard,
): { passProb: number; expectedHits: number } {
  const idx30 = card.threeZero
    .map((id) => (id ? teamIndexById.get(id) ?? -1 : -1))
    .filter((idx) => idx >= 0);
  const idxAdv = card.advance
    .map((id) => (id ? teamIndexById.get(id) ?? -1 : -1))
    .filter((idx) => idx >= 0);
  const idx03 = card.zeroThree
    .map((id) => (id ? teamIndexById.get(id) ?? -1 : -1))
    .filter((idx) => idx >= 0);

  let passes = 0;
  let totalHits = 0;

  for (let run = 0; run < iterations; run += 1) {
    const base = run * 16;
    let hits = 0;

    for (let i = 0; i < idx30.length; i += 1) {
      if (matrix[base + idx30[i]] === OUTCOME_3_0) hits += 1;
    }
    for (let i = 0; i < idxAdv.length; i += 1) {
      const outcome = matrix[base + idxAdv[i]];
      if (outcome === OUTCOME_3_1 || outcome === OUTCOME_3_2) hits += 1;
    }
    for (let i = 0; i < idx03.length; i += 1) {
      if (matrix[base + idx03[i]] === OUTCOME_0_3) hits += 1;
    }

    totalHits += hits;
    if (hits >= 5) passes += 1;
  }

  return {
    passProb: iterations > 0 ? passes / iterations : 0,
    expectedHits: iterations > 0 ? totalHits / iterations : 0,
  };
}

/**
 * Finds the highest P(score >= 5) CS2 Pick'Em card using strict bucket scoring
 * via marginal initialization + swap refinement over the simulated outcome matrix.
 */
function optimizeSwissCard(
  matrix: Uint8Array,
  iterations: number,
  teamIds: string[],
  teamOdds: Record<string, SwissTeamOdds>,
): { card: SwissPickEmCard; passProb: number } {
  // Use a subsample of up to 3,000 runs during local search for <10ms latency
  const evalRuns = Math.min(iterations, 3000);

  // Role per team index: 0 = unused, 1 = 3-0, 2 = advance (3-1/3-2), 3 = 0-3
  const role = new Int8Array(16);

  const by30 = teamIds
    .map((id, idx) => ({ idx, p: teamOdds[id].p30 }))
    .sort((a, b) => b.p - a.p);
  role[by30[0].idx] = 1;
  role[by30[1].idx] = 1;

  const by03 = teamIds
    .map((id, idx) => ({ idx, p: teamOdds[id].p03 }))
    .filter((item) => role[item.idx] === 0)
    .sort((a, b) => b.p - a.p);
  role[by03[0].idx] = 3;
  role[by03[1].idx] = 3;

  const byAdv = teamIds
    .map((id, idx) => ({ idx, p: teamOdds[id].pAdvance }))
    .filter((item) => role[item.idx] === 0)
    .sort((a, b) => b.p - a.p);
  for (let i = 0; i < 6 && i < byAdv.length; i += 1) {
    role[byAdv[i].idx] = 2;
  }

  const scoreRoles = (r: Int8Array): number => {
    let passes = 0;
    let totalHits = 0;
    for (let run = 0; run < evalRuns; run += 1) {
      const base = run * 16;
      let hits = 0;
      for (let t = 0; t < 16; t += 1) {
        const assign = r[t];
        if (assign === 0) continue;
        const out = matrix[base + t];
        if (
          (assign === 1 && out === OUTCOME_3_0) ||
          (assign === 2 && (out === OUTCOME_3_1 || out === OUTCOME_3_2)) ||
          (assign === 3 && out === OUTCOME_0_3)
        ) {
          hits += 1;
        }
      }
      totalHits += hits;
      if (hits >= 5) passes += 1;
    }
    return passes / evalRuns + (totalHits / evalRuns) * 0.0001;
  };

  let bestScore = scoreRoles(role);
  for (let pass = 0; pass < 3; pass += 1) {
    let improved = false;
    for (let i = 0; i < 16; i += 1) {
      for (let j = i + 1; j < 16; j += 1) {
        if (role[i] === role[j]) continue;
        const tmp = role[i];
        role[i] = role[j];
        role[j] = tmp;

        const candidate = scoreRoles(role);
        if (candidate > bestScore + 1e-6) {
          bestScore = candidate;
          improved = true;
        } else {
          role[j] = role[i];
          role[i] = tmp;
        }
      }
    }
    if (!improved) break;
  }

  const threeZero: string[] = [];
  const advance: string[] = [];
  const zeroThree: string[] = [];

  for (let i = 0; i < 16; i += 1) {
    if (role[i] === 1) threeZero.push(teamIds[i]);
    else if (role[i] === 2) advance.push(teamIds[i]);
    else if (role[i] === 3) zeroThree.push(teamIds[i]);
  }

  threeZero.sort((a, b) => teamOdds[b].p30 - teamOdds[a].p30);
  advance.sort((a, b) => teamOdds[b].pAdvance - teamOdds[a].pAdvance);
  zeroThree.sort((a, b) => teamOdds[b].p03 - teamOdds[a].p03);

  const card: SwissPickEmCard = {
    threeZero: [threeZero[0] ?? null, threeZero[1] ?? null],
    advance: [
      advance[0] ?? null,
      advance[1] ?? null,
      advance[2] ?? null,
      advance[3] ?? null,
      advance[4] ?? null,
      advance[5] ?? null,
    ],
    zeroThree: [zeroThree[0] ?? null, zeroThree[1] ?? null],
  };

  const teamIndexById = new Map(teamIds.map((id, idx) => [id, idx]));
  const exact = evaluateSwissCardOnMatrix(matrix, iterations, teamIndexById, card);

  return { card, passProb: exact.passProb };
}

export interface SimulateSwissOptions {
  stage: StageConfig;
  ratings: Record<string, TeamRating>;
  /** Set to empty object for real-only Pick'Em Pass %, or pass user picks for conditional odds. */
  fixedMatches?: TournamentMatch[];
  card?: SwissPickEmCard | null;
  seedOverride?: string[];
  iterations?: number;
}

export function simulateSwissStage(options: SimulateSwissOptions): SwissSimulationResult {
  const {
    stage,
    ratings,
    fixedMatches = stage.matches,
    card = null,
    seedOverride,
    iterations = 10000,
  } = options;

  const teamIds = (
    seedOverride && seedOverride.length === 16 ? seedOverride : stage.initialSeeds
  ).slice(0, 16);
  const teamIndexById = new Map(teamIds.map((id, idx) => [id, idx]));

  // Precompute win probability matrices for defaultFormat and deciderFormat
  const probDefault = new Float64Array(256);
  const probDecider = new Float64Array(256);

  for (let i = 0; i < 16; i += 1) {
    const rA = ratings[teamIds[i]]?.activeRating ?? 1600;
    for (let j = 0; j < 16; j += 1) {
      if (i === j) continue;
      const rB = ratings[teamIds[j]]?.activeRating ?? 1600;
      probDefault[i * 16 + j] = matchWinProbability(rA, rB, stage.defaultFormat);
      probDecider[i * 16 + j] = matchWinProbability(rA, rB, stage.deciderFormat);
    }
  }

  // Group fixed matches (scheduled or resolved) by round
  interface IndexedFixedMatch {
    a: number;
    b: number;
    winner: number; // -1 if scheduled but not yet decided
    isDecider: boolean;
  }

  const fixedByRound: IndexedFixedMatch[][] = [[], [], [], [], [], []];
  for (const m of fixedMatches) {
    if (m.round < 1 || m.round > 5 || !m.teamAId || !m.teamBId) continue;
    const a = teamIndexById.get(m.teamAId);
    const b = teamIndexById.get(m.teamBId);
    if (a === undefined || b === undefined) continue;

    let winner = -1;
    if (m.winnerId === m.teamAId) winner = a;
    else if (m.winnerId === m.teamBId) winner = b;

    fixedByRound[m.round].push({
      a,
      b,
      winner,
      isDecider: m.format === stage.deciderFormat && stage.deciderFormat !== stage.defaultFormat,
    });
  }

  const outcomeMatrix = new Uint8Array(iterations * 16);
  const counts = new Int32Array(16 * 6);
  const rng = createPrng(
    hashSeed(`${stage.id}:${teamIds.join(',')}:${fixedMatches.length}:${iterations}`),
  );

  const wins = new Int8Array(16);
  const losses = new Int8Array(16);
  const playedMask = new Int32Array(16);
  const buchholz = new Int8Array(16);
  const scheduledInRound = new Uint8Array(16);

  for (let run = 0; run < iterations; run += 1) {
    wins.fill(0);
    losses.fill(0);
    playedMask.fill(0);

    for (let round = 1; round <= 5; round += 1) {
      scheduledInRound.fill(0);

      // 1. Apply fixed/real matches for this round when both teams are still active
      const roundFixed = fixedByRound[round];
      for (let f = 0; f < roundFixed.length; f += 1) {
        const fm = roundFixed[f];
        if (
          scheduledInRound[fm.a] ||
          scheduledInRound[fm.b] ||
          wins[fm.a] >= 3 ||
          losses[fm.a] >= 3 ||
          wins[fm.b] >= 3 ||
          losses[fm.b] >= 3
        ) {
          continue;
        }

        scheduledInRound[fm.a] = 1;
        scheduledInRound[fm.b] = 1;
        playedMask[fm.a] |= 1 << fm.b;
        playedMask[fm.b] |= 1 << fm.a;

        let winner = fm.winner;
        if (winner === -1) {
          const isDecider =
            fm.isDecider || wins[fm.a] === 2 || losses[fm.a] === 2;
          const p = isDecider
            ? probDecider[fm.a * 16 + fm.b]
            : probDefault[fm.a * 16 + fm.b];
          winner = rng() < p ? fm.a : fm.b;
        }

        if (winner === fm.a) {
          wins[fm.a] += 1;
          losses[fm.b] += 1;
        } else {
          wins[fm.b] += 1;
          losses[fm.a] += 1;
        }
      }

      // 2. Pair and simulate remaining active teams in this round
      if (round === 1) {
        const remainingR1: number[] = [];
        for (let i = 0; i < 16; i += 1) {
          if (!scheduledInRound[i]) remainingR1.push(i);
        }
        const half = Math.floor(remainingR1.length / 2);
        for (let i = 0; i < half; i += 1) {
          const a = remainingR1[i];
          const b = remainingR1[i + half];
          playedMask[a] |= 1 << b;
          playedMask[b] |= 1 << a;

          const p = probDefault[a * 16 + b];
          if (rng() < p) {
            wins[a] += 1;
            losses[b] += 1;
          } else {
            wins[b] += 1;
            losses[a] += 1;
          }
        }
      } else {
        // Recompute Buchholz for active teams
        for (let i = 0; i < 16; i += 1) {
          if (wins[i] >= 3 || losses[i] >= 3 || scheduledInRound[i]) continue;
          let bh = 0;
          const mask = playedMask[i];
          for (let j = 0; j < 16; j += 1) {
            if ((mask & (1 << j)) !== 0) {
              bh += wins[j] - losses[j];
            }
          }
          buchholz[i] = bh;
        }

        // Group active unscheduled teams by (wins, losses) bucket
        const pools = new Map<number, number[]>();
        for (let i = 0; i < 16; i += 1) {
          if (wins[i] >= 3 || losses[i] >= 3 || scheduledInRound[i]) continue;
          const bucketKey = wins[i] * 4 + losses[i];
          const list = pools.get(bucketKey);
          if (list) list.push(i);
          else pools.set(bucketKey, [i]);
        }

        for (const pool of pools.values()) {
          pool.sort((a, b) => {
            if (buchholz[b] !== buchholz[a]) return buchholz[b] - buchholz[a];
            return a - b; // initialSeed ASC
          });

          const pairs = pairSwissPool(pool, (a, b) => (playedMask[a] & (1 << b)) !== 0);
          for (let k = 0; k < pairs.length; k += 1) {
            const [a, b] = pairs[k];
            playedMask[a] |= 1 << b;
            playedMask[b] |= 1 << a;

            const isDecider = wins[a] === 2 || losses[a] === 2;
            const p = isDecider ? probDecider[a * 16 + b] : probDefault[a * 16 + b];
            if (rng() < p) {
              wins[a] += 1;
              losses[b] += 1;
            } else {
              wins[b] += 1;
              losses[a] += 1;
            }
          }
        }
      }
    }

    // Record outcomes for all 16 teams
    const base = run * 16;
    for (let i = 0; i < 16; i += 1) {
      let code = OUTCOME_0_3;
      if (wins[i] >= 3) {
        if (losses[i] === 0) code = OUTCOME_3_0;
        else if (losses[i] === 1) code = OUTCOME_3_1;
        else code = OUTCOME_3_2;
      } else if (wins[i] === 2) {
        code = OUTCOME_2_3;
      } else if (wins[i] === 1) {
        code = OUTCOME_1_3;
      }
      outcomeMatrix[base + i] = code;
      counts[i * 6 + code] += 1;
    }
  }

  const teamOdds: Record<string, SwissTeamOdds> = {};
  for (let i = 0; i < 16; i += 1) {
    const c30 = counts[i * 6 + OUTCOME_3_0] / iterations;
    const c31 = counts[i * 6 + OUTCOME_3_1] / iterations;
    const c32 = counts[i * 6 + OUTCOME_3_2] / iterations;
    const c23 = counts[i * 6 + OUTCOME_2_3] / iterations;
    const c13 = counts[i * 6 + OUTCOME_1_3] / iterations;
    const c03 = counts[i * 6 + OUTCOME_0_3] / iterations;

    teamOdds[teamIds[i]] = {
      teamId: teamIds[i],
      p30: c30,
      p31: c31,
      p32: c32,
      pAdvance: c31 + c32,
      pQualify: c30 + c31 + c32,
      p23: c23,
      p13: c13,
      p03: c03,
    };
  }

  const optimized = optimizeSwissCard(outcomeMatrix, iterations, teamIds, teamOdds);
  const activeCard = card ?? optimized.card;
  const evalCard = evaluateSwissCardOnMatrix(
    outcomeMatrix,
    iterations,
    teamIndexById,
    activeCard,
  );

  return {
    iterations,
    teamOdds,
    recommendedCard: optimized.card,
    recommendedPassProb: optimized.passProb,
    cardPassProb: evalCard.passProb,
    cardExpectedHits: evalCard.expectedHits,
  };
}

export interface SimulatePlayoffsOptions {
  matches: TournamentMatch[];
  ratings: Record<string, TeamRating>;
  card?: PlayoffPickEmCard | null;
  iterations?: number;
}

export function simulatePlayoffs(options: SimulatePlayoffsOptions): PlayoffSimulationResult {
  const { matches, ratings, card = null, iterations = 10000 } = options;

  const byBucket = new Map(matches.map((m) => [m.bucket, m]));
  const qfBuckets = ['QF1', 'QF2', 'QF3', 'QF4'] as const;
  const teamSet = new Set<string>();

  for (const m of matches) {
    if (m.teamAId) teamSet.add(m.teamAId);
    if (m.teamBId) teamSet.add(m.teamBId);
  }

  const sfHits = new Map<string, number>();
  const gfHits = new Map<string, number>();
  const champHits = new Map<string, number>();
  for (const id of teamSet) {
    sfHits.set(id, 0);
    gfHits.set(id, 0);
    champHits.set(id, 0);
  }

  const winProb = (a: string, b: string, format: 'BO3' | 'BO5'): number => {
    const rA = ratings[a]?.activeRating ?? 1600;
    const rB = ratings[b]?.activeRating ?? 1600;
    return matchWinProbability(rA, rB, format);
  };

  // Build recommended Playoff bracket deterministically by highest win probability
  const recQF: [string | null, string | null, string | null, string | null] = [
    null,
    null,
    null,
    null,
  ];
  qfBuckets.forEach((b, idx) => {
    const m = byBucket.get(b);
    if (!m?.teamAId || !m?.teamBId) return;
    if (m.winnerId) {
      recQF[idx] = m.winnerId;
    } else {
      recQF[idx] = winProb(m.teamAId, m.teamBId, 'BO3') >= 0.5 ? m.teamAId : m.teamBId;
    }
  });

  const sf1Real = byBucket.get('SF1');
  const sf2Real = byBucket.get('SF2');
  const gfReal = byBucket.get('GF');

  const sf1A = sf1Real?.teamAId ?? recQF[0];
  const sf1B = sf1Real?.teamBId ?? recQF[1];
  const recSF1 =
    sf1Real?.winnerId ??
    (sf1A && sf1B ? (winProb(sf1A, sf1B, 'BO3') >= 0.5 ? sf1A : sf1B) : null);

  const sf2A = sf2Real?.teamAId ?? recQF[2];
  const sf2B = sf2Real?.teamBId ?? recQF[3];
  const recSF2 =
    sf2Real?.winnerId ??
    (sf2A && sf2B ? (winProb(sf2A, sf2B, 'BO3') >= 0.5 ? sf2A : sf2B) : null);

  const gfA = gfReal?.teamAId ?? recSF1;
  const gfB = gfReal?.teamBId ?? recSF2;
  const recChamp =
    gfReal?.winnerId ??
    (gfA && gfB ? (winProb(gfA, gfB, 'BO5') >= 0.5 ? gfA : gfB) : null);

  const recommendedCard: PlayoffPickEmCard = {
    qfWinners: recQF,
    sfWinners: [recSF1, recSF2],
    champion: recChamp,
  };

  const activeCard = card ?? recommendedCard;
  const rng = createPrng(hashSeed(`playoffs:${Array.from(teamSet).join(',')}:${iterations}`));

  let qfPassCount = 0;
  let sfPassCount = 0;
  let gfPassCount = 0;
  let twoOfThreeCount = 0;

  for (let run = 0; run < iterations; run += 1) {
    const qfWin: Array<string | null> = [null, null, null, null];

    for (let i = 0; i < 4; i += 1) {
      const m = byBucket.get(qfBuckets[i]);
      if (!m?.teamAId || !m?.teamBId) continue;
      if (m.winnerId) {
        qfWin[i] = m.winnerId;
      } else {
        qfWin[i] = rng() < winProb(m.teamAId, m.teamBId, 'BO3') ? m.teamAId : m.teamBId;
      }
      if (qfWin[i]) {
        sfHits.set(qfWin[i]!, (sfHits.get(qfWin[i]!) ?? 0) + 1);
      }
    }

    const s1A = sf1Real?.teamAId ?? qfWin[0];
    const s1B = sf1Real?.teamBId ?? qfWin[1];
    let sf1Win: string | null = sf1Real?.winnerId ?? null;
    if (!sf1Win && s1A && s1B) {
      sf1Win = rng() < winProb(s1A, s1B, 'BO3') ? s1A : s1B;
    }

    const s2A = sf2Real?.teamAId ?? qfWin[2];
    const s2B = sf2Real?.teamBId ?? qfWin[3];
    let sf2Win: string | null = sf2Real?.winnerId ?? null;
    if (!sf2Win && s2A && s2B) {
      sf2Win = rng() < winProb(s2A, s2B, 'BO3') ? s2A : s2B;
    }

    if (sf1Win) gfHits.set(sf1Win, (gfHits.get(sf1Win) ?? 0) + 1);
    if (sf2Win) gfHits.set(sf2Win, (gfHits.get(sf2Win) ?? 0) + 1);

    const fA = gfReal?.teamAId ?? sf1Win;
    const fB = gfReal?.teamBId ?? sf2Win;
    let champ: string | null = gfReal?.winnerId ?? null;
    if (!champ && fA && fB) {
      champ = rng() < winProb(fA, fB, 'BO5') ? fA : fB;
    }
    if (champ) champHits.set(champ, (champHits.get(champ) ?? 0) + 1);

    // Evaluate Valve Playoff Pick'Em challenges: QF >= 2/4, SF >= 1/2, GF === 1/1
    let qfCorrect = 0;
    for (let i = 0; i < 4; i += 1) {
      if (activeCard.qfWinners[i] && activeCard.qfWinners[i] === qfWin[i]) {
        qfCorrect += 1;
      }
    }
    let sfCorrect = 0;
    if (activeCard.sfWinners[0] && activeCard.sfWinners[0] === sf1Win) sfCorrect += 1;
    if (activeCard.sfWinners[1] && activeCard.sfWinners[1] === sf2Win) sfCorrect += 1;
    const gfCorrect = activeCard.champion !== null && activeCard.champion === champ ? 1 : 0;

    const qfPassed = qfCorrect >= 2 ? 1 : 0;
    const sfPassed = sfCorrect >= 1 ? 1 : 0;
    qfPassCount += qfPassed;
    sfPassCount += sfPassed;
    gfPassCount += gfCorrect;
    if (qfPassed + sfPassed + gfCorrect >= 2) {
      twoOfThreeCount += 1;
    }
  }

  const teamOdds: Record<string, PlayoffTeamOdds> = {};
  for (const id of teamSet) {
    teamOdds[id] = {
      teamId: id,
      makeSF: (sfHits.get(id) ?? 0) / iterations,
      makeGF: (gfHits.get(id) ?? 0) / iterations,
      champion: (champHits.get(id) ?? 0) / iterations,
    };
  }

  return {
    iterations,
    teamOdds,
    recommendedCard,
    qfPassProb: qfPassCount / iterations,
    sfPassProb: sfPassCount / iterations,
    gfPassProb: gfPassCount / iterations,
    twoOfThreeProb: twoOfThreeCount / iterations,
  };
}