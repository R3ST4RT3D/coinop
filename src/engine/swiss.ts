import type {
  MatchFormat,
  PlayoffPickEmCard,
  StageConfig,
  SwissPickEmCard,
  TournamentMatch,
} from '../types/tournament';

export type SwissFinishBucket = '3-0' | '3-1' | '3-2' | '2-3' | '1-3' | '0-3';
export type SlotStatus = 'empty' | 'alive' | 'clinched' | 'dead';

export interface SwissTeamStanding {
  teamId: string;
  initialSeed: number;
  wins: number;
  losses: number;
  buchholz: number;
  opponents: string[];
  status: 'active' | 'advanced' | 'eliminated';
  finalBucket: SwissFinishBucket | null;
}

export interface SwissRoundView {
  round: number;
  matches: TournamentMatch[];
  isComplete: boolean;
}

export interface SwissBracketState {
  rounds: SwissRoundView[];
  standings: Record<string, SwissTeamStanding>;
  rankedStandings: SwissTeamStanding[];
  advancingIds: string[];
  eliminatedIds: string[];
  isStageComplete: boolean;
}

/**
 * Official Valve CS2 Major 15-permutation priority table for 6-team Swiss pools
 * (0-indexed; 0 = highest Buchholz/seed, 5 = lowest).
 */
export const VALVE_6_TEAM_PERMUTATIONS: ReadonlyArray<
  ReadonlyArray<readonly [number, number]>
> = [
  [[0, 5], [1, 4], [2, 3]],
  [[0, 5], [1, 3], [2, 4]],
  [[0, 4], [1, 5], [2, 3]],
  [[0, 4], [1, 3], [2, 5]],
  [[0, 3], [1, 5], [2, 4]],
  [[0, 3], [1, 4], [2, 5]],
  [[0, 5], [1, 2], [3, 4]],
  [[0, 4], [1, 2], [3, 5]],
  [[0, 2], [1, 5], [3, 4]],
  [[0, 2], [1, 4], [3, 5]],
  [[0, 3], [1, 2], [4, 5]],
  [[0, 2], [1, 3], [4, 5]],
  [[0, 1], [2, 5], [3, 4]],
  [[0, 1], [2, 4], [3, 5]],
  [[0, 1], [2, 3], [4, 5]],
];

const FOUR_TEAM_PERMUTATIONS: ReadonlyArray<
  ReadonlyArray<readonly [number, number]>
> = [
  [[0, 3], [1, 2]],
  [[0, 2], [1, 3]],
  [[0, 1], [2, 3]],
];

function pairBacktrack(
  orderedIndices: number[],
  hasPlayed: (a: number, b: number) => boolean,
): Array<[number, number]> | null {
  if (orderedIndices.length === 0) return [];
  const first = orderedIndices[0];

  // Valve preference: pair highest seed against lowest eligible opponent first
  for (let i = orderedIndices.length - 1; i >= 1; i -= 1) {
    const candidate = orderedIndices[i];
    if (hasPlayed(first, candidate)) continue;

    const rest = orderedIndices.filter((_, idx) => idx !== 0 && idx !== i);
    const sub = pairBacktrack(rest, hasPlayed);
    if (sub !== null) {
      return [[first, candidate], ...sub];
    }
  }
  return null;
}

/**
 * Pairs an already-sorted Swiss record pool (sorted Buchholz DESC, seed ASC)
 * using Valve's deterministic rematch-avoidance rules.
 */
