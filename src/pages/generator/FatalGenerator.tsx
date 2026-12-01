import { useCallback, useMemo, useRef, useState } from 'react';
import { scrollMainTop } from '../../components/MobileBack';
import type { DataBundle, Player } from '../../data/types';
import type { FatalMode } from '../../engine/fatal';
import { FATAL_MODES } from '../../engine/fatalSquads';
import { useEscapeBack } from '../../hooks/useEscapeBack';
import { mineFlags } from '../../lib/fatal/fatalTiles';
import { useMissingCards } from '../../lib/generator/missingCards';
import type { LtmRatings } from '../../lib/cards/ltmRatings';
import { FatalDetail } from './FatalDetail';
import { FatalGrid } from './FatalGrid';
import { Computing, UserCardsStatus } from './FatalStatus';
import { useFatalSquads } from './fatalSquadsService';
import '../../styles/evoTiles.css';

interface Props {
  mode: FatalMode;
  data: DataBundle;
  /** Saved on the LTM page: the squads (and the card-swap pool) use the user's LTM cards at these ratings. */
  ltmRatings: LtmRatings;
  /** The user's evolved cards (Evos page): added to the pool, their originals stay. */
  evoCards: readonly Player[];
}

/**
 * Automatic Fatal for one mode: a grid with the week's 7 plantillas (squad already computed in data/fatal_squads.json,
 * best card on each tile); opening one shows it full width in place of the grid.
 */
export function FatalGenerator({ mode, data, ltmRatings, evoCards }: Props) {
  const state = useFatalSquads();
  const missingCount = useMissingCards().ids.length;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const mine = useMemo(() => mineFlags(state.slots, data.byId), [state.slots, data.byId]);
  const usedIn = mine.sim.filter(Boolean).length + mine.myclub.filter(Boolean).length;
  const total = FATAL_MODES.reduce((n, m) => n + data.fatal[m].plantillas.length, 0);

  const open = useCallback((index: number) => { setOpenIndex(index); scrollMainTop(); }, []);
  const close = useCallback(() => { setOpenIndex(null); scrollMainTop(); }, []);
  const detailRef = useRef<HTMLDivElement>(null);
  const askingToLeave = useEscapeBack(openIndex !== null, close, detailRef);

  if (openIndex !== null) {
    return (
      <FatalDetail
        mode={mode} index={openIndex} result={state.slots?.[mode][openIndex] ?? null} state={state} data={data}
        ltmRatings={ltmRatings} evoCards={evoCards} onBack={close} rootRef={detailRef} askingToLeave={askingToLeave}
      />
    );
  }
  return (
    <>
      <UserCardsStatus state={state} usedIn={usedIn} total={total} missingCount={missingCount} />
      {state.error && !state.slots && <Computing state={state} />}
      <FatalGrid mode={mode} squads={state.slots} mine={mine[mode]} data={data} onOpen={open} scope="fatal" />
    </>
  );
}
