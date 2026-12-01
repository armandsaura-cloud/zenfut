import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Mod { withTaskFile(prefix: string, xml: string, use: (file: string) => Promise<unknown>, o?: Record<string, unknown>): Promise<unknown> }
const { withTaskFile } = createRequire(import.meta.url)('../../../electron/taskFile.cjs') as Mod;

describe('withTaskFile', () => {
  it('writes the XML (UTF-16 with BOM) into a fresh private folder and removes it afterwards', async () => {
    let seen = '';
    const result = await withTaskFile('zen', '<Task/>', async (file) => {
      seen = file;
      const raw = readFileSync(file);
      expect([raw[0], raw[1]]).toEqual([0xff, 0xfe]);
      expect(raw.toString('utf16le')).toBe('﻿<Task/>');
      expect(dirname(file)).not.toBe(tmpdir());
      return 'done';
    });
    expect(result).toBe('done');
    expect(existsSync(seen)).toBe(false);
    expect(existsSync(dirname(seen))).toBe(false);
  });

  it('uses a different folder every time', async () => {
    const dirs: string[] = [];
    for (let i = 0; i < 3; i++) await withTaskFile('zen', 'x', async (f) => { dirs.push(dirname(f)); });
    expect(new Set(dirs).size).toBe(3);
  });

  it('removes the folder even when the command fails, and rethrows', async () => {
    let dir = '';
    await expect(withTaskFile('zen', 'x', async (f) => { dir = dirname(f); throw new Error('schtasks failed'); })).rejects.toThrow('schtasks failed');
    expect(existsSync(dir)).toBe(false);
  });

  it('refuses to write over a file that already exists (wx)', async () => {
    const base = mkdtempSync(join(tmpdir(), 'zen-pre-'));
    try {
      const fakeFs = {
        mkdtemp: async (prefix: string) => { const d = mkdtempSync(prefix); return d; },
        writeFile: async (_f: string, _c: string, o: { flag: string }) => { expect(o.flag).toBe('wx'); throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' }); },
        rm: async (d: string) => { rmSync(d, { recursive: true, force: true }); },
      };
      await expect(withTaskFile('zen', 'x', async () => 1, { fs: fakeFs, tmpdir: base })).rejects.toThrow('EEXIST');
    } finally { rmSync(base, { recursive: true, force: true }); }
  });
});
