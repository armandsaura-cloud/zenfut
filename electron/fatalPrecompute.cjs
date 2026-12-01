/**
 * Precompute of the Fatal squads made with the user's own cards (LTM ratings, evolved cards, missing cards), run by the
 * scheduled headless update after the data update, so the next launch finds them in the durable cache
 * (fatalCacheStore.cjs) instead of computing for ~15 min. Every finished plantilla is saved at once: a timeout, a
 * cancel or a power cut keeps the partial work, and the next run (or the app) resumes from it.
 * It never throws: problems become a line in update.log (`note`).
 * `upload(part, { key, file, computing }, { force })` sends the state to the cloud (squadsUpload.cjs; throttled, never throws).
 * Dependencies are injected: core() = dist/updater.cjs, runWorker(job, { personal, onEntry }) = a promise with cancel().
 */
function createFatalPrecompute({ core, runWorker, readData, getUserData, fatalCache, note, upload = async () => false }) {
  let running = null;
  let cancelled = false;

  async function compute() {
    const c = core();
    const [players, formations, fatal, ltm, evos] = await Promise.all(
      ['players.json', 'formations.json', 'fatal.json', 'ltm.json', 'evos.json'].map((file) => readData(file)),
    );
    const job = { players, formations, fatal, ltm, evos, userData: getUserData() };
    const plan = c.planPersonalFatal(job);
    if (!plan) return 'sin cartas propias que cambien las plantillas';
    const cached = fatalCache.load()[plan.key];
    if (c.fatalFileState(cached, plan.key, fatal) === 'complete') {
      await upload('personal', { key: plan.key, file: cached, computing: false }, { force: true }); // the phone may not have them yet
      return 'ya estaban calculadas';
    }

    // The default squads of these data: the update's / installed file, or the app's own cache of them.
    const baseKey = c.fatalSquadsJobKey({ players, fatal });
    const defaults = [await readData('fatal_squads.json', true), fatalCache.load()[baseKey]].find((f) => f && f.key === baseKey);
    let partial = c.readPartialFatal(cached, plan.key, fatal) ?? c.emptyPartialFatal(plan.key, fatal);
    const resumed = partial.sim.concat(partial.myclub).filter(Boolean).length;
    if (cancelled) throw new Error('cancelado');
    running = runWorker({ ...job, defaults, resume: partial }, {
      personal: true,
      onEntry: ({ mode, index, entry }) => {
        if (JSON.stringify(partial[mode][index]) === JSON.stringify(entry)) return;
        partial = c.withPartialEntry(partial, mode, index, entry);
        fatalCache.save(plan.key, partial);
        void upload('personal', { key: plan.key, file: partial, computing: true });
      },
    });
    try {
      const file = await running;
      if (file.key !== plan.key) throw new Error('el resultado no corresponde a estos datos');
      fatalCache.save(plan.key, file);
      await upload('personal', { key: plan.key, file, computing: false }, { force: true });
    } catch (err) {
      await upload('personal', { key: plan.key, file: partial, computing: false }, { force: true }); // stopped: the phone must not wait
      const done = partial.sim.concat(partial.myclub).filter(Boolean).length;
      const why = err instanceof Error ? err.message : String(err);
      throw new Error(`${why}; guardadas ${done}/${partial.sim.length + partial.myclub.length}`);
    }
    return `calculadas (reanudadas desde ${resumed})`;
  }

  return {
    /** Runs once at a time; resolves when done, failed or cancelled. */
    run() {
      return compute()
        .then((what) => note(`plantillas personales: ${what}`))
        .catch((err) => note(`plantillas personales no completadas (${err instanceof Error ? err.message : String(err)}); se retomarán`))
        .finally(() => { running = null; });
    },
    /** Stops the worker (the finished plantillas stay saved), e.g. because the user opened the app. */
    cancel() {
      cancelled = true;
      running?.cancel?.();
    },
  };
}

module.exports = { createFatalPrecompute };
