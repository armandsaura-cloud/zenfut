import type { Player } from '../data/types';
import { canPlay, computeChemistry, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { boostFor, DUEL_TYPES, simRoles, toFatalCards, type Bonus, type DuelType, type FatalCard, type FatalMode } from './fatal';

/**
 * Final touches of the Fatal generator, after the annealing search:
 *   hillClimb       try the best alternatives of every slot and keep any swap that scores higher (repeat until none);
 *   removeDominated never leave a card when another one that keeps every rule is at least as good in every stat that
 *                   card uses (and in its total), and better in one: Sim = the duels its slot plays, My Club = all three.
 * The card-swap helper ranks the same alternatives with the same score, so it never offers a better card than the one
 * the generator kept.
 */
export interface PolishCtx {
  slots: readonly string[];
  mode: FatalMode;
  bonuses: readonly Bonus[];
  /** Per slot: the cards that can play it, best slot value first. */
  cands: readonly (readonly Player[])[];
  /** Slot value used to sort `cands` (higher first). */
  value: (p: Player, slot: number) => number;
  /** Cards that never leave the squad (the user's locks). */
  lockedIds: ReadonlySet<string>;
  /** Without locks every squad keeps chemistry 33. */
  needChem33: boolean;
  maxIcons: number;
  /** The optimizer score of a squad (higher is better). */
  score: (squad: readonly Player[]) => number;
}

/** Alternatives tried per slot by the hill climb and offered (ranked) by the card-swap helper. */
export const SLOT_ALTERNATIVES = 24;
/** Cards looked at per slot to find those alternatives (most break chemistry 33 when swapped alone). */
const ALTERNATIVE_SCAN = 800;
const CLIMB_PASSES = 8;
const DOMINANCE_ROUNDS = 22;
const POLISH_ROUNDS = 6;

const iconCount = (squad: readonly Player[]) => squad.filter(isIcon).length;

/** The squad with card `c` in slot `i`, or null if that breaks a rule (repeated player, icons, chemistry 33). */
export function swapIn(ctx: PolishCtx, squad: readonly Player[], i: number, c: Player): Player[] | null {
  if (c.id === squad[i].id || squad.some((p, j) => j !== i && p.baseId === c.baseId)) return null;
  const trial = squad.map((p, j) => (j === i ? c : p));
  const icons = iconCount(trial);
  if (icons > ctx.maxIcons && icons > iconCount(squad)) return null;
  if (ctx.needChem33 && computeChemistry(ctx.slots, trial).total !== MAX_TEAM_CHEM) return null;
  return trial;
}

/** Up to `n` squads with another card in slot `i` that keep every rule, best slot value first. */
export function slotAlternatives(ctx: PolishCtx, squad: readonly Player[], i: number, n = SLOT_ALTERNATIVES): Player[][] {
  const out: Player[][] = [];
  const taken = new Set(squad.filter((_, j) => j !== i).map((p) => p.baseId));
  let scanned = 0;
  for (const c of ctx.cands[i]) {
    if (out.length === n || scanned === ALTERNATIVE_SCAN) break;
    if (taken.has(c.baseId) || c.id === squad[i].id) continue; // not a candidate: does not count toward the scan
    scanned += 1;
    const trial = swapIn(ctx, squad, i, c);
    if (trial) out.push(trial);
  }
  return out;
}

/**
 * The alternatives of slot `i` that no other option (another alternative or the card already there) beats in everything
 * it uses: a card worse in every stat than another option is never picked, even if the simulation happens to score it a
 * little higher (otherwise the climb and removeDominated would undo each other).
 */
function undominatedAlternatives(ctx: PolishCtx, squad: readonly Player[], i: number): Player[][] {
  const trials = slotAlternatives(ctx, squad, i);
  const cards = trials.map((t) => toFatalCards(ctx.slots, t, ctx.bonuses));
  const options = [...cards, toFatalCards(ctx.slots, squad, ctx.bonuses)];
  return trials.filter((_, a) => !options.some((other, b) => b !== a && dominanceGain(ctx.mode, ctx.slots, cards[a], other) !== null));
}

/**
 * True when the card a swap takes out of slot `i` would beat, in everything it uses, a card the trial keeps in another
 * slot it can play: taking that swap would leave a dominated card (removeDominated would then undo it, and the climb and
 * the dominance step would go round in circles).
 */
export function freesDominator(ctx: PolishCtx, trial: readonly Player[], i: number, removed: Player): boolean {
  let cards: FatalCard[] | null = null;
  for (let j = 0; j < trial.length; j++) {
    if (j === i || ctx.lockedIds.has(trial[j].id) || !canPlay(removed, ctx.slots[j])) continue;
    const back = swapIn(ctx, trial, j, removed);
    if (!back) continue;
    cards ??= toFatalCards(ctx.slots, trial, ctx.bonuses);
    if (dominanceGain(ctx.mode, ctx.slots, cards, toFatalCards(ctx.slots, back, ctx.bonuses)) !== null) return true;
  }
  return false;
}

/** Best single-card swaps until no (undominated) swap among each slot's alternatives scores higher. */
export function hillClimb(ctx: PolishCtx, start: readonly Player[], startScore = ctx.score(start)): { squad: Player[]; score: number } {
  let squad = [...start];
  let score = startScore;
  for (let pass = 0; pass < CLIMB_PASSES; pass++) {
    let improved = false;
    for (let i = 0; i < squad.length; i++) {
      if (ctx.lockedIds.has(squad[i].id)) continue;
      const removed = squad[i];
      for (const trial of undominatedAlternatives(ctx, squad, i)) {
        const s = ctx.score(trial);
        if (s > score && !freesDominator(ctx, trial, i, removed)) {
          squad = trial;
          score = s;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return { squad, score };
}

/** The stats a card uses: Sim = the duels its slot can be drawn for; My Club = all three (any card plays any duel). */
const usedStats = (mode: FatalMode, slot: string): readonly DuelType[] => (mode === 'sim' ? simRoles(slot) : DUEL_TYPES);

/**
 * How much better `after` is than `before`, card by card (used stats + total, and the duel-11 sum in My Club), or
 * null when any card gets worse in any of them or nothing improves.
 */
export function dominanceGain(mode: FatalMode, slots: readonly string[], before: readonly FatalCard[], after: readonly FatalCard[]): number | null {
  let gain = 0;
  for (let j = 0; j < before.length; j++) {
    const diffs = usedStats(mode, slots[j]).map((t) => after[j][t] - before[j][t]);
    diffs.push(after[j].total - before[j].total);
    if (mode === 'myclub') diffs.push(after[j].finalSum - before[j].finalSum);
    if (diffs.some((d) => d < 0)) return null;
    gain += diffs.reduce((a, b) => a + b, 0);
  }
  return gain > 0 ? gain : null;
}

/** Cheap pre-check on the card alone (its own stats with its per-card bonuses): could `c` replace `old` without loss? */
function couldDominate(ctx: PolishCtx, slot: string, old: Player, c: Player): boolean {
  const bo = boostFor(old, ctx.bonuses);
  const bc = boostFor(c, ctx.bonuses);
  if (c.att + c.ctl + c.def < old.att + old.ctl + old.def) return false;
  return usedStats(ctx.mode, slot).every((t) => c[t] + bc[t] >= old[t] + bo[t]);
}

/** Swap out, one at a time (largest gain first), every card that another card beats or equals in all it uses. */
export function removeDominated(ctx: PolishCtx, start: readonly Player[]): Player[] {
  let squad = [...start];
  for (let round = 0; round < DOMINANCE_ROUNDS; round++) {
    const before = toFatalCards(ctx.slots, squad, ctx.bonuses);
    let best: { trial: Player[]; gain: number } | null = null;
    for (let i = 0; i < squad.length; i++) {
      const old = squad[i];
      if (ctx.lockedIds.has(old.id)) continue;
      const floor = ctx.value(old, i);
      // A card that is at least as good in everything it uses has at least the same slot value: stop below it.
      for (const c of ctx.cands[i]) {
        if (ctx.value(c, i) < floor) break;
        if (!couldDominate(ctx, ctx.slots[i], old, c)) continue;
        const trial = swapIn(ctx, squad, i, c);
        if (!trial) continue;
        const gain = dominanceGain(ctx.mode, ctx.slots, before, toFatalCards(ctx.slots, trial, ctx.bonuses));
        if (gain !== null && (!best || gain > best.gain)) best = { trial, gain };
      }
    }
    if (!best) break;
    squad = best.trial;
  }
  return squad;
}

/** Hill climb, then drop dominated cards; again while that changes the squad. Returns the final squad and its score. */
export function polish(ctx: PolishCtx, start: readonly Player[], startScore: number): { squad: Player[]; score: number } {
  let squad = [...start];
  let score = startScore;
  for (let round = 0; round < POLISH_ROUNDS; round++) {
    const climbed = hillClimb(ctx, squad, score);
    const clean = removeDominated(ctx, climbed.squad);
    const changed = clean.some((p, i) => p.id !== climbed.squad[i].id);
    squad = clean;
    score = changed ? ctx.score(clean) : climbed.score;
    if (!changed) break;
  }
  return { squad, score };
}
