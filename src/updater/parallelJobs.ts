import type { FatalData } from '../data/types';
import { runSquadsParallel, serveSquadTask, type ParallelRun } from '../engine/parallelSquads';
import type { SquadPlan, SquadTask } from '../engine/squadPlan';
import type { FatalMode } from '../engine/fatal';
import type { PoolReply, PoolRequest, SpawnPoolWorker } from '../engine/taskPool';
import { type BestSquadsJob, planBestSquadsJob } from './bestSquadsJob';
import { type FatalSquadsJob, planFatalSquadsJob } from './fatalSquadsJob';
import { type PersonalFatalJob, planPersonalFatalJob } from './personalFatal';

/**
 * The headless jobs (default squads, personal squads, Best) on several worker threads. The thread that calls
 * runJobParallel only plans and assembles; every worker (electron/fatalSquadsWorker.cjs) builds the same plan once
 * with createJobSolver and then solves the (mode, index) tasks it is handed.
 */
export type JobKind = 'default' | 'personal' | 'best';
type AnyJob = FatalSquadsJob | PersonalFatalJob | BestSquadsJob;
type AnyPlan = SquadPlan<unknown, unknown>;

function planOf(kind: JobKind, job: AnyJob): AnyPlan {
  if (kind === 'best') return planBestSquadsJob(job as BestSquadsJob) as AnyPlan;
  return (kind === 'personal' ? planPersonalFatalJob(job as PersonalFatalJob) : planFatalSquadsJob(job)) as AnyPlan;
}

/** What a worker needs: the job without the resume file; only Best uses the defaults while searching (its fallback). */
const workerJob = (kind: JobKind, job: AnyJob): AnyJob => ({ ...job, resume: undefined, ...(kind === 'best' ? {} : { defaults: undefined }) });

export interface JobRunOptions {
  /** Worker threads (see poolSize). */
  size: number;
  /** Creates one worker thread already initialised with (kind, workerJobData). */
  spawn: (kind: JobKind, job: AnyJob) => SpawnPoolWorker<SquadTask, unknown>;
  /** Each plantilla as soon as it is done (the known ones first, for the personal squads; computed ones only for Best/default). */
  onEntry?: (mode: FatalMode, index: number, entry: unknown) => void;
  onProgress?: (done: number, total: number, phase: string, fraction: number) => void;
}

export function runJobParallel(kind: JobKind, job: AnyJob, options: JobRunOptions): ParallelRun<unknown> {
  const plan = planOf(kind, job);
  return runSquadsParallel({
    fatal: job.fatal as FatalData, plan, size: options.size, spawn: options.spawn(kind, workerJob(kind, job)),
    announceKnown: kind === 'personal', onEntry: options.onEntry, onProgress: options.onProgress,
  });
}

/** Worker side: the function that answers one task message (builds the plan once, when the worker starts). */
export function createJobSolver(kind: JobKind, job: AnyJob): (request: PoolRequest<SquadTask>, reply: (m: PoolReply<unknown>) => void) => void {
  const plan = planOf(kind, job);
  return (request, reply) => serveSquadTask(plan, request, reply);
}
