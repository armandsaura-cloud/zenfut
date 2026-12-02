import type { Formation, Player, Sbc, SbcData } from '../data/types';
import { fnv } from './fatalSquads';
import { cardFilter, slotsFor, squadSize, type ConditionGap } from './sbcModel';
import { DEFAULT_ITERATIONS, DEFAULT_SEED, solveSbc, type SbcSolution, type SbcSolveResult, type SolutionKind } from './sbcSolver';

/**
 * Precomputed SBC solutions (sbc_solutions.json, made by the daily job tools/daily and shipped in the data package).
 *
 * Solutions are FROZEN: each SBC is solved once, with the cards that exist the day it is first solved, and that stored
 * squad is kept from then on, even when new cards come out or the solver changes. An entry is tied to the SBC definition
 * only (sbcDefinitionKey: id, formation, description, conditions, slots); a changed definition makes the old squad
 * meaningless, so only then is the SBC solved again. The full input key (sbcInputKey, which also covers the card pool and
 * the solver) is still written in every entry because app 1.31 and older accept an entry only on that key.
 * BUMP SBC_SOLVER_VERSION whenever the solver (sbcSolver.ts and what it uses) changes what it returns for the same input:
 * it applies to SBC solved after the bump; frozen entries keep the squad of the solver that made them.
 */
export const SBC_SOLVER_VERSION = 1;
/** Layout version of the file itself. */
export const SBC_SOLUTIONS_FILE_VERSION = 1;

