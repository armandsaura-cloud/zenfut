import {
  MAX_CLOCK_SKEW_MS, SYNC_KEYS, SYNC_VERSION, hasItems, parseSyncDoc, reconcile, type SyncDoc, type SyncItem, type SyncItems, type SyncKey,
} from './syncDoc';
import { entriesEqual, fromEntries, mergeEntries, toEntries } from './syncMerge';

/**
 * Cloud sync engine: pure logic, every side effect injected (storage, network, clock), so it is unit-tested without a
 * browser. One cycle = read the server's copy, merge it with ours ITEM BY ITEM (rules in syncMerge.ts; the server only
 * knows one stamp per key, so the merged value is sent with a stamp newer than the server's), adopt what changed and
 * send what the server lacks. There is no separate queue: local changes carry a persisted stamp, so whatever could not
 * be sent (offline, closed app) is simply sent by the next cycle that gets through.
 *
 * Clock: stamps are made with `now() + offset`, where the offset comes from the server's HTTP `Date` header (the
 * transport reports it), so a wrong clock on this device cannot make the server refuse the writes (`future_timestamp`).
 */

export type SyncErrorKind = 'auth' | 'network' | 'rejected' | 'server' | 'clock';
export class SyncError extends Error {
  constructor(readonly kind: SyncErrorKind, message: string) {
    super(message);
    this.name = 'SyncError';
  }
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'ok' | 'offline' | 'badcode' | 'error';
export interface SyncState {
  /** The sync code in use (null = sync is off). */
  code: string | null;
  status: SyncStatus;
  /** When the last cycle finished successfully (ms), or null. */
  lastSync: number | null;
  /** Spanish text of the last problem (null when fine). */
  error: string | null;
}

export interface SyncTransport {
  get(code: string): Promise<unknown>;
  put(code: string, doc: SyncDoc): Promise<unknown>;
  /** The server's time (ms, from the `Date` header) of the latest answer, or null when it had none. */
  serverTime?(): number | null;
}

/** The app's own values, as the engine sees them. */
export interface SyncLocalStore {
  read(key: SyncKey): unknown;
  stamp(key: SyncKey): number;
  setStamp(key: SyncKey, at: number): void;
  /** Stores a value from the cloud and shows it (must not count as a local change). Returns false when it is malformed. */
  apply(key: SyncKey, value: unknown, at: number): boolean;
  /** The value both sides had after the last successful sync (undefined = unknown: nothing is ever deleted). Persisted. */
  base?(key: SyncKey): unknown;
  setBase?(key: SyncKey, value: unknown): void;
}

export interface CodeStore {
  load(): Promise<string | null>;
  save(code: string): Promise<void>;
  clear(): Promise<void>;
}

export interface CloudSyncOptions {
  store: SyncLocalStore;
  codes: CodeStore;
  transport: SyncTransport;
  now?: () => number;
  /** Wait after the last local change before sending (ms). */
  debounceMs?: number;
  /** Time between automatic checks while the app is open (ms). */
  pollMs?: number;
  /** First wait after a failed cycle (ms); doubles up to pollMs. */
  retryMs?: number;
}

export const DEFAULT_DEBOUNCE_MS = 1500;
export const DEFAULT_POLL_MS = 120_000;
export const DEFAULT_RETRY_MS = 15_000;

const MESSAGES: Record<SyncErrorKind, string> = {
  auth: 'El código de sincronización no es válido.',
  network: 'Sin conexión: se reintentará solo.',
  rejected: 'El servidor ha rechazado los datos.',
  server: 'El servidor no responde bien: se reintentará solo.',
  clock: 'La fecha y hora de este equipo no coinciden con las del servidor: corrígelas en Windows.',
};

/** Local stamps further ahead of the server's clock than this are pulled back before sending (the server allows 10 min). */
const STAMP_TOLERANCE_MS = MAX_CLOCK_SKEW_MS / 2;
/** Most PUTs in one cycle (another device may write in between: we merge again and resend). */
const MAX_ROUNDS = 3;

const isFutureRejection = (err: unknown): boolean =>
  err instanceof SyncError && err.kind === 'rejected' && err.message.startsWith('future_timestamp');

export interface CloudSync {
  getState(): SyncState;
  subscribe(listener: () => void): () => void;
  /** Loads the saved code and, if there is one, syncs. */
  start(): Promise<void>;
  /** The user changed `key` just now. */
  noteLocalChange(key: SyncKey): void;
  /** Check now (window focus, back online, "Sincronizar ahora"). */
  syncNow(): Promise<void>;
  setCode(code: string): Promise<void>;
  disable(): Promise<void>;
}

export function createCloudSync(options: CloudSyncOptions): CloudSync {
  const {
    store, codes, transport, now = Date.now,
    debounceMs = DEFAULT_DEBOUNCE_MS, pollMs = DEFAULT_POLL_MS, retryMs = DEFAULT_RETRY_MS,
  } = options;
  let state: SyncState = { code: null, status: 'off', lastSync: null, error: null };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let failures = 0;
  let generation = 0; // bumped when the code changes: results of an older code are ignored

  const setState = (patch: Partial<SyncState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clearTimer();
    if (state.code === null || state.status === 'badcode') return;
    timer = setTimeout(() => { timer = null; void syncNow(); }, ms);
  };

  /** Offset between the server's clock and this device's (ms), learned from the server's `Date` header. */
  let clockOffset = 0;
  const stampNow = () => now() + clockOffset;
  const learnClock = () => {
    const serverTime = transport.serverTime?.();
    if (typeof serverTime === 'number' && Number.isFinite(serverTime)) clockOffset = serverTime - now();
  };
  /** Local stamps ahead of the server's clock (a wrong clock made them) are pulled back to its "now". */
  const clampStamps = (tolerance: number) => {
    const limit = stampNow() + tolerance;
    for (const key of SYNC_KEYS) if (store.stamp(key) > limit) store.setStamp(key, stampNow());
  };

  /** Local items as the server sees them. A value saved before the sync existed (no stamp) is stamped when it is first sent. */
  const localItems = (remote: SyncItems): SyncItems => {
    const items: SyncItems = {};
    for (const key of SYNC_KEYS) {
      const value = store.read(key);
      if (value === undefined) continue;
      let updatedAt = store.stamp(key);
      if (updatedAt === 0 && remote[key] === undefined) {
        updatedAt = stampNow();
        store.setStamp(key, updatedAt);
      }
      items[key] = { value, updatedAt };
    }
    return items;
  };

  /** What to do with one key: adopt the server's copy, and/or send the returned item (merged item by item, see syncMerge.ts). */
  const resolveKey = (key: SyncKey, l: SyncItem | undefined, r: SyncItem | undefined): SyncItem | null => {
    if (!r) return l ?? null;
    if (!l) {
      store.apply(key, r.value, r.updatedAt);
      return null;
    }
    const le = toEntries(key, l.value);
    const re = toEntries(key, r.value);
    if (!le || !re) { // a value that is not shaped like the key: the old rule (newest whole value) decides
      const { pull, push } = reconcile({ [key]: l }, { [key]: r });
      const pulled = pull[key];
      if (pulled) store.apply(key, pulled.value, pulled.updatedAt);
      return push[key] ?? null;
    }
    const baseValue = store.base?.(key);
    const merged = mergeEntries({
      local: le, remote: re, base: baseValue === undefined ? undefined : toEntries(key, baseValue) ?? undefined,
      localStamp: l.updatedAt, remoteStamp: r.updatedAt,
    });
    const isLocal = entriesEqual(merged, le);
    if (entriesEqual(merged, re)) { // the server already has everything
      if (!isLocal) store.apply(key, r.value, r.updatedAt);
      else if (r.updatedAt > l.updatedAt) store.setStamp(key, r.updatedAt);
      return null;
    }
    // The merge has something the server lacks: it needs a stamp newer than the server's to win there.
    const keepStamp = isLocal && l.updatedAt > r.updatedAt;
    const updatedAt = keepStamp ? l.updatedAt : Math.max(stampNow(), r.updatedAt + 1, l.updatedAt);
    const value = isLocal ? l.value : fromEntries(key, merged);
    if (isLocal) {
      if (updatedAt !== l.updatedAt) store.setStamp(key, updatedAt);
    } else if (!store.apply(key, value, updatedAt)) return null;
    return { value, updatedAt };
  };

  /** Merges the server's copy into this device; returns what the server still needs from us. */
  const reconcileWith = (remote: SyncItems): SyncItems => {
    const local = localItems(remote);
    const push: SyncItems = {};
    for (const key of SYNC_KEYS) {
      const item = resolveKey(key, local[key], remote[key]);
      if (item) push[key] = item;
    }
    return push;
  };

  /** After a cycle: where this device and the server agree, that value is the new baseline for the next merge. */
  const saveBases = (remote: SyncItems) => {
    if (!store.setBase) return;
    for (const key of SYNC_KEYS) {
      const r = remote[key];
      const value = store.read(key);
      const le = value === undefined ? null : toEntries(key, value);
      const re = r ? toEntries(key, r.value) : null;
      if (le && re && entriesEqual(le, re)) store.setBase(key, value);
    }
  };

  const readRemote = (raw: unknown): SyncItems => {
    const parsed = parseSyncDoc(raw, { lenient: true }); // keys this version does not know are ignored, never an error
    if (!parsed.ok) throw new SyncError('server', 'Respuesta del servidor no válida.');
    return parsed.doc.items;
  };

  /** One pass. Every await is followed by a check that the code did not change meanwhile: a stale pass touches nothing. */
  async function cycle(code: string, isStale: () => boolean): Promise<void> {
    let remote = readRemote(await transport.get(code));
    if (isStale()) return;
    learnClock();
    clampStamps(STAMP_TOLERANCE_MS);
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const push = reconcileWith(remote);
      if (!hasItems(push)) break;
      const answer = await transport.put(code, { version: SYNC_VERSION, items: push });
      if (isStale()) return;
      learnClock();
      remote = readRemote(answer);
    }
    saveBases(remote);
  }

