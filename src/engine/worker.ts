import {
  simulatePlayoffs,
  simulateSwissStage,
  type PlayoffSimulationResult,
  type SimulatePlayoffsOptions,
  type SimulateSwissOptions,
  type SwissSimulationResult,
} from './simulator';

export type WorkerRequest =
  | {
      requestId: number;
      type: 'simulate-swiss';
      payload: SimulateSwissOptions;
    }
  | {
      requestId: number;
      type: 'simulate-playoffs';
      payload: SimulatePlayoffsOptions;
    };

export type WorkerResponse =
  | {
      requestId: number;
      ok: true;
      type: 'simulate-swiss';
      result: SwissSimulationResult;
    }
  | {
      requestId: number;
      ok: true;
      type: 'simulate-playoffs';
      result: PlayoffSimulationResult;
    }
  | {
      requestId: number;
      ok: false;
      error: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === 'simulate-swiss') {
      const result = simulateSwissStage(message.payload);
      const response: WorkerResponse = {
        requestId: message.requestId,
        ok: true,
        type: 'simulate-swiss',
        result,
      };
      self.postMessage(response);
      return;
    }

    if (message.type === 'simulate-playoffs') {
      const result = simulatePlayoffs(message.payload);
      const response: WorkerResponse = {
        requestId: message.requestId,
        ok: true,
        type: 'simulate-playoffs',
        result,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const response: WorkerResponse = {
      requestId: message.requestId,
      ok: false,
      error: err instanceof Error ? err.message : 'Simulation worker error',
    };
    self.postMessage(response);
  }
};