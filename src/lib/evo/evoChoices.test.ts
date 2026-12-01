import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { EvoData, Player } from '../../data/types';
import { eligibleCards, evolveCard } from '../../engine/evolutions';
import { buildPool } from '../../engine/optimizer';
import {
  EVO_CHOICES_KEY, evolvedCardFor, parseStoredEvoChoices, readStoredEvoChoices, resolveEvoCards, withEvoChoice,
  withoutEvoChoice, writeStoredEvoChoices, type EvoChoice, type StorageLike,
} from './evoChoices';

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const evos = load<EvoData>('evos.json');
const evo = evos.standard[0];
const card = eligibleCards(players, evo)[0];

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { items: Record<string, string> } {
  const items = { ...initial };
  return { items, getItem: (k) => items[k] ?? null, setItem: (k, v) => { items[k] = v; } };
}

describe('saved evo choices', () => {
  it('parses a list of {evoId, cardId}, drops malformed entries and repeated pairs', () => {
    const text = JSON.stringify([
      { evoId: 1, cardId: 'a' }, { evoId: 1, cardId: 'a' }, { evoId: 2, cardId: 'a' },
      { evoId: '3', cardId: 'b' }, { evoId: 4 }, null, 'x', { evoId: Number.NaN, cardId: 'c' }, { evoId: 5, cardId: '' },
    ]);
    expect(parseStoredEvoChoices(text)).toEqual([{ evoId: 1, cardId: 'a' }, { evoId: 2, cardId: 'a' }]);
  });

  it('anything that is not a list, or not JSON, counts as nothing saved', () => {
    expect(parseStoredEvoChoices(null)).toEqual([]);
    expect(parseStoredEvoChoices('')).toEqual([]);
    expect(parseStoredEvoChoices('{bad')).toEqual([]);
    expect(parseStoredEvoChoices('{"evoId":1,"cardId":"a"}')).toEqual([]);
  });

  it('add keeps unique pairs (several per card and per evo allowed); remove takes one pair out', () => {
    const a: EvoChoice = { evoId: 1, cardId: 'a' };
    const list = withEvoChoice(withEvoChoice([], a), { evoId: 2, cardId: 'a' });
    expect(list).toHaveLength(2);
    expect(withEvoChoice(list, a)).toBe(list);
    expect(withoutEvoChoice(list, a)).toEqual([{ evoId: 2, cardId: 'a' }]);
    expect(withoutEvoChoice(list, { evoId: 9, cardId: 'z' })).toBe(list);
  });

  it('is saved and restored through storage; blocked storage never throws', () => {
    const storage = memoryStorage();
    const choices = [{ evoId: evo.id, cardId: card.id }];
    expect(writeStoredEvoChoices(storage, choices)).toBe(true);
    expect(JSON.parse(storage.items[EVO_CHOICES_KEY])).toEqual(choices);
    expect(readStoredEvoChoices(storage)).toEqual(choices);
    const blocked: StorageLike = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    expect(readStoredEvoChoices(blocked)).toEqual([]);
    expect(writeStoredEvoChoices(blocked, choices)).toBe(false);
    expect(writeStoredEvoChoices(null, choices)).toBe(false);
  });
});

describe('the user evolved cards', () => {
  it('is the card after ALL levels, with its own id and the same real player (baseId, position)', () => {
    const e = evolvedCardFor({ evoId: evo.id, cardId: card.id }, evos, byId)!;
    expect(e).toMatchObject({ ...evolveCard(card, evo, evo.points.length), id: `${card.id}evo${evo.id}` });
    expect(e.baseId).toBe(card.baseId);
    expect(e.pos).toBe(card.pos);
    expect(e.cardBg).toBe('evo');
    expect(byId.has(e.id)).toBe(false);
  });

  it('stale choices (unknown evo or card, card no longer eligible) are skipped', () => {
    expect(evolvedCardFor({ evoId: -1, cardId: card.id }, evos, byId)).toBeNull();
    expect(evolvedCardFor({ evoId: evo.id, cardId: 'nope' }, evos, byId)).toBeNull();
    const ineligible = players.find((p) => !eligibleCards([p], evo).length)!;
    expect(evolvedCardFor({ evoId: evo.id, cardId: ineligible.id }, evos, byId)).toBeNull();
    expect(resolveEvoCards([{ evoId: -1, cardId: card.id }, { evoId: evo.id, cardId: card.id }], evos, byId)).toHaveLength(1);
  });

  it('an evo that left the weekly rotation still evolves the card from the copy saved with it', () => {
    const gone: EvoData = { ...evos, standard: evos.standard.filter((e) => e.id !== evo.id) };
    const kept = evolvedCardFor({ evoId: evo.id, cardId: card.id, evo }, gone, byId);
    expect(kept).toEqual(evolvedCardFor({ evoId: evo.id, cardId: card.id }, evos, byId));
    expect(evolvedCardFor({ evoId: evo.id, cardId: card.id }, gone, byId)).toBeNull(); // no copy, no evo: skipped
    // The copy survives storage; a broken copy is dropped (the pair stays).
    const [restored] = parseStoredEvoChoices(JSON.stringify([{ evoId: evo.id, cardId: card.id, evo }]));
    expect(restored.evo?.upgrades).toEqual(evo.upgrades);
    const [broken] = parseStoredEvoChoices(JSON.stringify([{ evoId: evo.id, cardId: card.id, evo: { id: evo.id } }]));
    expect(broken).toEqual({ evoId: evo.id, cardId: card.id });
  });

  it('two evos on the same card give two different cards', () => {
    const other = evos.standard.find((e) => e.id !== evo.id && eligibleCards([card], e).length > 0);
    if (!other) return;
    const ids = resolveEvoCards([{ evoId: evo.id, cardId: card.id }, { evoId: other.id, cardId: card.id }], evos, byId).map((p) => p.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('poolAdditions in buildPool', () => {
  const evolved = evolvedCardFor({ evoId: evo.id, cardId: card.id }, evos, byId)!;

  it('appends the evolved cards and keeps the original card available', () => {
    const pool = buildPool(players, [], 0, 99, [evolved]);
    expect(pool).toHaveLength(players.length + 1);
    expect(pool).toContain(evolved);
    expect(pool).toContain(card);
  });

  it('filters the added cards by the OVR range like any other card', () => {
    expect(buildPool(players, [], evolved.rating + 1, 99, [evolved])).not.toContain(evolved);
    expect(buildPool(players, [], 0, evolved.rating - 1, [evolved])).not.toContain(evolved);
    expect(buildPool(players, [], evolved.rating, evolved.rating, [evolved])).toContain(evolved);
  });

  it('without additions the pool is what it was', () => {
    expect(buildPool(players, [], 60, 80)).toEqual(buildPool(players, [], 60, 80, []));
  });
});
