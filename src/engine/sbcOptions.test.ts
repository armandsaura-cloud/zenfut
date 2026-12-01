import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc, SbcData } from '../data/types';
import { evaluateSbc, isSpecialCard } from './sbcConditions';
import { cardTier, requiredSpecials, stagesFor, type OptionOrder, type PlainTier } from './sbcPools';
import { solveSbc, type SbcSolution, type SbcSolveResult } from './sbcSolver';

/** The three options on real SBCs: pools in the user's order, specials only as asked, no card shared by option 3. */
const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations = load<Formation[]>('formations.json');
const sbcData = load<SbcData>('sbcs.json');
const allSbcs: Sbc[] = [...sbcData.groups.flatMap((g) => g.sbcs), ...sbcData.standalone];
const byId = (id: number) => allSbcs.find((s) => s.id === id)!;
const ITERATIONS = 12_000;

const specialsOf = (s: SbcSolution) => s.players.filter(isSpecialCard).length;
const plainTiers = (s: SbcSolution) => new Set(s.players.map(cardTier).filter((t): t is PlainTier => t !== 'special'));
/** True when every plain card of the squad belongs to one single pool of the option's order. */
const withinOnePool = (s: SbcSolution, order: OptionOrder) => stagesFor(order).some((stage) => [...plainTiers(s)].every((t) => stage.has(t)));
const option = (res: SbcSolveResult, ...kinds: string[]) => res.solutions.find((s) => kinds.includes(s.kind))!;
const baseIds = (s: SbcSolution) => new Set(s.players.map((p) => p.baseId));

function check(sbc: Sbc, res: SbcSolveResult) {
  expect(res.solutions.length).toBeGreaterThan(0);
  const needed = requiredSpecials(sbc.conditions);
  for (const sol of res.solutions) {
    expect(evaluateSbc(sbc.conditions, res.slots, sol.players).ok).toBe(true);
    // Never more specials than the SBC asks for (none when it asks for none).
    expect(specialsOf(sol)).toBeLessThanOrEqual(needed);
    // Regression: bronzes are never mixed with the hardest cards (gold 89+, specials) of a squad.
    const tiers = plainTiers(sol);
    if (tiers.has('bronze')) expect(tiers.has('goldHigh') || (needed === 0 && specialsOf(sol) > 0)).toBe(false);
  }
  return res;
}

describe('option pools on real SBCs', () => {
  it('Hybrid (rating 81, chemistry 25): option 1 only gold 75-88, option 2 the lowest pool, no specials, option 3 shares nothing', () => {
    const sbc = byId(10020);
    const res = check(sbc, solveSbc(players, formations, sbc, { iterations: ITERATIONS }));
    const gold = option(res, 'gold', 'both');
    expect([...plainTiers(gold)]).toEqual(['goldLow']);
    expect(specialsOf(gold)).toBe(0);
    const low = option(res, 'low', 'both');
    expect(withinOnePool(low, 'low')).toBe(true);
    expect(low.rating).toBeLessThanOrEqual(gold.rating);
    const alt = option(res, 'alt');
    for (const other of [gold, low]) for (const id of baseIds(other)) expect(baseIds(alt).has(id)).toBe(false);
    expect(alt.reused).toBe(0);
    expect(withinOnePool(alt, 'gold')).toBe(true);
  }, 240_000);

  it.each([10103, 10122])('SBC %i (rating 81, chemistry 30+): pools respected, zero specials', (id) => {
    const sbc = byId(id);
    const res = check(sbc, solveSbc(players, formations, sbc, { iterations: ITERATIONS }));
    for (const s of res.solutions) expect(specialsOf(s)).toBe(0);
    const gold = option(res, 'gold', 'both');
    expect(withinOnePool(gold, 'gold')).toBe(true);
    expect(withinOnePool(option(res, 'low', 'both'), 'low')).toBe(true);
  }, 240_000);

  it('an SBC that asks for 1 special card gets exactly 1 in every option', () => {
    const sbc = byId(10082); // Bundesliga, min 1 special
    const res = check(sbc, solveSbc(players, formations, sbc, { iterations: ITERATIONS }));
    for (const s of res.solutions) expect(specialsOf(s)).toBe(1);
  }, 240_000);

  it('an SBC that asks for 2 special cards gets exactly 2 in every option', () => {
    const sbc = byId(10164); // Serie A, min 2 specials
    const res = check(sbc, solveSbc(players, formations, sbc, { iterations: ITERATIONS }));
    for (const s of res.solutions) expect(specialsOf(s)).toBe(2);
  }, 240_000);

  it('low team rating (70): option 1 uses only gold 75-88, option 2 only bronze / silver', () => {
    const sbc: Sbc = {
      id: 1, name: 't', desc: '', badge: '', formation: '4-3-3', category: null, difficulty: null, numAvailable: 1, rewards: [],
      conditions: [{ type: 'players', op: 'exactly', value: 11 }, { type: 'rating', op: 'min', value: 70 }],
    };
    const res = check(sbc, solveSbc(players, formations, sbc, { iterations: ITERATIONS }));
    expect([...plainTiers(option(res, 'gold', 'both'))]).toEqual(['goldLow']);
    const low = option(res, 'low');
    expect(low.players.every((p) => ['bronze', 'silver'].includes(cardTier(p)))).toBe(true);
    expect(low.rating).toBeGreaterThanOrEqual(70);
  }, 240_000);
});

