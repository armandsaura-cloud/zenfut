import type { Player } from '../../data/types';
import { normalizeText } from '../cards/playerFilters';

/** A squad has 11 cards, so at most 11 can be locked. */
export const MAX_LOCKED = 11;
/** Matches shown by the mini search. */
export const LOCK_RESULTS = 8;
const MIN_QUERY = 2;

/**
 * locked = already ticked; free = can be ticked; out-of-range = outside the rating range (the user chose not to allow
 * it); other-version = another card of the same real player is locked; full = 11 already locked.
 */
export type LockState = 'locked' | 'free' | 'out-of-range' | 'other-version' | 'full';

export interface RatingRange { min: number; max: number }
export interface LockIndexEntry { p: Player; search: string }

/** Names normalised once (accents and case removed), so typing stays fast over 20k cards. */
export function buildLockIndex(players: readonly Player[]): LockIndexEntry[] {
  return players.map((p) => ({ p, search: normalizeText(p.name) }));
}

/** Cards whose name contains the query, best rating first; nothing until 2 letters are typed. */
export function searchLockable(index: readonly LockIndexEntry[], query: string, limit = LOCK_RESULTS): Player[] {
  const q = normalizeText(query);
  if (q.length < MIN_QUERY) return [];
  return index.filter((e) => e.search.includes(q)).map((e) => e.p)
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'es'))
    .slice(0, limit);
}

const inRange = (p: Player, range: RatingRange) => p.rating >= range.min && p.rating <= range.max;

export function lockState(p: Player, locked: readonly Player[], range: RatingRange): LockState {
  if (locked.some((l) => l.id === p.id)) return 'locked';
  if (!inRange(p, range)) return 'out-of-range';
  if (locked.some((l) => l.baseId === p.baseId)) return 'other-version';
  return locked.length >= MAX_LOCKED ? 'full' : 'free';
}

/** Tick or untick a card (ids of the locked cards); the same list comes back when the card cannot be ticked. */
export function toggleLocked(ids: readonly string[], p: Player, locked: readonly Player[], range: RatingRange): readonly string[] {
  const state = lockState(p, locked, range);
  if (state === 'locked') return ids.filter((id) => id !== p.id);
  return state === 'free' ? [...ids, p.id] : ids;
}

/** Locked cards inside the current rating range (used) and outside it (kept, shown as not used). */
export function splitByRange(locked: readonly Player[], range: RatingRange): { active: Player[]; outside: Player[] } {
  return { active: locked.filter((p) => inRange(p, range)), outside: locked.filter((p) => !inRange(p, range)) };
}
