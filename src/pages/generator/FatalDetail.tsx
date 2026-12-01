import { useMemo, type RefObject } from 'react';
import { AuroraArrive } from '../../components/AuroraArrive';
import { BackHeader, UNSAVED_ESCAPE_NOTICE } from '../../components/BackHeader';
import type { DataBundle, Player } from '../../data/types';
import type { FatalMode } from '../../engine/fatal';
import { ltmCardsForCap } from '../../engine/ltm';
import type { GeneratorResult } from '../../engine/optimizer';
import type { LtmRatings } from '../../lib/cards/ltmRatings';
import { FatalPlantillaView } from './FatalPlantilla';
import { FATAL_MODE_INFO } from './fatalText';
import { Computing } from './FatalStatus';
import type { FatalSquadsState } from './fatalSquadsService';

interface Props {
  mode: FatalMode;
  index: number;
  result: GeneratorResult | null;
  state: FatalSquadsState;
  data: DataBundle;
  ltmRatings: LtmRatings;
  evoCards: readonly Player[];
  onBack: () => void;
  /** Root of the detail (scope of its Escape handling). */
  rootRef?: RefObject<HTMLDivElement>;
  /** A first Escape found unsaved work: ask before leaving. */
  askingToLeave?: boolean;
}

/** One plantilla full width: back button and the squad (its hero shows the title) with its swap pool for this cap. */
export function FatalDetail({ mode, index, result, state, data, ltmRatings, evoCards, onBack, rootRef, askingToLeave = false }: Props) {
  const plantilla = data.fatal[mode].plantillas[index];
  const cap = plantilla?.cap ?? 99;
  // The user's cards for this cap: LTM cards at their saved rating, a maxed one lowered to the cap.
  const pool = useMemo<Player[]>(() => {
    const ltm = new Map(ltmCardsForCap(data.ltm, data.byId, ltmRatings, cap).map((p) => [p.id, p]));
    return [...data.players.map((p) => ltm.get(p.id) ?? p), ...evoCards];
  }, [data.ltm, data.byId, data.players, ltmRatings, evoCards, cap]);
  if (!plantilla) return null;
  return (
    <AuroraArrive className="evo-detail" rootRef={rootRef}>
      <BackHeader
        backLabel={`Plantillas ${FATAL_MODE_INFO[mode].label.replace('Fatal ', '')}`} onBack={onBack}
        notice={askingToLeave ? UNSAVED_ESCAPE_NOTICE : null}
      />
      {result ? (
        <FatalPlantillaView
          key={`${mode}:${index}`} result={result} plantilla={plantilla} mode={mode} week={data.fatal[mode].week} data={data} pool={pool}
        />
      ) : <Computing state={state} />}
    </AuroraArrive>
  );
}
