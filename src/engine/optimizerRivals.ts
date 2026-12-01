import type { Formation, Player } from '../data/types';
import { canPlay, isIcon } from './chemistry';
import {
  boostFor, fitnessScore, isTeamBonus, makeRng, myClubScore, rivalCard, simRoles, simStatWeights, squadStrength, toFatalCards, winStats,
  type Bonus, type FatalCard, type FatalMode, type StatBoost, type WinStats,
} from './fatal';
import type { GeneratorInput } from './optimizerTypes';

/** Rivals and scoring of the squad generator: slot values, rival squads, the search score and the shown win rate. */

const SEARCH_OPPONENTS = 80;
export const FINAL_OPPONENTS = 2000;
export const DEFAULT_SEED = 27;
/** Fatal Sim is random: each rival is played this many times while searching (6 at the final check). */
const SEARCH_SIM_REPEATS = 6;
/** Opponents pick at random among the best cards allowed by the OVR cap (variety, but strong and competitive). */
const OPP_TOP_PER_SLOT = 15;
/**
 * The generator's rivals alternate between those and near-optimal ones (best 4 per slot): against typical rivals alone a
 * good squad already wins almost every match, and then better cards change nothing in the score.
 */
const ELITE_TOP_PER_SLOT = 4;
const GENERATOR_RIVAL_TOPS: readonly number[] = [OPP_TOP_PER_SLOT, ELITE_TOP_PER_SLOT];

/** Per slot, the stat weights of its card in Fatal Sim (simStatWeights); null in My Club (any card plays any duel). */
export type SlotWeight = StatBoost | null;
export const slotWeights = (slots: readonly string[], mode: FatalMode): SlotWeight[] =>
  (mode === 'sim' ? simStatWeights(slots) : slots.map(() => null));

/**
 * Heuristic value of a card in a slot (candidate order, seeds, moves, rivals). Sim: the stats the slot plays, weighted
 * by how often (a full-back counts control and defence), plus a little of the total; My Club: the best stat plus a
 * little of the total.
 */
export function slotValue(p: Player, w: SlotWeight, bonuses: readonly Bonus[]): number {
  const b = boostFor(p, bonuses);
  const att = p.att + b.att;
  const ctl = p.ctl + b.ctl;
  const def = p.def + b.def;
  const total = p.att + p.ctl + p.def;
  if (w) return (w.att * att + w.ctl * ctl + w.def * def) / (w.att + w.ctl + w.def) + total / 1000;
  return Math.max(att, ctl, def) + total / 300;
}

/** Pool cache key of a slot weight: only the ratio between the stats changes the order. */
function weightKey(w: SlotWeight): string {
  if (!w) return '';
  const t = w.att + w.ctl + w.def;
  return `${(w.att / t).toFixed(2)},${(w.ctl / t).toFixed(2)},${(w.def / t).toFixed(2)}`;
}

/** Score of a squad. Sim: win rate, then margin, then strength (fatal.fitnessScore), against these rivals. My Club: peak stats, then global stats (fatal.myClubScore), no rivals needed. */
export function squadScore(
  mode: FatalMode, slots: readonly string[], squad: readonly Player[], bonuses: readonly Bonus[], opponents: FatalCard[][], seed: number,
): number {
  const cards = toFatalCards(slots, squad, bonuses);
  if (mode === 'myclub') return myClubScore(cards); // no match simulation: peak stats, then global stats
  return fitnessScore(winStats(mode, cards, opponents, seed, SEARCH_SIM_REPEATS), squadStrength(mode, slots, cards));
}

/**
 * Opponent squads using only cards with OVR <= maxOvr (99 = any card); full chemistry assumed (+2). The rivals play the
 * same plantilla, so they get the same week bonuses: each card its matching per-card boost, plus the positive squad
 * boosts (assumed met, like the user's optimised squad). Without bonuses this is the plain rival squad.
 */
