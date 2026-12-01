import { raisedPlantillas } from '../engine/bestPersonalFloor';
import { bestContext } from '../engine/bestSquads';
import type { FloorMessage, FloorRequest } from './bestFloorProtocol';

/** Minimal typing of the dedicated worker scope (the project only loads the DOM lib). */
interface WorkerScope {
  postMessage(message: FloorMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<FloorRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;

scope.addEventListener('message', (event) => {
  const request = event.data;
  if (request.type !== 'floor') return;
  try {
    const ctx = bestContext(request.players, request.formations, request.evos, request.ltm);
    const raised = raisedPlantillas(ctx, request.fatal, request.squads, request.tags, request.personal);
    scope.postMessage({ type: 'result', raised });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
});