export function pairSwissPool(
  sortedIds: number[],
  hasPlayed: (a: number, b: number) => boolean,
): Array<[number, number]> {
  const n = sortedIds.length;
  if (n < 2) return [];

  if (n === 2) {
    return [[sortedIds[0], sortedIds[1]]];
  }

  if (n === 4) {
    for (const perm of FOUR_TEAM_PERMUTATIONS) {
      const ok = perm.every(([i, j]) => !hasPlayed(sortedIds[i], sortedIds[j]));
      if (ok) {
        return perm.map(([i, j]) => [sortedIds[i], sortedIds[j]]);
      }
    }
    return [
      [sortedIds[0], sortedIds[3]],
      [sortedIds[1], sortedIds[2]],
    ];
  }

  if (n === 6) {
    for (const perm of VALVE_6_TEAM_PERMUTATIONS) {
      const ok = perm.every(([i, j]) => !hasPlayed(sortedIds[i], sortedIds[j]));
      if (ok) {
        return perm.map(([i, j]) => [sortedIds[i], sortedIds[j]]);
      }
    }
    return [
      [sortedIds[0], sortedIds[5]],
      [sortedIds[1], sortedIds[4]],
      [sortedIds[2], sortedIds[3]],
    ];
  }

  const matched = pairBacktrack(sortedIds, hasPlayed);
  if (matched) return matched;

  // Fallback high-vs-low if every possible pairing contains a rematch
  const fallback: Array<[number, number]> = [];
  for (let i = 0; i < Math.floor(n / 2); i += 1) {
    fallback.push([sortedIds[i], sortedIds[n - 1 - i]]);
  }
  return fallback;
}

function getFinalBucket(wins: number, losses: number): SwissFinishBucket | null {
  if (wins === 3 && losses === 0) return '3-0';
  if (wins === 3 && losses === 1) return '3-1';
  if (wins === 3 && losses === 2) return '3-2';
  if (wins === 2 && losses === 3) return '2-3';
  if (wins === 1 && losses === 3) return '1-3';
  if (wins === 0 && losses === 3) return '0-3';
  return null;
}

function getSwissFormat(stage: StageConfig, wins: number, losses: number): MatchFormat {
  if (wins === 2 || losses === 2) return stage.deciderFormat;
  return stage.defaultFormat;
}

function updateBuchholz(standings: Record<string, SwissTeamStanding>): void {
  for (const team of Object.values(standings)) {
    let score = 0;
    for (const oppId of team.opponents) {
      const opp = standings[oppId];
      if (opp) {
        score += opp.wins - opp.losses;
      }
    }
    team.buchholz = score;
  }
}

export function sortStandings(list: SwissTeamStanding[]): SwissTeamStanding[] {
  return list.slice().sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.losses !== b.losses) return a.losses - b.losses;
    if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
    return a.initialSeed - b.initialSeed;
  });
}

/**
 * Builds the deterministic 5-round Swiss table from real locked matches + user picks.
 * Real locked matches always override user picks; downstream pairings regenerate automatically.
 */
