import { useMemo, useState } from 'react';
import type { CardStyle, Player } from '../../data/types';
import { resolveMissing } from '../../lib/generator/missingView';
import { MissingRow } from './MissingRow';

const LIST_PAGE = 60;

interface Props {
  ids: readonly string[];
  byId: ReadonlyMap<string, Player>;
  cardStyles: Record<string, CardStyle>;
  onRemove: (ids: readonly string[]) => void;
  onClear: () => void;
}

/** "Tus cartas faltantes (N)": the marked cards with "Quitar" each and "Vaciar lista" (asks before emptying). */
export function MissingList({ ids, byId, cardStyles, onRemove, onClear }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [shown, setShown] = useState(LIST_PAGE);
  const { cards, unknown } = useMemo(() => resolveMissing(ids, byId), [ids, byId]);

  return (
    <section className="mc-block panel" aria-label="Tus cartas faltantes">
      <header className="mc-head">
        <h2 className="gen-h2">Tus cartas faltantes ({ids.length})</h2>
        {ids.length > 0 && !confirming && <button type="button" className="mc-ghost" onClick={() => setConfirming(true)}>Vaciar lista</button>}
        {confirming && (
          <span className="mc-confirm" role="alert">
            ¿Quitar las {ids.length} cartas de la lista?
            <button type="button" className="mc-danger" onClick={() => { onClear(); setConfirming(false); }}>Sí, vaciar</button>
            <button type="button" className="mc-ghost" onClick={() => setConfirming(false)}>Cancelar</button>
          </span>
        )}
      </header>
      {ids.length === 0 ? (
        <p className="mc-empty">Todavía no has marcado ninguna carta. Añádelas abajo o con «No la tengo» sobre el campo.</p>
      ) : (
        <>
          <ul className="mc-list">
            {cards.slice(0, shown).map((c) => (
              <MissingRow key={c.id} card={c} style={cardStyles[c.cardBg]} missing actionLabel="Quitar" onAction={(card) => onRemove([card.id])} />
            ))}
            {shown >= cards.length && unknown.map((id) => (
              <li key={id} className="mc-row on">
                <span className="mc-info"><b className="mc-name">Carta {id}</b><small>Ya no está en los datos</small></span>
                <button type="button" className="mc-toggle on" aria-label={`Quitar la carta ${id}`} onClick={() => onRemove([id])}>Quitar</button>
              </li>
            ))}
          </ul>
          {shown < cards.length && (
            <button type="button" className="mc-more" onClick={() => setShown((n) => n + LIST_PAGE)}>
              Mostrar más <small>({cards.length - shown} restantes)</small>
            </button>
          )}
        </>
      )}
    </section>
  );
}
