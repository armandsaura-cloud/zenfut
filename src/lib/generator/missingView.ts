import type { Player } from '../../data/types';
import { MAX_MISSING_CARDS } from '../sync/syncDoc';

/** Most cards a single bulk action marks (the game has ~20k cards: one click must not flood the sync document). */
export const MAX_BULK_MARK = 2000;
/** Rows shown at a time in the search results (more load on request). */
export const RESULTS_PAGE = 40;

/** Ids of the rows not yet missing, at most `limit` (and never past the overall cap), in the order given. */
export function idsToMark(rows: readonly { p: Player }[], missing: ReadonlySet<string>, limit = MAX_BULK_MARK): string[] {
  const room = Math.max(0, Math.min(limit, MAX_MISSING_CARDS - missing.size));
  return rows.filter((e) => !missing.has(e.p.id)).slice(0, room).map((e) => e.p.id);
}

/** Ids of the rows that are missing now. */
export const idsToUnmark = (rows: readonly { p: Player }[], missing: ReadonlySet<string>): string[] =>
  rows.filter((e) => missing.has(e.p.id)).map((e) => e.p.id);

/** The user's missing cards as card objects, best rating first; ids that are not in `byId` come back in `unknown`. */
export function resolveMissing(ids: readonly string[], byId: ReadonlyMap<string, Player>): { cards: Player[]; unknown: string[] } {
  const cards: Player[] = [];
  const unknown: string[] = [];
  for (const id of ids) {
    const card = byId.get(id);
    if (card) cards.push(card);
    else unknown.push(id);
  }
  cards.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id));
  return { cards, unknown };
}
