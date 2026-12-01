import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { Lookups, Player } from '../../data/types';
import { isHero, isIcon } from '../../engine/chemistry';
import { rivalCard } from '../../engine/fatal';
import { buildHintIndex, hintClue, hintImgSrc, matchesHint, matchesHints, searchHints, STAND_INS, type RivalHint } from './rivalHints';

const dataDir = resolve(__dirname, '../../../data');
const raw = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const lookups: Lookups = JSON.parse(readFileSync(resolve(dataDir, 'lookups.json'), 'utf-8'));
const index = buildHintIndex(lookups);

describe('rival clue: search', () => {
  it('finds leagues, nations and clubs by name, ignoring accents and case', () => {
    expect(searchHints(index, 'PREMIER')).toContainEqual(expect.objectContaining({ kind: 'league', id: 13 }));
    expect(searchHints(index, 'spain')).toContainEqual(expect.objectContaining({ kind: 'nation', id: 45 }));
    expect(searchHints(index, 'real mad')[0]).toEqual(expect.objectContaining({ kind: 'club', id: 243 }));
  });

  it('icons and heroes are their own entries (their league and club show the icon / hero symbol)', () => {
    expect(searchHints(index, 'icon')[0]).toEqual(expect.objectContaining({ kind: 'icon', label: 'Icono' }));
    expect(searchHints(index, 'heroe')[0]).toEqual(expect.objectContaining({ kind: 'hero', label: 'Héroe' }));
    // The raw "Icons" league / club and the hero clubs are not offered twice.
    const all = searchHints(index, 'icons', 50).concat(searchHints(index, 'heroes', 50), searchHints(index, 'hall of', 50));
    expect(all.filter((h) => h.kind === 'league' || h.kind === 'club')).toEqual([]);
  });

  it('shows the flag, league logo or club badge of the clue; the icon / hero symbol for those', () => {
    expect(hintImgSrc({ kind: 'nation', id: 45, label: 'Spain' })).toMatch(/nation\/45\.png$/);
    expect(hintImgSrc({ kind: 'icon', id: 0, label: 'Icono' })).toMatch(/league\/2118\.png$/);
    expect(hintImgSrc({ kind: 'hero', id: 0, label: 'Héroe' })).toMatch(/club\/114605\.png$/);
  });

  it('needs at least 2 letters and returns a few results', () => {
    expect(searchHints(index, ' a ')).toEqual([]);
    expect(searchHints(index, 'li').length).toBeLessThanOrEqual(6);
  });
});

describe('rival clue: which cards it points to', () => {
  const hero = players.find(isHero)!;
  const icon = players.find(isIcon)!;
  const hint = (kind: RivalHint['kind'], id = 0): RivalHint => ({ kind, id, label: '' });

  it('league clues include heroes and Hall of FUT (they keep their real league); club clues never point to icons or heroes', () => {
    expect(matchesHint(hero, hint('league', hero.leagueId))).toBe(true);
    expect(matchesHint(hero, hint('club', hero.clubId))).toBe(false);
    expect(matchesHint(hero, hint('hero'))).toBe(true);
    expect(matchesHint(hero, hint('nation', hero.nationId))).toBe(true);
    expect(matchesHint(icon, hint('icon'))).toBe(true);
    expect(matchesHint(icon, hint('club', icon.clubId))).toBe(false);
    expect(matchesHint(icon, hint('nation', icon.nationId))).toBe(true);
    const normal = players.find((p) => p.leagueId === 13 && !isHero(p))!;
    expect(matchesHint(normal, hint('league', 13))).toBe(true);
    expect(matchesHint(normal, hint('icon'))).toBe(false);
  });

  it('the clue fits matching rival cards; its stand-ins are the best matching cards under the rival cap', () => {
    const clue = hintClue([hint('league', 13)], players, byId, 85);
    expect(clue.standIns.length).toBeGreaterThan(0);
    expect(clue.standIns.length).toBeLessThanOrEqual(STAND_INS);
    for (const c of clue.standIns) {
      const p = byId.get(c.id)!;
      expect(p.leagueId).toBe(13);
      expect(p.rating).toBeLessThanOrEqual(85);
      expect(c.att).toBe(p.att + 2); // full chemistry, like every rival card
    }
    const pl = players.find((p) => p.leagueId === 13 && !isHero(p) && p.rating <= 85)!;
    expect(clue.fits(rivalCard(pl))).toBe(true);
    expect(clue.fits(rivalCard(icon))).toBe(false);
    const plHero = players.find((p) => p.leagueId === 13 && isHero(p))!;
    expect(clue.fits(rivalCard(plHero))).toBe(true);
  });
});

describe('several rival clues at once (all must match)', () => {
  const hero = players.find(isHero)!;
  const hint = (kind: RivalHint['kind'], id = 0): RivalHint => ({ kind, id, label: '' });

  it('matchesHints is true only when every clue matches; no clues match everything', () => {
    expect(matchesHints(hero, [])).toBe(true);
    expect(matchesHints(hero, [hint('nation', hero.nationId), hint('league', hero.leagueId)])).toBe(true);
    expect(matchesHints(hero, [hint('nation', hero.nationId), hint('league', -1)])).toBe(false);
    expect(matchesHints(hero, [hint('hero'), hint('nation', hero.nationId)])).toBe(true);
  });

  it('the clue of several hints fits and stands in only for cards matching all of them', () => {
    const p = players.find((x) => x.leagueId === 13 && !isHero(x) && x.rating <= 85)!;
    const both = [hint('league', 13), hint('nation', p.nationId)];
    const clue = hintClue(both, players, byId, 85);
    expect(clue.fits(rivalCard(p))).toBe(true);
    for (const c of clue.standIns) {
      const q = byId.get(c.id)!;
      expect(q.leagueId).toBe(13);
      expect(q.nationId).toBe(p.nationId);
    }
    expect(hintClue([hint('league', 13), hint('nation', -5)], players, byId, 85).fits(rivalCard(p))).toBe(false);
  });

  it('searches only one kind of clue, and lists the biggest ones with no text', () => {
    const idx = buildHintIndex(lookups);
    const leagues = searchHints(idx, '', 5, 'league');
    expect(leagues.length).toBeGreaterThan(0);
    expect(leagues.every((h) => h.kind === 'league')).toBe(true);
    const clubs = searchHints(idx, 'li', 50, 'club');
    expect(clubs.every((h) => h.kind === 'club')).toBe(true);
    expect(searchHints(idx, '', 5)).toEqual([]);
  });
});
