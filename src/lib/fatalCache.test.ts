import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FATAL_CACHE_ENTRIES, FATAL_CACHE_STORAGE_KEY, initFatalCache, readFatalCache, saveFatalCache, withCacheEntry, type FatalCacheBridge,
} from './fatalCache';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    raw: () => map.get(FATAL_CACHE_STORAGE_KEY),
  };
}

function fakeBridge(initial: Record<string, unknown> = {}) {
  let disk = { ...initial };
  const bridge: FatalCacheBridge = {
    load: vi.fn(async () => ({ ...disk })),
    save: vi.fn(async (key: string, file: unknown) => { disk = withCacheEntry(disk, key, file); }),
  };
  return { bridge, disk: () => disk };
}

const file = (n: number) => ({ version: 7, key: `k${n}`, sim: [], myclub: [] });

describe('withCacheEntry', () => {
  it('puts the newest last, replaces the same key and keeps at most 4 keys', () => {
    let cache: Record<string, unknown> = {};
    for (const n of [1, 2, 3, 4, 5]) cache = withCacheEntry(cache, `k${n}`, file(n));
    expect(Object.keys(cache)).toEqual(['k2', 'k3', 'k4', 'k5']);
    cache = withCacheEntry(cache, 'k3', file(33));
    expect(Object.keys(cache)).toEqual(['k2', 'k4', 'k5', 'k3']);
    expect(Object.keys(cache)).toHaveLength(FATAL_CACHE_ENTRIES);
  });
});

describe('fatal squads cache on the desktop (bridge)', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

  it('loads what the main process saved and saves each new file through the bridge', async () => {
    const { bridge, disk } = fakeBridge({ a: file(1) });
    await initFatalCache(bridge, fakeStorage());
    expect(readFatalCache()).toEqual({ a: file(1) });
    saveFatalCache('b', file(2));
    expect(readFatalCache()).toEqual({ a: file(1), b: file(2) });
    expect(bridge.save).toHaveBeenCalledWith('b', file(2));
    expect(Object.keys(disk())).toEqual(['a', 'b']);
  });

  it('does not write localStorage when there is a bridge', async () => {
    const storage = fakeStorage();
    await initFatalCache(fakeBridge().bridge, storage);
    saveFatalCache('b', file(2));
    expect(storage.raw()).toBeUndefined();
  });

  it('migrates the old localStorage cache once, when the file has nothing yet', async () => {
    const legacy = { a: file(1), b: file(2) };
    const { bridge, disk } = fakeBridge();
    await initFatalCache(bridge, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: JSON.stringify(legacy) }));
    expect(readFatalCache()).toEqual(legacy);
    expect(disk()).toEqual(legacy);
  });

  it('does not import localStorage when the file already has squads', async () => {
    const { bridge } = fakeBridge({ x: file(9) });
    await initFatalCache(bridge, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: JSON.stringify({ a: file(1) }) }));
    expect(readFatalCache()).toEqual({ x: file(9) });
    expect(bridge.save).not.toHaveBeenCalled();
  });

  it('never migrates localStorage over the file when load() fails or times out (slow disk)', async () => {
    const legacy = JSON.stringify({ stale: file(1) });
    const failing = { load: vi.fn(() => Promise.reject(new Error('ipc'))), save: vi.fn(() => Promise.resolve(true)) };
    await initFatalCache(failing, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: legacy }));
    expect(failing.save).not.toHaveBeenCalled();
    expect(readFatalCache()).toEqual({});

    vi.useFakeTimers();
    try {
      const slow = { load: vi.fn(() => new Promise<Record<string, unknown>>(() => undefined)), save: vi.fn(() => Promise.resolve(true)) };
      const starting = initFatalCache(slow, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: legacy }));
      await vi.advanceTimersByTimeAsync(5000);
      await starting;
      expect(slow.save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not migrate either when load() answers something that is not a cache', async () => {
    const bridge = { load: vi.fn(() => Promise.resolve(null as unknown as Record<string, unknown>)), save: vi.fn(() => Promise.resolve(true)) };
    await initFatalCache(bridge, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: JSON.stringify({ a: file(1) }) }));
    expect(bridge.save).not.toHaveBeenCalled();
  });

  it('starts empty (and keeps working) when the bridge fails', async () => {
    const bridge: FatalCacheBridge = { load: async () => { throw new Error('boom'); }, save: async () => { throw new Error('boom'); } };
    await initFatalCache(bridge, fakeStorage());
    expect(readFatalCache()).toEqual({});
    saveFatalCache('a', file(1));
    expect(readFatalCache()).toEqual({ a: file(1) });
  });
});

describe('fatal squads cache on the web (localStorage)', () => {
  it('reads and writes localStorage, with at most 4 keys', async () => {
    const storage = fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: JSON.stringify({ a: file(1) }) });
    await initFatalCache(undefined, storage);
    expect(readFatalCache()).toEqual({ a: file(1) });
    for (const n of [2, 3, 4, 5]) saveFatalCache(`k${n}`, file(n));
    expect(Object.keys(JSON.parse(storage.raw()!) as object)).toEqual(['k2', 'k3', 'k4', 'k5']);
  });

  it('ignores a damaged localStorage value and a blocked storage', async () => {
    await initFatalCache(undefined, fakeStorage({ [FATAL_CACHE_STORAGE_KEY]: '{no json' }));
    expect(readFatalCache()).toEqual({});
    await initFatalCache(undefined, null);
    saveFatalCache('a', file(1));
    expect(readFatalCache()).toEqual({ a: file(1) });
  });

  it('survives a storage that throws on write', async () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    await initFatalCache(undefined, storage);
    expect(() => saveFatalCache('a', file(1))).not.toThrow();
  });
});
