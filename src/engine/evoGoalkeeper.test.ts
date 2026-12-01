import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { rowsToPlayers } from '../data/store';
import type { EvoData, Lookups, Player, RewardInfo, StandardEvo } from '../data/types';
import { conditionText, requirementText } from '../lib/evo/evoText';
import { cardAtLevel, evoEntries, topEvolved } from '../lib/evo/evoView';
import { rewardView } from '../lib/sbc/rewardText';
import { asksForKeepers, eligibleCards, requirementTest } from './evolutions';
import goalie from './fixtures/silverGoalie.json';
import { BRAND } from '../brand';

const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const rewards = load<Record<string, RewardInfo>>('rewards.json');
const silverGoalie = goalie as unknown as StandardEvo;

describe('evolutions that ask for goalkeepers', () => {
  it('a stat range does not exclude keepers when the evo asks for position GK', () => {
    expect(asksForKeepers(silverGoalie)).toBe(true);
    const cards = eligibleCards(players, silverGoalie);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((p) => p.pos === 'GK' && p.color === 'rare_silver' && p.def <= 70)).toBe(true);
  });

  it('still excludes keepers from stat evos that do not ask for them', () => {
    const evo: StandardEvo = { ...silverGoalie, requirements: [{ type: 'color', value: 'rare_silver' }, { type: 'defense', value: '0-70' }] };
    expect(asksForKeepers(evo)).toBe(false);
    expect(eligibleCards(players, evo).some((p) => p.pos === 'GK')).toBe(false);
  });
});

const updatesDir = resolve(process.env.APPDATA ?? homedir(), BRAND.productName, 'updates', 'versions');
const newest = existsSync(updatesDir) ? newestFolder(updatesDir) : null;
function newestFolder(dir: string): string | null {
  const names = readdirSync(dir).sort();
  return names.length ? resolve(dir, names[names.length - 1]) : null;
}

if (newest) describe('every evo of the downloaded update works on the page', () => {
  const upd = <T,>(f: string): T => JSON.parse(readFileSync(resolve(newest as string, f), 'utf-8')) as T;
  const updRaw = upd<{ cols: string[]; rows: unknown[][] }>('players.json');
  const updPlayers = rowsToPlayers(updRaw.cols, updRaw.rows);
  const updById = new Map(updPlayers.map((p) => [p.id, p]));
  const updLookups = upd<Lookups>('lookups.json');
  const evos = upd<EvoData>('evos.json');

  it.each(evoEntries(evos).map((e) => [e.key, e] as const))('%s renders with cards, texts and rewards', (_key, entry) => {
    const list = entry.standard ? eligibleCards(updPlayers, entry.standard) : [updById.get(entry.elite?.stages[0] ?? '')].filter((p): p is Player => !!p);
    expect(list.length, `${entry.name} has eligible cards`).toBeGreaterThan(0);
    const top = topEvolved(entry, list, updById);
    expect(top.length).toBeGreaterThan(0);
    for (const c of entry.conditions) expect(() => conditionText(c, updLookups, list[0])).not.toThrow();
    for (const r of entry.standard?.requirements ?? []) expect(requirementText(r, updLookups).label).not.toMatch(/desconocido/);
    for (const r of entry.rewards) expect(() => rewardView(r, rewards, updLookups, updById)).not.toThrow();
    expect(cardAtLevel(entry, list[0], entry.points.length, updById)).toBeTruthy();
  });
});

describe('Silver Goalie #1 bounds (in-game list: GKs at 69-70 with game DEF exactly 70)', () => {
  it('includes cards at the inclusive limit of 70 and drops those above', () => {
    const cards = eligibleCards(players, silverGoalie);
    expect(cards.some((p) => p.def === 70)).toBe(true);
    expect(players.filter((p) => p.pos === 'GK' && p.color === 'rare_silver' && p.def > 70).every((p) => !cards.includes(p))).toBe(true);
  });
});

describe('"rare_silver" requirement reads as any silver card', () => {
  it('accepts normal silver as well as rare silver, nothing else', () => {
    const t = requirementTest({ type: 'color', value: 'rare_silver' });
    const any = players[0];
    expect(['silver', 'rare_silver', 'rare_gold', 'rare_bronze'].map((color) => t({ ...any, color }))).toEqual([true, true, false, false]);
  });
});
