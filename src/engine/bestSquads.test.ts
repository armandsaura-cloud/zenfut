import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation, Player } from '../data/types';
import {
  bestLinesUp, bestSquadsKey, emptyPartialBest, readBest, readPartialBest, resolveBest, withPartialBestEntry, type BestSquadsFile,
} from './bestFile';
import type { BestTag } from './bestPool';
import { betterOf, evoConflicts, restrictEvo, solveWithOneCardPerEvo, QUICK_BUDGET, type BestSolver } from './bestSquads';
import { fatalSquadsKey, FATAL_SQUADS_VERSION } from './fatalSquads';
import type { GeneratorResult } from './optimizer';
import { BEST_VERSION } from './bestPool';

const card = (id: string, rating: number): Player => ({ id, name: id, rating, baseId: Number(id.replace(/\D/g, '')) } as unknown as Player);
const tags = (entries: [string, BestTag][]) => new Map(entries);
const evo = (evoId: number): BestTag => ({ kind: 'evo', evoId, evoName: `Evo ${evoId}` });
const resultOf = (squad: Player[]): GeneratorResult => ({
  option: { players: squad, chemistry: 33, rating: 80, stats: { win: 0.5, draw: 0, loss: 0.5 } as never }, formation: null, formationsTried: 1, message: null,
});
/** Stand-in for the generator: the best SQUAD_SIZE cards of the pool by rating (so it loves to repeat an evo). */
const greedy = (size: number, log: boolean[] = []): BestSolver => (additions, thorough) => {
  log.push(thorough);
  return resultOf([...additions].sort((a, b) => b.rating - a.rating).slice(0, size));
};
const sumScore = (r: GeneratorResult) => (r.option ? r.option.players.reduce((s, p) => s + p.rating, 0) : Number.NEGATIVE_INFINITY);

describe('evoConflicts / restrictEvo', () => {
  const a1 = card('a1', 90); const a2 = card('a2', 89); const b1 = card('b1', 80);
  const t = tags([['a1', evo(1)], ['a2', evo(1)], ['b1', evo(2)]]);
  it('lists only the evos used by two or more cards', () => {
    expect([...evoConflicts(resultOf([a1, a2, b1]), t)]).toEqual([[1, [a1, a2]]]);
    expect(evoConflicts(resultOf([a1, b1]), t).size).toBe(0);
  });
  it('keeps one card of the evo and leaves every other card of the pool', () => {
    expect(restrictEvo([a1, a2, b1], t, 1, 'a2').map((p) => p.id)).toEqual(['a2', 'b1']);
  });
});

describe('one card per evo', () => {
  it('returns the first squad untouched when no evo repeats (one thorough search only)', () => {
    const log: boolean[] = [];
    const t = tags([['a1', evo(1)], ['b1', evo(2)]]);
    const result = solveWithOneCardPerEvo(greedy(2, log), t, sumScore, [card('a1', 90), card('b1', 80)]);
    expect(result.option!.players.map((p) => p.id)).toEqual(['a1', 'b1']);
    expect(log).toEqual([true]);
  });

  it('branches on a repeated evo and keeps the best branch, then searches that pool in full', () => {
    const log: boolean[] = [];
    const pool = [card('a1', 90), card('a2', 89), card('b1', 80)];
    const t = tags([['a1', evo(1)], ['a2', evo(1)], ['b1', evo(2)]]);
    const result = solveWithOneCardPerEvo(greedy(2, log), t, sumScore, pool);
    expect(result.option!.players.map((p) => p.id).sort()).toEqual(['a1', 'b1']);
    expect(evoConflicts(result, t).size).toBe(0);
    expect(log[0]).toBe(true);
    expect(log.slice(1, -1).every((thorough) => !thorough)).toBe(true);
    expect(log[log.length - 1]).toBe(true);
  });

  it('prefers the branch with the higher score even when it keeps the lower-rated card', () => {
    // Keeping a2 unlocks a much better partner (c1 shares a1's evo-free slot only through score), so the branch decides.
    const pool = [card('a1', 90), card('a2', 89), card('b1', 80)];
    const t = tags([['a1', evo(1)], ['a2', evo(1)], ['b1', evo(2)]]);
    const score = (r: GeneratorResult) => (r.option!.players.some((p) => p.id === 'a2') ? 1000 : 0) + sumScore(r);
    const result = solveWithOneCardPerEvo(greedy(2), t, score, pool);
    expect(result.option!.players.map((p) => p.id)).toContain('a2');
    expect(result.option!.players.map((p) => p.id)).not.toContain('a1');
  });

  it('settles repeats of several evos, never repeats an evo, and stays within a bounded number of searches', () => {
    const cards = [
      card('a1', 95), card('a2', 94), card('a3', 93), card('b1', 92), card('b2', 91), card('b3', 90), card('c1', 85), card('c2', 84),
    ];
    const t = tags(cards.map((c): [string, BestTag] => [c.id, evo(c.id.startsWith('a') ? 1 : c.id.startsWith('b') ? 2 : 3)]));
    const log: boolean[] = [];
    const result = solveWithOneCardPerEvo(greedy(5, log), t, sumScore, cards);
    expect(evoConflicts(result, t).size).toBe(0);
    expect(result.option!.players).toHaveLength(3); // only 3 evos, one card each: the pool left after the restrictions
    expect(log.length).toBeLessThanOrEqual(4 + 4 * (QUICK_BUDGET + 3));
  });

  it('ignores cards without an evo tag (LTM, elite, plain cards can repeat freely)', () => {
    const t = tags([['x1', { kind: 'elite', evoName: 'Elite' }], ['x2', { kind: 'elite', evoName: 'Elite' }]]);
    expect(evoConflicts(resultOf([card('x1', 90), card('x2', 91)]), t).size).toBe(0);
  });
});

