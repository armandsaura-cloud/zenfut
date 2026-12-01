import { describe, expect, it } from 'vitest';
import type { Player } from '../data/types';
import { extraChanges, extraSlotSets } from './globalSearch';
import { lnsSlotSets } from './pairPolish';

const card = (id: string): Player => ({ id } as Player);
const squad = Array.from({ length: 11 }, (_, i) => card(`p${i}`));

describe('global combinations: which other slots are freed with the removed ones', () => {
  it('tries every single other slot, then samples of 2 and 3, never a removed or locked slot', () => {
    // Arrange
    const removed = [0, 1];
    const fixed = new Set([5]);

    // Act
    const sets = extraSlotSets(11, removed, fixed, 27);

    // Assert
    const singles = sets.filter((s) => s.length === 1).map((s) => s[0]);
    expect(singles.sort((a, b) => a - b)).toEqual([2, 3, 4, 6, 7, 8, 9, 10]);
    expect(sets.some((s) => s.length === 2)).toBe(true);
    expect(sets.some((s) => s.length === 3)).toBe(true);
    expect(sets.every((s) => s.every((i) => !removed.includes(i) && !fixed.has(i)))).toBe(true);
  });

  it('is deterministic and never repeats a set', () => {
    const a = extraSlotSets(11, [3], new Set(), 27);
    const b = extraSlotSets(11, [3], new Set(), 27);
    expect(a).toEqual(b);
    expect(new Set(a.map((s) => s.join(','))).size).toBe(a.length);
  });

  it('reports only the changed slots the user did not remove', () => {
    const next = squad.map((p, i) => (i === 0 || i === 4 ? card(`n${i}`) : p));
    expect(extraChanges(squad, next, [0])).toEqual([4]);
    expect(extraChanges(squad, squad, [0])).toEqual([]);
  });
});

describe('final polish: sets of 3, 4 and 5 cards changed at once', () => {
  it('samples distinct sets of sizes 3, 4 and 5 without locked cards', () => {
    const sets = lnsSlotSets(squad, new Set(['p0', 'p1']), 27);
    expect(new Set(sets.map((s) => s.length))).toEqual(new Set([3, 4, 5]));
    expect(sets.every((s) => !s.includes(0) && !s.includes(1))).toBe(true);
    expect(new Set(sets.map((s) => s.join(','))).size).toBe(sets.length);
  });
});
