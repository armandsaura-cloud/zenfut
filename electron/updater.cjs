const { app, nativeImage, net } = require('electron');
const path = require('node:path');
const brand = require('../brand.cjs');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { createNodeSpawn, nodePoolSize } = require('./fatalSpawn.cjs');
const { createFatalPrecompute } = require('./fatalPrecompute.cjs');
const { createBestPrecompute } = require('./bestPrecompute.cjs');
const { createSbcPrecompute } = require('./sbcPrecompute.cjs');
const { createSquadsUploader } = require('./squadsUpload.cjs');
const { isPngWithinLimit, MAX_PNG_SIDE } = require('./netLimits.cjs');
const { createUpdateLog } = require('./updateLog.cjs');
const { createHttpIO } = require('./httpIO.cjs');
const { createFsStore, inside } = require('./storeFs.cjs');
const { createPackageSource } = require('./packageSource.cjs');

/**
 * Daily data update, main-process side: disk, network and PNG decoding for the updater core
 * (src/updater, bundled into dist/updater.cjs by `npm run build:updater`).
 * Downloads go to <userData>/updates; the installed data is never touched.
 */
/** The Fatal squads take ~1.5 min; a stuck worker is stopped long before the next scheduled run. */
const FATAL_TIMEOUT_MS = 45 * 60_000; // the 1.14 generator (changes of 1-5 cards) takes ~15 min for the 14 squads
/** The Best squads use a bigger pool and may repeat searches (one card per evo): much longer than the default squads. */
const BEST_TIMEOUT_MS = 120 * 60_000;
/** The SBC still without a solution: ~10 s each on one thread; a whole season (~200) takes ~12 min on 4 cores. */
const SBC_TIMEOUT_MS = 90 * 60_000;
const USER_AGENT = `${brand.productName.replace(/\s+/g, '')} (uso personal)`;

const CORE_FILE = path.join(__dirname, '..', 'dist', 'updater.cjs');
const core = () => require(CORE_FILE);
/** A worker thread cannot read inside app.asar: these files are shipped unpacked next to it. */
const unpacked = (file) => file.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

/**
 * The Fatal squads on several worker threads (one plantilla per task, see src/updater/parallelJobs.ts), so the window keeps
 * responding while they are computed. Default squads: `job` only. Personal squads: `personal: true` (job = PersonalFatalJob)
 * and `onEntry({ mode, index, entry })` for each finished plantilla. Best squads: `best: true` (job = BestSquadsJob), same
 * `onEntry`. The returned promise has `cancel()` (terminates the workers; the caller keeps what onEntry received).
 */
function runFatalWorker(job, { personal = false, best = false, onEntry } = {}) {
  let cancel = () => undefined;
  const promise = new Promise((resolve, reject) => {
    const c = core();
    const kind = best ? 'best' : personal ? 'personal' : 'default';
    const spawn = createNodeSpawn({ workerFile: unpacked(path.join(__dirname, 'fatalSquadsWorker.cjs')), coreFile: unpacked(CORE_FILE) });
    const run = c.runJobParallel(kind, job, {
      size: nodePoolSize(c), spawn, onEntry: (mode, index, entry) => onEntry?.({ mode, index, entry }),
    });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      run.cancel();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('tiempo agotado')), best ? BEST_TIMEOUT_MS : FATAL_TIMEOUT_MS);
    cancel = () => finish(reject, new Error('cancelado'));
    run.promise.then((file) => finish(resolve, file), (err) => finish(reject, err));
  });
  promise.cancel = () => cancel();
  return promise;
}
const computeFatalSquads = (job) => runFatalWorker(job);

/**
 * The SBC solutions still missing (sbcPrecompute.cjs) on several worker threads (electron/fatalSquadsWorker.cjs, kind
 * 'sbc'): one { sbcId } task per SBC, `onResult(task, entry)` as each one finishes. The promise has `cancel()`.
 */
function runSbcWorker(job, tasks, onResult) {
  let cancel = () => undefined;
  const promise = new Promise((resolve, reject) => {
    const c = core();
    const spawn = createNodeSpawn({ workerFile: unpacked(path.join(__dirname, 'fatalSquadsWorker.cjs')), coreFile: unpacked(CORE_FILE) })('sbc', job);
    const run = c.runPool({ tasks, size: nodePoolSize(c), spawn, onResult });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      run.cancel();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('tiempo agotado')), SBC_TIMEOUT_MS);
    cancel = () => finish(reject, new Error('cancelado'));
    run.promise.then(() => finish(resolve), (err) => finish(reject, err));
  });
  promise.cancel = () => cancel();
  return promise;
}
const storeRoot = () => path.join(app.getPath('userData'), 'updates');

