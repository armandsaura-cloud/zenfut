import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry } from './chemistry';
import {
  boostFor, duel, finalDuel, makeRng, meetsTeamBonus, myClubPeak, myClubScore, MYCLUB_DUELS, playOut, simRoles, simStatWeights, simulateMyClub, simulateSim,
  SIM_POSSESSIONS, teamBoost, teamCount, toFatalCards, winStats, type FatalCard, type TeamBonus,
} from './fatal';
import { distinctCount, isSpecialCard } from './sbcConditions';
import { bestForSlot, buildPool, generate, placeLocked, sampleOpponents } from './optimizer';
import type { FatalData } from '../data/types';

const dataDir = resolve(__dirname, '../../data');
const raw = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations: Formation[] = JSON.parse(readFileSync(resolve(dataDir, 'formations.json'), 'utf-8'));
const fatalData: FatalData = JSON.parse(readFileSync(resolve(dataDir, 'fatal.json'), 'utf-8'));

const fc = (id: string, att: number, ctl: number, def: number, roles: FatalCard['roles'] = ['ctl']): FatalCard =>
  ({ id, att, ctl, def, total: att + ctl + def, finalSum: att + ctl + def, roles, worth: Math.max(att, ctl, def) * 1000 + att + ctl + def });
const team = (base: number, roles?: FatalCard['roles']) =>
  Array.from({ length: 11 }, (_, i) => fc(`${base}-${i}`, base, base, base, roles ?? ([['att'], ['ctl'], ['def']] as const)[i % 3]));

// vitest >= 5 enforces timeouts on synchronous tests (older versions never did): limits are ~3x the time measured on the dev machine (2026-12).
const DETERMINISM_TIMEOUT_MS = 300_000; // measured ~90 s
const ALL_CAPS_TIMEOUT_MS = 3_000_000; // measured ~992 s (14 plantillas)

describe('duel resolution', () => {
  it('higher value wins; tie goes to TOTAL; equal TOTAL is a draw', () => {
    expect(duel(fc('a', 90, 0, 0), 'att', fc('b', 0, 0, 89), 'def')).toBe(1);
    expect(duel(fc('a', 90, 50, 50), 'att', fc('b', 50, 99, 90), 'def')).toBe(-1); // 90 = 90, TOTAL 190 < 239
    expect(duel(fc('a', 95, 95, 70), 'ctl', fc('b', 95, 95, 70), 'ctl')).toBe(0);
  });
});

describe('card values', () => {
  it('full chemistry adds +2 to every stat and bonuses stack per criterion', () => {
    const f = formations.find((x) => x.name === '4-3-3')!;
    const pool = players.filter((p) => p.leagueId === 13 && p.rating >= 75);
    const used = new Set<number>();
    const squad = f.slots.map((slot) => {
      const p = pool.find((q) => canPlay(q, slot) && !used.has(q.baseId))!;
      used.add(p.baseId);
      return p;
    });
    expect(computeChemistry(f.slots, squad).total).toBe(33);
    const cards = toFatalCards(f.slots, squad, [{ kind: 'league', id: 13, att: 3, ctl: 0, def: 1 }]);
    expect(cards[0].att).toBe(squad[0].att + 2 + 3);
    expect(cards[0].def).toBe(squad[0].def + 2 + 1);
    // Duel 11 sums ATA + CON + DEF with chemistry on each stat but without bonuses.
    expect(cards[0].finalSum).toBe(squad[0].att + squad[0].ctl + squad[0].def + 3 * 2);
    expect(boostFor(squad[0], [{ kind: 'nation', id: -1, att: 9, ctl: 9, def: 9 }])).toEqual({ att: 0, ctl: 0, def: 0 });
    // A card-type (colour) bonus boosts only cards of that colour.
    expect(boostFor(squad[0], [{ kind: 'color', id: squad[0].color, att: 2, ctl: 0, def: 2 }])).toEqual({ att: 2, ctl: 0, def: 2 });
    expect(boostFor(squad[0], [{ kind: 'color', id: 'other_colour', att: 9, ctl: 9, def: 9 }])).toEqual({ att: 0, ctl: 0, def: 0 });
  });
});

