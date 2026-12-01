import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, Lookups, Player, StandardEvo } from '../data/types';
import { conditionText, requirementText } from '../lib/evo/evoText';
import { cardAtLevel, evoEntries, statRows } from '../lib/evo/evoView';
import { computeChemistry } from './chemistry';
import {
  boostAt, canEverEvolve, eligibilityTest, eligibleCards, eliteStages, evolveCard, FULL_CHEM, requirementTest, totalPoints,
} from './evolutions';
import { BRAND } from '../brand';

const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const evos = load<EvoData>('evos.json');
const lookups = load<Lookups>('lookups.json');
const evo = (name: string) => evos.standard.find((e) => e.name === name)!;
const base = players.find((p) => p.color === 'rare_gold' && p.pos === 'CB')!;
const card = (over: Partial<Player>): Player => ({ ...base, ...over });

describe('evo requirements (game filter f6/z)', () => {
  it('ranges are inclusive', () => {
    const t = requirementTest({ type: 'rating', value: '70-82' });
    expect([69, 70, 82, 83].map((rating) => t(card({ rating })))).toEqual([false, true, true, false]);
    expect(requirementTest({ type: 'PAS', value: '75-99' })(card({ PAS: 75 }))).toBe(true);
  });

  it('position uses the MAIN position only (groups expand)', () => {
    const t = requirementTest({ type: 'position', value: 'defenders' });
    expect(t(card({ pos: 'LB', alt: [] }))).toBe(true);
    expect(t(card({ pos: 'CDM', alt: ['CB'] }))).toBe(false);
    expect(requirementTest({ type: 'position', value: 'ST' })(card({ pos: 'CAM', alt: ['ST'] }))).toBe(false);
  });

  it('colors: exact rarity or group; ids for nation/league/club; unknown type rejects', () => {
    expect(requirementTest({ type: 'color', value: 'rare_silver' })(card({ color: 'rare_silver' }))).toBe(true);
    expect(requirementTest({ type: 'color', value: 'rare_silver' })(card({ color: 'silver' }))).toBe(true); // the game reads it as "Silver" (any silver)
    expect(requirementTest({ type: 'color', value: 'rare_silver' })(card({ color: 'rare_gold' }))).toBe(false);
    expect(requirementTest({ type: 'color', value: 'all_gold' })(card({ color: 'rare_gold' }))).toBe(true);
    expect(requirementTest({ type: 'nation', value: '21' })(card({ nationId: 21 }))).toBe(true);
    expect(requirementTest({ type: 'mystery', value: 'x' })(card({}))).toBe(false);
  });

  it('stat requirements exclude goalkeepers; LTM and evo stage cards never evolve', () => {
    const fake: StandardEvo = { ...evo('Pacy Bronze'), requirements: [{ type: 'PAC', value: '1-99' }] };
    expect(eligibilityTest(fake)(card({ pos: 'GK', PAC: 90 }))).toBe(false);
    expect(eligibilityTest(fake)(card({ pos: 'CB', PAC: 90 }))).toBe(true);
    expect(canEverEvolve(card({ color: 'ltm' }))).toBe(false);
    expect(canEverEvolve(card({ packable: -5 }))).toBe(false);
  });
});

describe('evo requirement edge cases', () => {
  it('single values, every position group, league / club, color groups and every never-evolve case', () => {
    expect(requirementTest({ type: 'rating', value: '85' })(card({ rating: 85 }))).toBe(true);
    expect(requirementTest({ type: 'rating', value: '85' })(card({ rating: 86 }))).toBe(false);
    expect(requirementTest({ type: 'position', value: 'midfielders' })(card({ pos: 'CDM', alt: [] }))).toBe(true);
    expect(requirementTest({ type: 'position', value: 'attackers' })(card({ pos: 'RW', alt: [] }))).toBe(true);
    expect(requirementTest({ type: 'position', value: 'attackers' })(card({ pos: 'CAM', alt: ['ST'] }))).toBe(false);
    expect(requirementTest({ type: 'league', value: '13' })(card({ leagueId: 13 }))).toBe(true);
    expect(requirementTest({ type: 'club', value: '243' })(card({ clubId: 1 }))).toBe(false);
    const groups: [string, string, boolean][] = [
      ['all_silver', 'silver', true], ['all_bronze', 'rare_bronze', true], ['all_special', 'totw_gold', true],
      ['all_special', 'rare_gold', false], ['all_ucl', 'ucl_rare', true], ['all_gold', 'rare_silver', false],
    ];
    for (const [value, color, ok] of groups) expect(requirementTest({ type: 'color', value })(card({ color }))).toBe(ok);
    expect(canEverEvolve(card({ packable: -6 }))).toBe(false);
    const never = ['ltm', 'toty', `${BRAND.gameId}_icon`, 'future_icon', 'best_xi', 'best_xi_nominee', 'meta', 'throwback', 'historic_xi', 'historic_xi_nominee'];
    expect(never.every((color) => !canEverEvolve(card({ color, packable: 0 })))).toBe(true);
    expect(canEverEvolve(card({ color: 'rare_gold', packable: 0 }))).toBe(true);
  });

  it('elite chain with a missing card is empty (no shifted levels)', () => {
    const broken = { ...evos.elite[0], stages: [evos.elite[0].stages[0], 'missing', ...evos.elite[0].stages.slice(2)] };
    expect(eliteStages(broken, byId)).toEqual([]);
  });
});

