interface Props {
  /** Text of the back button (where it goes back to). */
  backLabel: string;
  /** Optional: left out when the detail below already shows its own big title. */
  title?: string;
  onBack: () => void;
  /** Shown beside the button while Escape asks before discarding unsaved work (hooks/useEscapeBack). */
  notice?: string | null;
}

/** The question shown after a first Escape on a detail with unsaved work. */
export const UNSAVED_ESCAPE_NOTICE = 'Tienes cambios sin guardar (cartas cambiadas o un partido de la guía en curso). Pulsa Esc otra vez para salir y descartarlos.';

/** "‹ Back" button plus the title of the opened item: head of a full-width detail that replaces a tile grid. */
export function BackHeader({ backLabel, title, onBack, notice }: Props) {
  return (
    <div className="evo-detail-head reveal">
      <button type="button" className="evo-back" onClick={onBack}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2L3.5 6l4 4" /></svg>
        {backLabel}
      </button>
      {title && <h2 className="evo-detail-title">{title}</h2>}
      {notice && <p className="evo-back-notice" role="alert">{notice}</p>}
    </div>
  );
}
