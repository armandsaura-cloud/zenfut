import type { Lookups, Player } from '../../data/types';
import { eliteStages, totalPoints } from '../../engine/evolutions';
import { requirementText } from './evoText';
import { topEvolved, type EvoEntry, type EvolvedPair } from './evoView';

/** How many requirements a standard evo tile lists before "+N más". */
export const TILE_REQS = 2;

export type EvoKind = EvoEntry['kind'];

export interface EvoTabCounts { elite: number; standard: number }

/** Number of evolutions of each kind (the counters in the tab labels). */
export function countByKind(entries: readonly EvoEntry[]): EvoTabCounts {
  return entries.reduce<EvoTabCounts>(
    (acc, e) => ({ ...acc, [e.kind]: acc[e.kind] + 1 }),
    { elite: 0, standard: 0 },
  );
}

/** The tab to open first: player evos (the game shows them first), else "a tu elección". */
export const defaultKind = (counts: EvoTabCounts): EvoKind => (counts.elite > 0 ? 'elite' : 'standard');

export interface RequirementSummary { shown: { label: string; value: string }[]; more: number }

/** Up to `max` requirements as label/value, plus how many were left out. */
export function summarizeRequirements(entry: EvoEntry, lookups: Lookups, max = TILE_REQS): RequirementSummary {
  const reqs = entry.standard?.requirements ?? [];
  return { shown: reqs.slice(0, max).map((r) => requirementText(r, lookups)), more: Math.max(0, reqs.length - max) };
}

export interface EliteSummary { base: Player | null; final: Player | null }

/** First and last stage card of an elite evo (null when the chain is incomplete or the entry is not elite). */
export function eliteSummary(entry: EvoEntry, byId: ReadonlyMap<string, Player>): EliteSummary {
  const stages = entry.elite ? eliteStages(entry.elite, byId) : [];
  return { base: stages[0] ?? null, final: stages[stages.length - 1] ?? null };
}

/** "N pts" label of an evolution. */
export const pointsLabel = (entry: EvoEntry): string => `${totalPoints(entry.points)} pts`;

/** "N cartas elegibles" with the singular handled. */
export const eligibleLabel = (count: number): string => `${count} ${count === 1 ? 'carta elegible' : 'cartas elegibles'}`;

/**
 * The card each standard evo shows on its tile: its #1 eligible card in the General ranking, at the last level.
 * Evos with no eligible card (or elite ones, which show their final stage card) have no entry.
 */
export function representativePairs(
  entries: readonly EvoEntry[], eligible: ReadonlyMap<string, readonly Player[]>, byId: ReadonlyMap<string, Player>,
): Map<string, EvolvedPair> {
  const pairs = new Map<string, EvolvedPair>();
  for (const entry of entries) {
    if (!entry.standard) continue;
    const best = topEvolved(entry, eligible.get(entry.key) ?? [], byId, 1, 'general')[0];
    if (best) pairs.set(entry.key, best);
  }
  return pairs;
}