export function sampleOpponents(
  players: readonly Player[], formations: readonly Formation[], maxOvr: number, count: number, seed: number,
  bonuses: readonly Bonus[] = [], mode: FatalMode = 'myclub', maxIcons = Number.POSITIVE_INFINITY,
  tops: readonly number[] = [OPP_TOP_PER_SLOT],
): FatalCard[][] {
  const elementBonuses = bonuses.filter((b) => !isTeamBonus(b));
  const teamFloor = bonuses.filter(isTeamBonus).filter((b) => b.att + b.ctl + b.def > 0)
    .reduce((o, b) => ({ att: o.att + b.att, ctl: o.ctl + b.ctl, def: o.def + b.def }), { att: 0, ctl: 0, def: 0 });
  const rng = makeRng(seed);
  const allowed = players.filter((p) => p.rating <= maxOvr);
  const playable = new Map<string, Player[]>();
  const pools = new Map<string, Player[]>();
  const weights = new Map(formations.map((f) => [f.name, slotWeights(f.slots, mode)]));
  // The rival picks the strongest cards for the slot the same way the user does (value with the week bonuses), so it
  // also benefits from the bonuses — otherwise an optimised, bonus-matched user squad would beat random rivals ~always.
  const poolFor = (slot: string, w: SlotWeight) => {
    const key = `${slot}|${weightKey(w)}`;
    let pool = pools.get(key);
    if (!pool) {
      let cards = playable.get(slot);
      if (!cards) {
        cards = allowed.filter((p) => canPlay(p, slot));
        playable.set(slot, cards);
      }
      pool = [...cards].sort((a, b) => slotValue(b, w, elementBonuses) - slotValue(a, w, elementBonuses));
      pools.set(key, pool);
    }
    return pool;
  };
  const out: FatalCard[][] = [];
  for (let n = 0; n < count; n++) {
    const f = formations[Math.floor(rng() * formations.length)];
    const fw = weights.get(f.name) ?? slotWeights(f.slots, mode);
    const topSize = tops[n % tops.length];
    const used = new Set<number>();
    let icons = 0;
    const cards = f.slots.map((slot, i) => {
      // Early exit: the pools hold thousands of cards and only the first few unused ones are needed.
      const top: Player[] = [];
      for (const p of poolFor(slot, fw[i])) {
        if (used.has(p.baseId) || (icons >= maxIcons && isIcon(p))) continue;
        top.push(p);
        if (top.length === topSize) break;
      }
      if (!top.length) throw new Error(`no opponent card for ${slot} with OVR <= ${maxOvr}`);
      const p = top[Math.floor(rng() * top.length)];
      used.add(p.baseId);
      if (isIcon(p)) icons += 1;
      return rivalCard(p, simRoles(slot), elementBonuses, teamFloor);
    });
    out.push(cards);
  }
  return out;
}

/** The rivals the generator searches against for this input (same seed): the card-swap helper ranks with them too. */
export function generatorRivals(players: readonly Player[], formations: readonly Formation[], input: GeneratorInput): FatalCard[][] {
  return sampleOpponents(
    players, formations, input.opponentMaxOvr, SEARCH_OPPONENTS, input.seed ?? DEFAULT_SEED, input.bonuses, input.mode,
    input.maxIcons, GENERATOR_RIVAL_TOPS,
  );
}

/** Seed offset and repeats of the shown win rate (the final rivals): the generator, its polish and the packs all use them. */
export const SHOWN_SEED_OFFSET = 7;
export const SHOWN_SIM_REPEATS = 3;

/** The win rate the app shows for a squad: FINAL_OPPONENTS rivals, SHOWN_SIM_REPEATS repeats, seed + 7. */
export function shownStats(
  mode: FatalMode, slots: readonly string[], squad: readonly Player[], bonuses: readonly Bonus[], finalOpp: FatalCard[][], seed: number,
): WinStats {
  return winStats(mode, toFatalCards(slots, squad, bonuses), finalOpp, seed + SHOWN_SEED_OFFSET, SHOWN_SIM_REPEATS);
}

/**
 * The score the user sees, used to decide between squads at the end: Sim = wins, margin, strength on the final rivals;
 * My Club = the exact My Club score. The icon limit and (with locks) chemistry come first, as in the search.
 */
export function shownScore(
  mode: FatalMode, slots: readonly string[], squad: readonly Player[], bonuses: readonly Bonus[], finalOpp: FatalCard[][], seed: number,
): number {
  const cards = toFatalCards(slots, squad, bonuses);
  if (mode === 'myclub') return myClubScore(cards);
  return fitnessScore(shownStats(mode, slots, squad, bonuses, finalOpp, seed), squadStrength(mode, slots, cards));
}

/** The final rivals of a run (the ones the shown win rate is measured on). */
export function finalRivals(players: readonly Player[], formations: readonly Formation[], input: GeneratorInput): FatalCard[][] {
  return sampleOpponents(
    players, formations, input.opponentMaxOvr, FINAL_OPPONENTS, (input.seed ?? DEFAULT_SEED) + 1, input.bonuses, input.mode,
    input.maxIcons, GENERATOR_RIVAL_TOPS,
  );
}
