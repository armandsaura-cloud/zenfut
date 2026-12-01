import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Log { file: string; append(text: string): Promise<void> }
interface Mod { createUpdateLog(o: Record<string, unknown>): Log; cleanLine(t: string): string }
const { createUpdateLog, cleanLine } = createRequire(import.meta.url)('../../../electron/updateLog.cjs') as Mod;

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zenfut-log-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const at = () => new Date(Date.UTC(2026, 10, 30, 12));

describe('update.log', () => {
  it('writes one timestamped line per call and creates the folder', async () => {
    const log = createUpdateLog({ dir: join(dir, 'updates'), now: at });
    await log.append('uno');
    await log.append('dos');
    expect(readFileSync(log.file, 'utf-8')).toBe('2026-11-30T12:00:00.000Z uno\n2026-11-30T12:00:00.000Z dos\n');
  });

  it('turns newlines and control characters of remote text into spaces, so no line can be forged', async () => {
    const log = createUpdateLog({ dir, now: at });
    await log.append('diseño «x»\n2026-01-01T00:00:00.000Z ok | falso\r\u001b[2J\u0000');
    const lines = readFileSync(log.file, 'utf-8').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).not.toMatch(/\p{Cc}/u);
    expect(cleanLine('a\tb c')).toBe('a b c');
  });

  it('rotates at the size limit keeping a single .1 file', async () => {
    const log = createUpdateLog({ dir, now: at, maxBytes: 100 });
    writeFileSync(log.file, 'x'.repeat(150));
    await log.append('nuevo');
    expect(readFileSync(`${log.file}.1`, 'utf-8')).toBe('x'.repeat(150));
    expect(readFileSync(log.file, 'utf-8')).toContain('nuevo');
    writeFileSync(log.file, 'y'.repeat(150));
    await log.append('otro');
    expect(readFileSync(`${log.file}.1`, 'utf-8')).toBe('y'.repeat(150));
    expect(existsSync(`${log.file}.2`)).toBe(false);
  });

  it('still appends the line when the rotation rename fails, reporting it unless the file just vanished', async () => {
    const real = (await import('node:fs')).promises;
    const errors: unknown[] = [];
    const failRename = (code: string) => ({ ...real, mkdir: real.mkdir, stat: real.stat, appendFile: real.appendFile, rename: () => Promise.reject(Object.assign(new Error('rename'), { code })) });
    const log = createUpdateLog({ dir, now: at, maxBytes: 100, fs: failRename('EBUSY'), onError: (e: unknown) => errors.push(e) });
    writeFileSync(log.file, 'x'.repeat(150));
    await log.append('nuevo');
    expect(readFileSync(log.file, 'utf-8')).toContain('nuevo');
    expect(errors).toHaveLength(1);
    const quiet = createUpdateLog({ dir, now: at, maxBytes: 100, fs: failRename('ENOENT'), onError: (e: unknown) => errors.push(e) });
    await quiet.append('otro');
    expect(readFileSync(log.file, 'utf-8')).toContain('otro');
    expect(errors).toHaveLength(1);
  });

  it('never throws when the disk fails, it reports through onError', async () => {
    const errors: unknown[] = [];
    const log = createUpdateLog({ dir: join(dir, 'a\u0000b'), onError: (e: unknown) => errors.push(e) });
    await expect(log.append('x')).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
  });
});
