import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, Formation, LtmData, Player } from '../data/types';
import { bestSquadsKey, type BestSquadsFile } from './bestFile';
import { withBestFloor } from './bestFloor';
import { buildBestPool } from './bestPool';
import { FATAL_MODES, fatalSquadsKey, fromEntry, plantillaCards, type FatalSquadsFile, type LtmChoice, type PartialFatalSquadsFile } from './fatalSquads';
import { resultScore } from './squadRank';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const evos: EvoData = read('evos.json');
const ltmData: LtmData = read('ltm.json');
const shipped: FatalSquadsFile = read('fatal_squads.json');
const best: BestSquadsFile = read('fatal_best.json');
const baseKey = fatalSquadsKey(players, fatal);
const bestKey = bestSquadsKey(baseKey, evos, ltmData);
const ltmIds = new Set(ltmData.cards.map((c) => c.id));
const atMax: LtmChoice = { ltm: ltmData, ratings: buildBestPool(players, evos, ltmData).ltmRatings };

const asPartial = (f: FatalSquadsFile): PartialFatalSquadsFile => ({ version: f.version, key: f.key, sim: [...f.sim], myclub: [...f.myclub] });
const floorOf = (file: PartialFatalSquadsFile, ltm: LtmChoice | null = null, missing: string[] = []) =>
  withBestFloor(file, best, bestKey, fatal, byId, formations, ltm, [], missing);
/** Score of a plantilla with the cards as the user plays them (LTM at the given ratings). */
const score = (file: PartialFatalSquadsFile, mode: (typeof FATAL_MODES)[number], i: number, ltm: LtmChoice | null = null) => {
  const result = fromEntry(file[mode][i]!, plantillaCards(byId, ltm, [], fatal[mode].plantillas[i].cap), formations);
  return result ? resultScore(mode, fatal[mode].plantillas[i].bonuses, result) : Number.NEGATIVE_INFINITY;
};
/** Plantillas whose Best squad uses only plain game cards (no LTM, no elite stage) and scores above the default one. */
const plainBetter = FATAL_MODES.flatMap((mode) => best[mode].flatMap((e, i) => {
  const plain = e.custom.length === 0 && !e.ids.some((id) => ltmIds.has(id));
  const b = fromEntry(e, byId, formations);
  const better = b && resultScore(mode, fatal[mode].plantillas[i].bonuses, b) > score(asPartial(shipped), mode, i);
  return plain && better ? [{ mode, i }] : [];
}));

describe('withBestFloor: a squad is never below the Best one when the user can field it', () => {
  it('takes the Best squad of a plantilla when it is better and made of cards the user plays the same way', () => {
    expect(plainBetter.length).toBeGreaterThan(0); // the real data has such plantillas (searches differ)
    const out = floorOf(asPartial(shipped));
    for (const { mode, i } of plainBetter) {
      expect(out[mode][i]!.ids).toEqual(best[mode][i].ids);
      expect(score(out, mode, i)).toBeGreaterThan(score(asPartial(shipped), mode, i));
    }
  });

  it('never makes a plantilla worse', () => {
    const before = asPartial(shipped);
    const out = floorOf(before, atMax);
    for (const mode of FATAL_MODES) fatal[mode].plantillas.forEach((_, i) => expect(score(out, mode, i, atMax)).toBeGreaterThanOrEqual(score(before, mode, i, atMax)));
  });

  it('a Best squad with LTM cards at a rating the user does not play them at is not taken', () => {
    const out = floorOf(asPartial(shipped)); // default LTM ratings, the Best plays them at their max
    for (const mode of FATAL_MODES) best[mode].forEach((e, i) => {
      if (e.custom.some((c) => c.tag.kind === 'ltm')) expect(out[mode][i]).toBe(shipped[mode][i]);
    });
  });

  it('with the LTM at the same rating as the Best, its LTM squads are taken too', () => {
    const withLtm = FATAL_MODES.flatMap((mode) => best[mode].flatMap((e, i) => (e.custom.some((c) => c.tag.kind === 'ltm') ? [{ mode, i }] : [])));
    const out = floorOf(asPartial(shipped), atMax);
    const taken = withLtm.filter(({ mode, i }) => out[mode][i]!.ids.join() === best[mode][i].ids.join());
    expect(taken.length).toBeGreaterThan(0);
  });

  it('a Best squad that uses a card the user does not own is not taken', () => {
    const { mode, i } = plainBetter[0];
    const out = floorOf(asPartial(shipped), null, [best[mode][i].ids[0]]);
    expect(out[mode][i]).toBe(shipped[mode][i]);
  });

  it('does nothing with a Best file of other data, or none', () => {
    const file = asPartial(shipped);
    expect(withBestFloor(file, best, 'other-key', fatal, byId, formations, null, [], [])).toBe(file);
    expect(withBestFloor(file, null, bestKey, fatal, byId, formations, null, [], [])).toBe(file);
  });

  it('empty slots (plantillas still being computed) stay empty', () => {
    const file: PartialFatalSquadsFile = { ...asPartial(shipped), sim: shipped.sim.map(() => null) };
    expect(floorOf(file).sim.every((e) => e === null)).toBe(true);
  });
});
