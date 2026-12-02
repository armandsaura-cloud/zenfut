const { app, BrowserWindow, ipcMain, Notification, protocol, net, session, safeStorage, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { createUpdater } = require('./updater.cjs');
const { ensureSchedule, getSchedule, setSchedule } = require('./schedule.cjs');
const { createUserDataStore } = require('./userDataStore.cjs');
const { createFatalCacheStore } = require('./fatalCacheStore.cjs');
const { createCloudSyncClient, isSyncCode } = require('./cloudSync.cjs');
const { attachZoom } = require('./zoom.cjs');
const { createUrlGuard, guardIpc } = require('./ipcGuard.cjs');
const brand = require('../brand.cjs');
const { blockExampleBrandWhenPackaged } = require('./brandGuard.cjs');

// A packaged app without the real brand.local.json must stop here, before userData is touched (see brandGuard.cjs).
if (blockExampleBrandWhenPackaged({ app, dialog, brand })) process.exit(1);

// Dev and packaged runs share one userData folder named after the product (set before anything touches userData).
app.setPath('userData', path.join(app.getPath('appData'), brand.productName));

const SCHEME = 'zenfut';
const ROOTS = new Set(['data', 'assets']); // zenfut://data/... and zenfut://assets/...
const SHOT_NAV_DELAY_MS = 600;
const SHOT_CAPTURE_DELAY_MS = 2500;
/** After a scheduled run, wait a moment before quitting so Windows shows the notification. */
const NOTIFY_LINGER_MS = 4000;
const DEV_URL = !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;

// Logging must never crash the app: when the console it writes to is gone (window closed, pipe killed, scheduled run
// without a console), Node raises EPIPE, which Electron shows as a "JavaScript error in the main process" dialog.
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.('error', (err) => {
    if (err && err.code !== 'EPIPE') throw err;
  });
}

// Screenshot runs keep their own browser storage (LTM ratings…) instead of sharing the installed app's. It starts
// empty on every run unless --keep-data is passed (to check that something survives a restart).
if (!app.isPackaged && process.argv.includes('--shot')) {
  const shotData = path.join(app.getPath('temp'), `${brand.storagePrefix}-shot`);
  if (!process.argv.includes('--keep-data')) fs.rmSync(shotData, { recursive: true, force: true });
  app.setPath('userData', shotData);
}

// `--update` = the daily scheduled run: update the data without a window, notify, quit. If the app is already open,
// the open app runs it instead (single instance).
const UPDATE_MODE = process.argv.includes('--update');
const isFirstInstance = app.requestSingleInstanceLock({ update: UPDATE_MODE });
if (!isFirstInstance) app.quit();

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

/** Folder that holds data/ and assets/ (project dir in dev, resources dir when packaged). */
function resourceRoot() {
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
}

// The user's data and the Fatal squads cache are created on first use (see below), once the userData path is final.
const updater = createUpdater(resourceRoot(), {
  fatalCache: { load: () => getFatalCacheStore().load(), save: (key, file) => getFatalCacheStore().save(key, file) },
  getUserData: () => getUserDataStore().load(),
  getSyncCode: () => getUserDataStore().getSyncCode(),
  // The default Fatal squads of a new version finished in the background: the open page loads them (no reload needed).
  onFatalSettled: (status) => broadcast('update:changed', { result: null, status }),
  // The SBC solutions still missing were computed in the background: the open SBC page loads them (no reload needed).
  onSbcSaved: (status) => broadcast('update:changed', { result: null, status, sbcSolutions: true }),
});

/**
 * Map zenfut://<root>/<path> to a file: the downloaded update when it has one, else the installed file inside
 * <resourceRoot>/<root>; null when malformed (blocks traversal).
 */
function resolveResource(requestUrl) {
  try {
    const url = new URL(requestUrl);
    if (!ROOTS.has(url.hostname)) return null;
    const rel = decodeURIComponent(url.pathname);
    const base = path.join(resourceRoot(), url.hostname);
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep)) return null;
    // Data: the update wins. Assets: the installed file wins (the update only adds new images).
    if (url.hostname === 'data') return updater.overlayFile('data', rel) ?? file;
    return fs.existsSync(file) ? file : (updater.overlayFile('assets', rel) ?? file);
  } catch {
    return null; // malformed URL or % escape
  }
}

