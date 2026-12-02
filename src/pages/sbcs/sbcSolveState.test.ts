import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { Formation, Sbc, SbcData } from '../../data/types';
import { listSbcs } from '../../engine/sbcSolutions';
import type { SbcSolveResult } from '../../engine/sbcSolver';
import { currentSolveState, storedSolveResult, type SolveState } from './sbcSolveState';

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations = load<Formation[]>('formations.json');
const sbcs = listSbcs(load<SbcData>('sbcs.json'));
const shipped = load<{ entries: Record<string, unknown> }>('sbc_solutions.json');
const sbc = sbcs[0];
const other = sbcs[1] as Sbc;
const result = { slots: [], solutions: [], message: null, unmet: [] } as SbcSolveResult;

describe('SBC page: the solution on the first render', () => {
  it('a stored solution is "done" at once, before any worker or effect runs', () => {
    const stored = storedSolveResult(shipped, players, formations, byId, sbc);
    expect(stored?.solutions.length).toBeGreaterThan(0);
    expect(currentSolveState(sbc, stored, null)).toEqual({ status: 'done', sbcId: sbc.id, result: stored });
  });

  it('wins over a stale worker state of the same SBC (the background precompute finished meanwhile)', () => {
    const solving: SolveState = { status: 'solving', sbcId: sbc.id, fraction: 0.4 };
    expect(currentSolveState(sbc, result, solving)).toEqual({ status: 'done', sbcId: sbc.id, result });
  });

  it('without a stored solution it shows the worker state of this SBC only', () => {
    const solving: SolveState = { status: 'solving', sbcId: sbc.id, fraction: 0.4 };
    expect(currentSolveState(sbc, null, solving)).toBe(solving);
    expect(currentSolveState(other, null, solving)).toBeNull();
    expect(currentSolveState(null, result, solving)).toBeNull();
  });

  it('no file, no entry, a changed SBC or a damaged file: no stored solution (the worker solves it)', () => {
    expect(storedSolveResult(null, players, formations, byId, sbc)).toBeNull();
    expect(storedSolveResult({ ...shipped, entries: {} }, players, formations, byId, sbc)).toBeNull();
    expect(storedSolveResult(shipped, players, formations, byId, { ...sbc, conditions: [] })).toBeNull();
    expect(storedSolveResult({ ...shipped, entries: { [sbc.id]: { defKey: 7 } } }, players, formations, byId, sbc)).toBeNull();
    // A stored card that is gone from the data.
    expect(storedSolveResult(shipped, players, formations, new Map(), sbc)).toBeNull();
  });
});
