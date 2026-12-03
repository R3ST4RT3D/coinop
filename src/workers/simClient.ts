import type { RootingMatchImpact } from '../engine/optimizer';
import type { PlayoffSimulationResult } from '../engine/playoffs';
import type {
  ComputeRootingPayload,
  EvaluateCardPayload,
  EvaluatedCardSnapshot,
  RunSimulationPayload,
  SimulationSnapshot,
  SolvePlayoffsPayload,
  WorkerRequest,
  WorkerResponse,
} from './protocol';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export class CoinopWorkerClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  constructor() {
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const call = this.pending.get(res.id);
      if (!call) return;
      this.pending.delete(res.id);

      if (res.ok) {
        call.resolve(res.data);
      } else {
        call.reject(new Error(res.error));
      }
    };

    this.worker.onerror = (err) => {
      const error = new Error(err.message || 'Web Worker crashed');
      for (const call of this.pending.values()) {
        call.reject(error);
      }
      this.pending.clear();
    };
  }

  private send<T>(request: WorkerRequest): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request.id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.worker.postMessage(request);
    });
  }

  runSimulation(payload: RunSimulationPayload): Promise<SimulationSnapshot> {
    return this.send<SimulationSnapshot>({
      id: this.nextId++,
      type: 'RUN_SIMULATION',
      payload,
    });
  }

  evaluateCard(payload: EvaluateCardPayload): Promise<EvaluatedCardSnapshot> {
    return this.send<EvaluatedCardSnapshot>({
      id: this.nextId++,
      type: 'EVALUATE_CARD',
      payload,
    });
  }

  computeRooting(payload: ComputeRootingPayload): Promise<RootingMatchImpact[]> {
    return this.send<RootingMatchImpact[]>({
      id: this.nextId++,
      type: 'COMPUTE_ROOTING',
      payload,
    });
  }

  solvePlayoffs(payload: SolvePlayoffsPayload): Promise<PlayoffSimulationResult> {
    return this.send<PlayoffSimulationResult>({
      id: this.nextId++,
      type: 'SOLVE_PLAYOFFS',
      payload,
    });
  }

  terminate(): void {
    this.worker.terminate();
    this.pending.clear();
  }
}