/** Entry of the updater bundle used by the Electron main process (npm run build:updater → dist/updater.cjs). */
export {
  completeFatalSquads, isActive, readState, rollback, runUpdate, type FatalCompletion, type RunResult, type RunnerIO, type UpdateState,
} from './runner';
export { checkPackage, installPackage, runUpdateWithPackage, type DataPackage, type PackageOutcome, type PackageWanted } from './packageInstall';
export { isTaskDisabled, isTaskOutdated, TASK_NAME, taskXml } from './schedule';
export { computeFatalSquadsJob, fatalSquadsJobKey, type FatalSquadsJob } from './fatalSquadsJob';
export { computePersonalFatal, planPersonalFatal, type PersonalFatalJob } from './personalFatal';
export { completeFromPartial, emptyPartialFatal, fatalFileState, readPartialFatal, withPartialEntry } from '../engine/fatalSquads';
export { bestSquadsJobKey, computeBestSquadsJob, type BestSquadsJob } from './bestSquadsJob';
export { bestSeedsFromFiles, type BestSeeds } from '../engine/bestSquads';
export { emptyPartialBest, readPartialBest, withPartialBestEntry } from '../engine/bestFile';
export { createJobSolver, runJobParallel, type JobKind } from './parallelJobs';
export { poolSize, runPool } from '../engine/taskPool';
// The SBC solutions the app precomputes itself when no GitHub package brought them (electron/sbcPrecompute.cjs).
export { createSbcSolver, type SbcJob } from '../daily/sbcJob';
export { buildSolutionsFile, listSbcs, planSbcReuse, todayUtc } from '../engine/sbcSolutions';
export { rowsToPlayers } from '../data/store';
export { assertAllowedUrl, cleanText, isAllowedUrl, isSafeId } from './safeInput';
