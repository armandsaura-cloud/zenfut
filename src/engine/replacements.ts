import type { Player } from '../data/types';
import { canPlay, computeChemistry, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { toFatalCards, type Bonus } from './fatal';

/** A card that can fill an empty slot keeping chemistry 33, with its effective duel values in that slot. */
export interface Replacement {
  card: Player;
  /** Effective ATA / CON / DEF as they play on the pitch (base + bonuses + team bonuses + chemistry). */
  att: number;
  ctl: number;
  def: number;
  /** The highest of the three, and their sum (the sort keys). */
  max: number;
  sum: number;
}

/** Order of the replacement list: highest single stat, then the sum of the three, then rating, then name. */
export function compareReplacements(a: Replacement, b: Replacement): number {
  return b.max - a.max || b.sum - a.sum || b.card.rating - a.card.rating || a.card.name.localeCompare(b.card.name, 'es')
    || a.card.id.localeCompare(b.card.id);
}

/**
 * Every card of `pool` that can fill the one empty slot of `squad` (null entry) with team chemistry 33: it plays the
 * slot, is not another card of a real player already in the squad, respects the icon limit, and is evaluated with the
 * full eleven (chemistry and the week's bonuses), sorted by compareReplacements. `excluded` = cards the user does not own
 * (the removed card itself is NOT excluded here: it stays in the list, marked as the current one, unless it is missing).
 */
export function replacementCandidates(
  pool: readonly Player[], slots: readonly string[], squad: readonly (Player | null)[], slot: number,
  bonuses: readonly Bonus[], maxIcons = Number.POSITIVE_INFINITY, excluded: ReadonlySet<string> = new Set(),
): Replacement[] {
  const others = squad.filter((p, i): p is Player => p !== null && i !== slot);
  const usedBase = new Set(others.map((p) => p.baseId));
  const iconRoom = others.filter(isIcon).length < maxIcons;
  const out: Replacement[] = [];
  for (const card of pool) {
    if (excluded.has(card.id) || !canPlay(card, slots[slot]) || usedBase.has(card.baseId) || (isIcon(card) && !iconRoom)) continue;
    const trial = squad.map((p, i) => (i === slot ? card : p)) as Player[];
    if (computeChemistry(slots, trial).total !== MAX_TEAM_CHEM) continue;
    const { att, ctl, def } = toFatalCards(slots, trial, bonuses)[slot];
    out.push({ card, att, ctl, def, max: Math.max(att, ctl, def), sum: att + ctl + def });
  }
  return out.sort(compareReplacements);
}

/**
 * What each replacement does to the whole team, on the measure the app shows for the squad: Sim = change of the win
 * rate on the final rivals (percentage points / 100); My Club = change of the My Club score (peak stats, then duel-11
 * and global stats). 0 for the current card. `score` is the shown score of a complete squad (higher is better).
 */
export function teamImpact(
  squad: readonly Player[], slot: number, options: readonly Player[], measure: (squad: readonly Player[]) => number,
): Map<string, number> {
  const base = measure(squad);
  const out = new Map<string, number>();
  for (const card of options) {
    out.set(card.id, card.id === squad[slot].id ? 0 : measure(squad.map((p, i) => (i === slot ? card : p))) - base);
  }
  return out;
}
