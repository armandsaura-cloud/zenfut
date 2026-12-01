import { solveSbc } from '../engine/sbcSolver';
import type { SolveRequest, SolverMessage } from './sbcProtocol';

/** Minimal typing of the dedicated worker scope (the project only loads the DOM lib). */
interface WorkerScope {
  postMessage(message: SolverMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<SolveRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;

scope.addEventListener('message', (event) => {
  const request = event.data;
  if (request.type !== 'solve') return;
  try {
    const result = solveSbc(request.players, request.formations, request.sbc, {
      onProgress: (fraction) => scope.postMessage({ type: 'progress', fraction }),
    });
    scope.postMessage({ type: 'result', result });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
});
