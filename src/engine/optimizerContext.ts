import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry, isHero, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { isSameKind, isTeamBonus, teamBonusGap, type FatalCard, type TeamBonus } from './fatal';
import type { PolishCtx } from './polish';
import { distinctKey } from './sbcConditions';
import { slotValue, slotWeights, squadScore, type SlotWeight } from './optimizerRivals';
import type { GeneratorInput } from './optimizerTypes';

/** Search context of the squad generator: the pool, per-slot candidates, fitness, the starting seeds of one formation. */

export const SLOT_TOP = 60;
/** With locks: one chemistry point outweighs any win-rate difference (fitness stays below ~1.1). */
export const CHEM_WEIGHT = 10;

export type Squad = Player[];
export interface Scored { squad: Squad; fit: number }
export type Archive = Map<string, Scored>;

export const uniqueBase = (squad: readonly Player[]) => new Set(squad.map((p) => p.baseId)).size === squad.length;
export const chemOf = (slots: readonly string[], squad: readonly Player[]) => computeChemistry(slots, squad).total;
/**
 * Archive key of a squad. Without locks a card set has one arrangement (every card in position), so the sorted ids are
 * enough; with locks, swaps change the arrangement (and its chemistry), so the key keeps the slot order.
 */
export const squadKey = (ctx: Ctx, squad: readonly Player[]) =>
  (ctx.locked.length ? squad.map((p) => p.id) : squad.map((p) => p.id).sort()).join('|');

/** The user's cards in the OVR range (minus the ones they do not own), with overridden cards (LTM at their saved rating) checked on their new rating. */
export function buildPool(
  players: readonly Player[], overrides: readonly Player[], ovrMin: number, ovrMax: number, additions: readonly Player[] = [],
  excludeIds: readonly string[] = [],
): Player[] {
  const byId = new Map(overrides.map((p) => [p.id, p]));
  const excluded = new Set(excludeIds);
  return [...players.map((p) => byId.get(p.id) ?? p), ...additions]
    .filter((p) => p.rating >= ovrMin && p.rating <= ovrMax && !excluded.has(p.id));
}

/**
 * Locked cards on slots they can play (maximum matching, so as many as possible are in position); the ones that fit
 * nowhere take the free slots left. Every other slot stays null.
 */
export function placeLocked(slots: readonly string[], locked: readonly Player[]): (Player | null)[] {
  const owner = slots.map(() => -1);
  const placed = locked.map(() => false);
  const tryPlace = (k: number, seen: boolean[]): boolean => {
    for (let s = 0; s < slots.length; s++) {
      if (seen[s] || !canPlay(locked[k], slots[s])) continue;
      seen[s] = true;
      if (owner[s] < 0 || tryPlace(owner[s], seen)) {
        owner[s] = k;
        placed[k] = true;
        return true;
      }
    }
    return false;
  };
  locked.forEach((_, k) => tryPlace(k, slots.map(() => false)));
  const squad = owner.map((k) => (k >= 0 ? locked[k] : null));
  locked.forEach((p, k) => {
    if (!placed[k]) squad[squad.indexOf(null)] = p;
  });
  return squad;
}

export interface Ctx {
  formation: Formation;
  slots: string[];
  /** Per slot: the Sim stat weights (null in My Club). */
  weights: SlotWeight[];
  cands: Player[][];
  top: Player[][];
  /** Per slot: candidates sharing a league/nation key, plus icons/heroes (cached lazily). */
  mates: Map<string, Player[]>;
  /** Per slot and team-bonus value: candidates with that value (cached lazily). */
  withValue: Map<string, Player[]>;
  input: GeneratorInput;
  /** Team bonuses that add stats: the steered search tries to meet them. */
  wanted: TeamBonus[];
  /** Cards that must stay in the squad, and where they start (other slots null). */
  locked: readonly Player[];
  lockedIds: ReadonlySet<string>;
  template: readonly (Player | null)[];
  opponents: FatalCard[][];
  seed: number;
}

export interface Prepared { ctx: Ctx; seeds: Scored[]; archive: Archive }

/** Far above any win-rate difference: a squad over the icon limit always loses to one within it. */
export const ICON_EXCESS_PENALTY = 100;
export const iconCount = (squad: readonly Player[]) => squad.filter(isIcon).length;
export const iconExcess = (ctx: Ctx, squad: readonly Player[]) => Math.max(0, iconCount(squad) - (ctx.input.maxIcons ?? squad.length));

