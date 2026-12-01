import { useMemo } from 'react';
import { BreathLoader } from '../../components/BreathLoader';
import { Card } from '../../components/Card';
import { ChemBreakdown } from '../../components/ChemBreakdown';
import { Pitch } from '../../components/Pitch';
import type { DataBundle, Lookups, Sbc } from '../../data/types';
import { computeChemistry, MAX_TEAM_CHEM, type PlayerChem } from '../../engine/chemistry';
import { isSpecialCard } from '../../engine/sbcConditions';
import { isFreeExchange } from '../../engine/sbcModel';
import type { SbcSolution, SbcSolveResult, SolutionKind } from '../../engine/sbcSolver';
import { conditionText, targetText } from '../../lib/sbc/sbcText';
import type { SolveState } from './useSbcSolver';

const DIAMONDS = [1, 2, 3] as const;
const LIST_CARD_WIDTH = 150;
const FULL_SQUAD = 11;

function ChemChip({ chem }: { chem: PlayerChem }) {
  const oop = chem.reason === 'out-of-position';
  const label = oop ? 'Fuera de posición: química 0' : `Química ${chem.chem} de 3`;
  return (
    <div className={`gen-chips${oop ? ' sbc-oop' : ''}`} role="img" aria-label={label} title={label}>
      <span className="gen-diamonds" aria-hidden="true">{DIAMONDS.map((n) => <i key={n} className={n <= chem.chem ? 'on' : ''} />)}</span>
      {oop && <span aria-hidden="true">FP</span>}
    </div>
  );
}

/** Name and one-line help of each kind of option. */
const OPTION_TEXT: Readonly<Record<SolutionKind, { name: string; help: string }>> = {
  gold: { name: 'Oros primero', help: 'Media más baja usando solo oros 75-88; si no basta, se añaden en este orden platas, bronces, oros 89+ y, al final, cartas especiales.' },
  low: { name: 'Media más baja', help: 'Media más baja empezando por bronces; si no basta, se añaden en este orden platas, oros 75-88, oros 89+ y, al final, cartas especiales.' },
  both: { name: 'Oros y media baja', help: 'Con estos requisitos la plantilla de oros primero es también la de media más baja.' },
  alt: { name: 'Alternativa', help: 'Otra plantilla válida que no repite ninguna carta de las otras opciones (mismo orden de cartas que «Oros primero»).' },
};

const SPECIAL_RULE = 'Cartas especiales: solo las que pide el SBC y, si hay que elegir, las de menor media.';
const RATING_RULE = 'Como el SBC pide una media de equipo, todas las cartas están cerca de esa media (sin compensar picos altos con cartas bajas).';

function optionNote(solution: SbcSolution, asksRating: boolean): string {
  const reuse = solution.reused > 0
    ? ` No ha sido posible evitar del todo: repite ${solution.reused} ${solution.reused === 1 ? 'jugador' : 'jugadores'} de las otras opciones.`
    : '';
  return `${OPTION_TEXT[solution.kind].help} Cartas usadas: ${solution.pool}. ${SPECIAL_RULE}${asksRating ? ` ${RATING_RULE}` : ''}${reuse}`;
}

interface OptionTabsProps { solutions: readonly SbcSolution[]; selected: number; isPitch: boolean; onSelect: (i: number) => void }

function OptionTabs({ solutions, selected, isPitch, onSelect }: OptionTabsProps) {
  return (
    <div className="gen-options sbc-options" role="group" aria-label="Opciones de plantilla">
      {solutions.map((s, i) => (
        <button key={i} type="button" className={`gen-option${i === selected ? ' on' : ''}`} aria-pressed={i === selected} onClick={() => onSelect(i)}>
          <span className="gen-option-name">{OPTION_TEXT[s.kind].name}</span>
          <span className="gen-option-win">{s.rating}</span>
          <span className="gen-option-sub">{isPitch ? `química ${s.chemistry}` : s.players.map((p) => p.name).join(', ')}</span>
        </button>
      ))}
    </div>
  );
}

