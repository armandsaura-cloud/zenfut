import { describe, expect, it } from 'vitest';
import type { Lookups, Player, RewardInfo, Sbc, SbcData } from '../../data/types';
import { rewardView } from './rewardText';
import {
  buildSections, filterSections, foldReducer, INITIAL_FOLD, isUnfolded, locateSbc, STANDALONE_TITLE, type FoldState,
} from './sbcList';
import { conditionText, sbcSummary, sbcTags, targetText } from './sbcText';

const entry = (name: string) => ({ name, nameSource: 'game' as const, img: true, cards: 1 });
const lookups: Lookups = {
  nations: { 18: entry('France') },
  leagues: { 13: entry('Premier League') },
  clubs: { 243: entry('Real Madrid') },
  rarities: { totw_gold: { name: 'TOTW', cards: 115 }, icon: { name: 'Icon', cards: 133 } },
};
const sbc = (id: number, name: string, over: Partial<Sbc> = {}): Sbc => ({
  id, name, desc: '', badge: 'b', formation: '4-3-3', category: null, difficulty: 'medium', numAvailable: 1,
  conditions: [], rewards: [], ...over,
});

describe('requirement texts', () => {
  it('translates operators and condition types', () => {
    expect(targetText({ type: 'rating', op: 'min', value: 81 })).toBe('Mín. 81');
    expect(targetText({ type: 'players', op: 'exactly', value: 11 })).toBe('Exactamente 11');
    expect(targetText({ type: 'icons_and_heroes', op: 'max', value: 1 })).toBe('Máx. 1');
    expect(conditionText({ type: 'nation', attr: '18', op: 'exactly', value: 11 }, lookups).label).toBe('Jugadores de France');
    expect(conditionText({ type: 'club', attr: '243', op: 'min', value: 1 }, lookups).label).toBe('Jugadores del Real Madrid');
    expect(conditionText({ type: 'color', attr: 'totw_gold', op: 'exactly', value: 1 }, lookups).label).toBe('Cartas TOTW');
    expect(conditionText({ type: 'colors', op: 'min', value: 4 }, lookups).label).toBe('Tipos de carta distintos');
    expect(conditionText({ type: 'bronze_cards', op: 'min', value: 1 }, lookups).label).toContain('64');
    expect(conditionText({ type: 'nation', attr: '999', op: 'min', value: 1 }, lookups).label).toBe('Jugadores de #999');
  });

  it('summarises rating and chemistry, and builds header tags', () => {
    expect(sbcSummary([{ type: 'rating', op: 'min', value: 81 }, { type: 'chemistry', op: 'min', value: 25 }])).toBe('Media 81 · Química 25');
    expect(sbcSummary([])).toBe('');
    expect(sbcTags(sbc(1, 'x', { numAvailable: 7 }), 11)).toEqual(['11 cartas', '4-3-3', 'Dificultad normal', 'Repetible ×7']);
    expect(sbcTags(sbc(1, 'x', { difficulty: null }), 1)).toEqual(['1 carta']);
  });
});

describe('reward texts', () => {
  const catalog: Record<string, RewardInfo> = {
    gold_super: { name: 'Gold Super Pack', desc: 'Great pack luck.', kind: 'pack', img: 'pack_cover_gold_super_small' },
    pp_new_85_88: { name: 'New 85-88 Pick', desc: '4 Guaranteed New cards…', kind: 'pick', img: 'pp_cover_new_85_88_small' },
    token_74: { name: 'Silver Token', desc: 'Choose any card up to 74 rating.', kind: 'token', img: 'market_token_74_small' },
    coins: { name: 'Coins', desc: '', kind: 'coins', img: 'ic_coins_small' },
    future: { name: 'Mystery', desc: 'Official text.', kind: 'pack', img: null },
  };
  const varane = { id: 'id201535', name: 'Varane', rating: 88, color: 'icon' } as Player;
  const byId = new Map([[varane.id, varane]]);

  it('uses official names, Spanish details and amounts', () => {
    const pack = rewardView({ type: 'gold_super', amount: 2 }, catalog, lookups, byId);
    expect(pack).toMatchObject({ title: 'Gold Super Pack', amount: '×2', img: 'pack_cover_gold_super_small' });
    expect(pack.detail).toMatch(/especiales/);
    expect(rewardView({ type: 'pp_new_85_88', amount: 1 }, catalog, lookups, byId).detail).toBe('4 cartas nuevas garantizadas (salvo que ya las tengas todas). Media 85–88.');
    expect(rewardView({ type: 'token_74', amount: 1 }, catalog, lookups, byId).detail).toBe('Elige cualquier carta de hasta 74 de media.');
    expect(rewardView({ type: 'coins', amount: 15000 }, catalog, lookups, byId).title).toMatch(/^15.000 monedas$/);
    expect(rewardView({ type: 'future', amount: 1 }, catalog, lookups, byId).detail).toBe('Official text.');
    expect(rewardView({ type: 'unknown', amount: 1 }, catalog, lookups, byId).title).toBe('unknown');
    // "n% <card type> Pack" built from the card type, like the game does (server-only types such as World POTM Nominee).
    const withNominee = { ...lookups, rarities: { ...lookups.rarities, world_potm_nominee: { name: 'World POTM Nominee', cards: 3 } } };
    expect(rewardView({ type: 'inc_world_potm_nominee_5', amount: 4 }, catalog, withNominee, byId)).toMatchObject({
      title: '5% World POTM Nominee Pack', amount: '×4', cardBg: 'world_potm_nominee',
      detail: 'Sobre con un 5 % de probabilidad de que salga una carta World POTM Nominee.',
    });
    expect(rewardView({ type: 'guar_mystery_type_100', amount: 1 }, catalog, lookups, byId)).toMatchObject({
      title: '100% Mystery Type Pack', detail: 'Una carta Mystery Type garantizada.', amount: null,
    });
  });

  it('card rewards: the fixed card, or any new card of a type and range', () => {
    const fixed = rewardView({ type: 'card', amount: 1, color: 'icon', ids: ['id201535'] }, catalog, lookups, byId);
    expect(fixed.title).toBe('Varane 88');
    expect(fixed.cards).toEqual([varane]);
    const any = rewardView({ type: 'card', amount: 1, color: 'totw_gold', min: 84, max: 91, ids: [] }, catalog, lookups, byId);
    expect(any).toMatchObject({ title: 'Carta TOTW nueva', cardBg: 'totw_gold', cards: [] });
    expect(any.detail).toContain('84–91');
  });
});

