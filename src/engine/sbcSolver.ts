import type { Formation, Player, Sbc, SbcCondition } from '../data/types';
import { canPlay, computeChemistry, isHero, isIcon } from './chemistry';
import { makeRng } from './fatal';
import { distinctCount, evaluateSbc, isSpecialCard, playerBaseId, type DistinctKind } from './sbcConditions';
import {
  poolText, ratingBand, RATING_BANDS, requiredSpecials, stagesFor, tierPool, withSpecialCap, type OptionOrder, type PlainTier,
} from './sbcPools';
import {
  cardCost, cardFilter, isFreeExchange, isPerCardCondition, needsChemistry, scoreSquad, slotsFor, squadCost,
  type ConditionGap, type SquadScore,
} from './sbcModel';
import { cheapestDescent } from './sbcDescent';
import { teamRating } from './teamRating';

/**
 * SBC solver: finds the squads that meet every condition of an SBC, in three options (see sbcPools for the pools):
 *  - "gold" (option 1): the lowest team rating using only gold 75-88; if that is impossible the pool widens to silver,
 *    bronze, gold 89+ and, last, special cards. The FIRST pool with a valid squad wins;
 *  - "low" (option 2): the same with the pools bronze -> silver -> gold 75-88 -> gold 89+ -> specials;
 *  - "alt" (option 3): a valid squad that reuses none of the cards of the other two (same pools as option 1).
 * Special cards: exactly the minimum the SBC asks for (none when it asks for none), more only when the SBC is impossible
 * otherwise (then the fewest possible). Simulated annealing over single-card replacements and swaps with a penalty for
 * unmet conditions; moves are steered by the condition that is currently failing. Every returned squad is re-checked
 * with evaluateSbc (exact game rules), so a solution is never shown unless it really completes the SBC.
 */
/** `both` = options 1 and 2 are the same squad. */
export type SolutionKind = 'gold' | 'low' | 'both' | 'alt';
export interface SbcSolution {
  players: Player[]; chemistry: number; rating: number; cost: number; kind: SolutionKind;
  /** Spanish description of the pool the squad was found in (e.g. "solo oros 75-88"). */
  pool: string;
  /** Cards (real players) shared with the other options: only an alternative that could not avoid them has any. */
  reused: number;
}
export interface SbcSolveResult { slots: string[]; solutions: SbcSolution[]; message: string | null; unmet: ConditionGap[] }
export interface SolveOptions { seed?: number; iterations?: number; onProgress?: (fraction: number) => void }

const MAX_SOLUTIONS = 3;
/** Cost units added to the alternative's energy per player (baseId) it shares with the squads already chosen. */
const SHARED_PLAYER_COST = 400;
export const DEFAULT_ITERATIONS = 36_000;
/** Seed of every search when the caller gives none (the app never does): the solver is deterministic. */
export const DEFAULT_SEED = 27;
/** Squads this small (without chemistry) are solved directly: the cheapest cards that qualify. */
const SMALL_SQUAD = 5;
const SEED_GROUPS = 8;
const OUT_OF_POSITION_RATE = 0.04;
/** Share of the cheaper moves that jump to a much lower card instead of 1–6 points lower. */
const DEEP_DROP_RATE = 0.3;
interface AnnealConfig { lambda: number; t0: number; tMin: number; costWeight: number }
const SEARCH: AnnealConfig = { lambda: 60, t0: 30, tMin: 0.2, costWeight: 1 };
const REFINE: AnnealConfig = { lambda: 250, t0: 5, tMin: 0.05, costWeight: 1 };
/** Hard SBCs (no squad found yet): look for any valid squad first, almost ignoring the price; REFINE then makes it cheaper. */
const FEASIBLE: AnnealConfig = { lambda: 60, t0: 40, tMin: 0.3, costWeight: 0.02 };
const HARD_RESTARTS = 8;
/** Extra independent searches for the lowest-rating option, each this share of the iterations. */
const LOW_CHAINS = 6;
const LOW_CHAIN_SHARE = 0.5;
const SMALL_POOL = 2500;
const LOW_CHAINS_SMALL_POOL = 10;
/** Cheapest archived squads improved by the exact descent at the end. */
const DESCENT_STARTS = 5;
/** Descent starts differ from each other in at least this many players. */
const DESCENT_MIN_DIFFERENT = 3;
const MAX_SQUAD_CHEM = 33;
const HARD_ITERATIONS = 120_000;
/** Extra searches for puzzles that needed restarts to find any valid squad (each a share of HARD_ITERATIONS). */
const HARD_EXTRA_CHAINS = 3;
const HARD_EXTRA_SHARE = 0.5;
/** Fewer valid squads than this after the first search marks a tight puzzle (it gets the extra searches too). */
const TIGHT_ARCHIVE = 300;

type Squad = Player[];
type Kind = 'nation' | 'league' | 'club' | 'color' | 'player' | 'special' | 'iconHero' | 'clubNation';