async function serveResource(request) {
  const file = resolveResource(request.url);
  if (!file) return new Response('Bad request', { status: 400 });
  try {
    if (!(await fsp.stat(file)).isFile()) return new Response('Not found', { status: 404 });
  } catch {
    return new Response('Not found', { status: 404 });
  }
  return net.fetch(pathToFileURL(file).toString());
}

/**
 * Dev-only screenshot mode: electron . --shot --page=<id> --out=<png> [--delay=<ms>] [--eval=<js>] [--keep-data]
 * `--eval` runs in the page after navigating (e.g. click a list row) so any state can be captured.
 */
function parseShotArgs(argv) {
  if (app.isPackaged || !argv.includes('--shot')) return null;
  const get = (k) => (argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');
  const delay = Number.parseInt(get('delay'), 10);
  const w = Number.parseInt(get('w'), 10);
  const h = Number.parseInt(get('h'), 10);
  return {
    page: get('page') || 'players',
    out: path.resolve(get('out') || 'shots/shot.png'),
    delay: Number.isFinite(delay) && delay > 0 ? delay : SHOT_CAPTURE_DELAY_MS,
    script: get('eval'),
    // Optional window size, to screenshot responsive layouts (e.g. --w=1120).
    w: Number.isFinite(w) && w > 0 ? w : undefined,
    h: Number.isFinite(h) && h > 0 ? h : undefined,
  };
}

function runShot(win, shot) {
  win.webContents.once('did-finish-load', () => {
    setTimeout(() => win.webContents.send('shot:navigate', shot.page), SHOT_NAV_DELAY_MS);
    if (shot.script) {
      setTimeout(() => {
        win.webContents.executeJavaScript(shot.script).catch((err) => console.error('shot eval failed:', err));
      }, SHOT_NAV_DELAY_MS * 2);
    }
    setTimeout(async () => {
      try {
        const image = await win.webContents.capturePage();
        await fsp.mkdir(path.dirname(shot.out), { recursive: true });
        await fsp.writeFile(shot.out, image.toPNG());
      } catch (err) {
        console.error('shot failed:', err);
        process.exitCode = 1;
      } finally {
        app.quit();
      }
    }, shot.delay);
  });
}

const INDEX_FILE = path.join(__dirname, '..', 'dist', 'index.html');

// Only the app itself may be shown and may talk to the main process: the dev server's origin in development,
// dist/index.html otherwise (no other local files, no other origins).
const urlGuard = createUrlGuard({ indexFile: INDEX_FILE, devUrl: DEV_URL });
const { isAppUrl, isTrustedSender, isPermissionAllowed } = urlGuard;
const ipc = guardIpc(ipcMain, isTrustedSender, (channel) => console.error(`ipc refused: ${channel}`));

function createWindow() {
  const shot = parseShotArgs(process.argv);
  const win = new BrowserWindow({
    width: shot?.w ?? 1440,
    height: shot?.h ?? 900,
    minWidth: 1100,
    minHeight: 700,
    frame: false,
    show: false,
    backgroundColor: '#050403',
    title: 'ZENFUT',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('close', flushUserData);
  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));
  attachZoom(win.webContents);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => {
    if (!isAppUrl(e.url)) e.preventDefault();
  });
  win.webContents.on('will-redirect', (e) => {
    if (!isAppUrl(e.url)) e.preventDefault();
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(INDEX_FILE);

  if (shot) runShot(win, shot);
}

const fromSender = (e) => BrowserWindow.fromWebContents(e.sender);
ipc.on('win:minimize', (e) => fromSender(e)?.minimize());
ipc.on('win:toggle-maximize', (e) => {
  const w = fromSender(e);
  if (!w) return;
  if (w.isMaximized()) w.unmaximize();
  else w.maximize();
});
ipc.on('win:close', (e) => fromSender(e)?.close());
ipc.handle('win:is-maximized', (e) => Boolean(fromSender(e)?.isMaximized()));
// Read-only: the app's version (package.json) for Configuración > Acerca de.
ipc.handle('app:version', () => app.getVersion());

/** Windows notification for a run that brought news or failed ("Sin novedades" stays quiet). */
function notify(result) {
  if (result.status === 'unchanged' || !Notification.isSupported()) return;
  const updated = result.status === 'updated';
  new Notification({
    title: updated ? 'ZENFUT: datos nuevos' : 'ZENFUT: no se pudo actualizar',
    body: updated ? result.summary : result.errors[0] ?? result.summary,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
  }).show();
}

const broadcast = (channel, value) => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, value);
};

