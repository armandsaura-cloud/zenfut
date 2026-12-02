import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc, SbcData } from '../data/types';
import {
  buildSolutionsFile, fromStoredResult, listSbcs, lookupSbcSolution, planSbcReuse, sbcDefinitionKey, sbcInputKey, sbcPool,
  SBC_SOLVER_VERSION, solveSbcEntry, type SbcSolutionEntry,
} from './sbcSolutions';

const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations = load<Formation[]>('formations.json');
const sbcs = listSbcs(load<SbcData>('sbcs.json'));
/** Two small SBCs that solve in well under a second (one special card; any five cards). */
const smallA = sbcs.find((s) => s.id === 10022) as Sbc;
const smallB = sbcs.find((s) => s.id === 100029) as Sbc;
const TODAY = '2026-12-02';

const entryA = solveSbcEntry(players, formations, smallA, undefined, '2026-11-01');
const entryB = solveSbcEntry(players, formations, smallB, undefined, '2026-11-01');
const fileOf = (entries: [number, SbcSolutionEntry][]) => buildSolutionsFile(new Map(entries));
/** The same entry as written by app 1.31 / the old daily job: no definition key, date or solver version. */
const legacy = (entry: SbcSolutionEntry): SbcSolutionEntry => ({ key: entry.key, result: entry.result });
/** Today's cards plus a brand-new card the SBC can use (a copy of one of its pool with a new id and a top rating). */
const withNewCard = (sbc: Sbc): Player[] => [...players, { ...sbcPool(players, sbc)[0], id: 'zz-new-card', rating: 99 }];
const otherFormation = (sbc: Sbc) => (sbc.formation === '4-4-2' ? '4-3-3' : '4-4-2');

describe('frozen SBC solutions: the definition key', () => {
  it('ignores the card pool and the fields the solver never reads, follows the definition', () => {
    const key = sbcDefinitionKey(smallB, formations);
    expect(sbcDefinitionKey(smallB, formations)).toBe(key);
    expect(sbcInputKey(withNewCard(smallB), formations, smallB)).not.toBe(sbcInputKey(players, formations, smallB));
    expect(sbcDefinitionKey({ ...smallB, name: 'otro', badge: 'x', rewards: [], numAvailable: 9 }, formations)).toBe(key);
    expect(sbcDefinitionKey({ ...smallB, conditions: [{ type: 'players', op: 'min', attr: '', value: 4 }] }, formations)).not.toBe(key);
    expect(sbcDefinitionKey({ ...smallB, formation: otherFormation(smallB) }, formations)).not.toBe(key);
    expect(sbcDefinitionKey({ ...smallB, desc: `${smallB.desc} x` }, formations)).not.toBe(key);
    expect(sbcDefinitionKey({ ...smallB, id: smallB.id + 1 }, formations)).not.toBe(key);
  });

  it('a solved entry carries its definition key, solve date and solver version next to the full key', () => {
    expect(entryB.defKey).toBe(sbcDefinitionKey(smallB, formations));
    expect(entryB.solvedAt).toBe('2026-11-01');
    expect(entryB.solverVersion).toBe(SBC_SOLVER_VERSION);
    expect(entryB.key).toBe(sbcInputKey(players, formations, smallB));
  });
});

describe('frozen SBC solutions: lookup (the SBC page)', () => {
  const file = fileOf([[smallA.id, entryA], [smallB.id, entryB]]);

  it('keeps the stored solution when new cards appear', () => {
    expect(lookupSbcSolution(file, withNewCard(smallB), formations, smallB)).toEqual(entryB.result);
  });

  it('keeps it across a solver version, seed or iterations change', () => {
    const bumped = { ...file, solverVersion: SBC_SOLVER_VERSION + 1, seed: 1, iterations: 5 };
    expect(lookupSbcSolution(bumped, players, formations, smallA)).toEqual(entryA.result);
  });

  it('drops it when the SBC definition changes (conditions, formation)', () => {
    expect(lookupSbcSolution(file, players, formations, { ...smallB, conditions: [] })).toBeNull();
    expect(lookupSbcSolution(file, players, formations, { ...smallB, formation: otherFormation(smallB) })).toBeNull();
  });

  it('a legacy entry (no definition key) still needs the full key, solver version and options to match', () => {
    const old = fileOf([[smallB.id, legacy(entryB)]]);
    expect(lookupSbcSolution(old, players, formations, smallB)).toEqual(entryB.result);
    expect(lookupSbcSolution(old, withNewCard(smallB), formations, smallB)).toBeNull();
    expect(lookupSbcSolution({ ...old, solverVersion: SBC_SOLVER_VERSION + 1 }, players, formations, smallB)).toBeNull();
  });

  it('a stored card that no longer exists makes the page solve again', () => {
    const stored = lookupSbcSolution(file, players, formations, smallB);
    expect(stored).not.toBeNull();
    const gone = new Set(stored?.solutions[0].ids.slice(0, 1));
    const byId = new Map(players.filter((p) => !gone.has(p.id)).map((p) => [p.id, p]));
    expect(fromStoredResult(stored!, byId)).toBeNull();
  });
});

