import type { KeyboardEvent } from 'react';

export interface PillTab<T extends string> { id: T; label: string }

interface Props<T extends string> {
  /** Prefix of the element ids: tab `x` is `${idPrefix}-tab-x` and its panel `${idPrefix}-panel-x`. */
  idPrefix: string;
  ariaLabel: string;
  tabs: readonly PillTab<T>[];
  active: T;
  onSelect: (tab: T) => void;
  className?: string;
}

export const pillTabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const pillPanelId = (prefix: string, id: string) => `${prefix}-panel-${id}`;

/** Index of the tab to move to for a key press, or null when the key is not a tab-navigation key. */
function nextIndex(key: string, at: number, size: number): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return size - 1;
  if (key === 'ArrowRight') return (at + 1) % size;
  if (key === 'ArrowLeft') return (at - 1 + size) % size;
  return null;
}

/** Pill tabs with roving tabindex and arrow-key navigation (WAI-ARIA tabs pattern). */
export function PillTabs<T extends string>({ idPrefix, ariaLabel, tabs, active, onSelect, className = '' }: Props<T>) {
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextIndex(e.key, tabs.findIndex((t) => t.id === active), tabs.length);
    if (next === null) return;
    e.preventDefault();
    onSelect(tabs[next].id);
    document.getElementById(pillTabId(idPrefix, tabs[next].id))?.focus();
  };
  return (
    <div className={`fg-tabs ${className} reveal`} role="tablist" aria-label={ariaLabel}>
      {tabs.map((t) => (
        <button
          key={t.id} id={pillTabId(idPrefix, t.id)} type="button" role="tab" aria-selected={active === t.id}
          aria-controls={pillPanelId(idPrefix, t.id)} tabIndex={active === t.id ? 0 : -1} onKeyDown={onKey}
          className={active === t.id ? 'on' : ''} onClick={() => onSelect(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
