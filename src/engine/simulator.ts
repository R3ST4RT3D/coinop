import type {
  MapPoolDataset,
  ModelMode,
  PlayoffPickEmCard,
  StageConfig,
  SwissPickEmCard,
  TournamentMatch,
} from '../types/tournament';
import { seriesWinProbability, type TeamRating } from './ratings';
import { pairSwissPool } from './swiss';

export interface SwissTeamOdds {
  teamId: string;
  p30: number;
  p31: number;
  p32: number;
  pAdvance: number;
  pQualify: number;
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

function optimizeSwissCard(
  matrix: Uint8Array,
  iterations: number,
  teamIds: string[],
  teamOdds: Record<string, SwissTeamOdds>,
): { card: SwissPickEmCard; passProb: number } {
  const evalRuns = Math.min(iterations, 3000);
  const role = new Int8Array(16);

  const by30 = teamIds
    .map((id, idx) => ({ idx, p: teamOdds[id].p30 }))
    .sort((a, b) => b.p - a.p);
  if (by30[0]) role[by30[0].idx] = 1;
  if (by30[1]) role[by30[1].idx] = 1;

  const by03 = teamIds
    .map((id, idx) => ({ idx, p: teamOdds[id].p03 }))
    .filter((item) => role[item.idx] === 0)
    .sort((a, b) => b.p - a.p);
  if (by03[0]) role[by03[0].idx] = 3;
  if (by03[1]) role[by03[1].idx] = 3;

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
  modelMode?: ModelMode;
  mapPools?: MapPoolDataset | null;
  fixedMatches?: TournamentMatch[];
  card?: SwissPickEmCard | null;
  seedOverride?: string[];
  iterations?: number;
}

export function simulateSwissStage(options: SimulateSwissOptions): SwissSimulationResult {
  const {
    stage,
    ratings,
    modelMode = 'live',
    mapPools = null,
    fixedMatches = stage.matches,
    card = null,
    seedOverride,
    iterations = 10000,
  } = options;

  const teamIds = (
    seedOverride && seedOverride.length === 16 ? seedOverride : stage.initialSeeds
  ).slice(0, 16);

  if (teamIds.length < 16) {
    return {
      iterations: 0,
      teamOdds: {},
      recommendedCard: {
        threeZero: [null, null],
        advance: [null, null, null, null, null, null],
        zeroThree: [null, null],
      },
      recommendedPassProb: 0,
      cardPassProb: 0,
      cardExpectedHits: 0,
    };
  }

  const teamIndexById = new Map(teamIds.map((id, idx) => [id, idx]));
  const probDefault = new Float64Array(256);
  const probDecider = new Float64Array(256);

  // Precompute all 16x15 veto-adjusted matchup odds once before the 10k loop
  for (let i = 0; i < 16; i += 1) {
    const idA = teamIds[i];
    const rA = ratings[idA]?.activeRating ?? 1600;
    for (let j = 0; j < 16; j += 1) {
      if (i === j) continue;
      const idB = teamIds[j];
      const rB = ratings[idB]?.activeRating ?? 1600;
      const higherSeedIsA = i < j;
      probDefault[i * 16 + j] = seriesWinProbability(
        idA,
        idB,
        rA,
        rB,
        stage.defaultFormat,
        modelMode,
        mapPools,
        higherSeedIsA,
      ).winProbA;
      probDecider[i * 16 + j] = seriesWinProbability(
        idA,
        idB,
        rA,
        rB,
        stage.deciderFormat,
        modelMode,
        mapPools,
        higherSeedIsA,
      ).winProbA;
    }
  }

  interface IndexedFixedMatch {
    a: number;
    b: number;
    winner: number;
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
    hashSeed(`${stage.id}:${modelMode}:${teamIds.join(',')}:${fixedMatches.length}:${iterations}`),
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
          const isDecider = fm.isDecider || wins[fm.a] === 2 || losses[fm.a] === 2;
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
            return a - b;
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
  modelMode?: ModelMode;
  mapPools?: MapPoolDataset | null;
  card?: PlayoffPickEmCard | null;
  iterations?: number;
}

function dedupeCandidates(list: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of list) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out.length > 0 ? out : [-1];
}

export function simulatePlayoffs(options: SimulatePlayoffsOptions): PlayoffSimulationResult {
  const {
    matches,
    ratings,
    modelMode = 'live',
    mapPools = null,
    card = null,
    iterations = 10000,
  } = options;

  const byBucket = new Map(matches.map((m) => [m.bucket, m]));
  const qfBuckets = ['QF1', 'QF2', 'QF3', 'QF4'] as const;
  const teamSet = new Set<string>();

  for (const m of matches) {
    if (m.teamAId) teamSet.add(m.teamAId);
    if (m.teamBId) teamSet.add(m.teamBId);
  }

  const teamList = Array.from(teamSet);
  const n = teamList.length;
  const teamIndexById = new Map(teamList.map((id, idx) => [id, idx]));
  const toIdx = (id: string | null | undefined): number =>
    id ? (teamIndexById.get(id) ?? -1) : -1;
  const toId = (idx: number): string | null => (idx >= 0 ? (teamList[idx] ?? null) : null);

  if (n === 0) {
    return {
      iterations: 0,
      teamOdds: {},
      recommendedCard: {
        qfWinners: [null, null, null, null],
        sfWinners: [null, null],
        champion: null,
      },
      qfPassProb: 0,
      sfPassProb: 0,
      gfPassProb: 0,
      twoOfThreeProb: 0,
    };
  }

  // Precompute BO3 and BO5 veto-adjusted matrices once before Monte Carlo loop
  const bo3Matrix = new Float64Array(n * n);
  const bo5Matrix = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    const idA = teamList[i];
    const rA = ratings[idA]?.activeRating ?? 1600;
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const idB = teamList[j];
      const rB = ratings[idB]?.activeRating ?? 1600;
      const higherSeedIsA = rA >= rB;
      bo3Matrix[i * n + j] = seriesWinProbability(
        idA,
        idB,
        rA,
        rB,
        'BO3',
        modelMode,
        mapPools,
        higherSeedIsA,
      ).winProbA;
      bo5Matrix[i * n + j] = seriesWinProbability(
        idA,
        idB,
        rA,
        rB,
        'BO5',
        modelMode,
        mapPools,
        higherSeedIsA,
      ).winProbA;
    }
  }

  const sf1Real = byBucket.get('SF1');
  const sf2Real = byBucket.get('SF2');
  const gfReal = byBucket.get('GF');

  const outcomes = new Int8Array(iterations * 7);
  const sfHits = new Int32Array(n);
  const gfHits = new Int32Array(n);
  const champHits = new Int32Array(n);

  const qfResolved = qfBuckets.map((b) => {
    const m = byBucket.get(b);
    return {
      a: toIdx(m?.teamAId),
      b: toIdx(m?.teamBId),
      winner: toIdx(m?.winnerId),
    };
  });

  const sf1AInit = toIdx(sf1Real?.teamAId);
  const sf1BInit = toIdx(sf1Real?.teamBId);
  const sf1WinInit = toIdx(sf1Real?.winnerId);

  const sf2AInit = toIdx(sf2Real?.teamAId);
  const sf2BInit = toIdx(sf2Real?.teamBId);
  const sf2WinInit = toIdx(sf2Real?.winnerId);

  const gfAInit = toIdx(gfReal?.teamAId);
  const gfBInit = toIdx(gfReal?.teamBId);
  const gfWinInit = toIdx(gfReal?.winnerId);

  const rng = createPrng(hashSeed(`playoffs:${modelMode}:${teamList.join(',')}:${iterations}`));

  for (let run = 0; run < iterations; run += 1) {
    const base = run * 7;
    const qfWin = [-1, -1, -1, -1];

    for (let i = 0; i < 4; i += 1) {
      const q = qfResolved[i];
      if (q.winner >= 0) {
        qfWin[i] = q.winner;
      } else if (q.a >= 0 && q.b >= 0) {
        qfWin[i] = rng() < bo3Matrix[q.a * n + q.b] ? q.a : q.b;
      }
      outcomes[base + i] = qfWin[i];
      if (qfWin[i] >= 0) sfHits[qfWin[i]] += 1;
    }

    const s1A = sf1AInit >= 0 ? sf1AInit : qfWin[0];
    const s1B = sf1BInit >= 0 ? sf1BInit : qfWin[1];
    let sf1Win = sf1WinInit;
    if (sf1Win < 0 && s1A >= 0 && s1B >= 0) {
      sf1Win = rng() < bo3Matrix[s1A * n + s1B] ? s1A : s1B;
    }

    const s2A = sf2AInit >= 0 ? sf2AInit : qfWin[2];
    const s2B = sf2BInit >= 0 ? sf2BInit : qfWin[3];
    let sf2Win = sf2WinInit;
    if (sf2Win < 0 && s2A >= 0 && s2B >= 0) {
      sf2Win = rng() < bo3Matrix[s2A * n + s2B] ? s2A : s2B;
    }

    outcomes[base + 4] = sf1Win;
    outcomes[base + 5] = sf2Win;
    if (sf1Win >= 0) gfHits[sf1Win] += 1;
    if (sf2Win >= 0) gfHits[sf2Win] += 1;

    const fA = gfAInit >= 0 ? gfAInit : sf1Win;
    const fB = gfBInit >= 0 ? gfBInit : sf2Win;
    let champ = gfWinInit;
    if (champ < 0 && fA >= 0 && fB >= 0) {
      champ = rng() < bo5Matrix[fA * n + fB] ? fA : fB;
    }

    outcomes[base + 6] = champ;
    if (champ >= 0) champHits[champ] += 1;
  }

  const teamOdds: Record<string, PlayoffTeamOdds> = {};
  for (let i = 0; i < n; i += 1) {
    teamOdds[teamList[i]] = {
      teamId: teamList[i],
      makeSF: sfHits[i] / iterations,
      makeGF: gfHits[i] / iterations,
      champion: champHits[i] / iterations,
    };
  }

  const evalCard = (
    pQ0: number,
    pQ1: number,
    pQ2: number,
    pQ3: number,
    pS0: number,
    pS1: number,
    pC: number,
  ) => {
    let qfPass = 0;
    let sfPass = 0;
    let gfPass = 0;
    let twoOfThree = 0;

    for (let run = 0; run < iterations; run += 1) {
      const base = run * 7;
      let qfCorrect = 0;
      if (pQ0 >= 0 && outcomes[base + 0] === pQ0) qfCorrect += 1;
      if (pQ1 >= 0 && outcomes[base + 1] === pQ1) qfCorrect += 1;
      if (pQ2 >= 0 && outcomes[base + 2] === pQ2) qfCorrect += 1;
      if (pQ3 >= 0 && outcomes[base + 3] === pQ3) qfCorrect += 1;

      let sfCorrect = 0;
      if (pS0 >= 0 && outcomes[base + 4] === pS0) sfCorrect += 1;
      if (pS1 >= 0 && outcomes[base + 5] === pS1) sfCorrect += 1;

      const gfCorrect = pC >= 0 && outcomes[base + 6] === pC ? 1 : 0;

      const qOk = qfCorrect >= 2 ? 1 : 0;
      const sOk = sfCorrect >= 1 ? 1 : 0;
      qfPass += qOk;
      sfPass += sOk;
      gfPass += gfCorrect;
      if (qOk + sOk + gfCorrect >= 2) twoOfThree += 1;
    }

    return {
      qfPassProb: qfPass / iterations,
      sfPassProb: sfPass / iterations,
      gfPassProb: gfPass / iterations,
      twoOfThreeProb: twoOfThree / iterations,
    };
  };

  const qfCand = qfResolved.map((q) => {
    if (q.winner >= 0) return [q.winner];
    return dedupeCandidates([q.a, q.b].filter((x) => x >= 0));
  });

  let bestScore = -1;
  let bestPicks: [number, number, number, number, number, number, number] = [
    qfCand[0][0],
    qfCand[1][0],
    qfCand[2][0],
    qfCand[3][0],
    -1,
    -1,
    -1,
  ];

  for (const q0 of qfCand[0]) {
    for (const q1 of qfCand[1]) {
      const s0Cand =
        sf1WinInit >= 0
          ? [sf1WinInit]
          : sf1AInit >= 0 && sf1BInit >= 0
            ? dedupeCandidates([sf1AInit, sf1BInit])
            : dedupeCandidates([q0, q1].filter((x) => x >= 0));

      for (const q2 of qfCand[2]) {
        for (const q3 of qfCand[3]) {
          const s1Cand =
            sf2WinInit >= 0
              ? [sf2WinInit]
              : sf2AInit >= 0 && sf2BInit >= 0
                ? dedupeCandidates([sf2AInit, sf2BInit])
                : dedupeCandidates([q2, q3].filter((x) => x >= 0));

          for (const s0 of s0Cand) {
            for (const s1 of s1Cand) {
              const cCand =
                gfWinInit >= 0
                  ? [gfWinInit]
                  : gfAInit >= 0 && gfBInit >= 0
                    ? dedupeCandidates([gfAInit, gfBInit])
                    : dedupeCandidates([s0, s1].filter((x) => x >= 0));

              for (const c of cCand) {
                const metrics = evalCard(q0, q1, q2, q3, s0, s1, c);
                const expectedChallenges =
                  metrics.qfPassProb + metrics.sfPassProb + metrics.gfPassProb;
                const score =
                  expectedChallenges + metrics.gfPassProb * 0.01 + metrics.twoOfThreeProb * 0.001;

                if (score > bestScore) {
                  bestScore = score;
                  bestPicks = [q0, q1, q2, q3, s0, s1, c];
                }
              }
            }
          }
        }
      }
    }
  }

  const recommendedCard: PlayoffPickEmCard = {
    qfWinners: [
      toId(bestPicks[0]),
      toId(bestPicks[1]),
      toId(bestPicks[2]),
      toId(bestPicks[3]),
    ],
    sfWinners: [toId(bestPicks[4]), toId(bestPicks[5])],
    champion: toId(bestPicks[6]),
  };

  const activeCard = card ?? recommendedCard;
  const activeMetrics = evalCard(
    toIdx(activeCard.qfWinners[0]),
    toIdx(activeCard.qfWinners[1]),
    toIdx(activeCard.qfWinners[2]),
    toIdx(activeCard.qfWinners[3]),
    toIdx(activeCard.sfWinners[0]),
    toIdx(activeCard.sfWinners[1]),
    toIdx(activeCard.champion),
  );

  return {
    iterations,
    teamOdds,
    recommendedCard,
    qfPassProb: activeMetrics.qfPassProb,
    sfPassProb: activeMetrics.sfPassProb,
    gfPassProb: activeMetrics.gfPassProb,
    twoOfThreeProb: activeMetrics.twoOfThreeProb,
  };
}