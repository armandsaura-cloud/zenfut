import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, Formation, LtmData, Player } from '../data/types';
import type { BestTags } from './bestFile';
import { applyRaised, raiseBestToPersonal, raisedPlantillas } from './bestPersonalFloor';
import { bestRules } from './bestRules';
import { bestContext, bestSeedsFromFiles, bestSquad } from './bestSquads';
import type { FatalMode } from './fatal';
import { fatalSquadsKey, fromEntry, type FatalSquadEntry, type FatalSquadsFile, type SlotSquads } from './fatalSquads';

/** Real data of the repo (the same files the other Best tests use). Searches are cut short: the guarantees must hold for any search. */
const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const evos: EvoData = read('evos.json');
const ltm: LtmData = read('ltm.json');
const defaults: FatalSquadsFile = read('fatal_squads.json');
const ctx = bestContext(players, formations, evos, ltm);
const WEAK = { coldSeeds: [27], warmRuns: 0, warmStarts: 3, iterations: 15 };
const defaultResult = (mode: FatalMode, i: number) => fromEntry(defaults[mode][i], ctx.byId, formations)!;
const dropped = (r: ReturnType<typeof defaultResult>) => ({
  ...r, option: { ...r.option!, stats: { ...r.option!.stats, win: 0.01, draw: 0, loss: 0.99 } },
});

/** Rank of a stored Best entry judged by the shared rules (the same rivals for everybody). */
function rankOfEntry(mode: FatalMode, i: number, entry: FatalSquadEntry): number {
  const rules = bestRules(ctx, mode, fatal[mode].plantillas[i]);
  const result = rules.evaluate(entry);
  return result ? rules.rank(result) : Number.NEGATIVE_INFINITY;
}

describe('elite stages under a rating cap (root cause of Best below the default squad)', () => {
  const chain = evos.elite.map((e) => e.stages.map((id) => ctx.byId.get(id))).find((s) => s.length > 2 && s.every(Boolean)) as Player[];
  it('keeps the best stage the cap allows and drops every intermediate stage once the final one is playable', () => {
    const mid = chain[1];
    const final = chain[chain.length - 1];
    expect(ctx.pool.excludeFor(mid.rating)).not.toContain(mid.id);
    expect(ctx.pool.excludeFor(final.rating)).toContain(mid.id);
    expect(ctx.pool.excludeFor(99)).toEqual(expect.arrayContaining(ctx.pool.excludeIds));
  });
  // A default Sim squad (cap 90) of FATAL_SQUADS_VERSION 7 that used an intermediate elite stage (id008). The shipped
  // squads are regenerated with every generator change and may no longer use one, so the case is kept here.
  const stageSquad: FatalSquadEntry = {
    formation: '3-4-1-2',
    ids: ['id243075', 'id50573494', 'id008', 'id029', 'id227324', 'id50560350', 'id025', 'id84025036', 'id1615', 'id030', 'id5479'],
    rating: 90, chemistry: 33,
    stats: { win: 0.8916666666666667, draw: 0.09833333333333333, loss: 0.01, matches: 6000, margin: 2.2596666666666665 },
    formationsTried: 30, message: null,
  };
  it('judges a default squad that uses an intermediate stage under its cap (it used to be rejected)', () => {
    const shippedHits = (['sim', 'myclub'] as const).flatMap((mode) => defaults[mode].flatMap((e, i) => (
      e.ids.some((id) => ctx.pool.excludeIds.includes(id)) ? [{ mode, i, e }] : [])));
    const i = fatal.sim.plantillas.findIndex((p) => p.cap === 90);
    const hit = [...shippedHits, { mode: 'sim' as const, i, e: stageSquad }];
    expect(i).toBeGreaterThanOrEqual(0);
    expect(stageSquad.ids.some((id) => ctx.pool.excludeIds.includes(id))).toBe(true);
    for (const { mode, i: at, e } of hit) expect(bestRules(ctx, mode, fatal[mode].plantillas[at]).evaluate(e)).not.toBeNull();
  });
});

describe('Best is never below the default squad nor a Best-eligible seed', () => {
  it('Sim: a weak search still ends at or above the default squad', { timeout: 300_000 }, () => {
    const entry = bestSquad(ctx, 'sim', fatal.sim.plantillas[0], undefined, defaultResult('sim', 0), [], WEAK);
    expect(rankOfEntry('sim', 0, entry)).toBeGreaterThanOrEqual(rankOfEntry('sim', 0, defaults.sim[0]));
  });
  it('My Club (default uses an elite stage under the cap): a weak search never ends below the seed', { timeout: 300_000 }, () => {
    const i = 3;
    const seed = defaults.myclub[i];
    const entry = bestSquad(ctx, 'myclub', fatal.myclub.plantillas[i], undefined, null, [seed], WEAK);
    expect(rankOfEntry('myclub', i, entry)).toBeGreaterThanOrEqual(rankOfEntry('myclub', i, seed));
  });
  it('rejects a seed with an evolved card (not Best-eligible)', () => {
    const seed = { ...defaults.sim[0], ids: [`${defaults.sim[0].ids[0]}evo1000L3`, ...defaults.sim[0].ids.slice(1)] };
    expect(bestRules(ctx, 'sim', fatal.sim.plantillas[0]).evaluate(seed)).toBeNull();
  });
});

