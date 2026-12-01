import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry, isHero, isIcon, MAX_TEAM_CHEM } from './chemistry';
import {
  boostFor, fitnessScore, isSameKind, myClubScore, isTeamBonus, sameKey, makeRng, rivalCard, simRoles, simStatWeights, squadStrength,
  teamBonusGap, toFatalCards, winStats, type Bonus, type FatalCard, type FatalMode, type StatBoost, type TeamBonus, type WinStats,
} from './fatal';
import { searchPacks } from './packSearch';
import { finalPolish, type FinalPolishCtx } from './pairPolish';
import { dominanceGain, freesDominator, polish, slotAlternatives, SLOT_ALTERNATIVES, type PolishCtx } from './polish';
import { distinctKey, isSpecialCard } from './sbcConditions';
import { teamRating } from './teamRating';

/**
 * Squad generator: maximise the simulated FATAL win rate under hard constraints
 * (chemistry 33, valid positions, per-player OVR range, one card per real player, icon limit).
 * Score = wins, then goal/point margin, then squad strength (fatal.fitnessScore). Search = chemistry-33 seeds, simulated
 * annealing, then a final polish (polish.ts: best swap per slot, no card left that another beats in all it uses).
 * With no formation given, every formation is compared and the best one is kept.
 * With locked players, chemistry 33 stops being a hard rule: the most chemistry possible comes first, then wins.
 */
export interface GeneratorInput {
  /** null = pick the best formation automatically. */
  formation: Formation | null;
  ovrMin: number;
  ovrMax: number;
  bonuses: Bonus[];
  mode: FatalMode;
  opponentMaxOvr: number;
  /** Cards that replace the original ones in the user's pool only (LTM cards at their saved rating). */
  poolOverrides?: readonly Player[];
  /** Extra cards in the user's pool only (evolved cards: the original stays too; one card per real player still holds). */
  poolAdditions?: readonly Player[];
  /** Card ids the user does not own: never in the user's pool (the rivals still use them). */
  excludeIds?: readonly string[];
  /** At most this many icons in the squad (and in each rival squad): Fatal My Club plantillas with a rating cap allow 5. */
  maxIcons?: number;
  /** Cards that must be in the squad (the user's locks, at most 11, one per real player). */
  locked?: readonly Player[];
  seed?: number;
  iterations?: number;
  /**
   * Known squads (cards in slot order of the named formation, cards taken from this pool) the search starts from, next to its
   * own chemistry-33 seeds: the best of them is a floor the annealing and the polish can only improve on. A start that is not
   * valid here (unknown formation, repeated real player, chemistry below 33, too many icons, locked cards missing) is ignored.
   */
  warmStarts?: readonly WarmStart[];
}

/** A squad to start from: the formation by name and its 11 cards in slot order. */
export interface WarmStart { formation: string; players: readonly Player[] }

export interface SquadOption { players: Player[]; chemistry: number; rating: number; stats: WinStats }
export interface GeneratorResult {
  option: SquadOption | null;
  /** Formation of the squad (the one picked automatically, or the one given). */
  formation: Formation | null;
  formationsTried: number;
  message: string | null;
}
export type ProgressFn = (phase: string, fraction: number) => void;

const SEARCH_OPPONENTS = 80;
const FINAL_OPPONENTS = 2000;
const DEFAULT_ITERATIONS = 1500;
export const DEFAULT_SEED = 27;
/** Fatal Sim is random: each rival is played this many times while searching (6 at the final check). */
const SEARCH_SIM_REPEATS = 6;
/** Automatic formation: the best-seeded formations get a short search before the full one on the winner. */
const AUTO_SHORTLIST = 4;
const AUTO_SHORT_SHARE = 0.3;
/** Formations of the shortlist that get the full search (the final rivals pick the best of them). */
const AUTO_FINALISTS = 2;
const SLOT_TOP = 60;
/** Opponents pick at random among the best cards allowed by the OVR cap (variety, but strong and competitive). */
const OPP_TOP_PER_SLOT = 15;
/**
 * The generator's rivals alternate between those and near-optimal ones (best 4 per slot): against typical rivals alone a
 * good squad already wins almost every match, and then better cards change nothing in the score.
 */
