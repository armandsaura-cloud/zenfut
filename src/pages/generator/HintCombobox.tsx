import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { hideOnError } from '../../lib/cards/assets';
import { hintImgSrc, searchHints, type HintEntry, type HintKind, type RivalHint } from '../../lib/guide/rivalHints';

/** Entries listed for one field: enough to scroll through, never the whole table. */
const OPTIONS_SHOWN = 8;

interface Props {
  index: readonly HintEntry[];
  /** The only kind of clue this field offers (country, league or club). */
  kind: HintKind;
  label: string;
  placeholder: string;
  value: RivalHint | undefined;
  onChange: (hint: RivalHint | null) => void;
}

const HintImg = ({ hint }: { hint: RivalHint }) => (
  <img src={hintImgSrc(hint)} alt="" width={18} height={18} loading="lazy" onError={hideOnError} />
);

/** One searchable selector for a single kind of clue: type to filter, arrows / Enter to pick, Escape to close. */
export function HintCombobox({ index, kind, label, placeholder, value, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputId = useId();
  const listId = useId();
  const options = useMemo(() => searchHints(index, query, OPTIONS_SHOWN, kind), [index, query, kind]);
  const shown = open && options.length > 0;

  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(0);
  };
  const pick = (hint: RivalHint) => {
    onChange(hint);
    close();
  };
  const move = (step: number) => {
    setOpen(true);
    setActive((a) => (options.length ? (a + step + options.length) % options.length : 0));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter' && shown) {
      e.preventDefault();
      pick(options[Math.min(active, options.length - 1)]);
    }
  };

  return (
    <div className="guide-combo">
      <label className="guide-hint-label" htmlFor={inputId}>{label}</label>
      <div className="guide-combo-field">
        {value && (
          <span className="guide-hint-chip">
            <HintImg hint={value} />
            <span>{value.label}</span>
            <button type="button" className="gen-x" aria-label={`Quitar ${label.toLowerCase()} ${value.label}`} onClick={() => onChange(null)}>
              <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
            </button>
          </span>
        )}
        <input
          id={inputId} type="text" role="combobox" autoComplete="off" className="guide-combo-input"
          aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={shown ? `${listId}-${active}` : undefined}
          value={query} placeholder={value ? 'Cambiar…' : placeholder}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => setOpen(true)} onBlur={close} onKeyDown={onKey}
        />
      </div>
      {shown && (
        <ul id={listId} className="guide-hint-results guide-combo-list" role="listbox" aria-label={label}>
          {options.map((h, i) => (
            // onMouseDown, not onClick: the input would blur (and close the list) before a click lands.
            <li key={h.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button" tabIndex={-1} className={i === active ? 'on' : undefined}
                onMouseDown={(e) => { e.preventDefault(); pick(h); }}
              >
                <HintImg hint={h} />
                <span className="guide-hint-name">{h.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
