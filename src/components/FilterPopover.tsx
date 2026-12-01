import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import './FilterPopover.css';

interface Props {
  label: string;
  /** Number shown in the badge (selected options / active filters); 0 hides it. */
  count?: number;
  /** Extra width hint for the panel (px). */
  width?: number;
  children: ReactNode;
}

const VIEWPORT_MARGIN = 8;

/** Chip button + floating panel. Closes on outside pointer press or Escape (focus returns to the chip). */
export function FilterPopover({ label, count = 0, width = 300, children }: Props) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Flip the panel to the right edge of the chip when it would overflow the window.
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const left = rootRef.current.getBoundingClientRect().left;
    setAlignRight(left + width > window.innerWidth - VIEWPORT_MARGIN);
  }, [open, width]);

  return (
    <div className="fp" ref={rootRef}>
      <button
        ref={buttonRef} type="button" className={`fp-chip${open ? ' open' : ''}${count > 0 ? ' active' : ''}`}
        aria-expanded={open} aria-controls={open ? panelId : undefined} aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
      >
        <span>{label}</span>
        {count > 0 && <span className="fp-badge" aria-label={`${count} seleccionados`}>{count}</span>}
        <svg className="fp-caret" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" /></svg>
      </button>
      {open && (
        <div
          id={panelId} role="dialog" aria-label={label}
          className={`fp-panel${alignRight ? ' right' : ''}`} style={{ width }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