/** Delay after the window shows before the start-up check of the SBC solutions and the Best squads (they read players.json). */
const PRECOMPUTE_START_DELAY_MS = 20_000;
/**
 * The SBC solutions still missing and then the Best squads, computed by the open app (worker threads). The SBC first:
 * the SBC page shows them as soon as they are saved (onSbcSaved); the generator picks the Best up from the update folder
 * every 20 s. Before 1.28.1 only the windowless scheduled run computed the Best: an update that ran with the app open left
 * the generator's Best waiting forever. Each is a no-op when its file of the data in use is already complete.
 */
function precomputeInApp() {
  return updater.waitFatal()
    .then(() => updater.precomputeSbc())
    .catch((err) => console.error('sbc precompute failed:', err))
    .then(() => updater.precomputeBest())
    .catch((err) => console.error('best precompute failed:', err));
}

/** Run the update and tell the open windows (they offer to reload with the new data). */
async function runUpdate({ notifyUser }) {
  const result = await updater.run();
  broadcast('update:changed', { result, status: await updater.status() });
  if (notifyUser) notify(result);
  void precomputeInApp();
  return result;
}

ipc.handle('update:status', () => updater.status());
ipc.handle('update:run', () => runUpdate({ notifyUser: false }));
ipc.handle('update:rollback', async () => {
  const status = await updater.rollback();
  broadcast('update:changed', { result: null, status });
  return status;
});
ipc.handle('update:get-schedule', () => getSchedule());
ipc.handle('update:set-schedule', (_event, enabled) => setSchedule(enabled));

// The user's own choices live in userData/user-data.json (see userDataStore.cjs), not only in the page's localStorage.
// The userData path is final here: the --shot override above runs first, so screenshot runs keep their own file.
let userDataStore = null;
const getUserDataStore = () => {
  userDataStore ??= createUserDataStore({ dir: app.getPath('userData'), safeStorage });
  return userDataStore;
};
// The Fatal squads the app computed itself (finished plantillas too, so closing the app midway loses nothing).
let fatalCacheStore = null;
const getFatalCacheStore = () => {
  fatalCacheStore ??= createFatalCacheStore({ dir: app.getPath('userData') });
  return fatalCacheStore;
};
ipc.handle('fatalCache:load', () => getFatalCacheStore().load());
ipc.handle('fatalCache:save', (_event, key, file) => getFatalCacheStore().save(key, file));
ipc.handle('userData:load', () => getUserDataStore().load());
ipc.handle('userData:save', (_event, partial) => {
  // The sync code is only changed through the sync:* handlers below, never by the page's own saves.
  const rest = partial && typeof partial === 'object' ? { ...partial } : {};
  delete rest.syncCode;
  return getUserDataStore().update(rest);
});

// Cloud sync (src/lib/sync/cloudSync.ts runs in the page; the HTTPS calls are made here).
const syncClient = createCloudSyncClient({ getCode: () => getUserDataStore().getSyncCode(), fetchImpl: (url, init) => net.fetch(url, init) });
ipc.handle('sync:get-code', () => getUserDataStore().getSyncCode());
ipc.handle('sync:set-code', (_event, code) => {
  if (code !== null && !isSyncCode(code)) throw new Error('Código de sincronización no válido');
  getUserDataStore().update({ syncCode: code });
  getUserDataStore().flush();
});
ipc.handle('sync:request', (_event, method, doc) => (method === 'PUT' ? syncClient.put(doc) : syncClient.get()));
// The squads the open app computes go to the cloud too (main process: the code never reaches the page). Throttled there.
const SQUADS_PARTS = new Set(['personal', 'best']);
ipc.handle('squads:put', (_event, part, payload) => {
  if (!SQUADS_PARTS.has(part) || !payload || typeof payload !== 'object' || typeof payload.key !== 'string') return false;
  return updater.uploadSquads(part, { key: payload.key, file: payload.file ?? null, computing: payload.computing === true }, { force: payload.force === true });
});
// Saved synchronously when the app is closing (window close, Windows asking it to close, quit).
const flushUserData = () => userDataStore?.flush();
app.on('before-quit', flushUserData);
app.on('will-quit', flushUserData);

