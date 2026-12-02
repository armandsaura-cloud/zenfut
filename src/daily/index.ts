/** Entry of the daily-job bundle (npm run build:updater -> dist/daily.cjs): what tools/daily needs besides dist/updater.cjs. */
export { runPool, poolSize, type PoolRun } from '../engine/taskPool';
export { planBestSquadsJob, bestSquadsJobKey, type BestSquadsJob } from '../updater/bestSquadsJob';
export { interleavedTasks, mergeShards, parseOnly, parseShard, shardFile, taskId, type ShardSlots } from './squadShards';
export { createSbcSolver, type SbcJob, type SbcTask } from './sbcJob';
export {
  buildSolutionsFile, listSbcs, planSbcReuse, sbcDefinitionKey, sbcInputKey, SBC_SOLVER_VERSION, todayUtc, type SbcReusePlan, type SbcSolutionEntry,
} from '../engine/sbcSolutions';
export { rowsToPlayers } from '../data/store';
