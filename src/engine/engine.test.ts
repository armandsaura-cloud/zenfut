import { describe, expect, it } from 'vitest';
import type { Player } from '../data/types';
import { computeChemistry, specialMultiplier, stepPoints } from './chemistry';
import { evaluateSbc } from './sbcConditions';
import { teamRating, teamRatingExact } from './teamRating';

let seq = 0;
/** Synthetic card: defaults give a unique nation/club/league so nothing links unless set. */
function card(patch: Partial<Player> = {}): Player {
  seq += 1;
  return {
    id: `t${seq}`, name: `P${seq}`, rating: 80, pos: 'CM', alt: [], color: 'rare_gold',
    nationId: 1000 + seq, leagueId: 5000 + seq, clubId: 9000 + seq,
    PAC: 70, SHO: 70, PAS: 70, DRI: 70, DEF: 70, PHY: 70, att: 70, ctl: 70, def: 70,
    baseId: seq, itemId: seq, totw: -1, packable: 0, tradable: true, inTokens: true, inPicks: true,
    specialChem: '', date: 0, face: `n${seq}`, cardBg: 'rare_gold', flags: 0, ...patch,
  };
}
const CM11 = Array<string>(11).fill('CM');
const squadOf = (n: number, patch: Partial<Player> | ((i: number) => Partial<Player>)) =>
  Array.from({ length: n }, (_, i) => card(typeof patch === 'function' ? patch(i) : patch));

