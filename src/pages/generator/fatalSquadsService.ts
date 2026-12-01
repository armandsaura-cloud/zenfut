import { useSyncExternalStore } from 'react';
import type { DataBundle, Player } from '../../data/types';
import {
  completeFromPartial, emptyPartialFatal, fatalSquadsKey, planFatalSquads, readFatalSquads, readPartialFatal, readPartialSlots, slotsDone,
  userCardsSignature, withDefaultFloor, withLtmKey, withPartialEntry, type FatalSquadEntry, type FatalSquads, type FatalSquadsFile, type LtmChoice,
  type PartialFatalSquadsFile, type SlotSquads,
} from '../../engine/fatalSquads';
import { canDownloadSquads, downloadSquadsDoc, uploadSquads } from '../../lib/squads/squadsCloud';
import { mergeSlotFiles } from '../../lib/squads/squadsDoc';
import { followCloudPart } from '../../lib/squads/squadsFollow';
import { readFatalCache, saveFatalCache } from '../../lib/fatal/fatalCache';
import type { LtmRatings } from '../../lib/cards/ltmRatings';
import { IS_WEB } from '../../lib/platform/platform';
import type { FatalMode } from '../../engine/fatal';
import { runSquadsParallel, type ParallelRun } from '../../engine/parallelSquads';
import type { SquadTask } from '../../engine/squadPlan';
import { poolSize, type SpawnPoolWorker } from '../../engine/taskPool';
import type { InitFatalRequest, WorkerMessage } from '../../workers/generatorProtocol';
import { keepsCurrentRun, waitsForMainProcess } from '../../lib/fatal/fatalWait';
import { bestSquadsKey } from '../../engine/bestFile';
import { withBestFloor } from '../../engine/bestFloor';
import GeneratorWorker from '../../workers/generator.worker.ts?worker&inline';

export interface FatalSquadsProgressState { done: number; total: number; fraction: number }
export interface FatalSquadsState {
  /** The 14 squads (Sim + My Club) once ALL are done, or null while they are being generated. */
  squads: FatalSquads | null;
  /** Per plantilla: the squad when it is done, null while it is still being generated (a «Generando…» tile, never a default squad). */
  slots: SlotSquads | null;
  /** True while the squads are being generated (here, or by the PC when this is the phone): the plantillas appear as they finish. */
  personalizing: boolean;
  /** True when `squads` were made with the user's cards (LTM / evolved / missing cards that could change a squad). */
  personalized: boolean;
  progress: FatalSquadsProgressState;
  error: string | null;
}

/** What the squads depend on besides the game data: the user's own cards. */
export interface FatalSquadsInputs {
  data: DataBundle;
  ltmRatings: LtmRatings;
  evoCards: readonly Player[];
  /** Card ids the user does not own: no squad uses them. */
  missingIds?: readonly string[];
  /** The main process is computing the default squads of these data (after an update): wait for them, do not compute twice. */
  fatalPending?: boolean;
}

/** Wait after a change of the user's cards before recomputing (the user may still be clicking + / -). */
const START_DELAY_MS = 1500;
/** Progress is published when it moves this much, so the pages do not re-render on every tick. */
const PROGRESS_STEP = 0.02;

const EMPTY_PROGRESS: FatalSquadsProgressState = { done: 0, total: 14, fraction: 0 };
const INITIAL: FatalSquadsState = { squads: null, slots: null, personalizing: false, personalized: false, progress: EMPTY_PROGRESS, error: null };

// The computation is owned here, not by a page: leaving the Fatal page (or the whole Generator page) never stops it.
let state: FatalSquadsState = INITIAL;
const listeners = new Set<() => void>();
let activeKey: string | null = null;
/** The active key is waiting for the default squads the main process is computing (see lib/fatal/fatalWait.ts). */
let activeWaiting = false;
/** The running computation (all its workers); replaced by a new key, which cancels it. */
interface Session { run: ParallelRun<FatalSquadsFile> | null; /** Ends the follow-up of the PC's work in the cloud. */ stop?: () => void }
let current: Session | null = null;
let timer: number | null = null;
let baseKeyMemo: { players: DataBundle['players']; fatal: DataBundle['fatal']; key: string } | null = null;

