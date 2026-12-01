import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { DataBundle, Player } from '../../data/types';
import { buildIndex, type IndexedPlayer } from '../../lib/cards/playerFilters';
import { useCardFlight, type CardFlightApi } from '../../lib/motion/useCardFlight';
import { PlayerDetail } from './PlayerDetail';
import '../../styles/players.css';

export interface PlayerSheet {
  /** Spread on the container of the cards (remembers the pressed `.card` for the tornado flight). */
  bind: CardFlightApi['bind'];
  /** Opens the sheet of ANY card as displayed (evolved cards and LTM cards at a rating are synthetic players). */
  open: (player: Player) => void;
  /** The sheet, to render once on the page (null while closed). */
  sheet: ReactNode;
}

/** Player sheet + tornado flight for a card that is not in the players list (evolved, LTM at a rating, reward cards). */
export function usePlayerSheet(data: DataBundle): PlayerSheet {
  const [selected, setSelected] = useState<IndexedPlayer | null>(null);
  const close = useCallback(() => setSelected(null), []);
  const flight = useCardFlight();
  const { lookups } = data;
  const { launch } = flight;
  const open = useCallback(
    (player: Player) => launch(() => setSelected(buildIndex([player], lookups)[0] ?? null)),
    [launch, lookups],
  );
  const { cardStyles } = data;
  return useMemo(() => ({
    bind: flight.bind,
    open,
    sheet: selected ? <PlayerDetail entry={selected} cardStyle={cardStyles[selected.p.cardBg]} onClose={close} /> : null,
  }), [flight.bind, open, selected, cardStyles, close]);
}
