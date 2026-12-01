import type { LtmCard, LtmData, LtmStatKey, Player } from '../data/types';

/**
 * LTM cards [R5/d]: the owner spends points to raise the card one OVR at a time, up to `maxRating`.
 *   - Going from OVR r to r+1 costs costToNext[r] points [g5/C$a.i].
 *   - An upgraded card takes all 9 stats from statsByRating[r] [R5/d.n → R5/a: rating, 6 FC stats, Ataque/Control/Defensa].
 *   - At the start rating the game keeps the original card: the table is only re-applied to ratings above it [R5/d.a].
 *     (For Ngumoha the table's first row differs slightly from the real card.)
 */

export const LTM_STATS: readonly LtmStatKey[] = ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY', 'att', 'ctl', 'def'];
/** The 6 FC stats; the rest of LTM_STATS are the game's Ataque / Control / Defensa. */
export const LTM_FC_STATS: readonly LtmStatKey[] = ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'];

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function clampLtmRating(card: LtmCard, rating: number): number {
  if (!Number.isFinite(rating)) return card.startRating;
  return Math.min(card.maxRating, Math.max(card.startRating, Math.round(rating)));
}

/** The card at `rating` (clamped to the card's range). Never mutates `base`; the data must pass ltmDataProblems. */
export function ltmCardAt(base: Player, card: LtmCard, rating: number): Player {
  const r = clampLtmRating(card, rating);
  if (r === card.startRating) return base;
  const stats = card.statsByRating[r];
  if (!stats) throw new Error(`${card.name}: faltan las stats con media ${r}`);
  return { ...base, ...stats, rating: r };
}

/** Points to go from OVR `from` to `to`; null when any single step's cost is missing (never a partial sum). */
export function upgradeCost(costToNext: Readonly<Record<string, number>>, from: number, to: number): number | null {
  let total = 0;
  for (let r = from; r < to; r += 1) {
    const step = costToNext[r];
    if (!isCount(step)) return null;
    total += step;
  }
  return total;
}

/** Problems with one card's own data (base card, range, stats rows). */
function cardProblems(card: LtmCard, byId: ReadonlyMap<string, Player>): string[] {
  const problems: string[] = [];
  const base = byId.get(card.id);
  if (!base) problems.push(`${card.name}: no está en la lista de jugadores`);
  else if (base.rating !== card.startRating) problems.push(`${card.name}: la carta tiene media ${base.rating}, no ${card.startRating}`);
  if (!(card.startRating < card.maxRating)) problems.push(`${card.name}: rango de media no válido (${card.startRating}–${card.maxRating})`);
  for (let r = card.startRating + 1; r <= card.maxRating; r += 1) {
    const stats = card.statsByRating[r];
    if (!stats) problems.push(`${card.name}: faltan las stats con media ${r}`);
    else if (!LTM_STATS.every((k) => isCount(stats[k]))) problems.push(`${card.name}: stats no válidas con media ${r}`);
  }
  return problems;
}

/** Everything that would make a card wrong: base card, range, stats rows or step costs. Empty = data is complete. */
export function ltmDataProblems(data: LtmData, byId: ReadonlyMap<string, Player>): string[] {
  return data.cards.flatMap((card) => {
    const problems = cardProblems(card, byId);
    for (let r = card.startRating; r < card.maxRating; r += 1) {
      if (!isCount(data.costToNext[r])) problems.push(`${card.name}: falta el coste de ${r} a ${r + 1}`);
    }
    return problems;
  });
}

export interface CostRow {
  from: number;
  to: number;
  cost: number;
  /** Per card (same order as data.cards): points from its start rating up to `to`; null outside its range. */
  cumulative: (number | null)[];
}

/** One row per upgrade step known by the game, with each card's running total. */
export function costTable(data: LtmData): CostRow[] {
  return Object.entries(data.costToNext)
    .map(([r, cost]) => ({ from: Number(r), cost }))
    .sort((a, b) => a.from - b.from)
    .map(({ from, cost }) => ({
      from,
      to: from + 1,
      cost,
      cumulative: data.cards.map((c) => (from >= c.startRating && from < c.maxRating ? upgradeCost(data.costToNext, c.startRating, from + 1) : null)),
    }));
}

/**
 * The rating an LTM card plays at under a per-card rating cap (Fatal plantillas). A card at its maximum rating can be
 * set to ANY rating of its range, so it plays at the highest one the cap allows; otherwise it keeps the saved rating.
 * null = the card cannot play under this cap (even its lowest rating is above it).
 */
export function ltmRatingForCap(card: LtmCard, saved: number, cap: number): number | null {
  const maxed = clampLtmRating(card, saved) >= card.maxRating;
  const r = maxed ? Math.min(card.maxRating, cap) : clampLtmRating(card, saved);
  return r >= card.startRating && r <= cap ? r : null;
}

/**
 * The user's LTM cards as they play under `cap` (see ltmRatingForCap), to replace the game cards in the user's pool.
 * A card that cannot go down to the cap comes back at its own (higher) rating, so the cap filter drops it instead of
 * leaving the start-rating game card the user no longer has. Cards with incomplete data are left out.
 */
export function ltmCardsForCap(
  data: LtmData, byId: ReadonlyMap<string, Player>, ratings: Readonly<Record<string, number>>, cap: number,
): Player[] {
  return data.cards.flatMap((card) => {
    const base = byId.get(card.id);
    if (!base || ltmDataProblems({ ...data, cards: [card] }, byId).length) return [];
    const saved = ratings[card.id] ?? card.startRating;
    return [ltmCardAt(base, card, ltmRatingForCap(card, saved, cap) ?? clampLtmRating(card, saved))];
  });
}
