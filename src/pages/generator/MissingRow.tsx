import { memo } from 'react';
import { Card } from '../../components/Card';
import type { CardStyle, Player } from '../../data/types';

const CARD_WIDTH = 46;

interface Props {
  card: Player;
  style: CardStyle | undefined;
  missing: boolean;
  /** Label of the action button: "Quitar" in the list, "No la tengo" / "La tengo" in the search. */
  actionLabel: string;
  onAction: (card: Player) => void;
}

/** One card line: small card, name, position and rating, and its action button. */
export const MissingRow = memo(function MissingRow({ card, style, missing, actionLabel, onAction }: Props) {
  return (
    <li className={`mc-row${missing ? ' on' : ''}`}>
      <Card player={card} style={style} width={CARD_WIDTH} interactive={false} />
      <span className="mc-info">
        <b className="mc-name">{card.name}</b>
        <small>{card.pos} · {card.rating}</small>
      </span>
      <button
        type="button" className={`mc-toggle${missing ? ' on' : ''}`}
        aria-label={`${actionLabel}: ${card.name} (${card.rating})`} onClick={() => onAction(card)}
      >
        {actionLabel}
      </button>
    </li>
  );
});
