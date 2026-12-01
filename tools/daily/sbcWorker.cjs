const { parentPort, workerData } = require('node:worker_threads');

/** Worker thread of the SBC solutions: builds the solver once (workerData = { daily: path of dist/daily.cjs, job }), then answers { type: 'poolTask' } messages. */
let solve;
try {
  solve = require(workerData.daily).createSbcSolver(workerData.job);
} catch (err) {
  parentPort.postMessage({ type: 'poolError', id: -1, message: err instanceof Error ? err.message : String(err) });
}
if (solve) {
  parentPort.on('message', (request) => {
    if (request && request.type === 'poolTask') solve(request, (reply) => parentPort.postMessage(reply));
  });
}
