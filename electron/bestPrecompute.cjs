/**
 * Precompute of the "Best" squads (data/fatal_best.json), run after the data update by the scheduled headless update and,
 * since 1.28.1, by the open app too (main.cjs, after an update run from the window and at start-up):
 * when the Best file in use (the update's, else the installed one) does not carry the key of the data in use, it is
 * computed into the update folder (versions/<current>/fatal_best.json), where the app and the web deploy find it.
 * It never depends on the user's cards. Every finished plantilla is saved at once (versions/<current>/partial/…, a
 * subfolder so the web deploy ignores it): a timeout, a cancel or a power cut keeps the work and the next run resumes.
 * It never throws: problems become a line in update.log (`note`).
 * `upload(part, { key, file, computing }, { force })` sends the state to the cloud (squadsUpload.cjs; throttled, never throws).
 * The partial file carries `updatedAt` (ms): the desktop app shows it as "being generated" only while it is recent.
 * Dependencies are injected: core() = dist/updater.cjs, runWorker(job, { best, onEntry }) = a promise with cancel(),
 * readData(file, optional) = a data file as the app sees it, store = the update store (readJson/writeJson),
 * activeVersion() = the folder name of the update in use (null when the installed data is in use),
 * getSeedFiles() = the squads files the app already has (the personal squads cache, values only): the Best-eligible squads of
 * these data in them are handed to the search as seeds, so no Best plantilla ends below one (never throws, never needed).
 */
const FILE = 'fatal_best.json';
/** The partial file as the cloud document wants it (without the local `updatedAt` stamp). */
const plain = (file) => {
  const copy = { ...file };
  delete copy.updatedAt;
  return copy;
};

/**
 * Latest-wins saver: at most one write in flight; while it runs, only the newest value is kept and written next, so the
 * last state always reaches the disk and writes never overlap. A failed write goes to `onError` (the next one still runs).
 * `save(value)` resolves when the value, or a newer one, has been written; `idle()` resolves when nothing is pending.
 */
function createLatestSaver(write, onError) {
  let pending;
  let hasPending = false;
  let inFlight = null;
  async function drain() {
    try {
      while (hasPending) {
        const value = pending;
        hasPending = false;
        pending = undefined;
        try {
          await write(value);
        } catch (err) {
          onError(err);
        }
      }
    } finally {
      inFlight = null;
    }
  }
  return {
    save(value) {
      pending = value;
      hasPending = true;
      inFlight ??= drain();
      return inFlight;
    },
    idle: () => inFlight ?? Promise.resolve(),
  };
}

function createBestPrecompute({ core, runWorker, readData, store, activeVersion, note, upload = async () => false, getSeedFiles = () => [] }) {
  let running = null;
  let cancelled = false;

  /** Seeds for the search out of the squads the app already has; undefined (no seeds) when anything goes wrong. */
  async function seedsFor(c, players, fatal) {
    try {
      const files = await getSeedFiles();
      return c.bestSeedsFromFiles(Array.isArray(files) ? files : [], c.fatalSquadsJobKey({ players, fatal }), fatal);
    } catch {
      return undefined;
    }
  }

  async function compute() {
    const c = core();
    const version = activeVersion();
    if (!version) return 'sin actualización activa donde guardarlas (se usa el archivo instalado)';
    const [players, formations, fatal, evos, ltm] = await Promise.all(
      ['players.json', 'formations.json', 'fatal.json', 'evos.json', 'ltm.json'].map((file) => readData(file)),
    );
    const job = { players, formations, fatal, evos, ltm };
    const key = c.bestSquadsJobKey(job);
    const current = await readData(FILE, true);
    if (current && current.key === key) {
      await upload('best', { key, file: current, computing: false }, { force: true }); // so the cloud has it even if nothing was computed today
      return 'ya estaban al día';
    }

    const partialRel = `versions/${version}/partial/${FILE}`;
    let partial = c.readPartialBest(await store.readJson(partialRel), key, fatal) ?? c.emptyPartialBest(key, fatal);
    const resumed = partial.sim.concat(partial.myclub).filter(Boolean).length;
    if (cancelled) throw new Error('cancelado');
    const started = Date.now();
    let saveFailed = false;
    const saver = createLatestSaver((file) => store.writeJson(partialRel, { ...file, updatedAt: Date.now() }), (err) => {
      if (saveFailed) return; // one line per run is enough
      saveFailed = true;
      void Promise.resolve(note(`no se pudo guardar el progreso (${err instanceof Error ? err.message : String(err)})`)).catch(() => undefined);
    });
    const save = saver.save;
    await save(partial); // a heartbeat: the app shows "generando" from now on
    await note(`calculando${resumed ? ` (reanudadas ${resumed}/14)` : ''}…`);
    const defaults = await readData('fatal_squads.json', true);
    const seeds = await seedsFor(c, players, fatal);
    running = runWorker({ ...job, resume: partial, ...(defaults ? { defaults } : {}), ...(seeds ? { seeds } : {}) }, {
      best: true,
      onEntry: ({ mode, index, entry }) => {
        partial = c.withPartialBestEntry(partial, mode, index, entry);
        save(partial);
        void upload('best', { key, file: plain(partial), computing: true });
      },
    });
    try {
      const file = await running;
      await saver.idle(); // the last partial is on disk before the final file (never after it)
      if (file.key !== key) throw new Error('el resultado no corresponde a estos datos');
      await store.writeJson(`versions/${version}/${FILE}`, file);
      await upload('best', { key, file, computing: false }, { force: true });
    } catch (err) {
      await saver.idle(); // a stopped run keeps every finished plantilla
      await upload('best', { key, file: plain(partial), computing: false }, { force: true }); // stopped: the phone must not wait (the local stamp stays old)
      const done = partial.sim.concat(partial.myclub).filter(Boolean).length;
      const why = err instanceof Error ? err.message : String(err);
      throw new Error(`${why}; guardadas ${done}/14`);
    }
    return `calculadas en ${Math.round((Date.now() - started) / 60000)} min`;
  }

  let job = null;
  return {
    /** Runs once at a time (a second call while running gets the same promise); resolves when done, failed or cancelled. */
    run() {
      if (job) return job;
      cancelled = false; // a cancel only stops the run it hit (the open app resumes the plantillas later)
      job = compute()
        .then((what) => note(what))
        .catch((err) => note(`no completadas (${err instanceof Error ? err.message : String(err)}); se retomarán`))
        .finally(() => { running = null; job = null; });
      return job;
    },
    /** Stops the worker (the finished plantillas stay saved), e.g. because the user opened the app. */
    cancel() {
      cancelled = true;
      running?.cancel?.();
    },
  };
}

module.exports = { createBestPrecompute, createLatestSaver };
