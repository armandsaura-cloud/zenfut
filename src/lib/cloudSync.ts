import {
  SYNC_KEYS, SYNC_VERSION, hasItems, parseSyncDoc, reconcile, type SyncDoc, type SyncItems, type SyncKey,
} from './syncDoc';

/**
 * Cloud sync engine: pure logic, every side effect injected (storage, network, clock), so it is unit-tested without a
 * browser. One cycle = read the server's copy, merge per item (newer `updatedAt` wins), adopt what the server has newer
 * and send what we have newer. There is no separate queue: local changes carry a persisted stamp, so whatever could not
 * be sent (offline, closed app) is simply sent by the next cycle that gets through.
 */

export type SyncErrorKind = 'auth' | 'network' | 'rejected' | 'server';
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
}

/** The app's own values, as the engine sees them. */
export interface SyncLocalStore {
  read(key: SyncKey): unknown;
  stamp(key: SyncKey): number;
  setStamp(key: SyncKey, at: number): void;
  /** Stores a value from the cloud and shows it (must not count as a local change). Returns false when it is malformed. */
  apply(key: SyncKey, value: unknown, at: number): boolean;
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
};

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

  /** Local items as the server sees them. A value saved before the sync existed (no stamp) is stamped when it is first sent. */
  const localItems = (remote: SyncItems): SyncItems => {
    const items: SyncItems = {};
    for (const key of SYNC_KEYS) {
      const value = store.read(key);
      if (value === undefined) continue;
      let updatedAt = store.stamp(key);
      if (updatedAt === 0 && remote[key] === undefined) {
        updatedAt = now();
        store.setStamp(key, updatedAt);
      }
      items[key] = { value, updatedAt };
    }
    return items;
  };

  /** Adopts what the server has newer; returns what the server still needs from us. */
  const reconcileWith = (remote: SyncItems): SyncItems => {
    const { pull, push } = reconcile(localItems(remote), remote);
    for (const key of SYNC_KEYS) {
      const item = pull[key];
      if (item && !store.apply(key, item.value, item.updatedAt)) delete push[key];
    }
    return push;
  };

  const readRemote = (raw: unknown): SyncItems => {
    const parsed = parseSyncDoc(raw);
    if (!parsed.ok) throw new SyncError('server', 'Respuesta del servidor no válida.');
    return parsed.doc.items;
  };

  async function cycle(code: string): Promise<void> {
    const push = reconcileWith(readRemote(await transport.get(code)));
    if (!hasItems(push)) return;
    const merged = readRemote(await transport.put(code, { version: SYNC_VERSION, items: push }));
    // The server may hold something newer than our copy (another device wrote in between): adopt it.
    reconcileWith(merged);
  }

  async function run(): Promise<void> {
    do {
      again = false;
      const code = state.code;
      if (code === null) return;
      const mine = generation;
      setState({ status: 'syncing' });
      try {
        await cycle(code);
        if (mine !== generation) return;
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
      store.setStamp(key, now());
      if (state.code === null || state.status === 'badcode') return;
      if (running) again = true; // the cycle in flight reads the values before it ends: go once more right after it
      else schedule(debounceMs);
    },
    syncNow,
    async setCode(code) {
      await codes.save(code);
      generation += 1;
      failures = 0;
      clearTimer();
      setState({ code, status: 'idle', error: null, lastSync: null });
      await running?.catch(() => undefined); // a cycle of the previous code ends first (its result is ignored)
      await syncNow();
    },
    async disable() {
      await codes.clear();
      generation += 1;
      clearTimer();
      setState({ code: null, status: 'off', error: null, lastSync: null });
    },
  };
}