  /** A cycle; if the server refuses our stamps as "future", learn its clock, pull the stamps back and try once more. */
  async function cycleWithClockRetry(code: string, isStale: () => boolean): Promise<void> {
    try {
      await cycle(code, isStale);
    } catch (err) {
      if (!isFutureRejection(err) || isStale()) throw err;
      readRemote(await transport.get(code)); // a fresh answer carries a fresh Date header
      if (isStale()) return;
      learnClock();
      clampStamps(0);
      try {
        await cycle(code, isStale);
      } catch (again) {
        if (isFutureRejection(again)) throw new SyncError('clock', 'future_timestamp');
        throw again;
      }
    }
  }

  async function run(): Promise<void> {
    do {
      again = false;
      const code = state.code;
      if (code === null) return;
      const mine = generation;
      const isStale = () => mine !== generation;
      setState({ status: 'syncing' });
      try {
        await cycleWithClockRetry(code, isStale);
        if (isStale()) return;
        failures = 0;
        setState({ status: 'ok', lastSync: now(), error: null });
        schedule(pollMs);
      } catch (err) {
        if (mine !== generation) return;
        const kind: SyncErrorKind = err instanceof SyncError ? err.kind : 'network';
        const detail = err instanceof SyncError && kind === 'rejected' && err.message ? ` (${err.message})` : '';
        failures += 1;
        setState({ status: kind === 'auth' ? 'badcode' : kind === 'network' ? 'offline' : 'error', error: MESSAGES[kind] + detail });
        schedule(Math.min(retryMs * 2 ** (failures - 1), pollMs));
      }
    } while (again);
  }