describe('eligible cards (real data): never a card outside the requirements', () => {
  it('German Defender: Germany, OVR 70–82, main position LB/RB/CB', () => {
    const list = eligibleCards(players, evo('German Defender'));
    expect(list.length).toBeGreaterThan(20);
    expect(list.every((p) => p.nationId === 21 && p.rating >= 70 && p.rating <= 82 && ['LB', 'RB', 'CB'].includes(p.pos))).toBe(true);
    const missed = players.filter((p) => p.nationId === 21 && p.rating >= 70 && p.rating <= 82 && ['LB', 'RB', 'CB'].includes(p.pos) && canEverEvolve(p));
    expect(list.length).toBe(missed.length);
  });

  it('Silver Maestro and Pacy Bronze: rarity + stat, no goalkeepers', () => {
    const silver = eligibleCards(players, evo('Silver Maestro'));
    expect(silver.length).toBeGreaterThan(0);
    expect(silver.every((p) => p.color === 'rare_silver' && p.PAS >= 75 && p.pos !== 'GK')).toBe(true);
    const bronze = eligibleCards(players, evo('Pacy Bronze'));
    expect(bronze.every((p) => p.color === 'rare_bronze' && p.PAC >= 85 && p.pos !== 'GK')).toBe(true);
  });
});

describe('upgrades', () => {
  const german = evo('German Defender');

  it('levels are cumulative', () => {
    expect(boostAt(german, 0)).toEqual({ ovr: 0, att: 0, ctl: 0, def: 0 });
    expect(boostAt(german, 2)).toEqual({ ovr: 2, att: 3, ctl: 2, def: 2 });
    expect(boostAt(german, 3)).toEqual({ ovr: 4, att: 5, ctl: 5, def: 4 });
    expect(totalPoints(german.points)).toBe(95);
  });

  it('evolved card: +OVR on rating and the 6 FC stats, game stats apart, cap 99, original untouched', () => {
    const p = card({ rating: 80, PAC: 98, SHO: 50, att: 70, ctl: 60, def: 97 });
    const e = evolveCard(p, german, 3);
    expect(e).toMatchObject({ rating: 84, PAC: 99, SHO: 54, att: 75, ctl: 65, def: 99, color: 'evo' });
    expect(p.rating).toBe(80);
    expect(evolveCard(p, german, 0)).toBe(p);
  });

  it('fullChem: the final level has automatic full chemistry', () => {
    const pacy = evo('Pacy Bronze');
    const p = eligibleCards(players, pacy)[0];
    expect(evolveCard(p, pacy, 2).specialChem).toBe(p.specialChem);
    const final = evolveCard(p, pacy, 3);
    expect(final.specialChem).toBe(FULL_CHEM);
    expect(computeChemistry([final.pos], [final]).players[0].chem).toBe(3);
  });

  it('elite evos are chains of real cards with rising ratings', () => {
    for (const e of evos.elite) {
      const stages = eliteStages(e, byId);
      expect(stages).toHaveLength(4);
      expect(new Set(stages.map((s) => s.baseId)).size).toBe(1);
      expect(stages.every((s, i) => i === 0 || s.rating > stages[i - 1].rating)).toBe(true);
    }
  });
});

describe('evo view model', () => {
  it('entries, stats and the card at each level', () => {
    const entries = evoEntries(evos);
    expect(entries.map((e) => e.kind)).toEqual(['standard', 'standard', 'standard', 'elite', 'elite', 'elite']);
    const german = entries[0];
    const p = card({ rating: 80 });
    expect(cardAtLevel(german, p, 2, byId).rating).toBe(82);
    const rows = statRows(p, cardAtLevel(german, p, 3, byId));
    expect(rows.find((r) => r.key === 'rating')).toMatchObject({ before: 80, after: 84 });
    const elite = entries[3];
    const stages = eliteStages(elite.elite!, byId);
    expect(cardAtLevel(elite, stages[0], 3, byId)).toBe(stages[3]);
  });
});

describe('evo texts', () => {
  it('requirement values for color groups, league, club and unknown types', () => {
    expect(requirementText({ type: 'color', value: 'all_gold' }, lookups).value).toBe('Oro (normal o raro)');
    expect(requirementText({ type: 'league', value: '13' }, lookups).label).toBe('Liga');
    expect(requirementText({ type: 'club', value: '243' }, lookups).label).toBe('Club');
    expect(requirementText({ type: 'mystery', value: 'x' }, lookups)).toEqual({ label: 'Requisito desconocido (mystery)', value: 'x' });
    expect(requirementText({ type: 'rating', value: '85' }, lookups).value).toBe('85');
  });

  it('requirements and how to earn points in Spanish', () => {
    expect(requirementText({ type: 'position', value: 'defenders' }, lookups).value).toMatch(/defensa/);
    expect(requirementText({ type: 'PAS', value: '75-99' }, lookups)).toEqual({ label: 'PAS', value: '75 o más' });
    expect(requirementText({ type: 'rating', value: '70-82' }, lookups).value).toBe('70–82');
    const pack = { category: 'pack', points: 20, type: 'player', attr: '?' };
    expect(conditionText(pack, lookups, null)).toBe('Consigue una carta del propio jugador en un sobre (vale cualquier sobre).');
    expect(conditionText({ category: 'fatalDuel', points: 1, type: 'nation', attr: '21' }, lookups, null)).toMatch(/^Gana un duelo de Fatal con una carta de /);
    const own = conditionText({ category: 'sbc', points: 1, type: 'club', attr: '?' }, lookups, card({ clubId: 243 }));
    expect(own).toContain('(su club)');
  });
});
