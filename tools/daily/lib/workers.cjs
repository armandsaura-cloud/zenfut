const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { repoRoot, DIST } = require('./context.cjs');

/** Worker-thread spawner of the Fatal / Best jobs (electron/fatalSquadsWorker.cjs, the same workers the app uses). */
function squadsSpawn() {
  const { createNodeSpawn } = require('../../../electron/fatalSpawn.cjs');
  return createNodeSpawn({
    workerFile: path.join(repoRoot, 'electron', 'fatalSquadsWorker.cjs'), coreFile: path.join(DIST, 'updater.cjs'),
  });
}

/** Spawner for the SBC pool: `spawnSbc(job)` gives the `spawn` function of runPool. Same event shape as createNodeSpawn. */
function sbcSpawn(job) {
  return (events) => {
    const worker = new Worker(path.join(__dirname, '..', 'sbcWorker.cjs'), { workerData: { daily: path.join(DIST, 'daily.cjs'), job } });
    worker.on('message', (reply) => events.onReply(reply));
    worker.once('error', (err) => events.onFailure(err instanceof Error ? err.message : String(err)));
    worker.once('exit', (code) => events.onFailure(`el cálculo terminó con código ${code}`));
    return { post: (request) => worker.postMessage(request), terminate: () => { worker.terminate().catch(() => undefined); } };
  };
}

module.exports = { squadsSpawn, sbcSpawn };
