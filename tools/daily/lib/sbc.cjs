const { loadCores, readVersionFile } = require('./context.cjs');
const { sbcSpawn } = require('./workers.cjs');

/**
 * Which SBC of the version in use keep their stored (frozen) solution and which have to be solved now. Solutions are
 * frozen: an SBC is solved once, with the cards of the day it first appears, and keeps that squad while its definition
 * (formation, description, conditions, slots) is unchanged, whatever new cards come out (see src/engine/sbcSolutions.ts).
 * Pending = new SBC, changed definition, a stored card gone, or no earlier file. The earlier files are the one of the
 * version in use (a day without new data) and the one of the previous version, newest first.
 * `force` (--force, the workflow's manual `force_all`) is the explicit escape hatch: it ignores every stored solution and
 * re-solves (and re-freezes) every SBC with today's cards.
 * Reads only. Returns { players, formations, sbcs, entries (Map id -> kept entry), pending ([{ sbcId }]), upgraded }.
 * `daily` defaults to dist/daily.cjs (tests pass the source module).
 */
async function planSbc({ io, dir, previousDir, force, daily = loadCores().daily }) {
  const [players, formations, sbcData] = await Promise.all(['players.json', 'formations.json', 'sbcs.json'].map((f) => readVersionFile(io, dir, f)));
  if (![players, formations, sbcData].every(Boolean)) throw new Error('faltan datos de la versión en uso');
  const sbcs = daily.listSbcs(sbcData);
  const cards = daily.rowsToPlayers(players.cols, players.rows);
  const files = force ? [] : await Promise.all([dir, previousDir].filter(Boolean).map((d) => io.store.readJson(`${d}/sbc_solutions.json`)));
  const plan = daily.planSbcReuse(files, cards, formations, sbcs, daily.todayUtc());
  return { players, formations, sbcs, entries: plan.entries, pending: plan.pending.map((sbcId) => ({ sbcId })), upgraded: plan.upgraded };
}

/**
 * sbc_solutions.json of the version in use: the frozen solutions kept, plus every pending SBC solved like the SBC page
 * does (default seed, 36000 iterations) with today's cards. SBC no longer in sbcs.json are dropped.
 */
async function computeSbc({ io, dir, previousDir, jobs, force, log }) {
  const { daily } = loadCores();
  const { players, formations, sbcs, entries, pending, upgraded } = await planSbc({ io, dir, previousDir, force, daily });
  const times = {};
  const reused = entries.size;
  const starts = new Map();
  const solvedAt = daily.todayUtc();
  const spawn = sbcSpawn({ players, formations, sbcs: pending.map((t) => sbcs.find((s) => s.id === t.sbcId)), solvedAt });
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
  const summary = `${reused} fijados (${upgraded} pasados al formato fijo), ${pending.length} calculados`;
  log(`  sbc: ${sbcs.length} SBC (${summary})`);
  return {
    status: 'done', message: `${sbcs.length} SBC: ${summary}`, total: sbcs.length, reused, upgraded,
    computed: pending.length, totalMs: Date.now() - began, sumMs: solved.reduce((a, b) => a + b, 0), maxMs: Math.max(0, ...solved), taskMs: times,
  };
}

module.exports = { computeSbc, planSbc };
