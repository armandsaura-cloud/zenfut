import { useCallback, useSyncExternalStore } from 'react';
import { restoreUserValue, saveUserValue, subscribeUserValue } from './userData';
import { MAX_MISSING_CARDS } from './syncDoc';
import { BRAND } from '../brand';

/** Card ids the user does NOT own: the generator, the Fatal squads, replacements and packs never use them (SBCs still do). */
export type MissingIds = readonly string[];
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Where the missing cards are kept as a secondary copy (per-device browser storage of the app window). */
export const MISSING_CARDS_KEY = `${BRAND.storagePrefix}.missingCards`;

const NONE: MissingIds = [];
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Unique, sorted, non-empty string ids (a new list), at most MAX_MISSING_CARDS. */
export function normalizeMissing(ids: readonly unknown[]): MissingIds {
  const unique = new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64));
  return [...unique].sort(byText).slice(0, MAX_MISSING_CARDS);
}

/** Saved text → sorted unique ids; anything malformed counts as nothing saved (bad entries are dropped). */
export function parseStoredMissing(raw: string | null): MissingIds {
  if (!raw) return NONE;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeMissing(parsed) : NONE;
  } catch {
    return NONE;
  }
}

/** The list plus `ids` (the same list when nothing is new). Beyond the cap the extra ids are ignored. */
export function withMissing(list: MissingIds, ids: readonly string[]): MissingIds {
  const have = new Set(list);
  if (ids.every((id) => have.has(id) || id.length === 0)) return list;
  const next = normalizeMissing([...list, ...ids]);
  return next.length === list.length ? list : next;
}

/** The list without `ids` (the same list when none was there). */
export function withoutMissing(list: MissingIds, ids: readonly string[]): MissingIds {
  const drop = new Set(ids);
  return list.some((id) => drop.has(id)) ? list.filter((id) => !drop.has(id)) : list;
}

/** Marks the card when it is not marked, unmarks it when it is. */
export const toggleMissing = (list: MissingIds, id: string): MissingIds =>
  (list.includes(id) ? withoutMissing(list, [id]) : withMissing(list, [id]));

export function readStoredMissing(storage: StorageLike | null): MissingIds {
  try {
    return parseStoredMissing(storage?.getItem(MISSING_CARDS_KEY) ?? null);
  } catch {
    return NONE; // storage blocked: start with none
  }
}

/** False when nothing could be saved (no storage, blocked or full); the list still works for this session. */
export function writeStoredMissing(storage: StorageLike | null, ids: MissingIds): boolean {
  if (!storage) return false;
  try {
    storage.setItem(MISSING_CARDS_KEY, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/* ---- app-wide store: the pitch, the missing-cards tab and the squads service all read the same list ---- */

let current: MissingIds | null = null;
const listeners = new Set<() => void>();
let remoteHooked = false;

function publish(next: MissingIds): void {
  current = next;
  listeners.forEach((l) => l());
}

function read(): MissingIds {
  if (current === null) {
    current = restoreUserValue('missingCards', parseStoredMissing, () => readStoredMissing(browserStorage()));
    if (!remoteHooked) {
      remoteHooked = true;
      // Lists that arrive from the cloud sync (already stored by userData) show up live.
      subscribeUserValue('missingCards', (raw) => publish(parseStoredMissing(JSON.stringify(raw))));
    }
  }
  return current;
}

function update(next: MissingIds): void {
  if (next === read()) return;
  publish(next);
  saveUserValue('missingCards', next);
  writeStoredMissing(browserStorage(), next);
}

export const addMissing = (ids: readonly string[]): void => update(withMissing(read(), ids));
export const removeMissing = (ids: readonly string[]): void => update(withoutMissing(read(), ids));
export const clearMissing = (): void => update(NONE);

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export interface MissingCards {
  ids: MissingIds;
  set: ReadonlySet<string>;
  add: (ids: readonly string[]) => void;
  remove: (ids: readonly string[]) => void;
  toggle: (id: string) => void;
  clear: () => void;
}

const setMemo = new WeakMap<MissingIds, ReadonlySet<string>>();
const toSet = (ids: MissingIds): ReadonlySet<string> => {
  const known = setMemo.get(ids);
  if (known) return known;
  const made = new Set(ids);
  setMemo.set(ids, made);
  return made;
};

/** The user's missing cards, shared by the whole app and restored on the next start. `set` is stable while `ids` is. */
export function useMissingCards(): MissingCards {
  const ids = useSyncExternalStore(subscribe, read);
  const toggle = useCallback((id: string) => update(toggleMissing(read(), id)), []);
  return { ids, set: toSet(ids), add: addMissing, remove: removeMissing, toggle, clear: clearMissing };
}
