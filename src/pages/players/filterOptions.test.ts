import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Lookups } from '../../data/types';
import { buildFilterOptions } from './filterOptions';

const lookups = JSON.parse(readFileSync(resolve(__dirname, '../../../data/lookups.json'), 'utf8')) as Lookups;

describe('buildFilterOptions featured order', () => {
  const opts = buildFilterOptions(lookups, { featured: true });

  it('puts the five featured leagues first in the requested order', () => {
    expect(opts.leagues.slice(0, 5).map((o) => o.label)).toEqual(['Premier League', 'LaLiga', 'Serie A', 'Ligue 1', 'Bundesliga']);
    expect(opts.leagues[5].featured).toBeUndefined();
  });

  it('puts the eight featured nations first, alphabetical', () => {
    const head = opts.nations.slice(0, 8).map((o) => o.label);
    expect(head).toEqual([...head].sort((a, b) => a.localeCompare(b, 'es')));
    expect(new Set(head)).toEqual(new Set(['Argentina', 'Brazil', 'Spain', 'Germany', 'England', 'Italy', 'France', 'Portugal']));
  });

  it('puts the fifteen featured clubs first, alphabetical, then the rest alphabetical', () => {
    const head = opts.clubs.slice(0, 15);
    expect(head.every((o) => o.featured)).toBe(true);
    expect(head.map((o) => o.label)).toEqual([...head.map((o) => o.label)].sort((a, b) => a.localeCompare(b, 'es')));
    expect(head.map((o) => o.label)).toEqual(expect.arrayContaining(['Lombardia FC', 'Milano FC', 'PSG', 'Barcelona']));
    const rest = opts.clubs.slice(15).map((o) => o.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' })));
  });

  it('leaves the order alone unless asked', () => {
    expect(buildFilterOptions(lookups).leagues.some((o) => o.featured)).toBe(false);
  });
});

describe('buildFilterOptions rarity thumbnails', () => {
  it('adds a card thumbnail per rarity only when players are given', () => {
    const small: Lookups = { nations: {}, leagues: {}, clubs: {}, rarities: { icon: { name: 'Icon', cards: 2 } } };
    expect(buildFilterOptions(small).rarities[0].imgSrc).toBeUndefined();
    const withPlayers = buildFilterOptions(small, { players: [{ color: 'icon', cardBg: 'icon' }] });
    expect(withPlayers.rarities[0].imgSrc).toContain('/img/card/icon.png');
    expect(withPlayers.rarities[0].imgShape).toBe('card');
  });
});