// The user opened the app while the scheduled (windowless) run was still working: it hands over and shows the window.
let windowRequestedDuringUpdate = false;
let resolveWindowRequest = () => undefined;
const windowRequested = new Promise((resolve) => { resolveWindowRequest = resolve; });

app.on('second-instance', (_e, argv, _cwd, data) => {
  if (data?.update || argv.includes('--update')) {
    if (!UPDATE_MODE) runUpdate({ notifyUser: true }).catch((err) => console.error('update failed:', err));
    return;
  }
  const [win] = BrowserWindow.getAllWindows();
  if (!win && UPDATE_MODE) {
    windowRequestedDuringUpdate = true;
    resolveWindowRequest();
    updater.cancelPrecompute(); // the finished plantillas stay saved; the app resumes them
    return;
  }
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

/** Priority of this process (and its worker threads); a failure only means the default priority stays. */
function setProcessPriority(priority) {
  try {
    os.setPriority(0, priority);
  } catch (err) {
    console.error('process priority change failed:', err);
  }
}

/**
 * The scheduled run without a window: update, notify, precompute the missing SBC solutions, the Best squads and the
 * user's Fatal squads, quit (the toast stays in the action center).
 */
async function runHeadless() {
  // The windowless run may compute for a long while on several threads: below-normal priority keeps the PC responsive
  // (the worker threads share the process priority). Back to normal if the user opens the window meanwhile.
  setProcessPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  void windowRequested.then(() => setProcessPriority(os.constants.priority.PRIORITY_NORMAL));
  try {
    await updater.status();
    const result = await updater.run();
    notify(result);
    // The default Fatal squads of the new version (background, ~15 min): the precomputes below build on them. If the
    // user opens the app meanwhile, the window shows at once and they keep computing in this same process.
    await Promise.race([updater.waitFatal(), windowRequested]);
    // The SBC a local update left without a solution (a few seconds each; every solved SBC is saved at once).
    if (!windowRequestedDuringUpdate) await updater.precomputeSbc();
    // After the notification: this takes ~15 min with the user's cards and its progress is saved plantilla by plantilla.
    if (!windowRequestedDuringUpdate) await updater.precomputeBest();
    if (!windowRequestedDuringUpdate) await updater.precomputePersonal();
  } catch (err) {
    console.error('update failed:', err);
  }
  if (windowRequestedDuringUpdate) {
    await startApp();
    return;
  }
  setTimeout(() => app.quit(), NOTIFY_LINGER_MS);
}

/** The normal start: protocol, schedule and window. */
async function startApp() {
  // No browser permission is granted, except copying text to the clipboard from the app's own page (see ipcGuard.cjs).
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) =>
    callback(isPermissionAllowed(permission, details?.requestingUrl ?? wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) =>
    isPermissionAllowed(permission, details?.requestingUrl ?? wc?.getURL?.() ?? ''));
  // It is enabled on the first launch; a user choice to turn it off is remembered.
  await ensureSchedule().catch((err) => console.error('update schedule setup failed:', err));
  // Know whether a downloaded update is in use before the first data request.
  await updater.status().catch((err) => console.error('update status failed:', err));
  protocol.handle(SCHEME, serveResource);
  createWindow();
  // Data the GitHub job published since the last scheduled run show at once (the page offers to reload). Then some SBC
  // solutions or this week's Best may still be missing (a local update without a package, an update run with the app
  // open, or the user opened it during the scheduled run); with a current package both checks are a no-op.
  void checkPackageAtStart().finally(() => setTimeout(() => { void precomputeInApp(); }, PRECOMPUTE_START_DELAY_MS));
}

/** The newest GitHub data package, if any (see updater.checkPackage); never rejects. */
async function checkPackageAtStart() {
  try {
    const pkg = await updater.checkPackage();
    if (pkg.status === 'installed') broadcast('update:changed', { result: pkg.result, status: await updater.status() });
  } catch (err) {
    console.error('package check failed:', err);
  }
}

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  if (UPDATE_MODE) {
    await runHeadless();
    return;
  }
  await startApp();
});

app.on('window-all-closed', () => app.quit());
