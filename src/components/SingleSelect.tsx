import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { normalizeText } from '../lib/cards/playerFilters';
import type { SelectOption } from './MultiSelect';
import './MultiSelect.css';
import './SingleSelect.css';
import { hideOnError } from '../lib/cards/assets';

interface Props<T extends string | number> {
  /** Accessible name of the control (e.g. "Nación del bonus"). */
  label: string;
  options: readonly SelectOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  placeholder?: string;
  searchPlaceholder?: string;
}

const VIRTUALIZE_ABOVE = 300;
const ROW_HEIGHT = 32;
const MAX_ROWS = 8;
const PANEL_GAP = 6;
const PANEL_MARGIN = 8;
const MIN_PANEL_WIDTH = 260;
const MIN_PANEL_HEIGHT = 160;
/** Panel chrome (search box, padding, borders) added to the list height when deciding where it fits. */
const PANEL_CHROME = 62;


/** Fixed position of the floating panel, computed from the trigger (it escapes scrolling parents). */
function panelStyle(trigger: HTMLElement): CSSProperties {
  const r = trigger.getBoundingClientRect();
  const width = Math.max(r.width, MIN_PANEL_WIDTH);
  const left = Math.min(Math.max(PANEL_MARGIN, r.left), window.innerWidth - width - PANEL_MARGIN);
  const wanted = MAX_ROWS * ROW_HEIGHT + PANEL_CHROME;
  const below = window.innerHeight - r.bottom - PANEL_MARGIN;
  const above = r.top - PANEL_MARGIN;
  if (below >= wanted || below >= above) {
    return { left, width, top: r.bottom + PANEL_GAP, maxHeight: Math.max(below - PANEL_GAP, MIN_PANEL_HEIGHT) };
  }
  return { left, width, bottom: window.innerHeight - r.top + PANEL_GAP, maxHeight: Math.max(above - PANEL_GAP, MIN_PANEL_HEIGHT) };
}

interface PanelProps<T extends string | number> extends Props<T> {
  onPick: (value: T) => void;
  listId: string;
}

function SelectPanel<T extends string | number>({
  label, options, value, onPick, listId, searchPlaceholder = 'Buscar…',
}: PanelProps<T>) {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const normalized = useMemo(() => options.map((o) => ({ o, key: normalizeText(o.label) })), [options]);
  const visible = useMemo(() => {
    const q = normalizeText(query);
    return q ? normalized.filter((x) => x.key.includes(q)).map((x) => x.o) : options;
  }, [normalized, options, query]);
  const virtual = visible.length > VIRTUALIZE_ABOVE;
  const virtualizer = useVirtualizer({
    count: virtual ? visible.length : 0, getScrollElement: () => listRef.current, estimateSize: () => ROW_HEIGHT, overscan: 8,
  });

  const row = (o: SelectOption<T>) => (
    <button
      type="button" role="option" aria-selected={o.value === value} className={`ss-opt${o.value === value ? ' on' : ''}`}
      onClick={() => onPick(o.value)}
    >
      {o.imgSrc !== undefined && <img className="ms-img" src={o.imgSrc} alt="" loading="lazy" onError={hideOnError} />}
      <span className="ms-label" title={o.label}>{o.label}</span>
      {o.count !== undefined && <span className="ms-count">{o.count.toLocaleString('es-ES')}</span>}
    </button>
  );

  return (
    <>
      <input
        type="search" className="ms-search" value={query} placeholder={searchPlaceholder}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- the user just opened this dropdown: focus goes to its search box
        aria-label={`Buscar en ${label}`} autoFocus onChange={(e) => setQuery(e.target.value)}
      />
      <div
        ref={listRef} id={listId} className="ms-list ss-list" role="listbox" aria-label={label}
        style={{ maxHeight: MAX_ROWS * ROW_HEIGHT }}
      >
        {virtual ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => (
              <div key={v.key} className="ms-vrow" style={{ height: v.size, transform: `translateY(${v.start}px)` }}>
                {row(visible[v.index])}
              </div>
            ))}
          </div>
        ) : (
          visible.map((o) => <div key={o.value}>{row(o)}</div>)
        )}
        {visible.length === 0 && <p className="ms-empty">Sin resultados</p>}
      </div>
    </>
  );
}

/** Button + floating searchable list for choosing exactly one option (with flag / badge images). */
export function SingleSelect<T extends string | number>(props: Props<T>) {
  const { label, options, value, onChange, placeholder = 'Elegir…' } = props;
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  useLayoutEffect(() => {
    if (open && buttonRef.current) setStyle(panelStyle(buttonRef.current));
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) close();
    };
    const onScroll = (e: Event) => { if (!panelRef.current?.contains(e.target as Node)) close(); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const pick = (next: T) => {
    onChange(next);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div className="ss">
      <button
        ref={buttonRef} type="button" className={`ss-trigger${open ? ' open' : ''}${selected ? '' : ' empty'}`}
        aria-label={selected ? `${label}: ${selected.label}` : label} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined} onClick={() => setOpen((o) => !o)}
      >
        {selected?.imgSrc !== undefined && <img className="ms-img" src={selected.imgSrc} alt="" onError={hideOnError} />}
        <span className="ss-value">{selected ? selected.label : placeholder}</span>
        <svg className="ss-caret" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" /></svg>
      </button>
      {open && createPortal(
        <div ref={panelRef} className="ss-panel" style={style}>
          <SelectPanel {...props} onPick={pick} listId={listId} />
        </div>,
        document.body,
      )}
    </div>
  );
}