function publish(next: FatalSquadsState): void {
  state = next;
  listeners.forEach((l) => l());
}

function cancel(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  current?.run?.cancel();
  current?.stop?.();
  current = null;
}

/** Key of the default squads of these data (memoized: hashing every card is not cheap); the Best key derives from it. */
export function baseKeyOf(data: DataBundle): string {
  if (baseKeyMemo?.players === data.players && baseKeyMemo.fatal === data.fatal) return baseKeyMemo.key;
  const key = fatalSquadsKey(data.players, data.fatal);
  baseKeyMemo = { players: data.players, fatal: data.fatal, key };
  return key;
}

interface Run { inputs: FatalSquadsInputs; key: string; baseKey: string; choice: LtmChoice; sig: string; shipped: unknown; resume: PartialFatalSquadsFile | null }

/** One Web Worker of the pool: it is told what to compute once, then solves the plantillas the pool hands it. */
function spawnWorker(init: InitFatalRequest): SpawnPoolWorker<SquadTask, FatalSquadEntry> {
  return (events) => {
    const w = new GeneratorWorker();
    w.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.type === 'poolProgress' || msg.type === 'poolDone' || msg.type === 'poolError') events.onReply(msg);
      else if (msg.type === 'error') events.onFailure(msg.message);
    };
    w.onerror = (event: ErrorEvent) => events.onFailure(event.message || 'El cálculo se detuvo de forma inesperada.');
    w.postMessage(init);
    return { post: (request) => w.postMessage(request), terminate: () => w.terminate() };
  };
}

function startWorkers({ inputs, key, baseKey, choice, sig, shipped, resume }: Run): void {
  const { data, evoCards, missingIds = [] } = inputs;
  const session: Session = { run: null };
  current = session;
  let lastFraction = -1;
  let lastDone = -1;
  let partial = resume ?? emptyPartialFatal(key, data.fatal);
  const ltm = sig ? choice : null;
  const mine = () => activeKey === key && current === session;
  const fail = (message: string) => {
    if (mine()) publish({ ...state, personalizing: false, error: message });
    session.run?.cancel();
  };
  const read = (file: unknown) => readFatalSquads(file, key, data.fatal, data.byId, data.formations, sig ? choice : null, evoCards);
  const onEntry = (mode: FatalMode, index: number, entry: FatalSquadEntry) => {
    if (!mine()) return;
    // Keep the work done so far: closing the app before the end must not lose it. A slot already saved is not rewritten.
    if (JSON.stringify(partial[mode][index]) === JSON.stringify(entry)) return;
    partial = withPartialEntry(partial, mode, index, entry);
    saveFatalCache(key, partial);
    if (sig) uploadSquads('personal', key, partial, true);
    publish({ ...state, slots: readPartialSlots(partial, data.fatal, data.byId, data.formations, ltm, evoCards) });
  };
  // fraction = the summed progress of the plantillas being solved now, so (done + fraction) / total stays the overall progress.
  const onProgress = (done: number, total: number, _phase: string, fraction: number) => {
    if (!mine()) return;
    if (done === lastDone && Math.abs(fraction - lastFraction) < PROGRESS_STEP) return;
    lastDone = done;
    lastFraction = fraction;
    publish({ ...state, progress: { done, total, fraction } });
  };
  const userCards = sig ? { evoCards: [...evoCards], missingIds: [...missingIds], defaults: shipped } : {};
  const init: InitFatalRequest = {
    type: 'initFatal', players: data.players, formations: data.formations, fatal: data.fatal, baseKey, ...(ltm ? { ltm } : {}), ...userCards,
  };
  try {
    const plan = planFatalSquads(data.players, data.formations, data.fatal, ltm, {
      baseKey, resume, ...(sig ? { evoCards, missingIds, defaults: shipped } : {}),
    });
    const cores = typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency;
    session.run = runSquadsParallel({
      fatal: data.fatal, plan, size: poolSize(cores, IS_WEB), spawn: spawnWorker(init), announceKnown: true, onEntry, onProgress,
    });
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
    return;
  }
  session.run.promise.then((computed) => {
    if (!mine()) return;
    // Never below the Best squads the user can field (the two searches can differ).
    const file = floorToBest(computed, data, key, ltm, evoCards, missingIds);
    saveFatalCache(key, file);
    const squads = read(file);
    if (sig) uploadSquads('personal', key, file, false, true);
    if (squads) publish({ squads, slots: squads, personalizing: false, personalized: sig !== '', progress: state.progress, error: null });
    else fail('Las plantillas calculadas no corresponden a los datos cargados.');
  }, (err: unknown) => {
    if (mine()) fail(err instanceof Error ? err.message : String(err));
  });
}

