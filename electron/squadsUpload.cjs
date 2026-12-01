/**
 * Desktop side of the squads in the cloud: uploads the Fatal squads this PC computed (personal and Best, complete or
 * partial) to /api/squads so the phone can show them without the PC being on. Used by the open app (through IPC) and by
 * the headless update. Only when the user has a sync code (same code, same Bearer auth as /api/sync); it never throws
 * (a failure is one line through `note`, never containing the code) and never blocks the computation.
 * Throttled per part: at most one upload every `minGapMs`, the latest state is kept and sent when the gap is over; the
 * same state is never sent twice. `force` sends right away (end of a computation).
 */
const { isSyncCode, DEFAULT_BASE_URL } = require('./cloudSync.cjs');

const SQUADS_PATH = '/api/squads';
const TIMEOUT_MS = 20000;
const MIN_GAP_MS = 15000;
const MAX_BODY_BYTES = 512 * 1024;
const PARTS = ['personal', 'best'];

const slots = (file) => (file ? file.sim.concat(file.myclub) : []);
const doneOf = (file) => slots(file).filter((e) => e !== null && e !== undefined).length;

/** A cheap fingerprint of what would be sent (key, how many done, computing): the same state is not uploaded twice. */
const stateOf = (p) => `${p.key}|${doneOf(p.file)}|${p.file ? slots(p.file).length : 0}|${p.computing ? 1 : 0}`;

function createSquadsUploader({
  getCode, fetchImpl = globalThis.fetch, baseUrl = DEFAULT_BASE_URL, note = () => undefined, now = Date.now,
  minGapMs = MIN_GAP_MS, setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = TIMEOUT_MS,
}) {
  const lastSent = {};
  const lastState = {};
  const pending = {};
  const timers = {};

  async function send(name, payload) {
    const code = getCode();
    if (!isSyncCode(code)) return false; // no sync code: nothing leaves this PC
    const state = stateOf(payload);
    if (lastState[name] === state) return true;
    const body = JSON.stringify({
      version: 1, [name]: { key: payload.key, file: payload.file ?? null, updatedAt: now(), computing: Boolean(payload.computing) },
    });
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      note(`nube: ${name} demasiado grande para subirla`);
      return false;
    }
    lastSent[name] = now();
    try {
      const res = await fetchImpl(new URL(SQUADS_PATH, baseUrl).href, {
        method: 'PUT',
        headers: { authorization: `Bearer ${code}`, 'content-type': 'application/json', accept: 'application/json' },
        body, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store',
      });
      if (!res.ok) {
        note(`nube: ${name} no se pudo subir (HTTP ${res.status})`);
        return false;
      }
      lastState[name] = state;
      return true;
    } catch (err) {
      note(`nube: ${name} no se pudo subir (${err instanceof Error ? err.message : String(err)})`);
      return false;
    }
  }

  function arm(name, wait) {
    if (timers[name] !== undefined) return;
    timers[name] = setTimer(() => {
      timers[name] = undefined;
      const payload = pending[name];
      pending[name] = undefined;
      if (payload) void send(name, payload);
    }, wait);
    timers[name]?.unref?.();
  }

  return {
    /**
     * Upload (or schedule) the current state of one part. `payload` = { key, file (complete/partial/null), computing }.
     * Resolves true when sent (or already up to date); never rejects.
     */
    async upload(name, payload, { force = false } = {}) {
      try {
        if (!PARTS.includes(name) || !payload || typeof payload.key !== 'string') return false;
        if (!isSyncCode(getCode())) return false;
        const wait = (lastSent[name] ?? 0) + minGapMs - now();
        if (force || wait <= 0) {
          if (timers[name] !== undefined) clearTimer(timers[name]);
          timers[name] = undefined;
          pending[name] = undefined;
          return await send(name, payload);
        }
        pending[name] = payload;
        arm(name, wait);
        return false;
      } catch (err) {
        note(`nube: ${name} no se pudo subir (${err instanceof Error ? err.message : String(err)})`);
        return false;
      }
    },
  };
}

module.exports = { createSquadsUploader, MIN_GAP_MS };
