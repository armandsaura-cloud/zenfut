import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { EvoData, Player } from '../../data/types';
import { eligibleCards, eliteStages, evolveCard } from '../../engine/evolutions';
import { bestPair, evoEntries, statTotal, metricValue, TOP_EVOLVED, topEvolved, withPicked, type EvoMetric } from './evoView';

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const entries = evoEntries(load<EvoData>('evos.json'));
const german = entries.find((e) => e.name === 'German Defender')!;
const elite = entries.find((e) => e.kind === 'elite')!;

describe('evo top 5: the most OP evolved cards', () => {
  const eligible = eligibleCards(players, german.standard!);
  const top = topEvolved(german, eligible, byId);

  it('evolves every eligible card to the last level and keeps the 5 with the highest ATA + CON + DEF', () => {
    expect(top).toHaveLength(TOP_EVOLVED);
    const maxLevel = german.points.length;
    for (const { base, evolved } of top) {
      expect(eligible).toContain(base);
      expect(evolved).toEqual(evolveCard(base, german.standard!, maxLevel));
    }
    const totals = top.map((t) => statTotal(t.evolved));
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
    const fifth = totals[TOP_EVOLVED - 1];
    const rest = eligible.filter((p) => !top.some((t) => t.base.id === p.id));
    expect(rest.every((p) => statTotal(evolveCard(p, german.standard!, maxLevel)) <= fifth)).toBe(true);
  });

  it('ties on ATA + CON + DEF go to the higher rating', () => {
    const tied = (rating: number, id: string): Player => ({ ...eligible[0], id, rating, att: 80, ctl: 80, def: 80 });
    const order = topEvolved(german, [tied(72, 'low'), tied(78, 'high')], byId).map((t) => t.base.id);
    expect(order).toEqual(['high', 'low']);
  });

  it('an elite evo has a single possible card: its final stage', () => {
    const stages = eliteStages(elite.elite!, byId);
    const only = topEvolved(elite, stages.slice(0, 1), byId);
    expect(only).toHaveLength(1);
    expect(only[0].base).toBe(stages[0]);
    expect(only[0].evolved).toBe(stages[stages.length - 1]);
  });

  it('a card picked in the table goes first, marked by position, without repeating it; the list is not mutated', () => {
    const before = top.map((t) => t.base.id);
    const third = top[2];
    expect(withPicked(top, third).map((t) => t.base.id)).toEqual([third.base.id, before[0], before[1], before[3], before[4]]);
    const outsider = { base: eligible[eligible.length - 1], evolved: eligible[eligible.length - 1] };
    const mixed = withPicked(top, outsider);
    expect(mixed).toHaveLength(TOP_EVOLVED);
    expect(mixed.map((t) => t.base.id)).toEqual([outsider.base.id, ...before.slice(0, 4)]);
    expect(withPicked(top, null)).toBe(top);
    expect(top.map((t) => t.base.id)).toEqual(before);
  });
});

describe('evo top 5 by criterion (general, attack, control, defense)', () => {
  const eligible = eligibleCards(players, german.standard!);
  const maxLevel = german.points.length;

  it.each(['att', 'ctl', 'def'] as const)('%s: the 5 highest in that stat, ties by ATA + CON + DEF, then rating', (metric: EvoMetric) => {
    const top = topEvolved(german, eligible, byId, TOP_EVOLVED, metric);
    expect(top).toHaveLength(TOP_EVOLVED);
    const values = top.map((t) => metricValue(t.evolved, metric));
    expect(values).toEqual([...values].sort((a, b) => b - a));
    const fifth = values[TOP_EVOLVED - 1];
    const rest = eligible.filter((p) => !top.some((t) => t.base.id === p.id));
    expect(rest.every((p) => metricValue(evolveCard(p, german.standard!, maxLevel), metric) <= fifth)).toBe(true);
    for (let i = 1; i < top.length; i++) {
      if (values[i] === values[i - 1]) expect(statTotal(top[i - 1].evolved)).toBeGreaterThanOrEqual(statTotal(top[i].evolved));
    }
  });

  it('general is the default and equals ATA + CON + DEF', () => {
    const general = topEvolved(german, eligible, byId, TOP_EVOLVED, 'general').map((t) => t.base.id);
    expect(general).toEqual(topEvolved(german, eligible, byId).map((t) => t.base.id));
  });

  it('ties in the chosen stat go to the higher total, then to the higher rating', () => {
    const mk = (id: string, rating: number, ctl: number): Player => ({ ...eligible[0], id, rating, att: 80, ctl, def: 80 });
    const cards = [mk('lowTotal', 70, 70), mk('highTotal', 70, 90), mk('highRating', 75, 90)];
    const order = topEvolved(german, cards, byId, TOP_EVOLVED, 'att').map((t) => t.base.id);
    expect(order).toEqual(['highRating', 'highTotal', 'lowTotal']);
  });
});

describe('OP Focus: the best sum of any two duel stats', () => {
  const eligible = eligibleCards(players, german.standard!);
  const maxLevel = german.points.length;
  const stats = (id: string, att: number, ctl: number, def: number, rating = 80): Player => ({ ...eligible[0], id, rating, att, ctl, def });

  it('bestPair picks the highest of ATA+CON, ATA+DEF and CON+DEF, and names it', () => {
    expect(bestPair(stats('a', 90, 80, 70))).toMatchObject({ sum: 170, label: 'ATA+CON' });
    expect(bestPair(stats('b', 90, 60, 82))).toMatchObject({ sum: 172, label: 'ATA+DEF' });
    expect(bestPair(stats('c', 50, 85, 88))).toMatchObject({ sum: 173, label: 'CON+DEF' });
    expect(metricValue(stats('c', 50, 85, 88), 'op')).toBe(173);
  });

  it('ranks by the best pair, ties by ATA + CON + DEF, then rating', () => {
    const cards = [
      stats('pairOnly', 90, 90, 10), // 180
      stats('balanced', 70, 70, 70), // 140
      stats('tieHighTotal', 90, 80, 60, 70), // 170, total 230
      stats('tieLowTotal', 85, 85, 20, 70), // 170, total 190
      stats('tieRating', 90, 80, 60, 75), // 170, total 230, better rating
    ];
    const order = topEvolved(german, cards, byId, TOP_EVOLVED, 'op').map((t) => t.base.id);
    expect(order[0]).toBe('pairOnly');
    expect(order.slice(1, 4)).toEqual(['tieRating', 'tieHighTotal', 'tieLowTotal']);
    expect(order[4]).toBe('balanced');
  });

  it('on real cards the top 5 are the highest best-pair sums at the last level', () => {
    const top = topEvolved(german, eligible, byId, TOP_EVOLVED, 'op');
    const sums = top.map((t) => bestPair(t.evolved).sum);
    expect(sums).toEqual([...sums].sort((a, b) => b - a));
    const rest = eligible.filter((p) => !top.some((t) => t.base.id === p.id));
    expect(rest.every((p) => bestPair(evolveCard(p, german.standard!, maxLevel)).sum <= sums[TOP_EVOLVED - 1])).toBe(true);
  });
});
