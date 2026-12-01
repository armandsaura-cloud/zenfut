import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { Player } from '../../data/types';
import {
  buildLockIndex, lockState, MAX_LOCKED, splitByRange, searchLockable, toggleLocked,
} from './lockedPlayers';

const raw = JSON.parse(readFileSync(resolve(__dirname, '../../../data/players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const index = buildLockIndex(players);
const range = { min: 70, max: 90 };
const inRange = players.filter((p) => p.rating >= 70 && p.rating <= 90);

describe('locked players: search', () => {
  it('finds by name ignoring accents and case, best rating first, at most 8', () => {
    const found = searchLockable(index, 'MBAPPE');
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(8);
    expect(found.every((p) => p.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes('mbappe'))).toBe(true);
    expect(found.map((p) => p.rating)).toEqual([...found.map((p) => p.rating)].sort((a, b) => b - a));
  });

  it('needs at least 2 letters', () => {
    expect(searchLockable(index, ' a ')).toEqual([]);
  });
});

describe('locked players: what can be ticked', () => {
  const [a, b] = inRange;
  // Two versions of one real player, both inside the range.
  const twin = inRange.find((p) => inRange.some((q) => q.baseId === p.baseId && q.id !== p.id))!;
  const otherVersion = inRange.find((q) => q.baseId === twin.baseId && q.id !== twin.id)!;

  it('locked / free / out of the rating range / another version of a locked player / already 11', () => {
    expect(lockState(a, [a], range)).toBe('locked');
    expect(lockState(b, [a], range)).toBe('free');
    expect(lockState(players.find((p) => p.rating > 90)!, [], range)).toBe('out-of-range');
    expect(lockState(otherVersion, [twin], range)).toBe('other-version');
    const eleven = inRange.filter((p, i, all) => all.findIndex((q) => q.baseId === p.baseId) === i).slice(2, 2 + MAX_LOCKED);
    expect(lockState(b, eleven, range)).toBe('full');
  });

  it('ticking adds the card, ticking again removes it; nothing changes when it cannot be ticked', () => {
    const one = toggleLocked([], a, [], range);
    expect(one).toEqual([a.id]);
    expect(toggleLocked(one, a, [a], range)).toEqual([]);
    const out = players.find((p) => p.rating > 90)!;
    expect(toggleLocked(one, out, [a], range)).toBe(one);
  });

  it('locked cards that fall outside a new rating range are kept apart and not used', () => {
    const high = players.find((p) => p.rating === 88)!;
    const low = players.find((p) => p.rating === 72)!;
    expect(splitByRange([high, low], { min: 70, max: 85 })).toEqual({ active: [low], outside: [high] });
  });
});
