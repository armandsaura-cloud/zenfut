/**
 * node tools/daily/unpack.cjs <pkgdir> --pub <public key pem> --state <dir>
 * Verifies a published package (manifest.json, manifest.sig, package.json.gz in <pkgdir>) with the same code the app uses
 * (electron/packageVerify.cjs) and unpacks it into <dir> as the runner's state: the version in use under versions/<name>/, the
 * images under assets/img/ and a state.json rebuilt from the manifest and data/runner_state.json. Nothing is trusted before
 * the signature checks out. Refuses (exit 1, nothing left behind) on any failure, and when <dir> already holds something.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('./lib/args.cjs');
const { parseRunnerState, RUNNER_STATE_PATH } = require('./lib/runnerState.cjs');
const { verifyPackage, isSafePackagePath } = require('../../electron/packageVerify.cjs');

const VERSION_NAME_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DATA_FILE_RX = /^data\/[A-Za-z0-9_.-]+\.json$/;

/** Absolute path of `rel` inside `base`, or throws when it would leave it (zip-slip guard on top of the path allowlist). */
function target(base, rel) {
  const file = path.resolve(base, rel);
  if (!file.startsWith(base + path.sep)) throw new Error(`ruta fuera de la carpeta de estado: ${rel.slice(0, 80)}`);
  return file;
}

/** Where a package path goes inside the state folder, or null for the runner state (which becomes state.json). */
function destinationOf(packagePath, versionName) {
  if (packagePath === RUNNER_STATE_PATH) return null;
  if (!isSafePackagePath(packagePath)) throw new Error(`ruta no permitida: ${packagePath.slice(0, 80)}`);
  if (packagePath.startsWith('assets/img/')) return packagePath;
  if (!DATA_FILE_RX.test(packagePath)) throw new Error(`archivo de datos no permitido: ${packagePath.slice(0, 80)}`);
  return `versions/${versionName}/${packagePath.slice('data/'.length)}`;
}

function assertEmptyFolder(dir) {
  if (!fs.existsSync(dir)) return;
  if (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length > 0) throw new Error(`la carpeta de estado ya existe y no está vacía: ${dir}`);
}

/**
 * Verifies and unpacks. `dir` holds the three package files, `publicKeyPem` is the trusted key, `stateDir` the (empty or
 * missing) destination. Everything is checked and written to a sibling temporary folder first; it replaces `stateDir`
 * only when complete. Returns { manifest, versionName, files }.
 */
function unpackPackage({ dir, publicKeyPem, stateDir }) {
  const base = path.resolve(stateDir);
  assertEmptyFolder(base);
  const { manifest, files } = verifyPackage({
    manifestBytes: fs.readFileSync(path.join(dir, 'manifest.json')),
    signature: fs.readFileSync(path.join(dir, 'manifest.sig'), 'utf-8'),
    packageGz: fs.readFileSync(path.join(dir, 'package.json.gz')),
    publicKeyPem,
  });
  const versionName = manifest.versionName;
  if (!VERSION_NAME_RX.test(versionName) || versionName.includes('..')) throw new Error('nombre de versión no válido en el manifest');
  const runner = files.get(RUNNER_STATE_PATH);
  if (!runner) throw new Error(`el paquete no trae ${RUNNER_STATE_PATH}`);
  const runnerState = parseRunnerState(runner.toString('utf-8'));

  const tmp = `${base}.unpack-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    fs.mkdirSync(tmp, { recursive: true });
    for (const [packagePath, bytes] of files) {
      const rel = destinationOf(packagePath, versionName);
      if (rel === null) continue;
      const file = target(tmp, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    }
    const state = { current: versionName, previous: null, baseBundle: manifest.baseBundle, ...runnerState, lastCheck: null, lastResult: null, lastUpdate: null };
    fs.writeFileSync(path.join(tmp, 'state.json'), JSON.stringify(state));
    fs.rmSync(base, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(base), { recursive: true });
    fs.renameSync(tmp, base);
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
  return { manifest, versionName, files: files.size };
}

function main() {
  const args = parseArgs(process.argv.slice(2), { values: ['pub', 'state'], flags: [] });
  if (args._.length !== 1 || !args.pub || !args.state) throw new Error('uso: unpack.cjs <pkgdir> --pub <pem> --state <dir>');
  const result = unpackPackage({ dir: path.resolve(args._[0]), publicKeyPem: fs.readFileSync(path.resolve(args.pub), 'utf-8'), stateDir: args.state });
  process.stdout.write(`OK: secuencia ${result.manifest.sequence}, versión ${result.versionName}, ${result.files} archivos -> ${path.resolve(args.state)}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`FAIL${err && err.code ? ` [${err.code}]` : ''}: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

module.exports = { unpackPackage };
