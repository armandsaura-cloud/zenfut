import { useEffect, useMemo, useState } from 'react';
import type { Player } from '../../data/types';
import { myClubScore, toFatalCards, type Bonus, type FatalMode } from '../../engine/fatal';
import { teamImpact } from '../../engine/replacements';
import type { ImpactRequest, PacksMessage, RivalSource } from '../../workers/packsProtocol';
import PacksWorker from '../../workers/packs.worker.ts?worker&inline';

/** Per replacement card id: change of the team's shown measure (Sim: win rate; My Club: My Club score), or null while computing. */
export type ImpactMap = ReadonlyMap<string, number> | null;

interface Args {
  open: boolean;
  slots: readonly string[];
  squad: readonly Player[];
  slot: number | null;
  options: readonly Player[];
  bonuses: readonly Bonus[];
  mode: FatalMode;
  rivalSource?: RivalSource;
}

/**
 * What each card of the replacement list does to the whole team. My Club: the exact My Club score (computed here, it is
 * instant). Sim: the win rate on the generator's final rivals, in a worker (a second or two for a few hundred cards).
 */
export function useTeamImpact({ open, slots, squad, slot, options, bonuses, mode, rivalSource }: Args): ImpactMap {
  const myClub = useMemo(() => {
    if (!open || slot === null || mode !== 'myclub') return null;
    return teamImpact(squad, slot, options, (s) => myClubScore(toFatalCards(slots, s, bonuses)));
  }, [open, slot, mode, squad, options, slots, bonuses]);

  const [sim, setSim] = useState<ImpactMap>(null);
  useEffect(() => {
    setSim(null);
    if (!open || slot === null || mode !== 'sim' || !rivalSource || options.length === 0) return undefined;
    const worker = new PacksWorker();
    worker.onmessage = (event: MessageEvent<PacksMessage>) => {
      if (event.data.type === 'impact') setSim(new Map(Object.entries(event.data.deltas)));
    };
    const request: ImpactRequest = { type: 'impact', rivals: rivalSource, slots, squad, slot, options, bonuses, mode };
    worker.postMessage(request);
    return () => worker.terminate();
  }, [open, slot, mode, rivalSource, options, slots, squad, bonuses]);

  return mode === 'myclub' ? myClub : sim;
}
