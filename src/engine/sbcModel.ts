import type { Formation, Player, Sbc, SbcCondition } from '../data/types';
import { computeChemistry, isHero, isIcon } from './chemistry';
import { BRONZE_MAX_RATING, isSpecialCard, measure, playerBaseId } from './sbcConditions';
import { teamRatingExact } from './teamRating';

/**
 * SBC model used by the solver: squad size, per-card filters, solution cost and the penalty
 * (how far a squad is from meeting every condition). Rules come from DATA_SPEC.md §3–§5.
 */
export const DEFAULT_SQUAD = 11;
/** "My First SBC" style exchanges state their size only in the description. */
const DUPLICATES_RX = /exchange (\d+) duplicate/i;


/** Penalty per unit missing (rating: per point of team rating; chemistry: per chem point). */
const WEIGHT_RATING = 40;
const WEIGHT_CHEM = 12;
const WEIGHT_COUNT = 25;

export function squadSize(sbc: Sbc): number {
  const players = sbc.conditions.find((c) => c.type === 'players');
  if (players?.value) return players.value;
  const m = DUPLICATES_RX.exec(sbc.desc);
  return m ? Number(m[1]) : DEFAULT_SQUAD;
}

/** True when the SBC only asks for any N cards (no requirement besides the size). */
export const isFreeExchange = (sbc: Sbc): boolean => sbc.conditions.every((c) => c.type === 'players');

export const needsChemistry = (sbc: Sbc): boolean => sbc.conditions.some((c) => c.type === 'chemistry' && (c.value ?? 0) > 0);

export function slotsFor(sbc: Sbc, formations: readonly Formation[]): string[] {
  const f = formations.find((x) => x.name === sbc.formation) ?? formations[0];
  return f.slots.slice(0, squadSize(sbc));
}

type CardTest = (p: Player) => boolean;

const ENTITY_TESTS: Readonly<Record<string, (attr: string) => CardTest>> = {
  nation: (attr) => (p) => String(p.nationId) === attr,
  league: (attr) => (p) => String(p.leagueId) === attr,
  club: (attr) => (p) => String(p.clubId) === attr,
  color: (attr) => (p) => p.color === attr,
  player: (attr) => (p) => p.baseId === playerBaseId(attr),
};

const COUNT_TESTS: Readonly<Record<string, CardTest>> = {
  special_cards: isSpecialCard,
  icons_and_heroes: (p) => isIcon(p) || isHero(p),
  bronze_cards: (p) => p.rating <= BRONZE_MAX_RATING,
};

/** The per-card test a condition reduces to (every card must / no card may match), or null. */
function perCardTest(c: SbcCondition, size: number): CardTest | null {
  const v = c.value ?? 0;
  const entity = Object.hasOwn(ENTITY_TESTS, c.type) ? ENTITY_TESTS[c.type] : undefined;
  const countTest = Object.hasOwn(COUNT_TESTS, c.type) ? COUNT_TESTS[c.type] : undefined;
  const test = entity ? entity(c.attr ?? '') : countTest;
  if (!test) return null;
  if ((c.op === 'exactly' || c.op === 'min') && v >= size) return test;
  if ((c.op === 'exactly' || c.op === 'max') && v === 0) return (p) => !test(p);
  return null;
}

/** True when filtering cards one by one is enough to meet the condition (no team-level check needed). */
export const isPerCardCondition = (c: SbcCondition, size: number): boolean =>
  c.type === 'players' || perCardTest(c, size) !== null;

/** Card filter implied by conditions every card must meet (e.g. `nation(18) exactly 11`, `icons max 0`). */
export function cardFilter(conditions: readonly SbcCondition[], size: number): CardTest {
  const tests = conditions.map((c) => perCardTest(c, size)).filter((t): t is CardTest => t !== null);
  return (p) => tests.every((t) => t(p));
}

/**
 * Cost of a card, to pick a BALANCED squad among those with the same team rating (the solver first minimises the team
 * rating, then this cost, then the highest card):
 *   plain card    = 50 * 1.1^(rating - 75)            (convex: a 88 costs 3.5x a 75, more than two 80s)
 *   special card  = 60 + 4 * plain(rating)            (a big premium and a 4x steeper slope: a 94 special costs far more than an 84)
 *   icon / hero   = 60 + 5 * plain(rating)            (dearer than other specials of the same rating)
 * `ratingCost` is the price of a plain card; no card of that rating is cheaper (sbcDescent relies on it for its bounds).
 */
const COST_BASE = 50;
const COST_STEP = 1.1;
const COST_PIVOT = 75;
const SPECIAL_PREMIUM = 60;
const SPECIAL_SLOPE = 4;
const ICON_HERO_SLOPE = 5;

export const ratingCost = (rating: number): number => COST_BASE * COST_STEP ** (rating - COST_PIVOT);

export function cardCost(p: Player): number {
  if (!isSpecialCard(p)) return ratingCost(p.rating);
  return SPECIAL_PREMIUM + (isIcon(p) || isHero(p) ? ICON_HERO_SLOPE : SPECIAL_SLOPE) * ratingCost(p.rating);
}

export const squadCost = (squad: readonly Player[]): number => squad.reduce((s, p) => s + cardCost(p), 0);

export function deficit(op: string | undefined, value: number, target: number): number {
  if (op === 'min') return Math.max(0, target - value);
  if (op === 'max') return Math.max(0, value - target);
  return Math.abs(value - target);
}

const weightOf = (type: string): number =>
  type === 'rating' ? WEIGHT_RATING : type === 'chemistry' ? WEIGHT_CHEM : WEIGHT_COUNT;

export interface ConditionGap { cond: SbcCondition; value: number; gap: number }
export interface SquadScore { penalty: number; cost: number; chemistry: number; rating: number; gaps: ConditionGap[] }

/** Penalty uses the exact (decimal) team rating so the search sees progress below the integer threshold. */
export function scoreSquad(conditions: readonly SbcCondition[], slots: readonly string[], squad: readonly Player[]): SquadScore {
  const chemistry = computeChemistry(slots, squad).total;
  const rating = teamRatingExact(squad.map((p) => p.rating));
  const ctx = { players: [...squad], chemistry, rating };
  let penalty = 0;
  const gaps: ConditionGap[] = [];
  for (const cond of conditions) {
    const value = measure(cond, ctx);
    if (value === null) continue;
    const gap = deficit(cond.op, value, cond.value ?? 0);
    if (gap > 0) {
      penalty += weightOf(cond.type) * gap;
      gaps.push({ cond, value, gap });
    }
  }
  return { penalty, cost: squadCost(squad), chemistry, rating, gaps };
}