describe('balanced squads: special cards as low as possible', () => {
  const cond = (type: string, op: 'min' | 'max' | 'exactly', value: number, attr?: string) => ({ type, op, value, ...(attr ? { attr } : {}) });
  const konsa: Sbc = {
    id: 99, name: "Konsa's Hybrid", desc: '', badge: '', formation: '4-2-3-1', category: null, difficulty: null, numAvailable: 1, rewards: [],
    conditions: [
      cond('rating', 'min', 85), cond('chemistry', 'exactly', 33), cond('special_cards', 'min', 2), cond('icons_and_heroes', 'max', 1),
      cond('club', 'min', 1, '1'), cond('club', 'min', 1, '2'), cond('leagues', 'min', 5), cond('nations', 'min', 5), cond('players', 'exactly', 11),
    ],
  };

  it("Konsa's Hybrid: the 2 specials of every option have a low rating and nobody is a 90+ peak", () => {
    const res = solveSbc(players, formations, konsa);
    expect(res.solutions.length).toBeGreaterThan(0);
    for (const s of res.solutions) {
      expect(evaluateSbc(konsa.conditions, res.slots, s.players).ok).toBe(true);
      const specials = s.players.filter(isSpecialCard);
      expect(specials).toHaveLength(2);
      expect(Math.max(...specials.map((p) => p.rating))).toBeLessThanOrEqual(87);
      // Mode A (the SBC asks for a team rating): every card lies around it.
      expect(Math.max(...s.players.map((p) => p.rating))).toBeLessThanOrEqual(89);
      expect(Math.min(...s.players.map((p) => p.rating))).toBeGreaterThanOrEqual(79);
    }
  }, 300_000);

  it.each([10082, 10164, 10202, 100026])('SBC %i: no special card can be swapped for a lower special and still complete the SBC', (id) => {
    const sbc = byId(id);
    const res = solveSbc(players, formations, sbc, { iterations: ITERATIONS });
    const lowSpecials = players.filter((p) => p.tradable && isSpecialCard(p));
    for (const sol of res.solutions) {
      sol.players.forEach((card, i) => {
        if (!isSpecialCard(card)) return;
        const better = lowSpecials.find((c) => {
          if (c.rating >= card.rating - 2 || sol.players.some((q) => q.baseId === c.baseId)) return false;
          const squad = sol.players.map((q, j) => (j === i ? c : q));
          return evaluateSbc(sbc.conditions, res.slots, squad).ok;
        });
        expect(better, `${card.name} ${card.rating} could be ${better?.name} ${better?.rating}`).toBeUndefined();
      });
    }
  }, 600_000);
});

describe('two modes: with and without a team-rating condition', () => {
  it('A: rating 81 SBC (Hybrid): every card of every option lies around 81', () => {
    const sbc = byId(10020);
    const res = solveSbc(players, formations, sbc, { iterations: ITERATIONS });
    expect(res.solutions.length).toBeGreaterThan(0);
    for (const s of res.solutions) {
      expect(Math.max(...s.players.map((p) => p.rating))).toBeLessThanOrEqual(87);
      expect(Math.min(...s.players.map((p) => p.rating))).toBeGreaterThanOrEqual(75);
    }
  }, 240_000);

  it('B: no rating condition (12-13 Champions League): option 1 only gold 75-88, option 2 only bronze / silver, no specials', () => {
    const sbc = byId(10083);
    expect(sbc.conditions.some((c) => c.type === 'rating')).toBe(false);
    const res = solveSbc(players, formations, sbc, { iterations: ITERATIONS });
    expect(res.solutions.length).toBeGreaterThan(0);
    const gold = option(res, 'gold', 'both');
    expect([...plainTiers(gold)]).toEqual(['goldLow']);
    const low = option(res, 'low', 'both');
    if (low.kind === 'low') expect(low.players.every((p) => p.rating <= 74)).toBe(true);
    for (const s of res.solutions) expect(specialsOf(s)).toBe(0);
    const alt = option(res, 'alt');
    for (const other of [gold, low]) for (const id of baseIds(other)) expect(baseIds(alt).has(id)).toBe(false);
  }, 240_000);
});