/**
 * Phone (web build with a sync code): while the PC is computing these squads, show what it has finished and wait for it
 * (checking the cloud every minute) instead of computing here. When the cloud has nothing for this key, or the PC stopped
 * (no news for 30 min), the browser computes itself, resuming from whatever the PC finished.
 */
function followCloud(run: Run): void {
  const { key, inputs, choice } = run;
  const { data, evoCards } = inputs;
  const session: Session = { run: null };
  current = session;
  const mine = () => activeKey === key && current === session;
  const parse = (file: unknown) => readPartialFatal(file, key, data.fatal);
  const read = (file: unknown) => readFatalSquads(file, key, data.fatal, data.byId, data.formations, choice, evoCards);
  session.stop = followCloudPart({
    part: 'personal', key, fetchDoc: downloadSquadsDoc,
    onPartial: (file) => {
      if (!mine()) return;
      const merged = mergeSlotFiles(run.resume, parse(file));
      if (!merged) return;
      saveFatalCache(key, merged);
      const slots = readPartialSlots(merged, data.fatal, data.byId, data.formations, choice, evoCards);
      publish({ ...state, slots, progress: { ...state.progress, done: slotsDone(slots) } });
    },
    onComplete: (file) => {
      if (!mine()) return true;
      const squads = read(file);
      if (!squads) return false;
      saveFatalCache(key, file);
      publish({ squads, slots: squads, personalizing: false, personalized: true, progress: state.progress, error: null });
      return true;
    },
    onGiveUp: (file) => {
      if (mine()) startWorkers({ ...run, resume: mergeSlotFiles(run.resume, parse(file)) });
    },
  }).stop;
}

interface FloorInputs {
  data: DataBundle; key: string; baseKey: string; choice: LtmChoice; evoCards: readonly Player[]; missingIds: readonly string[]; shipped: unknown;
}

let bestKeyMemo: { data: DataBundle; key: string } | null = null;
/** Key of the Best squads of these data (memoized: it hashes the cards, evos and LTM). */
function bestKeyOf(data: DataBundle): string {
  if (bestKeyMemo?.data === data) return bestKeyMemo.key;
  const key = bestSquadsKey(baseKeyOf(data), data.evos, data.ltm);
  bestKeyMemo = { data, key };
  return key;
}

/** The squads raised, plantilla by plantilla, to the Best squad the user can field when it is better (engine/bestFloor.ts). */
function floorToBest(
  file: unknown, data: DataBundle, key: string, ltm: LtmChoice | null, evoCards: readonly Player[], missingIds: readonly string[],
): unknown {
  const partial = readPartialFatal(file, key, data.fatal);
  if (!partial) return file;
  const raised = withBestFloor(partial, data.fatalBest, bestKeyOf(data), data.fatal, data.byId, data.formations, ltm, evoCards, missingIds);
  return raised === partial ? file : raised;
}

/**
 * The user's stored squads with no plantilla below the default squad nor the Best squad they can field (saved back when
 * that changed them).
 */
function floorToDefaults(file: unknown, { data, key, baseKey, choice, evoCards, missingIds, shipped }: FloorInputs): unknown {
  const partial = readPartialFatal(file, key, data.fatal);
  if (!partial) return file;
  const floored = withDefaultFloor(partial, shipped, baseKey, data.fatal, data.byId, data.formations, choice, evoCards, missingIds);
  const raised = floorToBest(floored, data, key, choice, evoCards, missingIds);
  if (raised === partial) return file;
  saveFatalCache(key, raised);
  return raised;
}

