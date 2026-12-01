/**
 * npm run build:fatal — precomputes the 14 automatic Fatal squads into <dataDir>/fatal_squads.json (~4 min), so the
 * app shows them at once. Skipped when the file already matches the data (same key). Needs dist/updater.cjs
 * (npm run build:updater). The plantillas are solved in parallel (worker threads; --jobs N, default = cores - 1, max 6).
 * Usage: node tools/fatal_squads.cjs [dataDir=data] [--force] [--jobs N]
 */
const fs = require('node:fs');
const path = require('node:path');
const core = require('../dist/updater.cjs');
const { createNodeSpawn, nodePoolSize } = require('../electron/fatalSpawn.cjs');

const { fatalSquadsJobKey, runJobParallel } = core;

const args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs');
const jobs = jobsAt >= 0 ? args[jobsAt + 1] : undefined;
const dataDir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(jobsAt >= 0 && i === jobsAt + 1)) ?? 'data');
const force = args.includes('--force');
// An update folder has no formations.json: then the installed one (app/data) is used.
const read = (file) => {
  const own = path.join(dataDir, file);
  const fallback = path.join(__dirname, '..', 'data', file);
  return JSON.parse(fs.readFileSync(fs.existsSync(own) ? own : fallback, 'utf-8'));
};
const out = path.join(dataDir, 'fatal_squads.json');

const job = { players: read('players.json'), formations: read('formations.json'), fatal: read('fatal.json') };
const key = fatalSquadsJobKey(job);
const existing = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf-8')) : null;
if (!force && existing && existing.key === key) {
  process.stdout.write(`fatal_squads.json al día (${key})\n`);
  process.exit(0);
}

const start = Date.now();
const spawn = createNodeSpawn({
  workerFile: path.join(__dirname, '..', 'electron', 'fatalSquadsWorker.cjs'), coreFile: path.join(__dirname, '..', 'dist', 'updater.cjs'),
});
runJobParallel('default', job, { size: nodePoolSize(core, jobs), spawn }).promise.then((file) => {
  const empty = [...file.sim, ...file.myclub].filter((e) => !e.ids.length).length;
  fs.writeFileSync(out, JSON.stringify(file));
  process.stdout.write(`fatal_squads.json: 14 plantillas en ${Math.round((Date.now() - start) / 1000)} s${empty ? ` (${empty} sin química 33)` : ''}
`);
}).catch((err) => {
  process.stderr.write(`fatal_squads.json: ${err instanceof Error ? err.message : String(err)}
`);
  process.exit(1);
});