export function buildSwissBracket(
  stage: StageConfig,
  userPicks: Record<string, string> = {},
  seedOverride?: string[],
): SwissBracketState {
  const seeds = (seedOverride && seedOverride.length === 16 ? seedOverride : stage.initialSeeds).slice(0, 16);
  const standings: Record<string, SwissTeamStanding> = {};
  const playedPairs = new Set<string>();

  seeds.forEach((teamId, idx) => {
    standings[teamId] = {
      teamId,
      initialSeed: idx + 1,
      wins: 0,
      losses: 0,
      buchholz: 0,
      opponents: [],
      status: 'active',
      finalBucket: null,
    };
  });

  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const rounds: SwissRoundView[] = [];
  let canGenerateNextRound = true;

  for (let round = 1; round <= 5; round += 1) {
    const realRoundMatches = stage.matches.filter((m) => m.round === round);
    const roundMatches: TournamentMatch[] = [];
    const scheduledTeams = new Set<string>();

    // 1. Always preserve real scheduled/finished matches for this round first
    for (const real of realRoundMatches) {
      if (real.teamAId) scheduledTeams.add(real.teamAId);
      if (real.teamBId) scheduledTeams.add(real.teamBId);

      const resolvedWinner = real.locked
        ? real.winnerId
        : userPicks[real.id] === real.teamAId || userPicks[real.id] === real.teamBId
          ? userPicks[real.id]
          : null;

      roundMatches.push({
        ...real,
        winnerId: resolvedWinner,
      });
    }

    // 2. Generate any remaining pairings for active teams if previous rounds are resolved
    if (canGenerateNextRound) {
      const unscheduledActive = Object.values(standings).filter(
        (s) => s.status === 'active' && !scheduledTeams.has(s.teamId),
      );

      if (round === 1 && unscheduledActive.length === 16) {
        // Valve CS2 Major Round 1 rule: #1 vs #9, #2 vs #10, ..., #8 vs #16
        const sortedR1 = unscheduledActive
          .slice()
          .sort((a, b) => a.initialSeed - b.initialSeed);
        for (let i = 0; i < 8; i += 1) {
          const teamA = sortedR1[i];
          const teamB = sortedR1[i + 8];
          const id = `${stage.id}-r1-0-0-${teamA.teamId}-vs-${teamB.teamId}`;
          const picked =
            userPicks[id] === teamA.teamId || userPicks[id] === teamB.teamId
              ? userPicks[id]
              : null;

          roundMatches.push({
            id,
            stageId: stage.id,
            round: 1,
            bucket: '0-0',
            format: stage.defaultFormat,
            teamAId: teamA.teamId,
            teamBId: teamB.teamId,
            scoreA: null,
            scoreB: null,
            winnerId: picked,
            status: 'upcoming',
            locked: false,
          });
        }
      } else if (unscheduledActive.length >= 2) {
        const pools = new Map<string, SwissTeamStanding[]>();
        for (const team of unscheduledActive) {
          const key = `${team.wins}-${team.losses}`;
          const list = pools.get(key) ?? [];
          list.push(team);
          pools.set(key, list);
        }

        const bucketOrder = Array.from(pools.keys()).sort((a, b) => {
          const [aw] = a.split('-').map(Number);
          const [bw] = b.split('-').map(Number);
          return bw - aw;
        });

        for (const bucket of bucketOrder) {
          const pool = sortStandings(pools.get(bucket) ?? []);
          const indexList = pool.map((_, idx) => idx);
          const paired = pairSwissPool(indexList, (idxA, idxB) =>
            playedPairs.has(pairKey(pool[idxA].teamId, pool[idxB].teamId)),
          );

          for (const [idxA, idxB] of paired) {
            const teamA = pool[idxA];
            const teamB = pool[idxB];
            const id = `${stage.id}-r${round}-${bucket}-${teamA.teamId}-vs-${teamB.teamId}`;
            const picked =
              userPicks[id] === teamA.teamId || userPicks[id] === teamB.teamId
                ? userPicks[id]
                : null;

            roundMatches.push({
              id,
              stageId: stage.id,
              round,
              bucket,
              format: getSwissFormat(stage, teamA.wins, teamA.losses),
              teamAId: teamA.teamId,
              teamBId: teamB.teamId,
              scoreA: null,
              scoreB: null,
              winnerId: picked,
              status: 'upcoming',
              locked: false,
            });
          }
        }
      }
    }

    // Apply winners from this round to standings
    let allResolved = roundMatches.length > 0;
    for (const match of roundMatches) {
      if (!match.teamAId || !match.teamBId || !match.winnerId) {
        allResolved = false;
        continue;
      }

      const teamA = standings[match.teamAId];
      const teamB = standings[match.teamBId];
      if (!teamA || !teamB) continue;

      playedPairs.add(pairKey(match.teamAId, match.teamBId));
      teamA.opponents.push(match.teamBId);
      teamB.opponents.push(match.teamAId);

      if (match.winnerId === match.teamAId) {
        teamA.wins += 1;
        teamB.losses += 1;
      } else {
        teamB.wins += 1;
        teamA.losses += 1;
      }

      for (const t of [teamA, teamB]) {
        if (t.wins >= 3) {
          t.status = 'advanced';
          t.finalBucket = getFinalBucket(t.wins, t.losses);
        } else if (t.losses >= 3) {
          t.status = 'eliminated';
          t.finalBucket = getFinalBucket(t.wins, t.losses);
        }
      }
    }

    updateBuchholz(standings);
    rounds.push({ round, matches: roundMatches, isComplete: allResolved });

    if (!allResolved) {
      canGenerateNextRound = false;
    }
  }

  const rankedStandings = sortStandings(Object.values(standings));
  const advancingIds = rankedStandings
    .filter((s) => s.status === 'advanced')
    .map((s) => s.teamId);
  const eliminatedIds = rankedStandings
    .filter((s) => s.status === 'eliminated')
    .map((s) => s.teamId);

  return {
    rounds,
    standings,
    rankedStandings,
    advancingIds,
    eliminatedIds,
    isStageComplete: advancingIds.length === 8 && eliminatedIds.length === 8,
  };
}

