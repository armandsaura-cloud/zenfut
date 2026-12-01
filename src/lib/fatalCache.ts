import { BRAND } from '../brand';
/**
 * The Fatal squads this app computed itself (with the user's cards, or the default ones when the shipped file does not
 * match). On the desktop they live in a file kept by the main process (userData/fatal-squads-cache.json, see
 * electron/fatalCacheStore.cjs): the page's localStorage is written lazily by Chromium and lost when the app is
 * force-killed, and the squads take ~15 min. The web build keeps using localStorage. The page works on an in-memory
 * copy loaded once at startup (initFatalCache), so reading it stays synchronous.
 */

export interface FatalCacheBridge {
  /** key -> file (complete or partial), oldest first. */
  load(): Promise<Record<string, unknown>>;
  save(key: string, file: unknown): Promise<unknown>;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** The localStorage key every earlier version used (the web build still does; the desktop migrates from it). */
export const FATAL_CACHE_STORAGE_KEY = `${BRAND.storagePrefix}.fatalSquadsCache`;
export const FATAL_CACHE_ENTRIES = 4;
const LOAD_TIMEOUT_MS = 4000;

let memory: Record<string, unknown> = {};
let activeBridge: FatalCacheBridge | null = null;
let activeStorage: StorageLike | null = null;

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStorage(storage: StorageLike | null): Record<string, unknown> {
  try {
    const raw = storage?.getItem(FATAL_CACHE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** The cache with `file` as the newest entry (an older entry of the same key is replaced), at most FATAL_CACHE_ENTRIES keys. */
export function withCacheEntry(cache: Record<string, unknown>, key: string, file: unknown): Record<string, unknown> {
  const rest = Object.entries(cache).filter(([k]) => k !== key).slice(-(FATAL_CACHE_ENTRIES - 1));
  return Object.fromEntries([...rest, [key, file]]);
}

/**
 * Loads the cache once at startup, before the page reads it. With the desktop bridge: the file, or (only when load() succeeded and
 * reported it empty; never after a timeout or error) the old localStorage cache, which is then written to the file. Never throws: no cache just means recomputing.
 */
export async function initFatalCache(
  bridge: FatalCacheBridge | undefined = typeof window === 'undefined' ? undefined : window.zenfut?.fatalCache,
  storage: StorageLike | null = browserStorage(),
): Promise<void> {
  activeBridge = bridge ?? null;
  activeStorage = storage;
  memory = {};
  if (!bridge) {
    memory = readStorage(storage);
    return;
  }
  let loaded: unknown;
  try {
    loaded = await Promise.race([
      bridge.load(),
      new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('timeout')), LOAD_TIMEOUT_MS); }),
    ]);
  } catch (err) {
    // Slow disk or error: the file may hold good squads, so the old localStorage copy must NOT be written over it.
    console.error('No se pudieron leer las plantillas guardadas:', err);
    return;
  }
  if (!isRecord(loaded)) return; // not a valid answer either: same, nothing is migrated
  memory = loaded;
  if (Object.keys(memory).length > 0) return;
  // First run with the file: take what earlier versions kept in localStorage.
  const legacy = readStorage(storage);
  memory = legacy;
  for (const [key, file] of Object.entries(legacy)) {
    await bridge.save(key, file).catch((err: unknown) => console.error('No se pudo migrar la caché de plantillas:', err));
  }
}

/** The saved files by key (complete or partial; validate each with readFatalSquads / readPartialFatal). */
export const readFatalCache = (): Record<string, unknown> => memory;

/** Remembers `file` (in memory at once, on disk through the bridge or localStorage). Never throws. */
export function saveFatalCache(key: string, file: unknown): void {
  memory = withCacheEntry(memory, key, file);
  if (activeBridge) {
    activeBridge.save(key, file).catch((err: unknown) => console.error('No se pudo guardar la caché de plantillas:', err));
    return;
  }
  try {
    activeStorage?.setItem(FATAL_CACHE_STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Storage full or blocked: the squads are computed again next time, nothing else breaks.
  }
}