const ELITE_TOP_PER_SLOT = 4;
const GENERATOR_RIVAL_TOPS: readonly number[] = [OPP_TOP_PER_SLOT, ELITE_TOP_PER_SLOT];
/** Steering only: fitness lost per card type / nation… still missing for a positive team bonus. */
const GAP_PULL = 0.03;
/** Share of the steered moves that aim straight at a team bonus that is not met yet. */
const TARGETED_MOVE_RATE = 0.5;
/** With locks: one chemistry point outweighs any win-rate difference (fitness stays below ~1.1). */
const CHEM_WEIGHT = 10;
/** With locks: share of moves that swap two slots (so locked cards can change position). */
const SWAP_RATE = 0.25;

type Squad = Player[];
interface Scored { squad: Squad; fit: number }
type Archive = Map<string, Scored>;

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

const uniqueBase = (squad: readonly Player[]) => new Set(squad.map((p) => p.baseId)).size === squad.length;
const chemOf = (slots: readonly string[], squad: readonly Player[]) => computeChemistry(slots, squad).total;
/**
 * Archive key of a squad. Without locks a card set has one arrangement (every card in position), so the sorted ids are
 * enough; with locks, swaps change the arrangement (and its chemistry), so the key keeps the slot order.
 */
const squadKey = (ctx: Ctx, squad: readonly Player[]) =>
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

