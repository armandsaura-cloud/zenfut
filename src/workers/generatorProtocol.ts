import type { FatalData, Formation, Player } from '../data/types';
import type { FatalSquadEntry, LtmChoice } from '../engine/fatalSquads';
import type { SquadTask } from '../engine/squadPlan';
import type { PoolReply, PoolRequest } from '../engine/taskPool';
import type { GeneratorInput, GeneratorResult } from '../engine/optimizer';

/** Messages exchanged between the Generator page and its Web Worker. */
export interface RunRequest {
  type: 'run';
  players: Player[];
  formations: Formation[];
  input: GeneratorInput;
}

/**
 * Fatal fallback: starts one of several workers that share the 14 automatic squads (Sim + My Club) when the precomputed file
 * does not match the data in use. After this message the worker answers PoolRequest tasks (src/engine/taskPool.ts).
 */
export interface InitFatalRequest {
  type: 'initFatal';
  players: Player[];
  formations: Formation[];
  fatal: FatalData;
  /** fatalSquadsKey of players + fatal, so the worker does not hash every card again. */
  baseKey: string;
  /** The user's LTM ratings (squads made with their LTM cards); absent = the default squads. */
  ltm?: LtmChoice;
  /** The user's evolved cards, added to their pool (the originals stay). */
  evoCards?: Player[];
  /** Card ids the user does not own: never in the squads. */
  missingIds?: string[];
  /** The default squads file: a plantilla's own squad never ends below the default one when the user can field it. */
  defaults?: unknown;
}

export type WorkerRequest = RunRequest | InitFatalRequest | PoolRequest<SquadTask>;

export type WorkerMessage =
  | { type: 'progress'; phase: string; fraction: number }
  | { type: 'result'; result: GeneratorResult }
  | { type: 'error'; message: string }
  // Fatal fallback: the answers of a worker to its PoolRequest tasks.
  | PoolReply<FatalSquadEntry>;