/** A squad as stored: card ids instead of whole cards. */
export interface StoredSbcSolution {
  ids: string[]; chemistry: number; rating: number; cost: number; kind: SolutionKind; pool: string; reused: number;
}
export interface StoredSbcResult { slots: string[]; solutions: StoredSbcSolution[]; message: string | null; unmet: ConditionGap[] }
export interface SbcSolutionEntry {
  /** Full input key at solve time (definition + card pool + solver); the only check of app 1.31 and older. */
  key: string;
  /** Definition key (sbcDefinitionKey). Present = frozen entry, valid while the SBC definition is unchanged. */
  defKey?: string;
  /** Solver version that made the squad. */
  solverVersion?: number;
  /** Day (YYYY-MM-DD, UTC) the squad was solved, or upgraded from a legacy entry. */
  solvedAt?: string;
  result: StoredSbcResult;
}
export interface SbcSolutionsFile {
  fileVersion: number;
  /** Solver of the run that wrote the file (frozen entries may come from older ones, see SbcSolutionEntry.solverVersion). */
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

const hash = (text: string): string => `${fnv(text, 0x811c9dc5).toString(16)}${fnv(text, 0x01000193).toString(16)}`;
/** The SBC fields the solver reads (not the name, badge or rewards, which change without affecting the result) and its slots. */
const definitionText = (sbc: Sbc, formations: readonly Formation[]): string =>
  `${JSON.stringify([sbc.id, sbc.formation, sbc.desc, sbc.conditions])}|${JSON.stringify(slotsFor(sbc, formations))}`;

/** Fingerprint of the SBC definition alone (no cards, no solver): what a frozen entry stays valid for. */
export function sbcDefinitionKey(sbc: Sbc, formations: readonly Formation[]): string {
  return `def-${hash(definitionText(sbc, formations))}`;
}

/**
 * Fingerprint of everything one SBC solution depends on: solver version, options, the SBC definition and its card pool.
 */
export function sbcInputKey(
  players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
): string {
  const pool = sbcPool(players, sbc);
  const text = `${SBC_SOLVER_VERSION}|${options.seed}|${options.iterations}|${definitionText(sbc, formations)}|${JSON.stringify(pool)}`;
  return `sbc${SBC_SOLVER_VERSION}-${hash(text)}-${pool.length}`;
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

/** Today as YYYY-MM-DD (UTC). */
export const todayUtc = (): string => new Date().toISOString().slice(0, 10);

/** Solves one SBC the way the SBC page does (default seed and iterations) and returns the frozen entry to store. */
export function solveSbcEntry(
  players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
  solvedAt: string = todayUtc(),
): SbcSolutionEntry {
  const result = solveSbc(sbcPool(players, sbc), formations, sbc, options);
  return {
    key: sbcInputKey(players, formations, sbc, options), defKey: sbcDefinitionKey(sbc, formations), solverVersion: SBC_SOLVER_VERSION,
    solvedAt, result: toStoredResult(result),
  };
}

/** The file from per-SBC entries (ids in numeric order, so the same data always gives the same bytes). */
export function buildSolutionsFile(entries: ReadonlyMap<number, SbcSolutionEntry>, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS): SbcSolutionsFile {
  const sorted = [...entries.entries()].sort((a, b) => a[0] - b[0]);
  return {
    fileVersion: SBC_SOLUTIONS_FILE_VERSION, solverVersion: SBC_SOLVER_VERSION, seed: options.seed, iterations: options.iterations,
    entries: Object.fromEntries(sorted.map(([id, entry]) => [String(id), entry])),
  };
}

/** The entry of this SBC in an unvalidated file of this layout, or null. */
function entryOf(file: unknown, sbc: Sbc): SbcSolutionEntry | null {
  const f = file as Partial<SbcSolutionsFile> | null;
  if (!f || typeof f !== 'object' || f.fileVersion !== SBC_SOLUTIONS_FILE_VERSION) return null;
  const entry = f.entries?.[String(sbc.id)];
  return entry && typeof entry === 'object' ? entry : null;
}

/** A legacy entry (no defKey) counts only for the solver and options of today: the old full-key rule. */
function legacyFileMatches(file: unknown, options: SbcSolveOptions): boolean {
  const f = file as SbcSolutionsFile;
  return f.solverVersion === SBC_SOLVER_VERSION && f.seed === options.seed && f.iterations === options.iterations;
}

/**
 * The stored result for this SBC, or null. A frozen entry (with defKey) counts while the SBC definition is the same,
 * whatever the cards, solver version or options; a legacy entry only when its full key matches the inputs in hand.
 * The caller still needs every stored card (fromStoredResult gives null otherwise, and the page solves as usual).
 */
export function lookupSbcSolution(
  file: unknown, players: readonly Player[], formations: readonly Formation[], sbc: Sbc, options: SbcSolveOptions = DEFAULT_SBC_OPTIONS,
): StoredSbcResult | null {
  const entry = entryOf(file, sbc);
  if (!entry) return null;
  if (typeof entry.defKey === 'string') return entry.defKey === sbcDefinitionKey(sbc, formations) ? entry.result : null;
  if (!legacyFileMatches(file, options) || typeof entry.key !== 'string') return null;
  // The key ends in the pool size: a different pool is told apart without hashing every card (the UI thread pays this).
  if (!entry.key.endsWith(`-${sbcPool(players, sbc).length}`)) return null;
  return entry.key === sbcInputKey(players, formations, sbc, options) ? entry.result : null;
}

/** True when the stored result is well formed and every card of it is still in the data. */
function cardsExist(result: unknown, byId: ReadonlyMap<string, Player>): boolean {
  const solutions = (result as StoredSbcResult | null)?.solutions;
  return Array.isArray(solutions) && solutions.every((s) => Array.isArray(s?.ids) && s.ids.every((id) => byId.has(id)));
}

export interface SbcReusePlan {
  /** SBC id -> entry to keep (frozen as it was, or a legacy entry upgraded to frozen). */
  entries: Map<number, SbcSolutionEntry>;
  /** SBC ids to solve now with today's cards (new SBC, changed definition, missing card, no usable entry). */
  pending: number[];
  /** How many of `entries` are legacy entries upgraded without solving. */
  upgraded: number;
}

/**
 * The daily job's choice for every SBC: keep the stored squad or solve it now. `files` are earlier sbc_solutions.json
 * contents (unvalidated), newest first; the first usable entry of an SBC wins. Usable = an entry with at least one squad
 * and: a frozen entry of the same definition whose cards all still exist, or a legacy entry whose full key still matches today's inputs (then it is
 * upgraded to a frozen one dated `today`, keeping its squad). Never solves anything.
 */
export function planSbcReuse(
  files: readonly unknown[], players: readonly Player[], formations: readonly Formation[], sbcs: readonly Sbc[], today: string,
): SbcReusePlan {
  const byId = new Map(players.map((p) => [p.id, p]));
  const entries = new Map<number, SbcSolutionEntry>();
  const pending: number[] = [];
  let upgraded = 0;
  for (const sbc of sbcs) {
    const defKey = sbcDefinitionKey(sbc, formations);
    let fullKey: string | null = null; // costly (hashes the pool): only for legacy entries
    let kept: SbcSolutionEntry | null = null;
    for (const file of files) {
      const entry = entryOf(file, sbc);
      // A day without any squad is not a solution to freeze: it is tried again until one is found (then it stays).
      if (!entry || !cardsExist(entry.result, byId) || !(entry.result.solutions?.length > 0)) continue;
      if (typeof entry.defKey === 'string') {
        if (entry.defKey === defKey) { kept = entry; break; }
        continue;
      }
      fullKey ??= sbcInputKey(players, formations, sbc);
      if (legacyFileMatches(file, DEFAULT_SBC_OPTIONS) && entry.key === fullKey) {
        kept = { key: entry.key, defKey, solverVersion: SBC_SOLVER_VERSION, solvedAt: today, result: entry.result };
        upgraded += 1;
        break;
      }
    }
    if (kept) entries.set(sbc.id, kept);
    else pending.push(sbc.id);
  }
  return { entries, pending, upgraded };
}
