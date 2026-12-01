import { useSyncExternalStore } from 'react';
import {
  SyncError, createCloudSync, type CloudSync, type CodeStore, type SyncErrorKind, type SyncState, type SyncTransport,
} from './cloudSync';
import { codeFromHash, normalizeSyncCode, type SyncDoc, type SyncKey } from './syncDoc';
import { IS_WEB } from './platform';
import {
  applyRemoteUserValue, currentUserValue, setLocalChangeObserver, setUserSyncBase, setUserValueStamp, userSyncBase, userValueStamp,
} from './userData';
import { BRAND } from '../brand';

/**
 * Wires the sync engine (cloudSync.ts) to this device: the web app talks to its own /api/sync and keeps the code in
 * localStorage; the desktop app asks the main process (electron/cloudSync.cjs) to do the HTTPS calls and keep the code
 * in user-data.json. Also starts the triggers: window focus, page visible, back online, and a check every ~2 minutes.
 * A device WITHOUT a code never calls /api/sync (the engine does nothing until it has one).
 */

/** `serverTime` = the server's clock (ms) from the `Date` header of the answer, when it had one. */
export type SyncReply =
  | { ok: true; doc: unknown; serverTime?: number | null }
  | { ok: false; kind: SyncErrorKind; message: string; serverTime?: number | null };
export interface SyncBridge {
  getCode(): Promise<string | null>;
  setCode(code: string | null): Promise<void>;
  request(method: 'GET' | 'PUT', doc?: SyncDoc): Promise<SyncReply>;
}

const CODE_STORAGE_KEY = `${BRAND.storagePrefix}.syncCode`;
const ENDPOINT = '/api/sync';
const REQUEST_TIMEOUT_MS = 15_000;
/** Focus and visibility events usually arrive together: only one check per this window. */
const TRIGGER_GAP_MS = 2000;

function failureFromStatus(status: number, body: string): SyncError {
  let name = '';
  try {
    const { error } = JSON.parse(body) as { error?: unknown };
    if (typeof error === 'string') name = error;
  } catch {
    // not JSON
  }
  if (status === 401) return new SyncError('auth', name);
  if (status === 400 || status === 413) return new SyncError('rejected', name);
  return new SyncError('server', name || `HTTP ${status}`);
}

/** Web: same-origin fetch with the code as a Bearer token. */
export function webTransport(fetchImpl: typeof fetch = (...args) => fetch(...args)): SyncTransport {
  async function call(method: 'GET' | 'PUT', code: string, doc?: SyncDoc): Promise<unknown> {
    let res: Response;
    let text: string;
    try {
      res = await fetchImpl(ENDPOINT, {
        method,
        headers: { authorization: `Bearer ${code}`, ...(doc ? { 'content-type': 'application/json' } : {}) },
        body: doc ? JSON.stringify(doc) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      text = await res.text();
    } catch (err) {
      throw new SyncError('network', err instanceof Error ? err.message : String(err));
    }
    if (!res.ok) throw failureFromStatus(res.status, text);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new SyncError('server', 'respuesta no válida');
    }
  }
  return { get: (code) => call('GET', code), put: (code, doc) => call('PUT', code, doc) };
}

/** Desktop: the main process makes the calls (it knows the code too). */
export function desktopTransport(bridge: SyncBridge): SyncTransport {
  let serverTime: number | null = null;
  const unwrap = (reply: SyncReply): unknown => {
    serverTime = typeof reply.serverTime === 'number' && Number.isFinite(reply.serverTime) ? reply.serverTime : null;
    if (reply.ok) return reply.doc;
    throw new SyncError(reply.kind, reply.message);
  };
  return {
    get: async () => unwrap(await bridge.request('GET')),
    put: async (_code, doc) => unwrap(await bridge.request('PUT', doc)),
    serverTime: () => serverTime,
  };
}

function webCodes(): CodeStore {
  return {
    load: () => {
      try {
        return Promise.resolve(normalizeSyncCode(window.localStorage.getItem(CODE_STORAGE_KEY) ?? ''));
      } catch {
        return Promise.resolve(null);
      }
    },
    save: (code) => {
      try {
        window.localStorage.setItem(CODE_STORAGE_KEY, code);
        return Promise.resolve();
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error('No se pudo guardar el código'));
      }
    },
    clear: () => {
      try {
        window.localStorage.removeItem(CODE_STORAGE_KEY);
      } catch {
        // blocked
      }
      return Promise.resolve();
    },
  };
}

/** The sync code saved on this phone / browser (web build), or null: the squads download needs it as its Bearer token. */
export function webSyncCode(): string | null {
  try {
    return normalizeSyncCode(window.localStorage.getItem(CODE_STORAGE_KEY) ?? '');
  } catch {
    return null;
  }
}

function desktopCodes(bridge: SyncBridge): CodeStore {
  return {
    load: async () => normalizeSyncCode((await bridge.getCode()) ?? ''),
    save: (code) => bridge.setCode(code),
    clear: () => bridge.setCode(null),
  };
}

/** A link `…/#sync=<code>` (the phone opening the desktop's QR): keep the code and take it out of the address bar. */
export function importCodeFromLocation(): void {
  try {
    const code = codeFromHash(window.location.hash);
    if (!code) return;
    window.localStorage.setItem(CODE_STORAGE_KEY, code);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    // storage or history blocked: the code can be pasted by hand
  }
}

let instance: CloudSync | null = null;

/**
 * Creates the engine for this platform (null where there is nowhere to sync, e.g. the plain browser dev server) and starts
 * it WITHOUT waiting: it never blocks the first render. Call once, before the first render, after initUserData.
 */
export function startCloudSync(): CloudSync | null {
  if (instance) return instance;
  const bridge = IS_WEB ? null : window.zenfut?.sync ?? null;
  if (!IS_WEB && !bridge) return null;
  if (IS_WEB) importCodeFromLocation();
  const sync = createCloudSync({
    store: {
      read: currentUserValue, stamp: userValueStamp, setStamp: setUserValueStamp, apply: applyRemoteUserValue,
      base: userSyncBase, setBase: setUserSyncBase,
    },
    codes: bridge ? desktopCodes(bridge) : webCodes(),
    transport: bridge ? desktopTransport(bridge) : webTransport(),
  });
  setLocalChangeObserver((key: SyncKey) => sync.noteLocalChange(key));

  let last = 0;
  const wake = () => {
    const at = Date.now();
    if (at - last < TRIGGER_GAP_MS) return;
    last = at;
    void sync.syncNow();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);

  instance = sync;
  void sync.start().catch((err: unknown) => console.error('Sincronización:', err));
  return sync;
}

export const getCloudSync = (): CloudSync | null => instance;

const NO_STATE: SyncState = { code: null, status: 'off', lastSync: null, error: null };
const noSubscribe = (): (() => void) => () => undefined;

/** The live state of the sync for the UI (always "off" where sync does not exist). */
export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (listener) => instance?.subscribe(listener) ?? noSubscribe(),
    () => instance?.getState() ?? NO_STATE,
  );
}