/** BGRA bitmap (Windows) → RGBA. */
function toRgba(bgra) {
  const rgba = new Uint8Array(bgra.length);
  for (let i = 0; i < bgra.length; i += 4) {
    rgba[i] = bgra[i + 2];
    rgba[i + 1] = bgra[i + 1];
    rgba[i + 2] = bgra[i];
    rgba[i + 3] = bgra[i + 3];
  }
  return rgba;
}

function createIO(resourceRoot) {
  // Only https on the image CDN and Firestore, and a redirect is an error: it could otherwise leave that list.
  const http = createHttpIO({ fetchImpl: (url, init) => net.fetch(url, init), assertAllowedUrl: (url) => core().assertAllowedUrl(url), userAgent: USER_AGENT });
  // The signed package of the GitHub daily job (packageSource.cjs): its own GitHub-only allow-list and signature check.
  const packages = createPackageSource({ fetchImpl: (url, init) => net.fetch(url, init), userAgent: USER_AGENT, appVersion: app.getVersion() });
  return {
    ...http,
    fetchPackage: (want) => packages.fetchPackage(want),
    decodePng(bytes) {
      // The size is read from the PNG header first: a huge picture is never decoded nor turned into a bitmap.
      if (!isPngWithinLimit(bytes, MAX_PNG_SIDE)) return null;
      const img = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      if (width > MAX_PNG_SIDE || height > MAX_PNG_SIDE) return null;
      return { w: width, h: height, rgba: toRgba(img.toBitmap()) };
    },
    bundled: {
      readJson: async (file) => JSON.parse(await fsp.readFile(path.join(resourceRoot, 'data', file), 'utf-8')),
      hasAsset: (rel) => fs.existsSync(path.join(resourceRoot, 'assets', rel)),
    },
    store: createFsStore(storeRoot()),
    now: () => new Date(),
    computeFatalSquads,
  };
}

/** One line per run in <userData>/updates/update.log, to see what happened on past days (rotated at 1 MB, see updateLog.cjs). */
const updateLog = () => createUpdateLog({ dir: storeRoot() });
const appendLog = (line) => updateLog().append(line);
/** The package step of a run (nothing for "no newer package", the usual case). */
const logPackage = (pkg) => (pkg.status === 'installed'
  ? appendLog(`paquete | instalado | ${pkg.result.summary}`)
  : pkg.status === 'failed' ? appendLog(`paquete | error | ${pkg.message}`) : Promise.resolve());
const log = (result) => appendLog(`${result.status} | ${result.summary}${result.errors.length ? ` | ${result.errors.join(' ')}` : ''}${result.warnings.length ? ` | avisos: ${result.warnings.join(' ')}` : ''}`);

/**
 * `fatalCache` (fatalCacheStore) and `getUserData()` (user-data.json values) feed the precompute of the personal squads.
 * `onSbcSaved(status)`: the SBC solutions of the version in use were (re)written by the precompute (the page reloads them).
 */
