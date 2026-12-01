/**
 * npm run build:best — precomputes the 14 "Best" squads (the best squad possible with every card of the game, LTM at
 * their max rating and every evo at its last level) into <dataDir>/fatal_best.json. Skipped when the file already
 * matches the data (same key). Slow (tens of minutes): each finished plantilla is saved in dist/fatal_best.partial.json,
 * so an interrupted run resumes. Needs dist/updater.cjs (npm run build:updater). The plantillas are solved in parallel
 * (worker threads; --jobs N, default = cores - 1, max 6).
 * Usage: node tools/fatal_best.cjs [dataDir=data] [--force] [--jobs N]
 */
const fs = require('node:fs');
const path = require('node:path');
const core = require('../dist/updater.cjs');
const { createNodeSpawn, nodePoolSize } = require('../electron/fatalSpawn.cjs');

const { bestSquadsJobKey, runJobParallel, emptyPartialBest, readPartialBest, withPartialBestEntry } = core;

const args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs');
const jobsArg = jobsAt >= 0 ? args[jobsAt + 1] : undefined;
const dataDir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(jobsAt >= 0 && i === jobsAt + 1)) ?? 'data');
const force = args.includes('--force');
// An update folder has no formations.json / ltm.json: then the installed one (app/data) is used.
const read = (file) => {
  const own = path.join(dataDir, file);
  const fallback = path.join(__dirname, '..', 'data', file);
  return JSON.parse(fs.readFileSync(fs.existsSync(own) ? own : fallback, 'utf-8'));
};
const out = path.join(dataDir, 'fatal_best.json');
// Same place the daily update uses (<dataDir>/partial/): the app shows these plantillas while the rest are computed,
// and a build (which empties dist/) can never delete the work done.
const partialFile = path.join(dataDir, 'partial', 'fatal_best.json');

const job = {
  players: read('players.json'), formations: read('formations.json'), fatal: read('fatal.json'), evos: read('evos.json'), ltm: read('ltm.json'),
};
const key = bestSquadsJobKey(job);
const existing = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf-8')) : null;
if (!force && existing && existing.key === key) {
  process.stdout.write(`fatal_best.json al día (${key})\n`);
  process.exit(0);
}

let partial = (fs.existsSync(partialFile) && readPartialBest(JSON.parse(fs.readFileSync(partialFile, 'utf-8')), key, job.fatal))
  || emptyPartialBest(key, job.fatal);
const resumed = partial.sim.concat(partial.myclub).filter(Boolean).length;
if (resumed) process.stdout.write(`Retomando: ${resumed}/14 plantillas ya calculadas\n`);

const start = Date.now();
const defaultsFile = [path.join(dataDir, 'fatal_squads.json'), path.join(__dirname, '..', 'data', 'fatal_squads.json')].find((f) => fs.existsSync(f));
const defaults = defaultsFile ? JSON.parse(fs.readFileSync(defaultsFile, 'utf-8')) : undefined;
const spawn = createNodeSpawn({
  workerFile: path.join(__dirname, '..', 'electron', 'fatalSquadsWorker.cjs'), coreFile: path.join(__dirname, '..', 'dist', 'updater.cjs'),
});
const onEntry = (mode, index, entry) => {
  partial = withPartialBestEntry(partial, mode, index, entry);
  fs.mkdirSync(path.dirname(partialFile), { recursive: true });
  fs.writeFileSync(partialFile, JSON.stringify({ ...partial, updatedAt: Date.now() }));
  const done = partial.sim.concat(partial.myclub).filter(Boolean).length;
  process.stdout.write(`  ${mode} #${index + 1} listo (${done}/14, ${Math.round((Date.now() - start) / 60000)} min)
`);
};
runJobParallel('best', { ...job, resume: partial, defaults }, { size: nodePoolSize(core, jobsArg), spawn, onEntry }).promise.then((file) => {
  const empty = [...file.sim, ...file.myclub].filter((e) => !e.ids.length).length;
  fs.writeFileSync(out, JSON.stringify(file));
  fs.rmSync(partialFile, { force: true });
  process.stdout.write(`fatal_best.json: 14 plantillas en ${Math.round((Date.now() - start) / 1000)} s${empty ? ` (${empty} sin química 33)` : ''}
`);
}).catch((err) => {
  process.stderr.write(`fatal_best.json: ${err instanceof Error ? err.message : String(err)} (lo calculado queda en el parcial)
`);
  process.exit(1);
});
