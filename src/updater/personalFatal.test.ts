import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, Formation, LtmData } from '../data/types';
import { fatalSquadsKey, userCardsSignature, withLtmKey } from '../engine/fatalSquads';
import { eligibilityTest, FULL_CHEM, MAX_LEVEL } from '../engine/evolutions';
import { resolveLtmRatings } from '../lib/cards/ltmRatings';
import { computePersonalFatal, planPersonalFatal, type PersonalFatalJob } from './personalFatal';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const playersFile = read('players.json');
const fatal: FatalData = read('fatal.json');
const ltm: LtmData = read('ltm.json');
const evos: EvoData = read('evos.json');
const formations: Formation[] = read('formations.json');
const players = rowsToPlayers(playersFile.cols, playersFile.rows);
const baseKey = fatalSquadsKey(players, fatal);

const job = (userData: Record<string, unknown>, extra: Partial<PersonalFatalJob> = {}): PersonalFatalJob => ({
  players: playersFile, formations, fatal, ltm, evos, userData, ...extra,
});
const moved = ltm.cards[0];
const movedRatings = { [moved.id]: moved.maxRating };

describe('personalized Fatal squads precompute of the daily update', () => {
  it('skips when the user has no cards that change the pool', () => {
    expect(planPersonalFatal(job({}))).toBeNull();
    expect(planPersonalFatal(job({ ltmRatings: {}, evoChoices: [], missingCards: [] }))).toBeNull();
    // An LTM card left at its start rating, or an evolved card that no longer exists, changes nothing.
    expect(planPersonalFatal(job({ ltmRatings: { [moved.id]: moved.startRating }, evoChoices: [{ evoId: 1, cardId: 'no-existe' }] }))).toBeNull();
  });

  it('plans the same key the renderer uses for LTM ratings', () => {
    const sig = userCardsSignature({ ltm, ratings: resolveLtmRatings(ltm.cards, movedRatings) }, [], []);
    expect(sig).not.toBe('');
    expect(planPersonalFatal(job({ ltmRatings: movedRatings }))).toEqual({ key: withLtmKey(baseKey, sig) });
  });

  it('plans the same key the renderer uses for missing cards', () => {
    const missing = [players[0].id, players[3].id];
    const sig = userCardsSignature({ ltm, ratings: resolveLtmRatings(ltm.cards, {}) }, [], missing);
    expect(planPersonalFatal(job({ missingCards: [missing[1], missing[0]] }))).toEqual({ key: withLtmKey(baseKey, sig) });
  });

  it('new LTM data (ltm.json) gives another key, so stale personal squads are recomputed', () => {
    const before = planPersonalFatal(job({ ltmRatings: movedRatings }))?.key;
    const r = String(moved.maxRating);
    const stats = { ...moved.statsByRating, [r]: { ...moved.statsByRating[r], att: moved.statsByRating[r].att + 1 } };
    const newLtm: LtmData = { ...ltm, cards: ltm.cards.map((c) => (c.id === moved.id ? { ...c, statsByRating: stats } : c)) };
    const after = planPersonalFatal(job({ ltmRatings: movedRatings }, { ltm: newLtm }))?.key;
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('another special chemistry of an evo (full chemistry or not) gives another key', () => {
    // Full chemistry is given at the last level, so the evo must have all of them and the card no full chemistry of its own.
    const usable = (p: (typeof players)[number]) => p.specialChem !== FULL_CHEM;
    const evo = evos.standard.find((e) => e.points.length === MAX_LEVEL && players.some((p) => usable(p) && eligibilityTest(e)(p)));
    expect(evo).toBeDefined();
    const card = players.find((p) => usable(p) && eligibilityTest(evo!)(p))!;
    const choices = [{ evoId: evo!.id, cardId: card.id }];
    const flipped: EvoData = { ...evos, standard: evos.standard.map((e) => (e.id === evo!.id ? { ...e, fullChem: !e.fullChem } : e)) };
    const before = planPersonalFatal(job({ evoChoices: choices }))?.key;
    const after = planPersonalFatal(job({ evoChoices: choices }, { evos: flipped }))?.key;
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('a malformed value of user-data.json counts as nothing saved', () => {
    expect(planPersonalFatal(job({ ltmRatings: 'x', evoChoices: { a: 1 }, missingCards: 5 }))).toBeNull();
  });

  it('computes a file with the planned key', () => {
    const none: FatalData = { sim: { ...fatal.sim, plantillas: [] }, myclub: { ...fatal.myclub, plantillas: [] } };
    const small = job({ ltmRatings: movedRatings }, { fatal: none });
    const seen: string[] = [];
    const file = computePersonalFatal(small, (mode, i) => seen.push(`${mode}${i}`));
    expect(file.key).toBe(planPersonalFatal(small)?.key);
    expect(file.sim).toEqual([]);
    expect(seen).toEqual([]);
  });
});