function createUpdater(resourceRoot, { fatalCache, getUserData, getSyncCode, onFatalSettled = () => undefined, onSbcSaved = () => undefined }) {
  const io = createIO(resourceRoot);
  // The default Fatal squads of a new version are computed AFTER it is in use (completeFatalSquads), never inside the
  // run: the new cards show at once. `fatalJob` = that background computation; the page waits for it (status.fatalPending).
  let fatalJob = null;
  let fatalWorker = null;
  io.computeFatalSquads = (job) => {
    fatalWorker = runFatalWorker(job);
    return fatalWorker;
  };
  // Uploads of the squads to the cloud (only with a sync code; a failure is one line in update.log, never an error).
  const squads = createSquadsUploader({
    getCode: getSyncCode, fetchImpl: (url, init) => net.fetch(url, init), note: (text) => appendLog(`fatal | ${text}`),
  });
  let running = null;
  /** The package-only check of checkPackage(); a full run() waits for it first. */
  let packageJob = null;
  let overlay = { active: false, dataDir: null, version: null };

  /** A data file as the app sees it: the update in use, else the installed one (optional: null when missing). */
  async function readData(file, optional = false) {
    try {
      const inUse = overlay.active && overlay.dataDir ? path.join(overlay.dataDir, file) : null;
      if (inUse && fs.existsSync(inUse)) return JSON.parse(await fsp.readFile(inUse, 'utf-8'));
      return await io.bundled.readJson(file);
    } catch (err) {
      if (optional) return null;
      throw err;
    }
  }
  const personalFatal = createFatalPrecompute({
    core, runWorker: runFatalWorker, readData, getUserData, fatalCache, upload: squads.upload, note: (text) => appendLog(`fatal | ${text}`),
  });

  const bestFatal = createBestPrecompute({
    core, runWorker: runFatalWorker, readData, store: io.store, activeVersion: () => overlay.version, upload: squads.upload, note: (text) => appendLog(`fatal | best: ${text}`),
    // The user's own squads of these data are Best candidates too (when they need no evolved card): seeds of the search.
    getSeedFiles: () => (fatalCache ? Object.values(fatalCache.load() ?? {}) : []),
  });

  const sbcSolutions = createSbcPrecompute({
    core, runSolver: runSbcWorker, readData, readBundled: (file) => io.bundled.readJson(file), store: io.store,
    activeVersion: () => overlay.version, note: (text) => appendLog(`sbc | ${text}`),
    onSaved: async () => onSbcSaved(await status()),
  });

  async function status() {
    const { readState, isActive } = core();
    const state = await readState(io);
    const meta = await io.bundled.readJson('meta.json');
    const active = isActive(state, meta);
    overlay = { active, dataDir: active ? path.join(storeRoot(), 'versions', state.current) : null, version: active ? state.current : null };
    return { ...state, active, fatalPending: fatalJob !== null };
  }

  /** Starts (or restarts, for a newer version) the background computation of the default Fatal squads. */
  function completeFatal() {
    fatalWorker?.cancel(); // a job for an older version: its result would be dropped anyway
    const previous = fatalJob ?? Promise.resolve();
    const job = previous.catch(() => undefined)
      .then(() => core().completeFatalSquads(io))
      .catch((err) => ({ status: 'failed', message: err instanceof Error ? err.message : String(err) }))
      .then(async (done) => {
        if (done.status !== 'skipped') await appendLog(`fatal | plantillas por defecto: ${done.message}`);
        if (fatalJob !== job) return done; // a newer job took over
        fatalJob = null;
        fatalWorker = null;
        onFatalSettled(await status(), done);
        return done;
      });
    fatalJob = job;
    return job;
  }

  return {
    status,
    /** Upload one part of the squads to the cloud (see squadsUpload.cjs); never rejects. */
    uploadSquads: squads.upload,
    /**
     * One run at a time: a second call while running gets the same result. The GitHub package first, then the game's
     * server (it computes here only what the package did not bring); see src/updater/packageInstall.ts.
     */
    run() {
      running ??= (packageJob ?? Promise.resolve())
        .then(() => core().runUpdateWithPackage(io))
        .then(async ({ result, pkg }) => {
          await logPackage(pkg);
          await log(result);
          if (result.fatalPending) completeFatal();
          await status();
          return result;
        })
        .finally(() => { running = null; });
      return running;
    },
    /**
     * Only the GitHub package (no request to the game's server, nothing computed): used when the app opens, so data
     * published since the last scheduled run show at once. Shares the one-run-at-a-time guard with run(). Never rejects.
     */
    checkPackage() {
      if (running) return running.then(() => ({ status: 'skipped', message: 'ya se estaba actualizando' }), () => ({ status: 'skipped', message: 'ya se estaba actualizando' }));
      if (packageJob) return packageJob;
      const job = core().checkPackage(io)
        .then(async (pkg) => {
          await logPackage(pkg);
          if (pkg.status === 'installed' && pkg.result.fatalPending) completeFatal();
          await status();
          return pkg;
        })
        .catch((err) => ({ status: 'failed', message: err instanceof Error ? err.message : String(err) }))
        .finally(() => { packageJob = null; });
      packageJob = job;
      return job;
    },
    /** Resolves when the default Fatal squads of the new version are done (at once when none are being computed). */
    waitFatal: () => (fatalJob ?? Promise.resolve()).catch(() => undefined),
    /** The squads with the user's cards, after the data update (headless run only; see fatalPrecompute.cjs). */
    precomputePersonal: () => status().then(() => personalFatal.run()),
    /** The Best squads, after the data update (headless run and open app; see bestPrecompute.cjs and main.cjs). */
    precomputeBest: () => status().then(() => bestFatal.run()),
    /** The SBC solutions still missing in the version in use (headless run and open app; see sbcPrecompute.cjs). */
    precomputeSbc: () => status().then(() => sbcSolutions.run()),
    cancelPrecompute: () => { sbcSolutions.cancel(); bestFatal.cancel(); personalFatal.cancel(); },
    async rollback() {
      await core().rollback(io);
      return status();
    },
    /** The update-folder file for zenfut://data/<rel> or zenfut://assets/<rel>, or null to use the installed one. */
    overlayFile(root, rel) {
      if (root === 'data') {
        const file = overlay.dataDir && inside(overlay.dataDir, rel);
        return file && fs.existsSync(file) ? file : null;
      }
      const assets = path.join(storeRoot(), 'assets');
      // New faces are downloaded as PNG; the app asks for faces/<key>.webp.
      for (const candidate of [rel, rel.replace(/\.webp$/, '.png')]) {
        const file = inside(assets, candidate);
        if (file && fs.existsSync(file)) return file;
      }
      return null;
    },
  };
}

module.exports = { createUpdater };
