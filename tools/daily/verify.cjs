/** node tools/daily/verify.cjs <pkgdir> --pub <public key pem> [--last-sequence N]  -> prints OK, or FAIL and exits 1. */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('./lib/args.cjs');
const { verifyPackage } = require('../../electron/packageVerify.cjs');

function main() {
  const args = parseArgs(process.argv.slice(2), { values: ['pub', 'last-sequence'], flags: [] });
  if (args._.length !== 1 || !args.pub) throw new Error('uso: verify.cjs <pkgdir> --pub <pem>');
  const dir = path.resolve(args._[0]);
  const { manifest, files } = verifyPackage({
    manifestBytes: fs.readFileSync(path.join(dir, 'manifest.json')),
    signature: fs.readFileSync(path.join(dir, 'manifest.sig'), 'utf-8'),
    packageGz: fs.readFileSync(path.join(dir, 'package.json.gz')),
    publicKeyPem: fs.readFileSync(path.resolve(args.pub), 'utf-8'),
  }, args['last-sequence'] !== undefined ? { lastSequence: Number(args['last-sequence']) } : {});
  process.stdout.write(`OK: secuencia ${manifest.sequence}, versión ${manifest.versionName}, ${files.size} archivos, ${manifest.packageSize} bytes\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`FAIL${err && err.code ? ` [${err.code}]` : ''}: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
