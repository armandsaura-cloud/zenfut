import { useMemo, useReducer, useState, type CSSProperties } from 'react';
import type { Sbc } from '../../data/types';
import { SbcBadge } from '../../components/SbcBadge';
import { foldReducer, INITIAL_FOLD, isUnfolded, type SbcSection } from '../../lib/sbcList';
import { buildApartados, groupColour, loadCollapsed, saveCollapsed, toggleKey, type Apartado } from '../../lib/sbcSections';
import { DIFFICULTY_LABELS, sbcSummary } from '../../lib/sbcText';


interface Props {
  className?: string;
  sections: readonly SbcSection[];
  total: number;
  query: string;
  selectedId: number | null;
  onQuery: (q: string) => void;
  onSelect: (sbc: Sbc, viaKeyboard: boolean) => void;
}

function SbcRow({ sbc, selected, onSelect }: { sbc: Sbc; selected: boolean; onSelect: (sbc: Sbc, viaKeyboard: boolean) => void }) {
  const summary = [sbcSummary(sbc.conditions), sbc.difficulty ? DIFFICULTY_LABELS[sbc.difficulty] ?? sbc.difficulty : '']
    .filter(Boolean).join(' · ');
  return (
    <li>
      <button
        type="button" className={`sbc-row${selected ? ' on' : ''}`} aria-current={selected ? 'true' : undefined}
        onClick={(e) => onSelect(sbc, e.detail === 0)}
      >
        <SbcBadge badge={sbc.badge} size={28} lazy />
        <span className="sbc-row-text">
          <span className="sbc-row-name">{sbc.name}</span>
          {summary && <span className="sbc-row-sub">{summary}</span>}
        </span>
        {sbc.numAvailable > 1 && <span className="sbc-pill" title={`Se puede completar ${sbc.numAvailable} veces`}>×{sbc.numAvailable}</span>}
      </button>
    </li>
  );
}

const storage = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

function Chevron() {
  return <svg className="sbc-chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5" /></svg>;
}

interface GroupProps {
  section: SbcSection; open: boolean; selectedId: number | null;
  onToggle: () => void; onPick: (sbc: Sbc, viaKeyboard: boolean) => void;
}

/** A group of the list: a bordered box with arrow, badge, name and count; unfolds to its SBCs. */
function SbcGroupBox({ section: s, open, selectedId, onToggle, onPick }: GroupProps) {
  const holdsSelected = s.sbcs.some((x) => x.id === selectedId);
  // Every group of the current data has cellColor "purple": gold like the Objetivos boxes, unless the game gives a real one.
  const cell = s.group?.cellColor?.trim().toLowerCase();
  const style = { '--grp-c': cell && cell !== 'purple' ? groupColour(cell) : 'var(--neon)' } as CSSProperties;
  return (
    <div className={`sbc-section${open ? ' open' : ''}${holdsSelected ? ' has-selected' : ''}`} style={style}>
      <h3 className="sbc-section-head">
        <button type="button" className="sbc-fold" aria-expanded={open} aria-controls={`sbc-sec-list-${s.key}`} onClick={onToggle}>
          <Chevron />
          <SbcBadge badge={s.badge} size={30} lazy />
          <span id={`sbc-sec-${s.key}`} className="sbc-section-title">{s.title}</span>
          {holdsSelected && <span className="sr-only"> (contiene el SBC elegido)</span>}
          <span className="sbc-section-n">{s.sbcs.length}<span className="sr-only"> SBCs</span></span>
        </button>
      </h3>
      <ul id={`sbc-sec-list-${s.key}`} aria-labelledby={`sbc-sec-${s.key}`} hidden={!open}>
        {s.sbcs.map((sbc) => <SbcRow key={sbc.id} sbc={sbc} selected={sbc.id === selectedId} onSelect={onPick} />)}
      </ul>
    </div>
  );
}

/** Searchable SBC list in apartados (Jugadores, Ligas, Mejoras, Sueltos); each apartado and each group unfolds with an arrow. */
export function SbcList({ className, sections, total, query, selectedId, onQuery, onSelect }: Props) {
  const [fold, dispatch] = useReducer(foldReducer, INITIAL_FOLD);
  const apartados = useMemo(() => buildApartados(sections), [sections]);
  // The apartado holding the selected SBC always starts unfolded, whatever was saved.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => {
    const saved = new Set(loadCollapsed(storage()));
    for (const a of buildApartados(sections)) if (a.sections.some((s) => s.sbcs.some((x) => x.id === selectedId))) saved.delete(a.key);
    return saved;
  });
  const searching = query.trim() !== '';
  const shown = sections.reduce((n, s) => n + s.sbcs.length, 0);
  const toggleApartado = (key: string) => setCollapsed((prev) => { const next = toggleKey(prev, key); saveCollapsed(storage(), next); return next; });
  const renderGroups = (a: Apartado) => a.sections.map((s) => (s.group === null
    ? (
      <ul key={s.key} className="sbc-loose">
        {s.sbcs.map((sbc) => <SbcRow key={sbc.id} sbc={sbc} selected={sbc.id === selectedId} onSelect={onSelect} />)}
      </ul>
    )
    : (
      <SbcGroupBox
        key={s.key} section={s} open={isUnfolded(fold, s.key, query)} selectedId={selectedId}
        onToggle={() => dispatch({ type: 'toggle', key: s.key, query })}
        onPick={(picked, viaKeyboard) => { dispatch({ type: 'reveal', key: s.key }); onSelect(picked, viaKeyboard); }}
      />
    )));
  return (
    <nav className={`sbc-list panel ${className ?? ''}`} aria-label="Lista de SBCs">
      <div className="sbc-search">
        <input
          type="search" value={query} placeholder="Buscar SBC o grupo…" aria-label="Buscar SBC o grupo"
          onChange={(e) => onQuery(e.target.value)}
        />
        <span className="sbc-count" aria-live="polite">{shown === total ? `${total} SBCs` : `${shown} de ${total}`}</span>
      </div>
      <div className="sbc-sections">
        {apartados.length === 0 && <p className="sbc-empty">Ningún SBC coincide con «{query}».</p>}
        {apartados.map((a) => {
          const open = searching || !collapsed.has(a.key);
          const holdsSelected = a.sections.some((s) => s.sbcs.some((x) => x.id === selectedId));
          return (
            <section key={a.key} className={`sbc-apartado${open ? ' open' : ''}${holdsSelected ? ' has-selected' : ''}`}>
              <h2 className="sbc-apartado-head">
                <button
                  type="button" className="sbc-apartado-fold" aria-expanded={open} aria-controls={`sbc-apt-${a.key}`}
                  onClick={() => toggleApartado(a.key)} disabled={searching}
                >
                  <Chevron />
                  <span className="sbc-apartado-title">{a.title}</span>
                  <span className="sbc-apartado-n">
                    {a.key === 'loose' ? a.sbcCount : `${a.sections.length} · ${a.sbcCount}`}
                    <span className="sr-only">{a.key === 'loose' ? ' SBCs' : ` grupos y ${a.sbcCount} SBCs`}</span>
                  </span>
                </button>
              </h2>
              <div id={`sbc-apt-${a.key}`} className="sbc-apartado-body" hidden={!open}>{renderGroups(a)}</div>
            </section>
          );
        })}
      </div>
    </nav>
  );
}