/** Wins, then margin, then strength; the icon limit above all; with locks, chemistry first (33 is no longer guaranteed). */
export function fitness(ctx: Ctx, squad: readonly Player[]): number {
  const chem = ctx.locked.length ? CHEM_WEIGHT * chemOf(ctx.slots, squad) : 0;
  return chem - ICON_EXCESS_PENALTY * iconExcess(ctx, squad)
    + squadScore(ctx.input.mode, ctx.slots, squad, ctx.input.bonuses, ctx.opponents, ctx.seed);
}

/** What the final polish needs from a search context. */
export function polishCtx(ctx: Ctx): PolishCtx {
  return {
    slots: ctx.slots, mode: ctx.input.mode, bonuses: ctx.input.bonuses, cands: ctx.cands,
    value: (p, i) => slotValue(p, ctx.weights[i], ctx.input.bonuses),
    lockedIds: ctx.lockedIds, needChem33: ctx.locked.length === 0, maxIcons: ctx.input.maxIcons ?? Number.POSITIVE_INFINITY,
    score: (squad) => fitness(ctx, squad),
  };
}

export const totalGap = (ctx: Ctx, squad: Squad) => ctx.wanted.reduce((sum, b) => sum + teamBonusGap(squad, b), 0);

/**
 * Greedy squad from one chemistry group (league or nation) plus icons/heroes around the locked cards; null if not 33.
 * With locks any chemistry is accepted, and a slot with no group card takes the best free one.
 */
function seedFromGroup(ctx: Ctx, member: (p: Player) => boolean): Squad | null {
  const locks = ctx.locked.length > 0;
  const squad = [...ctx.template];
  const used = new Set(ctx.locked.map((p) => p.baseId));
  let iconsLeft = (ctx.input.maxIcons ?? ctx.slots.length) - iconCount(ctx.locked);
  const free = (p: Player) => !used.has(p.baseId) && (!isIcon(p) || iconsLeft > 0);
  const order = ctx.slots.map((_, i) => i).filter((i) => squad[i] === null)
    .sort((a, b) => ctx.cands[a].length - ctx.cands[b].length);
  for (const i of order) {
    const pick = ctx.cands[i].find((p) => free(p) && (member(p) || isIcon(p) || isHero(p)))
      ?? (locks ? ctx.cands[i].find(free) : undefined);
    if (!pick) return null;
    squad[i] = pick;
    used.add(pick.baseId);
    if (isIcon(pick)) iconsLeft -= 1;
  }
  const full = squad as Squad;
  if (chemOf(ctx.slots, full) === MAX_TEAM_CHEM) return full;
  return repairToGroup(ctx, full, member) ?? (locks ? full : null);
}

/** Replace icons/heroes (weakest first) by group members until chemistry reaches 33. */
function repairToGroup(ctx: Ctx, squad: Squad, member: (p: Player) => boolean): Squad | null {
  let cur = [...squad];
  const outsiders = cur.map((p, i) => ({ p, i })).filter(({ p }) => !member(p) && !ctx.lockedIds.has(p.id))
    .sort((a, b) => a.p.rating - b.p.rating);
  for (const { i } of outsiders) {
    const used = new Set(cur.map((p) => p.baseId));
    const sub = ctx.cands[i].find((p) => member(p) && !used.has(p.baseId));
    if (!sub) continue;
    cur = cur.map((p, j) => (j === i ? sub : p));
    if (chemOf(ctx.slots, cur) === MAX_TEAM_CHEM) return cur;
  }
  return null;
}

function buildSeeds(ctx: Ctx): Squad[] {
  const freq = (key: (p: Player) => number) => {
    const m = new Map<number, number>();
    for (const list of ctx.top) for (const p of list) if (!isIcon(p)) m.set(key(p), (m.get(key(p)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k]) => k);
  };
  // The locked cards' own leagues and nations come first: their mates give them chemistry.
  const withLocked = (key: (p: Player) => number) => [...new Set([...ctx.locked.map(key), ...freq(key)])];
  const seeds: Squad[] = [];
  for (const league of withLocked((p) => p.leagueId)) {
    const s = seedFromGroup(ctx, (p) => p.leagueId === league);
    if (s) seeds.push(s);
  }
  for (const nation of withLocked((p) => p.nationId)) {
    const s = seedFromGroup(ctx, (p) => p.nationId === nation);
    if (s) seeds.push(s);
  }
  return seeds;
}

