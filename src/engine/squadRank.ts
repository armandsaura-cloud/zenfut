import { fitnessScore, myClubScore, squadStrength, toFatalCards, type Bonus, type FatalMode } from './fatal';
import type { GeneratorResult } from './optimizer';

/** The score squads are ranked by (as in generate): Sim = wins, margin, strength; My Club = the exact My Club score. */
export function resultScore(mode: FatalMode, bonuses: readonly Bonus[], result: GeneratorResult): number {
  if (!result.option || !result.formation) return Number.NEGATIVE_INFINITY;
  const cards = toFatalCards(result.formation.slots, result.option.players, bonuses);
  return mode === 'myclub' ? myClubScore(cards) : fitnessScore(result.option.stats, squadStrength(mode, result.formation.slots, cards));
}

/** The search result, or the fallback (a squad known to be valid for the same plantilla) when it scores strictly higher. */
export const betterOf = (
  found: GeneratorResult, fallback: GeneratorResult | null | undefined, score: (r: GeneratorResult) => number,
): GeneratorResult => (fallback && score(fallback) > score(found) ? fallback : found);
