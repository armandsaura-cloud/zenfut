import { sortPlayers, type IndexedPlayer, type SortDir, type SortKey } from './playerFilters';

/** Every column of the player table can be sorted (stats, text columns and the card origin). */
export type TableSortKey = SortKey;

const ASCENDING_FIRST: readonly TableSortKey[] = ['name', 'pos', 'nation', 'league', 'club', 'rarity', 'origin'];

/** First click on a text column (or origin: Packs first) sorts ascending, on a numeric column highest first. */
export const defaultDirection = (key: TableSortKey): SortDir => (ASCENDING_FIRST.includes(key) ? 'asc' : 'desc');

export interface SortState { key: TableSortKey; dir: SortDir }

export const DEFAULT_SORT: SortState = { key: 'rating', dir: 'desc' };

/** Clicking the active column flips its direction, any other column starts at its default direction. */
export function nextSort(current: SortState, key: TableSortKey): SortState {
  if (current.key !== key) return { key, dir: defaultDirection(key) };
  return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
}

/** Stable sort; the origin column (only 3 values) keeps rating-descending order inside each group. Input is untouched. */
export function sortTable(list: IndexedPlayer[], key: TableSortKey, dir: SortDir): IndexedPlayer[] {
  if (key !== 'origin') return sortPlayers(list, key, dir);
  return sortPlayers(sortPlayers(list, 'rating', 'desc'), 'origin', dir);
}

export type StatTier = 't90' | 't80' | 't70' | 't60' | 't0';

/** Colour bucket of a stat value (FUTBIN-like thresholds). */
export function statTier(value: number): StatTier {
  if (value >= 90) return 't90';
  if (value >= 80) return 't80';
  if (value >= 70) return 't70';
  if (value >= 60) return 't60';
  return 't0';
}
