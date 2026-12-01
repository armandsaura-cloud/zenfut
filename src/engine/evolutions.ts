import type { EliteEvo, EvoRequirement, Player, StandardEvo } from '../data/types';
import { isSpecialCard } from './sbcConditions';
import { BRAND } from '../brand';

/**
 * Evolutions, ported from the game (DATA_SPEC.md §6):
 *   eligibility [f6/z.f parses the requirements, f6/z.c applies them]
 *     - rating / stat ranges are inclusive; any stat requirement excludes goalkeepers (unless a position requirement asks for GK itself)
 *     - position = the card's MAIN position only (or a group: defenders / midfielders / attackers)
 *     - color = exact rarity or a group [f6/z.a]; nation / league / club = id
 *     - never listed: LTM cards, evo stage cards (packable −5), unfinished evos (−6), some special types [j5/W.s]
 *   upgrades [M5/i.i, h5/H0]: level L adds the sum of the first L rows [a,b,c,d]: +a OVR and the 6 FC stats,
 *     +b Attack, +c Control, +d Defense, capped at 99; with fullChem the final level gets chemistry "self3".
 */
export const MAX_STAT = 99;
export const MAX_LEVEL = 3;
export const EVO_COLOR = 'evo';
/** Special chemistry string the game gives the final level of a fullChem evo [h5/H0 → Player.k1]. */
export const FULL_CHEM = 'self3';

const POSITION_GROUPS: Readonly<Record<string, readonly string[]>> = {
  defenders: ['LB', 'RB', 'CB'],
  midfielders: ['CM', 'CDM', 'CAM', 'LM', 'RM'],
  attackers: ['LW', 'RW', 'ST'],
};
const COLOR_GROUPS: Readonly<Record<string, (p: Player) => boolean>> = {
  all_gold: (p) => p.color === 'gold' || p.color === 'rare_gold',
  all_silver: (p) => p.color === 'silver' || p.color === 'rare_silver',
  all_bronze: (p) => p.color === 'bronze' || p.color === 'rare_bronze',
  all_special: isSpecialCard,
  all_ucl: (p) => p.color === 'ucl' || p.color === 'ucl_rare',
};
/** The game shows a "rare_silver" requirement just as "Silver" (Silver Goalie #1): it accepts normal and rare silver cards. */
const COLOR_ALIASES: Readonly<Record<string, string>> = { rare_silver: 'all_silver' };
type StatField = 'PAC' | 'SHO' | 'PAS' | 'DRI' | 'DEF' | 'PHY' | 'att' | 'ctl' | 'def';
const STAT_FIELDS: Readonly<Record<string, StatField>> = {
  PAC: 'PAC', SHO: 'SHO', PAS: 'PAS', DRI: 'DRI', DEF: 'DEF', PHY: 'PHY', attack: 'att', control: 'ctl', defense: 'def',
};
/** Card types the game never offers for evolutions [j5/W.s]. */
const NEVER_EVOLVE: ReadonlySet<string> = new Set([
  'toty', `${BRAND.gameId}_icon`, 'future_icon', 'best_xi', 'best_xi_nominee', 'meta', 'throwback', 'historic_xi', 'historic_xi_nominee', 'ltm',
]);
const EVO_STAGE_PACKABLE = -5;
const EVO_IN_PROGRESS_PACKABLE = -6;

type CardTest = (p: Player) => boolean;

/** "70-82" → [70, 82]; a single value "85" → [85, 85]. */
export function parseRange(value: string): [number, number] {
  const [lo, hi] = value.split('-').map((s) => Number.parseInt(s, 10));
  return [lo, hi === undefined || Number.isNaN(hi) ? lo : hi];
}

