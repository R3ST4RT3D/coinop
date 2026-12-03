export type MapName = string;

export type MatchFormat = 'bo1' | 'bo3' | 'bo5';

export type PoolKey =
  | '0-0'
  | '1-0'
  | '0-1'
  | '2-0'
  | '1-1'
  | '0-2'
  | '2-1'
  | '1-2'
  | '2-2';

export type StageFormatConfig = Record<PoolKey, MatchFormat>;

export const STAGE_1_2_FORMAT: StageFormatConfig = {
  '0-0': 'bo1',
  '1-0': 'bo1',
  '0-1': 'bo1',
  '1-1': 'bo1',
  '2-0': 'bo3',
  '0-2': 'bo3',
  '2-1': 'bo3',
  '1-2': 'bo3',
  '2-2': 'bo3',
};

export const STAGE_3_FORMAT: StageFormatConfig = {
  '0-0': 'bo3',
  '1-0': 'bo3',
  '0-1': 'bo3',
  '1-1': 'bo3',
  '2-0': 'bo3',
  '0-2': 'bo3',
  '2-1': 'bo3',
  '1-2': 'bo3',
  '2-2': 'bo3',
};

export const DEFAULT_MAP_POOL: readonly MapName[] = [
  'Ancient',
  'Anubis',
  'Cache',
  'Dust2',
  'Inferno',
  'Mirage',
  'Nuke',
] as const;

export interface MapRecord {
  wins: number;
  losses: number;
}

export interface TeamBadge {
  tag: string;
  primary: string;
  accent: string;
}

export interface TeamProfile {
  id: string;
  name: string;
  badge: TeamBadge;
  initialSeed: number;
  marketRating: number;
  fundamentalRating: number;
  standInPenalty?: number;
  formOffset?: number;
  /** Optional explicit Elo map offsets; if omitted, derived from mapRecords */
  mapOffsets: Partial<Record<MapName, number>>;
  /** Optional raw W-L map records (e.g. last 3 months) for data-driven map strength */
  mapRecords?: Partial<Record<MapName, MapRecord>>;
}

export interface SwissTeamState {
  id: string;
  initialSeed: number;
  wins: number;
  losses: number;
  opponents: string[];
}

export interface SwissMatch {
  round: number;
  pool: PoolKey;
  format: MatchFormat;
  teamAId: string;
  teamBId: string;
  winnerId?: string;
}

export interface SwissState {
  round: number;
  teams: Record<string, SwissTeamState>;
  matches: SwissMatch[];
}

export interface VetoStep {
  actor: 'A' | 'B' | 'DECIDER';
  teamId: string | null;
  action: 'ban' | 'pick' | 'decider';
  map: MapName;
  teamAWinProb: number;
}

export interface VetoResult {
  format: MatchFormat;
  higherSeedId: string;
  lowerSeedId: string;
  higherSeedRole: 'A' | 'B';
  playedMaps: MapName[];
  mapWinProbsForHigherSeed: number[];
  seriesWinProbForHigherSeed: number;
  steps: VetoStep[];
}

export interface PickEmCard {
  threeZero: string[];
  advance: string[];
  zeroThree: string[];
}