/** Values tried per "max" team bonus when building seeds that already meet it. */
const BOUND_VALUES = 4;

/**
 * Seeds that already meet each "max" team bonus that adds stats: squads whose cards all share one card type / nation /
 * league / club (the most common values among the best candidates). Local moves rarely get there on their own.
 */
export function boundSeeds(ctx: Ctx): Scored[] {
  const out: Scored[] = [];
  for (const b of ctx.wanted.filter((w) => w.op === 'max')) {
    if (b.kind === 'special_cards' || isSameKind(b.kind)) continue; // counts, not "all share one value": local moves handle them
    const key = distinctKey(b.kind);
    const freq = new Map<string | number, number>();
    for (const list of ctx.top) for (const p of list) freq.set(key(p), (freq.get(key(p)) ?? 0) + 1);
    const values = [...freq.entries()].sort((x, y) => y[1] - x[1]).slice(0, BOUND_VALUES).map(([v]) => v);
    for (const v of values) {
      const cands = ctx.cands.map((c) => c.filter((p) => key(p) === v));
      if (cands.some((c) => c.length === 0)) continue;
      const bound: Ctx = { ...ctx, cands, top: cands.map((c) => c.slice(0, SLOT_TOP)), mates: new Map() };
      for (const squad of buildSeeds(bound)) out.push({ squad, fit: fitness(ctx, squad) });
    }
  }
  return out;
}

/** A warm start must obey the hard rules of this search: one slot per card, real players once, chemistry 33, icon limit, locks. */
function validWarmStart(ctx: Ctx, squad: readonly Player[]): boolean {
  return squad.length === ctx.slots.length && uniqueBase(squad) && iconExcess(ctx, squad) === 0
    && ctx.locked.every((l) => squad.some((p) => p.id === l.id))
    && squad.every((p, i) => canPlay(p, ctx.slots[i]))
    && (ctx.locked.length > 0 || chemOf(ctx.slots, squad) === MAX_TEAM_CHEM);
}

/** Candidates, seeds and their fitness for one formation, or the reason no valid squad exists. */
export function prepare(pool: readonly Player[], formation: Formation, input: GeneratorInput, opponents: FatalCard[][], seed: number): Prepared | string {
  const slots = formation.slots;
  const locked = input.locked ?? [];
  const lockedBase = new Set(locked.map((p) => p.baseId));
  const template = placeLocked(slots, locked);
  const weights = slotWeights(slots, input.mode);
  const cands = slots.map((slot, i) => pool.filter((p) => canPlay(p, slot) && !lockedBase.has(p.baseId))
    .sort((a, b) => slotValue(b, weights[i], input.bonuses) - slotValue(a, weights[i], input.bonuses)));
  const empty = cands.findIndex((c, i) => c.length === 0 && template[i] === null);
  if (empty >= 0) return `Ninguna carta con valoración ${input.ovrMin}–${input.ovrMax} puede jugar de ${slots[empty]}.`;
  const wanted = input.bonuses.filter(isTeamBonus).filter((b) => b.att + b.ctl + b.def > 0);
  const ctx: Ctx = {
    formation, slots: [...slots], weights, cands, top: cands.map((c) => c.slice(0, SLOT_TOP)), mates: new Map(), withValue: new Map(),
    input, wanted, opponents, seed, locked, lockedIds: new Set(locked.map((p) => p.id)), template,
  };
  const warm = (input.warmStarts ?? []).filter((w) => w.formation === formation.name && validWarmStart(ctx, w.players)).map((w) => [...w.players]);
  const seeds = [...buildSeeds(ctx), ...warm].map((squad) => ({ squad, fit: fitness(ctx, squad) })).sort((a, b) => b.fit - a.fit);
  if (!seeds.length) {
    return locked.length
      ? 'No se pudo completar la plantilla alrededor de tus jugadores fijos.'
      : 'No existe ninguna plantilla con química 33 que cumpla la formación y el rango de valoración.';
  }
  return { ctx, seeds, archive: new Map(seeds.map((s) => [squadKey(ctx, s.squad), s])) };
}
