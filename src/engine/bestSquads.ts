import type { EvoData, FatalData, FatalPlantilla, Formation, LtmData, Player } from '../data/types';
import {
  bestSquadsKey, emptyPartialBest, readPartialBest, type BestCustomCard, type BestEntry, type BestSquadsFile,
} from './bestFile';
import { bestRanked } from './bestRank';
import { bestRules } from './bestRules';
import { buildBestPool, BEST_VERSION, type BestPool, type BestTag } from './bestPool';
import type { FatalMode } from './fatal';
import {
  FATAL_MODES, FATAL_SQUADS_VERSION, fatalSquadsKey, readFatalSquads, readPartialFatal, toEntry, type FatalSquadEntry,
  type FatalSquads,
} from './fatalSquads';
import { DEFAULT_SEED, generate, type GeneratorResult, type WarmStart } from './optimizer';
import { runPlanSequential, type SquadPlan } from './squadPlan';
import { betterOf, resultScore } from './squadRank';

/**
 * Best squads: the normal generator on the Best pool (bestPool.ts) plus ONE rule the generator does not know: each
 * standard evo can be done once, so a squad may hold at most one card evolved by the same evo. It is enforced lazily:
 * generate with the full pool; when a squad has two cards of one evo, branch (keep only one card's version of that evo
 * in the pool, one branch per card), compare the branches and go on until no evo is repeated.
 */

/** Branches use a shorter search to be compared (the full default is 1500); the winning pool is searched in full. */
export const QUICK_ITERATIONS = 600;
/** Cards tried per repeated evo, and the cheap searches one repair may spend before it only follows the best card. */
export const MAX_BRANCHES = 3;
export const QUICK_BUDGET = 12;

/** Solves for a pool of evolved cards; `thorough` = the full search, otherwise the quick one used to compare branches. */
export type BestSolver = (additions: readonly Player[], thorough: boolean) => GeneratorResult;
export type TagLookup = ReadonlyMap<string, BestTag>;

export { betterOf, resultScore };

/** The evos used by two or more cards of the squad: evo id to those cards. */
export function evoConflicts(result: GeneratorResult, tags: TagLookup): Map<number, Player[]> {
  const byEvo = new Map<number, Player[]>();
  for (const card of result.option?.players ?? []) {
    const tag = tags.get(card.id);
    if (tag?.kind === 'evo') byEvo.set(tag.evoId, [...(byEvo.get(tag.evoId) ?? []), card]);
  }
  return new Map([...byEvo].filter(([, cards]) => cards.length > 1));
}

/** The pool where only `keepId` is left of that evo's cards (every other card, and every other evo, stays). */
export const restrictEvo = (additions: readonly Player[], tags: TagLookup, evoId: number, keepId: string): Player[] =>
  additions.filter((a) => {
    const tag = tags.get(a.id);
    return !(tag?.kind === 'evo' && tag.evoId === evoId) || a.id === keepId;
  });

const cardValue = (p: Player): number => p.rating * 1000 + p.att + p.ctl + p.def;

interface Leaf { additions: Player[]; score: number }

/** Follows the repeated evos of `result` down to conflict-free pools; returns the pool of the best leaf. */
function bestRestriction(
  solve: BestSolver, tags: TagLookup, score: (r: GeneratorResult) => number, additions: Player[], result: GeneratorResult,
): Player[] {
  const budget = { left: QUICK_BUDGET };
  const visit = (pool: Player[], current: GeneratorResult): Leaf => {
    const groups = evoConflicts(current, tags);
    if (groups.size === 0) return { additions: pool, score: score(current) };
    const [evoId, cards] = [...groups].sort((a, b) => a[0] - b[0])[0];
    const keepers = [...cards].sort((a, b) => cardValue(b) - cardValue(a)).slice(0, budget.left > 0 ? MAX_BRANCHES : 1);
    const leaves = keepers.map((keeper) => {
      budget.left -= 1;
      const next = restrictEvo(pool, tags, evoId, keeper.id);
      return visit(next, solve(next, false));
    });
    return leaves.reduce((best, leaf) => (leaf.score > best.score ? leaf : best));
  };
  return visit(additions, result).additions;
}

