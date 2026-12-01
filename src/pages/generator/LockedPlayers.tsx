import { useId, useMemo, useRef, useState } from 'react';
import type { Lookups, Player } from '../../data/types';
import {
  lockState, MAX_LOCKED, searchLockable, toggleLocked, type LockIndexEntry, type LockState, type RatingRange,
} from '../../lib/generator/lockedPlayers';

interface Props {
  index: readonly LockIndexEntry[];
  /** Every locked card (also the ones now outside the rating range). */
  locked: readonly Player[];
  /** Locked cards outside the current rating range: kept, but not used. */
  outside: readonly Player[];
  range: RatingRange;
  lookups: Lookups;
  onChange: (ids: readonly string[]) => void;
}

/** Why a card cannot be ticked, shown next to it (and read with it). */
function hintFor(state: LockState, range: RatingRange): string | null {
  if (state === 'out-of-range') return `Fuera del rango ${range.min}–${range.max}`;
  if (state === 'other-version') return 'Ya tienes otra versión fijada';
  if (state === 'full') return `Ya hay ${MAX_LOCKED} fijos`;
  return null;
}

function Check({ on }: { on: boolean }) {
  return (
    <span className={`gen-check${on ? ' on' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.4 2.4 4.6-5" /></svg>
    </span>
  );
}

/** Mini search: tick up to 11 cards that must be in the squad (green check), and the list of the ones ticked. */
export function LockedPlayers({ index, locked, outside, range, lookups, onChange }: Props) {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchLockable(index, query), [index, query]);
  const ids = locked.map((p) => p.id);
  const labelId = useId();
  const rarity = (p: Player) => lookups.rarities[p.color]?.name ?? p.color;
  const toggle = (p: Player) => onChange(toggleLocked(ids, p, locked, range));
  // The removed row's button disappears: give focus back to the search instead of losing it.
  const remove = (p: Player) => {
    onChange(ids.filter((id) => id !== p.id));
    searchRef.current?.focus();
  };

  return (
    <div className="gen-field">
      <div className="gen-label-row">
        <div className="gen-label" id={labelId}>Jugadores fijos</div>
        <span className="gen-lock-count">{locked.length}/{MAX_LOCKED}<span className="sr-only"> fijos</span></span>
      </div>
      <input
        ref={searchRef} type="search" className="gen-lock-search" value={query} placeholder="Buscar jugador para fijarlo…"
        aria-label="Buscar jugador para fijarlo" onChange={(e) => setQuery(e.target.value)}
      />
      {results.length > 0 && (
        <ul className="gen-lock-results" aria-label="Resultados de la búsqueda">
          {results.map((p) => {
            const state = lockState(p, locked, range);
            const hint = hintFor(state, range);
            const blocked = hint !== null;
            const hintId = `${labelId}-${p.id}`;
            return (
              <li key={p.id}>
                <button
                  type="button" role="checkbox" aria-checked={state === 'locked'} aria-disabled={blocked}
                  aria-describedby={hint ? hintId : undefined}
                  className={`gen-lock-row${state === 'locked' ? ' on' : ''}${blocked ? ' off' : ''}`}
                  onClick={() => { if (!blocked) toggle(p); }}
                >
                  <Check on={state === 'locked'} />
                  <span className="gen-lock-name">{p.name}</span>
                  <span className="gen-lock-meta">{p.rating} · {p.pos} · {rarity(p)}</span>
                  {hint && <span id={hintId} className="gen-lock-hint">{hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {query.trim().length >= 2 && results.length === 0 && (
        <p className="gen-help" role="status">Ningún jugador con «{query.trim()}».</p>
      )}
      {locked.length > 0 ? (
        <ul className="gen-locked" aria-labelledby={labelId}>
          {locked.map((p) => {
            const out = outside.includes(p);
            return (
              <li key={p.id} className={out ? 'out' : undefined}>
                <Check on={!out} />
                <span className="gen-lock-name">{p.name} <b>{p.rating}</b></span>
                {out && <small>fuera del rango: no se usa</small>}
                <button type="button" className="gen-x" aria-label={`Quitar a ${p.name} de los fijos`} onClick={() => remove(p)}>
                  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="gen-help">
          Marca hasta {MAX_LOCKED} jugadores para que estén sí o sí en la plantilla. Con fijos, la química 33 deja de ser
          obligatoria: se busca la máxima posible y, con la misma química, la que más gana.
        </p>
      )}
    </div>
  );
}