function SolutionStats({ solution, chemTarget }: { solution: SbcSolution; chemTarget: number }) {
  const specials = solution.players.filter(isSpecialCard).length;
  const ratings = solution.players.map((p) => p.rating);
  return (
    <dl className="sbc-stats">
      <div className="gen-stat"><dt className="gen-stat-label">Media del equipo</dt><dd className="gen-stat-num ok">{solution.rating}</dd></div>
      <div className="gen-stat">
        <dt className="gen-stat-label">Química</dt>
        <dd className={`gen-stat-num${solution.chemistry >= chemTarget ? ' ok' : ' warn'}`}>{solution.chemistry}<small>/{MAX_TEAM_CHEM}</small></dd>
      </div>
      <div className="gen-stat"><dt className="gen-stat-label">Especiales</dt><dd className="gen-stat-num">{specials}</dd></div>
      <div className="gen-stat">
        <dt className="gen-stat-label">Más alta / baja</dt>
        <dd className="gen-stat-num">{Math.max(...ratings)}<small>/ {Math.min(...ratings)}</small></dd>
      </div>
    </dl>
  );
}

const ChemLegend = () => (
  <p className="gen-legend sbc-legend">
    <i className="gen-diamonds"><i className="on" /><i className="on" /><i /></i> química de cada carta · <b>FP</b> = fuera de posición (química 0).
  </p>
);

function Solving({ fraction }: { fraction: number }) {
  const pct = Math.round(fraction * 100);
  return (
    <div className="gen-empty panel sbc-solving">
      <BreathLoader />
      <p role="status">Buscando las plantillas con las cartas más fáciles de conseguir…</p>
      <div className="sbc-progress" role="progressbar" aria-label="Progreso del cálculo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function NoSolution({ result, lookups }: { result: SbcSolveResult; lookups: Lookups }) {
  return (
    <div className="gen-warning panel" role="alert">
      <h2 className="gen-h2">Sin solución</h2>
      <p>{result.message}</p>
      {result.unmet.length > 0 && (
        <ul className="sbc-unmet">
          {result.unmet.map((g, i) => (
            <li key={i}>{conditionText(g.cond, lookups).label}: pide {targetText(g.cond).toLowerCase()}, lo más cerca fue {Math.floor(g.value)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Props { sbc: Sbc; state: SolveState | null; data: DataBundle; selected: number; onSelect: (i: number) => void }

/** Stable empty value so the chemistry memo below does not recompute on every render. */
const NO_SLOTS: string[] = [];

/** Solver status, then the selected solution: option tabs, pitch (11 cards) or card list, and chemistry breakdown. */
export function SolutionView({ sbc, state, data, selected, onSelect }: Props) {
  const solution = state?.status === 'done' ? state.result.solutions[selected] ?? null : null;
  const slots = state?.status === 'done' ? state.result.slots : NO_SLOTS;
  const chem = useMemo(() => (solution ? computeChemistry(slots, solution.players) : null), [solution, slots]);

  if (!state || state.status === 'solving') return <Solving fraction={state?.status === 'solving' ? state.fraction : 0} />;
  if (state.status === 'error') {
    return <div className="gen-warning panel" role="alert"><h2 className="gen-h2">Error al calcular</h2><p>{state.message}</p></div>;
  }
  if (!solution || !chem) return <NoSolution result={state.result} lookups={data.lookups} />;

  const chemTarget = sbc.conditions.find((c) => c.type === 'chemistry')?.value ?? 0;
  const isPitch = slots.length === FULL_SQUAD;
  return (
    <div className="gen-result sbc-solution">
      {isFreeExchange(sbc) && <p className="gen-note">Vale cualquier carta: elige la opción que prefieras.</p>}
      <OptionTabs solutions={state.result.solutions} selected={selected} isPitch={isPitch} onSelect={onSelect} />
      {isPitch && <SolutionStats solution={solution} chemTarget={chemTarget} />}
      <details className="sbc-order">
        <summary>Cómo se ha calculado esta opción</summary>
        <p>{optionNote(solution, sbc.conditions.some((c) => c.type === 'rating'))}</p>
      </details>
      {isPitch ? (
        <div className="sbc-pitch">
          <Pitch
            slots={slots} squad={solution.players} cardStyles={data.cardStyles} animateKey={`${sbc.id}:${selected}`}
            renderChips={(i) => <ChemChip chem={chem.players[i]} />}
          />
          <ChemLegend />
        </div>
      ) : (
        <ul className="sbc-card-list" aria-label="Cartas de la solución">
          {solution.players.map((p) => <li key={p.id}><Card player={p} style={data.cardStyles[p.cardBg]} width={LIST_CARD_WIDTH} /></li>)}
        </ul>
      )}
      {isPitch && <ChemBreakdown slots={slots} squad={solution.players} chem={chem} lookups={data.lookups} />}
    </div>
  );
}
