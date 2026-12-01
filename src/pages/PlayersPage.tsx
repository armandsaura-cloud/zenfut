import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { DataBundle } from '../data/types';
import {
  activeFilterCount, buildIndex, EMPTY_FILTERS, filterPlayers, statBounds, type IndexedPlayer, type PlayerFilters,
} from '../lib/cards/playerFilters';
import { useCardFlight } from '../lib/motion/useCardFlight';
import { DEFAULT_SORT, nextSort, sortTable, type SortState, type TableSortKey } from '../lib/cards/playerTable';
import { PlayerDetail } from './players/PlayerDetail';
import { PlayersTable } from './players/PlayersTable';
import { PlayersToolbar } from './players/PlayersToolbar';
import '../styles/players.css';

/** Full player list: search, chip filters, sortable virtualised table and a centred player sheet. */
export function PlayersPage({ data }: { data: DataBundle }) {
  const [filters, setFilters] = useState<PlayerFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [selected, setSelected] = useState<IndexedPlayer | null>(null);
  const [searchKey, setSearchKey] = useState(0);

  const index = useMemo(() => buildIndex(data.players, data.lookups), [data.players, data.lookups]);
  const bounds = useMemo(() => statBounds(data.players), [data.players]);

  // Typing / clicking stays instant: the heavy list work runs on deferred copies of the state.
  const deferredFilters = useDeferredValue(filters);
  const deferredSort = useDeferredValue(sort);
  // Sort the whole index only when the sort changes; filtering keeps that order.
  const sortedIndex = useMemo(() => sortTable(index, deferredSort.key, deferredSort.dir), [index, deferredSort]);
  const rows = useMemo(() => filterPlayers(sortedIndex, deferredFilters), [sortedIndex, deferredFilters]);
  const stale = deferredFilters !== filters || deferredSort !== sort;
  const activeCount = activeFilterCount(filters, bounds);

  const patchFilters = useCallback((patch: Partial<PlayerFilters>) => setFilters((f) => ({ ...f, ...patch })), []);
  const clearFilters = useCallback(() => { setFilters(EMPTY_FILTERS); setSearchKey((k) => k + 1); }, []);
  const handleSort = useCallback((key: TableSortKey) => setSort((s) => nextSort(s, key)), []);
  const { launch } = useCardFlight();
  const openDetail = useCallback((entry: IndexedPlayer, row: HTMLElement) => launch(() => setSelected(entry), row), [launch]);
  const closeDetail = useCallback(() => setSelected(null), []);

  return (
    <section className="players-page">
      <div className="pl-titlebar reveal">
        <h1 className="page-title">Jugadores</h1>
        <p className="pl-count" role="status" aria-live="polite">
          <b>{rows.length.toLocaleString('es-ES')}</b> {rows.length === 1 ? 'carta' : 'cartas'}
          {rows.length !== data.players.length && <span> de {data.players.length.toLocaleString('es-ES')}</span>}
        </p>
        <button type="button" className="pl-btn pl-clear" disabled={activeCount === 0} onClick={clearFilters}>
          Limpiar filtros{activeCount > 0 ? ` (${activeCount})` : ''}
        </button>
      </div>

      <PlayersToolbar filters={filters} onPatch={patchFilters} lookups={data.lookups} bounds={bounds} searchKey={searchKey} players={data.players} />

      <PlayersTable
        rows={rows} cardStyles={data.cardStyles} sort={sort} onSort={handleSort} stale={stale}
        selectedId={selected?.p.id ?? null} onOpen={openDetail} onClearFilters={clearFilters}
      />

      {selected && (
        <PlayerDetail entry={selected} cardStyle={data.cardStyles[selected.p.cardBg]} onClose={closeDetail} />
      )}
    </section>
  );
}
