import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { DataBundle, Player } from '../../data/types';
import {
  activeFilterCount, buildIndex, EMPTY_FILTERS, filterPlayers, sortPlayers, statBounds, type PlayerFilters,
} from '../../lib/cards/playerFilters';
import { idsToMark, idsToUnmark, MAX_BULK_MARK, RESULTS_PAGE } from '../../lib/generator/missingView';
import { PlayersToolbar } from '../players/PlayersToolbar';
import { MissingRow } from './MissingRow';

type Bulk = { kind: 'mark' | 'unmark'; ids: string[] } | null;

interface Props {
  data: DataBundle;
  missing: ReadonlySet<string>;
  onAdd: (ids: readonly string[]) => void;
  onRemove: (ids: readonly string[]) => void;
}

/** "Añadir cartas": the Players-page filters over the whole pool, a per-card toggle and bulk actions on the filtered list. */
export function MissingSearch({ data, missing, onAdd, onRemove }: Props) {
  const [filters, setFilters] = useState<PlayerFilters>(EMPTY_FILTERS);
  const [searchKey, setSearchKey] = useState(0);
  const [shown, setShown] = useState(RESULTS_PAGE);
  const [bulk, setBulk] = useState<Bulk>(null);
  const index = useMemo(() => buildIndex(data.players, data.lookups), [data.players, data.lookups]);
  // Best cards first: the ones that matter for a squad come up before the thousands of bronze ones.
  const sorted = useMemo(() => sortPlayers(index, 'rating', 'desc'), [index]);
  const bounds = useMemo(() => statBounds(data.players), [data.players]);
  const deferred = useDeferredValue(filters);
  const rows = useMemo(() => filterPlayers(sorted, deferred), [sorted, deferred]);
  const active = activeFilterCount(filters, bounds);

  const patch = useCallback((change: Partial<PlayerFilters>) => {
    setFilters((f) => ({ ...f, ...change }));
    setShown(RESULTS_PAGE);
    setBulk(null);
  }, []);
  const reset = () => { setFilters(EMPTY_FILTERS); setSearchKey((k) => k + 1); setShown(RESULTS_PAGE); setBulk(null); };
  const toggle = useCallback((card: Player) => (missing.has(card.id) ? onRemove([card.id]) : onAdd([card.id])), [missing, onAdd, onRemove]);

  const toMark = idsToMark(rows, missing);
  const toUnmark = idsToUnmark(rows, missing);
  const apply = () => {
    if (!bulk) return;
    (bulk.kind === 'mark' ? onAdd : onRemove)(bulk.ids);
    setBulk(null);
  };
  const noFilter = active === 0;

  return (
    <section className="mc-block panel" aria-label="Añadir cartas faltantes">
      <h2 className="gen-h2">Añadir cartas</h2>
      <PlayersToolbar filters={filters} onPatch={patch} lookups={data.lookups} bounds={bounds} searchKey={searchKey} players={data.players} />
      <div className="mc-bulk">
        <p role="status" aria-live="polite"><b>{rows.length.toLocaleString('es-ES')}</b> {rows.length === 1 ? 'carta' : 'cartas'} con estos filtros</p>
        <button type="button" className="pl-btn" disabled={active === 0} onClick={reset}>Limpiar filtros{active > 0 ? ` (${active})` : ''}</button>
        <button type="button" className="pl-btn" disabled={noFilter || toMark.length === 0} onClick={() => setBulk({ kind: 'mark', ids: toMark })}>
          Marcar todas las del filtro como faltantes
        </button>
        <button type="button" className="pl-btn" disabled={noFilter || toUnmark.length === 0} onClick={() => setBulk({ kind: 'unmark', ids: toUnmark })}>
          Desmarcar todas las del filtro
        </button>
      </div>
      {bulk && (
        <p className="mc-confirm" role="alert">
          {bulk.kind === 'mark'
            ? `Se marcarán ${bulk.ids.length} cartas como faltantes${toMark.length >= MAX_BULK_MARK ? ` (máximo ${MAX_BULK_MARK} por vez; las de más media primero)` : ''}.`
            : `Se desmarcarán ${bulk.ids.length} cartas.`}
          <button type="button" className="mc-danger" onClick={apply}>Confirmar</button>
          <button type="button" className="mc-ghost" onClick={() => setBulk(null)}>Cancelar</button>
        </p>
      )}
      {noFilter && <p className="mc-hint">Aplica algún filtro (nombre, posición, rareza, media…) para usar las acciones sobre todas las cartas del filtro.</p>}
      {rows.length === 0 ? <p className="mc-empty">Ninguna carta coincide con los filtros.</p> : (
        <ul className="mc-list">
          {rows.slice(0, shown).map(({ p }) => {
            const isMissing = missing.has(p.id);
            return (
              <MissingRow
                key={p.id} card={p} style={data.cardStyles[p.cardBg]} missing={isMissing}
                actionLabel={isMissing ? 'La tengo' : 'No la tengo'} onAction={toggle}
              />
            );
          })}
        </ul>
      )}
      {shown < rows.length && (
        <button type="button" className="mc-more" onClick={() => setShown((n) => n + RESULTS_PAGE)}>
          Mostrar más <small>({(rows.length - shown).toLocaleString('es-ES')} restantes)</small>
        </button>
      )}
    </section>
  );
}
