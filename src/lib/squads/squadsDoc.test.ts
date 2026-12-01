import { describe, expect, it } from 'vitest';
import {
  SQUADS_FRESH_MS, chooseCloudPart, doneCount, isCompleteFile, isSquadsFile, mergeSlotFiles, mergeSquadsPart, parseSquadsDoc,
} from './squadsDoc';
import { entry, file, part } from './squadsFixtures';

describe('squads document validation', () => {
  it('accepts partial and complete parts and a part without a file', () => {
    const doc = { version: 1, personal: part('k', 2, 5), best: part('b', 4, 5, false) };
    expect(parseSquadsDoc(doc).ok).toBe(true);
    expect(parseSquadsDoc({ version: 1, personal: part('k', -1, 5) }).ok).toBe(true);
  });

  it('refuses unknown fields, wrong types, key mismatch, bad entries and an empty PUT', () => {
    const bad = (raw: unknown, reason: string) => expect(parseSquadsDoc(raw, { requirePart: true })).toEqual({ ok: false, reason });
    bad({ version: 2, personal: part('k', 1, 1) }, 'bad_version');
    bad({ version: 1, other: 1 }, 'bad_document');
    bad({ version: 1 }, 'empty_document');
    bad({ version: 1, personal: { ...part('k', 1, 1), extra: 1 } }, 'bad_part:personal');
    bad({ version: 1, personal: { ...part('k', 1, 1), updatedAt: 1.5 } }, 'bad_timestamp:personal');
    bad({ version: 1, personal: { ...part('k', 1, 1), computing: 'yes' } }, 'bad_computing:personal');
    bad({ version: 1, personal: { ...part('k', 1, 1), key: 'other' } }, 'key_mismatch:personal');
    bad({ version: 1, best: { ...part('k', 1, 1), file: { ...file('k', 1), sim: [{ ids: 'x' }, null] } } }, 'bad_file:best');
    bad({ version: 1, best: { ...part('k', 1, 1), file: { ...file('k', 1), evil: true } } }, 'bad_file:best');
  });

  it('checks the shape of Best custom cards', () => {
    const custom = [{ card: { id: 'x', rating: 90 }, tag: { kind: 'ltm' } }];
    const f = file('k', 4);
    f.sim[0] = { ...entry(), custom };
    expect(isSquadsFile(f)).toBe(true);
    f.sim[0] = { ...entry(), custom: [{ card: { rating: 90 }, tag: { kind: 'ltm' } }] };
    expect(isSquadsFile(f)).toBe(false);
  });

  it('counts done slots and completeness', () => {
    expect(doneCount(file('k', 3))).toBe(3);
    expect(isCompleteFile(file('k', 4))).toBe(true);
    expect(isCompleteFile(file('k', 3))).toBe(false);
    expect(isCompleteFile(null)).toBe(false);
  });
});

describe('mergeSquadsPart', () => {
  it('takes the first upload and the newer one of another key', () => {
    expect(mergeSquadsPart(undefined, part('a', 1, 10))).toEqual(part('a', 1, 10));
    expect(mergeSquadsPart(part('a', 4, 10, false), part('b', 1, 20))).toEqual(part('b', 1, 20));
  });

  it('never lets a partial file replace a complete one of the same key, even a newer one', () => {
    const complete = part('a', 4, 10, false);
    expect(mergeSquadsPart(complete, part('a', 2, 99))).toBe(complete);
  });

  it('a complete file replaces a partial one; more done beats fewer; ties go to the newer upload', () => {
    expect(mergeSquadsPart(part('a', 3, 10), part('a', 4, 5, false)).file).toEqual(file('a', 4));
    expect(mergeSquadsPart(part('a', 3, 10), part('a', 1, 99)).updatedAt).toBe(10);
    expect(mergeSquadsPart(part('a', 3, 10), part('a', 3, 20)).updatedAt).toBe(20);
    expect(mergeSquadsPart(part('a', 3, 20), part('a', 3, 10)).updatedAt).toBe(20);
    expect(mergeSquadsPart(part('a', 4, 10, false), part('a', 4, 20, false)).updatedAt).toBe(20);
  });
});

describe('chooseCloudPart', () => {
  const now = 10_000_000;
  it('is none for other data, nothing, or an empty stale part', () => {
    expect(chooseCloudPart(undefined, 'a', now).kind).toBe('none');
    expect(chooseCloudPart(part('b', 4, now), 'a', now).kind).toBe('none');
    expect(chooseCloudPart(part('a', -1, now - SQUADS_FRESH_MS - 1), 'a', now).kind).toBe('none');
    expect(chooseCloudPart(part('a', 0, now - SQUADS_FRESH_MS - 1), 'a', now).kind).toBe('none');
  });
  it('returns the complete file whatever the age or the computing flag', () => {
    expect(chooseCloudPart(part('a', 4, 1, true), 'a', now).kind).toBe('complete');
  });
  it('partial is fresh only while computing and recent', () => {
    expect(chooseCloudPart(part('a', 2, now - 1000), 'a', now)).toMatchObject({ kind: 'partial', done: 2, fresh: true });
    expect(chooseCloudPart(part('a', 2, now - SQUADS_FRESH_MS - 1), 'a', now)).toMatchObject({ kind: 'partial', fresh: false });
    expect(chooseCloudPart(part('a', 2, now, false), 'a', now)).toMatchObject({ kind: 'partial', fresh: false });
    expect(chooseCloudPart(part('a', -1, now), 'a', now)).toMatchObject({ kind: 'partial', done: 0, fresh: true, file: null });
  });
});

describe('mergeSlotFiles', () => {
  it('joins slots, first wins, nulls stay when neither has it', () => {
    const merged = mergeSlotFiles(file('k', 1), { ...file('k', 3), sim: [entry(9), entry(9)] });
    expect(merged?.sim[0]).toEqual(entry(0));
    expect(merged?.sim[1]).toEqual(entry(9));
    expect(mergeSlotFiles(null, null)).toBeNull();
    expect(mergeSlotFiles(file('k', 1), null)).toEqual(file('k', 1));
  });
});
