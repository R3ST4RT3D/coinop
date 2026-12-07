export type ModelMode = 'live' | 'pre-major';
export type MatchFormat = 'BO1' | 'BO3' | 'BO5';
export type MatchStatus = 'upcoming' | 'live' | 'finished';
export type StageId = 'stage1' | 'stage2' | 'stage3' | 'playoffs';
export type StageType = 'swiss' | 'playoffs';

export interface Team {
  id: string;
  name: string;
  shortName: string;
  logo?: string;
  preMajorVrs: number;
  vrsRank: number;
  entryStage: 'stage1' | 'stage2' | 'stage3';
  /** Cached opponent-weighted 60-day pre-Major form adjustment (capped +/-35 Elo). */
  preMajorFormElo?: number;
  preMajorFormMatches?: number;
  preMajorFormSyncedAt?: string;
  /** Optional negative Elo adjustment for confirmed stand-ins (hidden from UI). */
  rosterPenaltyElo?: number;
}

export interface MapScore {
  map?: string;
  scoreA: number;
  scoreB: number;
}

export interface TournamentMatch {
  id: string;
  pandascoreId?: number;
  stageId: StageId;
  /** Swiss: 1–5 | Playoffs: 1 = QF, 2 = SF, 3 = GF */
  round: number;
  /** Swiss: '0-0'..'2-2' | Playoffs: 'QF1'..'QF4', 'SF1', 'SF2', 'GF' */
  bucket: string;
  format: MatchFormat;
  teamAId: string | null;
  teamBId: string | null;
  scoreA: number | null;
  scoreB: number | null;
  mapScores?: MapScore[];
  winnerId: string | null;
  status: MatchStatus;
  /** True when the real match has finished; prevents user overrides. */
  locked: boolean;
  scheduledAt?: string;
  feedsInto?: {
    matchId: string;
    slot: 'A' | 'B';
  };
}

export interface StageConfig {
  id: StageId;
  name: string;
  type: StageType;
  status: 'upcoming' | 'active' | 'completed';
  defaultFormat: MatchFormat;
  deciderFormat: MatchFormat;
  /** Ordered team IDs (#1–#16 for Swiss, #1–#8 for Playoffs). */
  initialSeeds: string[];
  /** Fixed top-8 invite IDs for Stage 2 and Stage 3 (qualifiers fill #9–#16). */
  directInviteIds?: string[];
  matches: TournamentMatch[];
}

export interface TournamentData {
  id: string;
  name: string;
  version: 2;
  lastUpdated: string;
  activeWindow: {
    startDate: string;
    endDate: string;
  };
  pandascore?: {
    seriesSlug?: string;
    tournamentIds?: Partial<Record<StageId, number>>;
  };
  teams: Record<string, Team>;
  stages: Record<StageId, StageConfig>;
}

export interface TeamMapRecord {
  played: number;
  wins: number;
  roundsFor: number;
  roundsAgainst: number;
  firstBans: number;
  firstPicks: number;
}

export interface TeamMapPool {
  totalMaps: number;
  totalVetoes: number;
  maps: Record<string, TeamMapRecord>;
}

export interface MapPoolDataset {
  tournamentId: string;
  lastUpdated: string;
  source: string;
  activeMapPool: string[];
  liquipediaPages?: string[];
  teams: Record<string, TeamMapPool>;
}

export interface SwissPickEmCard {
  threeZero: [string | null, string | null];
  advance: [
    string | null,
    string | null,
    string | null,
    string | null,
    string | null,
    string | null,
  ];
  zeroThree: [string | null, string | null];
}

export interface PlayoffPickEmCard {
  qfWinners: [string | null, string | null, string | null, string | null];
  sfWinners: [string | null, string | null];
  champion: string | null;
}