/** Pure helpers for the Jugadores filter dropdowns: featured-first ordering, club-by-league and per-rarity card design. */

/** Featured nations (EA ids: ARG, BRA, ESP, GER, ENG, ITA, FRA, POR). Shown first, alphabetically by displayed name. */
export const FEATURED_NATION_IDS: readonly number[] = [52, 54, 45, 21, 14, 27, 18, 38];
/** Featured leagues in the order the user asked for: Premier League, LaLiga, Serie A, Ligue 1, Bundesliga. */
export const FEATURED_LEAGUE_IDS: readonly number[] = [13, 53, 31, 16, 19];
/**
 * Featured clubs (alphabetical by displayed name): Barcelona, Real Madrid, PSG, Bayern München, Borussia Dortmund,
 * Inter (the game calls it "Lombardia FC"), Napoli, AC Milan (the game: "Milano FC"), Juventus, Manchester City,
 * Manchester Utd, Liverpool, Chelsea, Arsenal, Atlético.
 */
export const FEATURED_CLUB_IDS: readonly number[] = [241, 243, 73, 21, 22, 131682, 48, 131681, 45, 10, 11, 9, 5, 1, 240];

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

interface Named { value: number; label: string }

/**
 * Featured options first, then the rest in their incoming order (callers pass them alphabetical). Featured ones are
 * flagged `featured: true`. `featuredOrder: 'alpha'` sorts them by label; 'given' keeps the order of `featuredIds`.
 * Ids not present in `options` are skipped. Returns new objects; the input is untouched.
 */
export function featuredFirst<T extends Named>(
  options: readonly T[], featuredIds: readonly number[], featuredOrder: 'alpha' | 'given',
): (T & { featured?: boolean })[] {
  const rank = new Map(featuredIds.map((id, i) => [id, i]));
  const featured = options.filter((o) => rank.has(o.value)).map((o) => ({ ...o, featured: true as const }));
  featured.sort((a, b) => (featuredOrder === 'alpha'
    ? collator.compare(a.label, b.label)
    : (rank.get(a.value) ?? 0) - (rank.get(b.value) ?? 0)));
  const rest = options.filter((o) => !rank.has(o.value));
  return [...featured, ...rest];
}

/** club id -> ids of the leagues its cards belong to (a few clubs, e.g. PSG, appear in several). */
export type ClubLeagueIndex = ReadonlyMap<number, ReadonlySet<number>>;

export function buildClubLeagueIndex(players: readonly { clubId: number; leagueId: number }[]): ClubLeagueIndex {
  const index = new Map<number, Set<number>>();
  for (const { clubId, leagueId } of players) {
    const set = index.get(clubId);
    if (set) set.add(leagueId); else index.set(clubId, new Set([leagueId]));
  }
  return index;
}

const inLeagues = (index: ClubLeagueIndex, clubId: number, leagueIds: readonly number[]): boolean => {
  const leagues = index.get(clubId);
  return leagues !== undefined && leagueIds.some((l) => leagues.has(l));
};

/** Club options restricted to the selected leagues; with no league selected the input is returned as is. */
export function clubsForLeagues<T extends { value: number }>(
  options: readonly T[], index: ClubLeagueIndex, leagueIds: readonly number[],
): readonly T[] {
  return leagueIds.length === 0 ? options : options.filter((o) => inLeagues(index, o.value, leagueIds));
}

/** Selected clubs that still belong to the selected leagues (all of them when no league is selected). */
export function pruneClubIds(clubIds: readonly number[], index: ClubLeagueIndex, leagueIds: readonly number[]): number[] {
  return leagueIds.length === 0 ? [...clubIds] : clubIds.filter((c) => inLeagues(index, c, leagueIds));
}

/** Card background most used by the cards of each rarity colour (ties: first seen), for the filter thumbnails. */
export function representativeCardBgs(players: readonly { color: string; cardBg: string }[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const { color, cardBg } of players) {
    const byBg = counts.get(color) ?? new Map<string, number>();
    byBg.set(cardBg, (byBg.get(cardBg) ?? 0) + 1);
    counts.set(color, byBg);
  }
  const best = new Map<string, string>();
  for (const [color, byBg] of counts) {
    let top = ''; let topCount = 0;
    for (const [bg, n] of byBg) if (n > topCount) { top = bg; topCount = n; }
    best.set(color, top);
  }
  return best;
}