/**
 * Tell the service what the squads must be made from. Called from App (always mounted), so a computation survives page
 * changes. One computation per key: the same key does nothing, a new key cancels the running one. null = no data yet.
 * On start: a complete file in the cache shows at once; a partial one (the app was closed midway) shows its finished
 * squads and only the missing plantillas are computed; otherwise everything is computed.
 */
export function configureFatalSquads(inputs: FatalSquadsInputs | null): void {
  if (!inputs) {
    cancel();
    activeKey = null;
    activeWaiting = false;
    publish(INITIAL);
    return;
  }
  const { data, ltmRatings, evoCards, missingIds = [], fatalPending = false } = inputs;
  const baseKey = baseKeyOf(data);
  const choice: LtmChoice = { ltm: data.ltm, ratings: ltmRatings };
  const sig = userCardsSignature(choice, evoCards, missingIds);
  const key = withLtmKey(baseKey, sig);
  const read = (file: unknown, k: string, c: LtmChoice | null) =>
    readFatalSquads(file, k, data.fatal, data.byId, data.formations, c, evoCards);
  // The default squads: the shipped file, or this app's own cache of them (kept raw: the worker reuses their entries).
  const findShipped = (cache: Record<string, unknown>) =>
    [data.fatalSquads, cache[baseKey]].find((f) => read(f, baseKey, null) !== null) ?? null;
  const sameKey = key === activeKey;
  if (keepsCurrentRun(sameKey, activeWaiting, sameKey && activeWaiting && waitsForMainProcess(findShipped(readFatalCache()) !== null, fatalPending))) return;
  cancel();
  activeKey = key;
  activeWaiting = false;

  const cache = readFatalCache();
  const shipped = findShipped(cache);
  // The default squads, raised to the Best squads that need no card of the user's (plain cards, LTM at their start rating).
  const base = shipped ? read(floorToBest(shipped, data, baseKey, null, [], []), baseKey, null) : null;
  const own = sig ? floorToDefaults(cache[key], { data, key, baseKey, choice, evoCards, missingIds, shipped }) : undefined;
  const cached = sig ? read(own, key, choice) : base;
  if (cached) {
    publish({ squads: cached, slots: cached, personalizing: false, personalized: sig !== '', progress: EMPTY_PROGRESS, error: null });
    if (sig) uploadSquads('personal', key, own, false); // the phone may not have them yet
    return;
  }
  // Work left by an earlier session (a whole file that fails to read is stale, never resumed).
  const found = readPartialFatal(own ?? cache[key], key, data.fatal);
  const resume = found && !completeFromPartial(found) ? found : null;
  const slots = readPartialSlots(resume, data.fatal, data.byId, data.formations, sig ? choice : null, evoCards);
  // Only the finished plantillas show (the worker announces the ones the user's cards do not touch at once); the rest are «Generando…».
  publish({ squads: null, slots, personalizing: true, personalized: false, progress: { ...EMPTY_PROGRESS, done: slotsDone(slots) }, error: null });
  // The main process is computing the default squads of these new data: show «Generando…» and wait for them (App calls
  // again when they arrive or when it gives up), instead of computing everything a second time here.
  if (waitsForMainProcess(shipped !== null, fatalPending)) {
    activeWaiting = true;
    return;
  }
  const run: Run = { inputs, key, baseKey, choice, sig, shipped, resume };
  timer = window.setTimeout(() => {
    timer = null;
    if (sig && canDownloadSquads()) followCloud(run);
    else startWorkers(run);
  }, sig ? START_DELAY_MS : 0);
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const getSnapshot = (): FatalSquadsState => state;

/** The automatic Fatal squads (see configureFatalSquads); safe to use in any page, it only reads the shared state. */
export function useFatalSquads(): FatalSquadsState {
  return useSyncExternalStore(subscribe, getSnapshot);
}
