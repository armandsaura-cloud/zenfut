const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { SCHEMA_VERSION, isSafePackagePath, sha256, verifyPackage } = require('../../../electron/packageVerify.cjs');
const { findForbidden } = require('./neutral.cjs');

/**
 * Builds the package from a Map(path -> Buffer): the gzip container, the manifest and its Ed25519 signature. Fails (before
 * anything is signed) when a path is not allowed or a file carries a forbidden word; verifies its own output with the public
 * key of the signing key. `privateKeyPem` is never logged or returned.
 */
function buildPackage({ files, sequence, versionName, baseBundle, minAppVersion, privateKeyPem, generatedAt = new Date().toISOString() }) {
  if (!Number.isInteger(sequence) || sequence < 0) throw new Error('--sequence debe ser un entero >= 0');
  const bad = [...files.keys()].filter((p) => !isSafePackagePath(p));
  if (bad.length) throw new Error(`rutas no permitidas en el paquete: ${bad.slice(0, 5).join(', ')}`);
  const forbidden = findForbidden(files);
  if (forbidden.length) throw new Error(`datos no neutrales (palabra prohibida) en: ${forbidden.join('; ')}`);

  const encoded = Object.fromEntries([...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString('base64')]));
  const packageGz = zlib.gzipSync(Buffer.from(JSON.stringify({ schemaVersion: SCHEMA_VERSION, files: encoded })), { level: 9 });
  const manifest = {
    schemaVersion: SCHEMA_VERSION, sequence, generatedAt, minAppVersion, baseBundle, versionName,
    files: [...files].map(([path, bytes]) => ({ path, size: bytes.length, sha256: sha256(bytes) })),
    packageSha256: sha256(packageGz), packageSize: packageGz.length,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8');
  const signature = crypto.sign(null, manifestBytes, crypto.createPrivateKey(privateKeyPem)).toString('base64');
  const publicKeyPem = crypto.createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' });
  verifyPackage({ manifestBytes, signature, packageGz, publicKeyPem });
  return { manifest, manifestBytes, signature, packageGz };
}

module.exports = { buildPackage };
