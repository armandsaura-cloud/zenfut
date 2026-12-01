import { BRAND } from '../brand';
/**
 * The user's own choices (evolved cards, LTM ratings, objectives done, missing cards) live in a file kept by the main process
 * (userData/user-data.json, see electron/userDataStore.cjs): the page's localStorage is written lazily by Chromium and
 * lost when the app is force-killed. localStorage is still written as a secondary copy, and read when there is no bridge
 * (browser / dev runs) or the file has nothing yet (migration from earlier versions).
 */

export type UserDataKey = 'ltmRatings' | 'evoChoices' | 'objectivesDone' | 'missingCards';
/** What the file holds: raw values, validated by the parser of each feature when they are read. */
export type UserDataSnapshot = Partial<Record<UserDataKey, unknown>>;
export type StorageKeys = Readonly<Record<UserDataKey, string>>;
type StorageReader = { getItem(key: string): string | null };

/** When the user last changed each value (ms since the epoch); a value without a stamp counts as 0 (older than any synced value). */
export type UserDataStamps = Partial<Record<UserDataKey, number>>;

export interface UserDataBridge {
  load(): Promise<UserDataSnapshot & { updatedAt?: unknown }>;
  save(partial: UserDataSnapshot & { updatedAt?: UserDataStamps; syncBase?: Partial<Record<UserDataKey, unknown>> }): Promise<unknown>;
}

/** The localStorage keys used by every earlier version (the file migrates from them). */
export const LEGACY_STORAGE_KEYS: StorageKeys = {
  ltmRatings: `${BRAND.storagePrefix}.ltmRatings`,
  evoChoices: `${BRAND.storagePrefix}.evoChoices`,
  objectivesDone: `${BRAND.storagePrefix}.objectivesDone`,
  missingCards: `${BRAND.storagePrefix}.missingCards`,
};

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const SHAPES: Readonly<Record<UserDataKey, (x: unknown) => boolean>> = {
  ltmRatings: isObject,
  evoChoices: Array.isArray,
  objectivesDone: isObject,
  missingCards: Array.isArray,
};
const KEYS = Object.keys(SHAPES) as UserDataKey[];

/** Only the known keys with a well-shaped value (a new object). */
export function cleanUserData(raw: unknown): UserDataSnapshot {
  if (!isObject(raw)) return {};
  return Object.fromEntries(KEYS.filter((k) => Object.hasOwn(raw, k) && SHAPES[k](raw[k])).map((k) => [k, raw[k]]));
}

function parseJson(text: string | null): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The file's values, plus (for each key the file has no value for) the value saved in localStorage by earlier versions.
 * `migrated` lists the keys taken from localStorage, which must now be written to the file.
 */
export function mergeWithLocalStorage(
  fromFile: UserDataSnapshot, storage: StorageReader | null, storageKeys: StorageKeys = LEGACY_STORAGE_KEYS,
): { merged: UserDataSnapshot; migrated: UserDataKey[] } {
  const file = cleanUserData(fromFile);
  const migrated: UserDataKey[] = [];
  const fromStorage: UserDataSnapshot = {};
  for (const key of KEYS) {
    if (file[key] !== undefined) continue;
    let text: string | null = null;
    try {
      text = storage?.getItem(storageKeys[key]) ?? null;
    } catch {
      text = null; // storage blocked
    }
    const value = parseJson(text);
    if (SHAPES[key](value)) {
      fromStorage[key] = value;
      migrated.push(key);
    }
  }
  return { merged: { ...file, ...fromStorage }, migrated };
}

let snapshot: UserDataSnapshot = {};
let stamps: UserDataStamps = {};
/** The value each key had after the last successful cloud sync (see syncMerge.ts); a key without one merges as a union. */
let syncBases: UserDataSnapshot = {};
let activeBridge: UserDataBridge | null = null;

/** Only the known keys with a finite, non-negative stamp. */
export function cleanStamps(raw: unknown): UserDataStamps {
  if (!isObject(raw)) return {};
  return Object.fromEntries(KEYS.filter((k) => typeof raw[k] === 'number' && Number.isFinite(raw[k]) && raw[k] >= 0).map((k) => [k, raw[k]]));
}

type ValueListener = (value: unknown) => void;
const listeners = new Map<UserDataKey, Set<ValueListener>>();
let localChangeObserver: ((key: UserDataKey) => void) | null = null;

/** Called after every change the user makes (never for values applied from the cloud). One observer: the cloud sync. */
export function setLocalChangeObserver(observer: ((key: UserDataKey) => void) | null): void {
  localChangeObserver = observer;
}

/** The hooks listen here for values that arrive from the cloud, to show them live. Returns the unsubscribe function. */
export function subscribeUserValue(key: UserDataKey, listener: ValueListener): () => void {
  const set = listeners.get(key) ?? new Set<ValueListener>();
  set.add(listener);
  listeners.set(key, set);
  return () => { set.delete(listener); };
}

function browserStorage(): StorageReader | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const LOAD_TIMEOUT_MS = 4000;

/**
 * Loads the saved choices once at startup, BEFORE the hooks read their first value. Without a bridge (no Electron) or if
 * the file cannot be read, the hooks simply fall back to localStorage.
 */
