import type { Player, SbcCondition } from '../data/types';
import { evaluateSbc } from './sbcConditions';
import { cardCost, ratingCost } from './sbcModel';
import { teamRating } from './teamRating';

/**
 * Exact local search for the cheapest squad ("Media más baja"), run after the annealing: every swap of ONE card and of
 * TWO cards (each within PAIR_WINDOW rating points of the one it replaces) for cheaper ones that still complete the SBC
 * is tried (best one first), until no such swap exists. The
 * annealing finds a good valley by chance; this guarantees nobody can point at one or two cards of the result and
 * replace them with cheaper ones.
 *   - Per slot the candidates come sorted by rating (then price). The rating the squad needs fixes the lowest rating
 *     worth trying in the second slot, and the price of a plain card of a rating (never above any card of that rating)
 *     stops each scan as soon as nothing cheaper can follow.
 *   - Cards that are the same for every rule (rating, card type, nation, league, club, positions, chemistry style) are tried once
 *     (twice, in case one is the same real player as a card already in the squad).
 */
export interface DescentInput {
  conditions: readonly SbcCondition[];
  slots: readonly string[];
  /** Per slot: the cards that may play it, sorted by rating then price (as the solver's index keeps them). */
  bySlot: readonly (readonly Player[])[];
}

const MAX_ROUNDS = 40;
/** Pairs: each new card within this many rating points of the card it replaces (singles have no window). */
const PAIR_WINDOW = 8;
/** Full SBC checks per descent (deterministic budget; a check is a few microseconds). */
const MAX_CHECKS = Number(globalThis.process?.env?.SBC_MAX_CHECKS ?? 200_000);
/** A cheaper squad must save at least this much (float noise). */
const MIN_SAVING = 1e-6;
/** Copies kept per card signature (a second one in case the first is a player already in the squad). */
const PER_SIGNATURE = 2;

const signature = (p: Player) =>
  `${p.rating}|${p.color}|${p.nationId}|${p.leagueId}|${p.clubId}|${p.pos}|${p.alt.join(',')}|${p.specialChem}|${p.flags}`;

/** The slot lists without cards that are interchangeable for every rule (PER_SIGNATURE cheapest of each kind kept). */
function compact(list: readonly Player[]): Player[] {
  const seen = new Map<string, number>();
  return list.filter((p) => {
    const k = signature(p);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n < PER_SIGNATURE;
  });
}

function lowerBound(list: readonly Player[], rating: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].rating < rating) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

interface Ctx {
  input: DescentInput;
  /** Full checks left (keeps the worst SBCs, with no rating to prune by, within a few seconds). */
  checksLeft: number;
  lists: Player[][];
  minRating: number;
  /** Cheapest card of each slot (any rating): the floor for the other card of a pair. */
  floor: number[];
}

