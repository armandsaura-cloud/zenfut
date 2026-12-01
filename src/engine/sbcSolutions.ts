import type { Formation, Player, Sbc, SbcData } from '../data/types';
import { fnv } from './fatalSquads';
import { cardFilter, slotsFor, squadSize, type ConditionGap } from './sbcModel';
import { DEFAULT_ITERATIONS, DEFAULT_SEED, solveSbc, type SbcSolution, type SbcSolveResult, type SolutionKind } from './sbcSolver';

/**
 * Precomputed SBC solutions (sbc_solutions.json, made by the daily job tools/daily and shipped in the data package).
 * The solver is deterministic (fixed seed), so the app can use a stored result instead of searching, as long as the
 * stored key equals the key of its own inputs (sbcInputKey).
 * BUMP SBC_SOLVER_VERSION whenever the solver (sbcSolver.ts and what it uses) changes what it returns for the same input.
 */
export const SBC_SOLVER_VERSION = 1;
/** Layout version of the file itself. */
export const SBC_SOLUTIONS_FILE_VERSION = 1;

/** A squad as stored: card ids instead of whole cards. */
export interface StoredSbcSolution {
  ids: string[]; chemistry: number; rating: number; cost: number; kind: SolutionKind; pool: string; reused: number;
}
export interface StoredSbcResult { slots: string[]; solutions: StoredSbcSolution[]; message: string | null; unmet: ConditionGap[] }
export interface SbcSolutionEntry { key: string; result: StoredSbcResult }
export interface SbcSolutionsFile {
  fileVersion: number;
  solverVersion: number;
  seed: number;
  iterations: number;
  /** Per SBC id (as text). */
  entries: Record<string, SbcSolutionEntry>;
}

/** Every SBC of the data (groups first, then the standalone ones), once per id. */
export function listSbcs(data: SbcData): Sbc[] {
  const seen = new Set<number>();
  return [...data.groups.flatMap((g) => g.sbcs), ...data.standalone].filter((s) => !seen.has(s.id) && seen.add(s.id));
}

/** The cards the SBC page hands the solver (it keeps the tradable ones itself). */
export const sbcPool = (players: readonly Player[], sbc: Sbc): Player[] => players.filter(cardFilter(sbc.conditions, squadSize(sbc)));

export interface SbcSolveOptions { seed: number; iterations: number }
export const DEFAULT_SBC_OPTIONS: SbcSolveOptions = { seed: DEFAULT_SEED, iterations: DEFAULT_ITERATIONS };

/**
 * Fingerprint of everything one SBC solution depends on: solver version, options, the SBC fields the solver reads (id,
 * formation, description for the squad size, conditions; not the name, badge or rewards, which change without affecting
 * the result), its slots and its card pool.
 */
export function sbcInputKey(
  players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
): string {
  const pool = sbcPool(players, sbc);
  const text = `${SBC_SOLVER_VERSION}|${options.seed}|${options.iterations}|${JSON.stringify([sbc.id, sbc.formation, sbc.desc, sbc.conditions])}|${JSON.stringify(slotsFor(sbc, formations))}|${JSON.stringify(pool)}`;
  return `sbc${SBC_SOLVER_VERSION}-${fnv(text, 0x811c9dc5).toString(16)}${fnv(text, 0x01000193).toString(16)}-${pool.length}`;
}

export function toStoredResult(result: SbcSolveResult): StoredSbcResult {
  return {
    slots: result.slots, message: result.message, unmet: result.unmet,
    solutions: result.solutions.map((s) => ({
      ids: s.players.map((p) => p.id), chemistry: s.chemistry, rating: s.rating, cost: s.cost, kind: s.kind, pool: s.pool, reused: s.reused,
    })),
  };
}

/** The stored result with whole cards again; null when a card of it is not in `byId`. */
export function fromStoredResult(stored: StoredSbcResult, byId: ReadonlyMap<string, Player>): SbcSolveResult | null {
  const solutions: SbcSolution[] = [];
  for (const s of stored.solutions) {
    const players = s.ids.map((id) => byId.get(id));
    if (players.some((p) => !p)) return null;
    solutions.push({ players: players as Player[], chemistry: s.chemistry, rating: s.rating, cost: s.cost, kind: s.kind, pool: s.pool, reused: s.reused });
  }
  return { slots: stored.slots, solutions, message: stored.message, unmet: stored.unmet };
}

/** Solves one SBC the way the SBC page does (default seed and iterations) and returns the entry to store. */
export function solveSbcEntry(
  players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
): SbcSolutionEntry {
  const result = solveSbc(sbcPool(players, sbc), formations, sbc, options);
  return { key: sbcInputKey(players, formations, sbc, options), result: toStoredResult(result) };
}

/** The file from per-SBC entries (ids in numeric order, so the same data always gives the same bytes). */
export function buildSolutionsFile(entries: ReadonlyMap<number, SbcSolutionEntry>, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS): SbcSolutionsFile {
  const sorted = [...entries.entries()].sort((a, b) => a[0] - b[0]);
  return {
    fileVersion: SBC_SOLUTIONS_FILE_VERSION, solverVersion: SBC_SOLVER_VERSION, seed: options.seed, iterations: options.iterations,
    entries: Object.fromEntries(sorted.map(([id, entry]) => [String(id), entry])),
  };
}

/** The stored result for this SBC when the file is of this solver and its key matches the inputs in hand; else null. */
export function lookupSbcSolution(
  file: unknown, players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
): StoredSbcResult | null {
  const f = file as SbcSolutionsFile | null;
  if (!f || typeof f !== 'object' || f.fileVersion !== SBC_SOLUTIONS_FILE_VERSION || f.solverVersion !== SBC_SOLVER_VERSION) return null;
  if (f.seed !== options.seed || f.iterations !== options.iterations) return null;
  const entry = f.entries?.[String(sbc.id)];
  if (!entry || typeof entry.key !== 'string') return null;
  // The key ends in the pool size: a different pool is told apart without hashing every card (the UI thread pays this).
  if (!entry.key.endsWith(`-${sbcPool(players, sbc).length}`)) return null;
  return entry.key === sbcInputKey(players, formations, sbc, options) ? entry.result : null;
}
