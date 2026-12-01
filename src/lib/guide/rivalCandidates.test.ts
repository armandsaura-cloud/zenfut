import { describe, expect, it } from 'vitest';
import type { Formation, Player } from '../../data/types';
import { rivalCard } from '../../engine/fatal';
import { adviseAnswer } from '../../engine/myClubGuide';
import { candidatePlayers, candidatesClue, cardLabel, knownClue, slotOptions, strongest } from './rivalCandidates';
import type { RivalHint } from './rivalHints';

const player = (id: string, rating: number, pos: string, alt: string[], nationId: number): Player =>
  ({ id, name: id, rating, pos, alt, color: 'rare_gold', nationId, leagueId: 1, clubId: 1, att: rating, ctl: 50, def: 50, baseId: 1 } as Player);
const esp: RivalHint = { kind: 'nation', id: 45, label: 'España' };

const players = [
  player('Espart', 96, 'ST', ['CF'], 45),
  player('Wing', 94, 'LW', ['ST'], 45),
  player('Back', 90, 'CB', [], 45),
  player('Fran', 95, 'ST', [], 12),
  player('Cap', 99, 'ST', [], 45),
];
const ids = (cards: Player[]) => cards.map((p) => p.id).sort();

describe('rival candidates', () => {
  it('slot + attribute: cards under the cap that can play the slot (main or alternative position) and match', () => {
    expect(ids(candidatePlayers(players, 96, 'ST', [esp]))).toEqual(['Espart', 'Wing']);
    expect(ids(candidatePlayers(players, 96, 'ST', []))).toEqual(['Espart', 'Fran', 'Wing']);
    expect(ids(candidatePlayers(players, 99, 'ST', [esp]))).toEqual(['Cap', 'Espart', 'Wing']);
    expect(ids(candidatePlayers(players, 96, undefined, [esp]))).toEqual(['Back', 'Espart', 'Wing']);
  });

  it('several attributes narrow with AND', () => {
    const league: RivalHint = { kind: 'league', id: 1, label: 'L' };
    const other: RivalHint = { kind: 'league', id: 2, label: 'M' };
    expect(ids(candidatePlayers(players, 96, 'ST', [esp, league]))).toEqual(['Espart', 'Wing']);
    expect(candidatePlayers(players, 96, 'ST', [esp, other])).toEqual([]);
  });

  it('shows the strongest first, with the name and rating', () => {
    expect(strongest(players, 2).map(cardLabel)).toEqual(['Cap 99', 'Espart 96']);
  });

  it('the slot options follow the formations, in pitch order', () => {
    const formations = [
      { name: 'a', slots: ['GK', 'ST', 'CB', 'CB', 'ST'], links: null }, { name: 'b', slots: ['GK', 'CAM'], links: null },
    ] as Formation[];
    expect(slotOptions(formations)).toEqual(['GK', 'CB', 'CAM', 'ST']);
  });

  it('the clue lists every candidate as a duel card with full chemistry, and fits only them', () => {
    const clue = candidatesClue(candidatePlayers(players, 96, 'ST', [esp]));
    expect(clue.candidates).toHaveLength(2);
    expect(clue.fits(rivalCard(players[0]))).toBe(true);
    expect(clue.fits(rivalCard(players[3]))).toBe(false);
    expect(clue.candidates![0].att).toBe(players[0].att + 2);
  });

  it('a known card is the exact card the rival plays', () => {
    const clue = knownClue(players[0]);
    expect(clue.known).toEqual(rivalCard(players[0]));
    expect(clue.fits(rivalCard(players[1]))).toBe(false);
  });

  it('safe advice from real candidates: stops the strongest one', () => {
    // Espart (ATA 96 + 2) is the strongest candidate: only my DEF 100 stops it.
    const base = rivalCard(player('x', 70, 'CB', [], 1));
    const star = { ...base, id: 'star', def: 100, worth: 100_000 };
    const mid = { ...base, id: 'mid', def: 90, worth: 90_000 };
    const me = [star, mid, ...Array.from({ length: 9 }, (_, i) => ({ ...base, id: `f${i}` }))];
    const clue = candidatesClue(candidatePlayers(players, 96, 'ST', [esp]));
    const advice = adviseAnswer({ me, rivals: [[...me]], meStarts: false }, [], 'att', clue)!;
    expect(advice.cardId).toBe('star');
    expect(advice.cover?.lostTo).toEqual([]);
  });
});