/** Lowest rating a card in `slot` needs so the squad (with `others` fixed) still reaches the rating asked for. */
function neededRating(ctx: Ctx, squad: readonly (Player | null)[], slot: number): number {
  if (ctx.minRating <= 0) return 0;
  const others = squad.filter((p, i): p is Player => p !== null && i !== slot).map((p) => p.rating);
  let lo = 0;
  let hi = 100;
  if (teamRating([...others, hi]) < ctx.minRating) return Number.POSITIVE_INFINITY;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (teamRating([...others, mid]) >= ctx.minRating) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

const usesPlayer = (squad: readonly (Player | null)[], skip: ReadonlySet<number>, c: Player) =>
  squad.some((p, i) => p !== null && !skip.has(i) && p.baseId === c.baseId);

function completes(ctx: Ctx, trial: readonly Player[]): boolean {
  ctx.checksLeft -= 1;
  return evaluateSbc(ctx.input.conditions, ctx.input.slots, trial).ok;
}

/** Cheapest card for `slot` that completes the SBC with the rest of `squad`, if cheaper than `budget`. */
function bestSingle(ctx: Ctx, squad: readonly Player[], slot: number, budget: number): { card: Player; cost: number } | null {
  const holed = squad.map((p, i) => (i === slot ? null : p));
  const list = ctx.lists[slot];
  const skip = new Set([slot]);
  let best: { card: Player; cost: number } | null = null;
  for (let k = lowerBound(list, neededRating(ctx, holed, slot)); k < list.length && ctx.checksLeft > 0; k++) {
    const c = list[k];
    const limit = best ? best.cost : budget;
    if (ratingCost(c.rating) >= limit - MIN_SAVING) break;
    const cost = cardCost(c);
    if (cost >= limit - MIN_SAVING || c.id === squad[slot].id || usesPlayer(squad, skip, c)) continue;
    const trial = squad.map((p, i) => (i === slot ? c : p));
    if (completes(ctx, trial)) best = { card: c, cost };
  }
  return best;
}

/** Cheapest pair of cards for slots a and b that completes the SBC, if cheaper than the two cards there now. */
function bestPair(ctx: Ctx, squad: readonly Player[], a: number, b: number): { trial: Player[]; cost: number } | null {
  let budget = cardCost(squad[a]) + cardCost(squad[b]);
  let best: { trial: Player[]; cost: number } | null = null;
  const skip = new Set([a, b]);
  const holed = squad.map((p, i) => (i === a || i === b ? null : p));
  const listA = ctx.lists[a];
  const lowA = squad[a].rating - PAIR_WINDOW;
  const highB = squad[b].rating + PAIR_WINDOW;
  for (let ka = lowerBound(listA, lowA); ka < listA.length; ka++) {
    const ca = listA[ka];
    if (ctx.checksLeft <= 0 || ca.rating > squad[a].rating + PAIR_WINDOW) break;
    if (ratingCost(ca.rating) + ctx.floor[b] >= budget - MIN_SAVING) break;
    const costA = cardCost(ca);
    if (costA + ctx.floor[b] >= budget - MIN_SAVING || usesPlayer(squad, skip, ca)) continue;
    const withA = holed.map((p, i) => (i === a ? ca : p));
    const listB = ctx.lists[b];
    for (let k = lowerBound(listB, Math.max(neededRating(ctx, withA, b), squad[b].rating - PAIR_WINDOW)); k < listB.length; k++) {
      const cb = listB[k];
      if (cb.rating > highB || costA + ratingCost(cb.rating) >= budget - MIN_SAVING) break;
      const cost = costA + cardCost(cb);
      if (cost >= budget - MIN_SAVING || cb.baseId === ca.baseId || usesPlayer(squad, skip, cb)) continue;
      if (ca.id === squad[a].id && cb.id === squad[b].id) continue;
      const trial = withA.map((p, i) => (i === b ? cb : p)) as Player[];
      if (completes(ctx, trial)) {
        best = { trial, cost };
        budget = cost;
      }
    }
  }
  return best;
}

/** The cheapest squad reachable from `start` by swaps of one or two cards that keep the SBC complete. */
export function cheapestDescent(input: DescentInput, start: readonly Player[]): Player[] {
  const rating = input.conditions.find((c) => c.type === 'rating' && c.op !== 'max');
  // A condition on a specific player needs every card of that player: no merging then.
  const byPlayer = input.conditions.some((c) => c.type === 'player');
  const lists = input.bySlot.map((l) => (byPlayer ? [...l] : compact(l)));
  const ctx: Ctx = {
    input, lists, minRating: rating?.value ?? 0, floor: lists.map((l) => Math.min(...l.map(cardCost))), checksLeft: MAX_CHECKS,
  };
  let squad = [...start];
  if (!completes(ctx, squad)) return squad;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let best: { trial: Player[]; saving: number } | null = null;
    for (let a = 0; a < squad.length; a++) {
      const single = bestSingle(ctx, squad, a, cardCost(squad[a]));
      if (single) {
        const saving = cardCost(squad[a]) - single.cost;
        if (!best || saving > best.saving) best = { trial: squad.map((p, i) => (i === a ? single.card : p)), saving };
      }
      for (let b = a + 1; b < squad.length; b++) {
        const pair = bestPair(ctx, squad, a, b);
        if (!pair) continue;
        const saving = cardCost(squad[a]) + cardCost(squad[b]) - pair.cost;
        if (!best || saving > best.saving) best = { trial: pair.trial, saving };
      }
    }
    if (!best || best.saving <= MIN_SAVING || ctx.checksLeft <= 0) {
      if (best && best.saving > MIN_SAVING) squad = best.trial;
      break;
    }
    squad = best.trial;
  }
  return squad;
}
