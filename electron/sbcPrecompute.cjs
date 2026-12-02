const { createLatestSaver } = require('./bestPrecompute.cjs');

/**
 * Precompute of the SBC solutions (sbc_solutions.json) by the app itself, for when no GitHub package brought them: a local
 * update (runUpdate on this PC) carries the solutions in use into the new version (runner.ts carrySbcSolutions) and this
 * solves only the SBC still without a usable entry (new, changed definition, a stored card gone), so the SBC page opens
 * them already solved. Same rules as the daily job (frozen entries, src/engine/sbcSolutions.ts planSbcReuse); the stored
 * files it reuses are the update's and the installed one, the update's first. Run after an update (open app and the
 * scheduled headless run) and at start-up (main.cjs); a no-op when every SBC already has its solution.
 * The result goes to versions/<current>/sbc_solutions.json; every solved SBC is saved at once, so a cancel (the user
 * opened the window during the headless run), a timeout or a power cut keeps the work and the next run goes on from there.
 * It never throws: problems become one line in update.log (`note`); nothing is logged when there was nothing to do.
 * Dependencies are injected: core() = dist/updater.cjs, runSolver(job, tasks, onResult) = a promise with cancel() that
 * solves the { sbcId } tasks on worker threads, readData(file) = a data file as the app sees it, readBundled(file) = the
 * installed one (throws when missing), store = the update store (readJson/writeJson), activeVersion() = the folder name of
 * the update in use (null when the installed data is in use), onSaved() = the file of the version in use changed.
 */
const FILE = 'sbc_solutions.json';
const errorText = (err) => (err instanceof Error ? err.message : String(err));

function createSbcPrecompute({ core, runSolver, readData, readBundled, store, activeVersion, note, onSaved = () => undefined }) {
  let running = null;
  let cancelled = false;

  const announce = async () => {
    try {
      await onSaved();
    } catch {
      // the page simply keeps the file it has until the next start
    }
  };

  async function compute(version) {
    const c = core();
    const [players, formations, sbcData] = await Promise.all(['players.json', 'formations.json', 'sbcs.json'].map((file) => readData(file)));
    const rel = `versions/${version}/${FILE}`;
    const own = await store.readJson(rel);
    const installed = await Promise.resolve().then(() => readBundled(FILE)).catch(() => null);
    const sbcs = c.listSbcs(sbcData);
    const plan = c.planSbcReuse([own, installed].filter(Boolean), c.rowsToPlayers(players.cols, players.rows), formations, sbcs, c.todayUtc());
    const { entries } = plan;
    const write = async () => {
      if (activeVersion() !== version) throw new Error('los datos en uso cambiaron');
      await store.writeJson(rel, c.buildSolutionsFile(entries));
    };

    if (!plan.pending.length) {
      if (own && JSON.stringify(own) === JSON.stringify(c.buildSolutionsFile(entries))) return null; // nothing to do
      await write();
      await announce();
      return `${sbcs.length} SBC con solución (ninguno por calcular)`;
    }

    if (cancelled) throw new Error('cancelado');
    const started = Date.now();
    const total = plan.pending.length;
    let solved = 0;
    let saveError = null;
    const saver = createLatestSaver(write, (err) => {
      saveError ??= err;
      running?.cancel?.(); // the version in use changed or the disk failed: stop instead of solving for nothing
    });
    const bySbc = new Map(sbcs.map((s) => [s.id, s]));
    running = runSolver(
      { players, formations, sbcs: plan.pending.map((id) => bySbc.get(id)), solvedAt: c.todayUtc() },
      plan.pending.map((sbcId) => ({ sbcId })),
      (task, entry) => {
        entries.set(task.sbcId, entry);
        solved += 1;
        void saver.save(null);
      },
    );
    try {
      await running;
      await saver.idle();
      if (saveError) throw saveError;
      await write();
    } catch (err) {
      await saver.idle(); // a stopped run keeps every solved SBC
      if (solved && !saveError) await announce();
      throw new Error(`${errorText(saveError ?? err)}; guardados ${solved}/${total}`);
    }
    await announce();
    return `${total} de ${sbcs.length} SBC calculados en ${Math.max(1, Math.round((Date.now() - started) / 60000))} min`;
  }

  let job = null;
  let jobVersion = null;
  function run() {
    const version = activeVersion();
    if (job && jobVersion === version) return job;
    if (job) {
      // Another version took over meanwhile (an update or a rollback): stop that run, then plan the new one.
      cancel();
      return job.then(() => run());
    }
    if (!version) return Promise.resolve(); // the installed data is in use: its file comes with the installer
    cancelled = false; // a cancel only stops the run it hit (the open app resumes later)
    jobVersion = version;
    job = compute(version)
      .then((what) => (what ? note(what) : undefined))
      .catch((err) => note(`no completadas (${errorText(err)}); se retomarán`))
      .catch(() => undefined)
      .finally(() => { running = null; job = null; jobVersion = null; });
    return job;
  }
  /** Stops the workers (the solved SBC stay saved), e.g. because the user opened the app during the headless run. */
  function cancel() {
    cancelled = true;
    running?.cancel?.();
  }
  return { run, cancel };
}

module.exports = { createSbcPrecompute };
