import { describe, expect, it } from 'vitest';
import type { Player } from '../../data/types';
import {
  MISSING_CARDS_KEY, normalizeMissing, parseStoredMissing, readStoredMissing, toggleMissing, withMissing, withoutMissing, writeStoredMissing,
} from './missingCards';
import { idsToMark, idsToUnmark, MAX_BULK_MARK, resolveMissing } from './missingView';
import { MAX_MISSING_CARDS } from '../sync/syncDoc';

const card = (id: string, rating = 80): Player => ({ id, name: id, rating }) as Player;

describe('missing cards list', () => {
  it('parses saved text into a sorted unique list and ignores garbage', () => {
    expect(parseStoredMissing('["b","a","a",3,"",null]')).toEqual(['a', 'b']);
    expect(parseStoredMissing('{"a":1}')).toEqual([]);
    expect(parseStoredMissing('nope')).toEqual([]);
    expect(parseStoredMissing(null)).toEqual([]);
  });

  it('adds and removes immutably, returning the same list when nothing changes', () => {
    const list = ['a', 'c'] as const;
    const added = withMissing(list, ['b', 'a']);
    expect(added).toEqual(['a', 'b', 'c']);
    expect(list).toEqual(['a', 'c']);
    expect(withMissing(list, ['a'])).toBe(list);
    expect(withoutMissing(added, ['a', 'z'])).toEqual(['b', 'c']);
    expect(withoutMissing(list, ['z'])).toBe(list);
    expect(toggleMissing(list, 'a')).toEqual(['c']);
    expect(toggleMissing(list, 'b')).toEqual(['a', 'b', 'c']);
  });

  it('never grows past the cap', () => {
    const many = Array.from({ length: MAX_MISSING_CARDS + 50 }, (_, i) => `id${i}`);
    expect(normalizeMissing(many)).toHaveLength(MAX_MISSING_CARDS);
  });

  it('writes and reads the secondary copy, and survives blocked storage', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    expect(writeStoredMissing(storage, ['a'])).toBe(true);
    expect(data.get(MISSING_CARDS_KEY)).toBe('["a"]');
    expect(readStoredMissing(storage)).toEqual(['a']);
    const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(readStoredMissing(blocked)).toEqual([]);
    expect(writeStoredMissing(blocked, ['a'])).toBe(false);
    expect(writeStoredMissing(null, ['a'])).toBe(false);
  });
});

describe('missing cards view helpers', () => {
  const rows = ['a', 'b', 'c', 'd'].map((id) => ({ p: card(id) }));

  it('marks only the cards not yet missing and unmarks only the missing ones', () => {
    expect(idsToMark(rows, new Set(['b']))).toEqual(['a', 'c', 'd']);
    expect(idsToUnmark(rows, new Set(['b', 'z']))).toEqual(['b']);
  });

  it('caps a bulk mark', () => {
    const big = Array.from({ length: MAX_BULK_MARK + 500 }, (_, i) => ({ p: card(`id${i}`) }));
    expect(idsToMark(big, new Set())).toHaveLength(MAX_BULK_MARK);
    expect(idsToMark(rows, new Set(), 2)).toEqual(['a', 'b']);
  });

  it('resolves cards best first and reports unknown ids', () => {
    const byId = new Map([card('a', 70), card('b', 90)].map((c) => [c.id, c]));
    const { cards, unknown } = resolveMissing(['a', 'x', 'b'], byId);
    expect(cards.map((c) => c.id)).toEqual(['b', 'a']);
    expect(unknown).toEqual(['x']);
  });
});
