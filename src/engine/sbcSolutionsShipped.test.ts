import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, SbcData } from '../data/types';
import { fromStoredResult, listSbcs, lookupSbcSolution } from './sbcSolutions';

/**
 * The installer ships data/sbc_solutions.json (npm run build:sbc, part of npm run build and npm run data), so the SBC page
 * opens every installed SBC already solved, before any data package arrives. When this fails, the installed data changed
 * without regenerating it: run `npm run build:sbc` (it keeps the frozen entries and solves only the new SBC).
 */
const dataDir = resolve(__dirname, '../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;

describe('the SBC solutions shipped with the installer', () => {
  it('has a usable stored solution for every installed SBC', () => {
    const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
    const players = rowsToPlayers(raw.cols, raw.rows);
    const byId = new Map(players.map((p) => [p.id, p]));
    const formations = load<Formation[]>('formations.json');
    const file = load<unknown>('sbc_solutions.json');
    const missing = listSbcs(load<SbcData>('sbcs.json')).filter((sbc) => {
      const stored = lookupSbcSolution(file, players, formations, sbc);
      return !stored || !fromStoredResult(stored, byId);
    });
    expect(missing.map((s) => s.id)).toEqual([]);
  });
});
