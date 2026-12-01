import type { Player, SbcCondition } from '../data/types';
import { computeChemistry, isHero, isIcon } from './chemistry';
import { teamRating } from './teamRating';

/** SBC condition as stored in app/data/sbcs.json (DATA_SPEC.md §5). */
export type { SbcCondition };

export interface ConditionResult { cond: SbcCondition; value: number; ok: boolean; supported: boolean }
export interface SbcEvaluation { ok: boolean; chemistry: number; rating: number; results: ConditionResult[] }

const BASE_COLORS: ReadonlySet<string> = new Set([
  'rare_gold', 'gold', 'rare_silver', 'silver', 'rare_bronze', 'bronze', 'ucl_rare', 'ucl', 'libertadores', 'sudamericana',
]);
export const BRONZE_MAX_RATING = 64;

export const isSpecialCard = (p: Player): boolean => !BASE_COLORS.has(p.color);
const distinct = (players: readonly Player[], key: (p: Player) => string | number) => new Set(players.map(key)).size;
const DISTINCT_KEYS = {
  nations: (p: Player) => p.nationId,
  leagues: (p: Player) => p.leagueId,
  clubs: (p: Player) => p.clubId,
  colors: (p: Player) => p.color,
} as const;
export type DistinctKind = keyof typeof DISTINCT_KEYS;
/** The value counted for a kind (nation id, league id, club id or card type). */
const keyOf = (kind: DistinctKind): ((p: Player) => string | number) => {
  if (!Object.hasOwn(DISTINCT_KEYS, kind)) throw new Error(`unknown distinct kind: ${String(kind)}`);
  return DISTINCT_KEYS[kind];
};
export const distinctKey = (kind: DistinctKind): ((p: Player) => string | number) => keyOf(kind);
/** Different nations / leagues / clubs / card types (colors) in a squad, as the game counts them for SBCs and series. */
export const distinctCount = (players: readonly Player[], kind: DistinctKind): number => distinct(players, keyOf(kind));
const countWhere = (players: readonly Player[], pred: (p: Player) => boolean) => players.filter(pred).length;
/** A `player` condition names one real player as "Name,baseId" (any card of that player counts). */
export const playerBaseId = (attr: string): number => Number(attr.slice(attr.lastIndexOf(',') + 1));
export const playerName = (attr: string): string => attr.slice(0, Math.max(0, attr.lastIndexOf(','))) || attr;

interface Context { players: Player[]; chemistry: number; rating: number }

/** Measured value for a condition, or null when the condition type is not supported. */
export function measure(cond: SbcCondition, ctx: Context): number | null {
  const ps = ctx.players;
  const attr = cond.attr ?? '';
  switch (cond.type) {
    case 'players': return ps.length;
    case 'rating': return ctx.rating;
    case 'chemistry': return ctx.chemistry;
    case 'nation': return countWhere(ps, (p) => String(p.nationId) === attr);
    case 'league': return countWhere(ps, (p) => String(p.leagueId) === attr);
    case 'club': return countWhere(ps, (p) => String(p.clubId) === attr);
    case 'nations':
    case 'leagues':
    case 'clubs':
    case 'colors': return distinctCount(ps, cond.type);
    case 'color': return countWhere(ps, (p) => p.color === attr);
    case 'player': return countWhere(ps, (p) => p.baseId === playerBaseId(attr));
    case 'special_cards': return countWhere(ps, isSpecialCard);
    case 'bronze_cards': return countWhere(ps, (p) => p.rating <= BRONZE_MAX_RATING);
    case 'icons_and_heroes': return countWhere(ps, (p) => isIcon(p) || isHero(p));
    default: return null;
  }
}

export function compare(op: SbcCondition['op'], value: number, target: number): boolean {
  if (op === 'exactly') return value === target;
  if (op === 'min') return value >= target;
  if (op === 'max') return value <= target;
  return false;
}

/** Evaluate every condition of an SBC for a squad laid out on formation slots. */
export function evaluateSbc(
  conditions: readonly SbcCondition[], slots: readonly string[], squad: readonly (Player | null)[],
): SbcEvaluation {
  const players = squad.filter((p): p is Player => p !== null);
  const chemistry = computeChemistry(slots, squad).total;
  const rating = teamRating(players.map((p) => p.rating));
  const ctx = { players, chemistry, rating };
  const results = conditions.map((cond): ConditionResult => {
    const value = measure(cond, ctx);
    if (value === null) return { cond, value: 0, ok: false, supported: false };
    return { cond, value, ok: compare(cond.op, value, cond.value ?? 0), supported: true };
  });
  return { ok: results.every((r) => r.ok), chemistry, rating, results };
}
