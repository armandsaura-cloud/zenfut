import type { Formation, Player } from '../data/types';
import type { Bonus, FatalMode, WinStats } from './fatal';

/**
 * Squad generator: maximise the simulated FATAL win rate under hard constraints
 * (chemistry 33, valid positions, per-player OVR range, one card per real player, icon limit).
 * Score = wins, then goal/point margin, then squad strength (fatal.fitnessScore). Search = chemistry-33 seeds, simulated
 * annealing, then a final polish (polish.ts: best swap per slot, no card left that another beats in all it uses).
 * With no formation given, every formation is compared and the best one is kept.
 * With locked players, chemistry 33 stops being a hard rule: the most chemistry possible comes first, then wins.
 */
export interface GeneratorInput {
  /** null = pick the best formation automatically. */
  formation: Formation | null;
  ovrMin: number;
  ovrMax: number;
  bonuses: Bonus[];
  mode: FatalMode;
  opponentMaxOvr: number;
  /** Cards that replace the original ones in the user's pool only (LTM cards at their saved rating). */
  poolOverrides?: readonly Player[];
  /** Extra cards in the user's pool only (evolved cards: the original stays too; one card per real player still holds). */
  poolAdditions?: readonly Player[];
  /** Card ids the user does not own: never in the user's pool (the rivals still use them). */
  excludeIds?: readonly string[];
  /** At most this many icons in the squad (and in each rival squad): Fatal My Club plantillas with a rating cap allow 5. */
  maxIcons?: number;
  /** Cards that must be in the squad (the user's locks, at most 11, one per real player). */
  locked?: readonly Player[];
  seed?: number;
  iterations?: number;
  /**
   * Known squads (cards in slot order of the named formation, cards taken from this pool) the search starts from, next to its
   * own chemistry-33 seeds: the best of them is a floor the annealing and the polish can only improve on. A start that is not
   * valid here (unknown formation, repeated real player, chemistry below 33, too many icons, locked cards missing) is ignored.
   */
  warmStarts?: readonly WarmStart[];
}

/** A squad to start from: the formation by name and its 11 cards in slot order. */
export interface WarmStart { formation: string; players: readonly Player[] }

export interface SquadOption { players: Player[]; chemistry: number; rating: number; stats: WinStats }
export interface GeneratorResult {
  option: SquadOption | null;
  /** Formation of the squad (the one picked automatically, or the one given). */
  formation: Formation | null;
  formationsTried: number;
  message: string | null;
}
export type ProgressFn = (phase: string, fraction: number) => void;
