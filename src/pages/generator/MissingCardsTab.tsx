import type { DataBundle } from '../../data/types';
import { useMissingCards } from '../../lib/generator/missingCards';
import { MissingList } from './MissingList';
import { MissingSearch } from './MissingSearch';
import '../../styles/players.css';
import '../../styles/missingCards.css';

/** Cartas faltantes: the cards the user does not own. The generators never use them; the SBC solver still does. */
export function MissingCardsTab({ data }: { data: DataBundle }) {
  const missing = useMissingCards();
  return (
    <div className="mc-page">
      <p className="mc-note panel">
        El generador, los Fatal automáticos, las sustituciones y los packs <b>no usan</b> estas cartas. Los SBC sí las siguen
        usando. También puedes marcar una carta desde el campo con «No la tengo».
      </p>
      <MissingList ids={missing.ids} byId={data.byId} cardStyles={data.cardStyles} onRemove={missing.remove} onClear={missing.clear} />
      <MissingSearch data={data} missing={missing.set} onAdd={missing.add} onRemove={missing.remove} />
    </div>
  );
}
