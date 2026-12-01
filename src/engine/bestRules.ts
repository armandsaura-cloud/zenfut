import type { Formation, FatalPlantilla, Player } from '../data/types';
import { bestRank } from './bestRank';
import type { BestContext } from './bestSquads';
import { computeChemistry, isIcon, MAX_TEAM_CHEM } from './chemistry';
import type { FatalMode } from './fatal';
import { fatalMaxIcons, type CardLookup, type FatalSquadEntry } from './fatalSquads';
import { ltmCardsForCap } from './ltm';
import { DEFAULT_SEED, finalRivals, shownStats, type GeneratorInput, type GeneratorResult } from './optimizer';
import { teamRating } from './teamRating';

/**
 * The rules of one Best plantilla, shared by the search (bestSquads.ts) and the page floor (bestPersonalFloor.ts): the cards
 * as they play there (LTM at their max, lowered to the cap; every other card as in the game), the generator input of the
 * search, and how a squad that somebody else found (the default squad, one of the user's) is judged: eligible or not, and
 * measured on the same rivals as the search results (seed DEFAULT_SEED), so every candidate compares fairly.
 */
export interface BestRules {
  /** LTM cards at their Best rating for this cap (the pool overrides), and the same by id. */
  overrides: Player[];
  ltmAtCap: ReadonlyMap<string, Player>;
  cards: CardLookup;
  /** The generator input of a Best search of this plantilla (seed DEFAULT_SEED, no warm starts). */
  base: GeneratorInput;
  rank: (r: GeneratorResult) => number;
  /** A squad measured on the shared rivals (the 2000 final rivals, seed DEFAULT_SEED + the shown offset). */
  measure: (formation: Formation, squad: readonly Player[], formationsTried: number) => GeneratorResult;
  /** A stored squad under Best rules, or null when it is not Best-eligible (see `evaluate`). */
  evaluate: (entry: FatalSquadEntry) => GeneratorResult | null;
}

export function bestRules(ctx: BestContext, mode: FatalMode, plantilla: FatalPlantilla): BestRules {
  const overrides = ltmCardsForCap(ctx.ltm, ctx.byId, ctx.pool.ltmRatings, plantilla.cap);
  const ltmAtCap = new Map(overrides.map((p) => [p.id, p]));
  const cards: CardLookup = { get: (id) => ltmAtCap.get(id) ?? ctx.byId.get(id) };
  const maxIcons = fatalMaxIcons(mode, plantilla.cap);
  const excluded = new Set(ctx.pool.excludeFor(plantilla.cap));
  const base: GeneratorInput = {
    formation: null, ovrMin: 0, ovrMax: plantilla.cap, bonuses: plantilla.bonuses, mode, opponentMaxOvr: plantilla.cap,
    seed: DEFAULT_SEED, maxIcons, poolOverrides: overrides, poolAdditions: [], excludeIds: [...excluded],
  };
  const rank = (r: GeneratorResult) => bestRank(mode, plantilla.bonuses, r);

  let rivals: ReturnType<typeof finalRivals> | null = null;
  const measure = (formation: Formation, squad: readonly Player[], formationsTried: number): GeneratorResult => {
    rivals ??= finalRivals(ctx.players, ctx.formations, base);
    const stats = shownStats(mode, formation.slots, squad, plantilla.bonuses, rivals, DEFAULT_SEED);
    return {
      option: { players: [...squad], chemistry: computeChemistry(formation.slots, squad).total, rating: teamRating(squad.map((p) => p.rating)), stats },
      formation, formationsTried, message: null,
    };
  };

  /**
   * Eligible = a card set the Best pool could hold: no evolved card (unknown id), none of the stage cards left out of the pool,
   * every card within the cap (LTM at their Best rating), one card per real player, the icon limit, chemistry 33.
   * A squad with no LTM card plays the same for everybody, so its stored stats (same rivals) are reused; otherwise it is measured.
   */
  const evaluate = (entry: FatalSquadEntry): GeneratorResult | null => {
    const formation = entry.formation === null ? undefined : ctx.formations.find((f) => f.name === entry.formation);
    if (!formation || entry.ids.length !== formation.slots.length || entry.ids.some((id) => excluded.has(id))) return null;
    const squad = entry.ids.map((id) => cards.get(id));
    if (squad.some((p) => p === undefined)) return null;
    const team = squad as Player[];
    const ok = team.every((p) => p.rating <= plantilla.cap) && new Set(team.map((p) => p.baseId)).size === team.length
      && team.filter(isIcon).length <= (maxIcons ?? team.length) && computeChemistry(formation.slots, team).total === MAX_TEAM_CHEM;
    if (!ok) return null;
    const plain = entry.stats !== null && !entry.ids.some((id) => id in ctx.pool.ltmRatings);
    if (!plain) return measure(formation, team, entry.formationsTried);
    return {
      option: { players: team, chemistry: entry.chemistry, rating: entry.rating, stats: entry.stats! },
      formation, formationsTried: entry.formationsTried, message: null,
    };
  };
  return { overrides, ltmAtCap, cards, base, rank, measure, evaluate };
}
