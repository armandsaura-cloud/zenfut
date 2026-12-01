import type { FatalData } from '../data/types';
import type { BestTags } from './bestFile';
import type { BestTag } from './bestPool';
import { bestRules } from './bestRules';
import { customCards, type BestContext } from './bestSquads';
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
