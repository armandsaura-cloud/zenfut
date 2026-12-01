import { useCallback, useMemo, useRef, type SyntheticEvent } from 'react';
import { boxOf } from './auroraGeometry';
import { startCardFlight } from './cardFlight';
import { cardShapedBox } from './cardFlightGeometry';

/** Height of the card-shaped start box built on a table row's face thumbnail. */
const ROW_START_HEIGHT = 46;

export interface CardFlightApi {
  /** Spread on the container of the cards: remembers which `.card` was pressed (mouse or Enter/Space). */
  bind: { onClickCapture: (e: SyntheticEvent) => void; onKeyDownCapture: (e: SyntheticEvent) => void };
  /** Opens the sheet through the flight; `row` = the pressed table row (no card there: it flies from its face thumbnail). */
  launch: (open: () => void, row?: HTMLElement | null) => void;
}

export function useCardFlight(): CardFlightApi {
  const last = useRef<HTMLElement | null>(null);
  const remember = useCallback((e: SyntheticEvent) => {
    last.current = e.target instanceof Element ? e.target.closest<HTMLElement>('.card') : null;
  }, []);
  const launch = useCallback((open: () => void, row?: HTMLElement | null) => {
    const card = last.current;
    last.current = null;
    if (row) {
      const thumb = row.querySelector<HTMLElement>('.pl-face') ?? row;
      startCardFlight({ box: cardShapedBox(boxOf(thumb.getBoundingClientRect()), ROW_START_HEIGHT) }, open);
      return;
    }
    startCardFlight({ element: card }, open);
  }, []);
  return useMemo(() => ({ bind: { onClickCapture: remember, onKeyDownCapture: remember }, launch }), [remember, launch]);
}
