import type { Player } from '../data/types';
import { makeRng } from './fatal';
import { searchPacks, type Pack, type PackSearchInput } from './packSearch';

/**
 * "Combinaciones globales": the user removed some cards; besides filling only those slots (the packs), the best squad
 * may also change cards they did NOT remove (a new striker brings another league, so a midfielder can change too).
 * Each try frees the removed slots plus 1, 2 or 3 other slots and re-optimizes them together with the pack search; the
 * removed cards never come back (excludeIds), locked slots never change. The best distinct results that really change
 * at least one other slot are returned, measured like the squad's own win rate (input.shown).
 */
export interface GlobalSearchInput extends Omit<PackSearchInput, 'squad' | 'count' | 'iterations'> {
  /** The squad before removing cards (complete). */
  current: readonly Player[];
  /** Slots the user emptied: always re-filled. */
  removed: readonly number[];
  /** Slots that never change (the user's locks). */
  fixed?: ReadonlySet<number>;
}

export const GLOBAL_RESULTS = 3;
/** Other slots freed per try, and how many tries of each size (all of the single ones). */
const SAMPLES_BY_EXTRA: Readonly<Record<number, number>> = { 2: 18, 3: 10 };
const ITERATIONS_BASE = 250;
const ITERATIONS_PER_EMPTY = 150;
const DEFAULT_SEED = 27;

/** Sets of other slots to free with the removed ones: every single slot, then samples of 2 and 3 (deterministic). */
export function extraSlotSets(size: number, removed: readonly number[], fixed: ReadonlySet<number>, seed: number): number[][] {
  const free = Array.from({ length: size }, (_, i) => i).filter((i) => !removed.includes(i) && !fixed.has(i));
  const sets: number[][] = free.map((i) => [i]);
  const rng = makeRng(seed);
  const seen = new Set<string>();
  for (const [extra, samples] of Object.entries(SAMPLES_BY_EXTRA).map(([k, v]) => [Number(k), v] as const)) {
    if (free.length < extra) continue;
    for (let tries = 0; tries < samples * 6 && sets.filter((s) => s.length === extra).length < samples; tries++) {
      const pickSet = new Set<number>();
      while (pickSet.size < extra) pickSet.add(free[Math.floor(rng() * free.length)]);
      const key = [...pickSet].sort((a, b) => a - b).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      sets.push(key.split(',').map(Number));
    }
  }
  return sets;
}

const squadKey = (squad: readonly Player[]) => squad.map((p) => p.id).join('|');

/** Slots (not among the removed ones) where `squad` has another card than `current`. */
export const extraChanges = (current: readonly Player[], squad: readonly Player[], removed: readonly number[]): number[] =>
  squad.map((p, i) => (!removed.includes(i) && p.id !== current[i].id ? i : -1)).filter((i) => i >= 0);

/** Up to GLOBAL_RESULTS squads that refill the removed slots AND change other cards, best first. */
export function searchGlobal(input: GlobalSearchInput, onProgress?: (fraction: number) => void, shouldStop?: () => boolean): Pack[] {
  const { current, removed, fixed = new Set<number>() } = input;
  const sets = extraSlotSets(current.length, removed, fixed, input.seed ?? DEFAULT_SEED);
  const found = new Map<string, Pack>();
  for (const [n, extra] of sets.entries()) {
    if (shouldStop?.()) return [];
    const holed = current.map((p, i) => (removed.includes(i) || extra.includes(i) ? null : p));
    const empties = removed.length + extra.length;
    const [best] = searchPacks(
      { ...input, squad: holed, count: 1, iterations: ITERATIONS_BASE + ITERATIONS_PER_EMPTY * empties },
      undefined, shouldStop,
    );
    if (best && extraChanges(current, best.squad, removed).length > 0) found.set(squadKey(best.squad), best);
    onProgress?.((n + 1) / sets.length);
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, GLOBAL_RESULTS);
}
