import { useEffect, useMemo, useState } from 'react';
import type { DataBundle } from '../../data/types';
import type { BestShown } from '../../engine/bestFile';
import { applyRaised } from '../../engine/bestPersonalFloor';
import type { FloorMessage, FloorRequest } from '../../workers/bestFloorProtocol';
import BestFloorWorker from '../../workers/bestFloor.worker.ts?worker&inline';
import { useFatalSquads } from './fatalSquadsService';

/**
 * Wait this long before starting a comparison: the personal squads arrive one plantilla at a time while they are computed,
 * so a burst of updates starts one worker, not one per update.
 */
const START_DELAY_MS = 120;

/**
 * The Best tab never shows a squad worse than one the user already has (see engine/bestPersonalFloor.ts): each plantilla of
 * `shown` is raised to the user's personal squad of the same plantilla when that needs no evolved card and ranks higher.
 * The personal squads come from the shared Fatal service (the same squads the Fatal tab shows). Only applied when `shown`
 * is of THIS data ('ready' or 'partial'); last week's Best ('old') or nothing is returned untouched.
 * The comparison re-simulates every squad with LTM cards (about a second each, many seconds in all), so it runs in a Web
 * Worker: the tab stays responsive, `shown` is returned as it is until the worker answers, and new inputs (data, Best
 * squads or personal squads) terminate the running worker and start again.
 */
export function usePersonalBestFloor(data: DataBundle, shown: BestShown): BestShown {
  const { slots } = useFatalSquads();
  const [floored, setFloored] = useState<{ from: BestShown; to: BestShown } | null>(null);
  useEffect(() => {
    const { squads, tags } = shown;
    const sameData = shown.status === 'ready' || shown.status === 'partial';
    if (!sameData || !squads || !tags || !slots) return undefined;
    let worker: Worker | null = null;
    const stop = () => { worker?.terminate(); worker = null; };
    const timer = window.setTimeout(() => {
      const w = new BestFloorWorker();
      worker = w;
      w.onmessage = (event: MessageEvent<FloorMessage>) => {
        const msg = event.data;
        stop();
        if (msg.type === 'error') {
          console.error('Best personal floor failed:', msg.message);
          return;
        }
        const next = applyRaised(squads, tags, msg.raised, data.byId, data.formations);
        setFloored({ from: shown, to: msg.raised.length === 0 ? shown : { ...shown, squads: next.squads, tags: next.tags } });
      };
      w.onerror = (event: ErrorEvent) => {
        stop();
        console.error('Best personal floor failed:', event.message);
      };
      const request: FloorRequest = {
        type: 'floor', players: data.players, formations: data.formations, evos: data.evos, ltm: data.ltm, fatal: data.fatal,
        squads, tags, personal: slots,
      };
      w.postMessage(request);
    }, START_DELAY_MS);
    return () => { window.clearTimeout(timer); stop(); };
  }, [data, shown, slots]);
  return useMemo(() => (floored?.from === shown ? floored.to : shown), [floored, shown]);
}
