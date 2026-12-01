import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DataBundle, FatalPlantilla, Player } from '../../data/types';
import type { FatalMode } from '../../engine/fatal';
import type { GeneratorInput, GeneratorResult } from '../../engine/optimizer';
import { isIcon } from '../../engine/chemistry';
import { fatalMaxIcons } from '../../engine/fatalSquads';
import { teamRating } from '../../engine/teamRating';
import { useFit } from '../../lib/generator/generatorFitHook';
import { describeSquad, formatPct } from '../../lib/generator/generatorView';
import { ChemBreakdown } from '../../components/ChemBreakdown';
import { EditableSquad } from '../../components/EditableSquad';
import { RewardList } from '../sbcs/RewardList';
import { MyClubGuide } from './MyClubGuide';
import { SummaryPanel } from './SummaryPanel';
import { BonusList } from './BonusList';
import { capLabel, FATAL_MODE_INFO } from './fatalText';
import { SeriesLogo } from './SeriesLogo';
import { PointsNumeral } from '../../components/PointsNumeral';

interface Props {
  result: GeneratorResult;
  plantilla: FatalPlantilla;
  mode: FatalMode;
  week: string;
  data: DataBundle;
  /** The user's cards for this cap (LTM at saved rating, a maxed one lowered to the cap): swap alternatives and search. */
  pool: readonly Player[];
}

/**
 * One plantilla, laid out like an SBC: header with the cap and the squad's key numbers, the editable squad with the
 * summary, the week's bonuses and the rewards beside it, then the chemistry breakdown (and the duel guide in My Club).
 */
export function FatalPlantillaView({ result, plantilla, mode, week, data, pool }: Props) {
  const { option, formation } = result;
  const [edited, setEdited] = useState<Player[] | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  const fit = useFit(detailRef);
  const squad = useMemo(() => edited ?? option?.players ?? [], [edited, option]);
  const view = useMemo(
    () => (formation ? describeSquad(formation.slots, squad, plantilla.bonuses) : null),
    [formation, squad, plantilla.bonuses],
  );
  // Per-player cap: the card-swap alternatives come from cards at or below this plantilla's max rating.
  const capPool = useMemo(() => pool.filter((p) => p.rating <= plantilla.cap), [pool, plantilla.cap]);
  const info = FATAL_MODE_INFO[mode];
  const maxIcons = fatalMaxIcons(mode, plantilla.cap);
  const input = useMemo<GeneratorInput>(() => ({
    formation: null, ovrMin: 0, ovrMax: plantilla.cap, bonuses: plantilla.bonuses, mode, opponentMaxOvr: plantilla.cap, maxIcons,
  }), [plantilla, mode, maxIcons]);
  // The pack search rebuilds the generator's rivals from this (inside its worker) to rank packs with the same score.
  const rivalSource = useMemo(() => ({ players: data.players, formations: data.formations, input }), [data.players, data.formations, input]);

  const tags = option && formation ? [
    formation.name, `Media ${teamRating(squad.map((p) => p.rating))}`, `Química ${view?.chem.total ?? 0}`,
    `${formatPct(option.stats.win)} victorias`,
    ...(maxIcons !== undefined ? [`Máx. ${maxIcons} iconos (${squad.filter(isIcon).length})`] : []),
  ] : [];

  const hero = (
    <header className="sbc-hero panel fg-hero">
      <span className="hero-rim" aria-hidden="true"><i /></span>
      <SeriesLogo cap={plantilla.cap} size="hero" />
      <div className="sbc-hero-text">
        <p className="sbc-crumb">{info.label} · semana {week.replace(/^27_/, '')}</p>
        <h2 className="sbc-title">{capLabel(plantilla.cap)}</h2>
        <p className="sbc-desc">{info.help} Todas las cartas (tuyas y del rival) de {plantilla.cap >= 99 ? 'cualquier media' : `${plantilla.cap} o menos`}.</p>
        {tags.length > 0 && (
          <ul className="sbc-tags">
            {tags.map((t) => <li key={t}>{t}</li>)}
            {plantilla.points != null && <li className="sbc-tag-pts"><PointsNumeral value={plantilla.points} size="md" /></li>}
          </ul>
        )}
      </div>
    </header>
  );

  if (!option || !formation || !view) {
    return (
      <article className="sbc-detail">
        {hero}
        <div className="gen-warning panel" role="alert">
          <h2 className="gen-h2">Sin plantilla con química 33</h2>
          <p>{result.message ?? 'No hay ninguna plantilla que cumpla este tope de media con química 33.'}</p>
        </div>
      </article>
    );
  }

  const displayOption = { players: squad, chemistry: view.chem.total, rating: teamRating(squad.map((p) => p.rating)), stats: option.stats };

  return (
    // Cards swapped by hand are lost when the detail is left: Escape asks first (hooks/useEscapeBack).
    <article
      ref={detailRef} className="sbc-detail fg-detail" style={fit ? ({ '--fit-h': `${fit.height}px` } as CSSProperties) : undefined}
      data-unsaved={edited ? '' : undefined}
    >
      {hero}
      <EditableSquad
        className="sbc-body fg-body" asideClassName="sbc-aside fg-aside"
        slots={formation.slots} players={squad} pool={capPool} bonuses={plantilla.bonuses} mode={mode}
        cardStyles={data.cardStyles} animateKey={`${mode}:${plantilla.cap}`} onChange={setEdited} maxIcons={maxIcons} rivalSource={rivalSource}
        aside={(
          <>
            <div className="fg-col">
              <BonusList plantilla={plantilla} data={data} />
              <RewardList title="Recompensas" rewards={plantilla.rewards} data={data} compact />
            </div>
            <div className="fg-col">
              {edited && (
                <p className="fg-edited" role="status">
                  Plantilla editada: media y química se recalculan; las victorias son las de la plantilla óptima.
                  <button type="button" onClick={() => setEdited(null)}>Restaurar</button>
                </p>
              )}
              <SummaryPanel option={displayOption} input={input} formation={formation} formationsTried={result.formationsTried} />
            </div>
          </>
        )}
      />
      {mode === 'myclub' && <MyClubGuide squad={squad} cards={view.cards} data={data} opponentMaxOvr={plantilla.cap} />}
      <ChemBreakdown slots={formation.slots} squad={squad} chem={view.chem} lookups={data.lookups} />
    </article>
  );
}
