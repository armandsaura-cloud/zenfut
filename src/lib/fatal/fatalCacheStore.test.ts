import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Store { load(): Record<string, unknown>; save(key: string, value: unknown): boolean; file: string }
interface StoreModule { createFatalCacheStore(opts: Record<string, unknown>): Store }
const nodeRequire = createRequire(import.meta.url);
const { createFatalCacheStore } = nodeRequire('../../../electron/fatalCacheStore.cjs') as StoreModule;
const realFs = nodeRequire('node:fs') as typeof import('node:fs');

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zenfut-fc-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const make = (extra: Record<string, unknown> = {}) => createFatalCacheStore({ dir, onError: () => undefined, ...extra });
const file = (n: number) => ({ version: 7, key: `k${n}`, sim: [null], myclub: [] });

describe('fatal squads cache file in the main process', () => {
  it('starts empty when there is no file', () => {
    expect(make().load()).toEqual({});
  });

  it('saves atomically and a new store reads it back (no tmp file left)', () => {
    const s = make();
    expect(s.save('a', file(1))).toBe(true);
    expect(existsSync(`${s.file}.tmp`)).toBe(false);
    expect(make().load()).toEqual({ a: file(1) });
  });

  it('keeps at most 4 keys, the most recent last, and moves a re-saved key to the end', () => {
    const s = make();
    for (const n of [1, 2, 3, 4, 5]) s.save(`k${n}`, file(n));
    expect(Object.keys(make().load())).toEqual(['k2', 'k3', 'k4', 'k5']);
    s.save('k3', file(33));
    expect(Object.keys(make().load())).toEqual(['k2', 'k4', 'k5', 'k3']);
  });

  it('falls back to the .bak when the main file is corrupt', () => {
    const s = make();
    s.save('a', file(1));
    s.save('b', file(2));
    writeFileSync(s.file, '{corrupto');
    expect(Object.keys(make().load())).toEqual(['a']);
  });

  it('starts empty when both files are damaged, and then saves a valid file again', () => {
    const s = make();
    s.save('a', file(1));
    s.save('b', file(2));
    writeFileSync(s.file, 'basura');
    writeFileSync(`${s.file}.bak`, 'basura');
    expect(make().load()).toEqual({});
    const t = make();
    t.save('c', file(3));
    expect((JSON.parse(readFileSync(t.file, 'utf8')) as { entries: unknown }).entries).toEqual({ c: file(3) });
  });

  it('drops values that are not objects and refuses a bad key or value', () => {
    const s = make();
    writeFileSync(s.file, JSON.stringify({ version: 1, entries: { good: file(1), bad: 5, list: [1] } }));
    expect(make().load()).toEqual({ good: file(1) });
    expect(s.save('', file(1))).toBe(false);
    expect(s.save('k', 'texto')).toBe(false);
    expect(s.save('k', [file(1)])).toBe(false);
  });

  it('reports a failed write (the data stays in memory) instead of throwing', () => {
    const errors: unknown[] = [];
    const failing = { ...realFs, openSync: () => { throw new Error('disco lleno'); } };
    const s = make({ fs: failing, onError: (e: unknown) => errors.push(e) });
    expect(s.save('a', file(1))).toBe(false);
    expect(errors).toHaveLength(1);
    expect(s.load()).toEqual({ a: file(1) });
  });

  it('refuses a value over 72 KB (about 4 times the real file) and keeps what was saved', () => {
    const errors: unknown[] = [];
    const s = make({ onError: (e: unknown) => errors.push(e) });
    expect(s.save('a', file(1))).toBe(true);
    expect(s.save('big', { ...file(2), pad: 'x'.repeat(72 * 1024) })).toBe(false);
    expect(errors).toHaveLength(1);
    expect(make().load()).toEqual({ a: file(1) });
  });
});
