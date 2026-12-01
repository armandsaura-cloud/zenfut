const { loadCores, readVersionFile } = require('./context.cjs');
const { sbcSpawn } = require('./workers.cjs');

/** The stored entries of earlier files whose key still matches (a deterministic solver: same key, same result). */
async function reusable(io, dirs) {
  const old = new Map();
  for (const dir of dirs.filter(Boolean)) {
    const file = await io.store.readJson(`${dir}/sbc_solutions.json`);
    for (const [id, entry] of Object.entries(file?.entries ?? {})) if (!old.has(entry.key)) old.set(entry.key, { id: Number(id), entry, solverFile: file });
  }
  return old;
}

/**
 * Which SBC of the version in use already have a stored solution (same key, same solver version) and which are pending.
 * Reads only. Returns { players, formations, sbcs, entries (Map id -> reused entry), pending ([{ sbcId }]) }.
 */
async function planSbc({ io, dir, previousDir, force }) {
  const { daily } = loadCores();
  const [players, formations, sbcData] = await Promise.all(['players.json', 'formations.json', 'sbcs.json'].map((f) => readVersionFile(io, dir, f)));
  if (![players, formations, sbcData].every(Boolean)) throw new Error('faltan datos de la versión en uso');
  const sbcs = daily.listSbcs(sbcData);
  const cards = daily.rowsToPlayers(players.cols, players.rows);
  const old = force ? new Map() : await reusable(io, [dir, previousDir]);
  const entries = new Map();
  const pending = [];
  for (const sbc of sbcs) {
    const key = daily.sbcInputKey(cards, formations, sbc);
    const hit = old.get(key);
    if (hit && hit.solverFile.solverVersion === daily.SBC_SOLVER_VERSION) entries.set(sbc.id, hit.entry);
    else pending.push({ sbcId: sbc.id });
  }
  return { players, formations, sbcs, entries, pending };
}

/** sbc_solutions.json of the version in use: every SBC of its sbcs.json solved like the SBC page does (default seed, 36000 iterations). */
async function computeSbc({ io, dir, previousDir, jobs, force, log }) {
  const { daily } = loadCores();
  const { players, formations, sbcs, entries, pending } = await planSbc({ io, dir, previousDir, force });
  const times = {};
  const reused = entries.size;
  const starts = new Map();
  const spawn = sbcSpawn({ players, formations, sbcs: pending.map((t) => sbcs.find((s) => s.id === t.sbcId)) });
  const timedSpawn = (events) => {
    const worker = spawn(events);
    return { ...worker, post: (request) => { starts.set(request.task.sbcId, Date.now()); worker.post(request); } };
  };
  const began = Date.now();
  if (pending.length) {
    await daily.runPool({
      tasks: pending, size: jobs, spawn: timedSpawn,
      onResult: (task, entry) => {
        entries.set(task.sbcId, entry);
        times[task.sbcId] = Date.now() - starts.get(task.sbcId);
      },
    }).promise;
  }
  await io.store.writeJson(`${dir}/sbc_solutions.json`, daily.buildSolutionsFile(entries));
  const solved = Object.values(times);
  log(`  sbc: ${sbcs.length} SBC (${reused} reutilizados, ${pending.length} calculados)`);
  return {
    status: 'done', message: `${sbcs.length} SBC: ${reused} reutilizados, ${pending.length} calculados`, total: sbcs.length, reused,
    computed: pending.length, totalMs: Date.now() - began, sumMs: solved.reduce((a, b) => a + b, 0), maxMs: Math.max(0, ...solved), taskMs: times,
  };
}

module.exports = { computeSbc, planSbc };