/**
 * Builds the interactive 8-team Playoff bracket (QF -> SF -> GF),
 * keeping real locked matches frozen and advancing user picks cleanly.
 */
export function buildPlayoffBracket(
  stage: StageConfig,
  userPicks: Record<string, string> = {},
  seedOverride?: string[],
): TournamentMatch[] {
  const cloned = stage.matches.map((m) => ({ ...m }));
  const byId = new Map(cloned.map((m) => [m.id, m]));

  // Optional seeding injection when simulating end-to-end from Stage 3
  if (seedOverride && seedOverride.length === 8) {
    const qfSeedPairs: Array<[string, number, number]> = [
      ['po-qf1', 0, 7],
      ['po-qf2', 3, 4],
      ['po-qf3', 1, 6],
      ['po-qf4', 2, 5],
    ];
    for (const [id, idxA, idxB] of qfSeedPairs) {
      const m = byId.get(id);
      if (m && !m.locked && !m.teamAId && !m.teamBId) {
        m.teamAId = seedOverride[idxA];
        m.teamBId = seedOverride[idxB];
      }
    }
  }

  // Process in round order so winners cascade QF -> SF -> GF
  const ordered = cloned.slice().sort((a, b) => a.round - b.round);
  for (const match of ordered) {
    const winner = match.locked
      ? match.winnerId
      : userPicks[match.id] &&
          (userPicks[match.id] === match.teamAId || userPicks[match.id] === match.teamBId)
        ? userPicks[match.id]
        : null;

    match.winnerId = winner;

    if (match.feedsInto) {
      const next = byId.get(match.feedsInto.matchId);
      if (next && !next.locked) {
        if (match.feedsInto.slot === 'A') {
          next.teamAId = winner;
        } else {
          next.teamBId = winner;
        }
      }
    }
  }

  return cloned;
}

/**
 * Evaluates Clinched (green) / Dead (red) / Alive (amber) statuses for a Swiss Pick'Em card
 * using ONLY real locked standings.
 */
