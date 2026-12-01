import { useMemo } from 'react';
import { BackHeader } from '../../components/BackHeader';
import type { DataBundle, Player } from '../../data/types';
import type { EvoChoices } from '../../lib/evo/evoChoices';
import { cardAtLevel, TOP_EVOLVED, topEvolved, type EvoEntry, type EvoMetric, type EvolvedPair } from '../../lib/evo/evoView';
import { EligibleCards } from './EligibleCards';
import { EvoAddPanel } from './EvoAddPanel';
import { EvoHowToEarn, EvoInfo } from './EvoInfo';
import { EvoTopCards } from './EvoTopCards';

interface Props {
  entry: EvoEntry;
  /** Cards that can do this evolution, best rated first. */
  list: Player[];
  pickedId: string | undefined;
  metric: EvoMetric;
  evo: EvoChoices;
  data: DataBundle;
  backLabel: string;
  onBack: () => void;
  onMetric: (metric: EvoMetric) => void;
  onPick: (card: Player) => void;
}

/** Full-width detail of one evolution: top cards, add panel (standard), how to earn, info and eligible cards. */
export function EvoDetail({ entry, list, pickedId, metric, evo, data, backLabel, onBack, onMetric, onPick }: Props) {
  const { key } = entry;
  const top = useMemo(() => topEvolved(entry, list, data.byId, TOP_EVOLVED, metric), [entry, list, data.byId, metric]);
  const pickedCard = pickedId ? list.find((p) => p.id === pickedId) : undefined;
  const pickedPair = useMemo<EvolvedPair | null>(
    () => (pickedCard ? { base: pickedCard, evolved: cardAtLevel(entry, pickedCard, entry.points.length, data.byId) } : null),
    [entry, pickedCard, data.byId],
  );
  const card = pickedPair?.base ?? top[0]?.base ?? null;

  const standardId = entry.standard?.id ?? null;
  const standardEvo = standardId === null ? undefined : data.evos.standard.find((e) => e.id === standardId);
  // A copy of the evo is saved with the card: the weekly rotation removes the evo, the card stays evolved in the game.
  const evoAdd = standardEvo === undefined ? undefined : (pair: EvolvedPair) => evo.add({ evoId: standardEvo.id, cardId: pair.base.id, evo: standardEvo });
  const evoAdded = (pair: EvolvedPair) => evo.choices.some((c) => c.evoId === standardId && c.cardId === pair.base.id);

  return (
    <div className="evo-detail">
      <BackHeader backLabel={backLabel} title={entry.name} onBack={onBack} />
      {/* Both per-evo keys are prefixed: siblings must never share a key, or React keeps the old section on screen. */}
      {top.length > 0 ? (
        <EvoTopCards
          key={`top-${key}`} entry={entry} top={top} picked={pickedPair} data={data} metric={metric} onMetric={onMetric}
          onAdd={evoAdd} isAdded={evoAdded}
        />
      ) : (
        <div className="gen-warning panel" role="status">Ninguna carta del juego cumple los requisitos de esta evolución.</div>
      )}
      {entry.standard && <EvoAddPanel evo={entry.standard} picked={pickedPair} onAdd={evoAdd} isAdded={evoAdded} />}
      <div className="evo-layout reveal">
        <div className="evo-main"><EvoHowToEarn entry={entry} card={card} data={data} /></div>
        <EvoInfo entry={entry} data={data} />
      </div>
      {list.length > 0 && <EligibleCards key={`eligible-${key}`} eligible={list} selectedId={pickedPair?.base.id ?? null} onPick={onPick} data={data} />}
    </div>
  );
}
