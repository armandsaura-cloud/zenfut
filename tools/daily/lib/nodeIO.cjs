const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const brand = require('../../../brand.cjs');
const { createHttpIO } = require('../../../electron/httpIO.cjs');
const { createFsStore } = require('../../../electron/storeFs.cjs');
const { decodePng } = require('./png.cjs');

const USER_AGENT = `${brand.productName.replace(/\s+/g, '')} (uso personal)`;

/**
 * The updater's RunnerIO for the headless daily job: the same network rules as the Electron app (electron/httpIO.cjs:
 * allow-list, byte caps, retries, no redirects), the same update folder code (electron/storeFs.cjs) under `stateDir`, and
 * the installed data = `<repoRoot>/data` + `<repoRoot>/assets`. `core` = dist/updater.cjs. `fetchImpl` is injectable (tests).
 */
function createNodeIO({ repoRoot, stateDir, core, fetchImpl = (url, init) => fetch(url, init), retry, now = () => new Date() }) {
  const http = createHttpIO({ fetchImpl, assertAllowedUrl: (url) => core.assertAllowedUrl(url), userAgent: USER_AGENT, retry });
  return {
    ...http,
    decodePng: (bytes) => decodePng(bytes),
    bundled: {
      readJson: async (file) => JSON.parse(await fsp.readFile(path.join(repoRoot, 'data', file), 'utf-8')),
      hasAsset: (rel) => fs.existsSync(path.join(repoRoot, 'assets', rel)),
    },
    store: createFsStore(path.resolve(stateDir)),
    now,
  };
}

module.exports = { createNodeIO, USER_AGENT };
