import { Card } from '../../components/Card';
import type { DataBundle } from '../../data/types';
import { choiceEvo, evolvedCardFor, type EvoChoice, type EvoChoices } from '../../lib/evo/evoChoices';

const CARD_WIDTH = 110;

interface Props {
  evo: EvoChoices;
  data: DataBundle;
  /** Empty state: jump to the "a tu elección" tab. */
  onBrowse: () => void;
  /** Open the detail of a standard evo (by id) that still exists. */
  onOpenEvo: (evoId: number) => void;
}

interface CardProps { choice: EvoChoice; data: DataBundle; onRemove: () => void; onOpenEvo: (evoId: number) => void }

function MyCard({ choice, data, onRemove, onOpenEvo }: CardProps) {
  const card = evolvedCardFor(choice, data.evos, data.byId);
  const live = data.evos.standard.some((e) => e.id === choice.evoId);
  const evoName = choiceEvo(choice, data.evos)?.name ?? 'Evolución desconocida';
  return (
    <li className="evo-mine-item">
      {card ? (
        <Card player={card} style={data.cardStyles[card.cardBg]} width={CARD_WIDTH} interactive={false} />
      ) : (
        <p className="evo-mine-stale">Carta no disponible en los datos actuales ({choice.cardId}).</p>
      )}
      <p className="evo-mine-name">{card?.name ?? choice.cardId}</p>
      {live ? (
        <button type="button" className="evo-mine-link" onClick={() => onOpenEvo(choice.evoId)}>{evoName}</button>
      ) : (
        <p className="evo-mine-evo">{evoName}</p>
      )}
      <button type="button" className="pl-btn" onClick={onRemove} aria-label={`Quitar ${card?.name ?? choice.cardId} de mis evos`}>Quitar</button>
    </li>
  );
}

/** "Mis evos" tab: the evolved cards the user owns (all levels done). The generators use them besides the originals. */
export function MyEvoCards({ evo, data, onBrowse, onOpenEvo }: Props) {
  if (evo.choices.length === 0) {
    return (
      <section className="evo-mine-empty-box panel reveal">
        <h2 className="gen-h2">Aún no tienes evos guardadas</h2>
        <p>
          Ve a «Evos a tu elección», abre una evolución, elige una carta en la tabla de cartas elegibles (o en el ranking) y pulsa
          <b> Añadir a mis evos</b>. El generador la usará ya evolucionada.
        </p>
        <button type="button" className="pl-btn" onClick={onBrowse}>Ir a Evos a tu elección</button>
      </section>
    );
  }
  return (
    <section className="evo-mine panel reveal">
      <p className="evo-mine-note">El generador las usa además de las originales (nunca las dos a la vez en una plantilla).</p>
      <ul className="evo-mine-list">
        {evo.choices.map((c) => (
          <MyCard key={`${c.evoId}:${c.cardId}`} choice={c} data={data} onRemove={() => evo.remove(c)} onOpenEvo={onOpenEvo} />
        ))}
      </ul>
    </section>
  );
}
