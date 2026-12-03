import type { MatchFormat } from './types';

export interface EngineConfig {
  /** Logistic rating scale (400 = standard Elo; ~550-650 if using raw unscaled VRS points) */
  eloScale: number;
  /** Empirical Bayes prior weight (virtual maps at 50% WR) when deriving map offsets from W-L records */
  mapShrinkagePrior: number;
  /** Max Elo-equivalent swing for a 100% vs 50% map win rate */
  mapOffsetScale: number;
  pickEm: {
    passThreshold: number;   // Default: 5 correct picks to pass
    threeZeroSlots: number;  // Default: 2
    advanceSlots: number;    // Default: 6
    zeroThreeSlots: number;  // Default: 2
  };
  optimizer: {
    maxSwapIterations: number;
  };
  radar: {
    criticalCollisionProb: number; // Red alert threshold for 2-0 / 0-2 pair collision
    warningCollisionProb: number;  // Amber warning threshold
    cannibalizationProb: number;   // 3-0 rate at which an Advance pick is flagged
  };
  rooting: {
    minMeaningfulSwing: number;    // Ignore swings below this (e.g. 0.005 = 0.5%)
  };
  playoffs: {
    qfFormat: MatchFormat;
    sfFormat: MatchFormat;
    grandFinalFormat: MatchFormat;
    qfPassThreshold: number;
    sfPassThreshold: number;
  };
}

export type PartialEngineConfig = {
  eloScale?: number;
  mapShrinkagePrior?: number;
  mapOffsetScale?: number;
  pickEm?: Partial<EngineConfig['pickEm']>;
  optimizer?: Partial<EngineConfig['optimizer']>;
  radar?: Partial<EngineConfig['radar']>;
  rooting?: Partial<EngineConfig['rooting']>;
  playoffs?: Partial<EngineConfig['playoffs']>;
};

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  eloScale: 400,
  mapShrinkagePrior: 6,
  mapOffsetScale: 240,
  pickEm: {
    passThreshold: 5,
    threeZeroSlots: 2,
    advanceSlots: 6,
    zeroThreeSlots: 2,
  },
  optimizer: {
    maxSwapIterations: 30,
  },
  radar: {
    criticalCollisionProb: 0.35,
    warningCollisionProb: 0.15,
    cannibalizationProb: 0.25,
  },
  rooting: {
    minMeaningfulSwing: 0.005,
  },
  playoffs: {
    qfFormat: 'bo3',
    sfFormat: 'bo3',
    grandFinalFormat: 'bo5',
    qfPassThreshold: 2,
    sfPassThreshold: 1,
  },
};

export function resolveEngineConfig(overrides?: PartialEngineConfig): EngineConfig {
  if (!overrides) return DEFAULT_ENGINE_CONFIG;
  return {
    eloScale: overrides.eloScale ?? DEFAULT_ENGINE_CONFIG.eloScale,
    mapShrinkagePrior: overrides.mapShrinkagePrior ?? DEFAULT_ENGINE_CONFIG.mapShrinkagePrior,
    mapOffsetScale: overrides.mapOffsetScale ?? DEFAULT_ENGINE_CONFIG.mapOffsetScale,
    pickEm: { ...DEFAULT_ENGINE_CONFIG.pickEm, ...overrides.pickEm },
    optimizer: { ...DEFAULT_ENGINE_CONFIG.optimizer, ...overrides.optimizer },
    radar: { ...DEFAULT_ENGINE_CONFIG.radar, ...overrides.radar },
    rooting: { ...DEFAULT_ENGINE_CONFIG.rooting, ...overrides.rooting },
    playoffs: { ...DEFAULT_ENGINE_CONFIG.playoffs, ...overrides.playoffs },
  };
}