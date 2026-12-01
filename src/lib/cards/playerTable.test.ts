import { describe, expect, it } from 'vitest';
import type { Player } from '../../data/types';
import type { IndexedPlayer, Origin } from './playerFilters';
import { defaultDirection, nextSort, sortTable, statTier } from './playerTable';

function entry(id: string, rating: number, origin: Origin, name = id): IndexedPlayer {
  const p = { id, name, rating } as Player;
  return { p, search: name, nation: 'ES', league: 'L', club: 'C', rarity: 'R', origin };
}

describe('playerTable', () => {
  it('chooses ascending for text columns and descending for numbers', () => {
    expect(defaultDirection('name')).toBe('asc');
    expect(defaultDirection('club')).toBe('asc');
    expect(defaultDirection('PAC')).toBe('desc');
    expect(defaultDirection('origin')).toBe('asc');
  });

  it('starts a new column at its default direction and toggles the active one', () => {
    expect(nextSort({ key: 'rating', dir: 'desc' }, 'name')).toEqual({ key: 'name', dir: 'asc' });
    expect(nextSort({ key: 'name', dir: 'asc' }, 'name')).toEqual({ key: 'name', dir: 'desc' });
    expect(nextSort({ key: 'name', dir: 'desc' }, 'name')).toEqual({ key: 'name', dir: 'asc' });
  });

  it('sorts the origin column Packs → LTM → SBC… with rating-descending ties, without mutating the input', () => {
    const list = [entry('a', 70, 'rewards'), entry('b', 90, 'packs'), entry('c', 80, 'ltm'), entry('d', 95, 'packs')];
    const snapshot = list.map((e) => e.p.id);
    expect(sortTable(list, 'origin', 'asc').map((e) => e.p.id)).toEqual(['d', 'b', 'c', 'a']);
    expect(sortTable(list, 'origin', 'desc').map((e) => e.p.id)).toEqual(['a', 'c', 'd', 'b']);
    expect(list.map((e) => e.p.id)).toEqual(snapshot);
  });

  it('delegates data columns to sortPlayers', () => {
    const list = [entry('a', 70, 'packs', 'Zed'), entry('b', 90, 'packs', 'Abel')];
    expect(sortTable(list, 'name', 'asc').map((e) => e.p.id)).toEqual(['b', 'a']);
    expect(sortTable(list, 'rating', 'desc').map((e) => e.p.id)).toEqual(['b', 'a']);
  });

  it('buckets stat values by tier', () => {
    expect([95, 90, 89, 80, 79, 70, 69, 60, 59, 0].map(statTier)).toEqual(
      ['t90', 't90', 't80', 't80', 't70', 't70', 't60', 't60', 't0', 't0'],
    );
  });
});
