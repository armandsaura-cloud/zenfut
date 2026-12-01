import type { Bonus, FatalMode } from './fatal';
import { winScore } from './fatal';
import type { GeneratorResult } from './optimizer';
import { resultScore } from './squadRank';

/**
 * How Best squads are compared with each other (search results, default squads, the user's squads): by what the page shows.
 * Sim = the generator's own score (wins, margin, strength, all measured on the same 2000 rivals). My Club ranks squads by
 * peak stats while it searches, but the page shows the win rate, so there the win rate (draws half) goes first and the peak
 * score only breaks ties: a Best squad is never shown with a lower win rate than the squad it replaced.
 * Both are deterministic for a given squad (fixed rivals and seed), so two squads always compare the same way.
 */
const WIN_FIRST_WEIGHT = 1e6;

export function bestRank(mode: FatalMode, bonuses: readonly Bonus[], result: GeneratorResult): number {
  if (!result.option || !result.formation) return Number.NEGATIVE_INFINITY;
  const base = resultScore(mode, bonuses, result);
  return mode === 'myclub' ? WIN_FIRST_WEIGHT * winScore(result.option.stats) + base : base;
}

/** The better of two results (the first one when they rank the same, so a known squad is never replaced by a tie). */
export const bestRanked = (
  a: GeneratorResult, b: GeneratorResult | null | undefined, rank: (r: GeneratorResult) => number,
): GeneratorResult => (b && rank(b) > rank(a) ? b : a);
