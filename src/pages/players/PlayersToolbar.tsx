import { useCallback, useMemo } from 'react';
import { MultiSelect } from '../../components/MultiSelect';
import type { Lookups, Player } from '../../data/types';
import { buildClubLeagueIndex, clubsForLeagues, pruneClubIds } from '../../lib/cards/playerFilterOrder';
import type { PlayerFilters, Range, StatKey } from '../../lib/cards/playerFilters';
import { buildFilterOptions } from './filterOptions';
import { SearchBox } from './SearchBox';
import { StatsFilter } from './StatsFilter';

interface Props {
  filters: PlayerFilters;
  /** Merges the given fields into the current filters (safe against stale closures). */
  onPatch: (patch: Partial<PlayerFilters>) => void;
  lookups: Lookups;
  bounds: Record<StatKey, Range>;
  /** Changing this number remounts the search box (used to reset its text). */
  searchKey: number;
  /**
   * All cards. Optional: with it, rarities show their card design and the club list follows the selected leagues;
   * without it both are skipped (the toolbar still works).
   */
  players?: readonly Player[];
}

/** Search box + chip filters (positions, rarity, leagues, nations, clubs, stats, origin). */
export function PlayersToolbar({ filters, onPatch, lookups, bounds, searchKey, players }: Props) {
  const options = useMemo(() => buildFilterOptions(lookups, { featured: true, players }), [lookups, players]);
  const clubLeagues = useMemo(() => (players ? buildClubLeagueIndex(players) : null), [players]);
  const clubOptions = useMemo(
    () => (clubLeagues ? clubsForLeagues(options.clubs, clubLeagues, filters.leagueIds) : options.clubs),
    [options.clubs, clubLeagues, filters.leagueIds],
  );
  const commitQuery = useCallback((query: string) => onPatch({ query }), [onPatch]);
  // Changing leagues also drops selected clubs that no longer belong to them, so the filters stay consistent.
  const changeLeagues = useCallback((leagueIds: number[]) => {
    onPatch(clubLeagues
      ? { leagueIds, clubIds: pruneClubIds(filters.clubIds, clubLeagues, leagueIds) }
      : { leagueIds });
  }, [onPatch, clubLeagues, filters.clubIds]);

  return (
    <div className="pl-toolbar reveal" role="search" aria-label="Filtros de jugadores">
      <SearchBox key={searchKey} initial={filters.query} onCommit={commitQuery} />
      <MultiSelect
        label="Posiciones" options={options.positions} selected={filters.positions} searchable={false}
        onChange={(positions) => onPatch({ positions })}
      />
      <MultiSelect
        label="Rareza" options={options.rarities} selected={filters.colors} searchPlaceholder="Buscar rareza…"
        onChange={(colors) => onPatch({ colors })}
      />
      <MultiSelect
        label="Ligas" options={options.leagues} selected={filters.leagueIds} searchPlaceholder="Buscar liga…"
        onChange={changeLeagues}
      />
      <MultiSelect
        label="Naciones" options={options.nations} selected={filters.nationIds} searchPlaceholder="Buscar nación…"
        onChange={(nationIds) => onPatch({ nationIds })}
      />
      <MultiSelect
        label="Clubes" options={clubOptions} selected={filters.clubIds} searchPlaceholder="Buscar club…"
        onChange={(clubIds) => onPatch({ clubIds })}
      />
      <StatsFilter ranges={filters.ranges} bounds={bounds} onChange={(ranges) => onPatch({ ranges })} />
      <MultiSelect
        label="Origen" options={options.origins} selected={filters.origins} searchable={false}
        onChange={(origins) => onPatch({ origins })}
      />
    </div>
  );
}