/**
 * The best conflict-free squad: solve in full; if an evo is repeated, restrict the pool to the best branch and solve
 * again. Every round fixes at least one more evo for good (it then has a single card), so it ends in at most
 * (number of evos + 1) rounds.
 */
export function solveWithOneCardPerEvo(
  solve: BestSolver, tags: TagLookup, score: (r: GeneratorResult) => number, additions: readonly Player[],
): GeneratorResult {
  const evoCount = new Set([...tags.values()].flatMap((t) => (t.kind === 'evo' ? [t.evoId] : []))).size;
  let pool = [...additions];
  for (let round = 0; round <= evoCount; round += 1) {
    const result = solve(pool, true);
    if (evoConflicts(result, tags).size === 0) return result;
    pool = bestRestriction(solve, tags, score, pool, result);
  }
  throw new Error('No se pudo resolver el reparto de evoluciones');
}

/** What computing Best needs: the game data and the Best pool built from it. */
export interface BestContext {
  players: readonly Player[];
  formations: readonly Formation[];
  ltm: LtmData;
  byId: ReadonlyMap<string, Player>;
  pool: BestPool;
}

export function bestContext(players: readonly Player[], formations: readonly Formation[], evos: EvoData, ltm: LtmData): BestContext {
  return { players, formations, ltm, byId: new Map(players.map((p) => [p.id, p])), pool: buildBestPool(players, evos, ltm) };
}

/** The cards of a squad that are not plain game cards, with why (evolved, LTM at its cap rating, elite final stage). */
export function customCards(ctx: BestContext, squad: readonly Player[], ltmAtCap: ReadonlyMap<string, Player>): BestCustomCard[] {
  return squad.flatMap((card): BestCustomCard[] => {
    const tag = ctx.pool.tags.get(card.id);
    if (tag) return [{ card, tag }];
    return ltmAtCap.get(card.id) === card ? [{ card, tag: { kind: 'ltm', rating: card.rating } }] : [];
  });
}

/**
 * How hard one Best plantilla is searched. The search is a heuristic (one annealing walk per seed) and a single walk on this
 * pool mostly lands where the default squad's walk did (same seed, same cards but a few LTM), so Best is searched from several
 * independent starts, then once more from the best squads found so far (warm start: the polish only improves on them).
 * Every candidate is measured on the same rivals (seed 27), so they compare fairly.
 */
export interface BestEffort {
  /** One cold search per seed (the rivals and the walk change with it; DEFAULT_SEED is the one the default squads use). */
  coldSeeds: readonly number[];
  /** Searches (seed DEFAULT_SEED) that start from the best known squads. */
  warmRuns: number;
  /** How many different known squads (best first) each warm search starts from. */
  warmStarts: number;
  /** Annealing iterations of each search (the generator's default when absent); only tests use fewer. */
  iterations?: number;
}
/**
 * Measured on the user's data (cap 73 Sim: 78.4 % / 86.5 % / 73.7 % with seeds 27 / 101 / 202; cap 84 Sim: 58.5 / 66.5 / 64.7):
 * Sim results swing a lot with the seed (random matches), so it gets more starts; My Club is exact (peak stats), its
 * starts mostly agree, so it gets fewer. About 100 s per search per core; the 14 plantillas on 6 workers take ~20 min.
 */
export const BEST_EFFORT: Record<FatalMode, BestEffort> = {
  sim: { coldSeeds: [DEFAULT_SEED, 101, 202, 303], warmRuns: 1, warmStarts: 3 },
  myclub: { coldSeeds: [DEFAULT_SEED, 101], warmRuns: 1, warmStarts: 3 },
};

