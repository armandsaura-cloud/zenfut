import { describe, expect, it } from 'vitest';
import type { Player } from '../data/types';
import { finalPolish, type FinalPolishCtx } from './pairPolish';

/** A plain gold card that plays anywhere (no chemistry rules: needChem33 is false in these tests). */
const player = (id: string, baseId: number, rating: number, att = rating): Player => ({
  id, name: id, rating, pos: 'CM', alt: ['ST', 'CB', 'GK', 'LB', 'RB', 'LM', 'RM', 'CDM', 'CAM', 'LW', 'RW'], color: 'rare_gold',
  nationId: 1, leagueId: 1, clubId: 1, PAC: 70, SHO: 70, PAS: 70, DRI: 70, DEF: 70, PHY: 70, att, ctl: rating, def: rating,
  baseId, itemId: baseId, totw: 0, packable: 1, tradable: true, inTokens: false, inPicks: false, specialChem: '', date: 0, face: '',
  cardBg: '', flags: 0,
});

const slots = ['ST', 'CM', 'CB'];
const a1 = player('a1', 1, 80);
const b1 = player('b1', 2, 80);
const c1 = player('c1', 3, 80);
// Better attack than a1/b1 (so never a dominated card, which the polish always swaps out), lower rating.
const x = player('x', 4, 70, 95);
const y = player('y', 5, 70, 95);
const sum = (squad: readonly Player[]) => squad.reduce((s, p) => s + p.rating, 0);
/** x and y only shine together (like two cards that give each other chemistry): +50 when both play, in slots 0 and 1. */
const synergy = (squad: readonly Player[]) => sum(squad) + (squad[0].id === 'x' && squad[1].id === 'y' ? 50 : 0);

function ctx(score: (s: readonly Player[]) => number, verify: (s: readonly Player[]) => number): FinalPolishCtx {
  return {
    slots, mode: 'myclub', bonuses: [], cands: [[a1, x], [b1, y], [c1]], value: (p) => p.rating,
    lockedIds: new Set(), needChem33: false, maxIcons: 11, score, verify,
  };
}

describe('final polish: single and pair swaps judged on the shown score', () => {
  it('finds a two-card swap that no single swap reaches', () => {
    // Arrange: x alone (70 for 80) or y alone lowers the score; both together add 50 - 20 = +30.
    const start = [a1, b1, c1];

    // Act
    const out = finalPolish(ctx(synergy, synergy), start);

    // Assert
    expect(out.map((p) => p.id)).toEqual(['x', 'y', 'c1']);
  });

  it('keeps the squad when nothing beats it on the verify score, even if the search score says otherwise', () => {
    // Arrange: the search score loves the pair, the shown (verify) score does not.
    const start = [a1, b1, c1];

    // Act
    const out = finalPolish(ctx(synergy, sum), start);

    // Assert
    expect(out.map((p) => p.id)).toEqual(['a1', 'b1', 'c1']);
  });

  it('never returns a squad with a lower verify score than the start', () => {
    const start = [x, b1, c1];
    const out = finalPolish(ctx(sum, sum), start);
    expect(sum(out)).toBeGreaterThanOrEqual(sum(start));
    expect(out.map((p) => p.id)).toEqual(['a1', 'b1', 'c1']);
  });

  it('never moves a locked card', () => {
    const start = [a1, b1, c1];
    const locked: FinalPolishCtx = { ...ctx(synergy, synergy), lockedIds: new Set(['a1']) };
    const out = finalPolish(locked, start);
    expect(out[0].id).toBe('a1');
  });
});
