import { describe, expect, it } from 'vitest';
import type { FatalCard } from '../../engine/fatal';
import { adviceText, endText, oddsText, playText, scoreText, type CardInfo } from './guideText';

const card = (id: string, att: number, ctl: number, def: number): FatalCard =>
  ({ id, att, ctl, def, total: att + ctl + def, finalSum: att + ctl + def + 6, roles: ['att', 'ctl', 'def'], worth: 0 });
const cards: Record<string, CardInfo> = {
  z: { name: 'Zidane', card: card('z', 93, 95, 76) },
  m: { name: 'Maldini', card: card('m', 60, 80, 94) },
};
const info = (id: string) => cards[id];

describe('My Club guide texts', () => {
  it('score and end of the match', () => {
    expect(scoreText({ me: 3, opp: 2 })).toBe('Tú 3 – 2 Rival');
    expect(endText({ me: 6, opp: 5 })).toEqual({ tone: 'win', text: 'Has ganado 6–5' });
    expect(endText({ me: 3, opp: 5 })).toEqual({ tone: 'loss', text: 'Has perdido 3–5' });
    // Reaching 6 decides the match (the game lets you simulate the rest).
    expect(endText({ me: 6, opp: 2 })).toEqual({ tone: 'win', text: 'Has llegado a 6: partido ganado, ya puedes simularlo.' });
    expect(endText({ me: 6, opp: 4 }).text).toBe('Has llegado a 6: partido ganado, ya puedes simularlo.');
    expect(endText({ me: 1, opp: 6 })).toEqual({ tone: 'loss', text: 'El rival ha llegado a 6: partido perdido, ya puedes simularlo.' });
    expect(endText({ me: 5, opp: 5 })).toEqual({ tone: 'draw', text: 'Empate 5–5' });
  });

  it('what to play, with the duel value, and the simulated chance', () => {
    expect(adviceText('choose', { cardId: 'z', type: 'ctl', win: 0.64, draw: 0 }, cards.z)).toBe('Elige CONTROL con Zidane (95)');
    expect(adviceText('answer', { cardId: 'm', type: 'def', win: 0.5, draw: 0 }, cards.m)).toBe('Responde con Maldini en DEFENSA (94)');
    // Intl puts a non-breaking space before "%".
    const odds = (win: number, draw: number) => oddsText({ cardId: 'z', type: 'ctl', win, draw }).replace(/\s/g, ' ');
    expect(odds(0.64, 0)).toBe('Estimación: ganas el 64 % de los partidos simulados');
    expect(odds(0.6, 0.08)).toBe('Estimación: ganas el 60 % de los partidos simulados (empate 8 %)');
  });

  it('one line per duel in the history', () => {
    expect(playText({ kind: 'mine', cardId: 'z', type: 'ctl', result: 'win' }, info)).toBe('Tú: CON con Zidane (95)');
    const hints = [{ kind: 'league' as const, id: 13, label: 'Premier League' }];
    expect(playText({ kind: 'rival', cardId: 'm', type: 'att', hints, result: 'loss' }, info))
      .toBe('Rival: ATA (Premier League) → DEF con Maldini (94)');
    expect(playText({ kind: 'rival', cardId: 'm', type: 'att', hints: [], result: 'loss' }, info)).toBe('Rival: ATA → DEF con Maldini (94)');
    expect(playText({ kind: 'final', result: 'win' }, info, 'z')).toBe('Duelo 11: Zidane (suma 270)');
  });
});
