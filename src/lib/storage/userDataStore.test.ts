import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Store {
  load(): Record<string, unknown>;
  update(partial: unknown): string[];
  flush(): boolean;
  file: string;
}
interface StoreModule {
  createUserDataStore(opts: Record<string, unknown>): Store;
  parseFile(text: string): Record<string, unknown> | null;
}
const nodeRequire = createRequire(import.meta.url);
const { createUserDataStore, parseFile } = nodeRequire('../../../electron/userDataStore.cjs') as StoreModule;
const realFs = nodeRequire('node:fs') as typeof import('node:fs');

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zenfut-ud-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const make = (extra: Record<string, unknown> = {}) => createUserDataStore({ dir, setTimer: () => 1, clearTimer: () => undefined, ...extra });
const ratings = { a: 85 };
const choices = [{ evoId: 1, cardId: 'x' }];
const read = (file: string) => parseFile(readFileSync(file, 'utf8'));

describe('user data file in the main process', () => {
  it('starts empty when there is no file', () => {
    expect(make().load()).toEqual({});
  });

  it('saves atomically and reads back in a new store (no tmp file left)', () => {
    const s = make();
    s.load();
    s.update({ ltmRatings: ratings, evoChoices: choices });
    expect(s.flush()).toBe(true);
    expect(existsSync(`${s.file}.tmp`)).toBe(false);
    expect(make().load()).toEqual({ ltmRatings: ratings, evoChoices: choices });
  });

  it('keeps the previous version as .bak and falls back to it when the main file is corrupt', () => {
    const s = make();
    s.load();
    s.update({ ltmRatings: ratings });
    s.flush();
    s.update({ ltmRatings: { a: 90 } });
    s.flush();
    expect(read(`${s.file}.bak`)).toEqual({ ltmRatings: ratings });
    writeFileSync(s.file, '{"version":1,"ltmRat'); // torn write
    expect(make().load()).toEqual({ ltmRatings: ratings });
  });

  it('never replaces a good .bak with a corrupt main file', () => {
    const s = make();
    s.load();
    s.update({ ltmRatings: ratings });
    s.flush();
    s.update({ evoChoices: choices });
    s.flush(); // .bak = only ltmRatings
    writeFileSync(s.file, 'garbage');
    const next = make();
    next.load();
    next.update({ evoChoices: [] });
    next.flush();
    expect(read(`${s.file}.bak`)).toEqual({ ltmRatings: ratings });
  });

  it('is empty when both files are invalid', () => {
    writeFileSync(join(dir, 'user-data.json'), 'nope');
    writeFileSync(join(dir, 'user-data.json.bak'), '[]');
    expect(make().load()).toEqual({});
  });

  it('drops unknown keys, wrong shapes and other versions', () => {
    writeFileSync(join(dir, 'user-data.json'), JSON.stringify({ version: 1, ltmRatings: [1], evoChoices: choices, evil: 1, objectivesDone: null }));
    expect(make().load()).toEqual({ evoChoices: choices });
    expect(parseFile('{"version":2,"ltmRatings":{}}')).toBeNull();
    const s = make();
    expect(s.update({ ltmRatings: 'x', hack: {}, objectivesDone: { '27_1': [1] } })).toEqual(['objectivesDone']);
    expect(s.update(null)).toEqual([]);
  });

  it('merges updates over what was loaded and debounces the write', () => {
    const timers: (() => void)[] = [];
    const s = make({ setTimer: (fn: () => void) => timers.push(fn) });
    writeFileSync(join(dir, 'user-data.json'), JSON.stringify({ version: 1, evoChoices: choices }));
    s.update({ ltmRatings: ratings }); // loads the file first: nothing is overwritten
    s.update({ ltmRatings: { a: 86 } });
    expect(timers).toHaveLength(1);
    expect(read(s.file)).toEqual({ evoChoices: choices });
    timers[0]();
    expect(read(s.file)).toEqual({ evoChoices: choices, ltmRatings: { a: 86 } });
  });

  it('reports a failed write and retries on the next flush', () => {
    const errors: unknown[] = [];
    let fail = true;
    const fs = { ...realFs, renameSync: (a: string, b: string) => { if (fail) throw new Error('EPERM'); realFs.renameSync(a, b); } };
    const s = make({ fs, onError: (e: unknown) => errors.push(e) });
    s.update({ ltmRatings: ratings });
    expect(s.flush()).toBe(false);
    expect(errors).toHaveLength(1);
    fail = false;
    expect(s.flush()).toBe(true);
    expect(make().load()).toEqual({ ltmRatings: ratings });
  });

  it('keeps the missing-card list (an array) and drops a malformed one', () => {
    const s = make();
    s.update({ missingCards: ['id1', 'id2'] });
    s.flush();
    expect(make().load()).toEqual({ missingCards: ['id1', 'id2'] });
    const t = make();
    t.update({ missingCards: { id1: true } });
    expect(t.load()).toEqual({ missingCards: ['id1', 'id2'] });
  });
});

