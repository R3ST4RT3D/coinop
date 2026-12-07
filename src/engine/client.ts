import {
  simulatePlayoffs,
  simulateSwissStage,
  type PlayoffSimulationResult,
  type SimulatePlayoffsOptions,
  type SimulateSwissOptions,
  type SwissSimulationResult,
} from './simulator';
import type { WorkerRequest, WorkerResponse } from './worker';

interface PendingTask {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingTask>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const task = pending.get(msg.requestId);
      if (!task) return;
      pending.delete(msg.requestId);
      if (msg.ok) {
        task.resolve(msg.result);
      } else {
        task.reject(new Error(msg.error));
      }
    };
    workerInstance.onerror = (err) => {
      for (const task of pending.values()) {
        task.reject(err);
      }
      pending.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

export function runSwissSimulation(
  payload: SimulateSwissOptions,
): Promise<SwissSimulationResult> {
  const worker = getWorker();
  if (!worker) {
    return Promise.resolve(simulateSwissStage(payload));
  }

  return new Promise((resolve, reject) => {
    const requestId = nextRequestId++;
    pending.set(requestId, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    const req: WorkerRequest = {
      requestId,
      type: 'simulate-swiss',
      payload,
    };
    worker.postMessage(req);
  });
}

export function runPlayoffSimulation(
  payload: SimulatePlayoffsOptions,
): Promise<PlayoffSimulationResult> {
  const worker = getWorker();
  if (!worker) {
    return Promise.resolve(simulatePlayoffs(payload));
  }

  return new Promise((resolve, reject) => {
    const requestId = nextRequestId++;
    pending.set(requestId, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    const req: WorkerRequest = {
      requestId,
      type: 'simulate-playoffs',
      payload,
    };
    worker.postMessage(req);
  });
}