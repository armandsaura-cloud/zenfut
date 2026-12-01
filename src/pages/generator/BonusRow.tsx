import type { SelectOption } from '../../components/MultiSelect';
import { SingleSelect } from '../../components/SingleSelect';
import {
  COUNT_BOUNDS, ELEMENT_KINDS, isTeamKind, KIND_LABELS, TEAM_KINDS,
  type BonusDraft, type BonusKind, type ElementKind, type StatKey, type TeamKind,
} from '../../lib/generator/generatorForm';
import { teamBonusText } from '../../lib/generator/generatorView';
import type { FilterOptions } from '../players/filterOptions';
import { Stepper } from './Stepper';

const STATS: readonly { key: StatKey; label: string }[] = [
  { key: 'att', label: 'Ataque' },
  { key: 'ctl', label: 'Control' },
  { key: 'def', label: 'Defensa' },
];
const PLACEHOLDERS: Readonly<Record<ElementKind, string>> = {
  nation: 'Elegir nación…', league: 'Elegir liga…', club: 'Elegir club…', color: 'Elegir tipo de carta…',
};
const SEARCH: Readonly<Record<ElementKind, string>> = {
  nation: 'Buscar nación…', league: 'Buscar liga…', club: 'Buscar club…', color: 'Buscar tipo de carta…',
};
/** Screen-reader names of the team criteria (the visible caption "Cuántos distintos" is decorative). */
const TEAM_NAMES: Readonly<Record<TeamKind, string>> = {
  colors: 'Número de tipos de carta distintos',
  nations: 'Número de naciones distintas',
  leagues: 'Número de ligas distintas',
  clubs: 'Número de clubes distintos',
  special_cards: 'Número de cartas especiales',
  same_nation: 'Jugadores de la misma nación', same_league: 'Jugadores de la misma liga', same_club: 'Jugadores del mismo club',
};
/** What the count stepper counts, for its screen-reader name ("Aumentar cantidad de naciones del bonus 1"). */
const COUNTED: Readonly<Record<TeamKind, string>> = {
  colors: 'de tipos de carta', nations: 'de naciones', leagues: 'de ligas', clubs: 'de clubes', special_cards: 'de cartas especiales',
  same_nation: 'de jugadores de la misma nación', same_league: 'de jugadores de la misma liga', same_club: 'de jugadores del mismo club',
};
const OPS = [['min', 'Mínimo'], ['max', 'Máximo']] as const;

const optionsFor = (kind: ElementKind, options: FilterOptions): readonly SelectOption<string | number>[] =>
  kind === 'nation' ? options.nations
    : kind === 'league' ? options.leagues
      : kind === 'club' ? options.clubs
        : options.rarities;

interface Props {
  draft: BonusDraft;
  /** One-based position shown in labels ("bonus 2"). */
  index: number;
  options: FilterOptions;
  onChange: (next: BonusDraft) => void;
  onRemove: (key: number) => void;
}

/** A row of criterion toggle buttons with a small caption (one pressed per bonus, Tab moves between them). */
function KindRow({ caption, kinds, draft, onPick }: {
  caption: string; kinds: readonly BonusKind[]; draft: BonusDraft; onPick: (kind: BonusKind) => void;
}) {
  return (
    <div className="gen-kinds-row">
      <span className="gen-kinds-cap" aria-hidden="true">{caption}</span>
      <div className="gen-kinds">
        {kinds.map((kind) => (
          <button
            key={kind} type="button" aria-pressed={draft.kind === kind} className={draft.kind === kind ? 'on' : ''}
            aria-label={isTeamKind(kind) ? TEAM_NAMES[kind] : undefined} onClick={() => onPick(kind)}
          >
            {KIND_LABELS[kind]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Minimum / maximum" and the count for a team bonus (how many card types / nations / leagues / clubs). */
function TeamCondition({ draft, kind, context, onChange }: {
  draft: BonusDraft; kind: TeamKind; context: string; onChange: (next: BonusDraft) => void;
}) {
  return (
    <div className="gen-team">
      <div className="gen-seg gen-team-op" role="group" aria-label={`Condición ${context}`}>
        {OPS.map(([op, label]) => (
          <button
            key={op} type="button" aria-pressed={draft.op === op} className={draft.op === op ? 'on' : ''}
            onClick={() => onChange({ ...draft, op })}
          >
            {label}
          </button>
        ))}
      </div>
      <Stepper
        label="Cantidad" context={`${COUNTED[kind]} ${context}`} value={draft.count} min={COUNT_BOUNDS.min} max={COUNT_BOUNDS.max} signed={false}
        onChange={(count) => onChange({ ...draft, count })}
      />
      <p className="gen-team-text">
        <b>{teamBonusText({ kind, op: draft.op, value: draft.count })}</b>: si la plantilla lo cumple, suma a las 11 cartas.
      </p>
    </div>
  );
}

/**
 * One bonus: its criterion (cards of one nation / league / club, or how many different card types / nations / leagues /
 * clubs the squad has), the target or condition, and the Ataque / Control / Defensa it adds.
 */
export function BonusRow({ draft, index, options, onChange, onRemove }: Props) {
  const context = `del bonus ${index}`;
  const pick = (kind: BonusKind) => { if (draft.kind !== kind) onChange({ ...draft, kind, id: null }); };
  const { kind } = draft;
  return (
    <li className="gen-bonus">
      <div className="gen-bonus-top">
        <span className="gen-bonus-name">Bonus {index}</span>
        <button type="button" className="gen-x" aria-label={`Quitar bonus ${index}`} onClick={() => onRemove(draft.key)}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
        </button>
      </div>
      <div className="gen-kinds-group" role="group" aria-label={`Criterio del bonus ${index}`}>
        <KindRow caption="Cartas de" kinds={ELEMENT_KINDS} draft={draft} onPick={pick} />
        <KindRow caption="Cuántos distintos" kinds={TEAM_KINDS} draft={draft} onPick={pick} />
      </div>
      {isTeamKind(kind) ? (
        <TeamCondition draft={draft} kind={kind} context={context} onChange={onChange} />
      ) : (
        <SingleSelect
          key={kind} label={`${KIND_LABELS[kind]} ${context}`} options={optionsFor(kind, options)}
          value={draft.id} placeholder={PLACEHOLDERS[kind]} searchPlaceholder={SEARCH[kind]}
          onChange={(id) => onChange({ ...draft, id })}
        />
      )}
      <div className="gen-steps">
        {STATS.map((s) => (
          <Stepper
            key={s.key} label={s.label} context={context} value={draft[s.key]}
            onChange={(value) => onChange({ ...draft, [s.key]: value })}
          />
        ))}
      </div>
    </li>
  );
}
