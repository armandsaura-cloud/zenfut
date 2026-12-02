const { parentPort, workerData } = require('node:worker_threads');

/**
 * Worker thread of the Fatal squads (daily update and tools/fatal_*.cjs): one of several that solve plantillas in parallel.
 * workerData = { core: path of dist/updater.cjs, kind: 'default' | 'personal' | 'best', job }. On start it builds the plan of
 * the job once (the data is loaded once per worker); then, for each { type: 'poolTask', id, task: { mode, index } } message,
 * it solves that plantilla and replies { type: 'poolProgress' | 'poolDone' | 'poolError', id, ... } (see src/engine/taskPool.ts).
 * A plantilla never depends on another, so the result is the same whichever worker solves it.
 * kind 'sbc' (electron/sbcPrecompute.cjs): job = SbcJob, tasks { sbcId }, each answered with the frozen SBC entry.
 * Unpacked from app.asar (see "asarUnpack" in package.json) so a worker can load it.
 */
let solve;
try {
  const core = require(workerData.core);
  solve = workerData.kind === 'sbc' ? core.createSbcSolver(workerData.job) : core.createJobSolver(workerData.kind, workerData.job);
} catch (err) {
  parentPort.postMessage({ type: 'poolError', id: -1, message: err instanceof Error ? err.message : String(err) });
}
if (solve) {
  parentPort.on('message', (request) => {
    if (request && request.type === 'poolTask') solve(request, (reply) => parentPort.postMessage(reply));
  });
}
