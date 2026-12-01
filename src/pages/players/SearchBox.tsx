import { useEffect, useState } from 'react';

interface Props {
  /** Query the page currently filters by; only used as the initial text (remount with a new key to reset). */
  initial: string;
  onCommit: (query: string) => void;
  debounceMs?: number;
}

/** Search input that keeps typing instant and commits the query after a short pause. */
export function SearchBox({ initial, onCommit, debounceMs = 150 }: Props) {
  const [text, setText] = useState(initial);
  const [committed, setCommitted] = useState(initial);

  useEffect(() => {
    if (text === committed) return undefined;
    const id = window.setTimeout(() => { setCommitted(text); onCommit(text); }, debounceMs);
    return () => window.clearTimeout(id);
  }, [text, committed, debounceMs, onCommit]);

  const clear = () => { setText(''); setCommitted(''); onCommit(''); };

  return (
    <label className="pl-search">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="M13.2 13.2L17 17" /></svg>
      <input
        type="text" value={text} placeholder="Buscar jugador…" aria-label="Buscar jugador por nombre"
        spellCheck={false} autoComplete="off" onChange={(e) => setText(e.target.value)}
      />
      {text && (
        <button type="button" className="pl-search-clear" aria-label="Borrar búsqueda" onClick={clear}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" /></svg>
        </button>
      )}
    </label>
  );
}
