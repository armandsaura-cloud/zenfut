import { chooseCloudPart, parseSquadsDoc, type SquadsDoc, type SquadsFile, type SquadsPart, type SquadsPartName } from './squadsDoc';

/**
 * The phone's side of the squads in the cloud: download the document and follow one part while the PC is still computing it.
 * Pure (network, clock and timers are injected) so the decisions are unit-tested.
 */

const ENDPOINT = '/api/squads';
const FETCH_TIMEOUT_MS = 8000;
/** How often the page asks again while the PC is still computing. */
export const FOLLOW_INTERVAL_MS = 60_000;

/** GET /api/squads with the sync code; null on any failure (offline, bad code, bad answer): the caller falls back to its own work. */
export async function fetchSquadsDoc(
  code: string, fetchImpl: typeof fetch = (...args) => fetch(...args), url: string = ENDPOINT,
): Promise<SquadsDoc | null> {
  try {
    const res = await fetchImpl(url, {
      headers: { authorization: `Bearer ${code}`, accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const parsed = parseSquadsDoc(await res.json());
    return parsed.ok ? parsed.doc : null;
  } catch {
    return null;
  }
}

export interface FollowOptions {
  part: SquadsPartName;
  /** The key the page computes for the user's current data and cards: only a part with this key counts. */
  key: string;
  fetchDoc: () => Promise<SquadsDoc | null>;
  /** Work in progress: show these finished plantillas (file null = none yet). */
  onPartial: (file: SquadsFile | null, done: number) => void;
  /** The whole set is there; return false when the page cannot use it (then it gives up and computes itself). */
  onComplete: (file: SquadsFile) => boolean;
  /** Nobody is computing it any more (or the cloud has nothing for this key): the page takes over with what is there. */
  onGiveUp: (file: SquadsFile | null) => void;
  now?: () => number;
  intervalMs?: number;
  schedule?: (fn: () => void, ms: number) => unknown;
  unschedule?: (handle: unknown) => void;
}

/** Checks now and again every `intervalMs` while the PC reports it is computing; ends by itself (complete / give up) or with stop(). */
export function followCloudPart(o: FollowOptions): { stop: () => void } {
  const { now = Date.now, intervalMs = FOLLOW_INTERVAL_MS } = o;
  const schedule = o.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const unschedule = o.unschedule ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let stopped = false;
  let handle: unknown = null;
  let last: SquadsPart | undefined;

  const stop = () => {
    stopped = true;
    if (handle !== null) unschedule(handle);
    handle = null;
  };
  async function tick(): Promise<void> {
    handle = null;
    const doc = await o.fetchDoc();
    if (stopped) return;
    if (doc) last = doc[o.part]; // a failed check keeps judging by the last part seen (its age still runs)
    const choice = chooseCloudPart(last, o.key, now());
    if (choice.kind === 'none') {
      stop();
      o.onGiveUp(null);
    } else if (choice.kind === 'complete') {
      stop();
      if (!o.onComplete(choice.file)) o.onGiveUp(null);
    } else {
      o.onPartial(choice.file, choice.done);
      if (choice.fresh) {
        handle = schedule(() => { void tick(); }, intervalMs);
      } else {
        stop();
        o.onGiveUp(choice.file);
      }
    }
  }
  void tick();
  return { stop };
}
