/**
 * node tools/daily/keygen.cjs: makes the Ed25519 key pair that signs the daily data package.
 * Private key -> <home>/.zenfut/signing/package-ed25519.pem (outside the repository, owner-only); public key ->
 * keys/package-ed25519.pub.pem (committed; the desktop app ships it). Refuses to overwrite either file. Never prints the private key.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const privateFile = path.join(os.homedir(), '.zenfut', 'signing', 'package-ed25519.pem');
const publicFile = path.join(__dirname, '..', '..', 'keys', 'package-ed25519.pub.pem');

function main() {
  for (const file of [privateFile, publicFile]) if (fs.existsSync(file)) throw new Error(`ya existe ${file}: no se sobrescribe`);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(privateFile), { recursive: true });
  fs.mkdirSync(path.dirname(publicFile), { recursive: true });
  fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }), { flag: 'wx' });
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  process.stdout.write(`Clave privada: ${privateFile}\nClave pública: ${publicFile}\nHuella SHA-256 de la pública: ${fingerprint}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
