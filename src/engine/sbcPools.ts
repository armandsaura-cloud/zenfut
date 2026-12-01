import type { Player, Sbc, SbcCondition } from '../data/types';
import { BRONZE_MAX_RATING, isSpecialCard } from './sbcConditions';

/**
 * Card tiers and pool stages of the SBC options. Only plain cards (the base bronze / silver / gold, common or rare) have
 * a tier, by rating; every other card type (TOTW, icons, heroes, promos, LTM, evolutions…) is "special".
 *   - Option 1 ("Oros primero") widens its pool in the order: gold 75-88, silver, bronze, gold 89+, specials.
 *   - Option 2 ("Media más baja") in the order: bronze, silver, gold 75-88, gold 89+, specials.
 * The solver stops at the FIRST pool that holds a valid squad, so a squad never mixes in harder cards than needed.
 */
export type Tier = 'bronze' | 'silver' | 'goldLow' | 'goldHigh' | 'special';
export type PlainTier = Exclude<Tier, 'special'>;
export type OptionOrder = 'gold' | 'low';

export const SILVER_MAX_RATING = 74;
export const GOLD_LOW_MAX_RATING = 88;

export function cardTier(p: Pick<Player, 'rating' | 'color'>): Tier {
  if (isSpecialCard(p as Player)) return 'special';
  if (p.rating <= BRONZE_MAX_RATING) return 'bronze';
  if (p.rating <= SILVER_MAX_RATING) return 'silver';
  return p.rating <= GOLD_LOW_MAX_RATING ? 'goldLow' : 'goldHigh';
}

const TIER_ORDER: Readonly<Record<OptionOrder, readonly PlainTier[]>> = {
  gold: ['goldLow', 'silver', 'bronze', 'goldHigh'],
  low: ['bronze', 'silver', 'goldLow', 'goldHigh'],
};

/** The pools of an option, each one containing the previous (specials are handled apart, see `requiredSpecials`). */
export function stagesFor(order: OptionOrder): ReadonlySet<PlainTier>[] {
  return TIER_ORDER[order].map((_, i) => new Set(TIER_ORDER[order].slice(0, i + 1)));
}

/** Cards of the given tiers; special cards too when `specials` is true. */
export const tierPool = (players: readonly Player[], tiers: ReadonlySet<PlainTier>, specials: boolean): Player[] =>
  players.filter((p) => {
    const tier = cardTier(p);
    return tier === 'special' ? specials : tiers.has(tier as PlainTier);
  });

const TIER_NAME: Readonly<Record<PlainTier, string>> = { bronze: 'bronces', silver: 'platas', goldLow: 'oros 75-88', goldHigh: 'oros 89+' };
const TIER_LIST: readonly PlainTier[] = ['bronze', 'silver', 'goldLow', 'goldHigh'];

/** Spanish description of a pool, e.g. "solo oros 75-88" or "bronces y platas y 2 especiales". */
export function poolText(tiers: ReadonlySet<PlainTier>, specials: number): string {
  const names = TIER_LIST.filter((t) => tiers.has(t)).map((t) => TIER_NAME[t]);
  const body = names.length === 1 && names[0] === TIER_NAME.goldLow ? 'solo oros 75-88' : names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0];
  if (specials <= 0) return body;
  return `${body} y ${specials} ${specials === 1 ? 'especial' : 'especiales'}`;
}

const isBaseColor = (attr: string | undefined) => !isSpecialCard({ color: attr ?? '' } as Player);
const asked = (c: SbcCondition) => c.op === 'min' || c.op === 'exactly';

/**
 * The fewest special cards any valid squad of this SBC contains because a condition asks for them: a minimum of special
 * cards, of icons + heroes, or of cards of a non-base card type (TOTW, OTW…; different types add up, a card has one type).
 */
export function requiredSpecials(conditions: readonly SbcCondition[]): number {
  const value = (c: SbcCondition) => c.value ?? 0;
  const special = Math.max(0, ...conditions.filter((c) => c.type === 'special_cards' && asked(c)).map(value));
  const iconHero = Math.max(0, ...conditions.filter((c) => c.type === 'icons_and_heroes' && asked(c)).map(value));
  const typed = conditions.filter((c) => c.type === 'color' && asked(c) && !isBaseColor(c.attr)).reduce((s, c) => s + value(c), 0);
  return Math.max(special, iconHero, typed);
}

/** The SBC with an extra "at most `cap` special cards" condition (null = no cap). Every squad meeting it also meets the SBC. */
export function withSpecialCap(sbc: Sbc, cap: number | null): Sbc {
  if (cap === null) return sbc;
  return { ...sbc, conditions: [...sbc.conditions, { type: 'special_cards', op: 'max', attr: '', value: cap }] };
}

/**
 * When the SBC asks for a team rating, the cards of a squad should lie around it (not two 93s covering for nine 80s).
 * Inside each pool the solver first only allows cards within `k` points of the asked rating (minimum and/or maximum),
 * widening k step by step; null = no band. Without a rating condition there is no band.
 */
export const RATING_BANDS: readonly (number | null)[] = [3, 6, 10, null];

export function ratingBand(conditions: readonly SbcCondition[], k: number | null): { lo: number; hi: number } | null {
  if (k === null) return null;
  const min = conditions.find((c) => c.type === 'rating' && (c.op === 'min' || c.op === 'exactly'));
  const max = conditions.find((c) => c.type === 'rating' && (c.op === 'max' || c.op === 'exactly'));
  const lo = min?.value ?? max?.value;
  const hi = max?.value ?? min?.value;
  return lo === undefined || hi === undefined ? null : { lo: lo - k, hi: hi + k };
}
