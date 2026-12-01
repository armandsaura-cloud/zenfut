import type { StandardEvo } from '../../data/types';
import type { EvolvedPair } from '../../lib/evo/evoView';

interface Props {
  evo: StandardEvo;
  /** The eligible card picked in the table. */
  picked: EvolvedPair | null;
  onAdd?: (pair: EvolvedPair) => void;
  isAdded: (pair: EvolvedPair) => boolean;
}

/** Inside a "a tu elección" evo: the picked card and the button that saves it, evolved, in "Mis evos". */
export function EvoAddPanel({ evo, picked, onAdd, isAdded }: Props) {
  const added = picked ? isAdded(picked) : false;
  return (
    <section className="evo-mine-add panel reveal" aria-label="Añadir a mis evos">
      {picked ? (
        <p>
          Carta elegida: <b>{picked.base.name}</b> ({picked.base.rating} → {picked.evolved.rating}) con «{evo.name}».
        </p>
      ) : (
        <p>Elige una carta en la tabla de cartas elegibles (o añade una del ranking) para usarla evolucionada en el generador.</p>
      )}
      {picked && onAdd && (
        <button type="button" className="pl-btn" disabled={added} onClick={() => onAdd(picked)}>
          {added ? 'Ya está en mis evos' : 'Añadir a mis evos'}
        </button>
      )}
    </section>
  );
}
