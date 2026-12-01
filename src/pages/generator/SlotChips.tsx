import type { PlayerChem } from '../../engine/chemistry';
import type { FatalCard } from '../../engine/fatal';

const DIAMONDS = [1, 2, 3] as const;

interface Props {
  chem: PlayerChem;
  card: FatalCard;
  /** A card the user locked: shown with a green check. */
  locked?: boolean;
  /** My Club: the filler card (the 11th, not needed in the 10 duels), shown with a gold "Carta 11" tag. */
  duel11?: boolean;
}

/** Chip row under a pitch card: chemistry diamonds (0-3) and effective duel values ATA / CON / DEF. */
export function SlotChips({ chem, card, locked = false, duel11 = false }: Props) {
  const reserve = duel11 ? 'Carta 11 (relleno): la más floja, no hace falta en los 10 duelos; guárdala para el final. ' : '';
  const label = `${reserve}${locked ? 'Jugador fijo. ' : ''}Química ${chem.chem} de 3. Valores en duelo: ataque ${card.att}, control ${card.ctl}, defensa ${card.def}.`;
  return (
    <div className={`gen-chips${locked ? ' locked' : ''}${duel11 ? ' duel11' : ''}`} role="group" aria-label={label} title={label}>
      {duel11 && <span className="gen-duel11" aria-hidden="true">Carta 11</span>}
      {locked && (
        <span className="gen-check on" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.4 2.4 4.6-5" /></svg></span>
      )}
      <span className="gen-diamonds" aria-hidden="true">
        {DIAMONDS.map((n) => <i key={n} className={n <= chem.chem ? 'on' : ''} />)}
      </span>
      <span className="gen-v att" aria-hidden="true">{card.att}</span>
      <span className="gen-v ctl" aria-hidden="true">{card.ctl}</span>
      <span className="gen-v def" aria-hidden="true">{card.def}</span>
    </div>
  );
}