const KEY: Readonly<Record<Kind, (p: Player) => string | number>> = {
  nation: (p) => p.nationId,
  league: (p) => p.leagueId,
  club: (p) => p.clubId,
  color: (p) => p.color,
  player: (p) => p.baseId,
  special: (p) => (isSpecialCard(p) ? 1 : 0),
  iconHero: (p) => (isIcon(p) || isHero(p) ? 1 : 0),
  // Same club AND nation (so same league too): a pair of these already gives each other 3 chemistry with one icon.
  clubNation: (p) => `${p.clubId}:${p.nationId}`,
};
const ENTITY_KIND: Readonly<Record<string, Kind>> = { nation: 'nation', league: 'league', club: 'club', color: 'color', player: 'player' };
/** The value an entity condition asks for: a card type name, a real player's baseId or a nation / league / club id. */
const entityKey = (kind: Kind, attr: string): string | number =>
  (kind === 'color' ? attr : kind === 'player' ? playerBaseId(attr) : Number(attr));
const DISTINCT_KIND: Readonly<Record<string, Kind>> = { nations: 'nation', leagues: 'league', clubs: 'club', colors: 'color' };
const CHEM_KINDS: readonly Kind[] = ['league', 'club', 'nation'];

interface Index { slots: string[]; all: Player[]; bySlot: Player[][]; cache: Map<string, Player[]> }

const byRating = (a: Player, b: Player) => a.rating - b.rating || cardCost(a) - cardCost(b) || (a.id < b.id ? -1 : 1);

function buildIndex(pool: readonly Player[], slots: readonly string[], chem: boolean): Index {
  const all = [...pool].sort(byRating);
  const bySlot = slots.map((s) => {
    const fit = chem ? all.filter((p) => canPlay(p, s)) : all;
    return fit.length ? fit : all;
  });
  return { slots: [...slots], all, bySlot, cache: new Map() };
}

/** Candidates for a slot (-1 = any position) sharing a key value, sorted by rating; cached. */
function sub(ix: Index, slot: number, kind: Kind, key: string | number): Player[] {
  const k = `${slot}|${kind}|${key}`;
  let list = ix.cache.get(k);
  if (!list) {
    list = (slot < 0 ? ix.all : ix.bySlot[slot]).filter((p) => KEY[kind](p) === key);
    ix.cache.set(k, list);
  }
  return list;
}

function lowerBound(list: readonly Player[], rating: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].rating < rating) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type Rng = () => number;
const randInt = (rng: Rng, n: number) => Math.floor(rng() * n);
const pickLow = (list: readonly Player[], rng: Rng): Player | undefined =>
  list.length ? list[Math.floor(rng() * rng() * list.length)] : undefined;
function pickRange(list: readonly Player[], lo: number, hi: number, rng: Rng): Player | undefined {
  const a = lowerBound(list, lo);
  const b = lowerBound(list, hi + 1);
  return a < b ? list[a + randInt(rng, b - a)] : undefined;
}

const fits = (squad: Squad, i: number, p: Player) => squad.every((q, j) => j === i || q.baseId !== p.baseId);
const replaceAt = (squad: Squad, i: number, p: Player | undefined): Squad | null =>
  p && p !== squad[i] && fits(squad, i, p) ? squad.map((q, j) => (j === i ? p : q)) : null;
const randomWhere = (squad: Squad, pred: (p: Player) => boolean, rng: Rng): number => {
  const idx = squad.map((p, i) => (pred(p) ? i : -1)).filter((i) => i >= 0);
  return idx.length ? idx[randInt(rng, idx.length)] : -1;
};
const slotList = (ix: Index, i: number, rng: Rng) => (rng() < OUT_OF_POSITION_RATE ? ix.all : ix.bySlot[i]);
const listFor = (ix: Index, i: number, kind: Kind, key: string | number, rng: Rng) =>
  sub(ix, rng() < OUT_OF_POSITION_RATE ? -1 : i, kind, key);

/** Same rating ±spread if possible (keeps the team rating), else the cheapest of the list. */
const nearOrLow = (list: readonly Player[], rating: number, spread: number, rng: Rng) =>
  pickRange(list, rating - spread, rating + spread, rng) ?? pickLow(list, rng);

/** Replace card j with one of the same club and nation as card i (the pair then links on all three: club, nation, league). */
function pairUp(ix: Index, squad: Squad, i: number, rng: Rng): Squad | null {
  const others = squad.map((_, j) => j).filter((j) => j !== i && KEY.clubNation(squad[j]) !== KEY.clubNation(squad[i]));
  if (!others.length) return null;
  const j = others[randInt(rng, others.length)];
  return replaceAt(squad, j, nearOrLow(sub(ix, j, 'clubNation', KEY.clubNation(squad[i])), squad[j].rating, 4, rng));
}

