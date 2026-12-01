import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, Formation, LtmData } from '../data/types';
import { bestSquadsKey, type BestEntry, type BestSquadsFile } from '../engine/bestFile';
import { computeBestSquads, planBestSquads, type BestSeeds } from '../engine/bestSquads';
import type { SquadPlan } from '../engine/squadPlan';
import type { FatalMode } from '../engine/fatal';
import { fatalSquadsKey } from '../engine/fatalSquads';
import type { PlayersFile } from './buildUpdate';

/**
 * The "Best" squads from the data files as they are on disk (players.json is columnar). Used by the daily update (in a
 * worker thread, see electron/fatalSquadsWorker.cjs) and by `npm run build:best` (tools/fatal_best.cjs).
 */
export interface BestSquadsJob {
  players: PlayersFile;
  formations: Formation[];
  fatal: FatalData;
  evos: EvoData;
  ltm: LtmData;
  /** A partial file of the same key from an earlier run (its finished plantillas are not computed again). */
  resume?: unknown;
  /** fatal_squads.json of the same data: no Best squad ends up below its default squad. */
  defaults?: unknown;
  /** Squads known to be good per plantilla (bestSeedsFromFiles): no Best squad ends up below an eligible one. Plain JSON. */
  seeds?: BestSeeds;
}

/** The key a fatal_best.json computed from these files must carry (same as the app derives from the loaded data). */
export const bestSquadsJobKey = (job: Pick<BestSquadsJob, 'players' | 'fatal' | 'evos' | 'ltm'>): string =>
  bestSquadsKey(fatalSquadsKey(rowsToPlayers(job.players.cols, job.players.rows), job.fatal), job.evos, job.ltm);

export const computeBestSquadsJob = (
  job: BestSquadsJob, onEntry?: (mode: FatalMode, index: number, entry: BestEntry) => void,
  onProgress?: (done: number, total: number, phase: string, fraction: number) => void,
): BestSquadsFile =>
  computeBestSquads(rowsToPlayers(job.players.cols, job.players.rows), job.formations, job.fatal, job.evos, job.ltm, {
    resume: job.resume, defaults: job.defaults, seeds: job.seeds, onEntry, onProgress,
  });

/** The plan of the Best squads (the Best pool is only built when a plantilla is searched). */
export const planBestSquadsJob = (job: BestSquadsJob): SquadPlan<BestEntry, BestSquadsFile> =>
  planBestSquads(rowsToPlayers(job.players.cols, job.players.rows), job.formations, job.fatal, job.evos, job.ltm, {
    resume: job.resume, defaults: job.defaults, seeds: job.seeds,
  });
