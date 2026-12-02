import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc } from '../data/types';
import { solveSbcEntry, type SbcSolutionEntry } from '../engine/sbcSolutions';
import type { PoolReply, PoolRequest } from '../engine/taskPool';
import type { PlayersFile } from '../updater/buildUpdate';

/**
 * The SBC solutions on worker threads: one task per SBC, the same pure solver the app's SBC page runs. `solvedAt` is the
 * day (YYYY-MM-DD) written in the frozen entries of this run (default: today, UTC).
 */
export interface SbcJob { players: PlayersFile; formations: Formation[]; sbcs: Sbc[]; solvedAt?: string }
export interface SbcTask { sbcId: number }

/** Worker side: answers one { sbcId } task with the entry to store (never throws). */
export function createSbcSolver(job: SbcJob): (request: PoolRequest<SbcTask>, reply: (m: PoolReply<SbcSolutionEntry>) => void) => void {
  const players: Player[] = rowsToPlayers(job.players.cols, job.players.rows);
  const byId = new Map(job.sbcs.map((s) => [s.id, s]));
  return (request, reply) => {
    try {
      const sbc = byId.get(request.task.sbcId);
      if (!sbc) throw new Error(`SBC ${request.task.sbcId} desconocido`);
      reply({ type: 'poolDone', id: request.id, result: solveSbcEntry(players, job.formations, sbc, undefined, job.solvedAt) });
    } catch (err) {
      reply({ type: 'poolError', id: request.id, message: err instanceof Error ? err.message : String(err) });
    }
  };
}