function entityMove(ix: Index, squad: Squad, gap: ConditionGap, kind: Kind, rng: Rng): Squad | null {
  const key = entityKey(kind, gap.cond.attr ?? '');
  const has = (p: Player) => KEY[kind](p) === key;
  const needMore = gap.value < (gap.cond.value ?? 0);
  const i = randomWhere(squad, needMore ? (p) => !has(p) : has, rng);
  if (i < 0) return null;
  if (needMore) {
    const placed = replaceAt(squad, i, nearOrLow(listFor(ix, i, kind, key, rng), squad[i].rating, 3, rng));
    // A lone card of a required nation / club usually breaks the chemistry: half the time bring a club+nation mate too.
    return placed && rng() < 0.5 ? pairUp(ix, placed, i, rng) ?? placed : placed;
  }
  for (let t = 0; t < 12; t++) {
    const p = pickRange(slotList(ix, i, rng), squad[i].rating - 3, squad[i].rating + 3, rng);
    if (p && !has(p)) return replaceAt(squad, i, p);
  }
  return null;
}

function distinctMove(ix: Index, squad: Squad, gap: ConditionGap, kind: Kind, rng: Rng): Squad | null {
  const keys = squad.map(KEY[kind]);
  const countOf = (k: string | number) => keys.filter((x) => x === k).length;
  if (gap.value < (gap.cond.value ?? 0)) {
    const i = randomWhere(squad, (p) => countOf(KEY[kind](p)) > 1, rng);
    if (i < 0) return null;
    for (let t = 0; t < 15; t++) {
      const p = pickRange(slotList(ix, i, rng), squad[i].rating - 4, squad[i].rating + 4, rng) ?? pickLow(ix.bySlot[i], rng);
      if (p && !keys.includes(KEY[kind](p))) return replaceAt(squad, i, p);
    }
    return null;
  }
  const i = randomWhere(squad, (p) => countOf(KEY[kind](p)) === 1, rng);
  if (i < 0) return null;
  const mate = squad[(i + 1 + randInt(rng, squad.length - 1)) % squad.length];
  return replaceAt(squad, i, nearOrLow(listFor(ix, i, kind, KEY[kind](mate), rng), squad[i].rating, 3, rng));
}

function flagMove(ix: Index, squad: Squad, gap: ConditionGap, kind: Kind, rng: Rng): Squad | null {
  const want = gap.value < (gap.cond.value ?? 0) ? 1 : 0;
  const i = randomWhere(squad, (p) => KEY[kind](p) !== want, rng);
  if (i < 0) return null;
  return replaceAt(squad, i, nearOrLow(listFor(ix, i, kind, want, rng), squad[i].rating, 2, rng));
}

function ratingMove(ix: Index, squad: Squad, rng: Rng): Squad | null {
  let i = 0;
  squad.forEach((p, j) => { if (p.rating < squad[i].rating || (p.rating === squad[i].rating && rng() < 0.5)) i = j; });
  const cur = squad[i];
  const kind = CHEM_KINDS[randInt(rng, CHEM_KINDS.length)];
  const list = rng() < 0.5 ? listFor(ix, i, kind, KEY[kind](cur), rng) : slotList(ix, i, rng);
  return replaceAt(squad, i, pickRange(list, cur.rating + 1, cur.rating + 5, rng));
}

function chemMove(ix: Index, squad: Squad, rng: Rng): Squad | null {
  const chem = computeChemistry(ix.slots, squad).players;
  let i = randInt(rng, squad.length);
  chem.forEach((c, j) => { if (c.chem < chem[i].chem || (c.chem === chem[i].chem && rng() < 0.4)) i = j; });
  const r = rng();
  if (r < 0.35) return pairUp(ix, squad, i, rng);
  if (r < 0.55) {
    // Move the weak card next to a well-linked one instead: replace it with a club+nation mate of another card.
    const k = randomWhere(squad, (p) => p !== squad[i] && !isIcon(p) && !isHero(p), rng);
    if (k >= 0) return replaceAt(squad, i, nearOrLow(sub(ix, i, 'clubNation', KEY.clubNation(squad[k])), squad[i].rating, 4, rng));
  }
  return mateMove(ix, squad, i, rng);
}

function mateMove(ix: Index, squad: Squad, i: number, rng: Rng): Squad | null {
  const mate = squad[(i + 1 + randInt(rng, squad.length - 1)) % squad.length];
  const kind = CHEM_KINDS[randInt(rng, CHEM_KINDS.length)];
  return replaceAt(squad, i, nearOrLow(sub(ix, i, kind, KEY[kind](mate)), squad[i].rating, 3, rng));
}

function repairMove(ix: Index, squad: Squad, gap: ConditionGap, rng: Rng): Squad | null {
  const t = gap.cond.type;
  if (t === 'rating') return ratingMove(ix, squad, rng);
  if (t === 'chemistry') return chemMove(ix, squad, rng);
  if (ENTITY_KIND[t]) return entityMove(ix, squad, gap, ENTITY_KIND[t], rng);
  if (DISTINCT_KIND[t]) return distinctMove(ix, squad, gap, DISTINCT_KIND[t], rng);
  if (t === 'special_cards') return flagMove(ix, squad, gap, 'special', rng);
  if (t === 'icons_and_heroes') return flagMove(ix, squad, gap, 'iconHero', rng);
  return null;
}

