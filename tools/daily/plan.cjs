/**
 * node tools/daily/plan.cjs --state <dir> --out <dir> [--before <version in use before the data phase>] [--force]
 * Decides, after the data (and automatic Fatal squads) phases, what the rest of the CI run has to do, without computing the
 * heavy parts: does the version in use need new Best squads / SBC solutions, and is there anything to publish at all?
 * Cheap cases are settled here (a Best file carried over from the previous version, SBC solutions that are all reusable).
 * SBC solutions are frozen (lib/sbc.cjs): need_sbc is true only when some SBC has no usable stored solution (a new SBC, a
 * changed definition, a stored card gone, no earlier file), never just because new cards came out. --force (the manual
 * workflow input force_all) is the explicit way to re-solve every SBC.
 * Writes <out>/plan.json and, when GITHUB_OUTPUT is set, the lines: version, publish, need_best, need_sbc.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('./lib/args.cjs');
const { loadCores, currentVersion, repoRoot } = require('./lib/context.cjs');
const { createNodeIO } = require('./lib/nodeIO.cjs');
const { bestStatus } = require('./lib/best.cjs');
const { planSbc, computeSbc } = require('./lib/sbc.cjs');

const VERSION_NAME_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const log = (text) => process.stdout.write(`${text}\n`);

async function settle({ io, dir, previousDir, force }) {
  const plan = { needBest: false, needSbc: false, bestState: 'forced', sbcPending: 0, sbcTotal: 0, touched: false };
  if (force) return { ...plan, needBest: true, needSbc: true };

  const best = await bestStatus({ io, dir, previousDir, force: false });
  plan.bestState = best.state;
  if (best.state === 'compute') plan.needBest = true;
  if (best.state === 'reuse') {
    await io.store.writeJson(`${dir}/fatal_best.json`, best.earlier);
    plan.touched = true;
  }

  const sbc = await planSbc({ io, dir, previousDir, force: false });
  plan.sbcTotal = sbc.sbcs.length;
  plan.sbcPending = sbc.pending.length;
  if (sbc.pending.length) {
    plan.needSbc = true; // a new or changed SBC (or no earlier file): the sbc job solves only those
  } else {
    // Everything has a stored solution: writing the file is instant (and it may differ, e.g. an SBC that is gone or a
    // legacy entry upgraded to a frozen one).
    const before = JSON.stringify(await io.store.readJson(`${dir}/sbc_solutions.json`));
    await computeSbc({ io, dir, previousDir, jobs: 1, force: false, log });
    if (JSON.stringify(await io.store.readJson(`${dir}/sbc_solutions.json`)) !== before) plan.touched = true;
  }
  return plan;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { values: ['state', 'out', 'before'], flags: ['force'] });
  if (!args.state || !args.out) throw new Error('uso: plan.cjs --state <dir> --out <dir> [--before <version>] [--force]');
  const out = path.resolve(args.out);
  fs.mkdirSync(out, { recursive: true });
  const { core } = loadCores();
  const io = createNodeIO({ repoRoot, stateDir: path.resolve(args.state), core });
  const { state, name } = await currentVersion(io, core);

  let plan = { version: name, changed: false, publish: false, needBest: false, needSbc: false, bestState: 'none', sbcPending: 0, sbcTotal: 0, reason: '' };
  if (!name) {
    plan.reason = 'ninguna versión en uso: los datos del servidor coinciden con los de la app, no hay nada que publicar';
  } else if (!VERSION_NAME_RX.test(name)) {
    throw new Error('nombre de versión no válido');
  } else {
    plan.changed = name !== (args.before ?? '');
    const settled = await settle({ io, dir: `versions/${name}`, previousDir: state.previous ? `versions/${state.previous}` : null, force: Boolean(args.force) });
    plan = { ...plan, ...settled };
    plan.publish = plan.changed || plan.needBest || plan.needSbc || settled.touched || Boolean(args.force);
    plan.reason = plan.publish ? '' : 'sin cambios: no se publica';
  }
  delete plan.touched;
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan, null, 2));
  log(`Plan: ${JSON.stringify(plan)}`);
  if (process.env.GITHUB_OUTPUT) {
    const lines = [`version=${plan.version ?? ''}`, `publish=${plan.publish}`, `need_best=${plan.needBest}`, `need_sbc=${plan.needSbc}`];
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