  function syncNow(): Promise<void> {
    if (state.code === null) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    clearTimer();
    running = run().finally(() => { running = null; });
    return running;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async start() {
      const code = await codes.load();
      if (code) {
        setState({ code, status: 'idle' });
        await syncNow();
      }
    },
    noteLocalChange(key) {
      store.setStamp(key, stampNow());
      if (state.code === null || state.status === 'badcode') return;
      if (running) again = true; // the cycle in flight reads the values before it ends: go once more right after it
      else schedule(debounceMs);
    },
    syncNow,
    async setCode(code) {
      // The generation changes BEFORE the code is saved: a cycle in flight (the desktop main process reads the saved
      // code for every call) must never finish, or send anything, under the new code while counting as the old one.
      generation += 1;
      failures = 0;
      clearTimer();
      for (const key of SYNC_KEYS) store.setBase?.(key, undefined); // a new code starts without baseline: union, no deletions
      try {
        await codes.save(code);
      } catch (err) {
        setState({ status: state.code === null ? 'off' : 'idle' });
        void syncNow();
        throw err;
      }
      setState({ code, status: 'idle', error: null, lastSync: null });
      await running?.catch(() => undefined); // a cycle of the previous code ends first (its result is ignored)
      await syncNow();
    },
    async disable() {
      generation += 1;
      clearTimer();
      for (const key of SYNC_KEYS) store.setBase?.(key, undefined);
      await codes.clear();
      setState({ code: null, status: 'off', error: null, lastSync: null });
    },
  };
}