describe('team bonuses: how many card types / nations / leagues / clubs the squad has', () => {
  const f = formations.find((x) => x.name === '4-3-3')!;
  // 6 Rare Gold + 5 TOTW, 2 nations, 1 league, 11 clubs.
  const squad = players.filter((p) => p.leagueId === 13 && p.rating >= 75).slice(0, 11).map((p, i) => ({
    ...p, color: i < 6 ? 'rare_gold' : 'totw_gold', nationId: i < 8 ? 14 : 18, leagueId: 13, clubId: 1000 + i,
  }));
  const bonus = (over: Partial<TeamBonus>): TeamBonus =>
    ({ kind: 'colors', op: 'min', value: 1, att: 0, ctl: 0, def: 0, ...over });

  it('min N means N or more and max N means N or fewer, as the game shows them ("N+" / "Max N")', () => {
    expect(meetsTeamBonus(squad, bonus({ kind: 'colors', op: 'min', value: 2 }))).toBe(true);
    expect(meetsTeamBonus(squad, bonus({ kind: 'colors', op: 'min', value: 3 }))).toBe(false);
    expect(meetsTeamBonus(squad, bonus({ kind: 'colors', op: 'max', value: 2 }))).toBe(true);
    expect(meetsTeamBonus(squad, bonus({ kind: 'colors', op: 'max', value: 1 }))).toBe(false);
    expect(meetsTeamBonus(squad, bonus({ kind: 'nations', op: 'max', value: 2 }))).toBe(true);
    expect(meetsTeamBonus(squad, bonus({ kind: 'nations', op: 'min', value: 3 }))).toBe(false);
    expect(meetsTeamBonus(squad, bonus({ kind: 'leagues', op: 'max', value: 1 }))).toBe(true);
    expect(meetsTeamBonus(squad, bonus({ kind: 'clubs', op: 'min', value: 11 }))).toBe(true);
    expect(meetsTeamBonus(squad, bonus({ kind: 'clubs', op: 'max', value: 10 }))).toBe(false);
  });

  it('only the conditions that are met add their stats, to all 11 players; they stack with nation/league/club bonuses', () => {
    const met = bonus({ kind: 'colors', op: 'max', value: 2, att: 5, ctl: 1 });
    const unmet = bonus({ kind: 'leagues', op: 'min', value: 2, def: 4 });
    expect(teamBoost(squad, [met, unmet])).toEqual({ att: 5, ctl: 1, def: 0 });
    const plain = toFatalCards(f.slots, squad, []);
    const boosted = toFatalCards(f.slots, squad, [met, unmet, { kind: 'nation', id: 18, att: 0, ctl: 0, def: 2 }]);
    boosted.forEach((c, i) => {
      expect(c.att - plain[i].att).toBe(5);
      expect(c.ctl - plain[i].ctl).toBe(1);
      expect(c.def - plain[i].def).toBe(squad[i].nationId === 18 ? 2 : 0);
    });
    expect(boostFor(squad[0], [met])).toEqual({ att: 0, ctl: 0, def: 0 });
  });
});

