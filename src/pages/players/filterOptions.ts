import type { SelectOption } from '../../components/MultiSelect';
import type { Lookups, Player } from '../../data/types';
import { cardBgUrl, clubUrl, leagueUrl, nationUrl } from '../../lib/cards/assets';
import { ORIGIN_LABELS, ORIGINS, type Origin, type StatKey } from '../../lib/cards/playerFilters';
import {
  FEATURED_CLUB_IDS, FEATURED_LEAGUE_IDS, FEATURED_NATION_IDS, featuredFirst, representativeCardBgs,
} from '../../lib/cards/playerFilterOrder';

/** Field positions in pitch order. A filter on a position also matches cards that list it as an alternative. */
export const POSITIONS = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'ST'] as const;

export const STAT_FIELDS: readonly { key: StatKey; label: string }[] = [
  { key: 'rating', label: 'Media' },
  { key: 'PAC', label: 'PAC' },
  { key: 'SHO', label: 'SHO' },
  { key: 'PAS', label: 'PAS' },
  { key: 'DRI', label: 'DRI' },
  { key: 'DEF', label: 'DEF' },
  { key: 'PHY', label: 'PHY' },
  { key: 'att', label: 'Ataque' },
  { key: 'ctl', label: 'Control' },
  { key: 'def', label: 'Defensa' },
];

export interface FilterOptions {
  origins: SelectOption<Origin>[];
  positions: SelectOption<string>[];
  rarities: SelectOption<string>[];
  leagues: SelectOption<number>[];
  nations: SelectOption<number>[];
  clubs: SelectOption<number>[];
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

type NamedTable = Lookups['nations'];

function byName(table: NamedTable, imgOf: (id: number) => string): SelectOption<number>[] {
  return Object.entries(table)
    .map(([id, e]) => ({ value: Number(id), label: e.name, count: e.cards, imgSrc: imgOf(Number(id)) }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

export interface FilterOptionsConfig {
  /** Featured leagues / nations / clubs first (then the rest alphabetically). Off by default. */
  featured?: boolean;
  /** Cards, used to show each rarity with a thumbnail of its card design. */
  players?: readonly Pick<Player, 'color' | 'cardBg'>[];
}

/** Dropdown options derived from the lookup tables (computed once per dataset). */
export function buildFilterOptions(lookups: Lookups, config: FilterOptionsConfig = {}): FilterOptions {
  const { featured = false, players } = config;
  const designs = players ? representativeCardBgs(players) : null;
  const rarities = Object.entries(lookups.rarities)
    .map(([color, r]): SelectOption<string> => {
      const bg = designs?.get(color);
      return {
        value: color, label: r.name, count: r.cards,
        ...(bg ? { imgSrc: cardBgUrl(bg), imgShape: 'card' as const } : {}),
      };
    })
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const leagues = byName(lookups.leagues, leagueUrl);
  const nations = byName(lookups.nations, nationUrl);
  const clubs = byName(lookups.clubs, clubUrl);
  return {
    origins: ORIGINS.map((o) => ({ value: o, label: ORIGIN_LABELS[o] })),
    positions: POSITIONS.map((p) => ({ value: p, label: p })),
    rarities,
    leagues: featured ? featuredFirst(leagues, FEATURED_LEAGUE_IDS, 'given') : leagues,
    nations: featured ? featuredFirst(nations, FEATURED_NATION_IDS, 'alpha') : nations,
    clubs: featured ? featuredFirst(clubs, FEATURED_CLUB_IDS, 'alpha') : clubs,
  };
}