describe('frozen SBC solutions: what the daily job keeps and what it solves', () => {
  it('only new cards: every frozen entry is kept as it is, nothing to solve', () => {
    const plan = planSbcReuse([fileOf([[smallA.id, entryA], [smallB.id, entryB]])], withNewCard(smallB), formations, [smallA, smallB], TODAY);
    expect(plan.pending).toEqual([]);
    expect(plan.entries.get(smallB.id)).toEqual(entryB);
    expect(plan.entries.get(smallA.id)).toEqual(entryA);
    expect(plan.upgraded).toBe(0);
  });

  it('a changed definition or a new SBC is solved again', () => {
    const changed = { ...smallB, conditions: [{ type: 'players', op: 'min', attr: '', value: 4 }] } as Sbc;
    const plan = planSbcReuse([fileOf([[smallB.id, entryB]])], players, formations, [smallA, changed], TODAY);
    expect(plan.pending).toEqual([smallA.id, smallB.id]);
    expect(plan.entries.size).toBe(0);
  });

  it('a legacy entry whose full key still matches is upgraded without solving', () => {
    const plan = planSbcReuse([fileOf([[smallB.id, legacy(entryB)]])], players, formations, [smallB], TODAY);
    expect(plan.pending).toEqual([]);
    expect(plan.upgraded).toBe(1);
    expect(plan.entries.get(smallB.id)).toEqual({
      key: entryB.key, defKey: sbcDefinitionKey(smallB, formations), solverVersion: SBC_SOLVER_VERSION, solvedAt: TODAY, result: entryB.result,
    });
  });

  it('a legacy entry of another card pool or another solver version is solved again', () => {
    const old = fileOf([[smallB.id, legacy(entryB)]]);
    expect(planSbcReuse([old], withNewCard(smallB), formations, [smallB], TODAY).pending).toEqual([smallB.id]);
    expect(planSbcReuse([{ ...old, solverVersion: SBC_SOLVER_VERSION + 1 }], players, formations, [smallB], TODAY).pending).toEqual([smallB.id]);
  });

  it('a frozen entry is kept even when the file comes from another solver version', () => {
    const plan = planSbcReuse([{ ...fileOf([[smallA.id, entryA]]), solverVersion: SBC_SOLVER_VERSION + 1 }], players, formations, [smallA], TODAY);
    expect(plan.pending).toEqual([]);
    expect(plan.entries.get(smallA.id)).toEqual(entryA);
  });

  it('an SBC that had no squad on its first day is tried again (only a found squad is frozen)', () => {
    const empty: SbcSolutionEntry = { ...entryA, result: { ...entryA.result, solutions: [] } };
    expect(planSbcReuse([fileOf([[smallA.id, empty]])], players, formations, [smallA], TODAY).pending).toEqual([smallA.id]);
  });

  it('a frozen entry with a card that no longer exists is solved again', () => {
    const gone = new Set(entryB.result.solutions[0].ids.slice(0, 1));
    const plan = planSbcReuse([fileOf([[smallB.id, entryB]])], players.filter((p) => !gone.has(p.id)), formations, [smallB], TODAY);
    expect(plan.pending).toEqual([smallB.id]);
  });

  it('takes the first usable entry of the files, newest first, and skips damaged ones', () => {
    const changed = { ...entryB, defKey: 'def-old' };
    const plan = planSbcReuse([null, { entries: { [smallB.id]: changed } }, fileOf([[smallB.id, entryB]])], players, formations, [smallB], TODAY);
    expect(plan.entries.get(smallB.id)).toEqual(entryB);
    const damaged = planSbcReuse([{ fileVersion: 1, entries: { [smallB.id]: { defKey: entryB.defKey, result: 'x' } } }], players, formations, [smallB], TODAY);
    expect(damaged.pending).toEqual([smallB.id]);
  });
});
