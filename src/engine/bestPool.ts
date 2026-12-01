import type { EvoData, LtmData, Player } from '../data/types';
import { eliteStages } from './evolutions';

/**
 * The "Best" pool: every card of the game as it plays at its best, whatever the user owns.
 *   - LTM cards at their MAX rating (applied per plantilla with ltmCardsForCap, so a maxed card plays at the cap).
 *   - No standard evos (user's decision, 26-11-2026: evolved versions of every eligible card made the search, and above
 *     all the "one card per evo" repair, take hours). `additions` stays in the shape for the repair code, always empty.
 *   - ELITE evos: their stage cards are game cards already. The final stage beats the intermediate ones, so those are left
 *     out, EXCEPT under a rating cap: when the final stage is above the cap, the best stage the cap allows is the best
 *     card of its chain and must stay in the pool (bug of BEST_VERSION <= 3: the stages were left out for every cap, so
 *     the Best of a capped plantilla could not use e.g. a 90-rated stage the default squad had, and ended below it).
 * Everything else is the normal pool (every card of players.json, rated within the plantilla's cap).
 */

/** Bump when the Best pool or its repair rules change, so old files are recomputed. */
export const BEST_VERSION = 4;

/** Why a card of a Best squad is not a plain game card. */
export type BestTag =
  | { kind: 'evo'; evoId: number; evoName: string }
  | { kind: 'elite'; evoName: string }
  | { kind: 'ltm'; rating: number };

export interface BestPool {
  /** Extra cards beyond the game's (none since BEST_VERSION 3: no standard evos). */
  additions: Player[];
  /** Every intermediate elite stage card (the ones left out when no cap applies, i.e. when the final stage is playable). */
  excludeIds: string[];
  /** The intermediate stage cards to leave out under this rating cap: all of them except the best stage the cap allows. */
  excludeFor: (cap: number) => string[];
  /** Elite final stages (kind elite), by card id. */
  tags: Map<string, BestTag>;
  /** Every LTM card at its max rating (card id to rating). */
  ltmRatings: Record<string, number>;
}

export function buildBestPool(players: readonly Player[], evos: EvoData, ltm: LtmData): BestPool {
  const byId = new Map(players.map((p) => [p.id, p]));
  const tags = new Map<string, BestTag>();
  const excludeIds: string[] = [];
  const chains: Player[][] = [];
  for (const evo of evos.elite) {
    const stages = eliteStages(evo, byId);
    if (stages.length < 2) continue;
    // The final stage and every intermediate one are elite-evolved cards (the base card, stage 0, is a plain game card).
    stages.slice(1).forEach((card) => tags.set(card.id, { kind: 'elite', evoName: evo.name }));
    excludeIds.push(...stages.slice(1, -1).map((p) => p.id));
    chains.push(stages);
  }
  const excludeFor = (cap: number): string[] => chains.flatMap((stages) => {
    const playable = stages.reduce((last, card, i) => (card.rating <= cap ? i : last), -1);
    return stages.slice(1, -1).filter((_, i) => i + 1 !== playable).map((p) => p.id);
  });
  const ltmRatings = Object.fromEntries(ltm.cards.map((c) => [c.id, c.maxRating]));
  return { additions: [], excludeIds, excludeFor, tags, ltmRatings };
}