function cheaperMove(ix: Index, squad: Squad, rng: Rng, deep: boolean): Squad | null {
  const a = randInt(rng, squad.length);
  const b = randInt(rng, squad.length);
  const i = cardCost(squad[a]) >= cardCost(squad[b]) ? a : b;
  const cur = squad[i];
  const kind = CHEM_KINDS[randInt(rng, CHEM_KINDS.length)];
  const list = rng() < 0.7 ? sub(ix, i, kind, KEY[kind](cur)) : ix.bySlot[i];
  // Sometimes a deep drop (a 78 for a 51 bronze of the same league / nation / club), biased to the lowest ratings.
  if (deep && rng() < DEEP_DROP_RATE) return replaceAt(squad, i, pickLow(list.slice(0, lowerBound(list, cur.rating)), rng));
  return replaceAt(squad, i, pickRange(list, cur.rating - 6, cur.rating - 1, rng) ?? pickRange(list, cur.rating, cur.rating, rng));
}

function swapMove(squad: Squad, rng: Rng): Squad | null {
  const i = randInt(rng, squad.length);
  const j = randInt(rng, squad.length);
  if (i === j) return null;
  return squad.map((p, k) => (k === i ? squad[j] : k === j ? squad[i] : p));
}

function propose(ix: Index, squad: Squad, score: SquadScore, rng: Rng, deep: boolean): Squad | null {
  const r = rng();
  if (score.gaps.length && r < 0.5) return repairMove(ix, squad, score.gaps[randInt(rng, score.gaps.length)], rng);
  if (r < 0.75) return cheaperMove(ix, squad, rng, deep);
  if (r < 0.93) return mateMove(ix, squad, randInt(rng, squad.length), rng);
  return swapMove(squad, rng);
}

interface Search {
  sbc: Sbc;
  ix: Index;
  /** Replaced on each hard-SBC restart. */
  rng: Rng;
  /** Feasible squads found so far, keyed by their sorted card ids (cost = lowest-rating price). */
  archive: Map<string, { squad: Squad; cost: number }>;
  tick: () => void;
}

const squadKey = (squad: Squad) => squad.map((p) => p.id).sort().join('|');
/** How many of the squad's players (by baseId) already appear in any of the `avoid` squads. */
function reused(squad: Squad, avoid: readonly Squad[]): number {
  if (!avoid.length) return 0;
  const ids = new Set(avoid.flatMap((a) => a.map((p) => p.baseId)));
  return squad.filter((p) => ids.has(p.baseId)).length;
}

/** Simulated annealing; records every feasible squad. `avoid` adds a soft price for reusing those squads' players. Returns the last state. */
function anneal(st: Search, start: Squad, iterations: number, cfg: AnnealConfig, avoid: readonly Squad[]): Squad {
  const energy = (s: SquadScore, squad: Squad) =>
    cfg.costWeight * s.cost + cfg.lambda * s.penalty + SHARED_PLAYER_COST * reused(squad, avoid);
  // Deep drops only when the price matters (not while just looking for any valid squad: they break chemistry).
  const deep = cfg.costWeight >= 1;
  let cur = start;
  let curScore = scoreSquad(st.sbc.conditions, st.ix.slots, cur);
  let curE = energy(curScore, cur);
  for (let it = 0; it < iterations; it++) {
    st.tick();
    const next = propose(st.ix, cur, curScore, st.rng, deep);
    if (!next) continue;
    const s = scoreSquad(st.sbc.conditions, st.ix.slots, next);
    const e = energy(s, next);
    const temp = cfg.t0 * (1 - it / iterations) ** 2 + cfg.tMin;
    if (e > curE && st.rng() >= Math.exp((curE - e) / temp)) continue;
    cur = next;
    curScore = s;
    curE = e;
    if (s.penalty === 0) st.archive.set(squadKey(cur), { squad: cur, cost: s.cost });
  }
  return cur;
}

/** Greedy squad: per slot (scarcest first) the cheapest card at or above `minRating` matching `prefer`. */
function greedy(ix: Index, minRating: number, prefer: (p: Player) => boolean): Squad {
  const order = ix.slots.map((_, i) => i).sort((a, b) => ix.bySlot[a].length - ix.bySlot[b].length);
  const squad: (Player | null)[] = ix.slots.map(() => null);
  const used = new Set<number>();
  for (const i of order) {
    const list = ix.bySlot[i];
    const from = lowerBound(list, minRating);
    const ok = (p: Player) => !used.has(p.baseId);
    const pick = list.slice(from).find((p) => ok(p) && prefer(p)) ?? list.slice(from).find(ok) ?? list.find(ok) ?? ix.all.find(ok);
    if (!pick) throw new Error('no card available for the squad');
    squad[i] = pick;
    used.add(pick.baseId);
  }
  return squad as Squad;
}

