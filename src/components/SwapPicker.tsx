import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CardStyle, Player } from '../data/types';
import type { FatalMode } from '../engine/fatal';
import type { Replacement } from '../engine/replacements';
import type { ImpactMap } from '../lib/generator/useTeamImpact';
import { useElementWidth } from '../lib/platform/useElementWidth';
import { Card } from './Card';
import { StatTriplet } from './StatTriplet';

const COLUMNS = 3;
const GAP = 10;
const FALLBACK_WIDTH = 320;
/** The list can hold hundreds of cards: it shows this many at a time. */
export const PAGE_SIZE = 15;

interface Props {
  slot: string;
  /** Every card that keeps chemistry 33 in the slot, best stat first. */
  options: readonly Replacement[];
  /** Cards matching the search box (empty while there is no search). */
  results: readonly Player[];
  currentId: string;
  query: string;
  cardStyles: Record<string, CardStyle>;
  onQuery: (q: string) => void;
  onPick: (card: Player) => void;
  onClose: () => void;
  /** Per card: what it does to the whole team (null while computing; absent = not shown). */
  impact?: ImpactMap;
  mode?: FatalMode;  /** Shown at the end of the panel (the global combinations). */
  extra?: ReactNode;
}

/** My Club score units: 1 peak stat point = 0.001 (fatal.myClubScore). */
const PEAK_UNIT = 0.001;
const EPSILON = 1e-9;
const IMPACT_NOTE: Record<FatalMode, string> = {
  sim: 'cuánto cambian las victorias del equipo con esa carta (mismos rivales que tu plantilla).',
  myclub: 'cuánto cambia la suma de stats del equipo (los 10 duelos); «desempate» = solo cambia la carta del duelo 11 o el total.',
};

/** "+0,8 %" / "−1,2 %" (Sim win rate) or "+2" / "−1" / "desempate" (My Club peak points) for the whole team. */
function impactText(delta: number, mode: FatalMode): { text: string; sign: 'up' | 'down' | 'same' } {
  if (Math.abs(delta) < EPSILON) return { text: 'igual', sign: 'same' };
  const sign = delta > 0 ? 'up' : 'down';
  const prefix = delta > 0 ? '+' : '−';
  if (mode === 'sim') {
    const pts = Math.abs(Math.round(delta * 1000) / 10);
    return { text: pts === 0 ? `${prefix}0,0 %` : `${prefix}${pts.toLocaleString('es-ES', { minimumFractionDigits: 1 })} %`, sign };
  }
  const peak = Math.round(delta / PEAK_UNIT);
  return { text: peak === 0 ? `${delta > 0 ? 'gana' : 'pierde'} desempate` : `${prefix}${Math.abs(peak)}`, sign };
}

function ImpactBadge({ delta, mode }: { delta: number | undefined; mode: FatalMode }) {
  if (delta === undefined) return <span className="swap-impact wait" aria-hidden="true">equipo …</span>;
  const { text, sign } = impactText(delta, mode);
  const what = mode === 'sim' ? 'victorias del equipo' : 'puntuación My Club del equipo';
  return <span className={`swap-impact ${sign}`} title={`Cambio en las ${what} con esta carta`}>equipo {text}</span>;
}

interface GridItem { card: Player; stats?: Replacement }
type GridProps = Pick<Props, 'currentId' | 'cardStyles' | 'onPick' | 'impact' | 'mode'> & { items: readonly GridItem[] };

function CardGrid({ items, currentId, cardStyles, onPick, impact, mode }: GridProps) {
  const ref = useRef<HTMLUListElement>(null);
  const width = useElementWidth(ref, FALLBACK_WIDTH);
  const cardWidth = Math.max(60, Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS));
  return (
    <ul ref={ref} className="swap-grid">
      {items.map(({ card: c, stats }) => (
        <li key={c.id}>
          <button
            type="button" className={`swap-card${c.id === currentId ? ' current' : ''}`} onClick={() => onPick(c)}
            aria-label={`Poner a ${c.name} (${c.pos}, ${c.rating})${c.id === currentId ? ', la carta que quitaste' : ''}`}
          >
            <Card player={c} style={cardStyles[c.cardBg]} width={cardWidth} interactive={false} />
            {c.id === currentId && <span className="swap-tag">Actual</span>}
            {stats && <StatTriplet att={stats.att} ctl={stats.ctl} def={stats.def} />}
            {stats && impact !== undefined && mode && <ImpactBadge delta={impact?.get(c.id)} mode={mode} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The replacement list, shown in pages of PAGE_SIZE with a "show more" button. */
function ReplacementList({ options, ...grid }: Pick<Props, 'options' | 'currentId' | 'cardStyles' | 'onPick' | 'impact' | 'mode'>) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const left = options.length - shown;
  return (
    <>
      <CardGrid items={options.slice(0, shown).map((r) => ({ card: r.card, stats: r }))} {...grid} />
      {left > 0 && (
        <button type="button" className="swap-more" onClick={() => setShown((n) => n + PAGE_SIZE)}>
          Mostrar {Math.min(PAGE_SIZE, left)} más <small>({left} restantes)</small>
        </button>
      )}
    </>
  );
}

/**
 * Card-swap panel (beside the pitch, in place of the summary) for ONE empty slot: search box on top, then every card
 * that keeps chemistry 33 — highest effective stat first, with its ATA / CON / DEF — or the search results.
 */
export function SwapPicker({ slot, options, results, currentId, query, cardStyles, onQuery, onPick, onClose, impact, mode, extra }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
    // Escape closes only this picker, the topmost layer: caught before the detail's own Escape (capture phase) and
    // marked as handled so the detail does not also leave. The player sheet above it keeps the key for itself.
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('.pdx-root, [aria-modal="true"]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onClose]);
  const searching = query.trim().length >= 2;

  return (
    <section className="swap panel" aria-label={`Elegir carta para ${slot}`}>
      <header className="swap-head">
        <div>
          <p className="swap-kicker">Cambiar carta</p>
          <h3 className="swap-title">{slot}</h3>
        </div>
        <button type="button" className="swap-close" onClick={onClose} aria-label="Cerrar y volver a la plantilla">×</button>
      </header>
      <input
        ref={searchRef} className="swap-search" type="search" value={query} placeholder="Buscar cualquier carta…"
        aria-label="Buscar cualquier carta para esta posición" onChange={(e) => onQuery(e.target.value)}
      />
      {searching ? (
        <>
          <p className="swap-note">{results.length ? `${results.length} cartas que pueden jugar de ${slot}` : `Ninguna carta de ${slot} coincide.`}</p>
          {results.length > 0 && <CardGrid items={results.map((card) => ({ card }))} currentId={currentId} cardStyles={cardStyles} onPick={onPick} />}
        </>
      ) : (
        <>
          <p className="swap-note">
            {options.length} {options.length === 1 ? 'carta' : 'cartas'} con química 33, por su stat más alto (con química y bonus); en empate, por la suma de las tres.
            {mode && impact !== undefined && <> «Equipo» = {IMPACT_NOTE[mode]}</>}
          </p>
          <ReplacementList options={options} currentId={currentId} cardStyles={cardStyles} onPick={onPick} impact={impact} mode={mode} />
          {extra}
        </>
      )}
    </section>
  );
}