describe('My Club simulator', () => {
  it('uses each card at most once over 10 duels and the stronger team wins', () => {
    const s = simulateMyClub(team(90), team(80), true);
    expect(s.me + s.opp).toBeLessThanOrEqual(10);
    expect(s.me).toBeGreaterThan(s.opp);
  });
  it('identical teams draw every duel (ties on TOTAL) and duel 11 (same sum)', () => {
    expect(simulateMyClub(team(85), team(85), true)).toEqual({ me: 0, opp: 0 });
  });
  it('duel 11: the last card of each side, higher ATA + CON + DEF (chemistry, no bonuses) wins', () => {
    const strong = { ...fc('a', 50, 50, 50), finalSum: 260 };
    const weak = { ...fc('b', 99, 99, 99), finalSum: 250 };
    expect(finalDuel(strong, weak)).toBe(1);
    expect(finalDuel(weak, strong)).toBe(-1);
    expect(finalDuel(strong, { ...weak, finalSum: 260 })).toBe(0);
  });
  it('plays duel 11 only when the score is tied after 10 duels', () => {
    const mine = [{ ...fc('a', 50, 50, 50), finalSum: 260 }];
    const theirs = [{ ...fc('b', 99, 99, 99), finalSum: 250 }];
    expect(playOut(mine, theirs, MYCLUB_DUELS, true, { me: 5, opp: 5 })).toEqual({ me: 6, opp: 5 });
    expect(playOut(mine, theirs, MYCLUB_DUELS, true, { me: 4, opp: 5 })).toEqual({ me: 4, opp: 5 });
    expect(playOut(theirs, mine, MYCLUB_DUELS, false, { me: 3, opp: 3 })).toEqual({ me: 3, opp: 4 });
  });
  it('a match tied after 10 duels is decided by duel 11, whoever starts', () => {
    // Every regular duel is a draw (same stats) and the card left for the end has the higher duel-11 sum.
    const mine = team(85).map((c, i) => (i === 10 ? { ...c, finalSum: 300 } : c));
    expect(simulateMyClub(mine, team(85), true)).toEqual({ me: 1, opp: 0 });
    expect(simulateMyClub(mine, team(85), false)).toEqual({ me: 1, opp: 0 });
    expect(simulateMyClub(team(85), mine, true)).toEqual({ me: 0, opp: 1 });
  });
});

describe('My Club objective: peak stats spread over 3 roles, then global stats', () => {
  const flat = (v: number) => Array.from({ length: 11 }, (_, i) => fc(`f${i}`, v, v, v));

  it('10 of the 11 cards fight, 3/3/4 per role: flat 80s give 800', () => {
    expect(myClubPeak(flat(80))).toBe(800);
  });

  it('the 11th card is ignored: a weak silver filler costs nothing, a strong 11th adds nothing', () => {
    const strong = [...Array.from({ length: 10 }, (_, i) => fc(`s${i}`, 90, 90, 90)), fc('filler', 40, 40, 40)];
    expect(myClubPeak(strong)).toBe(900);
    const withStrong11 = [...Array.from({ length: 10 }, (_, i) => fc(`s${i}`, 80, 80, 80)), fc('big', 99, 99, 99)];
    expect(myClubPeak(withStrong11)).toBe(99 + 9 * 80);
  });

  it('each role needs at least 3 cards: ten pure controllers still have to fill ATA and DEF', () => {
    // 10 cards with ctl 90 but att/def 50: best is 4 CON + 3 ATA + 3 DEF = 4*90 + 6*50
    const cards = [...Array.from({ length: 10 }, (_, i) => fc(`c${i}`, 50, 90, 50)), fc('x', 0, 0, 0)];
    expect(myClubPeak(cards)).toBe(4 * 90 + 6 * 50);
  });

  it('a spread beats a pile: the 3 best control cards count even when their other stats are bad', () => {
    const specialists = [fc('c1', 40, 95, 40), fc('c2', 40, 95, 40), fc('c3', 40, 95, 40)];
    const rest = Array.from({ length: 8 }, (_, i) => fc(`r${i}`, 80, 70, 80));
    const peak = myClubPeak([...specialists, ...rest]);
    expect(peak).toBeGreaterThanOrEqual(3 * 95 + 7 * 80); // 3 CON at 95 + the other 7 cards (3 ATA, 4 DEF) at 80
    const noSpecialists = myClubPeak(Array.from({ length: 11 }, (_, i) => fc(`n${i}`, 80, 70, 80)));
    expect(peak).toBeGreaterThan(noSpecialists);
  });

  it('a tie in the peak is decided by the global stats (all 11 cards)', () => {
    const tens = Array.from({ length: 10 }, (_, i) => fc(`t${i}`, 90, 90, 90));
    const a = [...tens, fc('a11', 40, 40, 40)];
    const b = [...tens, fc('b11', 60, 60, 60)]; // only the 11th card (never fights) improves
    expect(myClubPeak(a)).toBe(myClubPeak(b));
    expect(myClubScore(b)).toBeGreaterThan(myClubScore(a));
    const lower = [...tens.slice(1), fc('l', 89, 89, 89), fc('a11', 40, 40, 40)];
    expect(myClubScore(a)).toBeGreaterThan(myClubScore(lower));
  });
});