export function evaluateSwissCardStatuses(
  realStandings: Record<string, SwissTeamStanding>,
  card: SwissPickEmCard,
): {
  threeZero: [SlotStatus, SlotStatus];
  advance: [SlotStatus, SlotStatus, SlotStatus, SlotStatus, SlotStatus, SlotStatus];
  zeroThree: [SlotStatus, SlotStatus];
  clinchedCount: number;
  deadCount: number;
} {
  let clinchedCount = 0;
  let deadCount = 0;

  const check30 = (teamId: string | null): SlotStatus => {
    if (!teamId) return 'empty';
    const s = realStandings[teamId];
    if (!s) return 'alive';
    if (s.wins === 3 && s.losses === 0) {
      clinchedCount += 1;
      return 'clinched';
    }
    if (s.losses >= 1) {
      deadCount += 1;
      return 'dead';
    }
    return 'alive';
  };

  const checkAdv = (teamId: string | null): SlotStatus => {
    if (!teamId) return 'empty';
    const s = realStandings[teamId];
    if (!s) return 'alive';
    if (s.wins === 3 && (s.losses === 1 || s.losses === 2)) {
      clinchedCount += 1;
      return 'clinched';
    }
    if ((s.wins === 3 && s.losses === 0) || s.losses >= 3) {
      deadCount += 1;
      return 'dead';
    }
    return 'alive';
  };

  const check03 = (teamId: string | null): SlotStatus => {
    if (!teamId) return 'empty';
    const s = realStandings[teamId];
    if (!s) return 'alive';
    if (s.losses === 3 && s.wins === 0) {
      clinchedCount += 1;
      return 'clinched';
    }
    if (s.wins >= 1) {
      deadCount += 1;
      return 'dead';
    }
    return 'alive';
  };

  return {
    threeZero: [check30(card.threeZero[0]), check30(card.threeZero[1])],
    advance: [
      checkAdv(card.advance[0]),
      checkAdv(card.advance[1]),
      checkAdv(card.advance[2]),
      checkAdv(card.advance[3]),
      checkAdv(card.advance[4]),
      checkAdv(card.advance[5]),
    ],
    zeroThree: [check03(card.zeroThree[0]), check03(card.zeroThree[1])],
    clinchedCount,
    deadCount,
  };
}

/**
 * Evaluates Clinched / Dead / Alive statuses for a Playoff Pick'Em card
 * using ONLY real locked Playoff matches.
 */
export function evaluatePlayoffCardStatuses(
  realPlayoffMatches: TournamentMatch[],
  card: PlayoffPickEmCard,
): {
  qf: [SlotStatus, SlotStatus, SlotStatus, SlotStatus];
  sf: [SlotStatus, SlotStatus];
  champion: SlotStatus;
} {
  const byBucket = new Map(realPlayoffMatches.map((m) => [m.bucket, m]));
  const eliminated = new Set<string>();

  for (const m of realPlayoffMatches) {
    if (m.locked && m.winnerId && m.teamAId && m.teamBId) {
      eliminated.add(m.winnerId === m.teamAId ? m.teamBId : m.teamAId);
    }
  }

  const evalSlot = (bucket: string, pickedId: string | null): SlotStatus => {
    if (!pickedId) return 'empty';
    const match = byBucket.get(bucket);
    if (match?.locked && match.winnerId) {
      return match.winnerId === pickedId ? 'clinched' : 'dead';
    }
    if (eliminated.has(pickedId)) return 'dead';
    return 'alive';
  };

  return {
    qf: [
      evalSlot('QF1', card.qfWinners[0]),
      evalSlot('QF2', card.qfWinners[1]),
      evalSlot('QF3', card.qfWinners[2]),
      evalSlot('QF4', card.qfWinners[3]),
    ],
    sf: [evalSlot('SF1', card.sfWinners[0]), evalSlot('SF2', card.sfWinners[1])],
    champion: evalSlot('GF', card.champion),
  };
}

/**
 * Converts a completed (or partially simulated) Swiss bracket into a Pick'Em card
 * for the one-click "Apply Bracket to My Pick'Em" action.
 */
export function swissBracketToPickEmCard(bracket: SwissBracketState): SwissPickEmCard {
  const threeZero = bracket.rankedStandings
    .filter((s) => s.finalBucket === '3-0')
    .map((s) => s.teamId)
    .slice(0, 2);

  const advance = bracket.rankedStandings
    .filter((s) => s.finalBucket === '3-1' || s.finalBucket === '3-2')
    .map((s) => s.teamId)
    .slice(0, 6);

  const zeroThree = bracket.rankedStandings
    .filter((s) => s.finalBucket === '0-3')
    .map((s) => s.teamId)
    .slice(0, 2);

  return {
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
}