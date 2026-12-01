import type { Player } from '../data/types';
import { canPlay, computeChemistry, isHero, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { fitnessScore, makeRng, squadStrength, toFatalCards, winStats, type Bonus, type FatalCard, type FatalMode, type WinStats } from './fatal';
import { shownScore, shownStats, slotValue, slotWeights, squadScore } from './optimizerRivals';

/**
 * Pack search: several cards of a squad were removed; find the best sets of cards that fill ALL the empty slots so the
 * full eleven keeps chemistry 33 (no repeated real player, icon limit respected). Same score as the generator
 * (squadScore: simulated wins in Sim, peak stats in My Club) against the same rivals. Search = chemistry-33 seeds from
 * the leagues / nations of the squad, simulated annealing over single-slot swaps repaired back to chemistry 33 (only
 * the empty slots move; the kept cards are fixed), and one polish pass over the best packs.
 */
export interface PackSearchInput {
  pool: readonly Player[];
  slots: readonly string[];
  /** The squad with null in the empty slots (at least one). */
  squad: readonly (Player | null)[];
  bonuses: readonly Bonus[];
  mode: FatalMode;
  maxIcons?: number;
  /** The generator's rivals (Sim). */
  opponents: FatalCard[][];
  seed?: number;
  /** Annealing steps; default grows with the number of empty slots. */
  iterations?: number;
  /** Card ids no pack may use: the cards the user removed from this squad and the ones they do not own. */
  excludeIds?: readonly string[];
  /** How many packs to return (default 5). */
  count?: number;
  /**
   * The generator's final rivals and seed: the packs are ranked and their win rate shown on them, the same measure as
   * the squad's own win rate (so a pack and the squad can be compared). Without it, the search rivals are used.
   */
  shown?: { opponents: FatalCard[][]; seed: number };
}

export interface Pack {
  /** The empty slots, ascending, and the card chosen for each. */
  slotIndexes: number[];
  cards: Player[];
  /** The complete squad with the pack in place. */
  squad: Player[];
  /** The generator score the packs are ranked by. */
  score: number;
  stats: WinStats;
}

const DEFAULT_SEED = 27;
const DEFAULT_COUNT = 5;
const ITERATIONS_BASE = 300;
const ITERATIONS_PER_EMPTY = 350;
const TOP_PER_SLOT = 60;
const MATES_PER_KEY = 120;
const REPAIR_TRIES = 12;
const REPAIR_STEPS = 4;
const SEED_GROUPS = 10;
const RANDOM_SEEDS = 30;
const RESTARTS = 3;
const POLISH_PACKS = 4;
const POLISH_SCAN = 150;
const FINAL_REPEATS = 12;
/** Packs measured on the shown rivals per pack returned (the best by search score). */
const SHOWN_CANDIDATES_FACTOR = 3;
const PROGRESS_EVERY = 20;
const SHARE_ITERATIONS = 0.85;

interface Scored { cards: Player[]; fit: number }

interface Ctx {
  input: PackSearchInput;
  empties: number[];
  fixed: readonly (Player | null)[];
  usedBase: ReadonlySet<number>;
  iconRoom: number;
  cands: Player[][];
  seed: number;
  /** Cached evaluations by pack key: the same pack is never simulated twice. */
  archive: Map<string, Scored>;
}

const keyOf = (cards: readonly Player[]) => cards.map((p) => p.id).join('|');
const pick = <T,>(list: readonly T[], rng: () => number): T | undefined => list[Math.floor(rng() * list.length)];

function fill(ctx: Ctx, cards: readonly Player[]): Player[] {
  const squad = [...ctx.fixed] as Player[];
  ctx.empties.forEach((slot, k) => { squad[slot] = cards[k]; });
  return squad;
}

const chemTotal = (ctx: Ctx, cards: readonly Player[]) => computeChemistry(ctx.input.slots, fill(ctx, cards)).total;

/** Rules that do not need chemistry: distinct real players and the icon limit (the fixed cards are already excluded). */
function legal(ctx: Ctx, cards: readonly Player[]): boolean {
  return new Set(cards.map((p) => p.baseId)).size === cards.length && cards.filter(isIcon).length <= ctx.iconRoom;
}

/** Scores a legal chemistry-33 pack (cached); null when it breaks a rule. */
function evaluate(ctx: Ctx, cards: readonly Player[]): Scored | null {
  if (!legal(ctx, cards) || chemTotal(ctx, cards) !== MAX_TEAM_CHEM) return null;
  const key = keyOf(cards);
  const known = ctx.archive.get(key);
  if (known) return known;
  const { slots, bonuses, mode, opponents } = ctx.input;
  const scored = { cards: [...cards], fit: squadScore(mode, slots, fill(ctx, cards), bonuses, opponents, ctx.seed) };
  ctx.archive.set(key, scored);
  return scored;
}

/** Leagues and nations present among the cards, most frequent first (the chemistry groups worth joining). */
function groupKeys(cards: readonly Player[]): { league: number[]; nation: number[] } {
  const count = (key: (p: Player) => number) => {
    const m = new Map<number, number>();
    for (const p of cards) if (!isIcon(p)) m.set(key(p), (m.get(key(p)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };
  return { league: count((p) => p.leagueId), nation: count((p) => p.nationId) };
}

/** Cards for empty slot k that share a league / nation with the squad's main groups, or are icons / heroes. */
function matesFor(ctx: Ctx, k: number, cards: readonly Player[]): Player[] {
  const keys = groupKeys(cards);
  const leagues = new Set(keys.league.slice(0, 3));
  const nations = new Set(keys.nation.slice(0, 3));
  return ctx.cands[k].filter((p) => leagues.has(p.leagueId) || nations.has(p.nationId) || isIcon(p) || isHero(p)).slice(0, MATES_PER_KEY);
}

/** Replace the other empty slots' cards (weakest chemistry first) with mates while the team chemistry rises, until 33. */
function repair(ctx: Ctx, start: Player[], moved: number): Player[] | null {
  let cur = start;
  for (let step = 0; step <= REPAIR_STEPS; step++) {
    const chem = computeChemistry(ctx.input.slots, fill(ctx, cur));
    if (chem.total === MAX_TEAM_CHEM) return cur;
    if (step === REPAIR_STEPS) return null;
    const order = ctx.empties.map((slot, k) => ({ slot, k })).filter(({ k }) => k !== moved)
      .sort((a, b) => chem.players[a.slot].chem - chem.players[b.slot].chem);
    const squad = fill(ctx, cur);
    let fixed: Player[] | null = null;
    for (const { k } of order) {
      let tries = 0;
      for (const sub of matesFor(ctx, k, squad)) {
        if (cur.some((p, j) => j !== k && p.baseId === sub.baseId)) continue;
        if (++tries > REPAIR_TRIES) break;
        const trial = cur.map((p, j) => (j === k ? sub : p));
        if (legal(ctx, trial) && chemTotal(ctx, trial) > chem.total) { fixed = trial; break; }
      }
      if (fixed) break;
    }
    if (!fixed) return null;
    cur = fixed;
  }
  return null;
}

/** Greedy pack from one chemistry group (league or nation) plus icons / heroes, repaired up to 33; null if impossible. */
function groupSeed(ctx: Ctx, member: (p: Player) => boolean): Player[] | null {
  const taken = new Set<number>();
  let icons = 0;
  const cards: Player[] = [];
  for (let k = 0; k < ctx.empties.length; k++) {
    const found = ctx.cands[k].find((p) => !taken.has(p.baseId) && (icons < ctx.iconRoom || !isIcon(p)) && (member(p) || isIcon(p) || isHero(p)));
    if (!found) return null;
    cards.push(found);
    taken.add(found.baseId);
    if (isIcon(found)) icons += 1;
  }
  return chemTotal(ctx, cards) === MAX_TEAM_CHEM ? cards : repair(ctx, cards, -1);
}

function buildSeeds(ctx: Ctx, rng: () => number): Scored[] {
  const keys = groupKeys([...ctx.fixed.filter((p): p is Player => p !== null), ...ctx.cands.flatMap((c) => c.slice(0, 10))]);
  const cards: Player[][] = [];
  for (const league of keys.league.slice(0, SEED_GROUPS)) cards.push(groupSeed(ctx, (p) => p.leagueId === league) ?? []);
  for (const nation of keys.nation.slice(0, SEED_GROUPS)) cards.push(groupSeed(ctx, (p) => p.nationId === nation) ?? []);
  for (let n = 0; n < RANDOM_SEEDS; n++) {
    const random = ctx.cands.map((_, k) => pick(n % 2 ? ctx.cands[k].slice(0, TOP_PER_SLOT) : matesFor(ctx, k, ctx.fixed.filter((p): p is Player => p !== null)), rng));
    if (random.every((p): p is Player => p !== undefined)) cards.push(chemTotal(ctx, random as Player[]) === MAX_TEAM_CHEM ? (random as Player[]) : repair(ctx, random as Player[], -1) ?? []);
  }
  return cards.filter((c) => c.length > 0).map((c) => evaluate(ctx, c)).filter((s): s is Scored => s !== null);
}

/** One annealing walk over single-slot swaps; every legal chemistry-33 pack visited stays in the archive. */
function anneal(ctx: Ctx, start: Scored, steps: number, rng: () => number, tick: () => boolean): void {
  let cur = start;
  const fixedCards = ctx.fixed.filter((p): p is Player => p !== null);
  for (let it = 0; it < steps; it++) {
    if (tick()) return;
    const k = Math.floor(rng() * ctx.empties.length);
    const sub = pick(rng() < 0.5 ? ctx.cands[k].slice(0, TOP_PER_SLOT) : matesFor(ctx, k, [...fixedCards, ...cur.cards]), rng);
    if (!sub || cur.cards.some((p) => p.id === sub.id)) continue;
    let next: Player[] | null = cur.cards.map((p, j) => (j === k ? sub : p));
    if (!legal(ctx, next)) continue;
    if (chemTotal(ctx, next) !== MAX_TEAM_CHEM) next = repair(ctx, next, k);
    const scored = next ? evaluate(ctx, next) : null;
    if (!scored) continue;
    const temp = 0.02 * (1 - it / steps) + 1e-4;
    if (scored.fit >= cur.fit || rng() < Math.exp((scored.fit - cur.fit) / temp)) cur = scored;
  }
}

/** For the best packs: try every single-slot swap among the top cards of that slot (no repair needed to be valid). */
function polish(ctx: Ctx, tick: () => boolean): void {
  const best = [...ctx.archive.values()].sort((a, b) => b.fit - a.fit).slice(0, POLISH_PACKS);
  for (const base of best) {
    for (let k = 0; k < ctx.empties.length; k++) {
      for (const sub of ctx.cands[k].slice(0, POLISH_SCAN)) {
        if (tick()) return;
        if (sub.id === base.cards[k].id) continue;
        evaluate(ctx, base.cards.map((p, j) => (j === k ? sub : p)));
      }
    }
  }
}

const differing = (a: readonly Player[], b: readonly Player[]) => a.filter((p, i) => p.id !== b[i].id).length;

/**
 * Best `count` packs, best first, kept apart: a pack is skipped while it shares too many cards with a better one
 * (with 3+ empty slots two packs must differ in at least 2 cards; with 2, in at least 1 — always distinct), and if that
 * leaves fewer than `count`, the best of the skipped ones fill in.
 */
export function diversePacks(sorted: readonly Scored[], count: number, empties: number): Scored[] {
  const need = empties >= 3 ? 2 : 1;
  const chosen: Scored[] = [];
  for (const s of sorted) if (chosen.length < count && chosen.every((c) => differing(c.cards, s.cards) >= need)) chosen.push(s);
  for (const s of sorted) if (chosen.length < count && !chosen.includes(s)) chosen.push(s);
  return chosen.sort((a, b) => b.fit - a.fit);
}

/** The best packs for the empty slots of `input.squad` (fewer than asked, or none, when not enough valid ones exist). */
export function searchPacks(input: PackSearchInput, onProgress?: (fraction: number) => void, shouldStop?: () => boolean): Pack[] {
  const { pool, slots, squad, bonuses, mode } = input;
  const empties = squad.map((p, i) => (p === null ? i : -1)).filter((i) => i >= 0);
  const fixedCards = squad.filter((p): p is Player => p !== null);
  const weights = slotWeights(slots, mode);
  const usedBase = new Set(fixedCards.map((p) => p.baseId));
  const excluded = new Set(input.excludeIds ?? []);
  const cands = empties.map((slot) => pool.filter((p) => !excluded.has(p.id) && canPlay(p, slots[slot]) && !usedBase.has(p.baseId))
    .sort((a, b) => slotValue(b, weights[slot], bonuses) - slotValue(a, weights[slot], bonuses)));
  if (!empties.length || cands.some((c) => c.length === 0)) return [];
  const seed = input.seed ?? DEFAULT_SEED;
  const ctx: Ctx = {
    input, empties, fixed: squad, usedBase, cands, seed, archive: new Map(),
    iconRoom: Math.max(0, (input.maxIcons ?? Number.POSITIVE_INFINITY) - fixedCards.filter(isIcon).length),
  };
  const total = input.iterations ?? ITERATIONS_BASE + ITERATIONS_PER_EMPTY * empties.length;
  let done = 0;
  const tick = () => {
    done += 1;
    if (done % PROGRESS_EVERY === 0) onProgress?.(Math.min(0.97, done / (total + 1)));
    return shouldStop?.() ?? false;
  };

  const rng = makeRng(seed);
  const seeds = buildSeeds(ctx, rng).sort((a, b) => b.fit - a.fit);
  if (shouldStop?.() || !seeds.length) return [];
  const steps = Math.round((total * SHARE_ITERATIONS) / RESTARTS);
  for (let r = 0; r < RESTARTS; r++) anneal(ctx, seeds[Math.min(r, seeds.length - 1)], steps, rng, tick);
  polish(ctx, tick);
  if (shouldStop?.()) return [];

  const sorted = [...ctx.archive.values()].sort((a, b) => b.fit - a.fit);
  const count = input.count ?? DEFAULT_COUNT;
  // More candidates than asked, measured on the shown rivals: the best `count` of them, in the order the list shows.
  const chosen = diversePacks(sorted, count * SHOWN_CANDIDATES_FACTOR, empties.length);
  onProgress?.(1);
  return chosen.map((s) => toPack(ctx, s)).sort((a, b) => b.score - a.score).slice(0, count);
}

/** A found pack with its win rate and score: on the shown rivals when given (as the squad's own), else the search ones. */
function toPack(ctx: Ctx, s: Scored): Pack {
  const { slots, bonuses, mode, shown } = ctx.input;
  const full = fill(ctx, s.cards);
  if (shown) {
    const stats = shownStats(mode, slots, full, bonuses, shown.opponents, shown.seed);
    return { slotIndexes: ctx.empties, cards: s.cards, squad: full, score: shownScore(mode, slots, full, bonuses, shown.opponents, shown.seed), stats };
  }
  const cards = toFatalCards(slots, full, bonuses);
  const stats = winStats(mode, cards, ctx.input.opponents, ctx.seed + 7, FINAL_REPEATS);
  const score = mode === 'myclub' ? s.fit : fitnessScore(stats, squadStrength(mode, slots, cards));
  return { slotIndexes: ctx.empties, cards: s.cards, squad: full, score, stats };
}
