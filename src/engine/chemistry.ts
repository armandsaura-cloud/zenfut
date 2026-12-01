import type { Player } from '../data/types';

/**
 * The game's chemistry, ported 1:1 from the game bytecode (DATA_SPEC.md §3):
 *   counts   [e6/a.w]  – who counts and how much towards nation / club / league
 *   per card [E5/r.e]  – icon/hero = 3, "self" special chem, else thresholds capped at 3
 *   team     [e6/a.d]  – sum, capped at 33
 */
export const ICON_LEAGUE = 2118;
export const HERO_CLUBS: ReadonlySet<number> = new Set([114605, 132794]);
export const MAX_PLAYER_CHEM = 3;
export const MAX_TEAM_CHEM = 33;

const NATION_STEPS = [2, 5, 8] as const;
const CLUB_STEPS = [2, 4, 7] as const;
const LEAGUE_STEPS = [3, 5, 8] as const;

export type ChemReason = 'empty' | 'out-of-position' | 'icon' | 'hero' | 'self' | 'normal';

export interface PlayerChem {
  chem: number;
  reason: ChemReason;
  nationPts: number;
  clubPts: number;
  leaguePts: number;
  /** Count values used for this card (after icon/hero contributions). */
  nationCount: number;
  clubCount: number;
  leagueCount: number;
}

export interface ChemResult {
  total: number;
  players: PlayerChem[];
  nationCounts: ReadonlyMap<number, number>;
  clubCounts: ReadonlyMap<number, number>;
  leagueCounts: ReadonlyMap<number, number>;
}

export const isIcon = (p: Player): boolean => p.leagueId === ICON_LEAGUE;
export const isHero = (p: Player): boolean => HERO_CLUBS.has(p.clubId);
export const canPlay = (p: Player, slot: string): boolean => p.pos === slot || p.alt.includes(slot);

/** Player.b0: digit after `key` in specialChem (e.g. "league2" -> 2 for league), 1 when absent. */
export function specialMultiplier(p: Player, key: string): number {
  const sc = p.specialChem;
  if (!sc) return 1;
  const at = sc.indexOf(key);
  if (at < 0) return 1;
  const ch = sc.charAt(at + key.length);
  const n = Number.parseInt(ch, 10);
  return Number.isNaN(n) ? 0 : n;
}

/** Points for a count given the three thresholds (+1/+2/+3). */
export function stepPoints(count: number, steps: readonly [number, number, number]): number {
  if (count >= steps[2]) return 3;
  if (count >= steps[1]) return 2;
  if (count >= steps[0]) return 1;
  return 0;
}

const bump = (m: Map<number, number>, key: number, by: number) => m.set(key, (m.get(key) ?? 0) + by);

/**
 * Chemistry of a squad laid out on formation slots.
 * @param slots  formation slot positions (11), same order as `squad`
 * @param squad  card per slot, or null for an empty slot
 */
export function computeChemistry(slots: readonly string[], squad: readonly (Player | null)[]): ChemResult {
  const counting = squad.map((p, i) => (p && canPlay(p, slots[i]) ? p : null));
  const nation = new Map<number, number>();
  const club = new Map<number, number>();
  const league = new Map<number, number>();

  for (const p of counting) {
    if (!p) continue;
    const icon = isIcon(p);
    const hero = isHero(p);
    bump(nation, p.nationId, icon ? 1 : specialMultiplier(p, 'nation'));
    if (!icon && !hero) bump(club, p.clubId, specialMultiplier(p, 'club'));
    if (hero) bump(league, p.leagueId, 1);
    else if (!icon) bump(league, p.leagueId, specialMultiplier(p, 'league'));
  }
  // Each icon adds +1 to every league already present (non-icon contributions only).
  const icons = counting.filter((p): p is Player => p !== null && isIcon(p)).length;
  if (icons > 0) for (const key of [...league.keys()]) bump(league, key, icons);

  const players = squad.map((p, i): PlayerChem => {
    const counted = counting[i];
    const nationCount = counted ? nation.get(counted.nationId) ?? 0 : 0;
    const clubCount = counted ? club.get(counted.clubId) ?? 0 : 0;
    const leagueCount = counted ? league.get(counted.leagueId) ?? 0 : 0;
    const base = { nationCount, clubCount, leagueCount, nationPts: 0, clubPts: 0, leaguePts: 0 };
    if (!p) return { ...base, chem: 0, reason: 'empty' };
    if (!counted) return { ...base, chem: 0, reason: 'out-of-position' };
    if (isIcon(p)) return { ...base, chem: MAX_PLAYER_CHEM, reason: 'icon' };
    if (isHero(p)) return { ...base, chem: MAX_PLAYER_CHEM, reason: 'hero' };
    if (p.specialChem.includes('self')) return { ...base, chem: specialMultiplier(p, 'self'), reason: 'self' };
    const nationPts = stepPoints(nationCount, NATION_STEPS);
    const clubPts = stepPoints(clubCount, CLUB_STEPS);
    const leaguePts = stepPoints(leagueCount, LEAGUE_STEPS);
    const chem = Math.min(MAX_PLAYER_CHEM, nationPts + clubPts + leaguePts);
    return { ...base, nationPts, clubPts, leaguePts, chem, reason: 'normal' };
  });

  const total = Math.min(MAX_TEAM_CHEM, players.reduce((s, x) => s + x.chem, 0));
  return { total, players, nationCounts: nation, clubCounts: club, leagueCounts: league };
}