/** safeStorage stand-in: "encryption" is a reversible scramble, so tests can tell plain text from encrypted text. */
function fakeSafeStorage(available = true) {
  const scramble = (text: string) => Buffer.from([...text].reverse().join('') + '#enc', 'utf8');
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text: string) => scramble(text),
    decryptString: (buf: Buffer) => {
      const text = buf.toString('utf8');
      if (!text.endsWith('#enc')) throw new Error('cannot decrypt');
      return [...text.slice(0, -4)].reverse().join('');
    },
  };
}
const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, 26).replace(/[01189]/g, 'A'); // 26 chars of A-Z
const OTHER = 'CDEFGHIJKLMNOPQRSTUVWXYZ2'.padEnd(26, '7');
const diskText = (file: string) => readFileSync(file, 'utf8');
const plainFile = (extra: Record<string, unknown> = {}) => JSON.stringify({ version: 1, ltmRatings: ratings, syncCode: CODE, ...extra });

describe('sync code at rest (safeStorage)', () => {
  it('saves the code encrypted: no plain syncCode and no readable code in the file', () => {
    const s = make({ safeStorage: fakeSafeStorage() });
    s.update({ syncCode: CODE, ltmRatings: ratings });
    s.flush();
    const text = diskText(s.file);
    expect(text).not.toContain(CODE);
    expect(JSON.parse(text)).toMatchObject({ version: 1, ltmRatings: ratings, syncCodeEnc: expect.any(String) });
    expect(JSON.parse(text).syncCode).toBeUndefined();
  });

  it('a new store reads the encrypted code back', () => {
    const first = make({ safeStorage: fakeSafeStorage() });
    first.update({ syncCode: CODE });
    first.flush();
    const second = make({ safeStorage: fakeSafeStorage() }) as Store & { getSyncCode(): string | null };
    expect(second.getSyncCode()).toBe(CODE);
    expect(second.load()).toEqual({});
  });

  it('reads an old plain-text file and re-saves it encrypted at once (file and .bak), keeping all the data', () => {
    writeFileSync(join(dir, 'user-data.json'), plainFile());
    writeFileSync(join(dir, 'user-data.json.bak'), plainFile({ ltmRatings: { old: 1 } }));
    const s = make({ safeStorage: fakeSafeStorage() }) as Store & { getSyncCode(): string | null };
    expect(s.getSyncCode()).toBe(CODE);
    expect(s.load()).toEqual({ ltmRatings: ratings });
    expect(diskText(s.file)).not.toContain(CODE);
    expect(diskText(`${s.file}.bak`)).not.toContain(CODE);
    const again = make({ safeStorage: fakeSafeStorage() }) as Store & { getSyncCode(): string | null };
    expect(again.getSyncCode()).toBe(CODE);
    expect(again.load()).toEqual({ ltmRatings: ratings });
    expect(JSON.parse(diskText(`${s.file}.bak`)).ltmRatings).toEqual(ratings);
  });

  it('a later save never leaves a plain copy in the .bak', () => {
    const s = make({ safeStorage: fakeSafeStorage() });
    s.update({ syncCode: CODE });
    s.flush();
    s.update({ ltmRatings: ratings });
    s.flush();
    s.update({ ltmRatings: { a: 90 } });
    s.flush();
    expect(diskText(`${s.file}.bak`)).not.toContain(CODE);
    expect(diskText(s.file)).not.toContain(CODE);
  });

  it('keeps the plain-text code when encryption is not available, and reads it back', () => {
    const s = make({ safeStorage: fakeSafeStorage(false) });
    s.update({ syncCode: CODE });
    s.flush();
    expect(JSON.parse(diskText(s.file)).syncCode).toBe(CODE);
    expect((make({ safeStorage: fakeSafeStorage(false) }) as unknown as { getSyncCode(): string | null }).getSyncCode()).toBe(CODE);
    // and again with encryption available: it migrates
    const migrated = make({ safeStorage: fakeSafeStorage() }) as unknown as { getSyncCode(): string | null };
    expect(migrated.getSyncCode()).toBe(CODE);
    expect(diskText(join(dir, 'user-data.json'))).not.toContain(CODE);
  });

  it('works without any safeStorage (plain text, as before)', () => {
    const s = make();
    s.update({ syncCode: CODE });
    s.flush();
    expect(JSON.parse(diskText(s.file)).syncCode).toBe(CODE);
  });

  it('falls back to plain text when encrypting throws (the code is never lost)', () => {
    const broken = { ...fakeSafeStorage(), encryptString: () => { throw new Error('boom'); } };
    const s = make({ safeStorage: broken });
    s.update({ syncCode: CODE });
    expect(s.flush()).toBe(true);
    expect(JSON.parse(diskText(s.file)).syncCode).toBe(CODE);
  });

  it('keeps an encrypted code it cannot decrypt now (encryption unavailable) instead of dropping it on the next save', () => {
    const first = make({ safeStorage: fakeSafeStorage() });
    first.update({ syncCode: CODE });
    first.flush();
    const enc = JSON.parse(diskText(first.file)).syncCodeEnc as string;
    const blind = make({ safeStorage: fakeSafeStorage(false) });
    blind.update({ ltmRatings: { b: 1 } });
    blind.flush();
    expect(JSON.parse(diskText(blind.file)).syncCodeEnc).toBe(enc);
    expect((make({ safeStorage: fakeSafeStorage() }) as unknown as { getSyncCode(): string | null }).getSyncCode()).toBe(CODE);
  });

  it('a new code replaces the old one and clearing it removes every trace', () => {
    const s = make({ safeStorage: fakeSafeStorage() }) as Store & { getSyncCode(): string | null };
    s.update({ syncCode: CODE });
    s.flush();
    s.update({ syncCode: OTHER });
    s.flush();
    expect(make({ safeStorage: fakeSafeStorage() }).load()).toEqual({});
    expect((make({ safeStorage: fakeSafeStorage() }) as unknown as { getSyncCode(): string | null }).getSyncCode()).toBe(OTHER);
    s.update({ syncCode: null });
    s.flush();
    const text = diskText(s.file);
    expect(text).not.toContain('syncCode');
    expect((make({ safeStorage: fakeSafeStorage() }) as unknown as { getSyncCode(): string | null }).getSyncCode()).toBeNull();
  });

  it('refuses a page save bigger than 1 MB and writes nothing', () => {
    const errors: unknown[] = [];
    const s = make({ onError: (e: unknown) => errors.push(e) });
    const big = { ltmRatings: { pad: 'x'.repeat(1024 * 1024 + 10) } };
    expect(s.update(big)).toEqual([]);
    expect(s.flush()).toBe(true);
    expect(existsSync(s.file)).toBe(false);
    expect(errors).toHaveLength(1);
    expect(s.update({ ltmRatings: { fine: 1 } })).toEqual(['ltmRatings']);
  });
});
