import type { EliteEvo, EvoCondition, EvoData, Player, SbcReward, StandardEvo } from '../../data/types';
import { eliteStages, evolveCard } from '../../engine/evolutions';

/** Standard and elite evolutions behind one shape for the page. */
export interface EvoEntry {
  key: string;
  kind: 'standard' | 'elite';
  name: string;
  points: number[];
  conditions: EvoCondition[];
  rewards: SbcReward[];
  fullChem: boolean;
  standard: StandardEvo | null;
  elite: EliteEvo | null;
}

export function evoEntries(data: EvoData): EvoEntry[] {
  const standard = data.standard.map((e): EvoEntry => ({
    key: `s${e.id}`, kind: 'standard', name: e.name, points: e.points, conditions: e.conditions, rewards: e.rewards,
    fullChem: e.fullChem, standard: e, elite: null,
  }));
  const elite = data.elite.map((e): EvoEntry => ({
    key: `e${e.id}`, kind: 'elite', name: e.name, points: e.points, conditions: e.conditions, rewards: e.rewards,
    fullChem: false, standard: null, elite: e,
  }));
  return [...standard, ...elite];
}

/** The card after `level` levels: computed for standard evos, the real stage card for elite ones. */
export function cardAtLevel(entry: EvoEntry, base: Player, level: number, byId: ReadonlyMap<string, Player>): Player {
  if (entry.standard) return evolveCard(base, entry.standard, level);
  const stages = entry.elite ? eliteStages(entry.elite, byId) : [];
  return stages[level] ?? base;
}

/** How many evolved cards the page shows at the top. */
export const TOP_EVOLVED = 5;

/** A card before the evolution and after its last level. */
export interface EvolvedPair { base: Player; evolved: Player }

/** ATA + CON + DEF: what the evo ranking uses (the in-game duel stats). */
export const statTotal = (p: Player): number => p.att + p.ctl + p.def;

/** What "most OP" means: all three duel stats together, just one of them, or the best two ("OP Focus"). */
export type EvoMetric = 'general' | 'att' | 'ctl' | 'def' | 'op';
export const EVO_METRICS: readonly { key: EvoMetric; label: string; short: string }[] = [
  { key: 'general', label: 'General', short: 'ATA + CON + DEF' },
  { key: 'att', label: 'Ataque', short: 'ATA' },
  { key: 'ctl', label: 'Control', short: 'CON' },
  { key: 'def', label: 'Defensa', short: 'DEF' },
  { key: 'op', label: 'OP Focus', short: 'la mejor suma de 2 stats' },
];

type DuelStat = 'att' | 'ctl' | 'def';
const DUEL_LABEL: Readonly<Record<DuelStat, string>> = { att: 'ATA', ctl: 'CON', def: 'DEF' };
const DUEL_PAIRS: readonly (readonly [DuelStat, DuelStat])[] = [['att', 'ctl'], ['att', 'def'], ['ctl', 'def']];

/** OP Focus: the two duel stats that add up the most for this card (the pair is chosen per card). */
export interface BestPair { stats: readonly [DuelStat, DuelStat]; sum: number; label: string }
export function bestPair(p: Player): BestPair {
  let best: BestPair | null = null;
  for (const stats of DUEL_PAIRS) {
    const sum = p[stats[0]] + p[stats[1]];
    if (!best || sum > best.sum) best = { stats, sum, label: `${DUEL_LABEL[stats[0]]}+${DUEL_LABEL[stats[1]]}` };
  }
  return best as BestPair;
}

/** The value a metric ranks by. */
export function metricValue(p: Player, metric: EvoMetric): number {
  if (metric === 'general') return statTotal(p);
  return metric === 'op' ? bestPair(p).sum : p[metric];
}

/**
 * The `count` most OP cards this evo can give: every eligible card at the last level, by the metric (default: ATA + CON +
 * DEF), then by ATA + CON + DEF, then rating.
 */
export function topEvolved(
  entry: EvoEntry, eligible: readonly Player[], byId: ReadonlyMap<string, Player>, count = TOP_EVOLVED, metric: EvoMetric = 'general',
): EvolvedPair[] {
  const level = entry.points.length;
  return eligible
    .map((base) => ({ base, evolved: cardAtLevel(entry, base, level, byId) }))
    .sort((a, b) => metricValue(b.evolved, metric) - metricValue(a.evolved, metric)
      || statTotal(b.evolved) - statTotal(a.evolved) || b.evolved.rating - a.evolved.rating)
    .slice(0, count);
}

/** The card picked in the table first, then the rest of the top without repeating it. */
export function withPicked(top: readonly EvolvedPair[], picked: EvolvedPair | null, count = TOP_EVOLVED): readonly EvolvedPair[] {
  if (!picked) return top;
  return [picked, ...top.filter((t) => t.base.id !== picked.base.id)].slice(0, count);
}

export interface StatRow { key: string; label: string; before: number; after: number }

type NumericStat = 'rating' | 'PAC' | 'SHO' | 'PAS' | 'DRI' | 'DEF' | 'PHY' | 'att' | 'ctl' | 'def';
const ROWS: readonly [NumericStat, string][] = [
  ['rating', 'Media'], ['PAC', 'PAC'], ['SHO', 'SHO'], ['PAS', 'PAS'], ['DRI', 'DRI'], ['DEF', 'DEF'], ['PHY', 'PHY'],
  ['att', 'Ataque'], ['ctl', 'Control'], ['def', 'Defensa'],
];

export function statRows(before: Player, after: Player): StatRow[] {
  return ROWS.map(([key, label]) => ({ key, label, before: before[key], after: after[key] }));
}
