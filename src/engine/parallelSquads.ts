import type { FatalData } from '../data/types';
import type { FatalMode } from './fatal';
import { allSquadTasks, type SquadPlan, type SquadTask } from './squadPlan';
import { runPool, type PoolReply, type PoolRequest, type PoolRun, type SpawnPoolWorker } from './taskPool';

/**
 * The plantillas of a plan solved by several workers at once. The caller thread only decides which plantillas are
 * missing (`plan.known`) and assembles the file; each worker holds its own copy of the plan and solves what it is given.
 */
export interface ParallelOptions<E, F> {
  fatal: FatalData;
  plan: Pick<SquadPlan<E, F>, 'total' | 'known' | 'assemble'>;
  size: number;
  spawn: SpawnPoolWorker<SquadTask, E>;
  /** True = onEntry is also called for the known entries (resumed / reused), as the sequential computation does. */
  announceKnown: boolean;
  onEntry?: (mode: FatalMode, index: number, entry: E) => void;
  /**
   * `done` = plantillas finished (known ones included); `fraction` = the sum of the progress (0..1) of the plantillas
   * being solved right now, so (done + fraction) / total is the overall progress.
   */
  onProgress?: (done: number, total: number, phase: string, fraction: number) => void;
}
export interface ParallelRun<F> { promise: Promise<F>; cancel(): void }

const taskKey = (t: SquadTask): string => `${t.mode}:${t.index}`;

export function runSquadsParallel<E, F>(options: ParallelOptions<E, F>): ParallelRun<F> {
  const { fatal, plan } = options;
  const entries: Record<FatalMode, (E | null)[]> = {
    sim: fatal.sim.plantillas.map(() => null), myclub: fatal.myclub.plantillas.map(() => null),
  };
  const pending: SquadTask[] = [];
  const fractions = new Map<string, number>();
  let done = 0;
  const report = (phase: string) => {
    const running = [...fractions.values()].reduce((a, b) => a + b, 0);
    options.onProgress?.(done, plan.total, phase, Math.min(running, plan.total - done));
  };
  const settleKnown = () => {
    for (const task of allSquadTasks(fatal)) {
      const known = plan.known(task.mode, task.index);
      if (known === null) {
        pending.push(task);
        continue;
      }
      entries[task.mode][task.index] = known;
      if (options.announceKnown) options.onEntry?.(task.mode, task.index, known);
      done += 1;
    }
    report('Listo');
  };
  try {
    settleKnown();
  } catch (err) {
    return { promise: Promise.reject(err), cancel: () => undefined };
  }
  const poolRun: PoolRun = runPool<SquadTask, E>({
    tasks: pending, size: options.size, spawn: options.spawn,
    onProgress: (task, phase, fraction) => {
      fractions.set(taskKey(task), Math.min(Math.max(fraction, 0), 1));
      report(phase);
    },
    onResult: (task, entry) => {
      entries[task.mode][task.index] = entry;
      fractions.delete(taskKey(task));
      done += 1;
      options.onEntry?.(task.mode, task.index, entry);
      report('Listo');
    },
  });
  return {
    promise: poolRun.promise.then(() => plan.assemble({ sim: entries.sim as E[], myclub: entries.myclub as E[] })),
    cancel: () => poolRun.cancel(),
  };
}

/** Worker side: solves one task of the plan and replies (progress, then the entry or the error). Never throws. */
export function serveSquadTask<E, F>(
  plan: Pick<SquadPlan<E, F>, 'compute'>, request: PoolRequest<SquadTask>, reply: (message: PoolReply<E>) => void,
): void {
  try {
    const { mode, index } = request.task;
    const result = plan.compute(mode, index, (phase, fraction) => reply({ type: 'poolProgress', id: request.id, phase, fraction }));
    reply({ type: 'poolDone', id: request.id, result });
  } catch (err) {
    reply({ type: 'poolError', id: request.id, message: err instanceof Error ? err.message : String(err) });
  }
}
