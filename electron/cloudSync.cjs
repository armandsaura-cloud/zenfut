/**
 * Desktop side of the cloud sync: makes the HTTPS calls to the web app's /api/sync (the renderer's CSP stays closed, so
 * the page never talks to the network itself). The sync code lives in user-data.json and is only ever sent as the
 * `Authorization: Bearer` header of these calls. The engine and the merge rules are in the renderer (src/lib/sync/cloudSync.ts).
 */

const brand = require('../brand.cjs');

const DEFAULT_BASE_URL = brand.siteUrl.replace(/\/+$/, '');
const SYNC_PATH = '/api/sync';
const TIMEOUT_MS = 15000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const CODE_RE = /^[A-Z2-7]{26}$/;

const isSyncCode = (x) => typeof x === 'string' && CODE_RE.test(x);

const isPlainObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * `getCode` returns the saved code. Result: { ok: true, doc } or { ok: false, kind: 'auth'|'network'|'rejected'|'server', message }.
 * `fetchImpl` is injectable for tests (Electron's net.fetch in the app).
 */
function createCloudSyncClient({ getCode, fetchImpl = globalThis.fetch, baseUrl = DEFAULT_BASE_URL, timeoutMs = TIMEOUT_MS }) {
  async function request(method, doc) {
    const code = getCode();
    if (!isSyncCode(code)) return { ok: false, kind: 'auth', message: 'Sin código de sincronización' };
    const headers = { authorization: `Bearer ${code}`, accept: 'application/json' };
    const init = { method, headers, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' };
    if (method === 'PUT') {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(doc);
    }
    let res;
    let text;
    try {
      res = await fetchImpl(new URL(SYNC_PATH, baseUrl).href, init);
      text = await res.text();
    } catch (err) {
      return { ok: false, kind: 'network', message: err instanceof Error ? err.message : String(err) };
    }
    const known = serverTimeOf(res);
    const serverTime = known === null ? {} : { serverTime: known };
    if (res.status === 401) return { ok: false, kind: 'auth', message: 'unauthorized', ...serverTime };
    if (res.status === 400 || res.status === 413) return { ok: false, kind: 'rejected', message: errorName(text), ...serverTime };
    if (!res.ok) return { ok: false, kind: 'server', message: `HTTP ${res.status}`, ...serverTime };
    if (text.length > MAX_RESPONSE_BYTES) return { ok: false, kind: 'server', message: 'respuesta demasiado grande' };
    try {
      const parsed = JSON.parse(text);
      if (!isPlainObject(parsed) || !isPlainObject(parsed.items)) throw new Error('shape');
      return { ok: true, doc: parsed, ...serverTime };
    } catch {
      return { ok: false, kind: 'server', message: 'respuesta no válida' };
    }
  }
  return { get: () => request('GET'), put: (doc) => request('PUT', doc) };
}

/**
 * The server's clock (ms) from the `Date` header of the answer, or null. The page uses it to stamp changes with the
 * server's time, so a wrong clock on this PC cannot make the server refuse the writes (`future_timestamp`).
 */
function serverTimeOf(res) {
  try {
    const header = res.headers?.get?.('date');
    const at = header ? Date.parse(header) : NaN;
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

function errorName(text) {
  try {
    const { error } = JSON.parse(text);
    return typeof error === 'string' ? error.slice(0, 80) : '';
  } catch {
    return '';
  }
}

module.exports = { createCloudSyncClient, isSyncCode, DEFAULT_BASE_URL };
