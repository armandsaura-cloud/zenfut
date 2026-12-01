import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry, isIcon } from './chemistry';
import { diversePacks, searchPacks, type PackSearchInput } from './packSearch';
import { sampleOpponents } from './optimizer';

const dataDir = resolve(__dirname, '../../data');
const raw = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations: Formation[] = JSON.parse(readFileSync(resolve(dataDir, 'formations.json'), 'utf-8'));
const f433 = formations.find((f) => f.name === '4-3-3')!;
const pool = players.filter((p) => p.rating <= 88);

function leagueSquad(): Player[] {
  const used = new Set<number>();
  const cards = pool.filter((p) => p.leagueId === 13 && p.rating >= 75);
  return f433.slots.map((slot) => {
    const p = cards.find((q) => canPlay(q, slot) && !used.has(q.baseId))!;
    used.add(p.baseId);
    return p;
  });
}

const squad = leagueSquad();
const opponents = sampleOpponents(players, formations, 88, 20, 5, [], 'sim');
const without = (removed: number[]) => squad.map((p, i) => (removed.includes(i) ? null : p));
const input = (removed: number[], extra: Partial<PackSearchInput> = {}): PackSearchInput =>
  ({ pool, slots: f433.slots, squad: without(removed), bonuses: [], mode: 'sim', opponents, iterations: 500, ...extra });

describe('searchPacks', () => {
  const removed = [1, 5, 9];

  it('returns at most 5 distinct packs, all with chemistry 33, sorted by score', () => {
    const packs = searchPacks(input(removed));
    expect(packs.length).toBeGreaterThan(0);
    expect(packs.length).toBeLessThanOrEqual(5);
    expect(new Set(packs.map((p) => p.cards.map((c) => c.id).join('|'))).size).toBe(packs.length);
    packs.forEach((p, i) => {
      expect(computeChemistry(f433.slots, p.squad).total).toBe(33);
      expect(p.slotIndexes).toEqual(removed);
      expect(p.cards.every((c, k) => canPlay(c, f433.slots[removed[k]]))).toBe(true);
      expect(new Set(p.squad.map((c) => c.baseId)).size).toBe(11);
      if (i > 0) expect(packs[i - 1].score).toBeGreaterThanOrEqual(p.score);
    });
  }, 60_000);

  it('keeps the other cards where they are and respects the icon limit', () => {
    const packs = searchPacks(input(removed, { maxIcons: 0 }));
    for (const p of packs) {
      expect(p.squad.every((c, i) => removed.includes(i) || c.id === squad[i].id)).toBe(true);
      expect(p.squad.some(isIcon)).toBe(false);
    }
  }, 60_000);

  it('works in My Club and with two empty slots', () => {
    const packs = searchPacks(input([2, 7], { mode: 'myclub' }));
    expect(packs.length).toBeGreaterThan(0);
    for (const p of packs) expect(computeChemistry(f433.slots, p.squad).total).toBe(33);
  }, 60_000);

  it('stops and returns nothing when cancelled', () => {
    expect(searchPacks(input(removed), undefined, () => true)).toEqual([]);
    let calls = 0;
    expect(searchPacks(input(removed), undefined, () => ++calls > 40)).toEqual([]);
  }, 60_000);

  it('never offers a removed card (nor a card the user does not own) in any pack', () => {
    const removedIds = removed.map((i) => squad[i].id);
    const own = searchPacks(input(removed));
    const other = own[0].cards[0].id;
    const packs = searchPacks(input(removed, { excludeIds: [...removedIds, other] }));
    expect(packs.length).toBeGreaterThan(0);
    for (const p of packs) {
      expect(p.cards.some((c) => removedIds.includes(c.id) || c.id === other)).toBe(false);
    }
  }, 120_000);

  it('reports progress up to 1', () => {
    const seen: number[] = [];
    searchPacks(input([2, 7]), (f) => seen.push(f));
    expect(seen.at(-1)).toBe(1);
  }, 60_000);
});

describe('diversePacks', () => {
  const card = (id: string) => ({ id }) as Player;
  const pack = (ids: string[], fit: number) => ({ cards: ids.map(card), fit });

  it('prefers packs that differ in 2+ cards, then fills with the best of the rest', () => {
    const sorted = [pack(['a', 'b', 'c'], 5), pack(['a', 'b', 'd'], 4), pack(['x', 'y', 'c'], 3)];
    expect(diversePacks(sorted, 2, 3).map((p) => p.fit)).toEqual([5, 3]);
    expect(diversePacks(sorted, 3, 3).map((p) => p.fit)).toEqual([5, 4, 3]);
  });
});