export async function initUserData(
  bridge: UserDataBridge | undefined = typeof window === 'undefined' ? undefined : window.zenfut?.userData, storage: StorageReader | null = browserStorage(),
): Promise<void> {
  activeBridge = bridge ?? null;
  snapshot = {};
  stamps = {};
  syncBases = {};
  if (!bridge) {
    stamps = readStorageStamps();
    syncBases = readStorageBases();
    return;
  }
  let fromFile: UserDataSnapshot & { updatedAt?: unknown; syncBase?: unknown } = {};
  let fileRead = false;
  try {
    fromFile = await Promise.race([
      bridge.load(),
      new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('timeout')), LOAD_TIMEOUT_MS); }),
    ]);
    fileRead = true;
  } catch (err) {
    console.error('No se pudieron leer los datos guardados:', err);
  }
  if (!fileRead) {
    // The file could not be read (slow disk, timeout, error): it may well hold good data, so NOTHING is migrated from
    // localStorage into it (that would overwrite it with an older copy). The pages just read the localStorage copy.
    snapshot = mergeWithLocalStorage({}, storage).merged;
    return;
  }
  stamps = cleanStamps(fromFile.updatedAt);
  syncBases = cleanUserData(fromFile.syncBase);
  const { merged, migrated } = mergeWithLocalStorage(fromFile, storage);
  snapshot = merged;
  if (migrated.length > 0) {
    await bridge.save(Object.fromEntries(migrated.map((k) => [k, merged[k]]))).catch((err: unknown) => console.error(err));
  }
}

/** The value restored from the file (or migrated from localStorage); undefined = nothing saved there. */
export function initialUserValue(key: UserDataKey): unknown {
  return snapshot[key];
}

/** Saves one value to the file (debounced and written atomically by the main process). Never throws. */
export function saveUserValue(key: UserDataKey, value: unknown): void {
  snapshot = { ...snapshot, [key]: value };
  activeBridge?.save({ [key]: value }).catch((err: unknown) => console.error('No se pudo guardar:', err));
  localChangeObserver?.(key);
}

/* ---- what the cloud sync needs ---- */

const STAMPS_STORAGE_KEY = `${BRAND.storagePrefix}.syncStamps`;
const BASES_STORAGE_KEY = `${BRAND.storagePrefix}.syncBase`;

function readStorageBases(): UserDataSnapshot {
  try {
    return cleanUserData(parseJson(window.localStorage.getItem(BASES_STORAGE_KEY)));
  } catch {
    return {};
  }
}

/** The value `key` had after the last successful sync, or undefined when unknown. */
export function userSyncBase(key: UserDataKey): unknown {
  return syncBases[key];
}

/** Remembers (or, with undefined, forgets) the baseline of `key`: file via the main process, else localStorage. */
export function setUserSyncBase(key: UserDataKey, value: unknown): void {
  const rest = Object.fromEntries(Object.entries(syncBases).filter(([k]) => k !== key));
  syncBases = value === undefined ? rest : { ...rest, [key]: value };
  if (activeBridge) {
    activeBridge.save({ syncBase: { [key]: value === undefined ? null : value } }).catch((err: unknown) => console.error('No se pudo guardar:', err));
    return;
  }
  try {
    window.localStorage.setItem(BASES_STORAGE_KEY, JSON.stringify(syncBases));
  } catch {
    // storage blocked: the baseline only lives for this session (the next merge is then a union)
  }
}

function readStorageStamps(): UserDataStamps {
  try {
    return cleanStamps(parseJson(window.localStorage.getItem(STAMPS_STORAGE_KEY)));
  } catch {
    return {};
  }
}

/** The value the user has now (file / this session, else localStorage), or undefined when never set. */
export function currentUserValue(key: UserDataKey): unknown {
  if (snapshot[key] !== undefined) return snapshot[key];
  const { merged } = mergeWithLocalStorage({}, browserStorage());
  return merged[key];
}

/** When the user last changed `key` (0 when unknown, e.g. a value saved before the sync existed). */
export function userValueStamp(key: UserDataKey): number {
  return stamps[key] ?? 0;
}

/** Remembers the stamp (file via the main process, else localStorage). */
export function setUserValueStamp(key: UserDataKey, at: number): void {
  stamps = { ...stamps, [key]: at };
  if (activeBridge) {
    activeBridge.save({ updatedAt: { [key]: at } }).catch((err: unknown) => console.error('No se pudo guardar:', err));
    return;
  }
  try {
    window.localStorage.setItem(STAMPS_STORAGE_KEY, JSON.stringify(stamps));
  } catch {
    // storage blocked: the stamp only lives for this session
  }
}

/**
 * Stores a value that came from the cloud and tells the hooks. Returns false (and ignores it) when it is malformed.
 * Writes both copies (file + localStorage) like a user change, but does NOT count as a local change.
 */
export function applyRemoteUserValue(key: UserDataKey, value: unknown, at: number): boolean {
  if (!SHAPES[key](value)) return false;
  snapshot = { ...snapshot, [key]: value };
  stamps = { ...stamps, [key]: at };
  if (activeBridge) activeBridge.save({ [key]: value, updatedAt: { [key]: at } }).catch((err: unknown) => console.error('No se pudo guardar:', err));
  try {
    window.localStorage.setItem(LEGACY_STORAGE_KEYS[key], JSON.stringify(value));
    if (!activeBridge) window.localStorage.setItem(STAMPS_STORAGE_KEY, JSON.stringify(stamps));
  } catch {
    // storage blocked
  }
  listeners.get(key)?.forEach((listener) => listener(value));
  return true;
}

/**
 * The first value of a feature: what the file has (re-validated by the feature's own `parse`), else what the secondary
 * copy in localStorage has.
 */
export function restoreUserValue<T>(key: UserDataKey, parse: (raw: string | null) => T, fromStorage: () => T): T {
  const value = initialUserValue(key);
  return value === undefined ? fromStorage() : parse(JSON.stringify(value));
}
