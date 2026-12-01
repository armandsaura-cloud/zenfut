import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry, isIcon } from './chemistry';
import { toFatalCards } from './fatal';
import { compareReplacements, replacementCandidates, type Replacement } from './replacements';

const dataDir = resolve(__dirname, '../../data');
const raw = JSON.parse(readFileSync(resolve(dataDir, 'players.json'), 'utf-8'));
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations: Formation[] = JSON.parse(readFileSync(resolve(dataDir, 'formations.json'), 'utf-8'));
const f433 = formations.find((f) => f.name === '4-3-3')!;
const pool = players.filter((p) => p.rating <= 88);

/** A chemistry-33 squad made of one league's cards. */
function leagueSquad(): Player[] {
  const used = new Set<number>();
  const cards = pool.filter((p) => p.leagueId === 13 && p.rating >= 75);
  const squad = f433.slots.map((slot) => {
    const p = cards.find((q) => canPlay(q, slot) && !used.has(q.baseId))!;
    used.add(p.baseId);
    return p;
  });
  expect(computeChemistry(f433.slots, squad).total).toBe(33);
  return squad;
}

describe('replacementCandidates', () => {
  const squad = leagueSquad();
  const hole = 4;
  const open = squad.map((p, i) => (i === hole ? null : p));
  const list = replacementCandidates(pool, f433.slots, open, hole, []);

  it('lists the removed card and every card keeps chemistry 33 with the other ten', () => {
    expect(list.some((r) => r.card.id === squad[hole].id)).toBe(true);
    for (const r of list) {
      const trial = squad.map((p, i) => (i === hole ? r.card : p));
      expect(computeChemistry(f433.slots, trial).total).toBe(33);
      expect(canPlay(r.card, f433.slots[hole])).toBe(true);
    }
  });

  it('never offers a real player already in the squad', () => {
    const used = new Set(open.filter((p): p is Player => p !== null).map((p) => p.baseId));
    expect(list.every((r) => !used.has(r.card.baseId))).toBe(true);
  });

  it('does not offer an icon once the icon limit is used up', () => {
    const icon = pool.find((p) => isIcon(p) && canPlay(p, f433.slots[0]))!;
    const withIcon = [icon, ...squad.slice(1)];
    const open2 = withIcon.map((p, i) => (i === hole ? null : p));
    const limited = replacementCandidates(pool, f433.slots, open2, hole, [], 1);
    expect(limited.some((r) => isIcon(r.card))).toBe(false);
  });

  it('reports the effective stats the pitch shows (chemistry and bonuses)', () => {
    const bonuses = [{ kind: 'league' as const, id: 13, att: 3, ctl: 0, def: 1 }];
    const first = replacementCandidates(pool, f433.slots, open, hole, bonuses)[0];
    const trial = squad.map((p, i) => (i === hole ? first.card : p));
    const card = toFatalCards(f433.slots, trial, bonuses)[hole];
    expect([first.att, first.ctl, first.def]).toEqual([card.att, card.ctl, card.def]);
    expect(first.max).toBe(Math.max(card.att, card.ctl, card.def));
  });

  it('orders by the highest single stat, then the sum of the three, then rating', () => {
    for (let i = 1; i < list.length; i++) expect(compareReplacements(list[i - 1], list[i])).toBeLessThanOrEqual(0);
    const stat = (att: number, ctl: number, def: number, rating: number, name: string): Replacement =>
      ({ card: { rating, name, id: name } as Player, att, ctl, def, max: Math.max(att, ctl, def), sum: att + ctl + def });
    const sorted = [stat(90, 50, 50, 80, 'low-sum'), stat(90, 80, 80, 80, 'high-sum'), stat(95, 10, 10, 70, 'top'), stat(90, 80, 80, 85, 'rated')]
      .sort(compareReplacements).map((r) => r.card.name);
    expect(sorted).toEqual(['top', 'rated', 'high-sum', 'low-sum']);
  });

  it('leaves out the cards the user does not own, but keeps the removed one listed', () => {
    const missing = new Set(list.slice(0, 3).map((r) => r.card.id).filter((id) => id !== squad[hole].id));
    const filtered = replacementCandidates(pool, f433.slots, open, hole, [], Number.POSITIVE_INFINITY, missing);
    expect(filtered.some((r) => missing.has(r.card.id))).toBe(false);
    expect(filtered.length).toBe(list.length - missing.size);
    expect(filtered.some((r) => r.card.id === squad[hole].id)).toBe(true);
  });

  it('is fast enough for a whole pool', () => {
    const start = performance.now();
    replacementCandidates(players, f433.slots, open, hole, []);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
