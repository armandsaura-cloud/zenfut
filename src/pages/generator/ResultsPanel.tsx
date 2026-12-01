import { useEffect, useMemo, useState } from 'react';
import type { DataBundle, Player } from '../../data/types';
import { buildPool } from '../../engine/optimizer';
import { teamRating } from '../../engine/teamRating';
import { describeSquad } from '../../lib/generator/generatorView';
import { ChemBreakdown } from '../../components/ChemBreakdown';
import { EditableSquad } from '../../components/EditableSquad';
import { MyClubGuide } from './MyClubGuide';
import { SummaryPanel } from './SummaryPanel';
import type { RunOutcome } from './useGenerator';

interface Props {
  outcome: RunOutcome;
  data: DataBundle;
  /** True while a newer run is computing: the previous result stays visible but dimmed. */
  stale: boolean;
}

/**
 * Everything shown after a run: the squad on the pitch (editable — remove a card and pick an alternative), the summary
 * (plus the duel-by-duel guide in Fatal My Club) and the chemistry breakdown, or the engine's message.
 */
export function ResultsPanel({ outcome, data, stale }: Props) {
  const { input, result, runId } = outcome;
  const { option, formation } = result;
  const [edited, setEdited] = useState<Player[] | null>(null);
  useEffect(() => { setEdited(null); }, [runId]);

  const lockedIds = useMemo(() => new Set((input.locked ?? []).map((p) => p.id)), [input.locked]);
  const pool = useMemo(
    () => buildPool(data.players, input.poolOverrides ?? [], input.ovrMin, input.ovrMax, input.poolAdditions, input.excludeIds),
    [data.players, input.poolOverrides, input.poolAdditions, input.excludeIds, input.ovrMin, input.ovrMax],
  );
  const squad = useMemo(() => edited ?? option?.players ?? [], [edited, option]);
  // The pack search rebuilds the generator's rivals from this (inside its worker) to rank packs with the same score.
  const rivalSource = useMemo(() => ({ players: data.players, formations: data.formations, input }), [data.players, data.formations, input]);
  const view = useMemo(
    () => (formation ? describeSquad(formation.slots, squad, input.bonuses) : null),
    [formation, squad, input.bonuses],
  );

  if (!option || !formation || !view) {
    return (
      <div className="gen-warning panel" role="alert">
        <h2 className="gen-h2">No se pudo generar una plantilla</h2>
        <p>{result.message ?? 'No existe ninguna plantilla que cumpla los parámetros elegidos.'}</p>
        <p className="gen-muted">Prueba a ampliar el rango de valoración o a cambiar de formación.</p>
      </div>
    );
  }

  const displayOption = { players: squad, chemistry: view.chem.total, rating: teamRating(squad.map((p) => p.rating)), stats: option.stats };

  return (
    <div className={`gen-result${stale ? ' stale' : ''}`} aria-busy={stale}>
      {result.message && <p className="gen-note" role="status">{result.message}</p>}
      <EditableSquad
        className={`gen-stage${input.mode === 'myclub' ? ' myclub' : ''}`} asideClassName="gen-side"
        slots={formation.slots} players={squad} pool={pool} bonuses={input.bonuses} mode={input.mode}
        cardStyles={data.cardStyles} animateKey={String(runId)} lockedIds={lockedIds} onChange={setEdited} maxIcons={input.maxIcons} rivalSource={rivalSource}
        aside={(
          <>
            <SummaryPanel option={displayOption} input={input} formation={formation} formationsTried={result.formationsTried} />
            {input.mode === 'myclub' && (
              <MyClubGuide squad={squad} cards={view.cards} data={data} opponentMaxOvr={input.opponentMaxOvr} />
            )}
          </>
        )}
      />
      <ChemBreakdown slots={formation.slots} squad={squad} chem={view.chem} lookups={data.lookups} />
    </div>
  );
}