describe('SBC list', () => {
  const data: SbcData = {
    groups: [
      { id: 6, name: 'Raphaël Varane', desc: '', badge: 'g6', category: null, rewards: [], sbcs: [sbc(1, 'France'), sbc(2, 'Real Madrid')] },
      { id: 7, name: 'Austrian Bundesliga', desc: '', badge: 'g7', category: null, rewards: [], sbcs: [sbc(3, 'Rapid Wien')] },
    ],
    standalone: [sbc(4, 'Gold Upgrade')],
  };
  const sections = buildSections(data);

  it('groups first, then the loose SBCs', () => {
    expect(sections.map((s) => s.title)).toEqual(['Raphaël Varane', 'Austrian Bundesliga', STANDALONE_TITLE]);
    expect(sections[2].group).toBeNull();
  });

  it('search ignores accents and case, keeps whole groups whose title matches', () => {
    expect(filterSections(sections, 'raphael').map((s) => s.sbcs.length)).toEqual([2]);
    expect(filterSections(sections, 'MADRID').flatMap((s) => s.sbcs.map((x) => x.id))).toEqual([2]);
    expect(filterSections(sections, 'zzz')).toEqual([]);
    expect(filterSections(sections, '  ')).toHaveLength(3);
  });

  it('locates an SBC and its section', () => {
    expect(locateSbc(sections, 3)?.section.title).toBe('Austrian Bundesliga');
    expect(locateSbc(sections, 99)).toBeNull();
  });
});

describe('SBC list folding', () => {
  const toggle = (state: FoldState, key: string, query = '') => foldReducer(state, { type: 'toggle', key, query });

  it('starts with every group folded; the arrow opens and closes a group while browsing', () => {
    expect(isUnfolded(INITIAL_FOLD, 'g6', '')).toBe(false);
    const opened = toggle(INITIAL_FOLD, 'g6');
    expect(isUnfolded(opened, 'g6', '')).toBe(true);
    expect(isUnfolded(opened, 'g7', '')).toBe(false);
    expect(isUnfolded(toggle(opened, 'g6'), 'g6', '')).toBe(false);
    expect(INITIAL_FOLD.open.size).toBe(0);
  });

  it('while searching every group with results is open; one folded by hand stays folded until the query changes', () => {
    expect(isUnfolded(INITIAL_FOLD, 'g6', 'mad')).toBe(true);
    const folded = toggle(INITIAL_FOLD, 'g6', 'mad');
    expect(isUnfolded(folded, 'g6', 'mad')).toBe(false);
    expect(isUnfolded(folded, 'g6', ' MÁD ')).toBe(false);
    expect(isUnfolded(folded, 'g7', 'mad')).toBe(true);
    expect(isUnfolded(folded, 'g6', '')).toBe(false);
    expect(isUnfolded(folded, 'g6', 'madr')).toBe(true);
    expect(isUnfolded(toggle(folded, 'g7', 'madr'), 'g6', 'madr')).toBe(true);
    expect(isUnfolded(INITIAL_FOLD, 'g6', 'mad')).toBe(true);
  });

  it('a query made only of accents or spaces is no search, like the filter', () => {
    expect(isUnfolded(INITIAL_FOLD, 'g6', '¨')).toBe(false);
    expect(isUnfolded(INITIAL_FOLD, 'g6', '  ')).toBe(false);
    expect(isUnfolded(INITIAL_FOLD, 'g6', 'é')).toBe(true);
    expect(filterSections(buildSections({ groups: [], standalone: [sbc(1, 'A')] }), '´')).toHaveLength(1);
  });

  it('picking an SBC keeps its group open once the search is cleared, even if it had been folded in that search', () => {
    const folded = toggle(INITIAL_FOLD, 'g7', 'rap');
    const picked = foldReducer(folded, { type: 'reveal', key: 'g7' });
    expect(isUnfolded(picked, 'g7', 'rap')).toBe(true);
    expect(isUnfolded(picked, 'g7', '')).toBe(true);
    expect(isUnfolded(picked, 'g6', '')).toBe(false);
    expect(foldReducer(picked, { type: 'reveal', key: 'g7' })).toBe(picked);
  });
});
