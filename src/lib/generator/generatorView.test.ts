import { describe, expect, it } from 'vitest';
import type { Lookups } from '../../data/types';
import { formatPct, teamBonusText, teamCountEntries } from './generatorView';

const entry = (name: string) => ({ name, nameSource: 'game' as const, img: true, cards: 1 });
const lookups: Lookups = {
  nations: { '1': entry('España'), '2': entry('Francia'), '3': entry('Brasil') },
  leagues: {}, clubs: {}, rarities: {},
};

describe('formatPct', () => {
  it('formats fractions with the Spanish decimal comma', () => {
    expect(formatPct(0.5).replace(/\s/g, ' ')).toBe('50 %');
    expect(formatPct(0.713).replace(/\s/g, ' ')).toBe('71,3 %');
  });
});

describe('teamCountEntries', () => {
  it('keeps counts of 2 or more, biggest first, with names and images', () => {
    const counts = new Map([[1, 3], [2, 5], [3, 1], [99, 2]]);
    const out = teamCountEntries(counts, 'nation', lookups);
    expect(out.map((e) => [e.id, e.name, e.count])).toEqual([[2, 'Francia', 5], [1, 'España', 3], [99, '#99', 2]]);
    expect(out[0].imgSrc).toContain('/img/nation/2.png');
  });
});

describe('teamBonusText', () => {
  it('uses the game style: "N+" for a minimum and "Máx. N" for a maximum, singular for 1', () => {
    expect(teamBonusText({ kind: 'colors', op: 'min', value: 6 })).toBe('6+ tipos de carta');
    expect(teamBonusText({ kind: 'colors', op: 'max', value: 1 })).toBe('Máx. 1 tipo de carta');
    expect(teamBonusText({ kind: 'nations', op: 'max', value: 2 })).toBe('Máx. 2 naciones');
    expect(teamBonusText({ kind: 'leagues', op: 'min', value: 1 })).toBe('1+ liga');
    expect(teamBonusText({ kind: 'clubs', op: 'min', value: 8 })).toBe('8+ clubes');
  });
});
