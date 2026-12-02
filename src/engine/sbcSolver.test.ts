import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc, SbcData } from '../data/types';
import { evaluateSbc } from './sbcConditions';
import { cardCost, cardFilter, deficit, scoreSquad, squadSize } from './sbcModel';
import { solveSbc } from './sbcSolver';

const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations = load<Formation[]>('formations.json');
const sbcData = load<SbcData>('sbcs.json');
const allSbcs: Sbc[] = [...sbcData.groups.flatMap((g) => g.sbcs), ...sbcData.standalone];
const sbcById = (id: number) => allSbcs.find((s) => s.id === id)!;

const base = players.find((p) => p.tradable && p.color === 'rare_gold')!;
const card = (over: Partial<Player>): Player => ({ ...base, ...over });
const sbc = (over: Partial<Sbc>): Sbc => ({
  id: 1, name: 't', desc: '', badge: '', formation: '4-3-3', category: null, difficulty: null, numAvailable: 1,
  conditions: [], rewards: [], ...over,
});

// vitest >= 5 enforces timeouts on synchronous tests (older versions never did): limits are ~3x the time measured on the dev machine (2026-12).
const OPTION_POOLS_TIMEOUT_MS = 220_000; // measured ~70 s

describe('SBC model', () => {
  it('squad size comes from the players condition, the description, or defaults to 11', () => {
    expect(squadSize(sbc({ conditions: [{ type: 'players', op: 'exactly', value: 1 }] }))).toBe(1);
    expect(squadSize(sbc({ desc: 'Exchange 5 duplicate cards to earn an Improved Pick.' }))).toBe(5);
    expect(squadSize(sbc({ conditions: [{ type: 'club', op: 'exactly', attr: '64', value: 11 }] }))).toBe(11);
  });

  it('card filter only applies conditions that every card must meet', () => {
    const f = cardFilter([{ type: 'nation', op: 'exactly', attr: '18', value: 11 }, { type: 'icons_and_heroes', op: 'max', value: 0 }], 11);
    expect(f(card({ nationId: 18 }))).toBe(true);
    expect(f(card({ nationId: 21 }))).toBe(false);
    expect(f(card({ nationId: 18, leagueId: 2118 }))).toBe(false); // icon
    const loose = cardFilter([{ type: 'nation', op: 'min', attr: '18', value: 1 }], 11);
    expect(loose(card({ nationId: 21 }))).toBe(true);
  });

  it('deficit per operator', () => {
    expect(deficit('min', 79, 81)).toBe(2);
    expect(deficit('min', 83, 81)).toBe(0);
    expect(deficit('max', 3, 1)).toBe(2);
    expect(deficit('exactly', 10, 11)).toBe(1);
  });

  it('card cost is convex in the rating, and special cards cost more, with a much steeper slope', () => {
    const c = (rating: number, color = 'rare_gold') => cardCost(card({ rating, color }));
    expect(c(60)).toBeLessThan(c(61));
    expect(c(88) - c(84)).toBeGreaterThan(c(84) - c(80)); // convex
    expect(c(88)).toBeGreaterThan(2 * c(80)); // a 88 costs clearly more than two 80s
    expect(c(80, 'totw_gold')).toBeGreaterThan(c(80));
    expect(c(94, 'totw_gold') - c(84, 'totw_gold')).toBeGreaterThan(3 * (c(94) - c(84))); // steeper than plain cards
    expect(c(94, 'totw_gold')).toBeGreaterThan(2 * c(84, 'totw_gold'));
  });

  it('scores a squad: zero penalty when every condition is met, gaps otherwise', () => {
    const f = formations.find((x) => x.name === '4-3-3')!;
    const conds = [{ type: 'players', op: 'exactly', value: 11 }, { type: 'rating', op: 'min', value: 99 }];
    const squad = f.slots.map((_, i) => card({ id: `x${i}`, baseId: i, rating: 80 }));
    const s = scoreSquad(conds, f.slots, squad);
    expect(s.penalty).toBeGreaterThan(0);
    expect(s.gaps.map((g) => g.cond.type)).toEqual(['rating']);
    expect(scoreSquad(conds.slice(0, 1), f.slots, squad).penalty).toBe(0);
  });
});

