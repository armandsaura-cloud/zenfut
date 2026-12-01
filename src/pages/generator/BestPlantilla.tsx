import { useMemo, useRef, type CSSProperties } from 'react';
import type { DataBundle, FatalPlantilla } from '../../data/types';
import type { BestTag } from '../../engine/bestPool';
import { isIcon } from '../../engine/chemistry';
import type { FatalMode } from '../../engine/fatal';
import { fatalMaxIcons } from '../../engine/fatalSquads';
import type { GeneratorInput, GeneratorResult } from '../../engine/optimizer';
import { teamRating } from '../../engine/teamRating';
import { useFit } from '../../lib/generator/generatorFitHook';
import { describeSquad, formatPct } from '../../lib/generator/generatorView';
import { ChemBreakdown } from '../../components/ChemBreakdown';
import { EditableSquad } from '../../components/EditableSquad';
import { RewardList } from '../sbcs/RewardList';
import { BonusList } from './BonusList';
import { bestTagLabel, bestTagLine } from './bestText';
import { capLabel, FATAL_MODE_INFO } from './fatalText';
import { MyClubGuide } from './MyClubGuide';
import { SeriesLogo } from './SeriesLogo';
import { PointsNumeral } from '../../components/PointsNumeral';
import { SummaryPanel } from './SummaryPanel';

interface Props {
  result: GeneratorResult;
  plantilla: FatalPlantilla;
  mode: FatalMode;
  week: string;
  data: DataBundle;
  /** Card id to why it is special (evolved, LTM at max, elite final stage). */
  tags: ReadonlyMap<string, BestTag>;
}

const noChange = () => undefined;

/**
 * One Best plantilla, read-only: the same layout as a Fatal plantilla (hero, pitch, bonuses, rewards, summary,
 * chemistry) but the squad cannot be edited, and the cards made by an evo or LTM say so.
 */
export function BestPlantillaView({ result, plantilla, mode, week, data, tags }: Props) {
  const { option, formation } = result;
  const detailRef = useRef<HTMLElement>(null);
  const fit = useFit(detailRef);
  const squad = useMemo(() => option?.players ?? [], [option]);
  const view = useMemo(
    () => (formation ? describeSquad(formation.slots, squad, plantilla.bonuses) : null),
    [formation, squad, plantilla.bonuses],
  );
  const info = FATAL_MODE_INFO[mode];
  const maxIcons = fatalMaxIcons(mode, plantilla.cap);
  const input = useMemo<GeneratorInput>(() => ({
    formation: null, ovrMin: 0, ovrMax: plantilla.cap, bonuses: plantilla.bonuses, mode, opponentMaxOvr: plantilla.cap, maxIcons,
  }), [plantilla, mode, maxIcons]);
  const special = squad.flatMap((p) => {
    const tag = tags.get(p.id);
    return tag ? [{ id: p.id, line: bestTagLine(p.name, tag) }] : [];
  });

  const tagList = option && formation ? [
    formation.name, `Media ${teamRating(squad.map((p) => p.rating))}`, `Química ${view?.chem.total ?? 0}`,
    `${formatPct(option.stats.win)} victorias`,
    ...(maxIcons !== undefined ? [`Máx. ${maxIcons} iconos (${squad.filter(isIcon).length})`] : []),
  ] : [];

  const hero = (
    <header className="sbc-hero panel fg-hero">
      <span className="hero-rim" aria-hidden="true"><i /></span>
      <SeriesLogo cap={plantilla.cap} size="hero" />
      <div className="sbc-hero-text">
        <p className="sbc-crumb">Best · {info.label} · semana {week.replace(/^27_/, '')}</p>
        <h2 className="sbc-title">{capLabel(plantilla.cap)}</h2>
        <p className="sbc-desc">{info.help} Plantilla ideal con todas las cartas del juego, no con las tuyas.</p>
        {tagList.length > 0 && (
          <ul className="sbc-tags">
            {tagList.map((t) => <li key={t}>{t}</li>)}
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

  return (
    <article ref={detailRef} className="sbc-detail fg-detail best-detail" style={fit ? ({ '--fit-h': `${fit.height}px` } as CSSProperties) : undefined}>
      {hero}
      <EditableSquad
        className="sbc-body fg-body" asideClassName="sbc-aside fg-aside" readOnly
        slots={formation.slots} players={squad} pool={[]} bonuses={plantilla.bonuses} mode={mode}
        cardStyles={data.cardStyles} animateKey={`best:${mode}:${plantilla.cap}`} onChange={noChange} maxIcons={maxIcons}
        cardTag={(_, p) => {
          const tag = tags.get(p.id);
          return tag ? <span className={`best-card-tag ${tag.kind}`} title={bestTagLine(p.name, tag)}>{bestTagLabel(tag)}</span> : null;
        }}
        aside={(
          <>
            <div className="fg-col">
              <BonusList plantilla={plantilla} data={data} />
              <RewardList title="Recompensas" rewards={plantilla.rewards} data={data} compact />
            </div>
            <div className="fg-col">
              <SummaryPanel option={option} input={input} formation={formation} formationsTried={result.formationsTried} />
              {special.length > 0 && (
                <section className="sbc-card panel best-special" aria-label="Evos y LTM de la plantilla">
                  <h3 className="gen-h2">Evos y LTM usadas</h3>
                  <ul>{special.map((s) => <li key={s.id}>{s.line}</li>)}</ul>
                </section>
              )}
            </div>
          </>
        )}
      />
      {mode === 'myclub' && <MyClubGuide squad={squad} cards={view.cards} data={data} opponentMaxOvr={plantilla.cap} />}
      <ChemBreakdown slots={formation.slots} squad={squad} chem={view.chem} lookups={data.lookups} />
    </article>
  );
}
