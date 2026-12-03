import type { PartialEngineConfig } from '../engine/config';
import type {
  MapName,
  MatchFormat,
  PickEmCard,
  StageFormatConfig,
  SwissState,
  TeamProfile,
} from '../engine/types';
import type { TeamSwissOdds } from '../engine/montecarlo';
import type {
  CollisionReport,
  OptimizedPickEmResult,
  PickEmEvaluation,
  RootingMatchImpact,
} from '../engine/optimizer';
import type {
  PlayoffMatchId,
  PlayoffSimulationResult,
} from '../engine/playoffs';

export interface RunSimulationPayload {
  teams: TeamProfile[];
  mapPool: readonly MapName[];
  formatConfig: StageFormatConfig;
  numSims: number;
  formShockStdDev: number;
  seed: number;
  activeCard: PickEmCard;
  initialState?: SwissState;
  lockedCurrentRoundWinners?: Record<string, string>;
  engineConfig?: PartialEngineConfig;
}

export interface SimulationSnapshot {
  numSims: number;
  elapsedMs: number;
  fundamentalOdds: Record<string, TeamSwissOdds>;
  marketOdds: Record<string, TeamSwissOdds>;
  activeCardFundamental: PickEmEvaluation;
  activeCardMarket: PickEmEvaluation;
  activeCardCollisions: CollisionReport;
  optimalPassRateFundamental: OptimizedPickEmResult;
  optimalPassRateMarket: OptimizedPickEmResult;
  optimalMinimax: OptimizedPickEmResult;
}

export interface EvaluateCardPayload {
  card: PickEmCard;
  currentState?: SwissState;
  formatConfig?: StageFormatConfig;
  engineConfig?: PartialEngineConfig;
}

export interface EvaluatedCardSnapshot {
  fundamental: PickEmEvaluation;
  market: PickEmEvaluation;
  collisions: CollisionReport;
  elapsedMs: number;
}

export interface ComputeRootingPayload {
  card: PickEmCard;
  teams: TeamProfile[];
  currentState: SwissState;
  mapPool: readonly MapName[];
  formatConfig: StageFormatConfig;
  model: 'market' | 'fundamental';
  simsPerBranch: number;
  formShockStdDev: number;
  seed: number;
  lockedCurrentRoundWinners?: Record<string, string>;
  engineConfig?: PartialEngineConfig;
}

export interface SolvePlayoffsPayload {
  seededTeams: TeamProfile[];
  mapPool: readonly MapName[];
  model: 'market' | 'fundamental';
  grandFinalFormat: MatchFormat;
  lockedWinners?: Partial<Record<PlayoffMatchId, string>>;
  engineConfig?: PartialEngineConfig;
}

export type WorkerRequest =
  | { id: number; type: 'RUN_SIMULATION'; payload: RunSimulationPayload }
  | { id: number; type: 'EVALUATE_CARD'; payload: EvaluateCardPayload }
  | { id: number; type: 'COMPUTE_ROOTING'; payload: ComputeRootingPayload }
  | { id: number; type: 'SOLVE_PLAYOFFS'; payload: SolvePlayoffsPayload };

export type WorkerResponse =
  | { id: number; ok: true; type: 'RUN_SIMULATION'; data: SimulationSnapshot }
  | { id: number; ok: true; type: 'EVALUATE_CARD'; data: EvaluatedCardSnapshot }
  | { id: number; ok: true; type: 'COMPUTE_ROOTING'; data: RootingMatchImpact[] }
  | { id: number; ok: true; type: 'SOLVE_PLAYOFFS'; data: PlayoffSimulationResult }
  | { id: number; ok: false; error: string };