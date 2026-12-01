import { useCallback, useMemo, useRef, useState } from 'react';
import type { DataBundle, Player } from '../data/types';
import { eligibleCards, eliteStages } from '../engine/evolutions';
import { prefersReducedMotion } from '../lib/cards/assets';
import type { EvoChoices } from '../lib/evo/evoChoices';
import { countByKind, defaultKind, representativePairs, type EvoKind } from '../lib/evo/evoTiles';
import { evoEntries, type EvoEntry, type EvoMetric } from '../lib/evo/evoView';
import { scrollMainTop } from '../components/MobileBack';
import { useEscapeBack } from '../hooks/useEscapeBack';
import { EvoDetail } from './evos/EvoDetail';
import { EvoGrid } from './evos/EvoGrid';
import { EvoTabs, panelId, tabId, type EvoTab, type TabDef } from './evos/EvoTabs';
import { MyEvoCards } from './evos/MyEvoCards';
import '../styles/players.css';
import '../styles/generatorResults.css';
import '../styles/sbcs.css';
import '../styles/tabs.css';
import '../styles/evos.css';
import '../styles/evoTiles.css';
import '../styles/evoBoxes.css';

const byRatingDesc = (a: Player, b: Player) => b.rating - a.rating;

/** Cards that can do an evolution: requirements for standard evos, the fixed base card for elite ones. */
function eligibleFor(entry: EvoEntry, data: DataBundle): Player[] {
  if (entry.standard) return eligibleCards(data.players, entry.standard).sort(byRatingDesc);
  return entry.elite ? eliteStages(entry.elite, data.byId).slice(0, 1) : [];
}

const BACK_LABEL: Readonly<Record<EvoKind, string>> = { elite: 'Evos de jugador', standard: 'Evos a tu elección' };

/** Apartado 5: evolutions as boxes in three tabs (player evos, evos of your choice, your own evos) with a detail view. */
export function EvosPage({ data, evo }: { data: DataBundle; evo: EvoChoices }) {
  const ref = useRef<HTMLElement>(null);
  const entries = useMemo(() => evoEntries(data.evos), [data.evos]);
  const counts = useMemo(() => countByKind(entries), [entries]);
  const eligible = useMemo(() => new Map(entries.map((e) => [e.key, eligibleFor(e, data)])), [entries, data]);
  // Card shown on each standard tile: the evo's #1 card in the General ranking at max level (a few ms for all evos).
  const representative = useMemo(() => representativePairs(entries, eligible, data.byId), [entries, eligible, data.byId]);
  const eligibleCount = useMemo(() => new Map([...eligible].map(([k, list]) => [k, list.length])), [eligible]);

  const [tab, setTab] = useState<EvoTab>(() => defaultKind(counts));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const [metric, setMetric] = useState<EvoMetric>('general');

  const openEntry = openKey === null ? null : entries.find((e) => e.key === openKey) ?? null;

  const selectTab = useCallback((next: EvoTab) => { setTab(next); setOpenKey(null); }, []);
  const open = useCallback((key: string) => { setOpenKey(key); scrollMainTop(); }, []);
  const close = useCallback(() => { setOpenKey(null); scrollMainTop(); }, []);
  const openStandard = useCallback((evoId: number) => {
    setTab('standard');
    setOpenKey(`s${evoId}`);
    scrollMainTop();
  }, []);

  useEscapeBack(openKey !== null, close);

  const pick = useCallback((p: Player) => {
    if (openKey === null) return;
    setPicked((prev) => ({ ...prev, [openKey]: p.id }));
    ref.current?.closest('.app-main')?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [openKey]);

  const tabs: readonly TabDef[] = [
    { id: 'elite', label: 'Evos de jugador', count: counts.elite },
    { id: 'standard', label: 'Evos a tu elección', count: counts.standard },
    { id: 'mine', label: 'Mis evos', count: evo.choices.length },
  ];
  const kind: EvoKind | null = tab === 'mine' ? null : tab;
  const gridEntries = kind === null ? [] : entries.filter((e) => e.kind === kind);

  return (
    <section ref={ref} className="evo-page">
      <header className="gen-head reveal">
        <h1 className="page-title">Evoluciones</h1>
        <p className="gen-sub">Elige una evolución para ver sus cartas más OP, requisitos, cómo ganar puntos y las cartas que pueden hacerla.</p>
      </header>
      <EvoTabs tabs={tabs} active={tab} onSelect={selectTab} />
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="evo-panel">
        {tab === 'mine' && <MyEvoCards evo={evo} data={data} onBrowse={() => selectTab('standard')} onOpenEvo={openStandard} />}
        {kind !== null && openEntry === null && (
          <EvoGrid
            entries={gridEntries} eligibleCount={eligibleCount} representative={representative} data={data} onOpen={open}
            emptyText="No hay evoluciones de este tipo en los datos actuales."
          />
        )}
        {kind !== null && openEntry !== null && (
          <EvoDetail
            key={openEntry.key} entry={openEntry} list={eligible.get(openEntry.key) ?? []} pickedId={picked[openEntry.key]} metric={metric}
            evo={evo} data={data} backLabel={BACK_LABEL[openEntry.kind]} onBack={close} onMetric={setMetric} onPick={pick}
          />
        )}
      </div>
    </section>
  );
}
