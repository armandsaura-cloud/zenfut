import type { Player } from '../../data/types';

/** How many new cards the home screen shows. */
export const NEW_PLAYERS_COUNT = 6;

/**
 * The newest cards in the game: `date` is the game's release index (0 = base card, higher = released later).
 * Latest release first, best rating first inside a release; older releases fill up to `count`. Input is untouched.
 */
export function newestPlayers(players: readonly Player[], count = NEW_PLAYERS_COUNT): Player[] {
  return players
    .filter((p) => p.date > 0)
    .sort((a, b) => b.date - a.date || b.rating - a.rating)
    .slice(0, count);
}

/** Card id -> ISO date the app's data first contained the card (data/first_seen.json). */
export type FirstSeen = Readonly<Record<string, string>>;

/** A card counts as new for this many days after the app first saw it. */
export const NEW_DAYS = 7;
/** Cards shown (best rating first) when nothing was added inside the window. */
export const FALLBACK_COUNT = 20;
/** Cards shown big (with the game stats) on the home screen. */
export const BIG_COUNT = 5;
/** Cards on screen with the "Todas" chip: the big ones plus the small ones. */
export const ALL_CHIP_LIMIT = 20;
const DAY_MS = 86_400_000;

/** Reads first_seen.json defensively: anything that is not a map of id -> parsable date becomes `{}` / is dropped. */
export function parseFirstSeen(raw: unknown): FirstSeen {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof at === 'string' && Number.isFinite(Date.parse(at))) out[id] = at;
  }
  return out;
}

export interface NewCards {
  /** Best rating first (ties: seen most recently first). */
  players: Player[];
  /** True when nothing was added inside the window and these are just the latest cards. */
  fallback: boolean;
}

/**
 * The home screen list: cards first seen within the last NEW_DAYS days, best rating first. When there are none, the
 * FALLBACK_COUNT most recently seen cards (or, with no first-seen data at all, the latest releases), still by rating.
 */
export function newCards(players: readonly Player[], firstSeen: FirstSeen, now: Date): NewCards {
  const seen = (p: Player) => Date.parse(firstSeen[p.id] ?? '');
  const known = players.filter((p) => Number.isFinite(seen(p)));
  const byRating = (a: Player, b: Player) => b.rating - a.rating || seen(b) - seen(a) || a.id.localeCompare(b.id);
  const since = now.getTime() - NEW_DAYS * DAY_MS;
  const recent = known.filter((p) => seen(p) >= since && seen(p) <= now.getTime() + DAY_MS);
  if (recent.length > 0) return { players: recent.sort(byRating), fallback: false };
  const latest = known.length > 0
    ? [...known].sort((a, b) => seen(b) - seen(a) || b.rating - a.rating).slice(0, FALLBACK_COUNT)
    : newestPlayers(players, FALLBACK_COUNT);
  return { players: latest.sort(byRating), fallback: true };
}

export interface RarityChip { color: string; count: number }

/** One chip per rarity present in the list, most cards first (ties: rarity id, so the order is stable). */
export function rarityChips(list: readonly Player[]): RarityChip[] {
  const counts = new Map<string, number>();
  for (const p of list) counts.set(p.color, (counts.get(p.color) ?? 0) + 1);
  return [...counts].map(([color, count]) => ({ color, count }))
    .sort((a, b) => b.count - a.count || a.color.localeCompare(b.color));
}

export interface HomeSections { big: Player[]; small: Player[] }

/** "Todas" (color null): the best 20 (5 big + 15 small). A specific rarity: all its cards (5 big + the rest small). */
export function homeSections(list: readonly Player[], color: string | null): HomeSections {
  const shown = color === null ? list.slice(0, ALL_CHIP_LIMIT) : list.filter((p) => p.color === color);
  return { big: shown.slice(0, BIG_COUNT), small: shown.slice(BIG_COUNT) };
}
