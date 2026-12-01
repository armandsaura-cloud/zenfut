const os = require('node:os');
const { Worker } = require('node:worker_threads');

/**
 * Worker threads for the Fatal squads pool (src/engine/taskPool.ts): `spawn(kind, job)` gives the pool's `spawn` function,
 * each call starts one thread running electron/fatalSquadsWorker.cjs. Shared by the headless update and tools/fatal_*.cjs.
 */
function createNodeSpawn({ workerFile, coreFile }) {
  return (kind, job) => (events) => {
    const worker = new Worker(workerFile, { workerData: { core: coreFile, kind, job } });
    worker.on('message', (reply) => events.onReply(reply));
    worker.once('error', (err) => events.onFailure(err instanceof Error ? err.message : String(err)));
    worker.once('exit', (code) => events.onFailure(`el cálculo terminó con código ${code}`));
    return {
      post: (request) => worker.postMessage(request),
      terminate: () => { worker.terminate().catch(() => undefined); },
    };
  };
}

/** Threads to use: --jobs N when given (>= 1), else all cores but one, at most 6. */
function nodePoolSize(core, requested) {
  const n = Number(requested);
  return Number.isInteger(n) && n >= 1 ? n : core.poolSize(os.cpus().length, false);
}

module.exports = { createNodeSpawn, nodePoolSize };
