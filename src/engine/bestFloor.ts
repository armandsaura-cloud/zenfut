import type { FatalData, Formation, Player } from '../data/types';
import { readPartialBest, type BestEntry } from './bestFile';
import {
  FATAL_MODES, fromEntry, plantillaCards, toEntry, type CardLookup, type FatalSquadEntry, type LtmChoice, type PartialFatalSquadsFile,
} from './fatalSquads';
import type { GeneratorResult } from './optimizer';
import { resultScore } from './squadRank';
import type { FatalMode } from './fatal';

/**
 * The Best floor: the Best squads (fatal_best.json) are searched apart, with every card of the game, LTM at their max and
 * the elite final stages. When the user can field the Best squad of a plantilla exactly (no missing card, and every
 * LTM / evolved card in it plays the same way for the user) and it scores higher, the user's squad becomes that one.
 * So with the cards available the Fatal squads are never below the Best ones (the searches are heuristic and can differ).
 */

/** What makes two versions of a card play the same in a squad. */
const SAME_KEYS = ['rating', 'pos', 'PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY', 'att', 'ctl', 'def', 'nationId', 'leagueId', 'clubId'] as const;

export function samePlay(a: Player, b: Player): boolean {
  return SAME_KEYS.every((k) => a[k] === b[k]) && a.alt.join() === b.alt.join();
}

/** The Best squad of a plantilla rebuilt with the user's own cards, or null when the user cannot field it exactly. */
function fieldableBest(
  entry: BestEntry, missing: ReadonlySet<string>, mine: CardLookup, byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
): GeneratorResult | null {
  const custom = new Map(entry.custom.map((c) => [c.card.id, c.card]));
  const fits = entry.ids.every((id) => {
    const theirs = custom.get(id) ?? byId.get(id);
    const own = mine.get(id);
    return !missing.has(id) && theirs !== undefined && own !== undefined && samePlay(own, theirs);
  });
  if (!fits) return null;
  const plain: FatalSquadEntry = { ...entry };
  delete (plain as Partial<BestEntry>).custom;
  return fromEntry(plain, mine, formations);
}

/** One mode of the file with each plantilla raised to its Best squad when that is fieldable and better. */
function floorMode(
  mode: FatalMode, entries: readonly (FatalSquadEntry | null)[], bestEntries: readonly (BestEntry | null)[],
  ctx: { fatal: FatalData; byId: ReadonlyMap<string, Player>; formations: readonly Formation[]; ltm: LtmChoice | null; evoCards: readonly Player[]; missing: ReadonlySet<string> },
): (FatalSquadEntry | null)[] {
  return entries.map((entry, i) => {
    const bestEntry = bestEntries[i];
    if (!entry || !bestEntry) return entry;
    const p = ctx.fatal[mode].plantillas[i];
    const mine = plantillaCards(ctx.byId, ctx.ltm, ctx.evoCards, p.cap);
    const own = fromEntry(entry, mine, ctx.formations);
    const theirs = fieldableBest(bestEntry, ctx.missing, mine, ctx.byId, ctx.formations);
    if (!own || !theirs) return entry;
    return resultScore(mode, p.bonuses, theirs) > resultScore(mode, p.bonuses, own) ? toEntry(theirs) : entry;
  });
}

/**
 * The file with every plantilla at least as good as the Best squad the user can field. `best` must be the Best file of
 * these data (`bestKey`); anything else leaves the file untouched (the same object comes back when nothing changes).
 */
export function withBestFloor(
  file: PartialFatalSquadsFile, best: unknown, bestKey: string, fatal: FatalData, byId: ReadonlyMap<string, Player>,
  formations: readonly Formation[], ltm: LtmChoice | null, evoCards: readonly Player[], missingIds: readonly string[],
): PartialFatalSquadsFile {
  const bestFile = readPartialBest(best, bestKey, fatal);
  if (!bestFile) return file;
  const ctx = { fatal, byId, formations, ltm, evoCards, missing: new Set(missingIds) };
  const next = { ...file, sim: floorMode('sim', file.sim, bestFile.sim, ctx), myclub: floorMode('myclub', file.myclub, bestFile.myclub, ctx) };
  const changed = FATAL_MODES.some((mode) => next[mode].some((e, i) => e !== file[mode][i]));
  return changed ? next : file;
}
