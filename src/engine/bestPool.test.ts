import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, LtmData, Player } from '../data/types';
import { buildBestPool } from './bestPool';
import { bestSquadsKey } from './bestFile';
import { fatalSquadsKey } from './fatalSquads';
import { buildPool } from './optimizer';
import { ltmCardsForCap } from './ltm';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const evos: EvoData = read('evos.json');
const ltm: LtmData = read('ltm.json');
const fatal: FatalData = read('fatal.json');
const pool = buildBestPool(players, evos, ltm);

describe('Best pool', () => {
  it('adds no standard-evo cards (Best is every game card + LTM at max, no evos)', () => {
    expect(pool.additions).toEqual([]);
    expect([...pool.tags.values()].every((t) => t.kind === 'elite')).toBe(true);
  });

  it('includes the final stage of each elite evo (tagged) and leaves the intermediate stages out', () => {
    for (const evo of evos.elite) {
      const stages = evo.stages.map((id) => byId.get(id)!);
      const final = stages[stages.length - 1];
      expect(pool.tags.get(final.id)).toEqual({ kind: 'elite', evoName: evo.name });
      const open = buildPool(players, [], 0, 99, [], pool.excludeIds).map((p) => p.id);
      expect(open).toContain(final.id);
      for (const mid of stages.slice(1, -1)) expect(open).not.toContain(mid.id);
    }
  });

  it('puts every LTM card at its max rating (a maxed card plays at the cap under a lower cap)', () => {
    for (const card of ltm.cards) expect(pool.ltmRatings[card.id]).toBe(card.maxRating);
    const uncapped = ltmCardsForCap(ltm, byId, pool.ltmRatings, 99);
    for (const card of ltm.cards) expect(uncapped.find((p) => p.id === card.id)?.rating).toBe(card.maxRating);
    const capped = ltmCardsForCap(ltm, byId, pool.ltmRatings, 90);
    for (const card of ltm.cards) expect(capped.find((p) => p.id === card.id)?.rating).toBe(Math.min(card.maxRating, 90));
  });

  it('ignores the user: the pool and the key depend on game data only', () => {
    expect(buildBestPool(players, evos, ltm).additions.map((p) => p.id)).toEqual(pool.additions.map((p) => p.id));
    const base = fatalSquadsKey(players, fatal);
    const key = bestSquadsKey(base, evos, ltm);
    expect(bestSquadsKey(base, evos, ltm)).toBe(key);
    expect(key).not.toBe(base);
  });

  it('changes the key when an evo or an LTM card changes, not when an evo condition does', () => {
    const base = fatalSquadsKey(players, fatal);
    const key = bestSquadsKey(base, evos, ltm);
    const upgraded = { ...evos, standard: evos.standard.map((e, i) => (i === 0 ? { ...e, upgrades: e.upgrades.map((u) => u.map((n) => n + 1)) } : e)) };
    expect(bestSquadsKey(base, upgraded, ltm)).not.toBe(key);
    const lowerLtm = { ...ltm, cards: ltm.cards.map((c, i) => (i === 0 ? { ...c, maxRating: c.maxRating - 1 } : c)) };
    expect(bestSquadsKey(base, evos, lowerLtm)).not.toBe(key);
    const otherConditions = { ...evos, standard: evos.standard.map((e) => ({ ...e, conditions: [], rewards: [] })) };
    expect(bestSquadsKey(base, otherConditions, ltm)).toBe(key);
    expect(bestSquadsKey(`${base}x`, evos, ltm)).not.toBe(key);
  });
});
