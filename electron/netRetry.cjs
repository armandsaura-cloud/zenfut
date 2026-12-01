/**
 * Retry of transient network failures for the updater: a network error, a timeout, HTTP 429 or any 5xx are tried again
 * (3 attempts, about 2 s then 6 s apart, plus jitter); any other error (HTTP 4xx, a body over the cap, bad JSON, a URL
 * outside the allow-list) fails at once. Each attempt is a fresh request, so it gets its own timeout.
 */
const ATTEMPTS = 3;
const DELAYS_MS = [2000, 6000];
const JITTER_MS = 1000;

class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

const TRANSIENT_NAMES = new Set(['TimeoutError', 'AbortError']);
const TRANSIENT_MESSAGE = /net::ERR_(?!TOO_MANY_REDIRECTS)|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up/i;

function isTransient(err) {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof HttpError) return err.status === 429 || err.status >= 500;
  if (TRANSIENT_NAMES.has(err.name)) return true;
  if (err instanceof TypeError) return !/redirect/i.test(String(err.cause?.message ?? err.message));
  return TRANSIENT_MESSAGE.test(String(err.message ?? ''));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `task` (one whole request, body included) up to `attempts` times while it fails with a transient error. */
async function withRetry(task, { attempts = ATTEMPTS, delays = DELAYS_MS, sleep = wait, random = Math.random } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (err) {
      if (attempt >= attempts || !isTransient(err)) throw err;
      await sleep((delays[attempt - 1] ?? delays[delays.length - 1]) + Math.floor(random() * JITTER_MS));
    }
  }
}

module.exports = { HttpError, isTransient, withRetry };
