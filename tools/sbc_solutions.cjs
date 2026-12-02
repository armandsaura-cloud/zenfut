/**
 * npm run build:sbc: precomputes the SBC solutions into <dataDir>/sbc_solutions.json, so the installed app opens every SBC
 * already solved (before the first data package from GitHub arrives). Same rules as the daily job (tools/daily/lib/sbc.cjs):
 * solutions are frozen, so the entries of the existing file are kept while the SBC definition is unchanged and every
 * stored card still exists; only new, changed or never-solved SBCs are solved (worker threads). The file is written in
 * SBC id order, so the same data always gives the same bytes. Needs dist/updater.cjs and dist/daily.cjs (npm run build:updater).
 * Slow the first time (~12 min for ~200 SBC on 4 cores), instant afterwards.
 * Usage: node tools/sbc_solutions.cjs [dataDir=data] [--force] [--jobs N]
 */
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createFsStore } = require('../electron/storeFs.cjs');
const { loadCores } = require('./daily/lib/context.cjs');
const { computeSbc } = require('./daily/lib/sbc.cjs');

const args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs');
const jobsArg = jobsAt >= 0 ? Number(args[jobsAt + 1]) : NaN;
const dataDir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(jobsAt >= 0 && i === jobsAt + 1)) ?? 'data');
const force = args.includes('--force');
const installedData = path.join(__dirname, '..', 'data');

const { core } = loadCores();
const jobs = Number.isInteger(jobsArg) && jobsArg >= 1 ? jobsArg : core.poolSize(os.cpus().length, false);
// The store is the parent folder and `dir` the data folder itself, so computeSbc reads and writes <dataDir>/<file>.
// A file the data folder lacks (formations.json of an update folder) comes from the installed data.
const io = {
  store: createFsStore(path.dirname(dataDir)),
  bundled: { readJson: async (file) => JSON.parse(await fsp.readFile(path.join(installedData, file), 'utf-8')) },
};

const start = Date.now();
computeSbc({ io, dir: path.basename(dataDir), previousDir: null, jobs, force, log: (text) => process.stdout.write(`${text.trim()}\n`) })
  .then((report) => {
    process.stdout.write(`sbc_solutions.json: ${report.message} en ${Math.round((Date.now() - start) / 1000)} s\n`);
  })
  .catch((err) => {
    process.stderr.write(`sbc_solutions.json: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