interface Ctx {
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

interface Prepared { ctx: Ctx; seeds: Scored[]; archive: Archive }

/** Far above any win-rate difference: a squad over the icon limit always loses to one within it. */
const ICON_EXCESS_PENALTY = 100;
const iconCount = (squad: readonly Player[]) => squad.filter(isIcon).length;
const iconExcess = (ctx: Ctx, squad: readonly Player[]) => Math.max(0, iconCount(squad) - (ctx.input.maxIcons ?? squad.length));

/** Wins, then margin, then strength; the icon limit above all; with locks, chemistry first (33 is no longer guaranteed). */
function fitness(ctx: Ctx, squad: readonly Player[]): number {
  const chem = ctx.locked.length ? CHEM_WEIGHT * chemOf(ctx.slots, squad) : 0;
  return chem - ICON_EXCESS_PENALTY * iconExcess(ctx, squad)
    + squadScore(ctx.input.mode, ctx.slots, squad, ctx.input.bonuses, ctx.opponents, ctx.seed);
}

/** What the final polish needs from a search context. */
function polishCtx(ctx: Ctx): PolishCtx {
  return {
    slots: ctx.slots, mode: ctx.input.mode, bonuses: ctx.input.bonuses, cands: ctx.cands,
    value: (p, i) => slotValue(p, ctx.weights[i], ctx.input.bonuses),
    lockedIds: ctx.lockedIds, needChem33: ctx.locked.length === 0, maxIcons: ctx.input.maxIcons ?? Number.POSITIVE_INFINITY,
    score: (squad) => fitness(ctx, squad),
  };
}

const totalGap = (ctx: Ctx, squad: Squad) => ctx.wanted.reduce((sum, b) => sum + teamBonusGap(squad, b), 0);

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
function boundSeeds(ctx: Ctx): Scored[] {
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
function prepare(pool: readonly Player[], formation: Formation, input: GeneratorInput, opponents: FatalCard[][], seed: number): Prepared | string {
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

function matesFor(ctx: Ctx, slot: number, mate: Player): Player[] {
  const key = `${slot}:${mate.leagueId}:${mate.nationId}`;
  let list = ctx.mates.get(key);
  if (!list) {
    list = ctx.cands[slot].filter((p) => p.leagueId === mate.leagueId || p.nationId === mate.nationId || isIcon(p) || isHero(p))
      .slice(0, SLOT_TOP * 2);
    ctx.mates.set(key, list);
  }
  return list;
}

const pickOne = <T,>(list: readonly T[], rng: () => number): T | undefined => list[Math.floor(rng() * list.length)];

/**
 * A move aimed at a team bonus that is not met yet: for "max", bring a card with the squad's most common value;
 * for "min", swap a card whose value is repeated for one with a value the squad does not have.
 */
function targetedMove(ctx: Ctx, cur: Squad, rng: () => number): { slot: number; sub: Player } | null {
  const b = ctx.wanted.find((w) => teamBonusGap(cur, w) > 0);
  if (!b) return null;
  if (isSameKind(b.kind)) {
    // "max": move a card out of the biggest group; "min": bring in one more card of the biggest group.
    const key = sameKey(b.kind);
    const counts = new Map<number, number>();
    for (const p of cur) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
    const [main] = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
    const out = b.op === 'max';
    const slot = pickOne(cur.map((p, i) => ((key(p) === main) === out && !ctx.lockedIds.has(p.id) ? i : -1)).filter((i) => i >= 0), rng);
    if (slot === undefined) return null;
    const sub = pickOne(ctx.cands[slot].slice(0, SLOT_TOP * 3).filter((p) => (key(p) === main) !== out).slice(0, SLOT_TOP), rng);
    return sub ? { slot, sub } : null;
  }
  if (b.kind === 'special_cards') {
    // "min": swap a base card for a special one; "max": the other way round.
    const want = b.op === 'min';
    const slot = pickOne(cur.map((p, i) => (isSpecialCard(p) !== want && !ctx.lockedIds.has(p.id) ? i : -1)).filter((i) => i >= 0), rng);
    if (slot === undefined) return null;
    const sub = pickOne(ctx.cands[slot].slice(0, SLOT_TOP * 3).filter((p) => isSpecialCard(p) === want).slice(0, SLOT_TOP), rng);
    return sub ? { slot, sub } : null;
  }
  const key = distinctKey(b.kind);
  const counts = new Map<string | number, number>();
  for (const p of cur) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
  if (b.op === 'max') {
    const [main] = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
    const slot = pickOne(cur.map((p, i) => (key(p) === main || ctx.lockedIds.has(p.id) ? -1 : i)).filter((i) => i >= 0), rng);
    if (slot === undefined) return null;
    const cacheKey = `${slot}:${b.kind}:${main}`;
    let list = ctx.withValue.get(cacheKey);
    if (!list) {
      list = ctx.cands[slot].filter((p) => key(p) === main).slice(0, SLOT_TOP);
      ctx.withValue.set(cacheKey, list);
    }
    const sub = pickOne(list, rng);
    return sub ? { slot, sub } : null;
  }
  const slot = pickOne(
    cur.map((p, i) => ((counts.get(key(p)) ?? 0) > 1 && !ctx.lockedIds.has(p.id) ? i : -1)).filter((i) => i >= 0), rng,
  );
  if (slot === undefined) return null;
  const sub = pickOne(ctx.cands[slot].slice(0, SLOT_TOP * 3).filter((p) => !counts.has(key(p))).slice(0, SLOT_TOP), rng);
  return sub ? { slot, sub } : null;
}

function randomMove(ctx: Ctx, cur: Squad, rng: () => number): { slot: number; sub: Player } | null {
  const slot = ctx.locked.length
    ? pickOne(cur.map((p, i) => (ctx.lockedIds.has(p.id) ? -1 : i)).filter((i) => i >= 0), rng)
    : Math.floor(rng() * ctx.slots.length);
  if (slot === undefined) return null;
  const mate = cur[Math.floor(rng() * cur.length)];
  const sub = pickOne(rng() < 0.5 ? ctx.top[slot] : matesFor(ctx, slot, mate), rng);
  return sub ? { slot, sub } : null;
}

/** Cards tried per broken slot, and broken slots fixed at most, when a move is repaired back to chemistry 33. */
const REPAIR_TRIES = 8;
const REPAIR_STEPS = 3;

/**
 * Chemistry 33 depends on how many cards share a nation / league / club, so one new card usually breaks it. Repair:
 * replace the cards left below 3 (weakest chemistry first) by mates of the new card, or icons / heroes, while the
 * total goes up; null when 33 is not reached. This turns most single swaps into valid 2–4 card moves.
 */
function repairChem(ctx: Ctx, squad: Squad, moved: number): Squad | null {
  let cur = squad;
  for (let step = 0; step <= REPAIR_STEPS; step++) {
    const chem = computeChemistry(ctx.slots, cur);
    if (chem.total === MAX_TEAM_CHEM) return cur;
    if (step === REPAIR_STEPS) return null;
    // Cards below 3 first (weakest first); if only the new card is short of mates, any other slot (weakest card first).
    const free = cur.map((_, i) => i).filter((i) => i !== moved && !ctx.lockedIds.has(cur[i].id));
    const broken = free.filter((i) => chem.players[i].chem < 3).sort((a, b) => chem.players[a].chem - chem.players[b].chem);
    const rest = free.filter((i) => chem.players[i].chem === 3)
      .sort((a, b) => slotValue(cur[a], ctx.weights[a], ctx.input.bonuses) - slotValue(cur[b], ctx.weights[b], ctx.input.bonuses));
    const used = new Set(cur.map((p) => p.baseId));
    const iconsLeft = (ctx.input.maxIcons ?? cur.length) - iconCount(cur);
    let fixed: Squad | null = null;
    for (const i of [...broken, ...rest]) {
      let tries = 0;
      for (const sub of matesFor(ctx, i, cur[moved])) {
        if (used.has(sub.baseId) || (isIcon(sub) && iconsLeft <= 0)) continue;
        if (++tries > REPAIR_TRIES) break;
        const trial = cur.map((p, k) => (k === i ? sub : p));
        if (computeChemistry(ctx.slots, trial).total > chem.total) {
          fixed = trial;
          break;
        }
      }
      if (fixed) break;
    }
    if (!fixed) return null;
    cur = fixed;
  }
  return null;
}

/** The next squad to try: one card replaced, or (with locks) two slots swapped so locked cards can move. */
function propose(ctx: Ctx, cur: Squad, rng: () => number, steer: boolean): Squad | null {
  if (ctx.locked.length && rng() < SWAP_RATE) {
    const i = Math.floor(rng() * cur.length);
    const j = (i + 1 + Math.floor(rng() * (cur.length - 1))) % cur.length;
    return cur.map((p, k) => (k === i ? cur[j] : k === j ? cur[i] : p));
  }
  const move = steer && rng() < TARGETED_MOVE_RATE ? targetedMove(ctx, cur, rng) ?? randomMove(ctx, cur, rng) : randomMove(ctx, cur, rng);
  return move ? cur.map((p, j) => (j === move.slot ? move.sub : p)) : null;
}

/**
 * Simulated annealing over single-slot replacements that keep every hard constraint (chemistry 33 unless there are
 * locks). Every squad visited is kept in the archive with its true fitness; with `steer`, the walk is also pulled
 * toward the team bonuses that add stats.
 */
function anneal(ctx: Ctx, start: Squad, iterations: number, rng: () => number, archive: Archive, onStep: () => void, steer: boolean): void {
  const score = (s: Squad, fit: number) => (steer ? fit - GAP_PULL * totalGap(ctx, s) : fit);
  let cur = start;
  let curFit = archive.get(squadKey(ctx, cur))?.fit ?? fitness(ctx, cur);
  let curScore = score(cur, curFit);
  archive.set(squadKey(ctx, cur), { squad: cur, fit: curFit });
  for (let it = 0; it < iterations; it++) {
    onStep();
    let next = propose(ctx, cur, rng, steer);
    if (!next || !uniqueBase(next)) continue;
    if (!ctx.locked.length && chemOf(ctx.slots, next) !== MAX_TEAM_CHEM) {
      const moved = next.findIndex((p, i) => p.id !== cur[i].id);
      next = moved < 0 ? null : repairChem(ctx, next, moved);
      if (!next) continue;
    }
    const key = squadKey(ctx, next);
    if (archive.has(key) && key === squadKey(ctx, cur)) continue;
    const fit = archive.get(key)?.fit ?? fitness(ctx, next);
    const nextScore = score(next, fit);
    archive.set(key, { squad: next, fit });
    const temp = 0.02 * (1 - it / iterations) + 1e-4;
    if (nextScore >= curScore || rng() < Math.exp((nextScore - curScore) / temp)) {
      cur = next;
      curFit = fit;
      curScore = nextScore;
    }
  }
}

const bestOf = (archive: Archive): Scored => [...archive.values()].reduce((a, b) => (b.fit > a.fit ? b : a));

/** With locks: say when chemistry 33 was out of reach and which locked cards play out of position. */
function lockedNote(ctx: Ctx, squad: Squad): string | null {
  if (!ctx.locked.length) return null;
  const chem = computeChemistry(ctx.slots, squad);
  const notes: string[] = [];
  if (chem.total < MAX_TEAM_CHEM) {
    notes.push(`Con tus jugadores fijos no se llega a química 33: la más alta que se encontró es ${chem.total}.`);
  }
  const outOfPosition = squad.flatMap((p, i) =>
    (ctx.lockedIds.has(p.id) && chem.players[i].reason === 'out-of-position' ? [`${p.name} (${p.pos} jugando de ${ctx.slots[i]})`] : []));
  if (outOfPosition.length) notes.push(`Fuera de posición: ${outOfPosition.join(', ')}.`);
  return notes.length ? notes.join(' ') : null;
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

function finalOption(ctx: Ctx, squad: Squad, finalOpp: FatalCard[][]): SquadOption {
  const stats = shownStats(ctx.input.mode, ctx.slots, squad, ctx.input.bonuses, finalOpp, ctx.seed);
  return { players: squad, chemistry: chemOf(ctx.slots, squad), rating: teamRating(squad.map((p) => p.rating)), stats };
}

/** Iterations of each 3–5 card re-optimization (pack search) in the final polish. */
const LNS_ITERATIONS_BASE = 300;
const LNS_ITERATIONS_PER_SLOT = 200;

/** The pair polish of one finalist: judged on the shown score (with the same icon / lock rules as the search). */
function finalPolishCtx(ctx: Ctx, finalOpp: FatalCard[][], pool: readonly Player[], withLns: boolean): FinalPolishCtx {
  const base = polishCtx(ctx);
  const lns = (squad: readonly Player[], slots: readonly number[]) => {
    const holed = squad.map((p, i) => (slots.includes(i) ? null : p));
    const [best] = searchPacks({
      pool, slots: ctx.slots, squad: holed, bonuses: ctx.input.bonuses, mode: ctx.input.mode, maxIcons: ctx.input.maxIcons,
      opponents: ctx.opponents, shown: { opponents: finalOpp, seed: ctx.seed }, count: 1, seed: ctx.seed,
      iterations: LNS_ITERATIONS_BASE + LNS_ITERATIONS_PER_SLOT * slots.length,
    });
    return best?.squad ?? null;
  };
  const verify = (squad: readonly Player[]) => {
    const chem = ctx.locked.length ? CHEM_WEIGHT * chemOf(ctx.slots, squad) : 0;
    return chem - ICON_EXCESS_PENALTY * iconExcess(ctx, squad)
      + shownScore(ctx.input.mode, ctx.slots, squad, ctx.input.bonuses, finalOpp, ctx.seed);
  };
  return { ...base, verify, lns: withLns && !ctx.locked.length ? lns : undefined, seed: ctx.seed };
}

/** Automatic formation: a short search on the best-seeded formations; the ones that reached the best squads go on. */
function shortlistWinners(prepared: Prepared[], iterations: number, rng: () => number, step: () => void): Prepared[] {
  const shortlist = prepared.slice(0, AUTO_SHORTLIST);
  for (const p of shortlist) anneal(p.ctx, p.seeds[0].squad, iterations, rng, p.archive, step, false);
  return [...shortlist].sort((a, b) => bestOf(b.archive).fit - bestOf(a.archive).fit).slice(0, AUTO_FINALISTS);
}

/** Full search on one formation: annealing (then steered toward the team bonuses, if any) and the final polish. */
function searchFormation(chosen: Prepared, iterations: number, rng: () => number, step: () => void): Squad {
  const { ctx, archive } = chosen;
  anneal(ctx, bestOf(archive).squad, iterations, rng, archive, step, false);
  if (ctx.wanted.length) {
    for (const seedSquad of boundSeeds(ctx)) archive.set(squadKey(ctx, seedSquad.squad), seedSquad);
    // Start from the squad closest to meeting the team bonuses (best fitness among equals).
    const start = [...archive.values()].sort((a, b) => totalGap(ctx, a.squad) - totalGap(ctx, b.squad) || b.fit - a.fit)[0];
    anneal(ctx, start.squad, iterations, rng, archive, step, true);
  }
  const top = bestOf(archive);
  return polish(polishCtx(ctx), top.squad, top.fit).squad;
}

export function generate(
  players: readonly Player[], formations: readonly Formation[], input: GeneratorInput, onProgress?: ProgressFn,
): GeneratorResult {
  const seed = input.seed ?? DEFAULT_SEED;
  const iterations = input.iterations ?? DEFAULT_ITERATIONS;
  const tried = input.formation ? [input.formation] : formations;
  const auto = input.formation === null;
  // Same contract as the form: one card per real player, never more than the squad has slots.
  const slotCount = Math.min(...tried.map((f) => f.slots.length));
  const locked = (input.locked ?? []).filter((p, i, all) => all.findIndex((q) => q.baseId === p.baseId) === i).slice(0, slotCount);
  input = { ...input, locked };
  const pool = buildPool(players, input.poolOverrides ?? [], input.ovrMin, input.ovrMax, input.poolAdditions, input.excludeIds);

  onProgress?.('Generando rivales', 0);
  const opponents = generatorRivals(players, formations, input);
  const prepared: Prepared[] = [];
  let firstProblem: string | null = null;
  tried.forEach((formation, i) => {
    onProgress?.(auto ? 'Probando formaciones' : 'Preparando plantillas', (0.2 * i) / tried.length);
    const r = prepare(pool, formation, input, opponents, seed);
    if (typeof r === 'string') firstProblem ??= r;
    else prepared.push(r);
  });
  if (!prepared.length) {
    const message = auto && !locked.length
      ? 'Ninguna formación permite una plantilla con química 33 en ese rango de valoración.'
      : firstProblem;
    return { option: null, formation: input.formation, formationsTried: tried.length, message };
  }
  prepared.sort((a, b) => b.seeds[0].fit - a.seeds[0].fit);

  const rng = makeRng(seed);
  const shortIterations = auto && prepared.length > 1 ? Math.round(iterations * AUTO_SHORT_SHARE) : 0;
  const steered = prepared[0].ctx.wanted.length > 0;
  const finalists = shortIterations ? Math.min(AUTO_FINALISTS, AUTO_SHORTLIST, prepared.length) : 1;
  const total = shortIterations * Math.min(AUTO_SHORTLIST, prepared.length) + finalists * iterations * (steered ? 2 : 1);
  let done = 0;
  const step = () => {
    done += 1;
    if (done % 50 === 0) onProgress?.(auto ? 'Optimizando formaciones' : 'Optimizando plantilla', 0.2 + (0.75 * done) / total);
  };

  const candidates = shortIterations ? shortlistWinners(prepared, shortIterations, rng, step) : [prepared[0]];
  const finalOpp = finalRivals(players, formations, input);
  // Each finalist formation gets the full search; the 600 final rivals decide between them (less luck than the search set).
  let winner: { ctx: Ctx; squad: Squad; option: SquadOption; score: number } | null = null;
  for (const chosen of candidates) {
    onProgress?.(`Probando cambios de una y dos cartas contra ${FINAL_OPPONENTS} rivales`, 0.9);
    const squad = finalPolish(finalPolishCtx(chosen.ctx, finalOpp, pool, false), searchFormation(chosen, iterations, rng, step));
    if (iconExcess(chosen.ctx, squad) > 0) continue;
    onProgress?.(`Validando contra ${FINAL_OPPONENTS} rivales`, 0.96);
    const option = finalOption(chosen.ctx, squad, finalOpp);
    const cards = toFatalCards(chosen.ctx.slots, squad, input.bonuses);
    const score = (input.mode === 'myclub' ? myClubScore(cards) : fitnessScore(option.stats, squadStrength(input.mode, chosen.ctx.slots, cards)))
      + (locked.length ? CHEM_WEIGHT * option.chemistry : 0);
    if (!winner || score > winner.score) winner = { ctx: chosen.ctx, squad, option, score };
  }
  // Changes of 3, 4 and 5 cards at once, only on the winning squad (slow: one re-optimization per slot set).
  if (winner && !locked.length) {
    onProgress?.(`Probando cambios de 3, 4 y 5 cartas contra ${FINAL_OPPONENTS} rivales`, 0.97);
    const squad = finalPolish(finalPolishCtx(winner.ctx, finalOpp, pool, true), winner.squad);
    if (squad.some((p, i) => p.id !== winner!.squad[i].id) && iconExcess(winner.ctx, squad) === 0) {
      winner = { ...winner, squad, option: finalOption(winner.ctx, squad, finalOpp) };
    }
  }
  onProgress?.('Listo', 1);
  if (!winner) {
    return {
      option: null, formation: candidates[0].ctx.formation, formationsTried: tried.length,
      message: `No se encontró una plantilla con química 33 y como máximo ${input.maxIcons} iconos.`,
    };
  }
  return { option: winner.option, formation: winner.ctx.formation, formationsTried: tried.length, message: lockedNote(winner.ctx, winner.squad) };
}

/** Rivals and seed to rank the card-swap alternatives with the generator's own score. */
export interface SlotRanking { opponents: FatalCard[][]; seed?: number }

/**
 * The best replacements for one slot keeping the other ten cards: candidates from the pool (so already within the OVR
 * limit) that can play the slot, do not repeat a real player, keep chemistry 33 and the icon limit. The card currently
 * in the slot is a candidate too (the "keep it" option), so the removed card is offered back. With `ranking`, the same
 * alternatives the generator's final polish tries are ordered by the generator's score (wins, margin, strength), so a
 * card offered above the generated one really plays better; without it, by slot value. For the card-swap helper: not
 * everyone owns every card, so this gives real alternatives for a position.
 */
export function bestForSlot(
  pool: readonly Player[], slots: readonly string[], squad: readonly Player[], slotIndex: number,
  bonuses: readonly Bonus[], mode: FatalMode, n: number, maxIcons = Number.POSITIVE_INFINITY, ranking?: SlotRanking,
): Player[] {
  const slot = slots[slotIndex];
  const current = squad[slotIndex];
  const w = slotWeights(slots, mode)[slotIndex];
  const usedBase = new Set(squad.filter((_, i) => i !== slotIndex).map((p) => p.baseId));
  const cands = pool.filter((p) => canPlay(p, slot) && !usedBase.has(p.baseId) && p.id !== current.id)
    .sort((a, b) => slotValue(b, w, bonuses) - slotValue(a, w, bonuses));
  const score = (s: readonly Player[]) => (ranking ? squadScore(mode, slots, s, bonuses, ranking.opponents, ranking.seed ?? DEFAULT_SEED) : 0);
  const ctx: PolishCtx = {
    slots, mode, bonuses, cands: slots.map((_, i) => (i === slotIndex ? cands : [])), value: (p) => slotValue(p, w, bonuses),
    lockedIds: new Set(), needChem33: true, maxIcons, score,
  };
  const keep = chemOf(slots, squad) === MAX_TEAM_CHEM && iconCount(squad) <= maxIcons;
  const alternatives = slotAlternatives(ctx, squad, slotIndex, ranking ? Math.max(n, SLOT_ALTERNATIVES) : n).map((s) => s[slotIndex]);
  // The removed card comes first (it was a valid pick), then the alternatives; ranked, everything by the score.
  const options = keep ? [current, ...alternatives] : alternatives;
  if (!ranking) return options.slice(0, n);
  const scored = options.map((c) => {
    const trial = squad.map((p, i) => (i === slotIndex ? c : p));
    // Like the generator's climb: a swap that frees a card beating another one kept in the squad goes below the rest.
    const freed = c.id !== current.id && freesDominator(ctx, trial, slotIndex, current);
    return { c, s: score(trial), cards: toFatalCards(slots, trial, bonuses), layer: freed ? 1 : 0 };
  });
  // A card that another option beats in everything it uses is never listed above that option (Pareto layers first).
  const beats = (a: (typeof scored)[number], b: (typeof scored)[number]) => dominanceGain(mode, slots, b.cards, a.cards) !== null;
  for (let changed = true; changed;) {
    changed = false;
    for (const b of scored) {
      const layer = Math.max(0, ...scored.filter((a) => a !== b && beats(a, b)).map((a) => a.layer + 1));
      if (layer > b.layer) { b.layer = layer; changed = true; }
    }
  }
  return scored.sort((a, b) => a.layer - b.layer || b.s - a.s).slice(0, n).map((x) => x.c);
}
