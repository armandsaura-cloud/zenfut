import { describe, expect, it } from 'vitest';
import { myClubReserve, type FatalCard } from './fatal';

const fc = (id: string, att: number, ctl: number, def: number, finalSum = att + ctl + def): FatalCard =>
  ({ id, att, ctl, def, total: att + ctl + def, finalSum, roles: ['att', 'ctl', 'def'], worth: 0 });

describe('My Club: the card kept for duel 11', () => {
  it('is the card the peak does not need', () => {
    // Arrange: ten strong specialists (4 ATA, 3 CON, 3 DEF) and one weak all-rounder.
    const strong = Array.from({ length: 10 }, (_, i) => fc(`s${i}`, i % 3 === 0 ? 99 : 50, i % 3 === 1 ? 99 : 50, i % 3 === 2 ? 99 : 50));
    const cards = [...strong.slice(0, 4), fc('weak', 60, 60, 60), ...strong.slice(4)];

    // Act / Assert
    expect(myClubReserve(cards)).toBe(4);
  });

  it('between cards the peak can spare, marks the weakest: lowest best stat, then lowest sum', () => {
    // Arrange: all-rounders, so any card can sit out; card 7 has the lowest best stat, card 2 the same best stat as
    // the others but a lower sum.
    const cards = Array.from({ length: 11 }, (_, i) => fc(`c${i}`, 90, 90, 90));
    const withLowBest = cards.map((c, i) => (i === 7 ? fc('low', 85, 85, 85) : c));
    const withLowSum = cards.map((c, i) => (i === 2 ? fc('thin', 90, 60, 60) : c));

    // Act / Assert
    expect(myClubReserve(withLowBest)).toBe(7);
    expect(myClubReserve(withLowSum)).toBe(2);
  });

  it('a card the peak needs is never the filler, even when it is weak', () => {
    // Arrange: 4 ATA, 3 CON, 3 DEF specialists are needed... except one CON slot only a weak card fills.
    const spec = (id: string, role: 0 | 1 | 2, v: number) => fc(id, role === 0 ? v : 20, role === 1 ? v : 20, role === 2 ? v : 20);
    const cards = [
      spec('a1', 0, 95), spec('a2', 0, 95), spec('a3', 0, 95), spec('a4', 0, 95), spec('a5', 0, 94),
      spec('c1', 1, 95), spec('c2', 1, 95), spec('cWeak', 1, 70),
      spec('d1', 2, 95), spec('d2', 2, 95), spec('d3', 2, 95),
    ];

    // Act / Assert: the 5th attacker sits out, not the weak CON card the 3-per-role rule needs.
    expect(myClubReserve(cards)).toBe(4);
  });

  it('needs exactly 11 cards', () => {
    expect(myClubReserve([fc('a', 1, 1, 1)])).toBe(-1);
  });
});
