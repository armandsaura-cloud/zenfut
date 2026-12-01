import type { Formation, Player } from '../data/types';
import type { Bonus, FatalMode, WinStats } from '../engine/fatal';
import type { GeneratorInput } from '../engine/optimizer';
import type { Pack } from '../engine/packSearch';

/** What the pack search needs to build the generator's rivals (inside the worker, so the page never freezes). */
export interface RivalSource {
  players: Player[];
  formations: Formation[];
  input: GeneratorInput;
}

export interface PacksRequest {
  type: 'searchPacks';
  rivals: RivalSource;
  pool: readonly Player[];
  slots: readonly string[];
  /** The squad with null in the removed slots. */
  squad: readonly (Player | null)[];
  bonuses: readonly Bonus[];
  mode: FatalMode;
  maxIcons?: number;
  /** Removed cards of this squad + cards the user does not own: no pack uses them. */
  excludeIds?: readonly string[];
  /** The squad before removing cards: its win rate is measured like the packs' (to compare them). */
  current?: readonly Player[];
  /**
   * Also look for "global combinations" that change other cards too (engine/globalSearch). Needs `current`. Only the
   * ones better than the best plain pack are sent. With `packsToo: false` only that search runs (one removed card).
   */
  global?: boolean;
  packsToo?: boolean;
  /** Slots that never change (the user's locks). */
  lockedSlots?: readonly number[];
}

/** Win-rate change of each replacement of one slot (Sim), measured like the squad's own win rate. */
export interface ImpactRequest {
  type: 'impact';
  rivals: RivalSource;
  slots: readonly string[];
  /** The full squad as it is (the card in `slot` is the one removed). */
  squad: readonly Player[];
  slot: number;
  options: readonly Player[];
  bonuses: readonly Bonus[];
  mode: FatalMode;
}

export type WorkerRequest = PacksRequest | ImpactRequest;

export type PacksMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'packs'; packs: Pack[]; current: WinStats | null }
  | { type: 'impact'; deltas: Record<string, number> }
  | { type: 'globalProgress'; fraction: number }
  | { type: 'global'; packs: Pack[] }
  | { type: 'error'; message: string };
