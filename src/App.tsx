import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { BreathLoader } from './components/BreathLoader';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { loadData, loadFatalSquads, loadMeta, loadSbcSolutions } from './data/store';
import { IS_WEB, dataDateLabel } from './lib/platform/platform';
import type { DataBundle } from './data/types';
import type { PageId } from './pages/registry';
import { PAGES } from './pages/registry';
import { HomePage } from './pages/HomePage';
import { PlayersPage } from './pages/PlayersPage';
import { GeneratorPage } from './pages/GeneratorPage';
import { SbcPage } from './pages/SbcPage';
import { EvosPage } from './pages/EvosPage';
import { DraftPage } from './pages/DraftPage';
import { ObjectivesPage } from './pages/ObjectivesPage';
import { LtmPage } from './pages/LtmPage';
import { prefersReducedMotion } from './lib/cards/assets';
import { useLtmRatings } from './lib/cards/ltmRatings';
import { useEvoChoices } from './lib/evo/evoChoices';
import { useMissingCards } from './lib/generator/missingCards';
import { configureFatalSquads } from './pages/generator/fatalSquadsService';
import { UpdatePanel } from './components/UpdatePanel';
import { SyncPanel } from './components/SyncPanel';
import { getCloudSync } from './lib/sync/syncRuntime';
import { fatalSquadsArrived, needsReload, resultText, sbcSolutionsArrived, type ScheduleInfo, type UpdateStatus } from './lib/updates/updates';
import type { RunResult } from './updater/runner';

/** Pages that fill the whole main area and scroll internally (the page itself must not scroll). */
const FULL_HEIGHT_PAGES: readonly PageId[] = ['players'];
/** Pages kept mounted while hidden so their form, results and caches survive navigation. */
const KEEP_ALIVE: readonly PageId[] = ['generator', 'sbcs', 'ltm'];
// Memoised so a change elsewhere in App (e.g. an LTM rating) does not re-render these heavy pages while they are hidden.
const KeptGeneratorPage = memo(GeneratorPage);
const KeptSbcPage = memo(SbcPage);
/** How long the result of a manual refresh stays under the button. */
const REFRESH_NOTE_MS = 10_000;

