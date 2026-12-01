import { useEffect, useMemo, useState } from 'react';
import type { DataBundle } from '../../data/types';
import type { BestShown } from '../../engine/bestFile';
import { raiseBestToPersonal } from '../../engine/bestPersonalFloor';
import { bestContext } from '../../engine/bestSquads';
import { useFatalSquads } from './fatalSquadsService';

/** Let the Best tab paint before the comparison runs (a squad with LTM cards is re-simulated, about a second each). */
const DEFER_MS = 120;

/**
 * The Best tab never shows a squad worse than one the user already has (see engine/bestPersonalFloor.ts): each plantilla of
 * `shown` is raised to the user's personal squad of the same plantilla when that needs no evolved card and ranks higher.
 * The personal squads come from the shared Fatal service (the same squads the Fatal tab shows). Only applied when `shown`
 * is of THIS data ('ready' or 'partial'); last week's Best ('old') or nothing is returned untouched. The comparison runs
 * after the first paint (deferred), so `shown` is returned as it is until it is done.
 */
export function usePersonalBestFloor(data: DataBundle, shown: BestShown): BestShown {
  const { slots } = useFatalSquads();
  const [floored, setFloored] = useState<{ from: BestShown; to: BestShown } | null>(null);
  useEffect(() => {
    const { squads, tags } = shown;
    const sameData = shown.status === 'ready' || shown.status === 'partial';
    if (!sameData || !squads || !tags || !slots) return undefined;
    const timer = setTimeout(() => {
      try {
        const ctx = bestContext(data.players, data.formations, data.evos, data.ltm);
        const floor = raiseBestToPersonal(ctx, data.fatal, squads, tags, slots);
        setFloored({ from: shown, to: floor.raised === 0 ? shown : { ...shown, squads: floor.squads, tags: floor.tags } });
      } catch (err) {
        console.error('Best personal floor failed:', err);
      }
    }, DEFER_MS);
    return () => clearTimeout(timer);
  }, [data, shown, slots]);
  return useMemo(() => (floored?.from === shown ? floored.to : shown), [floored, shown]);
}