describe('Best file', () => {
  const dataDir = resolve(__dirname, '../../data');
  const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
  const raw = read('players.json');
  const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
  const byId = new Map(players.map((p) => [p.id, p]));
  const fatal: FatalData = read('fatal.json');
  const formations: Formation[] = read('formations.json');
  const key = bestSquadsKey(fatalSquadsKey(players, fatal), read('evos.json'), read('ltm.json'));
  const formation = formations[0];
  const evolved = { ...players[0], id: `${players[0].id}evo1000L3`, rating: 99 };
  const entry = (extra: Partial<{ ids: string[] }> = {}) => ({
    formation: formation.name, ids: players.slice(0, formation.slots.length).map((p) => p.id), rating: 80, chemistry: 33,
    stats: { win: 0.6, draw: 0.1, loss: 0.3 }, formationsTried: 1, message: null,
    custom: [{ card: evolved, tag: evo(1000) }], ...extra,
  });
  const file = (over: Partial<BestSquadsFile> = {}): BestSquadsFile => ({
    version: FATAL_SQUADS_VERSION, bestVersion: BEST_VERSION, key,
    caps: { sim: fatal.sim.plantillas.map((p) => p.cap), myclub: fatal.myclub.plantillas.map((p) => p.cap) },
    sim: fatal.sim.plantillas.map(() => entry({ ids: [evolved.id, ...players.slice(1, formation.slots.length).map((p) => p.id)] }) as never),
    myclub: fatal.myclub.plantillas.map(() => entry({ ids: [evolved.id, ...players.slice(1, formation.slots.length).map((p) => p.id)] }) as never),
    ...over,
  });

  it('reads stored custom cards over the game ones and exposes their tags', () => {
    const view = readBest(file(), byId, formations)!;
    expect(view.squads.sim).toHaveLength(7);
    expect(view.squads.sim[0].option!.players[0]).toBe(evolved);
    expect(view.tags.sim[0].get(evolved.id)).toEqual(evo(1000));
  });

  it('is ready with its own key, old when the key changed but the plantillas line up, missing otherwise', () => {
    expect(resolveBest(file(), key, fatal, byId, formations).status).toBe('ready');
    expect(resolveBest(file(), `${key}x`, fatal, byId, formations).status).toBe('old');
    const otherCaps = file({ caps: { sim: [1, 2, 3, 4, 5, 6, 7], myclub: file().caps.myclub } });
    expect(bestLinesUp(otherCaps, fatal)).toBe(false);
    expect(resolveBest(otherCaps, `${key}x`, fatal, byId, formations).status).toBe('missing');
    expect(resolveBest(null, key, fatal, byId, formations).status).toBe('missing');
    expect(resolveBest({ ...file(), bestVersion: BEST_VERSION + 1 }, key, fatal, byId, formations).status).toBe('missing');
  });

  it('resumes only from a partial file of the same key', () => {
    const empty = emptyPartialBest(key, fatal);
    expect(readPartialBest(empty, key, fatal)).toBe(empty);
    expect(readPartialBest(empty, `${key}x`, fatal)).toBeNull();
    const one = withPartialBestEntry(empty, 'sim', 2, entry() as never);
    expect(one.sim[2]).not.toBeNull();
    expect(empty.sim[2]).toBeNull();
    expect(readPartialBest(one, key, fatal)).toBe(one);
  });
});

describe('Best is never below the default squad', () => {
  const found = resultOf([card('a1', 90)]);
  const fallback = resultOf([card('b2', 91)]);
  const score = (r: GeneratorResult) => r.option!.players[0].rating;

  it('keeps the default squad when it scores higher than the Best search', () => {
    expect(betterOf(found, fallback, score)).toBe(fallback);
  });

  it('keeps the Best search on a tie, a lower default or no default', () => {
    expect(betterOf(fallback, found, score)).toBe(fallback);
    expect(betterOf(found, resultOf([card('c3', 90)]), score)).toBe(found);
    expect(betterOf(found, null, score)).toBe(found);
  });
});
