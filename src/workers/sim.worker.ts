import { runSwissMonteCarlo, type SwissMonteCarloResult } from '../engine/montecarlo';
import {
  analyzeCollisions,
  computeRootingGuide,
  evaluatePickEmCard,
  optimizePickEmCard,
} from '../engine/optimizer';
import { solvePlayoffs } from '../engine/playoffs';
import { createInitialSwissState } from '../engine/swiss';
import type { WorkerRequest, WorkerResponse } from './protocol';

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
}

const ctx = globalThis as unknown as WorkerScope;

let cachedMcF: SwissMonteCarloResult | null = null;
let cachedMcM: SwissMonteCarloResult | null = null;

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  try {
    if (req.type === 'RUN_SIMULATION') {
      const start = performance.now();
      const {
        teams,
        mapPool,
        formatConfig,
        numSims,
        formShockStdDev,
        seed,
        activeCard,
        initialState,
        lockedCurrentRoundWinners,
        engineConfig,
      } = req.payload;

      const mcF = runSwissMonteCarlo(teams, mapPool, formatConfig, {
        numSims,
        model: 'fundamental',
        formShockStdDev,
        seed,
        initialState,
        lockedCurrentRoundWinners,
        config: engineConfig,
      });

      const mcM = runSwissMonteCarlo(teams, mapPool, formatConfig, {
        numSims,
        model: 'market',
        formShockStdDev,
        seed: seed + 10007,
        initialState,
        lockedCurrentRoundWinners,
        config: engineConfig,
      });

      cachedMcF = mcF;
      cachedMcM = mcM;

      const stateForRadar = initialState ?? createInitialSwissState(teams);
      const activeCardFundamental = evaluatePickEmCard(activeCard, mcF, engineConfig);
      const activeCardMarket = evaluatePickEmCard(activeCard, mcM, engineConfig);
      const activeCardCollisions = analyzeCollisions(
        activeCard,
        mcF,
        stateForRadar,
        formatConfig,
        engineConfig,
      );

      const optimalPassRateFundamental = optimizePickEmCard(mcF, {
        objective: 'passRate',
        mcSecondary: mcM,
        config: engineConfig,
      });
      const optimalPassRateMarket = optimizePickEmCard(mcM, {
        objective: 'passRate',
        mcSecondary: mcF,
        config: engineConfig,
      });
      const optimalMinimax = optimizePickEmCard(mcF, {
        objective: 'minimax',
        mcSecondary: mcM,
        config: engineConfig,
      });

      ctx.postMessage({
        id: req.id,
        ok: true,
        type: 'RUN_SIMULATION',
        data: {
          numSims,
          elapsedMs: performance.now() - start,
          fundamentalOdds: mcF.teamOdds,
          marketOdds: mcM.teamOdds,
          activeCardFundamental,
          activeCardMarket,
          activeCardCollisions,
          optimalPassRateFundamental,
          optimalPassRateMarket,
          optimalMinimax,
        },
      });
      return;
    }

    if (req.type === 'EVALUATE_CARD') {
      if (!cachedMcF || !cachedMcM) {
        throw new Error('No simulation cached yet. Run RUN_SIMULATION first.');
      }
      const start = performance.now();
      const { card, currentState, formatConfig, engineConfig } = req.payload;

      ctx.postMessage({
        id: req.id,
        ok: true,
        type: 'EVALUATE_CARD',
        data: {
          fundamental: evaluatePickEmCard(card, cachedMcF, engineConfig),
          market: evaluatePickEmCard(card, cachedMcM, engineConfig),
          collisions: analyzeCollisions(card, cachedMcF, currentState, formatConfig, engineConfig),
          elapsedMs: performance.now() - start,
        },
      });
      return;
    }

    if (req.type === 'COMPUTE_ROOTING') {
      const {
        card,
        teams,
        currentState,
        mapPool,
        formatConfig,
        model,
        simsPerBranch,
        formShockStdDev,
        seed,
        lockedCurrentRoundWinners,
        engineConfig,
      } = req.payload;

      const impacts = computeRootingGuide(
        card,
        teams,
        currentState,
        mapPool,
        formatConfig,
        {
          model,
          simsPerBranch,
          formShockStdDev,
          seed,
          lockedCurrentRoundWinners,
          config: engineConfig,
        },
      );

      ctx.postMessage({
        id: req.id,
        ok: true,
        type: 'COMPUTE_ROOTING',
        data: impacts,
      });
      return;
    }

    if (req.type === 'SOLVE_PLAYOFFS') {
      const { seededTeams, mapPool, model, grandFinalFormat, lockedWinners, engineConfig } =
        req.payload;
      const result = solvePlayoffs(seededTeams, mapPool, {
        model,
        grandFinalFormat,
        lockedWinners,
        config: engineConfig,
      });

      ctx.postMessage({
        id: req.id,
        ok: true,
        type: 'SOLVE_PLAYOFFS',
        data: result,
      });
      return;
    }
  } catch (err) {
    ctx.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};