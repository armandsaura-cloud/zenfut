import type { Formation, Player, Sbc } from '../../data/types';
import type { SbcSolveResult } from '../../engine/sbcSolver';
import { fromStoredResult, lookupSbcSolution } from '../../engine/sbcSolutions';

export type SolveState =
  | { status: 'solving'; sbcId: number; fraction: number }
  | { status: 'done'; sbcId: number; result: SbcSolveResult }
  | { status: 'error'; sbcId: number; message: string };

/**
 * The stored (frozen) solution of this SBC from sbc_solutions.json (the installer's, the data package's or the one the app
 * completed in the background), or null (no file, no entry, changed SBC definition, a stored card gone, damaged file).
 */
export function storedSolveResult(
  file: unknown, players: readonly Player[], formations: readonly Formation[], byId: ReadonlyMap<string, Player>, sbc: Sbc,
): SbcSolveResult | null {
  if (!file) return null;
  try {
    const stored = lookupSbcSolution(file, players, formations, sbc);
    return stored ? fromStoredResult(stored, byId) : null;
  } catch {
    return null; // a damaged file: solve as usual
  }
}

/**
 * What the SBC page shows for the selected SBC on this very render: a ready result (stored, or solved earlier in this
 * session) as 'done' at once, so a precomputed SBC never shows an empty or "solving" frame; otherwise the worker's state
 * when it belongs to this SBC.
 */
export function currentSolveState(sbc: Sbc | null, ready: SbcSolveResult | null, state: SolveState | null): SolveState | null {
  if (!sbc) return null;
  if (ready) return { status: 'done', sbcId: sbc.id, result: ready };
  return state && state.sbcId === sbc.id ? state : null;
}