describe('Sim simulator', () => {
  it('is reproducible with a seed and favours the stronger lines', () => {
    const a = simulateSim(team(90), team(80), makeRng(1));
    const b = simulateSim(team(90), team(80), makeRng(1));
    expect(a).toEqual(b);
    const stats = winStats('sim', team(92), [team(80), team(81), team(82)], 5, 50);
    expect(stats.win).toBeGreaterThan(0.6);
  });

  // Who can be drawn for each duel, as seen in the game (user).
  const slots352 = formations.find((x) => x.name === '3-5-2')!.slots;
  const slots442 = formations.find((x) => x.name === '4-4-2')!.slots;
  const squadOn = (slots: readonly string[], stat: (slot: string) => [number, number, number]) =>
    slots.map((s, i) => fc(`${s}${i}`, ...stat(s), simRoles(s)));

  it('control: full-backs, CDM, midfielders and wingers; never a centre-back nor the striker', () => {
    expect(simRoles('CB')).toEqual(['def']);
    expect(simRoles('GK')).toEqual(['def']);
    expect(simRoles('ST')).toEqual(['att']);
    for (const s of ['LB', 'RB', 'CDM']) expect([...simRoles(s)].sort()).toEqual(['ctl', 'def']);
    for (const s of ['CM', 'CAM', 'LM', 'RM', 'LW', 'RW']) expect([...simRoles(s)].sort()).toEqual(['att', 'ctl']);
  });

  it('stat weights: control decides every combat, attack and defence half each; a 3-CB formation has no CB in control', () => {
    for (const slots of [slots352, slots442]) {
      const w = simStatWeights(slots);
      const sum = (k: 'att' | 'ctl' | 'def') => w.reduce((t, x) => t + x[k], 0);
      expect(sum('ctl')).toBeCloseTo(1);
      expect(sum('att')).toBeCloseTo(0.5);
      expect(sum('def')).toBeCloseTo(0.5);
    }
    simStatWeights(slots352).forEach((w, i) => { if (slots352[i] === 'CB') expect(w.ctl).toBe(0); });
    expect(simStatWeights(slots442)[slots442.indexOf('LB')].ctl).toBeGreaterThan(0);
  });

  it("a centre-back's control never matters; a full-back's does (he can be drawn for control)", () => {
    // The rival always wins control (72 > 70) unless one of ours with 99 control is drawn; then our attack scores.
    const base = (): [number, number, number] => [75, 70, 70];
    const rivals = [squadOn(slots442, () => [70, 72, 70])];
    const plain = winStats('sim', squadOn(slots352, base), rivals, 3, 40);
    const cbControl = winStats('sim', squadOn(slots352, (s) => (s === 'CB' ? [75, 99, 70] : [75, 70, 70])), rivals, 3, 40);
    expect(cbControl).toEqual(plain);
    const lbPlain = winStats('sim', squadOn(slots442, base), rivals, 3, 40);
    const lbControl = winStats('sim', squadOn(slots442, (s) => (s === 'LB' || s === 'RB' ? [75, 99, 70] : [75, 70, 70])), rivals, 3, 40);
    expect(lbControl.margin).toBeGreaterThan(lbPlain.margin);
  });

  it('whoever loses the control duel defends: a side that never wins control never scores, however good its attack', () => {
    const weak = squadOn(slots442, () => [99, 10, 99]);
    const strong = squadOn(slots442, () => [60, 90, 60]);
    for (let seed = 1; seed < 20; seed++) expect(simulateSim(weak, strong, makeRng(seed)).me).toBe(0);
  });

  it('common random numbers: every match uses the same number of draws, void combats included', () => {
    // Counts the draws of one match; a squad whose control duels tie must not shift the draws of the next combats.
    const drawsOf = (me: readonly FatalCard[], opp: readonly FatalCard[]) => {
      const rng = makeRng(11);
      let n = 0;
      simulateSim(me, opp, () => { n += 1; return rng(); });
      return n;
    };
    const side = squadOn(slots442, () => [80, 80, 80]);
    const other = squadOn(slots442, () => [70, 90, 60]);
    expect(drawsOf(side, side)).toBe(4 * SIM_POSSESSIONS); // every combat void
    expect(drawsOf(side, other)).toBe(4 * SIM_POSSESSIONS); // no combat void
    // So two squads measured with one seed (winStats) see the same draws in every combat of every match.
  });

  it('a combat tied in everything is void (no attack, no defence): two identical sides always draw 0-0', () => {
    const side = squadOn(slots442, () => [80, 80, 80]);
    for (let seed = 1; seed < 20; seed++) expect(simulateSim(side, side, makeRng(seed))).toEqual({ me: 0, opp: 0 });
  });
});