function expectValid(s: Sbc, iterations = 12_000) {
  const res = solveSbc(players, formations, s, { iterations });
  expect(res.solutions.length).toBeGreaterThan(0);
  for (const sol of res.solutions) {
    expect(evaluateSbc(s.conditions, res.slots, sol.players).ok).toBe(true);
    expect(new Set(sol.players.map((p) => p.baseId)).size).toBe(sol.players.length);
    expect(sol.players.every((p) => p.tradable)).toBe(true);
  }
  // Options: "gold" (or "both") first, then "low", then alternatives.
  const kinds = res.solutions.map((x) => x.kind);
  expect(['gold', 'both']).toContain(kinds[0]);
  expect(kinds.slice(1).every((k) => k === 'low' || k === 'alt')).toBe(true);
  return res;
}

describe('SBC solver (real data)', () => {
  it('exchange of one card: the cheapest cards of the requested type', () => {
    const res = expectValid(sbcById(10022)); // TOTW Exchange
    expect(res.solutions).toHaveLength(3);
    expect(res.solutions.every((s) => s.players.length === 1 && s.players[0].color === 'totw_gold')).toBe(true);
  });

  it('club x11 with chemistry 30 (Lens)', () => { expectValid(sbcById(10121)); }, 60_000);
  it('nation x11, rating 82, chemistry 30 (France)', () => { expectValid(sbcById(10120)); }, 60_000);
  it('hybrid: leagues/nations minimums, rating 81, chemistry 25', () => { expectValid(sbcById(10020)); }, 60_000);
  it('11 different clubs of one league with chemistry 33 (Premier League)', () => { expectValid(sbcById(10205)); }, 60_000);

  it('reports an impossible SBC instead of an invalid squad', () => {
    const impossible = sbc({ conditions: [{ type: 'nation', op: 'exactly', attr: '37', value: 11 }, { type: 'rating', op: 'min', value: 95 }] });
    const res = solveSbc(players, formations, impossible, { iterations: 3000 });
    expect(res.solutions).toHaveLength(0);
    expect(res.message).toMatch(/No se encontró/);
    expect(res.unmet.some((g) => g.cond.type === 'rating')).toBe(true);
    const tooFew = solveSbc(players, formations, sbc({ conditions: [{ type: 'club', op: 'exactly', attr: '-5', value: 11 }] }));
    expect(tooFew.message).toMatch(/Solo existen 0 jugadores/);
  }, 60_000);

  it('small squads with team conditions use the full search (rating, specials, distinct nations)', () => {
    expectValid(sbc({ conditions: [{ type: 'players', op: 'exactly', value: 3 }, { type: 'rating', op: 'min', value: 85 }] }), 4000);
    expectValid(sbc({ conditions: [{ type: 'players', op: 'exactly', value: 2 }, { type: 'special_cards', op: 'min', value: 1 }] }), 4000);
    expectValid(sbc({ conditions: [{ type: 'players', op: 'exactly', value: 4 }, { type: 'nations', op: 'min', value: 4 }] }), 4000);
  }, 60_000);

  it('counts distinct players, not cards, before searching', () => {
    const fakes = Array.from({ length: 12 }, (_, i) => card({ id: `dup${i}`, baseId: 900000 + (i % 6), clubId: -77 }));
    const res = solveSbc([...players, ...fakes], formations, sbc({ conditions: [{ type: 'club', op: 'exactly', attr: '-77', value: 11 }] }));
    expect(res.solutions).toHaveLength(0);
    expect(res.message).toMatch(/Solo existen 6 jugadores/);
  });
});