describe('thresholds', () => {
  it('nation 2/5/8, club 2/4/7, league 3/5/8', () => {
    expect([1, 2, 4, 5, 7, 8].map((c) => stepPoints(c, [2, 5, 8]))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([1, 2, 3, 4, 6, 7].map((c) => stepPoints(c, [2, 4, 7]))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([2, 3, 4, 5, 7, 8].map((c) => stepPoints(c, [3, 5, 8]))).toEqual([0, 1, 1, 2, 2, 3]);
  });
});

describe('chemistry', () => {
  it('11 players of one league (all different nations/clubs) = 33', () => {
    const r = computeChemistry(CM11, squadOf(11, { leagueId: 13 }));
    expect(r.total).toBe(33);
    expect(r.players.every((p) => p.leaguePts === 3 && p.chem === 3)).toBe(true);
  });

  it('11 players of one nation = 33', () => {
    expect(computeChemistry(CM11, squadOf(11, { nationId: 54 })).total).toBe(33);
  });

  it('mixed links add up and cap at 3 per player', () => {
    // 3 same league (+1) and 2 of them same nation (+1) and same club (+1) -> those two get 3
    const sq = [
      card({ leagueId: 1, nationId: 7, clubId: 70 }), card({ leagueId: 1, nationId: 7, clubId: 70 }),
      card({ leagueId: 1 }), ...squadOf(8, {}),
    ];
    const r = computeChemistry(CM11, sq);
    expect(r.players.slice(0, 3).map((p) => p.chem)).toEqual([3, 3, 1]);
    expect(r.total).toBe(7);
  });

  it('out-of-position player gets 0 and does not count for others', () => {
    const sq = squadOf(3, { leagueId: 2 });
    sq[0] = { ...sq[0], pos: 'GK' }; // slot is CM -> out of position
    const r = computeChemistry(CM11.slice(0, 3), sq);
    expect(r.players[0]).toMatchObject({ chem: 0, reason: 'out-of-position' });
    expect(r.leagueCounts.get(2)).toBe(2); // only 2 counting -> below the 3-player threshold
    expect(r.players[1].chem).toBe(0);
  });

  it('alternative positions are valid', () => {
    const sq = squadOf(3, { leagueId: 3, pos: 'ST', alt: ['CM'] });
    expect(computeChemistry(CM11.slice(0, 3), sq).total).toBe(3);
  });

  it('icons always have 3, add +1 to own nation and +1 to every present league, nothing to club', () => {
    const icon = card({ leagueId: 2118, clubId: 112658, nationId: 54, color: 'icon' });
    const sevenLeague = squadOf(7, { leagueId: 13 });
    const oneBrazil = card({ nationId: 54 });
    const sq = [icon, ...sevenLeague, oneBrazil, ...squadOf(2, {})];
    const r = computeChemistry(CM11, sq);
    expect(r.players[0]).toMatchObject({ chem: 3, reason: 'icon' });
    expect(r.leagueCounts.get(13)).toBe(8); // 7 + icon
    expect(r.players.slice(1, 8).every((p) => p.leaguePts === 3)).toBe(true);
    expect(r.nationCounts.get(54)).toBe(2); // brazilian + icon -> +1 nation
    expect(r.players[8].nationPts).toBe(1);
    expect(r.leagueCounts.has(2118)).toBe(false);
    expect(r.clubCounts.has(112658)).toBe(false);
  });

  it('heroes always have 3, add +1 to own nation and league, nothing to club', () => {
    const hero = card({ clubId: 114605, leagueId: 13, nationId: 14, color: 'hero' });
    const sq = [hero, ...squadOf(4, { leagueId: 13 }), ...squadOf(6, {})];
    const r = computeChemistry(CM11, sq);
    expect(r.players[0]).toMatchObject({ chem: 3, reason: 'hero' });
    expect(r.leagueCounts.get(13)).toBe(5);
    expect(r.players[1].leaguePts).toBe(2);
    expect(r.clubCounts.has(114605)).toBe(false);
  });

  it('league2 special chem counts double for league only', () => {
    const sf = card({ specialChem: 'league2', leagueId: 31, color: 'squad_foundations' });
    expect(specialMultiplier(sf, 'league')).toBe(2);
    expect(specialMultiplier(sf, 'nation')).toBe(1);
    const sq = [sf, card({ leagueId: 31 }), ...squadOf(9, {})];
    const r = computeChemistry(CM11, sq);
    expect(r.leagueCounts.get(31)).toBe(3);
    expect(r.players[1].leaguePts).toBe(1);
  });

  it('empty slots give 0 and team chem is capped at 33', () => {
    const r = computeChemistry(CM11, [...squadOf(10, { leagueId: 4 }), null]);
    expect(r.players[10]).toMatchObject({ chem: 0, reason: 'empty' });
    expect(r.total).toBe(30);
  });
});

describe('team rating (FUT formula, game float maths)', () => {
  it('5x84 + 6x80 = 82 (simple average would be 81)', () => {
    expect(teamRating([84, 84, 84, 84, 84, 80, 80, 80, 80, 80, 80])).toBe(82);
  });
  it('uniform squad keeps its rating', () => {
    expect(teamRating(Array(11).fill(80))).toBe(80);
  });
  it('one 90 among ten 80s = 81', () => {
    expect(teamRatingExact([90, ...Array(10).fill(80)])).toBeCloseTo(81.73, 2);
    expect(teamRating([90, ...Array(10).fill(80)])).toBe(81);
  });
  it('empty squad is 0', () => {
    expect(teamRating([])).toBe(0);
  });
});

describe('SBC conditions', () => {
  const sq = [
    ...squadOf(11, (i) => ({ nationId: 18, leagueId: 16, rating: i < 5 ? 84 : 80, color: i < 2 ? 'totw_gold' : 'rare_gold' })),
  ];
  it('evaluates the France-style SBC (nation exactly 11, rating min 82, chem min 30)', () => {
    const ev = evaluateSbc([
      { type: 'nation', op: 'exactly', attr: '18', value: 11 },
      { type: 'rating', op: 'min', value: 82 },
      { type: 'chemistry', op: 'min', value: 30 },
      { type: 'players', op: 'exactly', value: 11 },
      { type: 'special_cards', op: 'min', value: 2 },
    ], CM11, sq);
    expect(ev.rating).toBe(82);
    expect(ev.chemistry).toBe(33);
    expect(ev.ok).toBe(true);
  });
  it('distinct counts and failures are reported', () => {
    const ev = evaluateSbc([
      { type: 'nations', op: 'min', value: 2 },
      { type: 'colors', op: 'min', value: 2 },
      { type: 'icons_and_heroes', op: 'max', value: 0 },
      { type: 'unknown_type', op: 'min', value: 1 },
    ], CM11, sq);
    expect(ev.results.map((r) => [r.value, r.ok, r.supported])).toEqual([
      [1, false, true], [2, true, true], [0, true, true], [0, false, false],
    ]);
    expect(ev.ok).toBe(false);
  });
});
