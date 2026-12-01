import type { Formation, Player } from '../data/types';
import { canPlay, computeChemistry, MAX_TEAM_CHEM } from './chemistry';
import { fitnessScore, makeRng, myClubScore, squadStrength, toFatalCards, type Bonus, type FatalCard, type FatalMode } from './fatal';
import { searchPacks } from './packSearch';
import { finalPolish, type FinalPolishCtx } from './pairPolish';
import { dominanceGain, freesDominator, polish, slotAlternatives, SLOT_ALTERNATIVES, type PolishCtx } from './polish';
import { teamRating } from './teamRating';
import {
  boundSeeds, buildPool, chemOf, CHEM_WEIGHT, ICON_EXCESS_PENALTY, iconCount, iconExcess, polishCtx, prepare, squadKey, totalGap,
  type Ctx, type Prepared, type Squad,
} from './optimizerContext';
import {
  DEFAULT_SEED, FINAL_OPPONENTS, finalRivals, generatorRivals, shownScore, shownStats, slotValue, slotWeights, squadScore,
} from './optimizerRivals';
import { anneal, bestOf } from './optimizerSearch';
import type { GeneratorInput, GeneratorResult, ProgressFn, SquadOption } from './optimizerTypes';

/**
 * Public entry of the squad generator (generate, bestForSlot). The pieces live next to it: optimizerTypes (input/result
 * types), optimizerRivals (slot values, rivals, scores), optimizerContext (pool, candidates, fitness, seeds) and
 * optimizerSearch (moves, chemistry repair, annealing). Everything public is re-exported here.
 */
export type { GeneratorInput, GeneratorResult, ProgressFn, SquadOption, WarmStart } from './optimizerTypes';
export { buildPool, placeLocked } from './optimizerContext';
export {
  DEFAULT_SEED, finalRivals, generatorRivals, sampleOpponents, SHOWN_SEED_OFFSET, SHOWN_SIM_REPEATS, shownScore, shownStats, slotValue,
  slotWeights, squadScore, type SlotWeight,
} from './optimizerRivals';

const DEFAULT_ITERATIONS = 1500;
/** Automatic formation: the best-seeded formations get a short search before the full one on the winner. */
const AUTO_SHORTLIST = 4;
const AUTO_SHORT_SHARE = 0.3;
/** Formations of the shortlist that get the full search (the final rivals pick the best of them). */
const AUTO_FINALISTS = 2;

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