const rateSbc = (rating: number, extra: Sbc['conditions'] = []) =>
  sbc({ conditions: [{ type: 'players', op: 'exactly', value: 11 }, { type: 'rating', op: 'min', value: rating }, ...extra] });

describe('option pools', () => {
  it('uses bronze / silver when the SBC needs low ratings, and keeps colour conditions', () => {
    const res = expectValid(rateSbc(70, [{ type: 'color', op: 'min', value: 2, attr: 'rare_bronze' }]), 12_000);
    for (const s of res.solutions) {
      expect(s.players.filter((p) => p.color === 'rare_bronze').length).toBeGreaterThanOrEqual(2);
      expect(s.players.some((p) => p.rating >= 89)).toBe(false);
    }
  }, OPTION_POOLS_TIMEOUT_MS);

  it('free exchanges: option 1 and 2 coincide, then disjoint alternatives', () => {
    const res = expectValid(sbcById(10022));
    expect(res.solutions.map((s) => s.kind)).toEqual(['both', 'alt', 'alt']);
  });
});

describe('hard SBCs (chemistry 33 puzzles, specific players, untradable card types)', () => {
  const cond = (type: string, op: 'min' | 'max' | 'exactly', value: number, attr?: string) => ({ type, op, value, ...(attr ? { attr } : {}) });

  it("Kane's Hybrid: England + Bayern + Spurs, 2 specials, 5 leagues, 5 nations, rating 85 and chemistry 33", () => {
    const hybrid = sbc({
      formation: '4-2-3-1',
      conditions: [
        cond('nation', 'min', 1, '14'), cond('club', 'min', 1, '21'), cond('club', 'min', 1, '18'), cond('special_cards', 'min', 2),
        cond('icons_and_heroes', 'max', 1), cond('leagues', 'min', 5), cond('nations', 'min', 5), cond('rating', 'min', 85),
        cond('chemistry', 'exactly', 33), cond('players', 'exactly', 11),
      ],
    });
    const res = solveSbc(players, formations, hybrid);
    expect(res.solutions.length).toBeGreaterThan(0);
    for (const s of res.solutions) expect(evaluateSbc(hybrid.conditions, res.slots, s.players).ok).toBe(true);
  }, 120_000);

  it('a "player" condition (Name,baseId) counts any card of that real player', () => {
    const kane = players.find((p) => p.name === 'Kane' && p.tradable && p.rating >= 85)!;
    const res = evaluateSbc([cond('player', 'min', 1, `Kane,${kane.baseId}`)], ['ST'], [kane]);
    expect(res.ok).toBe(true);
    expect(res.results[0].supported).toBe(true);
    expect(evaluateSbc([cond('player', 'min', 1, `Kane,${kane.baseId}`)], ['ST'], [base]).ok).toBe(false);
  });

  it('untradable cards are used only when the SBC asks for their card type (World POTM Nominee style)', () => {
    const picks = players.filter((p) => p.tradable && p.rating >= 88).slice(0, 3);
    const special = picks.map((p, i) => ({ ...p, id: `nominee${i}`, color: 'test_nominee', tradable: false }));
    const nominee = sbc({
      conditions: [
        ...special.map((p) => cond('player', 'min', 1, `${p.name},${p.baseId}`)),
        cond('color', 'exactly', 3, 'test_nominee'), cond('players', 'exactly', 3),
      ],
    });
    const res = solveSbc([...players, ...special], formations, nominee);
    expect(res.solutions.length).toBeGreaterThan(0);
    expect(res.solutions[0].players.map((p) => p.id).sort()).toEqual(special.map((p) => p.id).sort());
    // Without the card-type condition, untradable cards stay out.
    const plain = sbc({ conditions: [cond('color', 'min', 0, 'test_nominee'), cond('players', 'exactly', 3)] });
    expect(solveSbc([...players, ...special], formations, plain).solutions.flatMap((s) => s.players).some((p) => !p.tradable)).toBe(false);
  }, 30_000); // two full solves over the whole card list: ~4-8 s depending on how busy the PC is
});
