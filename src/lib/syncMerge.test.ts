import { describe, expect, it } from 'vitest';
import { entriesEqual, fromEntries, mergeEntries, toEntries, type Entries } from './syncMerge';
import type { SyncKey } from './syncDoc';

const ids = (list: string[]): Entries => toEntries('missingCards', list) as Entries;
const merge = (
  local: string[], remote: string[], base: string[] | undefined, localStamp = 1, remoteStamp = 1,
): string[] => [...mergeEntries({ local: ids(local), remote: ids(remote), base: base && ids(base), localStamp, remoteStamp }).keys()].sort();

describe('entries of each key', () => {
  it('round-trips every key to the shape the server and the features use', () => {
    const samples: [SyncKey, unknown][] = [
      ['ltmRatings', { alpha: 85, beta: 90 }],
      ['evoChoices', [{ evoId: 1, cardId: 'x' }, { evoId: 2, cardId: 'y', evo: { id: 2 } }]],
      ['objectivesDone', { g1: [1, 2], g2: [5] }],
      ['missingCards', ['a', 'b']],
    ];
    for (const [key, value] of samples) {
      const entries = toEntries(key, value);
      expect(entries).not.toBeNull();
      expect(fromEntries(key, entries as Entries)).toEqual(value);
    }
  });

  it('refuses a value that does not have the shape of its key', () => {
    expect(toEntries('missingCards', { a: 1 })).toBeNull();
    expect(toEntries('ltmRatings', ['a'])).toBeNull();
    expect(toEntries('objectivesDone', { g: 'no' })).toBeNull();
  });

  it('missing cards come out sorted and unique', () => {
    expect(fromEntries('missingCards', ids(['b', 'a', 'b']))).toEqual(['a', 'b']);
  });
});

describe('set merge with a baseline (deletions are remembered)', () => {
  const base = ['a', 'b', 'c'];
  it('adds made on both sides are both kept', () => {
    expect(merge(['a', 'b', 'c', 'p1', 'p2', 'p3', 'p4', 'p5'], ['a', 'b', 'c', 'q1', 'q2', 'q3'], base))
      .toEqual(['a', 'b', 'c', 'p1', 'p2', 'p3', 'p4', 'p5', 'q1', 'q2', 'q3']);
  });
  it('a removal here is not resurrected by the server copy', () => {
    expect(merge(['a', 'c'], ['a', 'b', 'c'], base)).toEqual(['a', 'c']);
  });
  it('a removal on the server is applied here, a local add survives', () => {
    expect(merge(['a', 'b', 'c', 'n'], ['a', 'c'], base)).toEqual(['a', 'c', 'n']);
  });
  it('removed on both sides stays removed', () => {
    expect(merge(['a'], ['a', 'c'], base)).toEqual(['a']);
  });
  it('removal here + add there: both happen', () => {
    expect(merge(['b', 'c'], ['a', 'b', 'c', 'z'], base)).toEqual(['b', 'c', 'z']);
  });
  it('an item that was never in the baseline is an add, not a removal', () => {
    expect(merge(['a', 'b', 'c', 'new'], ['a', 'b', 'c'], base)).toEqual(['a', 'b', 'c', 'new']);
  });
});

describe('no baseline (first sync after the upgrade, first link, baseline lost)', () => {
  it('is the union: nothing is ever deleted', () => {
    expect(merge(['a', 'x'], ['a', 'b', 'y'], undefined)).toEqual(['a', 'b', 'x', 'y']);
    expect(merge([], ['a', 'b'], undefined)).toEqual(['a', 'b']);
    expect(merge(['a', 'b'], [], undefined)).toEqual(['a', 'b']);
  });
});

describe('map merge (ratings)', () => {
  const rating = (o: Record<string, number>) => toEntries('ltmRatings', o) as Entries;
  const run = (local: Record<string, number>, remote: Record<string, number>, base: Record<string, number> | undefined, ls: number, rs: number) =>
    Object.fromEntries(mergeEntries({ local: rating(local), remote: rating(remote), base: base && rating(base), localStamp: ls, remoteStamp: rs }));

  it('different entries edited on each side both survive', () => {
    const base = { a: 80, b: 80 };
    expect(run({ a: 90, b: 80 }, { a: 80, b: 70 }, base, 5, 9)).toEqual({ a: 90, b: 70 });
  });
  it('the same entry edited on both sides: the newer key stamp wins that entry only', () => {
    const base = { a: 80, b: 80 };
    expect(run({ a: 91, b: 85 }, { a: 92, b: 80 }, base, 5, 9)).toEqual({ a: 92, b: 85 });
    expect(run({ a: 91, b: 85 }, { a: 92, b: 80 }, base, 9, 5)).toEqual({ a: 91, b: 85 });
  });
  it('a tie goes to the server', () => {
    expect(run({ a: 1 }, { a: 2 }, undefined, 5, 5)).toEqual({ a: 2 });
  });
  it('without baseline the newer key stamp wins a conflicting entry, the rest is the union', () => {
    expect(run({ a: 1, only: 3 }, { a: 2, far: 4 }, undefined, 0, 7)).toEqual({ a: 2, only: 3, far: 4 });
  });
  it('an entry edited here after the server removed it is kept (an edit is never lost to a delete)', () => {
    expect(run({ a: 99 }, {}, { a: 80 }, 5, 9)).toEqual({ a: 99 });
    expect(run({ a: 80 }, {}, { a: 80 }, 5, 9)).toEqual({});
  });
});

describe('entriesEqual', () => {
  it('compares ids and values, not order', () => {
    expect(entriesEqual(ids(['a', 'b']), ids(['b', 'a']))).toBe(true);
    expect(entriesEqual(ids(['a']), ids(['a', 'b']))).toBe(false);
  });
});
