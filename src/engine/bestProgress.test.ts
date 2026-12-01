import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation, Player } from '../data/types';
import { chooseBest, emptyPartialBest, resolveBest, withPartialBestEntry, bestSquadsKey, type BestCandidate, type BestSquadsFile } from './bestFile';
import { BEST_VERSION } from './bestPool';
import { FATAL_SQUADS_VERSION, fatalSquadsKey, slotsDone } from './fatalSquads';
import { bestProgressNotice } from '../pages/generator/bestText';
import { generatingNotice } from '../pages/generator/fatalText';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const fatal: FatalData = read('fatal.json');
const formations: Formation[] = read('formations.json');
const key = bestSquadsKey(fatalSquadsKey(players, fatal), read('evos.json'), read('ltm.json'));
const formation = formations[0];
const entry = () => ({
  formation: formation.name, ids: players.slice(0, formation.slots.length).map((p) => p.id), rating: 80, chemistry: 33,
  stats: { win: 0.6, draw: 0.1, loss: 0.3 }, formationsTried: 1, message: null, custom: [],
}) as never;
const partialWith = (n: number, extra: Record<string, unknown> = {}) => {
  let f = emptyPartialBest(key, fatal);
  for (let i = 0; i < n; i += 1) f = withPartialBestEntry(f, i < 7 ? 'sim' : 'myclub', i % 7, entry());
  return { ...f, ...extra };
};
const complete = (): BestSquadsFile => ({
  version: FATAL_SQUADS_VERSION, bestVersion: BEST_VERSION, key,
  caps: { sim: fatal.sim.plantillas.map((p) => p.cap), myclub: fatal.myclub.plantillas.map((p) => p.cap) },
  sim: fatal.sim.plantillas.map(entry), myclub: fatal.myclub.plantillas.map(entry),
});
const choose = (shippedFile: unknown, candidates: BestCandidate[]) =>
  chooseBest(resolveBest(shippedFile, key, fatal, byId, formations), candidates, key, fatal, byId, formations);

describe('chooseBest', () => {
  it('shows the shipped file when it is this week\'s, ignoring candidates', () => {
    const shown = choose(complete(), [{ file: partialWith(3), computing: true }]);
    expect(shown.status).toBe('ready');
    expect(shown.progress).toBeNull();
  });

  it('a complete candidate (cloud) beats a partial one and an old shipped file', () => {
    const old = { ...complete(), key: `${key}x` };
    const shown = choose(old, [{ file: partialWith(5), computing: true }, { file: complete(), computing: false }]);
    expect(shown.status).toBe('ready');
  });

  it('a partial of this key shows its finished plantillas and null (Generando) for the rest', () => {
    const shown = choose(null, [{ file: partialWith(3), computing: true }]);
    expect(shown.status).toBe('partial');
    expect(shown.progress).toEqual({ done: 3, total: 14, computing: true });
    expect(slotsDone(shown.squads)).toBe(3);
    expect(shown.squads!.sim[0]).not.toBeNull();
    expect(shown.squads!.sim[3]).toBeNull();
    expect(shown.tags!.sim[3].size).toBe(0);
  });

  it('picks the candidate with most plantillas done, preferring the one still computing on a tie', () => {
    const shown = choose(null, [{ file: partialWith(2), computing: false }, { file: partialWith(4), computing: false }]);
    expect(shown.progress?.done).toBe(4);
    const tie = choose(null, [{ file: partialWith(2), computing: false }, { file: partialWith(2), computing: true }]);
    expect(tie.progress?.computing).toBe(true);
  });

  it('ignores an empty partial nobody is computing, and partials of another key', () => {
    expect(choose(null, [{ file: partialWith(0), computing: false }]).status).toBe('missing');
    expect(choose(null, [{ file: { ...partialWith(3), key: `${key}x` }, computing: true }]).status).toBe('missing');
    expect(choose(null, [{ file: partialWith(0), computing: true }]).progress).toEqual({ done: 0, total: 14, computing: true });
  });

  it('a partial of this week wins over last week\'s file; without one, last week\'s shows as old', () => {
    const old = { ...complete(), key: `${key}x` };
    expect(choose(old, [{ file: partialWith(1), computing: true }]).status).toBe('partial');
    const shown = choose(old, []);
    expect(shown.status).toBe('old');
    expect(shown.squads).not.toBeNull();
  });

  it('accepts a local partial that carries updatedAt', () => {
    expect(choose(null, [{ file: partialWith(1, { updatedAt: 5 }), computing: false }]).status).toBe('partial');
  });
});

describe('progress notices', () => {
  it('uses the agreed Spanish text', () => {
    expect(generatingNotice(5, 14, true)).toBe('Se están generando tus plantillas (5/14). Puede tardar un rato; van apareciendo a medida que terminan.');
    expect(bestProgressNotice(5, 14, true)).toBe('Se están generando las plantillas Best (5/14). Puede tardar un rato; van apareciendo a medida que terminan.');
    expect(bestProgressNotice(5, 14, false)).toContain('Faltan 9 de 14');
  });
});
