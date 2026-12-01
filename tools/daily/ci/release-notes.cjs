/**
 * node tools/daily/ci/release-notes.cjs --plan <plan.json> --run <data run.json> --sequence <n> --out <file>
 * Short release notes (Spanish, plain text) from what the run decided; no data content beyond the update summary line.
 */
const fs = require('node:fs');
const { parseArgs } = require('../lib/args.cjs');

const oneLine = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);

function main() {
  const args = parseArgs(process.argv.slice(2), { values: ['plan', 'run', 'sequence', 'out'], flags: [] });
  if (!args.plan || !args.run || !args.sequence || !args.out) throw new Error('uso: release-notes.cjs --plan --run --sequence --out');
  const plan = JSON.parse(fs.readFileSync(args.plan, 'utf-8'));
  let summary = '';
  try {
    summary = JSON.parse(fs.readFileSync(args.run, 'utf-8')).phases?.data?.message ?? '';
  } catch { /* no data run (not expected) */ }
  const best = plan.needBest ? 'recalculadas' : 'reutilizadas';
  const sbc = plan.needSbc ? `${plan.sbcPending} de ${plan.sbcTotal} recalculadas` : `${plan.sbcTotal} reutilizadas`;
  const lines = [
    `Paquete de datos ${oneLine(plan.version)} (secuencia ${Number(args.sequence)}).`,
    `Novedades: ${oneLine(summary) || 'sin novedades en los datos del servidor'}.`,
    `Plantillas Best: ${best}. Soluciones SBC: ${sbc}.`,
    'Firmado: manifest.sig es la firma Ed25519 de manifest.json.',
  ];
  fs.writeFileSync(args.out, `${lines.join('\n')}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`release-notes: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
