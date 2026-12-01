import type { FatalData } from '../data/types';
import type { FatalMode } from './fatal';

/**
 * One Fatal/Best file seen as 14 independent plantillas: a plan answers, for each (mode, index), "is the entry already
 * known?" (resumed from a partial file, or reused from the default squads) and "compute it" (pure and deterministic:
 * `generate` keeps no state between calls and every plantilla uses the same fixed seed, so the order in which the
 * plantillas are solved, or the thread they run on, never changes a result).
 */
export interface SquadTask { mode: FatalMode; index: number }

export interface SquadPlan<E, F> {
  /** Key of the file this plan produces. */
  key: string;
  /** How many plantillas the file has (Sim + My Club). */
  total: number;
  /** The entry when it needs no search (resumed or reused), else null. */
  known(mode: FatalMode, index: number): E | null;
  /** Searches one plantilla. Same result whatever was computed before. */
  compute(mode: FatalMode, index: number, onProgress?: (phase: string, fraction: number) => void): E;
  /** The file from one entry per plantilla. */
  assemble(entries: Readonly<Record<FatalMode, readonly E[]>>): F;
}

export const FATAL_MODE_LIST: readonly FatalMode[] = ['sim', 'myclub'];

/** Every (mode, index) of the data, Sim first. */
export const allSquadTasks = (fatal: FatalData): SquadTask[] =>
  FATAL_MODE_LIST.flatMap((mode) => fatal[mode].plantillas.map((_, index) => ({ mode, index })));

export interface SequentialOptions<E> {
  onProgress?: (done: number, total: number, phase: string, fraction: number) => void;
  onEntry?: (mode: FatalMode, index: number, entry: E) => void;
  /** True = onEntry is also called for the entries that were known (resumed / reused). */
  announceKnown: boolean;
}

/** Solves the plantillas one after another, in order (the single-thread path; same entries as the parallel one). */
export function runPlanSequential<E, F>(fatal: FatalData, plan: SquadPlan<E, F>, options: SequentialOptions<E>): F {
  const entries: Record<FatalMode, E[]> = { sim: [], myclub: [] };
  let done = 0;
  for (const { mode, index } of allSquadTasks(fatal)) {
    const known = plan.known(mode, index);
    const entry = known ?? plan.compute(mode, index, (phase, fraction) => options.onProgress?.(done, plan.total, phase, fraction));
    entries[mode].push(entry);
    if (known === null || options.announceKnown) options.onEntry?.(mode, index, entry);
    done += 1;
    options.onProgress?.(done, plan.total, 'Listo', 1);
  }
  return plan.assemble(entries);
}
