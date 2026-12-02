import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc, SbcData } from '../data/types';
import {
  buildSolutionsFile, fromStoredResult, listSbcs, lookupSbcSolution, sbcInputKey, SBC_SOLVER_VERSION, solveSbcEntry,
} from './sbcSolutions';
import { solveSbc } from './sbcSolver';

const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations = load<Formation[]>('formations.json');
const sbcData = load<SbcData>('sbcs.json');
const sbcs = listSbcs(sbcData);
/** Two small SBCs that solve in well under a second (one special card; any five cards). */
const smallA = sbcs.find((s) => s.id === 10022) as Sbc;
const smallB = sbcs.find((s) => s.id === 100029) as Sbc;

describe('sbc solutions file', () => {
  it('lists every SBC once, groups and standalone', () => {
    const ids = sbcs.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(sbcData.groups.reduce((n, g) => n + g.sbcs.length, 0) + sbcData.standalone.length);
  });

  it('solving the same SBC twice gives the same entry (fixed seed), equal to the page solver', () => {
    for (const sbc of [smallA, smallB]) {
      const first = solveSbcEntry(players, formations, sbc);
      const second = solveSbcEntry(players, formations, sbc);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      const direct = solveSbc(players.filter((p) => p.tradable || true), formations, sbc);
      expect(first.result.solutions.map((s) => s.ids)).toEqual(direct.solutions.map((s) => s.players.map((p) => p.id)));
      expect(first.result.solutions.length).toBeGreaterThan(0);
    }
  });

  it('the stored result gives back the same cards', () => {
    const entry = solveSbcEntry(players, formations, smallB);
    const result = fromStoredResult(entry.result, byId);
    expect(result?.solutions[0].players.map((p) => p.id)).toEqual(entry.result.solutions[0].ids);
    expect(fromStoredResult(entry.result, new Map())).toBeNull();
  });

  it('the key follows the inputs that matter: the SBC, its card pool and the solver options', () => {
    const key = sbcInputKey(players, formations, smallB);
    expect(key.startsWith(`sbc${SBC_SOLVER_VERSION}-`)).toBe(true);
    expect(sbcInputKey(players, formations, smallB)).toBe(key);
    expect(sbcInputKey(players, formations, { ...smallB, conditions: [{ type: 'players', op: 'min', attr: '', value: 4 }] })).not.toBe(key);
    expect(sbcInputKey(players, formations, smallB, { seed: 28, iterations: 36_000 })).not.toBe(key);
    // fields the solver never reads do not matter; the ones it reads do
    expect(sbcInputKey(players, formations, { ...smallB, name: 'other', badge: 'x', rewards: [], numAvailable: 9 })).toBe(key);
    expect(sbcInputKey(players, formations, { ...smallB, formation: '4-4-2' === smallB.formation ? '4-3-3' : '4-4-2' })).not.toBe(key);
    // a changed card in the pool changes the key; a card the SBC cannot use does not
    const changed = players.map((p, i) => (i === 0 ? { ...p, rating: p.rating + 1 } : p));
    expect(sbcInputKey(changed, formations, smallB)).not.toBe(key);
  });

  it('lookup of a legacy entry (no definition key) returns it only for a matching file, key and options', () => {
    const { key, result } = solveSbcEntry(players, formations, smallA);
    const entries = new Map([[smallA.id, { key, result }]]);
    const file = buildSolutionsFile(entries);
    expect(lookupSbcSolution(file, players, formations, smallA)).toEqual(entries.get(smallA.id)?.result);
    expect(lookupSbcSolution(file, players, formations, smallB)).toBeNull(); // not in the file
    expect(lookupSbcSolution({ ...file, solverVersion: SBC_SOLVER_VERSION + 1 }, players, formations, smallA)).toBeNull();
    expect(lookupSbcSolution({ ...file, seed: 1 }, players, formations, smallA)).toBeNull();
    const stale = { ...file, entries: { [smallA.id]: { ...file.entries[String(smallA.id)], key: 'old' } } };
    expect(lookupSbcSolution(stale, players, formations, smallA)).toBeNull();
    expect(lookupSbcSolution(null, players, formations, smallA)).toBeNull();
  });

  it('the file lists entries in numeric id order whatever the insertion order', () => {
    const a = solveSbcEntry(players, formations, smallA);
    const b = solveSbcEntry(players, formations, smallB);
    const one = buildSolutionsFile(new Map([[smallB.id, b], [smallA.id, a]]));
    const two = buildSolutionsFile(new Map([[smallA.id, a], [smallB.id, b]]));
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    expect(Object.keys(one.entries)).toEqual([String(smallA.id), String(smallB.id)].sort((x, y) => Number(x) - Number(y)));
  });
});
