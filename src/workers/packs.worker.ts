import type { Player } from '../data/types';
import { DEFAULT_SEED, finalRivals, generatorRivals, shownStats } from '../engine/optimizer';
import { searchGlobal } from '../engine/globalSearch';
import { searchPacks, type Pack } from '../engine/packSearch';
import { teamImpact } from '../engine/replacements';
import type { ImpactRequest, PacksMessage, PacksRequest, WorkerRequest } from './packsProtocol';

/** Minimal typing of the dedicated worker scope (the project only loads the DOM lib). */
interface WorkerScope {
  postMessage(message: PacksMessage): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
}

const scope = self as unknown as WorkerScope;

/** Win-rate change of every replacement of one slot, on the final rivals (the squad's shown measure). */
function impact(request: ImpactRequest): Record<string, number> {
  const { players, formations, input } = request.rivals;
  const opponents = finalRivals(players, formations, input);
  const seed = input.seed ?? DEFAULT_SEED;
  const measure = (squad: readonly Player[]) => shownStats(request.mode, request.slots, squad, request.bonuses, opponents, seed).win;
  return Object.fromEntries(teamImpact(request.squad, request.slot, request.options, measure));
}

/** Combinations that also change cards the user kept, better than the best plain pack (or fill of the slot). */
function globalCombinations(request: PacksRequest, base: Omit<Parameters<typeof searchPacks>[0], 'squad'>, bestPack: Pack | undefined): Pack[] {
  const removed = request.squad.map((p, i) => (p === null ? i : -1)).filter((i) => i >= 0);
  const found = searchGlobal(
    { ...base, current: request.current ?? [], removed, fixed: new Set(request.lockedSlots ?? []) },
    (fraction) => scope.postMessage({ type: 'globalProgress', fraction }),
  );
  return bestPack ? found.filter((g) => g.score > bestPack.score) : found;
}

scope.addEventListener('message', (event) => {
  if (event.data.type === 'impact') {
    try {
      scope.postMessage({ type: 'impact', deltas: impact(event.data) });
    } catch (err) {
      scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  const request: PacksRequest = event.data;
  try {
    const { players, formations, input } = request.rivals;
    const opponents = generatorRivals(players, formations, input);
    // The squad's shown win rate is measured on the final rivals: the packs are ranked and shown on the same ones.
    const shown = { opponents: finalRivals(players, formations, input), seed: input.seed ?? DEFAULT_SEED };
    scope.postMessage({ type: 'progress', fraction: 0.04 });
    const base = {
      pool: request.pool, slots: request.slots, bonuses: request.bonuses, mode: request.mode, maxIcons: request.maxIcons,
      excludeIds: request.excludeIds, opponents, shown,
    };
    const packsToo = request.packsToo !== false;
    const packs = searchPacks(
      { ...base, squad: request.squad, count: packsToo ? undefined : 1 },
      packsToo ? (fraction) => scope.postMessage({ type: 'progress', fraction }) : undefined,
    );
    const current = request.current
      ? shownStats(request.mode, request.slots, request.current, request.bonuses, shown.opponents, shown.seed)
      : null;
    // Without packs (one removed card) only the squad's own win rate is sent, to compare the global combinations.
    scope.postMessage({ type: 'packs', packs: packsToo ? packs : [], current });
    if (request.global && request.current) scope.postMessage({ type: 'global', packs: globalCombinations(request, base, packs[0]) });
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
});
