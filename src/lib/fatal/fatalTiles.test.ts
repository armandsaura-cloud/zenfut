import { describe, expect, it } from 'vitest';
import type { Formation, Player } from '../../data/types';
import type { FatalSquads } from '../../engine/fatalSquads';
import type { GeneratorResult } from '../../engine/optimizer';
import { bestCard, mineFlags, squadSummary } from './fatalTiles';

const card = (id: string, rating: number, att = 80, ctl = 80, def = 80): Player => ({ id, rating, att, ctl, def }) as Player;

describe('bestCard', () => {
  it('returns null for an empty lineup', () => {
    expect(bestCard([])).toBeNull();
  });

  it('picks the highest rated card', () => {
    expect(bestCard([card('a', 90), card('b', 95), card('c', 92)])?.id).toBe('b');
  });

  it('breaks a rating tie with ATA + CON + DEF, then keeps the first', () => {
    expect(bestCard([card('a', 95, 80, 80, 80), card('b', 95, 90, 80, 80)])?.id).toBe('b');
    expect(bestCard([card('a', 95), card('b', 95)])?.id).toBe('a');
  });
});

describe('squadSummary', () => {
  const formation = { name: '4-3-3' } as Formation;
  const option = (win: number) => ({ players: [], chemistry: 33, rating: 90, stats: { win } }) as unknown as GeneratorResult['option'];

  it('says it is computing while there is no result', () => {
    expect(squadSummary(null)).toBe('Calculando…');
  });

  it('says there is no squad without chemistry 33', () => {
    expect(squadSummary({ option: null, formation: null, formationsTried: 0, message: null })).toBe('Sin química 33');
  });

  it('shows the formation and the win rate', () => {
    expect(squadSummary({ option: option(0.5), formation, formationsTried: 1, message: null })).toMatch(/^4-3-3 · /);
  });
});

describe('mineFlags', () => {
  const own = card('a', 90);
  const byId = new Map([['a', own]]);
  const result = (players: Player[]): GeneratorResult => ({ option: { players, chemistry: 33, rating: 90, stats: {} as never }, formation: null, formationsTried: 1, message: null });

  it('has no flags while the squads are not ready', () => {
    expect(mineFlags(null, byId)).toEqual({ sim: [], myclub: [] });
  });

  it('flags a squad that holds a card different from the game card', () => {
    const squads: FatalSquads = { sim: [result([own]), result([{ ...own, rating: 80 }])], myclub: [{ option: null, formation: null, formationsTried: 0, message: null }] };
    expect(mineFlags(squads, byId)).toEqual({ sim: [false, true], myclub: [false] });
  });
});
