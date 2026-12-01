/**
 * Safe access to the app window's browser storage (localStorage). It can be missing (Node, tests), blocked (privacy
 * settings) or full: every helper here turns that into a fallback value or `false`, never an exception.
 */

/** What the readers and writers need from a storage (window.localStorage, or an in-memory one in tests). */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** The window's localStorage, or null when there is none or it is blocked. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * `parse` of the raw text saved under `key` (null when nothing is saved or there is no storage), or `fallback` when
 * reading or parsing throws (storage blocked).
 */
export function readStored<T>(storage: Pick<Storage, 'getItem'> | null, key: string, parse: (raw: string | null) => T, fallback: T): T {
  try {
    return parse(storage?.getItem(key) ?? null);
  } catch {
    return fallback;
  }
}

/** Saves `value` as JSON under `key`. False when nothing could be saved (no storage, blocked or full). */
export function writeStoredJson(storage: Pick<Storage, 'setItem'> | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Saves `text` as it is under `key`. False when nothing could be saved (no storage, blocked or full). */
export function writeStoredText(storage: Pick<Storage, 'setItem'> | null, key: string, text: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/** Forgets `key`; a missing or blocked storage is ignored. */
export function removeStored(storage: Pick<Storage, 'removeItem'> | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // blocked: nothing to forget
  }
}
