import type { Player } from '../../data/types';
import type { FatalMode } from '../../engine/fatal';
import type { SlotSquads } from '../../engine/fatalSquads';
import type { GeneratorResult } from '../../engine/optimizer';
import { formatPct } from '../generator/generatorView';

/** The best card of a lineup: highest rating, then ATA + CON + DEF; the first one wins a tie. Null for an empty lineup. */
export function bestCard(players: readonly Player[]): Player | null {
  let best: Player | null = null;
  for (const p of players) {
    if (best === null || p.rating > best.rating || (p.rating === best.rating && p.att + p.ctl + p.def > best.att + best.ctl + best.def)) best = p;
  }
  return best;
}

/** One-line summary of a computed squad: "formation · win %", or why there is none ("Calculando…" while it is not ready). */
export function squadSummary(result: GeneratorResult | null): string {
  if (!result) return 'Calculando…';
  return result.option && result.formation ? `${result.formation.name} · ${formatPct(result.option.stats.win)}` : 'Sin química 33';
}

/** Per mode and plantilla: the squad uses a card that is not the game's own (an LTM card at another rating, or an evolved one). */
export function mineFlags(squads: SlotSquads | null, byId: ReadonlyMap<string, Player>): Record<FatalMode, boolean[]> {
  const flags = (mode: FatalMode) => (squads?.[mode] ?? []).map((r) => r?.option?.players.some((p) => byId.get(p.id) !== p) ?? false);
  return { sim: flags('sim'), myclub: flags('myclub') };
}
