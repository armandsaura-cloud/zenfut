import { describe, expect, it } from 'vitest';
import type { DraftLeague, Player } from '../../data/types';
import { draftLeagueView, extraText, winsText } from './draftView';

const player = (id: string, rating: number) => ({ id, name: id, rating }) as unknown as Player;

const league: DraftLeague = {
  id: 'seriea', name: 'Serie A', leagueId: 31, badge: 'seriea.webp',
  // Out of order on purpose: the view sorts by wins.
  rewards: [
    { wins: 3, era: 'past', playerId: 'scirea' },
    { wins: 1, era: 'future', playerId: 'mora' },
    { wins: 2, era: 'present', playerId: 'mctominay' },
  ],
  extras: [{ kind: 'pick', rating: 92, count: 1 }, { kind: 'pack', label: '90+', count: 3 }, { kind: 'coins', amount: 90000 }],
};
const byId = new Map([player('mora', 93), player('mctominay', 94), player('scirea', 95)].map((p) => [p.id, p]));

describe('draft league view', () => {
  it('lists the 3 cards in the order they are won, with their era and the wins they need', () => {
    const view = draftLeagueView(league, byId);
    expect(view.rewards.map((r) => r.player?.id)).toEqual(['mora', 'mctominay', 'scirea']);
    expect(view.rewards.map((r) => r.eraLabel)).toEqual(['Futuro', 'Presente', 'Pasado']);
    expect(view.rewards.map((r) => r.winsLabel)).toEqual(['Gana la liga 1 vez', 'Gana la liga 2 veces', 'Gana la liga 3 veces']);
  });

  it('a card missing from the data stays listed with no player (shown as unavailable, never dropped)', () => {
    const view = draftLeagueView(league, new Map());
    expect(view.rewards).toHaveLength(3);
    expect(view.rewards.every((r) => r.player === null)).toBe(true);
  });

  it('says what the other rewards are, in Spanish', () => {
    expect(extraText({ kind: 'pick', rating: 92, count: 1 })).toBe('Elección de jugador 92 ×1');
    expect(extraText({ kind: 'pack', label: '90+', count: 3 })).toBe('Sobre 90+ ×3');
    expect(extraText({ kind: 'coins', amount: 90000 })).toBe('90K monedas');
    // es-ES groups thousands only from 5 digits on (1500, 12.500).
    expect(extraText({ kind: 'coins', amount: 12500 })).toBe('12.500 monedas');
    expect(extraText({ kind: 'item', label: 'x3 Tokens', count: 3 })).toBe('x3 Tokens ×3');
    expect(winsText(1)).toBe('Gana la liga 1 vez');
  });
});