describe('generator (real data)', () => {
  const f433 = formations.find((x) => x.name === '4-3-3')!;
  const base = { ovrMin: 70, ovrMax: 84, bonuses: [], mode: 'myclub' as const, opponentMaxOvr: 82, iterations: 120, seed: 3 };
  const expectValid = (slots: readonly string[], squad: readonly Player[], min: number, max: number) => {
    expect(computeChemistry(slots, squad).total).toBe(33);
    squad.forEach((p, i) => {
      expect(canPlay(p, slots[i])).toBe(true);
      expect(p.rating).toBeGreaterThanOrEqual(min);
      expect(p.rating).toBeLessThanOrEqual(max);
    });
    expect(new Set(squad.map((p) => p.baseId)).size).toBe(11);
  };

  it('returns the single best squad for the chosen formation: chemistry 33, valid positions, OVR in range', () => {
    const res = generate(players, formations, { ...base, formation: f433 });
    expect(res.formation).toBe(f433);
    expect(res.option).not.toBeNull();
    expect(res.option!.chemistry).toBe(33);
    expectValid(f433.slots, res.option!.players, 70, 84);
  }, 120_000);

  it('automatic formation: compares every formation and returns the squad with the one it picked', () => {
    const res = generate(players, formations, { ...base, mode: 'sim', formation: null, iterations: 60 });
    expect(res.formationsTried).toBe(formations.length);
    expect(formations).toContain(res.formation);
    expectValid(res.formation!.slots, res.option!.players, 70, 84);
  }, 120_000);

  it('chases a team bonus worth having: "max 1 card type: +10 to all" ends with a single card type', () => {
    const res = generate(players, formations, {
      ...base, formation: f433, ovrMin: 75, ovrMax: 90, opponentMaxOvr: 99, iterations: 200,
      bonuses: [{ kind: 'colors', op: 'max', value: 1, att: 10, ctl: 10, def: 10 }],
    });
    expectValid(f433.slots, res.option!.players, 75, 90);
    expect(distinctCount(res.option!.players, 'colors')).toBe(1);
  }, 120_000);

  it('locked cards are always in the squad, on a slot they can play, and chemistry stays 33 when it is possible', () => {
    const pl = players.filter((p) => p.leagueId === 13 && p.rating >= 78 && p.rating <= 84);
    const locked = (['ST', 'CM', 'CB'] as const).map((pos) => pl.find((p) => p.pos === pos)!);
    expect(new Set(locked.map((p) => p.baseId)).size).toBe(3);
    const res = generate(players, formations, { ...base, formation: f433, locked });
    const squad = res.option!.players;
    for (const l of locked) {
      const i = squad.findIndex((p) => p.id === l.id);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(canPlay(l, f433.slots[i])).toBe(true);
    }
    expect(res.option!.chemistry).toBe(33);
    expect(new Set(squad.map((p) => p.baseId)).size).toBe(11);
  }, 120_000);

  it('placeLocked: as many locked cards in position as possible (augmenting paths), the rest on free slots', () => {
    const card = (id: string, pos: string, alt: string[] = []) => ({ ...players[0], id, baseId: Number(id.slice(1)), pos, alt });
    // Greedy would leave x2 (CB only) out after x1 (CB or LB) takes CB; the matching moves x1 to LB.
    const placed = placeLocked(['CB', 'LB', 'ST'], [card('x1', 'CB', ['LB']), card('x2', 'CB')]);
    expect(placed.map((p) => p?.id ?? null)).toEqual(['x2', 'x1', null]);
    const gks = [card('x3', 'GK'), card('x4', 'GK'), card('x5', 'GK')];
    expect(placeLocked(['ST', 'GK', 'CB'], gks).map((p) => p?.id)).toEqual(['x4', 'x3', 'x5']);
  });

  it('is deterministic with locks too, and never repeats a real player or exceeds the slots', () => {
    const gk = players.find((p) => p.pos === 'GK' && p.rating >= 75 && p.rating <= 84)!;
    const twin = players.find((p) => p.baseId === gk.baseId && p.id !== gk.id);
    const locked = twin ? [gk, twin] : [gk];
    const input = { ...base, formation: f433, iterations: 40, locked };
    const ids = (r: ReturnType<typeof generate>) => r.option!.players.map((p) => p.id);
    const first = generate(players, formations, input);
    expect(ids(first)).toEqual(ids(generate(players, formations, input)));
    expect(new Set(first.option!.players.map((p) => p.baseId)).size).toBe(11);
    expect(first.option!.players.some((p) => p.id === gk.id)).toBe(true);
  }, 120_000);

  it('impossible locks (11 goalkeepers): keeps all 11, reaches the best chemistry it can and warns', () => {
    const gks = players.filter((p) => p.pos === 'GK' && p.rating >= 70 && p.rating <= 84)
      .filter((p, i, all) => all.findIndex((q) => q.baseId === p.baseId) === i).slice(0, 11);
    const res = generate(players, formations, { ...base, formation: f433, locked: gks, iterations: 60 });
    const squad = res.option!.players;
    expect(squad.map((p) => p.id).sort()).toEqual(gks.map((p) => p.id).sort());
    expect(squad[f433.slots.indexOf('GK')].pos).toBe('GK');
    expect(res.option!.chemistry).toBeLessThan(33);
    expect(res.message).toMatch(/química/);
  }, 120_000);

  it('is deterministic: the same input and seed give the same squad', () => {
    const input = { ...base, formation: f433, iterations: 40 };
    const ids = (r: ReturnType<typeof generate>) => r.option!.players.map((p) => p.id);
    expect(ids(generate(players, formations, input))).toEqual(ids(generate(players, formations, input)));
  }, DETERMINISM_TIMEOUT_MS);

  it('automatic formation explains when no formation can reach chemistry 33 in the range', () => {
    const res = generate(players, formations, { ...base, formation: null, ovrMin: 99, ovrMax: 99, iterations: 10 });
    expect(res.option).toBeNull();
    expect(res.formation).toBeNull();
    expect(res.message).toMatch(/Ninguna formación/);
  });

  it('LTM cards enter the pool with the saved rating, and the rating range is checked on that rating', () => {
    const base67 = players.find((p) => p.color === 'ltm' && p.rating === 67)!;
    const at96 = { ...base67, rating: 96, att: 95 };
    expect(buildPool(players, [], 90, 99).some((p) => p.id === base67.id)).toBe(false);
    expect(buildPool(players, [], 0, 99, [], [base67.id]).some((p) => p.id === base67.id)).toBe(false);
    expect(buildPool(players, [], 0, 99).some((p) => p.id === base67.id)).toBe(true);
    const pool = buildPool(players, [at96], 90, 99);
    expect(pool.find((p) => p.id === base67.id)).toBe(at96);
    expect(buildPool(players, [at96], 60, 95).some((p) => p.id === base67.id)).toBe(false);
    expect(buildPool(players, [], 60, 70).find((p) => p.id === base67.id)).toBe(base67);
  });

  it('generate() uses the overrides for the user only, never for the opponents', () => {
    const ltm = players.filter((p) => p.color === 'ltm');
    const boosted = ltm.map((p) => ({ ...p, rating: 99, att: 99, ctl: 99, def: 99 }));
    const res = generate(players, formations, { ...base, formation: f433, ovrMin: 70, ovrMax: 99, iterations: 60, poolOverrides: boosted });
    const picked = res.option!.players.filter((p) => p.color === 'ltm');
    expect(picked.every((p) => p.rating === 99)).toBe(true);
    const opp = sampleOpponents(players, formations, 99, 5, 1).flat();
    expect(opp.some((c) => c.att === 101 && ltm.some((p) => p.id === c.id))).toBe(false);
  }, 120_000);

  it('reports infeasibility instead of an invalid squad', () => {
    const formation = formations.find((x) => x.name === '4-3-3')!;
    const res = generate(players, formations, {
      formation, ovrMin: 99, ovrMax: 99, bonuses: [], mode: 'sim', opponentMaxOvr: 85, iterations: 10,
    });
    expect(res.option).toBeNull();
    expect(res.message).toMatch(/Ninguna carta|No existe/);
  });

  it('opponents only use cards up to the OVR cap', () => {
    const byId = new Map(players.map((p) => [p.id, p]));
    const opp = sampleOpponents(players, formations, 85, 20, 9);
    expect(opp).toHaveLength(20);
    expect(opp.every((t) => t.length === 11)).toBe(true);
    const ratings = opp.flat().map((c) => byId.get(c.id)!.rating);
    expect(Math.max(...ratings)).toBeLessThanOrEqual(85);
    expect(Math.min(...ratings)).toBeGreaterThanOrEqual(75); // competitive: best cards under the cap
    // Full chemistry (+2) on each of the three stats for duel 11.
    const card = opp[0][0];
    const p = byId.get(card.id)!;
    expect(card.finalSum).toBe(p.att + p.ctl + p.def + 6);
  });
});