describe('seeds out of the stored squads files', () => {
  const baseKey = fatalSquadsKey(players, fatal);
  const evoId = `${defaults.sim[0].ids[0]}evo1000L3`;
  const personal = { ...defaults, key: `${baseKey}~ltmabc`, sim: defaults.sim.map((e, i) => (i === 0 ? { ...e, ids: [evoId, ...e.ids.slice(1)] } : e)) };
  it('keeps squads of this data without evolved cards and ignores anything else', () => {
    const seeds = bestSeedsFromFiles([personal, { ...defaults, key: 'other' }, null, 'junk'], baseKey, fatal);
    expect(seeds.sim[0]).toHaveLength(0);
    expect(seeds.sim[1]).toHaveLength(1);
    expect(seeds.myclub.every((l) => l.length === 1)).toBe(true);
  });
});

describe('personal floor on the Best tab', () => {
  const asSlots = (file: FatalSquadsFile): SlotSquads => ({
    sim: file.sim.map((e) => fromEntry(e, ctx.byId, formations)), myclub: file.myclub.map((e) => fromEntry(e, ctx.byId, formations)),
  });
  const noTags = (): BestTags => ({ sim: fatal.sim.plantillas.map(() => new Map()), myclub: fatal.myclub.plantillas.map(() => new Map()) });

  it('raises a worse Best plantilla to a better personal squad without evolved cards, and keeps everything else', { timeout: 120_000 }, () => {
    const best = asSlots(defaults);
    best.sim[1] = dropped(defaultResult('sim', 1));
    const out = raiseBestToPersonal(ctx, fatal, best, noTags(), asSlots(defaults));
    expect(out.raised).toBe(1);
    expect(out.squads.sim[1]!.option!.stats.win).toBe(defaults.sim[1].stats!.win);
    expect(out.squads.sim[0]).toBe(best.sim[0]);
  });

  it('the Web Worker path (raised plantillas, structured clone, applied back) gives the same squads as the direct call', { timeout: 120_000 }, () => {
    const best = asSlots(defaults);
    best.sim[1] = dropped(defaultResult('sim', 1));
    const tags = noTags();
    const direct = raiseBestToPersonal(ctx, fatal, best, tags, asSlots(defaults));
    // What crosses the worker boundary is a structured clone (new objects, Maps kept).
    const raised = structuredClone(raisedPlantillas(ctx, fatal, best, tags, asSlots(defaults)));
    expect(raised.map((r) => `${r.mode}${r.index}`)).toEqual(['sim1']);
    const applied = applyRaised(best, tags, raised, ctx.byId, formations);
    expect(applied.squads).toEqual(direct.squads);
    expect(applied.tags).toEqual(direct.tags);
    // Untouched plantillas keep their objects; plain cards and the formation of a raised one are the app's own objects again.
    expect(applied.squads.sim[0]).toBe(best.sim[0]);
    const raisedSquad = applied.squads.sim[1]!;
    expect(raisedSquad.formation).toBe(formations.find((f) => f.name === raisedSquad.formation!.name));
    for (const p of raisedSquad.option!.players) {
      if (JSON.stringify(ctx.byId.get(p.id)) === JSON.stringify(p)) expect(p).toBe(ctx.byId.get(p.id));
    }
    expect(applyRaised(best, tags, [], ctx.byId, formations).squads).toBe(best);
  });

  it('returns the same objects when no personal squad is better, or when it needs an evolved card', { timeout: 120_000 }, () => {
    const best = asSlots(defaults);
    const tags = noTags();
    expect(raiseBestToPersonal(ctx, fatal, best, tags, asSlots(defaults)).squads).toBe(best);
    expect(raiseBestToPersonal(ctx, fatal, best, tags, null).raised).toBe(0);
    const evoMine = asSlots(defaults);
    const first = evoMine.sim[1]!;
    const evoCard = { ...first.option!.players[0], id: `${first.option!.players[0].id}evo1000L3` };
    evoMine.sim[1] = { ...first, option: { ...first.option!, players: [evoCard, ...first.option!.players.slice(1)], stats: { ...first.option!.stats, win: 1 } } };
    const weakBest = asSlots(defaults);
    weakBest.sim[1] = dropped(defaultResult('sim', 1));
    expect(raiseBestToPersonal(ctx, fatal, weakBest, tags, evoMine).raised).toBe(0);
  });
});
