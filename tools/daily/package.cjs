/**
 * node tools/daily/package.cjs --state <dir> --out <pkgdir> --sequence <n> [--key <pem file>]
 * Builds the signed data package of the version in use (<state>/state.json "current") into <pkgdir>:
 * package.json.gz, manifest.json, manifest.sig (the files of the version plus data/runner_state.json, see lib/runnerState.cjs). The Ed25519 key comes from the env var PACKAGE_SIGNING_KEY (PEM) or --key.
 * The key is never printed. Format: see electron/packageVerify.cjs.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('./lib/args.cjs');
const { collectPackageFiles } = require('./lib/packageFiles.cjs');
const { buildPackage } = require('./lib/packageBuild.cjs');
const { RUNNER_STATE_PATH, extractRunnerState } = require('./lib/runnerState.cjs');

function readKey(args) {
  const fromEnv = process.env.PACKAGE_SIGNING_KEY;
  if (args.key) return fs.readFileSync(path.resolve(args.key), 'utf-8');
  if (fromEnv && fromEnv.trim()) return fromEnv.replace(/\\n/g, '\n');
  throw new Error('falta la clave de firma: variable PACKAGE_SIGNING_KEY o --key <archivo>');
}

function main() {
  const args = parseArgs(process.argv.slice(2), { values: ['state', 'out', 'sequence', 'key', 'generated-at'], flags: [] });
  if (!args.state || !args.out || args.sequence === undefined) throw new Error('uso: package.cjs --state <dir> --out <dir> --sequence <n> [--key <pem>]');
  const state = path.resolve(args.state);
  const saved = JSON.parse(fs.readFileSync(path.join(state, 'state.json'), 'utf-8'));
  if (!saved.current) throw new Error('el estado no tiene versión en uso: no hay nada que empaquetar');
  const collected = collectPackageFiles(state, saved.current);
  const { warnings } = collected;
  // The runner's memory (config seen, ...) rides in the signed package, so the next run can pick up where this one stopped.
  const files = new Map([...collected.files, [RUNNER_STATE_PATH, Buffer.from(JSON.stringify(extractRunnerState(saved)))]].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const appVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf-8')).version;
  const built = buildPackage({
    files, sequence: Number(args.sequence), versionName: saved.current, baseBundle: saved.baseBundle, minAppVersion: appVersion,
    privateKeyPem: readKey(args), ...(args['generated-at'] ? { generatedAt: args['generated-at'] } : {}),
  });
  const out = path.resolve(args.out);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'package.json.gz'), built.packageGz);
  fs.writeFileSync(path.join(out, 'manifest.json'), built.manifestBytes);
  fs.writeFileSync(path.join(out, 'manifest.sig'), built.signature);
  for (const w of warnings) process.stdout.write(`aviso: ${w}\n`);
  process.stdout.write(`Paquete ${saved.current} (secuencia ${args.sequence}): ${files.size} archivos, ${built.packageGz.length} bytes -> ${out}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
