interface Props {
  /** Text of the back button (where it goes back to). */
  backLabel: string;
  /** Optional: left out when the detail below already shows its own big title. */
  title?: string;
  onBack: () => void;
}

/** "‹ Back" button plus the title of the opened item: head of a full-width detail that replaces a tile grid. */
export function BackHeader({ backLabel, title, onBack }: Props) {
  return (
    <div className="evo-detail-head reveal">
      <button type="button" className="evo-back" onClick={onBack}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2L3.5 6l4 4" /></svg>
        {backLabel}
      </button>
      {title && <h2 className="evo-detail-title">{title}</h2>}
    </div>
  );
}
