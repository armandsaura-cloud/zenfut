import { describe, expect, it } from 'vitest';
import type { Player, SbcCondition } from '../data/types';
import { evaluateSbc } from './sbcConditions';
import { cheapestDescent } from './sbcDescent';
import { squadCost } from './sbcModel';
import { teamRating } from './teamRating';

let nextId = 0;
/** A tradable gold card of one nation; no chemistry condition in these SBCs, so every card can play every slot. */
const card = (rating: number, nationId: number, color = 'rare_gold'): Player => {
  nextId += 1;
  return {
    id: `c${nextId}`, name: `c${nextId}`, rating, pos: 'CM', alt: [], color, nationId, leagueId: 13, clubId: nextId,
    PAC: 70, SHO: 70, PAS: 70, DRI: 70, DEF: 70, PHY: 70, att: rating, ctl: rating, def: rating, baseId: nextId, itemId: nextId,
    totw: 0, packable: 1, tradable: true, inTokens: false, inPicks: false, specialChem: '', date: 0, face: '', cardBg: '', flags: 0,
  };
};

const slots = Array.from({ length: 11 }, () => 'CM');
const byRating = (a: Player, b: Player) => a.rating - b.rating || (a.id < b.id ? -1 : 1);

describe('exact cheapest descent for "Media más baja"', () => {
  it('lowers an expensive squad to the cheapest one that still reaches the rating', () => {
    // Arrange: rating 75 needed; the pool has plenty of 75s, the start squad uses 82s.
    const conditions: SbcCondition[] = [{ type: 'rating', op: 'min', value: 75 }, { type: 'players', op: 'exactly', value: 11 }];
    const pool = [...Array.from({ length: 11 }, () => card(82, 1)), ...Array.from({ length: 14 }, () => card(75, 1))].sort(byRating);
    const start = pool.filter((p) => p.rating === 82);

    // Act
    const out = cheapestDescent({ conditions, slots, bySlot: slots.map(() => pool) }, start);

    // Assert
    expect(evaluateSbc(conditions, slots, out).ok).toBe(true);
    expect(teamRating(out.map((p) => p.rating))).toBe(75);
    expect(out.every((p) => p.rating === 75)).toBe(true);
  });

  it('uses a pair swap when no single cheaper card keeps the SBC complete', () => {
    // Arrange: at least 2 nations. The start has one card of nation 2 (a 80) and ten of nation 1 (75s).
    // Swapping that card alone for a cheaper nation-1 card breaks "2 nations"; the cheap nation-2 card only helps
    // together with keeping the rating, so the descent must reach the squad with the cheap nation-2 card.
    const conditions: SbcCondition[] = [
      { type: 'nations', op: 'min', value: 2 }, { type: 'rating', op: 'min', value: 75 }, { type: 'players', op: 'exactly', value: 11 },
    ];
    const tens = Array.from({ length: 10 }, () => card(75, 1));
    const dear = card(80, 2);
    const cheapForeign = card(75, 2);
    const pool = [...tens, dear, cheapForeign, ...Array.from({ length: 3 }, () => card(75, 1))].sort(byRating);
    const start = [...tens, dear];

    // Act
    const out = cheapestDescent({ conditions, slots, bySlot: slots.map(() => pool) }, start);

    // Assert
    expect(evaluateSbc(conditions, slots, out).ok).toBe(true);
    expect(squadCost(out)).toBeLessThan(squadCost(start));
    expect(out.some((p) => p.id === cheapForeign.id)).toBe(true);
  });

  it('never returns a squad that fails the SBC or costs more than the start', () => {
    const conditions: SbcCondition[] = [{ type: 'rating', op: 'min', value: 78 }, { type: 'players', op: 'exactly', value: 11 }];
    const pool = Array.from({ length: 30 }, (_, i) => card(70 + (i % 15), 1 + (i % 4))).sort(byRating);
    const start = [...pool].sort((a, b) => b.rating - a.rating).filter((p, i, all) => all.findIndex((q) => q.baseId === p.baseId) === i).slice(0, 11);
    const out = cheapestDescent({ conditions, slots, bySlot: slots.map(() => pool) }, start);
    expect(evaluateSbc(conditions, slots, out).ok).toBe(true);
    expect(squadCost(out)).toBeLessThanOrEqual(squadCost(start));
    expect(new Set(out.map((p) => p.baseId)).size).toBe(11);
  });
});
