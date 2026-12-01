import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { LtmData, Player } from '../../data/types';
import { ltmCardAt } from '../../engine/ltm';
import {
  LTM_RATINGS_KEY, parseStoredLtmRatings, ratedLtmCards, readStoredLtmRatings, resolveLtmRatings, withLtmChoice,
  writeStoredLtmRatings, type StorageLike,
} from './ltmRatings';

const ltm = JSON.parse(readFileSync(resolve(__dirname, '../../../data/ltm.json'), 'utf-8')) as LtmData;
const [a, b, c] = ltm.cards;
/** Every LTM card at its start rating (the cards change with each game release). */
const defaults = Object.fromEntries(ltm.cards.map((x) => [x.id, x.startRating]));

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { items: Record<string, string> } {
  const items = { ...initial };
  return { items, getItem: (k) => items[k] ?? null, setItem: (k, v) => { items[k] = v; } };
}
const brokenStorage: StorageLike = {
  getItem: () => { throw new Error('denied'); },
  setItem: () => { throw new Error('quota'); },
};

describe('LTM ratings saved between sessions', () => {
  it('defaults every card to its minimum (start) rating', () => {
    expect(resolveLtmRatings(ltm.cards, {})).toEqual(defaults);
  });

  it('keeps saved ratings, clamped to each card range and rounded; unknown cards are dropped', () => {
    const saved = { [a.id]: a.startRating + 3, [b.id]: 999, [c.id]: c.startRating + 1.6, ghost: 90 };
    expect(resolveLtmRatings(ltm.cards, saved)).toEqual({
      ...defaults, [a.id]: a.startRating + 3, [b.id]: b.maxRating, [c.id]: c.startRating + 2,
    });
    expect(resolveLtmRatings(ltm.cards, { [a.id]: 1 })[a.id]).toBe(a.startRating);
  });

  it('reads only finite numbers from the stored text; anything malformed counts as nothing saved', () => {
    expect(parseStoredLtmRatings('{"x": 85, "y": "86", "z": null, "w": 1e999}')).toEqual({ x: 85 });
    for (const bad of [null, '', 'not json', '[85, 86]', '85', 'null', '{"__proto__": {"x": 1}}']) {
      expect(parseStoredLtmRatings(bad)).toEqual({});
    }
  });

  it('prototype-like keys stay plain data and never reach a card', () => {
    const saved = parseStoredLtmRatings('{"__proto__": 5, "constructor": 6}');
    expect(Object.getPrototypeOf(saved)).toBe(Object.prototype);
    expect(resolveLtmRatings(ltm.cards, saved)).toEqual(resolveLtmRatings(ltm.cards, {}));
  });

  it('a choice is saved clamped; choices for other (or no longer existing) cards are kept untouched', () => {
    const prev = { ghost: 90, [b.id]: b.startRating + 1 };
    const next = withLtmChoice(prev, a, 999);
    expect(next).toEqual({ ghost: 90, [b.id]: b.startRating + 1, [a.id]: a.maxRating });
    expect(prev).toEqual({ ghost: 90, [b.id]: b.startRating + 1 });
    expect(withLtmChoice(next, a, a.maxRating)).toBe(next);
  });

  it('writes and reads back through storage under one key', () => {
    const storage = memoryStorage();
    const ratings = { [a.id]: a.startRating + 4 };
    expect(writeStoredLtmRatings(storage, ratings)).toBe(true);
    expect(JSON.parse(storage.items[LTM_RATINGS_KEY])).toEqual(ratings);
    expect(readStoredLtmRatings(storage)).toEqual(ratings);
  });

  it('a storage that is missing or throws never breaks the page: defaults on read, false on write', () => {
    expect(readStoredLtmRatings(null)).toEqual({});
    expect(readStoredLtmRatings(brokenStorage)).toEqual({});
    expect(writeStoredLtmRatings(null, { [a.id]: 85 })).toBe(false);
    expect(writeStoredLtmRatings(brokenStorage, { [a.id]: 85 })).toBe(false);
  });
});

describe('LTM cards for the generator', () => {
  const raw = JSON.parse(readFileSync(resolve(__dirname, '../../../data/players.json'), 'utf-8'));
  const byId = new Map(rowsToPlayers(raw.cols, raw.rows).map((p): [string, Player] => [p.id, p]));

  it('each LTM card at its saved rating (the original card at the start rating)', () => {
    const ratings = resolveLtmRatings(ltm.cards, { [a.id]: 90 });
    const cards = ratedLtmCards(ltm, byId, ratings);
    expect(cards).toHaveLength(ltm.cards.length);
    expect(cards.find((p) => p.id === a.id)).toEqual(ltmCardAt(byId.get(a.id)!, a, 90));
    expect(cards.find((p) => p.id === b.id)).toBe(byId.get(b.id));
  });

  it('leaves out cards whose LTM data is incomplete', () => {
    const broken: LtmData = { ...ltm, cards: [{ ...a, statsByRating: {} }, b] };
    expect(ratedLtmCards(broken, byId, resolveLtmRatings(broken.cards, {})).map((p) => p.id)).toEqual([b.id]);
  });
});
