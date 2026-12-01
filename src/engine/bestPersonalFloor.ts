import type { FatalData, Formation, Player } from '../data/types';
import type { BestTags } from './bestFile';
import type { BestTag } from './bestPool';
import { bestRules } from './bestRules';
import { customCards, type BestContext } from './bestSquads';
import type { FatalMode } from './fatal';
import { FATAL_MODES, toEntry, type SlotSquads } from './fatalSquads';
import type { GeneratorResult } from './optimizer';

/**
 * The personal floor of the Best tab. Best = the best squad with every card of the game, LTM at their max and no evos, so
 * ANY squad the user already has that needs no evolved card is a valid Best candidate: with its LTM cards raised to their max
 * (lowered to the cap) it plays at least as well. The precomputed Best (fatal_best.json) is a heuristic search, so when one of
 * the user's squads of the same plantilla ranks higher (same rivals, same score as the search: bestRank), the page shows that
 * squad instead and Best is never below something the user can already field.
 *
 * Comparison is exact, not an estimate: the user's squad is judged under Best rules (bestRules.evaluate). A squad with no LTM
 * card plays the same for everybody, so its stored stats (same 2000 rivals) are used as they are (cheap); a squad with LTM
 * cards is measured again with the cards at their Best rating (one 2000-rival simulation, about a second).
 * Only for the Best of the SAME data as the personal squads (the caller checks that both keys match the data in use).
 */
export interface PersonalFloor {
  squads: SlotSquads;
  tags: BestTags;
  /** How many plantillas were raised to a personal squad. */
  raised: number;
}

/** Cards of a squad that need a tag (LTM at max, elite stage) as the Best view wants them: card id to tag. */
const tagMap = (list: readonly { card: { id: string }; tag: BestTag }[]): Map<string, BestTag> => new Map(list.map((c) => [c.card.id, c.tag]));

/**
 * The Best squads (`squads` / `tags` as chooseBest gives them; null = not done yet, left as it is) raised, plantilla by plantilla,
 * to the user's personal squad of the same plantilla when that one is Best-eligible and ranks higher. `personal` null = nothing
 * to compare with. The same objects come back when nothing changes (so a memo stays stable).
 */
export function raiseBestToPersonal(
  ctx: BestContext, fatal: FatalData, squads: SlotSquads, tags: BestTags, personal: SlotSquads | null,
): PersonalFloor {
  if (!personal) return { squads, tags, raised: 0 };
  let raised = 0;
  const nextSquads: SlotSquads = { sim: [...squads.sim], myclub: [...squads.myclub] };
  const nextTags: BestTags = { sim: [...tags.sim], myclub: [...tags.myclub] };
  for (const mode of FATAL_MODES) {
    fatal[mode].plantillas.forEach((plantilla, i) => {
      const best = squads[mode][i];
      const mine = personal[mode][i];
      if (!best || !mine?.option) return;
      const rules = bestRules(ctx, mode, plantilla);
      const candidate = rules.evaluate(toEntry(mine));
      if (!candidate || rules.rank(candidate) <= rules.rank(best)) return;
      nextSquads[mode][i] = candidate as GeneratorResult;
      nextTags[mode][i] = tagMap(customCards(ctx, candidate.option?.players ?? [], rules.ltmAtCap));
      raised += 1;
    });
  }
  return raised === 0 ? { squads, tags, raised } : { squads: nextSquads, tags: nextTags, raised };
}

/** One plantilla the personal floor raised: its new squad and tags (what the Web Worker sends back). */
export interface RaisedPlantilla { mode: FatalMode; index: number; result: GeneratorResult; tags: Map<string, BestTag> }

/** The plantillas raiseBestToPersonal changes (only those cross the worker boundary; the rest keep their objects). */
export function raisedPlantillas(
  ctx: BestContext, fatal: FatalData, squads: SlotSquads, tags: BestTags, personal: SlotSquads | null,
): RaisedPlantilla[] {
  const floor = raiseBestToPersonal(ctx, fatal, squads, tags, personal);
  if (floor.raised === 0) return [];
  return FATAL_MODES.flatMap((mode) => floor.squads[mode].flatMap((result, index): RaisedPlantilla[] =>
    (result && result !== squads[mode][index] ? [{ mode, index, result, tags: floor.tags[mode][index] }] : [])));
}

const samePlayer = (a: Player, b: Player): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The squad of a raised plantilla as it came out of the worker (a structured clone), with its cards and formation turned
 * back into the app's own objects when they are the same card: the views tell a plain game card from a custom one (LTM at
 * its cap rating) by identity (byId.get(id) === card), so a copy of a plain card must become the original again.
 */
function rehydrate(result: GeneratorResult, byId: ReadonlyMap<string, Player>, formations: readonly Formation[]): GeneratorResult {
  const formation = result.formation ? formations.find((f) => f.name === result.formation?.name) ?? result.formation : null;
  if (!result.option) return { ...result, formation };
  const players = result.option.players.map((p) => {
    const own = byId.get(p.id);
    return own && samePlayer(own, p) ? own : p;
  });
  return { ...result, formation, option: { ...result.option, players } };
}

/** The Best squads with the raised plantillas applied (the same objects back when nothing was raised). */
export function applyRaised(
  squads: SlotSquads, tags: BestTags, raised: readonly RaisedPlantilla[], byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
): { squads: SlotSquads; tags: BestTags } {
  if (!raised.length) return { squads, tags };
  const nextSquads: SlotSquads = { sim: [...squads.sim], myclub: [...squads.myclub] };
  const nextTags: BestTags = { sim: [...tags.sim], myclub: [...tags.myclub] };
  for (const r of raised) {
    nextSquads[r.mode][r.index] = rehydrate(r.result, byId, formations);
    nextTags[r.mode][r.index] = r.tags;
  }
  return { squads: nextSquads, tags: nextTags };
}