/** One requirement as a card test; unknown requirement types reject every card (never show a wrong card). */
export function requirementTest(req: EvoRequirement): CardTest {
  const { type, value } = req;
  if (type === 'rating' || STAT_FIELDS[type]) {
    const field = type === 'rating' ? 'rating' : STAT_FIELDS[type];
    const [lo, hi] = parseRange(value);
    return (p) => p[field] >= lo && p[field] <= hi;
  }
  if (type === 'position') {
    const group = POSITION_GROUPS[value] ?? [value];
    return (p) => group.includes(p.pos);
  }
  if (type === 'color') return COLOR_GROUPS[COLOR_ALIASES[value] ?? value] ?? ((p) => p.color === value);
  if (type === 'nation') return (p) => String(p.nationId) === value;
  if (type === 'league') return (p) => String(p.leagueId) === value;
  if (type === 'club') return (p) => String(p.clubId) === value;
  return () => false;
}

export const hasStatRequirement = (evo: StandardEvo): boolean => evo.requirements.some((r) => STAT_FIELDS[r.type] !== undefined);

/** Cards the game can never put into an evolution, whatever its requirements. */
export const canEverEvolve = (p: Player): boolean =>
  !NEVER_EVOLVE.has(p.color) && p.packable !== EVO_STAGE_PACKABLE && p.packable !== EVO_IN_PROGRESS_PACKABLE;

/** A position requirement that names goalkeepers on purpose (e.g. "Silver Goalie": position GK + a stat range). */
export const asksForKeepers = (evo: StandardEvo): boolean =>
  evo.requirements.some((r) => r.type === 'position' && (POSITION_GROUPS[r.value] ?? [r.value]).includes('GK'));

export function eligibilityTest(evo: StandardEvo): CardTest {
  const tests = evo.requirements.map(requirementTest);
  const noKeepers = hasStatRequirement(evo) && !asksForKeepers(evo);
  return (p) => canEverEvolve(p) && !(noKeepers && p.pos === 'GK') && tests.every((t) => t(p));
}

export function eligibleCards(players: readonly Player[], evo: StandardEvo): Player[] {
  const test = eligibilityTest(evo);
  return players.filter(test);
}

export interface Boost { ovr: number; att: number; ctl: number; def: number }

/** Total boost after `level` levels (0 = none). */
export function boostAt(evo: StandardEvo, level: number): Boost {
  return evo.upgrades.slice(0, level).reduce(
    (b, [ovr, att, ctl, def]) => ({ ovr: b.ovr + ovr, att: b.att + att, ctl: b.ctl + ctl, def: b.def + def }),
    { ovr: 0, att: 0, ctl: 0, def: 0 },
  );
}

const cap = (v: number) => Math.min(MAX_STAT, v);

/** The card after `level` levels of a standard evo (new object; the original card is untouched). */
export function evolveCard(p: Player, evo: StandardEvo, level: number): Player {
  if (level <= 0) return p;
  const b = boostAt(evo, level);
  return {
    ...p,
    id: `${p.id}evo${level}`,
    rating: cap(p.rating + b.ovr),
    PAC: cap(p.PAC + b.ovr), SHO: cap(p.SHO + b.ovr), PAS: cap(p.PAS + b.ovr),
    DRI: cap(p.DRI + b.ovr), DEF: cap(p.DEF + b.ovr), PHY: cap(p.PHY + b.ovr),
    att: cap(p.att + b.att), ctl: cap(p.ctl + b.ctl), def: cap(p.def + b.def),
    color: EVO_COLOR,
    cardBg: EVO_COLOR,
    specialChem: evo.fullChem && level === MAX_LEVEL ? FULL_CHEM : p.specialChem,
  };
}

/**
 * Elite evos are fixed chains of real cards: base card, then one card per level.
 * Empty when any stage card is missing (never shift levels or show a wrong base card).
 */
export function eliteStages(evo: EliteEvo, byId: ReadonlyMap<string, Player>): Player[] {
  const stages = evo.stages.map((id) => byId.get(id));
  return stages.every((p): p is Player => p !== undefined) ? stages : [];
}

export const totalPoints = (points: readonly number[]): number => points.reduce((s, n) => s + n, 0);
