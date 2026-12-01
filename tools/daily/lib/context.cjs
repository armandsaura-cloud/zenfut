const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.join(__dirname, '..', '..', '..');
const DIST = path.join(repoRoot, 'dist');

/** The two bundles of `npm run build:updater` (dist/updater.cjs and dist/daily.cjs). */
function loadCores() {
  for (const file of ['updater.cjs', 'daily.cjs']) {
    if (!fs.existsSync(path.join(DIST, file))) throw new Error(`falta dist/${file}: ejecute npm run build:updater`);
  }
  return { core: require(path.join(DIST, 'updater.cjs')), daily: require(path.join(DIST, 'daily.cjs')) };
}

/** Folder of the update in use inside the state folder, or null when the installed data are the current ones. */
async function currentVersion(io, core) {
  const state = await core.readState(io);
  return { state, name: state.current, dir: state.current ? `versions/${state.current}` : null };
}

/** A data file of the version in use; falls back to the installed copy (an update folder has no formations / ltm). Null if absent. */
async function readVersionFile(io, dir, file) {
  const own = await io.store.readJson(`${dir}/${file}`);
  if (own !== null) return own;
  try {
    return await io.bundled.readJson(file);
  } catch {
    return null;
  }
}

const seconds = (ms) => Math.round(ms / 100) / 10;

module.exports = { repoRoot, DIST, loadCores, currentVersion, readVersionFile, seconds };
