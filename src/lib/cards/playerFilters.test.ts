import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import { FLAG_SPECIAL, type Lookups, type Player } from '../../data/types';
import {
  activeFilterCount, buildIndex, cardOrigin, EMPTY_FILTERS, filterPlayers, normalizeText, playsPosition, sortPlayers, statBounds,
  type Origin, type PlayerFilters,
} from './playerFilters';

const dataDir = resolve(__dirname, '../../../data');
const raw = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf-8'));
const lookups: Lookups = JSON.parse(readFileSync(resolve(dataDir, 'lookups.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const index = buildIndex(players, lookups);
const bounds = statBounds(players);
const f = (patch: Partial<PlayerFilters>): PlayerFilters => ({ ...EMPTY_FILTERS, ...patch });

describe('dataset', () => {
  it('loads every season-27 card the data was built with (meta.json; 20,774 since the 27.0.6 extraction)', () => {
    const meta = JSON.parse(readFileSync(resolve(dataDir, 'meta.json'), 'utf-8')) as { season: number; players: number };
    expect(meta.season).toBe(27);
    expect(players).toHaveLength(meta.players);
    expect(players.length).toBeGreaterThanOrEqual(20774);
  });
});

describe('position filter', () => {
  it('includes cards whose ALTERNATIVE position matches (CAM with ST alt appears under ST)', () => {
    const camWithStAlt = players.find((p) => p.pos === 'CAM' && p.alt.includes('ST'));
    expect(camWithStAlt).toBeDefined();
    const ids = new Set(filterPlayers(index, f({ positions: ['ST'] })).map((e) => e.p.id));
    expect(ids.has(camWithStAlt!.id)).toBe(true);
  });

  it('returns exactly the cards that play the position (main or alt)', () => {
    const got = filterPlayers(index, f({ positions: ['CB'] })).length;
    expect(got).toBe(players.filter((p) => playsPosition(p, 'CB')).length);
  });

  it('multiple positions are OR-combined', () => {
    const got = filterPlayers(index, f({ positions: ['LB', 'RB'] })).length;
    expect(got).toBe(players.filter((p) => playsPosition(p, 'LB') || playsPosition(p, 'RB')).length);
  });
});

describe('text search', () => {
  it('is accent and case insensitive', () => {
    expect(normalizeText('Modrić')).toBe('modric');
    const hits = filterPlayers(index, f({ query: 'MODRIC' }));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.search.includes('modric'))).toBe(true);
  });

  it('folds letters that NFD cannot decompose', () => {
    expect(normalizeText('Ødegaard')).toBe('odegaard');
    expect(normalizeText('Højlund')).toBe('hojlund');
    expect(normalizeText('Sørloth')).toBe('sorloth');
    expect(normalizeText('Æ æ ß Ł ł Đ đ Þ þ ı Œ œ ð')).toBe('ae ae ss l l d d th th i oe oe d');
  });

  it('finds a player typed without the special letter', () => {
    const p = { ...players[0], name: 'Martin Ødegaard' };
    const hits = filterPlayers(buildIndex([p], lookups), f({ query: 'odegaard' }));
    expect(hits).toHaveLength(1);
  });
});

describe('ranges', () => {
  it('rating range is inclusive on both ends', () => {
    const hits = filterPlayers(index, f({ ranges: { rating: { min: 82, max: 82 } } }));
    expect(hits.length).toBe(players.filter((p) => p.rating === 82).length);
    expect(hits.every((e) => e.p.rating === 82)).toBe(true);
  });

  it('filters game stats (attack/control/defense) independently of OVR', () => {
    const hits = filterPlayers(index, f({ ranges: { def: { min: 85, max: 99 }, rating: { min: 0, max: 80 } } }));
    expect(hits.every((e) => e.p.def >= 85 && e.p.rating <= 80)).toBe(true);
  });
});

describe('combined filters', () => {
  it('AND-combines nation + league + rarity', () => {
    const hits = filterPlayers(index, f({ nationIds: [45], leagueIds: [53], colors: ['rare_gold'] }));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.p.nationId === 45 && e.p.leagueId === 53 && e.p.color === 'rare_gold')).toBe(true);
  });

  it('origin: packs / LTM / SBC & EVO & CUPS & OBJ (every card in exactly one)', () => {
    // Expected counts come from the raw game flags, so the test survives a data refresh.
    const count = (o: Origin) => filterPlayers(index, f({ origins: [o] })).length;
    const ltm = players.filter((p) => p.color === 'ltm').length;
    const packs = players.filter((p) => p.color !== 'ltm'
      && ((p.flags & FLAG_SPECIAL) === 0 || p.tradable || p.inPicks || p.inTokens)).length;
    expect([count('packs'), count('ltm'), count('rewards')]).toEqual([packs, ltm, players.length - packs - ltm]);
    expect(ltm).toBeGreaterThan(0);
    expect(players.length - packs - ltm).toBeGreaterThan(0);
    expect(filterPlayers(index, f({ origins: ['ltm', 'rewards'] }))).toHaveLength(players.length - packs);
  });

  it('cardOrigin: LTM first, then base cards / packs / picks / tokens, else rewards', () => {
    const base = players[0];
    expect(cardOrigin({ ...base, color: 'ltm', flags: 0, tradable: false, inPicks: false, inTokens: false })).toBe('ltm');
    // A base card (no special flag) is from packs even when it is untradeable (e.g. the top 91 golds).
    expect(cardOrigin({ ...base, color: 'rare_gold', flags: 0, tradable: false, inPicks: false, inTokens: false })).toBe('packs');
    // A special card available in picks is still from packs.
    expect(cardOrigin({ ...base, color: 'totw', flags: FLAG_SPECIAL, tradable: false, inPicks: true, inTokens: false })).toBe('packs');
    // A special card with none of those ways to get it is a reward (SBC / evo / cup / objective).
    expect(cardOrigin({ ...base, color: 'totw', flags: FLAG_SPECIAL, tradable: false, inPicks: false, inTokens: false })).toBe('rewards');
  });

  it('empty filters return every card', () => {
    expect(filterPlayers(index, EMPTY_FILTERS)).toHaveLength(players.length);
  });
});

describe('sorting', () => {
  it('sorts numerically desc and asc', () => {
    expect(sortPlayers(index, 'PAC', 'desc')[0].p.PAC).toBe(bounds.PAC.max);
    expect(sortPlayers(index, 'PAC', 'asc')[0].p.PAC).toBe(bounds.PAC.min);
  });

  it('sorts names with Spanish collation and does not mutate input', () => {
    const before = index.slice(0, 5).map((e) => e.p.id);
    const sorted = sortPlayers(index, 'name', 'asc');
    expect(index.slice(0, 5).map((e) => e.p.id)).toEqual(before);
    const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
    for (let i = 1; i < 500; i++) {
      expect(collator.compare(sorted[i - 1].p.name, sorted[i].p.name)).toBeLessThanOrEqual(0);
    }
  });
});

describe('active filter count', () => {
  it('ignores ranges equal to the full bounds', () => {
    expect(activeFilterCount(f({ ranges: { rating: { ...bounds.rating } } }), bounds)).toBe(0);
    expect(activeFilterCount(f({ positions: ['ST'], ranges: { rating: { min: 80, max: bounds.rating.max } } }), bounds)).toBe(2);
    expect(activeFilterCount(f({ origins: ['ltm', 'rewards'] }), bounds)).toBe(2);
  });
});
