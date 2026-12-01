import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { normalizeText } from '../lib/cards/playerFilters';
import { FilterPopover } from './FilterPopover';
import './MultiSelect.css';
import { hideOnError } from '../lib/cards/assets';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Number of cards that match this option (shown dimmed on the right). */
  count?: number;
  /** Small image (flag, league logo, club badge). Hidden if it fails to load. */
  imgSrc?: string;
  /** Card-shaped thumbnail (e.g. a card design) instead of a square logo. */
  imgShape?: 'card';
  /** Highlighted entry that the caller placed first; a subtle separator closes the featured block. */
  featured?: boolean;
}

interface Props<T extends string | number> {
  label: string;
  options: readonly SelectOption<T>[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
  searchable?: boolean;
  searchPlaceholder?: string;
}

/** Above this many options the list is virtualised. */
const VIRTUALIZE_ABOVE = 300;
const ROW_HEIGHT = 32;
/** Rows visible before the list scrolls; short lists without a search box (positions) show fully. */
const MAX_ROWS_SEARCHABLE = 9;
const MAX_ROWS_PLAIN = 12;


interface RowProps<T extends string | number> {
  option: SelectOption<T>;
  checked: boolean;
  onToggle: (value: T) => void;
  /** Last row of the featured block (draws the separator below it). */
  endsFeatured?: boolean;
}

function OptionRow<T extends string | number>({ option, checked, onToggle, endsFeatured = false }: RowProps<T>) {
  return (
    <label className={`ms-opt${checked ? ' on' : ''}${endsFeatured ? ' ms-feat-end' : ''}`}>
      <input type="checkbox" checked={checked} onChange={() => onToggle(option.value)} />
      <span className="ms-box" aria-hidden="true" />
      {option.imgSrc !== undefined && (
        <img
          className={`ms-img${option.imgShape === 'card' ? ' ms-img-card' : ''}`} src={option.imgSrc} alt=""
          loading="lazy" decoding="async" onError={hideOnError}
        />
      )}
      <span className="ms-label" title={option.label}>{option.label}</span>
      {option.count !== undefined && <span className="ms-count">{option.count.toLocaleString('es-ES')}</span>}
    </label>
  );
}

/** Popover content; mounted only while open, so the search box starts empty every time. */
function MultiSelectPanel<T extends string | number>({
  label, options, selected, onChange, searchable = true, searchPlaceholder = 'Buscar…',
}: Props<T>) {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const normalized = useMemo(() => options.map((o) => ({ o, key: normalizeText(o.label) })), [options]);
  const visible = useMemo(() => {
    const q = normalizeText(query);
    return q ? normalized.filter((x) => x.key.includes(q)).map((x) => x.o) : options;
  }, [normalized, options, query]);
  const selectedSet = useMemo(() => new Set<T>(selected), [selected]);
  const virtual = visible.length > VIRTUALIZE_ABOVE;

  const virtualizer = useVirtualizer({
    count: virtual ? visible.length : 0,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  /** True for the last featured row that is followed by a non-featured one. */
  const endsFeatured = (i: number) => visible[i].featured === true && i + 1 < visible.length && visible[i + 1].featured !== true;

  const toggle = (value: T) => {
    onChange(selectedSet.has(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  return (
    <div className="ms">
      {searchable && (
        <input
          type="search" className="ms-search" value={query} placeholder={searchPlaceholder}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the user just opened this dropdown: focus goes to its search box
          aria-label={`Buscar en ${label}`} autoFocus onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div
        ref={listRef} className="ms-list" role="group" aria-label={label}
        style={{ maxHeight: (searchable ? MAX_ROWS_SEARCHABLE : MAX_ROWS_PLAIN) * ROW_HEIGHT }}
      >
        {virtual ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => (
              <div key={v.key} className="ms-vrow" style={{ height: v.size, transform: `translateY(${v.start}px)` }}>
                <OptionRow
                  option={visible[v.index]} checked={selectedSet.has(visible[v.index].value)} onToggle={toggle}
                  endsFeatured={endsFeatured(v.index)}
                />
              </div>
            ))}
          </div>
        ) : (
          visible.map((o, i) => (
            <OptionRow key={o.value} option={o} checked={selectedSet.has(o.value)} onToggle={toggle} endsFeatured={endsFeatured(i)} />
          ))
        )}
        {visible.length === 0 && <p className="ms-empty">Sin resultados</p>}
      </div>
      <div className="ms-foot">
        <span>{selected.length > 0 ? `${selected.length} seleccionados` : `${options.length.toLocaleString('es-ES')} opciones`}</span>
        <button type="button" className="ms-clear" disabled={selected.length === 0} onClick={() => onChange([])}>Limpiar</button>
      </div>
    </div>
  );
}

/** Chip + popover with search and a (virtualised for long lists) checkbox list. */
export function MultiSelect<T extends string | number>(props: Props<T>) {
  return (
    <FilterPopover label={props.label} count={props.selected.length} width={300}>
      <MultiSelectPanel {...props} />
    </FilterPopover>
  );
}
