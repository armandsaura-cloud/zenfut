const { LIMITS, parseManifest, verifyPackage } = require('./packageVerify.cjs');
const { readBodyCapped, MAX_JSON_BYTES } = require('./netLimits.cjs');
const { HttpError, withRetry } = require('./netRetry.cjs');

/**
 * Download of the signed daily data package from the GitHub releases of the public repository (made by
 * .github/workflows/daily-data.yml). Only https on the GitHub hosts below; the release asset links redirect to GitHub's
 * download host, so redirects are followed but the final address must be on the list too. Nothing is trusted before
 * packageVerify.cjs checks the Ed25519 signature with the key embedded here (the same as keys/package-ed25519.pub.pem):
 * whoever controls the download path still cannot hand the app different data.
 */
const PACKAGE_REPO = 'ghostjaleo352/zenfut';
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEASl94/9PCOOegIdHXAUuRSi1fIeryAB2CSpwMB3XWxj4=
-----END PUBLIC KEY-----
`;
const HOSTS = new Set(['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const TAG_RX = /^datos-\d{8}-\d{4}$/;
/** owner/name; each part starts with a letter, digit, "_" or "-" (never "." or ".."). */
const REPO_RX = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const SIGNATURE_MAX_BYTES = 4096;
const TIMEOUT_MS = 60_000;

function assertGithubUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !HOSTS.has(parsed.hostname)) {
    throw new Error('servidor de paquetes no permitido');
  }
}

/**
 * `fetchImpl(url, init)` is a fetch (net.fetch in the app); `appVersion` the running app's version (a package that needs a
 * newer app is refused); `repo`, `publicKeyPem` and `retry` are for the tests.
 */
function createPackageSource({ fetchImpl, userAgent, appVersion, repo = PACKAGE_REPO, publicKeyPem = PUBLIC_KEY_PEM, timeoutMs = TIMEOUT_MS, retry = {} }) {
  if (!REPO_RX.test(repo)) throw new Error('repositorio de paquetes no válido');

  /** The body of `url` (at most `max` bytes), or null on HTTP 404. A network error, 429 or 5xx is tried again. */
  const get = (url, max, accept) => withRetry(async () => {
    assertGithubUrl(url);
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow', headers: { 'User-Agent': userAgent, Accept: accept } });
    if (res.url) assertGithubUrl(res.url);
    if (res.status === 404) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new HttpError(res.status);
    }
    return readBodyCapped(res, max);
  }, retry);

  /** Tag of the newest release (`datos-AAAAMMDD-HHMM`), or null when there is none. */
  async function latestTag() {
    const body = await get(`https://api.github.com/repos/${repo}/releases/latest`, MAX_JSON_BYTES, 'application/vnd.github+json');
    if (!body) return null;
    const tag = JSON.parse(Buffer.from(body).toString('utf-8'))?.tag_name;
    if (typeof tag !== 'string' || !TAG_RX.test(tag)) throw new Error('etiqueta de paquete no válida');
    return tag;
  }

  /**
   * The newest package, verified, as { manifest: { sequence, generatedAt, baseBundle, versionName }, files: Map }; null when
   * there is none newer than `lastSequence` or it was built on other installed data than `baseBundle`. The manifest is read
   * first (a few KB) so an old package is never downloaded whole; that early look decides nothing on its own: everything is
   * checked again against the signature. Throws on network and verification errors.
   */
  async function fetchPackage({ lastSequence, baseBundle }) {
    const tag = await latestTag();
    if (!tag) return null;
    const base = `https://github.com/${repo}/releases/download/${tag}`;
    const manifestBytes = await get(`${base}/manifest.json`, LIMITS.manifestBytes, 'application/octet-stream');
    if (!manifestBytes) return null;
    const peek = parseManifest(Buffer.from(manifestBytes));
    if ((lastSequence !== null && lastSequence !== undefined && peek.sequence <= lastSequence) || peek.baseBundle !== baseBundle) return null;
    const signature = await get(`${base}/manifest.sig`, SIGNATURE_MAX_BYTES, 'application/octet-stream');
    const packageGz = await get(`${base}/package.json.gz`, LIMITS.packageBytes, 'application/octet-stream');
    if (!signature || !packageGz) throw new Error('al paquete publicado le faltan archivos');
    const options = { appVersion, ...(Number.isInteger(lastSequence) ? { lastSequence } : {}) };
    const { manifest, files } = verifyPackage({ manifestBytes, signature: Buffer.from(signature).toString('utf-8'), packageGz, publicKeyPem }, options);
    if (manifest.baseBundle !== baseBundle) return null;
    const { sequence, generatedAt, versionName } = manifest;
    return { manifest: { sequence, generatedAt, baseBundle: manifest.baseBundle, versionName }, files };
  }

  return { fetchPackage, latestTag };
}

module.exports = { createPackageSource, PACKAGE_REPO, PUBLIC_KEY_PEM };