function topKeys(ix: Index, kind: Kind, n: number): (string | number)[] {
  const freq = new Map<string | number, number>();
  for (const p of ix.all) if (!isIcon(p)) freq.set(KEY[kind](p), (freq.get(KEY[kind](p)) ?? 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

function bestSeed(st: Search): Squad {
  const ratingCond = st.sbc.conditions.find((c) => c.type === 'rating');
  const minRating = ratingCond ? (ratingCond.value ?? 0) - 2 : 0;
  const seeds = [greedy(st.ix, minRating, () => true)];
  for (const kind of CHEM_KINDS) {
    for (const key of topKeys(st.ix, kind, SEED_GROUPS)) seeds.push(greedy(st.ix, minRating, (p) => KEY[kind](p) === key));
  }
  const energy = (s: Squad) => { const sc = scoreSquad(st.sbc.conditions, st.ix.slots, s); return sc.cost + SEARCH.lambda * sc.penalty; };
  return seeds.reduce((best, s) => (energy(s) < energy(best) ? s : best));
}

const toSolution = (slots: readonly string[], squad: Squad, kind: SolutionKind, pool: string, others: readonly Squad[] = []): SbcSolution => ({
  players: squad, chemistry: computeChemistry(slots, squad).total, rating: teamRating(squad.map((p) => p.rating)),
  cost: squadCost(squad), kind, pool, reused: reused(squad, others),
});

/**
 * Order of the squads of an option: the lowest team rating, then the lowest total card cost (balanced squads, special cards
 * as low as possible, see sbcModel `cardCost`), then the lowest top card (fewer peaks).
 */
const COST_PRECISION = 1000;
const lowKey = (e: { squad: Squad; cost: number }): [number, number, number] => [
  teamRating(e.squad.map((p) => p.rating)), Math.round(e.cost * COST_PRECISION), Math.max(...e.squad.map((p) => p.rating)),
];
const compareKeys = (a: readonly number[], b: readonly number[]): number => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};
const compareLow = (a: { squad: Squad; cost: number }, b: { squad: Squad; cost: number }) => compareKeys(lowKey(a), lowKey(b));

/** Best archived squad that completes the SBC: the fewest players shared with `avoid`, then the `compareLow` order. */
function pickNext(st: Search, avoid: readonly Squad[] = []): Squad | null {
  const ranked = [...st.archive.values()]
    .map((e) => ({ e, shared: reused(e.squad, avoid) }))
    .sort((a, b) => a.shared - b.shared || compareLow(a.e, b.e));
  return ranked.find(({ e }) => evaluateSbc(st.sbc.conditions, st.ix.slots, e.squad).ok)?.e.squad ?? null;
}

/**
 * Extra searches for the lowest-rating squad: one annealing run lands in one valley, and which one depends on luck.
 * Each chain has its own random stream; even chains start hot from the greedy seed (new valleys), odd ones refine the
 * best squad found so far. Every feasible squad joins the shared archive, so the best of all chains wins.
 */
function lowChains(st: Search, seedSquad: Squad, iterations: number, seed: number): void {
  const steps = Math.round(iterations * LOW_CHAIN_SHARE);
  // Small pools (one club, one nation…) search fast and have few, far-apart valleys: more independent chains there.
  const chains = st.ix.all.length <= SMALL_POOL ? LOW_CHAINS_SMALL_POOL : LOW_CHAINS;
  for (let c = 0; c < chains; c++) {
    st.rng = makeRng(seed + 104_729 * (c + 1));
    if (c % 2 === 0) {
      const found = anneal(st, seedSquad, Math.round(steps * 0.6), SEARCH, []);
      anneal(st, pickNext(st) ?? found, Math.round(steps * 0.4), REFINE, []);
    } else {
      anneal(st, pickNext(st) ?? seedSquad, steps, REFINE, []);
    }
  }
}

/**
 * Puzzles where even a valid squad is hard to find (the first search found none): each valid squad found lies in its own
 * valley. A few more independent searches for valid squads, each refined, give the descent several valleys to start from.
 */
function hardChains(st: Search, seedSquad: Squad, iterations: number, seed: number): void {
  for (let c = 0; c < HARD_EXTRA_CHAINS; c++) {
    st.rng = makeRng(seed + 15_485_863 * (c + 1));
    const found = anneal(st, seedSquad, Math.round(HARD_ITERATIONS * HARD_EXTRA_SHARE), FEASIBLE, []);
    anneal(st, found, Math.round(iterations * 0.4), REFINE, []);
  }
}

/**
 * The best squads found so far, each improved by the exact one- and two-card descent (sbcDescent); the results join the
 * archive, so the option can only get better.
 */
function descendLowest(st: Search): void {
  // Starts from different valleys: the best squad, then the next best ones that differ in several cards.
  const ranked = [...st.archive.values()].sort(compareLow);
  const starts: { squad: Squad }[] = [];
  for (const e of ranked) {
    if (starts.length === DESCENT_STARTS) break;
    const ids = new Set(e.squad.map((p) => p.baseId));
    const distinct = starts.every((s) => s.squad.filter((p) => !ids.has(p.baseId)).length >= DESCENT_MIN_DIFFERENT);
    if (distinct && evaluateSbc(st.sbc.conditions, st.ix.slots, e.squad).ok) starts.push(e);
  }
  // With some chemistry to spare (e.g. "min 30"), a cheap card out of position can be worth it: try every card then
  // (only for small pools — one club, one nation… — where it matters and stays fast).
  const chem = st.sbc.conditions.find((c) => c.type === 'chemistry');
  const spare = !chem || chem.op === 'max' || (chem.value ?? 0) < MAX_SQUAD_CHEM;
  const bySlot = spare && st.ix.all.length <= SMALL_POOL ? st.ix.slots.map(() => st.ix.all) : st.ix.bySlot;
  for (const e of starts) {
    const squad = cheapestDescent({ conditions: st.sbc.conditions, slots: st.ix.slots, bySlot }, e.squad);
    st.archive.set(squadKey(squad), { squad, cost: squadCost(squad) });
  }
}

/** Everything an option search needs; `pool` = tradable cards that pass the per-card filters of the SBC. */
interface Ctx { sbc: Sbc; slots: string[]; pool: Player[]; needed: number; seed: number; iterations: number; tick: () => void }
/** A squad and the pool it was found in. */
interface Found { squad: Squad; pool: string; stage: number }
interface SearchOptions { restarts: number; restartIterations: number; improve: boolean; avoid: readonly Squad[] }

/** Restarts looking for a valid squad in a pool that may well be infeasible (the next, wider pool is tried then). */
const PROBE_RESTARTS = 2;
/** Probe restarts are shorter than the hard ones of the last pool. */
const PROBE_ITERATIONS = HARD_ITERATIONS / 2;
const DISTINCT_TYPES: readonly DistinctKind[] = ['colors', 'nations', 'leagues', 'clubs'];
const ALL_PLAIN: ReadonlySet<PlainTier> = new Set<PlainTier>(['bronze', 'silver', 'goldLow', 'goldHigh']);

/** Cheap necessary conditions: enough different players, and a team rating the best cards can reach. */
function canReach(cards: readonly Player[], size: number, conditions: readonly SbcCondition[]): boolean {
  const best = new Map<number, number>();
  for (const p of cards) best.set(p.baseId, Math.max(best.get(p.baseId) ?? 0, p.rating));
  if (best.size < size) return false;
  for (const c of conditions) {
    if ((c.op === 'min' || c.op === 'exactly') && DISTINCT_TYPES.includes(c.type as DistinctKind)
      && distinctCount(cards as Player[], c.type as DistinctKind) < (c.value ?? 0)) return false;
  }
  const rating = conditions.find((c) => c.type === 'rating' && c.op !== 'max');
  if (!rating) return true;
  const top = [...best.values()].sort((a, b) => b - a).slice(0, size);
  return teamRating(top) >= (rating.value ?? 0);
}

/** Refines a valid squad: exact descent and extra chains for the lowest rating (skipped when avoiding other squads). */
function improve(st: Search, first: Squad, seedSquad: Squad, ctx: Ctx, hard: boolean, avoid: readonly Squad[]): Squad {
  anneal(st, first, Math.round(ctx.iterations * 0.4), REFINE, avoid);
  if (avoid.length) {
    anneal(st, pickNext(st, avoid) ?? first, Math.round(ctx.iterations * 0.4), REFINE, avoid);
    return pickNext(st, avoid) ?? first;
  }
  lowChains(st, seedSquad, ctx.iterations, ctx.seed);
  if (hard) hardChains(st, seedSquad, ctx.iterations, ctx.seed);
  descendLowest(st);
  return pickNext(st) ?? first;
}

/**
 * The lowest-rating squad made of `cards` with at most `cap` special cards (null = no cap), or null when none is found.
 * With `improve` false it only checks that a valid squad exists.
 */
function searchPool(ctx: Ctx, cards: readonly Player[], cap: number | null, o: SearchOptions): Squad | null {
  const sbc = withSpecialCap(ctx.sbc, cap);
  const usable = cards.filter(cardFilter(sbc.conditions, ctx.slots.length));
  if (!canReach(usable, ctx.slots.length, sbc.conditions)) return null;
  const st: Search = { sbc, ix: buildIndex(usable, ctx.slots, needsChemistry(sbc)), rng: makeRng(ctx.seed), archive: new Map(), tick: ctx.tick };
  const seedSquad = bestSeed(st);
  let searched = anneal(st, seedSquad, Math.round(ctx.iterations * 0.6), SEARCH, []);
  // A tight puzzle (few valid squads in the whole first search) gets the extra chains too.
  const tight = st.archive.size < TIGHT_ARCHIVE;
  let restarts = 0;
  for (let r = 0; r < o.restarts && !pickNext(st); r++) {
    restarts += 1;
    st.rng = makeRng(ctx.seed + 7919 * (r + 1));
    searched = anneal(st, r % 2 ? searched : seedSquad, o.restartIterations, FEASIBLE, []);
  }
  const first = pickNext(st);
  if (!first || !o.improve) return first;
  return improve(st, first, seedSquad, ctx, restarts > 0 || tight, o.avoid);
}

/**
 * The squad of an option: the first pool (in the option's order) that holds a valid squad, with the special cards the SBC
 * asks for and no more. Only when no such pool works the specials are opened up, as few as possible.
 */
function runStages(ctx: Ctx, order: OptionOrder, cards: readonly Player[], avoid: readonly Squad[], from = 0): Found | null {
  const stages = stagesFor(order);
  const hard = { restarts: HARD_RESTARTS, restartIterations: HARD_ITERATIONS, improve: true, avoid };
  const probe = { restarts: PROBE_RESTARTS, restartIterations: PROBE_ITERATIONS, improve: true, avoid };
  for (let i = from; i < stages.length; i++) {
    const pool = tierPool(cards, stages[i], ctx.needed > 0);
    // Inside one pool, first only cards close to the team rating the SBC asks for, widening the band step by step.
    for (let b = 0; b < RATING_BANDS.length; b++) {
      const band = ratingBand(ctx.sbc.conditions, RATING_BANDS[b]);
      const lastTry = i === stages.length - 1 && (b === RATING_BANDS.length - 1 || !band);
      const squad = searchPool(ctx, band ? pool.filter((p) => p.rating >= band.lo && p.rating <= band.hi) : pool, ctx.needed, lastTry ? hard : probe);
      if (squad) return { squad, pool: poolText(stages[i], ctx.needed), stage: i };
      if (!band) break;
    }
  }
  const everything = tierPool(cards, ALL_PLAIN, true);
  const opened = (squad: Squad): Found => ({ squad, pool: poolText(ALL_PLAIN, squad.filter(isSpecialCard).length), stage: stages.length });
  if (!searchPool(ctx, everything, null, { ...hard, improve: false })) return null;
  for (let cap = ctx.needed + 1; cap < ctx.slots.length; cap++) {
    const squad = searchPool(ctx, everything, cap, probe);
    if (squad) return opened(squad);
  }
  const squad = searchPool(ctx, everything, null, hard);
  return squad && opened(squad);
}

const distinctPlayers = (cards: readonly Player[]) => new Set(cards.map((p) => p.baseId)).size;

/** Option 3: no card of `avoid`; by real player first, then by card; as a last resort the fewest shared players. */
function alternative(ctx: Ctx, avoid: readonly Squad[], from: number): Found | null {
  const used = avoid.flat();
  const bases = new Set(used.map((p) => p.baseId));
  const ids = new Set(used.map((p) => p.id));
  for (const cards of [ctx.pool.filter((p) => !bases.has(p.baseId)), ctx.pool.filter((p) => !ids.has(p.id))]) {
    if (distinctPlayers(cards) < ctx.slots.length) continue;
    const found = runStages(ctx, 'gold', cards, [], from);
    if (found) return found;
  }
  return runStages(ctx, 'gold', ctx.pool, avoid, from);
}

/** The k cheapest cards (one per real player), none of them a player in `avoid` unless `reuse` and there are not enough others. */
function cheapestSet(pool: readonly Player[], k: number, avoid: ReadonlySet<number>, reuse: boolean): Squad | null {
  const sorted = [...pool].sort(byRating);
  const seen = new Set<number>();
  const unique = sorted.filter((p) => !seen.has(p.baseId) && seen.add(p.baseId));
  const fresh = unique.filter((p) => !avoid.has(p.baseId));
  const squad = (reuse ? [...fresh, ...unique.filter((p) => avoid.has(p.baseId))] : fresh).slice(0, k);
  return squad.length === k ? squad : null;
}

/** Small squads and free exchanges: the same pool order, each option a set of the lowest qualifying cards. */
function smallOption(ctx: Ctx, order: OptionOrder, avoid: ReadonlySet<number>, reuse: boolean): Found | null {
  const k = ctx.slots.length;
  const pools = [...stagesFor(order), ALL_PLAIN].map((tiers, i, all) => ({
    tiers, cards: tierPool(ctx.pool, tiers, ctx.needed > 0 || i === all.length - 1),
  }));
  for (const { tiers, cards } of pools) {
    const squad = cheapestSet(cards, k, avoid, false);
    if (squad) return { squad, pool: poolText(tiers, squad.filter(isSpecialCard).length), stage: 0 };
  }
  const squad = reuse ? cheapestSet(ctx.pool, k, avoid, true) : null;
  return squad && { squad, pool: poolText(ALL_PLAIN, squad.filter(isSpecialCard).length), stage: 0 };
}

/** Options 1 and 2 (merged when identical) and the alternatives, every squad re-checked with the exact SBC rules. */
function assemble(ctx: Ctx, one: Found | null, two: Found | null, alt: (avoid: readonly Squad[]) => Found | null): SbcSolution[] {
  const valid = (f: Found | null) => (f && evaluateSbc(ctx.sbc.conditions, ctx.slots, f.squad).ok ? f : null);
  const gold = valid(one);
  const low = valid(two);
  const chosen: { found: Found; kind: SolutionKind }[] = [];
  if (gold && low && squadKey(gold.squad) === squadKey(low.squad)) chosen.push({ found: gold, kind: 'both' });
  else {
    if (gold) chosen.push({ found: gold, kind: 'gold' });
    if (low) chosen.push({ found: low, kind: 'low' });
  }
  const heads = chosen.length;
  while (chosen.length && chosen.length < MAX_SOLUTIONS) {
    const found = valid(alt(chosen.map((c) => c.found.squad)));
    if (!found || chosen.some((c) => squadKey(c.found.squad) === squadKey(found.squad))) break;
    chosen.push({ found, kind: 'alt' });
  }
  return chosen.map((c, i) => toSolution(ctx.slots, c.found.squad, c.kind, c.found.pool, i < heads ? [] : chosen.filter((_, j) => j !== i).map((o) => o.found.squad)));
}

/** Gaps of the best squad a short search finds with every allowed card (shown when the SBC has no solution). */
function unmetGaps(ctx: Ctx): ConditionGap[] {
  const st: Search = { sbc: ctx.sbc, ix: buildIndex(ctx.pool, ctx.slots, needsChemistry(ctx.sbc)), rng: makeRng(ctx.seed), archive: new Map(), tick: ctx.tick };
  const last = anneal(st, bestSeed(st), Math.round(ctx.iterations * 0.3), FEASIBLE, []);
  return scoreSquad(ctx.sbc.conditions, ctx.slots, last).gaps;
}

/**
 * Options 1, 2 and the alternatives of a full search. The alternative's pools are a subset of option 1's, so it skips the
 * pools option 1 already found infeasible.
 */
function searchOptions(ctx: Ctx): SbcSolution[] {
  const gold = runStages(ctx, 'gold', ctx.pool, []);
  return assemble(ctx, gold, runStages(ctx, 'low', ctx.pool, []), (avoid) => alternative(ctx, avoid, gold?.stage ?? 0));
}

/** Progress is estimated: roughly this many "iterations" of work per option (it only ever moves forward). */
const OPTION_WORK = 8;

export function solveSbc(players: readonly Player[], formations: readonly Formation[], sbc: Sbc, opts: SolveOptions = {}): SbcSolveResult {
  const slots = slotsFor(sbc, formations);
  const filter = cardFilter(sbc.conditions, slots.length);
  // Tradable cards only (the ones anyone can get), plus untradable cards of a card type the SBC itself asks for
  // (e.g. the World POTM Nominee cards, which can't be traded).
  const askedColors = new Set(sbc.conditions.filter((c) => c.type === 'color' && c.op !== 'max' && (c.value ?? 0) > 0).map((c) => c.attr ?? ''));
  const pool = players.filter((p) => (p.tradable || askedColors.has(p.color)) && filter(p));
  const available = distinctPlayers(pool);
  if (available < slots.length) {
    return { slots, solutions: [], unmet: [], message: `Solo existen ${available} jugadores que cumplan los requisitos obligatorios y hacen falta ${slots.length}.` };
  }
  const iterations = opts.iterations ?? DEFAULT_ITERATIONS;
  const total = iterations * OPTION_WORK * MAX_SOLUTIONS;
  let done = 0;
  const tick = () => { done += 1; if (done % 2000 === 0) opts.onProgress?.(Math.min(0.99, done / total)); };
  const ctx: Ctx = { sbc, slots, pool, needed: requiredSpecials(sbc.conditions), seed: opts.seed ?? DEFAULT_SEED, iterations, tick };

  const small = isFreeExchange(sbc) || (slots.length < SMALL_SQUAD && sbc.conditions.every((c) => isPerCardCondition(c, slots.length)));
  const none = new Set<number>();
  const solutions = small
    ? assemble(ctx, smallOption(ctx, 'gold', none, false), smallOption(ctx, 'low', none, false), (avoid) =>
      smallOption(ctx, 'gold', new Set(avoid.flat().map((p) => p.baseId)), true))
    : searchOptions(ctx);
  opts.onProgress?.(1);
  if (solutions.length) return { slots, solutions, message: null, unmet: [] };
  if (small) return { slots, solutions: [], message: 'No hay cartas que cumplan los requisitos.', unmet: [] };
  return { slots, solutions: [], unmet: unmetGaps(ctx), message: 'No se encontró ninguna plantilla que cumpla todos los requisitos con las cartas del juego.' };
}
