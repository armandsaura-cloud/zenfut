import { describe, expect, it } from 'vitest';
import type { FatalCard } from '../../engine/fatal';
import { clueText, coverText, playText, type CardInfo } from './guideText';

const card = (id: string, att: number, ctl: number, def: number): FatalCard =>
  ({ id, att, ctl, def, total: att + ctl + def, finalSum: att + ctl + def + 6, roles: ['att', 'ctl', 'def'], worth: 0 });
const cards: Record<string, CardInfo> = { m: { name: 'Maldini', card: card('m', 60, 80, 94) } };
const info = (id: string) => cards[id];

describe('My Club guide texts: rival card known or narrowed down', () => {
  it('the history names the exact card, or the slot and attribute', () => {
    const base = { kind: 'rival' as const, cardId: 'm', type: 'att' as const, result: 'loss' as const };
    expect(playText({ ...base, hints: [], known: { id: 'e', label: 'Espart 96' } }, info))
      .toBe('Rival: ATA · Espart 96 (conocida) → DEF con Maldini (94)');
    const spain = { kind: 'nation' as const, id: 45, label: 'España' };
    expect(playText({ ...base, hints: [spain], slot: 'ST' }, info)).toBe('Rival: ATA · ST · España → DEF con Maldini (94)');
    expect(playText({ ...base, hints: [], slot: 'CB' }, info)).toBe('Rival: ATA · CB → DEF con Maldini (94)');
    expect(playText({ ...base, hints: [spain] }, info)).toBe('Rival: ATA (España) → DEF con Maldini (94)');
    const premier = { kind: 'league' as const, id: 13, label: 'Premier League' };
    expect(playText({ ...base, hints: [spain, premier] }, info)).toBe('Rival: ATA (España · Premier League) → DEF con Maldini (94)');
    expect(playText({ ...base, hints: [spain, premier], slot: 'ST' }, info)).toBe('Rival: ATA · ST · España · Premier League → DEF con Maldini (94)');
    expect(clueText({ hints: [] })).toBe('');
  });

  it('says what a safe answer covers', () => {
    const names: Record<string, string> = { e: 'Espart 96', f: 'Fox 95', g: 'Gil 94', h: 'Han 93' };
    const label = (id: string) => names[id] ?? id;
    const advice = (lostTo: string[], wins: number) =>
      ({ cardId: 'z', type: 'def' as const, win: 0.5, draw: 0, cover: { total: 11, wins, draws: 0, lostTo, worst: -1 } });
    expect(coverText(advice(['e', 'f'], 9), 'Zidane', label)).toBe('Con Zidane ganas contra 9 de 11 posibles (pierdes contra Espart 96, Fox 95)');
    expect(coverText(advice(['e', 'f', 'g', 'h'], 7), 'Zidane', label))
      .toBe('Con Zidane ganas contra 7 de 11 posibles (pierdes contra Espart 96, Fox 95, Gil 94 y 1 más)');
    expect(coverText(advice([], 11), 'Zidane', label)).toBe('Con Zidane ganas contra 11 de 11 posibles: ninguna te gana');
    expect(coverText({ cardId: 'z', type: 'def', win: 0.5, draw: 0 }, 'Zidane', label)).toBeNull();
  });
});
