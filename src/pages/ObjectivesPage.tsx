import { useMemo, useState } from 'react';
import type { DataBundle, ObjectiveGroup } from '../data/types';
import { groupsForTab, useObjectivesDone, type ObjectivesTab } from '../lib/objectives';
import { MobileBack, scrollMainTop } from '../components/MobileBack';
import { ObjectiveDetail } from './objectives/ObjectiveDetail';
import { ObjectiveList } from './objectives/ObjectiveList';
import '../styles/generator.css';
import '../styles/generatorResults.css';
import '../styles/sbcs.css';
import '../styles/objectives.css';

/** Apartado 5: the game's objective groups with their tasks, conditions and rewards; the user marks what is done. */
export function ObjectivesPage({ data }: { data: DataBundle }) {
  const { groups } = data.objectives;
  const [done, toggle] = useObjectivesDone();
  const now = useMemo(() => new Date(), []);
  const counts = useMemo(() => ({
    new: groupsForTab(groups, 'new', done, now).length,
    pending: groupsForTab(groups, 'pending', done, now).length,
    done: groupsForTab(groups, 'done', done, now).length,
  }), [groups, done, now]);
  // Opens on "Nuevos" (not started) when there is any, otherwise on what is left to do.
  const [tab, setTab] = useState<ObjectivesTab>(() => (groupsForTab(groups, 'new', done, now).length > 0 ? 'new' : 'pending'));
  const [chosen, setChosen] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState(false); // phones: list first, detail on tap
  const visible = useMemo(() => groupsForTab(groups, tab, done, now), [groups, tab, done, now]);
  // The chosen group stays selected while it is in the tab; otherwise the first one is shown.
  const selected: ObjectiveGroup | null = visible.find((g) => g.id === chosen) ?? visible[0] ?? null;

  return (
    <section className="sbc-page obj-page">
      <header className="gen-head reveal">
        <h1 className="page-title">Objetivos</h1>
        <p className="gen-sub">Los {groups.length} grupos de objetivos de ZENFUT con sus condiciones y recompensas. Marca los que vayas completando.</p>
      </header>
      {groups.length === 0 ? (
        <div className="gen-empty panel reveal"><p>Todavía no hay objetivos en los datos. Pulsa «Actualizar datos» para buscarlos.</p></div>
      ) : (
        <div className={`sbc-layout${showDetail ? ' is-detail' : ''}`}>
          <ObjectiveList
            className="reveal" data={data} tab={tab} counts={counts} groups={visible} done={done}
            selectedId={selected?.id ?? null} onTab={setTab} onSelect={(g) => { setChosen(g.id); setShowDetail(true); scrollMainTop(); }}
          />
          <MobileBack label="Objetivos" onBack={() => setShowDetail(false)} />
          {selected ? (
            <ObjectiveDetail key={selected.id} group={selected} data={data} done={done} onToggle={toggle} />
          ) : (
            <div className="gen-empty panel reveal"><p>Elige un grupo de la lista.</p></div>
          )}
        </div>
      )}
    </section>
  );
}
