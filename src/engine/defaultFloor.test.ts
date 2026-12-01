import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation, Player } from '../data/types';
import { fieldableDefault, withDefaultFloor, type FatalSquadEntry, type FatalSquadsFile, type PartialFatalSquadsFile } from './fatalSquads';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const shipped: FatalSquadsFile = read('fatal_squads.json');

const NONE = new Set<string>();
const weaker = (e: FatalSquadEntry): FatalSquadEntry => ({ ...e, stats: e.stats ? { ...e.stats, win: 0 } : null });
const personalOf = (sim: (FatalSquadEntry | null)[]): PartialFatalSquadsFile =>
  ({ version: shipped.version, key: `${shipped.key}~ltmtest`, sim, myclub: [...shipped.myclub] });
const floor = (file: PartialFatalSquadsFile, missing: string[] = []) =>
  withDefaultFloor(file, shipped, shipped.key, fatal, byId, formations, null, [], missing);

describe('fieldableDefault', () => {
  const entry = shipped.sim[0];

  it('returns the default squad when the user owns all its cards', () => {
    expect(fieldableDefault(entry, NONE, [], byId, formations)?.option?.players.map((p) => p.id)).toEqual(entry.ids);
  });

  it('returns null when the default squad uses a card the user does not own', () => {
    expect(fieldableDefault(entry, new Set([entry.ids[0]]), [], byId, formations)).toBeNull();
  });

  it('returns null when the user plays one of its LTM cards at another rating', () => {
    const card = byId.get(entry.ids[0])!;
    expect(fieldableDefault(entry, NONE, [{ ...card, rating: card.rating - 1 }], byId, formations)).toBeNull();
  });

  it('ignores LTM cards the user plays as the game card', () => {
    const card = byId.get(entry.ids[0])!;
    expect(fieldableDefault(entry, NONE, [card], byId, formations)).not.toBeNull();
  });
});

describe('withDefaultFloor', () => {
  it('raises a plantilla that scores below the default squad the user can field', () => {
    const own = personalOf(shipped.sim.map((e, i) => (i === 0 ? weaker(e) : e)));
    const out = floor(own);
    expect(out).not.toBe(own);
    expect(out.sim[0]).toBe(shipped.sim[0]);
    expect(out.sim.slice(1)).toEqual(own.sim.slice(1));
  });

  it('keeps the user squad when the default one uses a card the user does not own', () => {
    const own = personalOf(shipped.sim.map((e, i) => (i === 0 ? weaker(e) : e)));
    expect(floor(own, [shipped.sim[0].ids[0]])).toBe(own);
  });

  it('returns the same file when nothing is below the default squads', () => {
    const own = personalOf([...shipped.sim]);
    expect(floor(own)).toBe(own);
  });

  it('leaves the plantillas not done yet empty', () => {
    const own = personalOf(shipped.sim.map(() => null));
    expect(floor(own).sim.every((e) => e === null)).toBe(true);
  });

  it('does nothing without default squads of the same data', () => {
    const own = personalOf(shipped.sim.map((e) => weaker(e)));
    expect(withDefaultFloor(own, { ...shipped, key: 'other' }, shipped.key, fatal, byId, formations, null, [], [])).toBe(own);
  });
});
