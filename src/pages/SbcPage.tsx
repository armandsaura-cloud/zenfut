import { useCallback, useMemo, useRef, useState } from 'react';
import type { DataBundle, Sbc } from '../data/types';
import { buildSections, filterSections, locateSbc } from '../lib/sbc/sbcList';
import { MobileBack, scrollMainTop } from '../components/MobileBack';
import { SbcDetail } from './sbcs/SbcDetail';
import { SbcList } from './sbcs/SbcList';
import { useSbcSolver } from './sbcs/useSbcSolver';
import '../styles/generator.css';
import '../styles/generatorResults.css';
import '../styles/sbcs.css';

/** Apartado 3: every SBC of the game with translated requirements, rewards and the cheapest valid squads. */
export function SbcPage({ data, active }: { data: DataBundle; active: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const sections = useMemo(() => buildSections(data.sbcs), [data.sbcs]);
  const total = useMemo(() => sections.reduce((n, s) => n + s.sbcs.length, 0), [sections]);
  const [query, setQuery] = useState('');
  // Phones show the list or the detail, not both: tapping an SBC opens it, "‹ SBCs" goes back.
  const [showDetail, setShowDetail] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(sections[0]?.sbcs[0]?.id ?? null);
  const visible = useMemo(() => filterSections(sections, query), [sections, query]);
  const located = selectedId === null ? null : locateSbc(sections, selectedId);
  // The page stays mounted while hidden; it only starts solving while it is on screen.
  const state = useSbcSolver(data, located?.sbc ?? null, active);

  const select = useCallback((sbc: Sbc, viaKeyboard: boolean) => {
    setSelectedId(sbc.id);
    setShowDetail(true);
    scrollMainTop();
    ref.current?.closest('.app-main')?.scrollTo({ top: 0 });
    // Keyboard users land on the chosen SBC instead of tabbing through the rest of the long list.
    if (viaKeyboard) window.requestAnimationFrame(() => document.getElementById('sbc-title')?.focus({ preventScroll: true }));
  }, []);

  return (
    <section ref={ref} className="sbc-page">
      <header className="gen-head reveal">
        <h1 className="page-title">SBCs</h1>
        <p className="gen-sub">Los {total} SBCs de ZENFUT: requisitos, recompensas y la solución con las cartas más bajas.</p>
      </header>
      <div className={`sbc-layout${showDetail ? ' is-detail' : ''}`}>
        <SbcList
          className="reveal" sections={visible} total={total} query={query} selectedId={selectedId}
          onQuery={setQuery} onSelect={select}
        />
        <MobileBack label="SBCs" onBack={() => setShowDetail(false)} />
        {located ? (
          <SbcDetail key={located.sbc.id} sbc={located.sbc} section={located.section} data={data} state={state} />
        ) : (
          <div className="gen-empty panel reveal"><p>Elige un SBC de la lista.</p></div>
        )}
      </div>
    </section>
  );
}
