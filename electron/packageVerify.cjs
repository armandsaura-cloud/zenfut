const crypto = require('node:crypto');
const zlib = require('node:zlib');

/**
 * Verification of the signed daily data package (made by tools/daily/package.cjs, downloaded by the desktop app in a later
 * phase). Nothing in the package is trusted before the signature checks out:
 *
 *   manifest.json    the manifest; its exact bytes are signed
 *   manifest.sig     Ed25519 signature of those bytes, base64
 *   package.json.gz  gzip of { schemaVersion: 1, files: { "<path>": "<base64>" } }
 *
 * The manifest lists every file (path, size, sha256) plus the sha256 and size of package.json.gz. Order of the checks:
 * signature -> manifest shape -> package size and hash -> gunzip under a size cap -> container shape -> every path is safe
 * and listed -> sizes and hashes of every file. Any failure throws a PackageError with a stable `code`.
 */
const SCHEMA_VERSION = 1;
/** Folders a package may write into: the data of a version and the images of a version. */
const PATH_RX = /^(data|assets\/img)\/[A-Za-z0-9_/.-]+\.(json|png|webp)$/;
const SHA256_RX = /^[0-9a-f]{64}$/;
const BASE64_RX = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const LIMITS = Object.freeze({
  manifestBytes: 2 * 1024 * 1024,
  packageBytes: 64 * 1024 * 1024,
  /** Size of the container JSON after gunzip (base64 text included). */
  unpackedBytes: 256 * 1024 * 1024,
  fileBytes: 40 * 1024 * 1024,
  files: 5000,
});

class PackageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PackageError';
    this.code = code;
  }
}
const fail = (code, message) => { throw new PackageError(code, message); };
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** True for a relative path the package may carry: allowed folder and extension, no "..", no ".", no empty or backslash parts. */
function isSafePackagePath(path) {
  if (typeof path !== 'string' || path.length > 200 || !PATH_RX.test(path)) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

function publicKeyOf(pem) {
  let key;
  try {
    key = crypto.createPublicKey(pem);
  } catch {
    return fail('bad-key', 'clave pública no válida');
  }
  if (key.asymmetricKeyType !== 'ed25519') fail('bad-key', 'la clave pública no es Ed25519');
  return key;
}

/** True when `signature` (base64) is the Ed25519 signature of exactly `manifestBytes` made with the key behind `publicKeyPem`. */
function verifySignature(manifestBytes, signature, publicKeyPem) {
  const key = publicKeyOf(publicKeyPem);
  const text = typeof signature === 'string' ? signature.trim() : '';
  if (!BASE64_RX.test(text) || text.length === 0) return false;
  return crypto.verify(null, manifestBytes, key, Buffer.from(text, 'base64'));
}

const isCount = (n) => Number.isInteger(n) && n >= 0 && Number.isSafeInteger(n);

/** The manifest object from its bytes; throws when its shape is not the one of SCHEMA_VERSION. */
function parseManifest(manifestBytes, limits = LIMITS) {
  if (manifestBytes.length > limits.manifestBytes) fail('manifest-too-large', 'manifest demasiado grande');
  let m;
  try {
    m = JSON.parse(Buffer.from(manifestBytes).toString('utf-8'));
  } catch {
    return fail('manifest-json', 'manifest no es JSON');
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('manifest-shape', 'manifest no válido');
  if (m.schemaVersion !== SCHEMA_VERSION) fail('schema', `versión de esquema no admitida (${String(m.schemaVersion)})`);
  const texts = ['generatedAt', 'minAppVersion', 'baseBundle', 'versionName'];
  if (!isCount(m.sequence) || !isCount(m.packageSize) || texts.some((k) => typeof m[k] !== 'string' || !m[k])) fail('manifest-shape', 'campos del manifest no válidos');
  if (Number.isNaN(Date.parse(m.generatedAt))) fail('manifest-shape', 'generatedAt no es una fecha');
  if (!SHA256_RX.test(m.packageSha256 ?? '')) fail('manifest-shape', 'packageSha256 no válido');
  if (!Array.isArray(m.files) || m.files.length === 0 || m.files.length > limits.files) fail('manifest-shape', 'lista de archivos no válida');
  const seen = new Set();
  for (const f of m.files) {
    if (!f || typeof f !== 'object' || !isSafePackagePath(f.path)) fail('path', `ruta no permitida: ${String(f?.path).slice(0, 80)}`);
    if (seen.has(f.path)) fail('path', `ruta repetida: ${f.path}`);
    seen.add(f.path);
    if (!isCount(f.size) || f.size > limits.fileBytes || !SHA256_RX.test(f.sha256 ?? '')) fail('manifest-shape', `entrada no válida: ${f.path}`);
  }
  return m;
}

function unpack(packageGz, limits = LIMITS) {
  let text;
  try {
    text = zlib.gunzipSync(packageGz, { maxOutputLength: limits.unpackedBytes }).toString('utf-8');
  } catch {
    return fail('gunzip', 'paquete dañado o demasiado grande al descomprimir');
  }
  let container;
  try {
    container = JSON.parse(text);
  } catch {
    return fail('container-json', 'el contenido del paquete no es JSON');
  }
  if (!container || typeof container !== 'object' || container.schemaVersion !== SCHEMA_VERSION) fail('schema', 'contenedor con esquema no admitido');
  if (!container.files || typeof container.files !== 'object' || Array.isArray(container.files)) fail('container-shape', 'contenedor sin archivos');
  return container.files;
}

/** Compares "1.30.0"-style versions: true when `app` >= `min` (missing parts count as 0; a non-numeric part fails). */
function appVersionAtLeast(app, min) {
  const parse = (v) => String(v).split('.').map((n) => (/^\d+$/.test(n) ? Number(n) : Number.NaN));
  const [a, b] = [parse(app), parse(min)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0];
    if (Number.isNaN(x) || Number.isNaN(y)) return false;
    if (x !== y) return x > y;
  }
  return true;
}

/**
 * Verifies a package. `manifestBytes` and `packageGz` are Buffers/Uint8Arrays, `signature` the text of manifest.sig,
 * `publicKeyPem` the key the app ships. Options: `lastSequence` (reject a package that is not newer: rollback protection),
 * `appVersion` (reject one that needs a newer app), `limits` (override of LIMITS, for tests). Returns { manifest, files: Map(path -> Buffer) }.
 */
function verifyPackage({ manifestBytes, signature, packageGz, publicKeyPem }, options = {}) {
  const manifestBuf = Buffer.from(manifestBytes);
  if (!verifySignature(manifestBuf, signature, publicKeyPem)) fail('signature', 'la firma no es válida');
  const limits = { ...LIMITS, ...options.limits };
  const manifest = parseManifest(manifestBuf, limits);
  if (options.lastSequence !== undefined && manifest.sequence <= options.lastSequence) fail('sequence', 'paquete no más nuevo que el instalado');
  if (options.appVersion !== undefined && !appVersionAtLeast(options.appVersion, manifest.minAppVersion)) fail('app-version', 'el paquete necesita una versión más nueva de la app');

  const gz = Buffer.from(packageGz);
  if (gz.length > limits.packageBytes || gz.length !== manifest.packageSize) fail('package-size', 'tamaño del paquete distinto del manifest');
  if (sha256(gz) !== manifest.packageSha256) fail('package-hash', 'el hash del paquete no coincide');

  const encoded = unpack(gz, limits);
  const names = Object.keys(encoded);
  const listed = new Map(manifest.files.map((f) => [f.path, f]));
  const extra = names.find((n) => !listed.has(n));
  if (extra !== undefined) fail('path', `archivo no listado en el manifest: ${extra.slice(0, 80)}`);
  const files = new Map();
  for (const [path, entry] of listed) {
    const b64 = encoded[path];
    if (typeof b64 !== 'string') fail('missing-file', `falta ${path}`);
    if (!BASE64_RX.test(b64)) fail('file-encoding', `${path}: base64 no válido`);
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length !== entry.size) fail('file-size', `${path}: tamaño distinto del manifest`);
    if (sha256(bytes) !== entry.sha256) fail('file-hash', `${path}: el hash no coincide`);
    files.set(path, bytes);
  }
  return { manifest, files };
}

module.exports = { SCHEMA_VERSION, PATH_RX, LIMITS, PackageError, isSafePackagePath, verifySignature, parseManifest, verifyPackage, appVersionAtLeast, sha256 };
