import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { CardStyle } from '../../data/types';
import type { IndexedPlayer } from '../../lib/cards/playerFilters';
import type { SortState, TableSortKey } from '../../lib/cards/playerTable';
import { COLUMNS, GROUP_STARTS, type ColumnDef } from './columns';
import { PlayerRow, ROW_HEIGHT } from './PlayerRow';

/** Height of the sticky header row; also the virtualizer's scroll margin. */
export const HEADER_HEIGHT = 40;
const OVERSCAN = 12;
const PAGE_STEP = 10;

interface Props {
  rows: IndexedPlayer[];
  cardStyles: Record<string, CardStyle>;
  sort: SortState;
  onSort: (key: TableSortKey) => void;
  selectedId: string | null;
  onOpen: (entry: IndexedPlayer, row: HTMLElement) => void;
  onClearFilters: () => void;
  /** True while a deferred filter/sort update is still being computed. */
  stale: boolean;
}

interface HeaderProps { col: ColumnDef; sort: SortState; onSort: (key: TableSortKey) => void }

function SortHeader({ col, sort, onSort }: HeaderProps) {
  const active = sort.key === col.key;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const cls = `pl-th pl-th--${col.group} pl-th--${col.align}${active ? ' active' : ''}${GROUP_STARTS.has(col.key) ? ' pl-sep' : ''}`;
  return (
    <div role="columnheader" aria-sort={ariaSort} className={cls}>
      <button type="button" title={`${col.title} — ordenar`} onClick={() => onSort(col.key)}>
        <span>{col.label}</span>
        <svg className={`pl-arrow${active && sort.dir === 'asc' ? ' up' : ''}`} viewBox="0 0 10 10" aria-hidden="true">
          <path d="M5 2v6M2.5 5.5L5 8l2.5-2.5" />
        </svg>
      </button>
    </div>
  );
}

function focusTarget(key: string, index: number, last: number): number | null {
  switch (key) {
    case 'ArrowDown': return Math.min(index + 1, last);
    case 'ArrowUp': return Math.max(index - 1, 0);
    case 'PageDown': return Math.min(index + PAGE_STEP, last);
    case 'PageUp': return Math.max(index - PAGE_STEP, 0);
    case 'Home': return 0;
    case 'End': return last;
    default: return null;
  }
}

/** Dense, virtualised FUTBIN-like grid with a sticky sortable header. Only the body scrolls. */
export function PlayersTable({ rows, cardStyles, sort, onSort, selectedId, onOpen, onClearFilters, stale }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
    scrollMargin: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
    getItemKey: (i) => rows[i].p.id,
  });

  // A new filter/sort result always starts at the top.
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [rows]);

  const focusRow = (index: number) => {
    virtualizer.scrollToIndex(index, { align: 'auto' });
    requestAnimationFrame(() => {
      bodyRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rowEl = (e.target as HTMLElement).closest<HTMLElement>('[role="row"][data-index]');
    if (!rowEl) return;
    const index = Number(rowEl.dataset.index);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(rows[index], rowEl);
      return;
    }
    const target = focusTarget(e.key, index, rows.length - 1);
    if (target === null) return;
    e.preventDefault();
    focusRow(target);
  };

  return (
    <div ref={scrollRef} className={`pl-scroll${stale ? ' stale' : ''}`}>
      <div role="grid" className="pl-grid" aria-label="Lista de jugadores" aria-rowcount={rows.length + 1} aria-colcount={COLUMNS.length}>
        <div role="row" aria-rowindex={1} className="pl-head" style={{ height: HEADER_HEIGHT }}>
          {COLUMNS.map((col) => <SortHeader key={col.key} col={col} sort={sort} onSort={onSort} />)}
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- keydown delegation for the focusable virtual rows inside */}
        <div ref={bodyRef} className="pl-body" style={{ height: virtualizer.getTotalSize() }} onKeyDown={handleKeyDown}>
          {virtualizer.getVirtualItems().map((v) => {
            const entry = rows[v.index];
            return (
              <PlayerRow
                key={v.key} entry={entry} index={v.index} offset={v.start - virtualizer.options.scrollMargin}
                accent={cardStyles[entry.p.cardBg]?.accent} selected={entry.p.id === selectedId} onOpen={onOpen}
              />
            );
          })}
        </div>
      </div>
      {rows.length === 0 && (
        <div className="pl-empty" role="status">
          <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="21" cy="21" r="12" /><path d="M30 30l11 11M16 21h10" /></svg>
          <p className="pl-empty-title">Ninguna carta coincide con los filtros</p>
          <p className="pl-empty-sub">Prueba a quitar algún filtro o a buscar otro nombre.</p>
          <button type="button" className="pl-btn" onClick={onClearFilters}>Limpiar filtros</button>
        </div>
      )}
    </div>
  );
}
