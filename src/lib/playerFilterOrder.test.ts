import { describe, expect, it } from 'vitest';
import {
  buildClubLeagueIndex, clubsForLeagues, featuredFirst, FEATURED_CLUB_IDS, FEATURED_LEAGUE_IDS, FEATURED_NATION_IDS,
  pruneClubIds, representativeCardBgs,
} from './playerFilterOrder';

const opt = (value: number, label: string) => ({ value, label });

describe('featuredFirst', () => {
  const all = [opt(1, 'Alemania'), opt(2, 'Brasil'), opt(3, 'Chile'), opt(4, 'Argentina'), opt(5, 'Zambia')];

  it('puts featured options first, alphabetical among themselves, then the rest in order', () => {
    const out = featuredFirst(all, [4, 2, 1], 'alpha');
    expect(out.map((o) => o.label)).toEqual(['Alemania', 'Argentina', 'Brasil', 'Chile', 'Zambia']);
    expect(out.map((o) => o.featured)).toEqual([true, true, true, undefined, undefined]);
  });

  it('keeps the given order when asked', () => {
    const out = featuredFirst(all, [5, 1, 3], 'given');
    expect(out.map((o) => o.value)).toEqual([5, 1, 3, 2, 4]);
  });

  it('skips unknown ids and does not mutate the input', () => {
    const copy = JSON.stringify(all);
    expect(featuredFirst(all, [99], 'alpha')).toHaveLength(5);
    expect(JSON.stringify(all)).toBe(copy);
  });

  it('has no duplicate ids in the featured lists', () => {
    for (const ids of [FEATURED_NATION_IDS, FEATURED_LEAGUE_IDS, FEATURED_CLUB_IDS]) expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('club by league', () => {
  const index = buildClubLeagueIndex([
    { clubId: 10, leagueId: 1 }, { clubId: 10, leagueId: 1 }, { clubId: 11, leagueId: 2 },
    { clubId: 12, leagueId: 1 }, { clubId: 12, leagueId: 3 },
  ]);
  const clubs = [opt(10, 'A'), opt(11, 'B'), opt(12, 'C'), opt(13, 'D')];

  it('returns every club when no league is selected', () => {
    expect(clubsForLeagues(clubs, index, [])).toBe(clubs);
  });

  it('keeps only clubs of the selected leagues (multi-league clubs match any)', () => {
    expect(clubsForLeagues(clubs, index, [1]).map((c) => c.value)).toEqual([10, 12]);
    expect(clubsForLeagues(clubs, index, [2, 3]).map((c) => c.value)).toEqual([11, 12]);
    expect(clubsForLeagues(clubs, index, [99])).toEqual([]);
  });

  it('prunes selected clubs outside the selected leagues', () => {
    expect(pruneClubIds([10, 11, 12], index, [1])).toEqual([10, 12]);
    expect(pruneClubIds([10, 11], index, [])).toEqual([10, 11]);
    expect(pruneClubIds([13], index, [1])).toEqual([]);
  });
});

describe('representativeCardBgs', () => {
  it('picks the most used background per colour', () => {
    const bgs = representativeCardBgs([
      { color: 'ltm', cardBg: 'ltm_a' }, { color: 'ltm', cardBg: 'ltm_b' }, { color: 'ltm', cardBg: 'ltm_b' },
      { color: 'icon', cardBg: 'icon' },
    ]);
    expect(bgs.get('ltm')).toBe('ltm_b');
    expect(bgs.get('icon')).toBe('icon');
    expect(bgs.get('none')).toBeUndefined();
  });
});