/** The distinct squads (by card set) of `results`, best first. */
function topDistinct(results: readonly GeneratorResult[], rank: (r: GeneratorResult) => number, n: number): GeneratorResult[] {
  const seen = new Set<string>();
  return results.filter((r) => r.option && r.formation).sort((a, b) => rank(b) - rank(a)).filter((r) => {
    const key = r.option!.players.map((p) => p.id).sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, n);
}

/**
 * The Best squad of one plantilla: the best of the searches (see BestEffort), `fallback` (the default squad of the same
 * plantilla and data: every card of the game, no evos) and `seeds` (squads known to be good, e.g. the user's own). A seed
 * counts only when it is Best-eligible (no evolved card, none of the cards left out of the Best pool, every card within the
 * cap, chemistry 33, the icon limit) and is judged under Best rules (LTM cards at their max); the default squad too, so the
 * result is never below either, nor below any eligible seed. Candidates are ranked by bestRank, measured on the same rivals.
 */
export function bestSquad(
  ctx: BestContext, mode: FatalMode, plantilla: FatalPlantilla, onProgress?: (phase: string, fraction: number) => void,
  fallback?: GeneratorResult | null, seeds: readonly FatalSquadEntry[] = [], effort: BestEffort = BEST_EFFORT[mode],
): BestEntry {
  const { ltmAtCap, base, rank, measure, evaluate } = bestRules(ctx, mode, plantilla);
  const runs = effort.coldSeeds.length + effort.warmRuns;
  let finished = 0;
  const search = (seed: number, warmStarts: readonly WarmStart[], additions: readonly Player[] = []): GeneratorResult => {
    const progress = onProgress && ((phase: string, fraction: number) => onProgress(phase, (finished + fraction) / runs));
    const result = generate(ctx.players, ctx.formations, { ...base, seed, poolAdditions: additions, warmStarts, ...(effort.iterations ? { iterations: effort.iterations } : {}) }, progress);
    finished += 1;
    return result;
  };
  /** A search result measured on the shared rivals (a run at DEFAULT_SEED already is). */
  const measured = (r: GeneratorResult, seed: number): GeneratorResult =>
    (seed === DEFAULT_SEED || !r.option || !r.formation ? r : measure(r.formation, r.option.players, r.formationsTried));

  // Known squads under Best rules (cheap); the default squad as it was stored also counts (never below it as shown).
  const known = [...(fallback?.option ? [toEntry(fallback)] : []), ...seeds].flatMap((e) => evaluate(e) ?? []);
  const warmFrom = (extra: readonly GeneratorResult[]): WarmStart[] =>
    topDistinct([...known, ...extra], rank, effort.warmStarts).map((r) => ({ formation: r.formation!.name, players: r.option!.players }));

  const firstSeed = effort.coldSeeds[0] ?? DEFAULT_SEED;
  const solve: BestSolver = (additions) => search(firstSeed, [], additions);
  const cold = [measured(solveWithOneCardPerEvo(solve, ctx.pool.tags, rank, ctx.pool.additions), firstSeed)];
  effort.coldSeeds.slice(1).forEach((seed) => cold.push(measured(search(seed, []), seed)));
  const warm: GeneratorResult[] = [];
  for (let i = 0; i < effort.warmRuns; i += 1) warm.push(search(DEFAULT_SEED, warmFrom([...cold, ...warm])));

  const candidates = [...cold, ...warm, ...(fallback ? [fallback] : []), ...known];
  const result = candidates.reduce((best, r) => bestRanked(best, r, rank));
  return { ...toEntry(result), custom: customCards(ctx, result.option?.players ?? [], ltmAtCap) };
}

export interface ComputeBestOptions {
  onProgress?: (done: number, total: number, phase: string, fraction: number) => void;
  /** Called as soon as each plantilla is done, so a caller can save the work done so far. */
  onEntry?: (mode: FatalMode, index: number, entry: BestEntry) => void;
  /** A partial file of the SAME key (see readPartialBest): its finished plantillas are reused. */
  resume?: unknown;
  /** The default squads file (fatal_squads.json) of the same data: each Best squad is never worse than its default one. */
  defaults?: unknown;
  /** Squads known to be good per plantilla (see bestSeedsFromFiles): each Best squad is never worse than an eligible one. */
  seeds?: BestSeeds;
  /** How hard each plantilla is searched (tests and tools; BEST_EFFORT of its mode by default). */
  effort?: BestEffort;
}

/** Squads known to be good, by mode and plantilla index (the user's own squads of the same data, see bestSeedsFromFiles). */
export type BestSeeds = Record<FatalMode, readonly (readonly FatalSquadEntry[])[]>;

/**
 * The seeds out of stored squads files (the app's personal squads cache: complete or partial files of this data, keyed
 * `<baseKey>~ltm…`; the default file itself too): the squads of every plantilla that need no evolved card. Anything that is
 * not a squads file of exactly this data (other week, other cards, bad shape) is ignored; never throws.
 */
export function bestSeedsFromFiles(files: readonly unknown[], baseKey: string, fatal: FatalData): BestSeeds {
  const seeds: Record<FatalMode, FatalSquadEntry[][]> = {
    sim: fatal.sim.plantillas.map(() => []), myclub: fatal.myclub.plantillas.map(() => []),
  };
  for (const file of files) {
    const key = (file as { key?: unknown } | null)?.key;
    if (typeof key !== 'string' || (key !== baseKey && !key.startsWith(`${baseKey}~`))) continue;
    const partial = readPartialFatal(file, key, fatal);
    if (!partial) continue;
    for (const mode of FATAL_MODES) {
      partial[mode].forEach((entry, i) => {
        if (entry && !entry.ids.some((id) => /evo\d/.test(id))) seeds[mode][i].push(entry);
      });
    }
  }
  return seeds;
}

/**
 * The plan of the 14 Best squads. The Best pool and the default squads are built lazily, the first time a plantilla is
 * searched: the caller that only asks `known` / `assemble` (the thread that hands out the work) never pays for them.
 */
export function planBestSquads(
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, evos: EvoData, ltm: LtmData,
  options: Pick<ComputeBestOptions, 'resume' | 'defaults' | 'seeds' | 'effort'> = {},
): SquadPlan<BestEntry, BestSquadsFile> {
  const baseKey = fatalSquadsKey(players, fatal);
  const key = bestSquadsKey(baseKey, evos, ltm);
  const resume = readPartialBest(options.resume, key, fatal) ?? emptyPartialBest(key, fatal);
  const total = FATAL_MODES.reduce((n, m) => n + fatal[m].plantillas.length, 0);
  let lazy: { ctx: BestContext; defaults: FatalSquads | null } | null = null;
  const prepared = () => {
    if (lazy) return lazy;
    const ctx = bestContext(players, formations, evos, ltm);
    // Only a default file of exactly this data counts (readFatalSquads checks the key and that every card exists).
    const defaults = options.defaults === undefined ? null : readFatalSquads(options.defaults, baseKey, fatal, ctx.byId, formations);
    lazy = { ctx, defaults };
    return lazy;
  };
  return {
    key, total,
    known: (mode, i) => resume[mode][i] ?? null,
    compute(mode, i, onProgress) {
      const { ctx, defaults } = prepared();
      return bestSquad(ctx, mode, fatal[mode].plantillas[i], onProgress, defaults?.[mode][i] ?? null, options.seeds?.[mode]?.[i] ?? [], options.effort);
    },
    assemble: (entries) => ({
      version: FATAL_SQUADS_VERSION, bestVersion: BEST_VERSION, key,
      caps: { sim: fatal.sim.plantillas.map((p) => p.cap), myclub: fatal.myclub.plantillas.map((p) => p.cap) },
      sim: [...entries.sim], myclub: [...entries.myclub],
    }),
  };
}

/** One Best plantilla on its own, with its default-squad fallback (the same entry computeBestSquads gives for it). */
export const computeBestEntry = (
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, evos: EvoData, ltm: LtmData,
  mode: FatalMode, index: number, defaults?: unknown,
): BestEntry => planBestSquads(players, formations, fatal, evos, ltm, { defaults }).compute(mode, index);

/** All 14 Best squads (Sim first, then My Club); deterministic for the same data. Never reads the user's cards. */
export function computeBestSquads(
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, evos: EvoData, ltm: LtmData,
  options: ComputeBestOptions = {},
): BestSquadsFile {
  const plan = planBestSquads(players, formations, fatal, evos, ltm, options);
  return runPlanSequential(fatal, plan, { onProgress: options.onProgress, onEntry: options.onEntry, announceKnown: false });
}
