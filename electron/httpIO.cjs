const { readBodyCapped, MAX_IMAGE_BYTES, MAX_JSON_BYTES } = require('./netLimits.cjs');
const { HttpError, withRetry } = require('./netRetry.cjs');

/**
 * The network half of the updater's RunnerIO (getJson / getBytes), shared by the Electron app (net.fetch) and the headless
 * daily job (global fetch): only https on the allow-list (`assertAllowedUrl`), a redirect is an error, one timeout per
 * attempt, retry of transient failures (netRetry.cjs) and the byte caps of netLimits.cjs.
 * `fetchImpl(url, init)` is a fetch; `retry` is passed to withRetry (tests use it to avoid real waiting).
 */
const TIMEOUT_MS = 30_000;

function createHttpIO({ fetchImpl, assertAllowedUrl, userAgent, timeoutMs = TIMEOUT_MS, retry = {} }) {
  const get = (url) => {
    assertAllowedUrl(url);
    return fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': userAgent }, redirect: 'error' });
  };
  // A network error, a timeout, 429 or 5xx is tried again (netRetry.cjs); any other HTTP error is final.
  const getChecked = async (url, read) => {
    assertAllowedUrl(url);
    return withRetry(async () => {
      const res = await get(url);
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new HttpError(res.status);
      }
      return read(res);
    }, retry);
  };
  return {
    async getJson(url) {
      return JSON.parse(Buffer.from(await getChecked(url, (res) => readBodyCapped(res, MAX_JSON_BYTES))).toString('utf-8'));
    },
    async getBytes(url) {
      // A missing, unreachable, forbidden or oversized image is retried on the next run; it never stops the update.
      try {
        return await getChecked(url, (res) => readBodyCapped(res, MAX_IMAGE_BYTES));
      } catch {
        return null;
      }
    },
  };
}

module.exports = { createHttpIO };
