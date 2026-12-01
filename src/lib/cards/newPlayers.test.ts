import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { Player } from '../../data/types';
import {
  ALL_CHIP_LIMIT, BIG_COUNT, FALLBACK_COUNT, NEW_PLAYERS_COUNT, homeSections, newCards, newestPlayers, parseFirstSeen, rarityChips,
} from './newPlayers';

const raw = JSON.parse(readFileSync(resolve(__dirname, '../../../data/players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const latest = Math.max(...players.map((p) => p.date));
/** Newer release first, then best rating: the order the home screen uses. */
const before = (a: Player, b: Player) => a.date > b.date || (a.date === b.date && a.rating >= b.rating);

describe('newest players (home screen)', () => {
  it('shows 6 cards, starting with the latest game release, newest release and best rating first', () => {
    const fresh = newestPlayers(players);
    expect(fresh).toHaveLength(NEW_PLAYERS_COUNT);
    expect(fresh[0].date).toBe(latest);
    for (let i = 1; i < fresh.length; i++) expect(before(fresh[i - 1], fresh[i])).toBe(true);
  });

  it('fills up from older releases when the latest one has fewer cards; base cards (date 0) never count', () => {
    const eight = newestPlayers(players, 8);
    const last = eight[eight.length - 1];
    expect(eight.every((p) => p.date > 0)).toBe(true);
    // Nothing left out is newer (or same release and better) than the last card shown.
    const shown = new Set(eight.map((p) => p.id));
    expect(players.some((p) => p.date > 0 && !shown.has(p.id) && before(p, last) && !before(last, p))).toBe(false);
    const baseOnly = players.filter((p) => p.date === 0).slice(0, 50);
    expect(newestPlayers(baseOnly)).toEqual([]);
  });

  it('does not mutate the input', () => {
    const sample = players.slice(0, 200);
    const before = sample.map((p) => p.id);
    newestPlayers(sample);
    expect(sample.map((p) => p.id)).toEqual(before);
  });
});

const NOW = new Date('2026-11-14T12:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const card = (id: string, rating: number, color = 'gold'): Player => ({ ...players[0], id, rating, color, date: 1 });

describe('new cards list (7-day rule)', () => {
  const list = [card('a', 80), card('b', 90, 'toty'), card('c', 85), card('d', 99, 'old')];
  const seen = { a: ago(1), b: ago(6.9), c: ago(3), d: ago(8) };

  it('keeps cards first seen in the last 7 days, best rating first; older ones drop out', () => {
    const r = newCards(list, seen, NOW);
    expect(r.fallback).toBe(false);
    expect(r.players.map((p) => p.id)).toEqual(['b', 'c', 'a']);
  });

  it('breaks rating ties with the most recently seen card', () => {
    const r = newCards([card('x', 80), card('y', 80)], { x: ago(5), y: ago(1) }, NOW);
    expect(r.players.map((p) => p.id)).toEqual(['y', 'x']);
  });

  it('falls back to the 20 most recently seen cards, by rating, when nothing is inside the window', () => {
    const many = Array.from({ length: 30 }, (_, i) => card(`m${i}`, 60 + i));
    const old = Object.fromEntries(many.map((p, i) => [p.id, ago(10 + i)]));
    const r = newCards(many, old, NOW);
    expect(r.fallback).toBe(true);
    expect(r.players).toHaveLength(FALLBACK_COUNT);
    expect(r.players.every((p) => Number(p.id.slice(1)) < FALLBACK_COUNT)).toBe(true);
    expect(r.players[0].rating).toBeGreaterThanOrEqual(r.players[1].rating);
  });

  it('with no first-seen data uses the latest releases as the fallback', () => {
    const r = newCards(players, {}, NOW);
    expect(r.fallback).toBe(true);
    expect(r.players).toHaveLength(FALLBACK_COUNT);
  });

  it('does not mutate its input', () => {
    const copy = [...list];
    newCards(list, seen, NOW);
    expect(list).toEqual(copy);
  });

  it('parses first_seen.json defensively', () => {
    expect(parseFirstSeen(null)).toEqual({});
    expect(parseFirstSeen([1])).toEqual({});
    expect(parseFirstSeen({ a: '2026-01-01T00:00:00Z', b: 5, c: 'nope' })).toEqual({ a: '2026-01-01T00:00:00Z' });
  });
});

describe('promo chips and sections', () => {
  const list = [card('1', 99, 'toty'), card('2', 98, 'gold'), card('3', 97, 'gold'), card('4', 96, 'gold'),
    card('5', 95, 'toty'), card('6', 94, 'gold'), card('7', 93, 'gold'), card('8', 92, 'hero')];

  it('orders chips by count desc', () => {
    expect(rarityChips(list)).toEqual([{ color: 'gold', count: 5 }, { color: 'toty', count: 2 }, { color: 'hero', count: 1 }]);
  });

  it('"Todas" shows 5 big + the rest small, capped at 20', () => {
    const s = homeSections(list, null);
    expect(s.big).toHaveLength(BIG_COUNT);
    expect(s.small).toHaveLength(3);
    const many = Array.from({ length: 40 }, (_, i) => card(`z${i}`, 90 - i));
    const all = homeSections(many, null);
    expect(all.big.length + all.small.length).toBe(ALL_CHIP_LIMIT);
  });

  it('a promo shows every one of its cards, not capped', () => {
    const many = Array.from({ length: 40 }, (_, i) => card(`z${i}`, 90 - i, 'gold'));
    const s = homeSections(many, 'gold');
    expect(s.big).toHaveLength(BIG_COUNT);
    expect(s.small).toHaveLength(35);
    expect(homeSections(list, 'toty').big.map((p) => p.id)).toEqual(['1', '5']);
  });
});
