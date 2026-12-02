/**
 * Headless daily data job (no Electron): the same update the app runs every day, plus the heavy precomputes.
 *
 *   node tools/daily/run.cjs --out <dir> [--state <dir>] [--jobs N] [--only data|fatal|best|sbc]
 *        [--best-only sim:0,myclub:3 | --shard i/n] [--force] [--force-data]
 *   node tools/daily/run.cjs merge --state <dir> --out <dir> <fatal_best.shard-*.json ...>
 *
 * Phases (all by default, in this order): data = runUpdate (new version folder under <state>/versions/); fatal = the 14
 * default Fatal squads of that version; best = the 14 Best squads (a subset or shard writes `<out>/fatal_best.shard-*.json`
 * and `merge` joins them); sbc = sbc_solutions.json (frozen solutions: only new or changed SBCs are solved; --force re-solves all). Results live in the version
 * folder, next to the data, ready for tools/daily/package.cjs. `<out>/run.json` has the status and the timings.
 * Needs dist/updater.cjs and dist/daily.cjs (npm run build:updater). --jobs defaults to cores - 1.
 */
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('./lib/args.cjs');
const { loadCores, currentVersion, repoRoot, seconds } = require('./lib/context.cjs');
const { createNodeIO } = require('./lib/nodeIO.cjs');
const { squadsSpawn } = require('./lib/workers.cjs');
const { computeBest, mergeBest } = require('./lib/best.cjs');
const { computeSbc } = require('./lib/sbc.cjs');

const PHASES = ['data', 'fatal', 'best', 'sbc'];
const log = (text) => process.stdout.write(`${text}\n`);

async function timed(name, report, task) {
  const start = Date.now();
  try {
    const result = await task();
    report.phases[name] = { ...result, ms: Date.now() - start };
    log(`[${name}] ${result.status}: ${result.message} (${seconds(Date.now() - start)} s)`);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    report.phases[name] = { status: 'failed', message, ms: Date.now() - start };
    log(`[${name}] FALLO: ${message}`);
    throw err;
  }
}

async function dataPhase(io, core, args) {
  const result = await core.runUpdate(io, { force: Boolean(args['force-data']) });
  const warnings = result.warnings.length ? ` (${result.warnings.length} avisos)` : '';
  if (result.status === 'failed') throw new Error(result.errors.join(' '));
  return { status: result.status === 'updated' ? 'new-version' : 'unchanged', message: `${result.summary}${warnings}` };
}

async function fatalPhase(io, core, daily, ctx) {
  const { dir } = await currentVersion(io, core);
  if (!dir) return { status: 'skipped', message: 'sin versión nueva en uso' };
  if (ctx.force) await fsp.rm(path.join(ctx.state, dir, 'fatal_squads.json'), { force: true });
  const done = await core.completeFatalSquads(io);
  if (done.status === 'failed') throw new Error(done.message);
  return { status: done.status, message: done.message };
}

async function main() {
  const argv = process.argv.slice(2);
  const merging = argv[0] === 'merge';
  const args = parseArgs(merging ? argv.slice(1) : argv, {
    values: ['out', 'state', 'jobs', 'only', 'best-only', 'shard'], flags: ['force', 'force-data'],
  });
  if (!args.out) throw new Error('falta --out <dir>');
  const out = path.resolve(args.out);
  const state = path.resolve(args.state ?? path.join(out, 'state'));
  const jobs = Number(args.jobs ?? Math.max(1, os.cpus().length - 1));
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs debe ser un entero >= 1');
  if (args.only && !PHASES.includes(args.only)) throw new Error(`--only debe ser uno de: ${PHASES.join(', ')}`);
  if (args['best-only'] && args.shard) throw new Error('--best-only y --shard no se combinan');
  await fsp.mkdir(out, { recursive: true });

  const { core, daily } = loadCores();
  const io = createNodeIO({ repoRoot, stateDir: state, core });
  const { state: stateFile, dir } = await currentVersion(io, core);

  if (merging) {
    if (!dir) throw new Error('el estado no tiene versión en uso');
    const result = await mergeBest({ io, dir, files: args._.map((f) => path.resolve(f)) });
    return log(`[merge] ${result.message}`);
  }

  const report = { startedAt: new Date().toISOString(), jobs, only: args.only ?? null, phases: {}, current: null, previous: stateFile.previous };
  const wanted = (name) => !args.only || args.only === name;
  const ctx = { force: Boolean(args.force), state };
  // The default Fatal squads of a version are computed with the pool of this run (completeFatalSquads calls this).
  io.computeFatalSquads = (job) => core.runJobParallel('default', job, { size: jobs, spawn: squadsSpawn() }).promise;
  log(`Estado: ${state} | hilos: ${jobs}`);

  let failure = null;
  try {
    if (wanted('data')) await timed('data', report, () => dataPhase(io, core, args));
    const now = await currentVersion(io, core);
    report.current = now.name;
    if (wanted('fatal')) await timed('fatal', report, () => fatalPhase(io, core, daily, ctx));
    if (wanted('best')) {
      await timed('best', report, () => (now.dir
        ? computeBest({ io, dir: now.dir, previousDir: now.state.previous ? `versions/${now.state.previous}` : null, jobs, force: ctx.force, only: args['best-only'], shard: args.shard, out, log })
        : Promise.resolve({ status: 'skipped', message: 'sin versión nueva en uso' })));
    }
    if (wanted('sbc')) {
      await timed('sbc', report, () => (now.dir
        ? computeSbc({ io, dir: now.dir, previousDir: now.state.previous ? `versions/${now.state.previous}` : null, jobs, force: ctx.force, log })
        : Promise.resolve({ status: 'skipped', message: 'sin versión nueva en uso' })));
    }
  } catch (err) {
    failure = err;
  }
  report.finishedAt = new Date().toISOString();
  await fsp.writeFile(path.join(out, 'run.json'), JSON.stringify(report, null, 2));
  if (failure) throw failure;
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
