import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation } from '../data/types';
import { computeFatalSquads, fatalSquadsKey, planFatalSquads, type FatalSquadEntry, type FatalSquadsFile } from '../engine/fatalSquads';
import type { SquadPlan } from '../engine/squadPlan';
import type { PlayersFile } from './buildUpdate';

/**
 * The automatic Fatal squads from the data files as they are on disk (players.json is columnar). Used by the daily
 * update (in a worker thread, see electron/fatalSquadsWorker.cjs) and by `npm run build:fatal` (tools/fatal_squads.cjs).
 */
export interface FatalSquadsJob { players: PlayersFile; formations: Formation[]; fatal: FatalData }

/** The key a fatal_squads.json computed from these files must carry (same as the app computes from the loaded data). */
export const fatalSquadsJobKey = (job: Pick<FatalSquadsJob, 'players' | 'fatal'>): string =>
  fatalSquadsKey(rowsToPlayers(job.players.cols, job.players.rows), job.fatal);

export const computeFatalSquadsJob = (job: FatalSquadsJob): FatalSquadsFile =>
  computeFatalSquads(rowsToPlayers(job.players.cols, job.players.rows), job.formations, job.fatal);

/** The plan of the default squads (what each worker thread solves from). */
export const planFatalSquadsJob = (job: FatalSquadsJob): SquadPlan<FatalSquadEntry, FatalSquadsFile> =>
  planFatalSquads(rowsToPlayers(job.players.cols, job.players.rows), job.formations, job.fatal);
