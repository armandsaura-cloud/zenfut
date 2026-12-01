import type { Player } from '../data/types';
import { canPlay, computeChemistry, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { makeRng } from './fatal';
import { removeDominated, swapIn, type PolishCtx } from './polish';

/**
 * Last step of the Fatal generator, after the annealing and the polish: a local search that also changes TWO cards at
 * once. Chemistry 33 ties cards together (a better striker may need another league next to him), so a squad can be the
 * best for every single swap and still lose to a swap of two cards — the packs found such squads. Here:
 *   1. every single swap (all the cards that keep the rules in that slot), every pair of swaps (the best cards of
 *      each slot) and every exchange of places between two cards of the squad is scored with the search score (fast: the search rivals in Sim, exact in My Club);
 *   2. the best few are measured with `verify` (Sim: the 600 final rivals, the number the app shows), and the best one
 *      that beats the current squad there is kept;
 *   3. repeat until nothing beats it. Cards beaten in everything they use by another option are still removed.
 */
export interface FinalPolishCtx extends PolishCtx {
  /** The score shown to the user (Sim: wins on the final rivals; My Club: the exact My Club score). Higher is better. */
  verify: (squad: readonly Player[]) => number;
  /**
   * Re-optimizes the given slots together (the others fixed) and returns the best squad found, or null: used to try
   * changes of 3, 4 and 5 cards at once (large-neighbourhood search), which single and pair swaps cannot reach.
   */
  lns?: (squad: readonly Player[], slots: readonly number[]) => Player[] | null;
  /** Seed of the slot sets the large-neighbourhood search tries (deterministic). */
  seed?: number;
}

/** Cards per slot tried in pairs (best slot value first). */
export const PAIR_CANDIDATES = 40;
/** Cards per slot looked at for single swaps (most break chemistry 33 when swapped alone). */
const SINGLE_SCAN = 1500;
/** Moves measured with `verify` per round (the best by search score). */
const VERIFY_TOP = 120;
/** Single swaps this close to the squad's search score are always measured (about two standard errors of the search). */
const SINGLE_MARGIN = 0.03;
const MAX_CLOSE_SINGLES = 400;
const ROUNDS = 6;
/** A move must beat the current squad by more than this on `verify` (avoids churn on rounding noise). */
const MIN_GAIN = 1e-9;
/** Large-neighbourhood search: sizes of the slot sets re-optimized together, sets per size and rounds. */
const LNS_SIZES = [3, 4, 5];
const LNS_SETS_PER_SIZE = 6;
const LNS_ROUNDS = 2;

interface Move { trial: Player[]; search: number }

const iconCount = (squad: readonly Player[]) => squad.filter(isIcon).length;

/** The squad with cards `ca` / `cb` in slots a / b, or null if that breaks a rule (repeated player, icons, chemistry). */
function pairSwap(ctx: FinalPolishCtx, squad: readonly Player[], a: number, ca: Player, b: number, cb: Player): Player[] | null {
  if (ca.baseId === cb.baseId) return null;
  for (let j = 0; j < squad.length; j++) {
    if (j === a || j === b) continue;
    if (squad[j].baseId === ca.baseId || squad[j].baseId === cb.baseId) return null;
  }
  const trial = squad.map((p, j) => (j === a ? ca : j === b ? cb : p));
  const icons = iconCount(trial);
  if (icons > ctx.maxIcons && icons > iconCount(squad)) return null;
  if (ctx.needChem33 && computeChemistry(ctx.slots, trial).total !== MAX_TEAM_CHEM) return null;
  return trial;
}

/** Every single swap that keeps the rules (up to SINGLE_SCAN cards per slot), with its search score. */
function singleMoves(ctx: FinalPolishCtx, squad: readonly Player[]): Move[] {
  const out: Move[] = [];
  squad.forEach((cur, i) => {
    if (ctx.lockedIds.has(cur.id)) return;
    const taken = new Set(squad.filter((_, j) => j !== i).map((p) => p.baseId));
    let scanned = 0;
    for (const c of ctx.cands[i]) {
      if (scanned === SINGLE_SCAN) break;
      if (taken.has(c.baseId) || c.id === cur.id) continue;
      scanned += 1;
      const trial = swapIn(ctx, squad, i, c);
      if (trial) out.push({ trial, search: ctx.score(trial) });
    }
  });
  return out;
}

/** The current card of slot i plus its best PAIR_CANDIDATES alternatives that are not another card of the squad. */
function pairCands(ctx: FinalPolishCtx, squad: readonly Player[], i: number, free: ReadonlySet<number>): Player[] {
  const taken = new Set(squad.filter((_, j) => !free.has(j)).map((p) => p.baseId));
  const out: Player[] = [squad[i]];
  for (const c of ctx.cands[i]) {
    if (out.length > PAIR_CANDIDATES) break;
    if (c.id === squad[i].id || taken.has(c.baseId) || !canPlay(c, ctx.slots[i])) continue;
    out.push(c);
  }
  return out;
}

/** Two cards of the squad trading places (the same eleven, other duels: Sim slots play different stats). */
function placeSwap(ctx: FinalPolishCtx, squad: readonly Player[], a: number, b: number): Player[] | null {
  if (!canPlay(squad[a], ctx.slots[b]) || !canPlay(squad[b], ctx.slots[a])) return null;
  const trial = squad.map((p, j) => (j === a ? squad[b] : j === b ? squad[a] : p));
  if (ctx.needChem33 && computeChemistry(ctx.slots, trial).total !== MAX_TEAM_CHEM) return null;
  return trial;
}

/** Every swap of two cards among the best candidates of both slots that keeps the rules, with its search score. */
function pairMoves(ctx: FinalPolishCtx, squad: readonly Player[]): Move[] {
  const out: Move[] = [];
  for (let a = 0; a < squad.length; a++) {
    for (let b = a + 1; b < squad.length; b++) {
      if (ctx.lockedIds.has(squad[a].id) || ctx.lockedIds.has(squad[b].id)) continue;
      const trial = placeSwap(ctx, squad, a, b);
      if (trial) out.push({ trial, search: ctx.score(trial) });
    }
  }
  for (let a = 0; a < squad.length; a++) {
    if (ctx.lockedIds.has(squad[a].id)) continue;
    for (let b = a + 1; b < squad.length; b++) {
      if (ctx.lockedIds.has(squad[b].id)) continue;
      const free = new Set([a, b]);
      const listA = pairCands(ctx, squad, a, free);
      const listB = pairCands(ctx, squad, b, free);
      for (const ca of listA) {
        for (const cb of listB) {
          if (ca.id === squad[a].id || cb.id === squad[b].id) continue; // singles are scored apart
          const trial = pairSwap(ctx, squad, a, ca, b, cb);
          if (trial) out.push({ trial, search: ctx.score(trial) });
        }
      }
    }
  }
  return out;
}

/**
 * The moves worth measuring: the VERIFY_TOP best by search score, plus every single swap whose search score is within
 * SINGLE_MARGIN of the squad's (the search score is noisy, and the card-swap list must never show a better single card).
 */
function movesToVerify(ctx: FinalPolishCtx, squad: readonly Player[]): Move[] {
  const baseSearch = ctx.score(squad);
  const singles = singleMoves(ctx, squad);
  const ranked = [...singles, ...pairMoves(ctx, squad)].sort((x, y) => y.search - x.search);
  const top = ranked.slice(0, VERIFY_TOP);
  const chosen = new Set(top);
  const close = singles.filter((m) => !chosen.has(m) && m.search >= baseSearch - SINGLE_MARGIN)
    .sort((x, y) => y.search - x.search).slice(0, MAX_CLOSE_SINGLES);
  return [...top, ...close];
}

/** The best move of one round that beats `base` on `verify`, or null. */
function bestVerified(ctx: FinalPolishCtx, squad: readonly Player[], base: number): { squad: Player[]; verified: number } | null {
  const moves = movesToVerify(ctx, squad);
  let best: { squad: Player[]; verified: number } | null = null;
  for (const m of moves) {
    const v = ctx.verify(m.trial);
    if (v > base + MIN_GAIN && (!best || v > best.verified)) best = { squad: m.trial, verified: v };
  }
  return best;
}

/** Sets of 3, 4 and 5 unlocked slots for the large-neighbourhood search (deterministic samples). */
export function lnsSlotSets(squad: readonly Player[], locked: ReadonlySet<string>, seed: number): number[][] {
  const free = squad.map((p, i) => (locked.has(p.id) ? -1 : i)).filter((i) => i >= 0);
  const rng = makeRng(seed);
  const sets: number[][] = [];
  const seen = new Set<string>();
  for (const size of LNS_SIZES) {
    if (free.length < size) continue;
    for (let tries = 0, made = 0; made < LNS_SETS_PER_SIZE && tries < LNS_SETS_PER_SIZE * 8; tries++) {
      const pick = new Set<number>();
      while (pick.size < size) pick.add(free[Math.floor(rng() * free.length)]);
      const key = [...pick].sort((a, b) => a - b).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      sets.push(key.split(',').map(Number));
      made += 1;
    }
  }
  return sets;
}

/** Single and pair swaps until none beats the squad on `verify` (dominated cards are still swapped out). */
function swapRounds(ctx: FinalPolishCtx, start: Player[], startBase: number): { squad: Player[]; base: number } {
  let squad = start;
  let base = startBase;
  for (let round = 0; round < ROUNDS; round++) {
    const next = bestVerified(ctx, squad, base);
    if (!next) break;
    const clean = removeDominated(ctx, next.squad);
    squad = clean;
    base = clean.some((p, i) => p.id !== next.squad[i].id) ? ctx.verify(clean) : next.verified;
  }
  return { squad, base };
}

/** The best re-optimization of 3–5 slots that beats `base` on `verify`, or null. */
function bestLns(ctx: FinalPolishCtx, squad: readonly Player[], base: number, round: number): { squad: Player[]; verified: number } | null {
  if (!ctx.lns) return null;
  let best: { squad: Player[]; verified: number } | null = null;
  for (const set of lnsSlotSets(squad, ctx.lockedIds, (ctx.seed ?? 27) + 7_919 * round)) {
    const trial = ctx.lns(squad, set);
    if (!trial || trial.every((p, i) => p.id === squad[i].id)) continue;
    const v = ctx.verify(trial);
    if (v > base + MIN_GAIN && (!best || v > best.verified)) best = { squad: trial, verified: v };
  }
  return best;
}

/**
 * Single and pair swaps judged on `verify` until none beats the squad, then changes of 3, 4 and 5 cards at once (when
 * `lns` is given); after any such change the swaps run again. Dominated cards are still swapped out.
 */
export function finalPolish(ctx: FinalPolishCtx, start: readonly Player[]): Player[] {
  let { squad, base } = swapRounds(ctx, [...start], ctx.verify(start));
  for (let round = 0; round < LNS_ROUNDS; round++) {
    const next = bestLns(ctx, squad, base, round);
    if (!next) break;
    ({ squad, base } = swapRounds(ctx, removeDominated(ctx, next.squad), next.verified));
    base = ctx.verify(squad);
  }
  return squad;
}
