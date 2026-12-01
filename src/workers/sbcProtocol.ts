import type { Formation, Player, Sbc } from '../data/types';
import type { SbcSolveResult } from '../engine/sbcSolver';

/** Messages exchanged between the SBC page and its solver Web Worker. */
export interface SolveRequest {
  type: 'solve';
  players: Player[];
  formations: Formation[];
  sbc: Sbc;
}

export type SolverMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'result'; result: SbcSolveResult }
  | { type: 'error'; message: string };
