const fsp = require('node:fs/promises');
const path = require('node:path');
const { loadCores, readVersionFile } = require('./context.cjs');
const { squadsSpawn } = require('./workers.cjs');

/** The job (data files of the version in use, installed copies for the ones an update folder does not carry). */
async function bestJob(io, dir) {
  const [players, formations, fatal, evos, ltm] = await Promise.all(
    ['players.json', 'formations.json', 'fatal.json', 'evos.json', 'ltm.json'].map((file) => readVersionFile(io, dir, file)),
  );
  if (![players, formations, fatal, evos, ltm].every(Boolean)) throw new Error('faltan datos de la versión en uso');
  return { players, formations, fatal, evos, ltm };
}

/** The job, the automatic squads of the version and the plan (key included) of its Best squads. */
async function loadBestPlan(io, dir) {
  const { daily } = loadCores();
  const job = await bestJob(io, dir);
  const defaults = (await io.store.readJson(`${dir}/fatal_squads.json`)) ?? undefined;
  const plan = daily.planBestSquadsJob({ ...job, ...(defaults ? { defaults } : {}) });
  return { job, defaults, plan };
}

/**
 * What the Best file of the version in use needs: 'current' (fatal_best.json already has the plan's key), 'reuse' (the
 * previous version's file has it: `earlier` is carried over, nothing to compute) or 'compute' (the plantillas must be solved).
 * `force` always answers 'compute'. Reads only; `loaded` = a loadBestPlan result, to avoid reading twice.
 */
async function bestStatus({ io, dir, previousDir, force, loaded }) {
  const plan = loaded ?? (await loadBestPlan(io, dir));
  if (force) return { state: 'compute', ...plan };
  const existing = await io.store.readJson(`${dir}/fatal_best.json`);
  if (existing?.key === plan.plan.key) return { state: 'current', ...plan };
  // Same key in the previous version (only other files changed, e.g. the SBCs): nothing to compute, the file is carried over.
  const earlier = previousDir ? await io.store.readJson(`${previousDir}/fatal_best.json`) : null;
  if (earlier?.key === plan.plan.key) return { state: 'reuse', earlier, ...plan };
  return { state: 'compute', ...plan };
}

/**
 * The Best plantillas of the version in use. All of them -> versions/<v>/fatal_best.json (the file the app reads); a subset
 * (`previousDir` = the version before, whose file is reused when its key matches; `only` = parseOnly text, `shard` = "i/n") -> `<out>/fatal_best.shard-<label>.json` for `merge`. Returns what happened.
 */
async function computeBest({ io, dir, previousDir, jobs, force, only, shard, out, log }) {
  const { daily } = loadCores();
  const subset = Boolean(only || shard);
  const status = await bestStatus({ io, dir, previousDir, force: force || subset });
  const { job, defaults, plan } = status;
  if (status.state === 'current') return { status: 'skipped', message: 'fatal_best.json al día' };
  if (status.state === 'reuse') {
    await io.store.writeJson(`${dir}/fatal_best.json`, status.earlier);
    return { status: 'reused', message: 'fatal_best.json de la versión anterior (misma clave)' };
  }

  const all = daily.interleavedTasks(job.fatal);
  const wanted = only ? daily.parseOnly(only, job.fatal) : shard ? daily.parseShard(shard, job.fatal) : all;
  const entries = new Map();
  const starts = new Map();
  const ms = {};
  const pending = [];
  for (const task of wanted) {
    const known = plan.known(task.mode, task.index);
    if (known) entries.set(daily.taskId(task), known);
    else pending.push(task);
  }
  const workerJob = { ...job, resume: undefined, ...(defaults ? { defaults } : {}) };
  const spawn = squadsSpawn()('best', workerJob);
  const started = Date.now();
  const timedSpawn = (events) => {
    const worker = spawn(events);
    return { ...worker, post: (request) => { starts.set(daily.taskId(request.task), Date.now()); worker.post(request); } };
  };
  const run = daily.runPool({
    tasks: pending, size: jobs, spawn: timedSpawn,
    onResult: (task, entry) => {
      const id = daily.taskId(task);
      entries.set(id, entry);
      ms[id] = Date.now() - starts.get(id);
      log(`  best ${id} listo en ${Math.round(ms[id] / 1000)} s (${entries.size}/${wanted.length})`);
    },
  });
  await run.promise;
  const slots = daily.shardFile(plan.key, job.fatal, entries);
  const timing = { totalMs: Date.now() - started, taskMs: ms };
  if (subset) {
    const label = shard ? shard.replace('/', '-of-') : 'custom';
    const file = path.join(out, `fatal_best.shard-${label}.json`);
    await fsp.mkdir(out, { recursive: true });
    await fsp.writeFile(file, JSON.stringify({ ...slots, shard: { tasks: wanted.map(daily.taskId), ...timing } }));
    return { status: 'shard', message: `parte con ${wanted.length} plantillas -> ${path.basename(file)}`, ...timing };
  }
  await io.store.writeJson(`${dir}/fatal_best.json`, daily.mergeShards(plan, job.fatal, [slots]));
  return { status: 'done', message: 'fatal_best.json calculado', ...timing };
}

/** `merge`: the shard files -> versions/<v>/fatal_best.json (the same bytes an unsharded run gives). */
async function mergeBest({ io, dir, files }) {
  const { daily } = loadCores();
  const { job, plan } = await loadBestPlan(io, dir);
  const shards = await Promise.all(files.map(async (f) => JSON.parse(await fsp.readFile(f, 'utf-8'))));
  await io.store.writeJson(`${dir}/fatal_best.json`, daily.mergeShards(plan, job.fatal, shards));
  return { status: 'done', message: `fatal_best.json unido de ${files.length} partes` };
}

module.exports = { computeBest, mergeBest, bestStatus };