export function App() {
  const [data, setData] = useState<DataBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>('home');
  const [updateStatus, setUpdateStatusState] = useState<UpdateStatus | null>(null);
  // The latest status, read by the update listener (it compares the old status with the new one).
  const statusRef = useRef<UpdateStatus | null>(null);
  const setUpdateStatus = useCallback((s: UpdateStatus) => { statusRef.current = s; setUpdateStatusState(s); }, []);
  // Desktop: the Fatal squads wait for the first status (it says whether the main process is computing them).
  const [statusKnown, setStatusKnown] = useState(!window.zenfut);
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(null);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [dataLabel, setDataLabel] = useState<string | null>(null);
  const [reloadReady, setReloadReady] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  // Lives here (not in the LTM page) so the generator can use the same ratings; saved between sessions.
  const [ltmRatings, setLtmRating] = useLtmRatings(data?.ltm ?? null);

  // The user's evolved cards ("a tu elección" evos): added to the generators' pool, saved between sessions.
  const evo = useEvoChoices(data?.evos ?? null, data?.byId ?? null);
  // The automatic Fatal squads are computed here, not in the Fatal page, so leaving the page never stops the work.
  const { evoCards } = evo;
  const { ids: missingIds } = useMissingCards();
  const fatalPending = updateStatus?.fatalPending === true;
  useEffect(() => {
    if (!statusKnown) return;
    configureFatalSquads(data ? { data, ltmRatings, evoCards, missingIds, fatalPending } : null);
  }, [data, ltmRatings, evoCards, missingIds, fatalPending, statusKnown]);

  useEffect(() => {
    let cancelled = false;
    loadData()
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    if (IS_WEB) {
      loadMeta().then((meta) => { if (!cancelled) setDataLabel(dataDateLabel(meta)); }).catch(() => undefined);
    }
    window.zenfut?.updates.status()
      .then((status) => { if (!cancelled) setUpdateStatus(status); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setStatusKnown(true); });
    window.zenfut?.updates.getSchedule().then((info) => { if (!cancelled) setSchedule(info); }).catch(() => undefined);
    const unsubscribe = window.zenfut?.onShotNavigate((p) => {
      if (PAGES.some((d) => d.id === p)) setPage(p as PageId);
    });
    const unsubscribeUpdate = window.zenfut?.updates.onChange((event) => {
      const { status } = event;
      const loaded = statusRef.current;
      // SBCs the main process just solved in the background: the SBC page opens them ready, without a reload.
      if (sbcSolutionsArrived(loaded, event)) {
        loadSbcSolutions()
          .then((sbcSolutions) => { if (!cancelled && sbcSolutions) setData((d) => (d ? { ...d, sbcSolutions } : d)); })
          .catch(() => undefined);
      }
      if (needsReload(loaded, status)) setReloadReady(true);
      if (!fatalSquadsArrived(loaded, status)) {
        setUpdateStatus(status);
        return;
      }
      // The default Fatal squads of the loaded data are ready: fetch them first, then say they are no longer pending
      // (the other order would make the page start computing them itself for a moment).
      loadFatalSquads()
        .then((fatalSquads) => { if (!cancelled) setData((d) => (d ? { ...d, fatalSquads } : d)); })
        .catch(() => undefined)
        .finally(() => { if (!cancelled) setUpdateStatus(status); });
    });
    return () => { cancelled = true; unsubscribe?.(); unsubscribeUpdate?.(); };
  }, [setUpdateStatus]);

  const runUpdate = async (): Promise<RunResult | null> => {
    if (!window.zenfut) return null;
    const result = await window.zenfut.updates.run();
    return result;
  };
  // Manual refresh from the sidebar: same run as the scheduled task (which stays scheduled), on demand.
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshNote(null);
    try {
      const result = await runUpdate();
      if (result) setRefreshNote(resultText(result));
    } catch (err) {
      setRefreshNote(`No se pudo actualizar: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefreshing(false);
    }
  };
  useEffect(() => {
    if (!refreshNote) return undefined;
    const timer = window.setTimeout(() => setRefreshNote(null), REFRESH_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [refreshNote]);
  const rollbackUpdate = async () => { if (window.zenfut) setUpdateStatus(await window.zenfut.updates.rollback()); };
  const changeSchedule = async (enabled: boolean) => { if (window.zenfut) setSchedule(await window.zenfut.updates.setSchedule(enabled)); };

  // The entry (scroll to top, focus, reveal) runs when the page changes or the data first loads, not when the data is
  // refreshed in place (e.g. the Fatal squads arriving), so the page keeps its scroll and focus and does not re-animate.
  const dataReady = data !== null;
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el || !dataReady) return undefined;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
    if (prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo('.reveal', { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.42, ease: 'power2.out', stagger: 0.025 });
    }, el);
    return () => ctx.revert();
  }, [page, dataReady]);

  let content;
  if (error) content = <div className="loading" role="alert">Error al cargar los datos: {error}</div>;
  else if (!data) content = <div className="loading" role="status"><BreathLoader />Cargando datos de ZENFUT…</div>;
  else if (page === 'home') content = <HomePage data={data} />;
  else if (page === 'players') content = <PlayersPage data={data} />;
  else if (page === 'objectives') content = <ObjectivesPage data={data} />;
  else if (page === 'evos') content = <EvosPage data={data} evo={evo} />;
  else if (page === 'draft') content = <DraftPage data={data} />;
  else if (KEEP_ALIVE.includes(page)) content = null; // kept mounted below so their state survives navigation

  return (
    <div className="app-shell">
      <TitleBar dataLabel={dataLabel} onSync={getCloudSync() ? () => setSyncOpen(true) : undefined} />
      <div className="app-body">
        <Sidebar
          current={page} onChange={setPage} updateStatus={updateStatus} onUpdates={() => setUpdatesOpen(true)}
          onRefresh={refresh} refreshing={refreshing} refreshNote={refreshNote}
        />
        <main ref={mainRef} className={`app-main${FULL_HEIGHT_PAGES.includes(page) ? ' app-main--fill' : ''}`} tabIndex={-1}>
          {content}
          {data && <div className="page-keepalive" hidden={page !== 'generator'}><KeptGeneratorPage data={data} ltmRatings={ltmRatings} evoCards={evoCards} /></div>}
          {data && <div className="page-keepalive" hidden={page !== 'sbcs'}><KeptSbcPage data={data} active={page === 'sbcs'} /></div>}
          {data && <div className="page-keepalive" hidden={page !== 'ltm'}><LtmPage data={data} ratings={ltmRatings} onRating={setLtmRating} /></div>}
        </main>
      </div>
      {reloadReady && <button type="button" className="updates-reload" onClick={() => window.location.reload()}>Datos nuevos · recargar</button>}
      {syncOpen && <SyncPanel onClose={() => setSyncOpen(false)} />}
      {updatesOpen && <UpdatePanel status={updateStatus} schedule={schedule} onClose={() => setUpdatesOpen(false)} onRun={runUpdate} onRollback={rollbackUpdate} onSchedule={changeSchedule} />}
    </div>
  );
}