describe('generator with a per-player OVR cap (Fatal plantillas)', () => {
  const f433 = formations.find((x) => x.name === '4-3-3')!;
  const capBase = { formation: f433, ovrMin: 0, bonuses: [], iterations: 260, seed: 5 };

  it('every real Fatal cap yields a chemistry-33 squad where NO card exceeds the cap (and rivals do not either)', () => {
    for (const mode of ['sim', 'myclub'] as const) {
      for (const p of fatalData[mode].plantillas) {
        const res = generate(players, formations, { ...capBase, mode, bonuses: p.bonuses, ovrMax: p.cap, opponentMaxOvr: p.cap });
        expect(res.option, `${mode} cap ${p.cap}`).not.toBeNull();
        expect(res.option!.chemistry, `${mode} cap ${p.cap} chem`).toBe(33);
        expect(Math.max(...res.option!.players.map((x) => x.rating)), `${mode} cap ${p.cap} max card`).toBeLessThanOrEqual(p.cap);
        expect(new Set(res.option!.players.map((x) => x.baseId)).size).toBe(11);
      }
    }
  }, ALL_CAPS_TIMEOUT_MS);

  it('applies the week bonuses: a huge "max 1 card type" bonus ends with a single card type, all cards under the cap', () => {
    const res = generate(players, formations, {
      ...capBase, mode: 'sim', ovrMax: 88, opponentMaxOvr: 88, iterations: 400,
      bonuses: [{ kind: 'colors', op: 'max', value: 1, att: 10, ctl: 10, def: 10 }],
    });
    expect(Math.max(...res.option!.players.map((x) => x.rating))).toBeLessThanOrEqual(88);
    expect(distinctCount(res.option!.players, 'colors')).toBe(1);
  }, 120_000);

  it('"max 2 of the same nation": counts the biggest nation group; the squad keeps it and gets the boost', () => {
    const bonus = { kind: 'same_nation' as const, op: 'max' as const, value: 2, att: 6, ctl: 6, def: 6 };
    expect(teamCount(players.slice(0, 3).map((p) => ({ ...p, nationId: 14 })), 'same_nation')).toBe(3);
    const res = generate(players, formations, { ...capBase, mode: 'sim', ovrMax: 88, opponentMaxOvr: 88, iterations: 400, bonuses: [bonus] });
    const squad = res.option!.players;
    expect(teamCount(squad, 'same_nation')).toBeLessThanOrEqual(2);
    expect(teamBoost(squad, [bonus])).toEqual({ att: 6, ctl: 6, def: 6 });
  }, 120_000);

  it('chases a "min 8 special cards" team bonus: the squad ends with 8+ special cards and gets the boost', () => {
    const bonus = { kind: 'special_cards' as const, op: 'min' as const, value: 8, att: 6, ctl: 6, def: 6 };
    const res = generate(players, formations, { ...capBase, mode: 'sim', ovrMax: 90, opponentMaxOvr: 90, iterations: 400, bonuses: [bonus] });
    const squad = res.option!.players;
    expect(squad.filter(isSpecialCard).length).toBeGreaterThanOrEqual(8);
    expect(meetsTeamBonus(squad, bonus)).toBe(true);
    expect(teamBoost(squad, [bonus])).toEqual({ att: 6, ctl: 6, def: 6 });
  }, 120_000);

  it('My Club objective: the generated squad keeps the 3 best control cards the cap and chemistry allow (peak score)', () => {
    const cap = 83;
    const res = generate(players, formations, { ...capBase, mode: 'myclub', ovrMax: cap, opponentMaxOvr: cap, maxIcons: 5 });
    const cards = toFatalCards(f433.slots, res.option!.players, []);
    const peak = myClubPeak(cards);
    // A squad of the 11 best cards of the cap (ignoring chemistry and positions) is an upper bound; the squad is near it
    const pool = buildPool(players, [], 0, cap);
    const best = [...pool].sort((a, b) => Math.max(b.att, b.ctl, b.def) - Math.max(a.att, a.ctl, a.def)).slice(0, 10);
    expect(peak).toBeLessThanOrEqual(best.reduce((sum, p) => sum + Math.max(p.att, p.ctl, p.def), 0) + 10 * 2);
    // It is no worse than a plain best-stat squad would be: the three best control values in the squad are top-tier
    const topCtl = [...cards].sort((a, b) => b.ctl - a.ctl).slice(0, 3).map((c) => c.ctl);
    const poolCtl = [...pool].sort((a, b) => b.ctl - a.ctl).slice(0, 3).map((p) => p.ctl + 2);
    topCtl.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(poolCtl[i] - 6));
  }, 120_000);

  it('bestForSlot: chemistry-33 alternatives (within the cap pool) for a slot, the removed card among them', () => {
    const res = generate(players, formations, { ...capBase, mode: 'myclub', ovrMax: 84, opponentMaxOvr: 84 });
    const squad = res.option!.players;
    const pool = buildPool(players, [], 0, 84); // only cards up to the cap
    const alts = bestForSlot(pool, f433.slots, squad, 3, [], 'myclub', 5);
    expect(alts.length).toBeGreaterThan(1);
    expect(alts.some((a) => a.id === squad[3].id)).toBe(true); // the current (removed) card is offered back
    for (const a of alts) {
      expect(a.rating).toBeLessThanOrEqual(84);
      const trial = squad.map((x, i) => (i === 3 ? a : x));
      expect(computeChemistry(f433.slots, trial).total).toBe(33);
    }
  }, 360_000); // ~45-160 s depending on how busy the PC is (a full generate at cap 84 plus the slot search)
});
