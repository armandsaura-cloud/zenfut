import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Handle { writeFile(c: unknown): Promise<void>; sync(): Promise<void>; close(): Promise<void> }
interface Fs { mkdir(...a: unknown[]): Promise<unknown>; open(f: string, flags: string): Promise<Handle>; rename(a: string, b: string): Promise<void>; rm(f: string, o?: unknown): Promise<void> }
const { writeAtomic } = createRequire(import.meta.url)('../../../electron/atomicWrite.cjs') as {
  writeAtomic(file: string, content: string | Uint8Array, o?: { fs?: Fs }): Promise<void>;
};

describe('writeAtomic', () => {
  let dir = '';
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'atomic-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('writes the file, creating folders, and leaves no temporary file', async () => {
    const file = join(dir, 'a', 'b', 'state.json');
    await writeAtomic(file, '{"x":1}');
    expect(readFileSync(file, 'utf-8')).toBe('{"x":1}');
    expect(readdirSync(join(dir, 'a', 'b'))).toEqual(['state.json']);
  });

  it('concurrent writes of the same file use their own temporary names: all succeed and the file is one complete value', async () => {
    const file = join(dir, 'partial.json');
    const values = Array.from({ length: 25 }, (_, i) => JSON.stringify({ i, pad: 'x'.repeat(2000) }));
    await Promise.all(values.map((v) => writeAtomic(file, v)));
    expect(values).toContain(readFileSync(file, 'utf-8'));
    expect(readdirSync(dir)).toEqual(['partial.json']);
  });

  it('flushes the data to disk (fsync) after writing and before the rename', async () => {
    const order: string[] = [];
    const fs: Fs = {
      mkdir: async () => undefined,
      open: async () => ({ writeFile: async () => { order.push('write'); }, sync: async () => { order.push('sync'); }, close: async () => { order.push('close'); } }),
      rename: async () => { order.push('rename'); },
      rm: async () => undefined,
    };
    await writeAtomic(join(dir, 'x.json'), 'data', { fs });
    expect(order).toEqual(['write', 'sync', 'close', 'rename']);
  });

  it('removes its temporary file and rethrows when the write or the rename fails', async () => {
    const tmpNames: string[] = [];
    const removed: string[] = [];
    const fs: Fs = {
      mkdir: async () => undefined,
      open: async (f) => { tmpNames.push(f); return { writeFile: async () => undefined, sync: async () => undefined, close: async () => undefined }; },
      rename: async () => { throw new Error('EPERM'); },
      rm: async (f) => { removed.push(f); },
    };
    await expect(writeAtomic(join(dir, 'x.json'), 'data', { fs })).rejects.toThrow('EPERM');
    expect(removed).toEqual(tmpNames);
    expect(tmpNames[0]).toMatch(/x\.json\.\d+\.[0-9a-f]+\.tmp$/);
  });
});
