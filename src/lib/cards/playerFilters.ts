import { FLAG_SPECIAL, type Lookups, type Player } from '../../data/types';

export const STAT_KEYS = ['rating', 'PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY', 'att', 'ctl', 'def'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type SortKey = StatKey | 'name' | 'pos' | 'nation' | 'league' | 'club' | 'rarity' | 'origin';
export type SortDir = 'asc' | 'desc';

/** Where a card comes from: packs (packs, picks, tokens, market), LTM, or rewards (SBC, evos, cups, objectives). */
export type Origin = 'packs' | 'ltm' | 'rewards';
export const ORIGINS: readonly Origin[] = ['packs', 'ltm', 'rewards'];
export const ORIGIN_LABELS: Readonly<Record<Origin, string>> = { packs: 'Packs', ltm: 'LTM', rewards: 'SBC & EVO & CUPS & OBJ' };

/**
 * LTM cards first. Base cards (gold / silver / bronze — anything that is not a special) drop from packs even when they
 * are untradeable, so they count as "packs"; so does anything tradable or available in picks or tokens. The rest
 * (special cards you only get from SBCs, evos, cups or objectives) are "rewards".
 */
export function cardOrigin(p: Player): Origin {
  if (p.color === 'ltm') return 'ltm';
  if ((p.flags & FLAG_SPECIAL) === 0 || p.tradable || p.inPicks || p.inTokens) return 'packs';
  return 'rewards';
}

export interface Range { min: number; max: number }

export interface PlayerFilters {
  query: string;
  positions: string[];
  colors: string[];
  nationIds: number[];
  leagueIds: number[];
  clubIds: number[];
  ranges: Partial<Record<StatKey, Range>>;
  origins: Origin[];
}

export const EMPTY_FILTERS: PlayerFilters = {
  query: '', positions: [], colors: [], nationIds: [], leagueIds: [], clubIds: [], ranges: {}, origins: [],
};

/** Precomputed, read-only search/sort fields for one player. */
export interface IndexedPlayer {
  p: Player;
  search: string;
  nation: string;
  league: string;
  club: string;
  rarity: string;
  origin: Origin;
}

/** Lowercase letters that NFD cannot decompose into base + mark, folded to their usual ASCII spelling. */
const LETTER_FOLDS: Readonly<Record<string, string>> = {
  'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ħ': 'h', 'ŧ': 't',
};
const FOLD_RE = new RegExp(`[${Object.keys(LETTER_FOLDS).join('')}]`, 'g');

/** Lowercase + strip diacritics + fold special letters, so "modric" / "odegaard" find "Modrić" / "Ødegaard". */
export function normalizeText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(FOLD_RE, (ch) => LETTER_FOLDS[ch] ?? ch).trim();
}

export function buildIndex(players: Player[], lookups: Lookups): IndexedPlayer[] {
  const name = (table: Record<string, { name: string }>, id: number) => table[String(id)]?.name ?? String(id);
  return players.map((p) => ({
    p,
    search: normalizeText(p.name),
    nation: name(lookups.nations, p.nationId),
    league: name(lookups.leagues, p.leagueId),
    club: name(lookups.clubs, p.clubId),
    rarity: lookups.rarities[p.color]?.name ?? p.color,
    origin: cardOrigin(p),
  }));
}

/** A card can play a slot when it is its main position or one of its alternatives. */
export function playsPosition(p: Player, pos: string): boolean {
  return p.pos === pos || p.alt.includes(pos);
}

function matches(e: IndexedPlayer, f: PlayerFilters, query: string): boolean {
  const { p } = e;
  if (query && !e.search.includes(query)) return false;
  if (f.positions.length && !f.positions.some((pos) => playsPosition(p, pos))) return false;
  if (f.colors.length && !f.colors.includes(p.color)) return false;
  if (f.nationIds.length && !f.nationIds.includes(p.nationId)) return false;
  if (f.leagueIds.length && !f.leagueIds.includes(p.leagueId)) return false;
  if (f.clubIds.length && !f.clubIds.includes(p.clubId)) return false;
  for (const key of STAT_KEYS) {
    const r = f.ranges[key];
    if (r && (p[key] < r.min || p[key] > r.max)) return false;
  }
  if (f.origins.length && !f.origins.includes(e.origin)) return false;
  return true;
}

export function filterPlayers(index: IndexedPlayer[], f: PlayerFilters): IndexedPlayer[] {
  const query = normalizeText(f.query);
  return index.filter((e) => matches(e, f, query));
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

function sortValue(e: IndexedPlayer, key: SortKey): string | number {
  switch (key) {
    case 'name': return e.p.name;
    case 'pos': return e.p.pos;
    case 'nation': return e.nation;
    case 'league': return e.league;
    case 'club': return e.club;
    case 'rarity': return e.rarity;
    case 'origin': return ORIGINS.indexOf(e.origin);
    default: return e.p[key];
  }
}

/** Stable sort; ties keep the incoming order. Returns a new array (input untouched). */
export function sortPlayers(list: IndexedPlayer[], key: SortKey, dir: SortDir): IndexedPlayer[] {
  const sign = dir === 'asc' ? 1 : -1;
  return list
    .map((e, i) => ({ e, i, v: sortValue(e, key) }))
    .sort((a, b) => {
      const c = typeof a.v === 'number' && typeof b.v === 'number'
        ? a.v - b.v
        : collator.compare(String(a.v), String(b.v));
      return c !== 0 ? c * sign : a.i - b.i;
    })
    .map((x) => x.e);
}

/** Min/max of every stat over the dataset (slider bounds). */
export function statBounds(players: Player[]): Record<StatKey, Range> {
  const out = {} as Record<StatKey, Range>;
  for (const k of STAT_KEYS) {
    let min = Infinity;
    let max = -Infinity;
    for (const p of players) {
      if (p[k] < min) min = p[k];
      if (p[k] > max) max = p[k];
    }
    out[k] = { min, max };
  }
  return out;
}

/** Ranges equal to the full bounds do not count as active filters. */
export function activeFilterCount(f: PlayerFilters, bounds: Record<StatKey, Range>): number {
  const ranges = (Object.entries(f.ranges) as [StatKey, Range][])
    .filter(([k, r]) => r.min > bounds[k].min || r.max < bounds[k].max).length;
  return (f.query.trim() ? 1 : 0) + f.positions.length + f.colors.length + f.nationIds.length
    + f.leagueIds.length + f.clubIds.length + ranges + f.origins.length;
}
