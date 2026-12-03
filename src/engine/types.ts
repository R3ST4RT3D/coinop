export type MapName =
  | 'Ancient'
  | 'Anubis'
  | 'Cache'
  | 'Dust2'
  | 'Inferno'
  | 'Mirage'
  | 'Nuke'
  | 'Overpass'
  | 'Train'
  | 'Vertigo';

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

export interface TeamBadge {
  tag: string;       // 3-4 letter code, e.g. "FUR", "VIT"
  primary: string;   // Hex color for zero-copyright geometric badge
  accent: string;    // Secondary hex color
}

export interface TeamProfile {
  id: string;
  name: string;
  badge: TeamBadge;
  initialSeed: number;                     // 1..16 within the stage
  marketRating: number;                    // Model M Elo-equivalent rating
  fundamentalRating: number;               // Model F Elo-equivalent rating
  standInPenalty?: number;                 // Optional Elo penalty (positive = weaker)
  formOffset?: number;                     // User "Gut-Check" slider adjustment
  mapOffsets: Partial<Record<MapName, number>>; // Relative map strength (+/- Elo)
}

export interface SwissTeamState {
  id: string;
  initialSeed: number;
  wins: number;
  losses: number;
  opponents: string[]; // Team IDs already played in this stage
}

export interface SwissMatch {
  round: number;
  pool: PoolKey;
  format: MatchFormat;
  teamAId: string; // Higher seed going into the match
  teamBId: string; // Lower seed going into the match
  winnerId?: string;
}

export interface SwissState {
  round: number; // 1..5 (6 once stage is complete)
  teams: Record<string, SwissTeamState>;
  matches: SwissMatch[];
}

export interface VetoStep {
  actor: 'A' | 'B' | 'DECIDER';
  teamId: string | null;
  action: 'ban' | 'pick' | 'decider';
  map: MapName;
  teamAWinProb: number; // Higher-seed win probability on this map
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
  threeZero: [string, string];
  advance: [string, string, string, string, string, string];
  zeroThree: [string, string];
}