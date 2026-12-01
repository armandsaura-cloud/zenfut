import type { Player } from '../data/types';
import { computeChemistry, isHero, isIcon, MAX_TEAM_CHEM } from './chemistry';
import { isSameKind, sameKey, teamBonusGap } from './fatal';
import { distinctKey, isSpecialCard } from './sbcConditions';
import { slotValue } from './optimizerRivals';
import {
  chemOf, fitness, iconCount, SLOT_TOP, squadKey, totalGap, uniqueBase, type Archive, type Ctx, type Scored, type Squad,
} from './optimizerContext';

/** Local search of the squad generator: single-card moves (random or aimed at a team bonus), chemistry repair, annealing. */

/** Steering only: fitness lost per card type / nation… still missing for a positive team bonus. */
const GAP_PULL = 0.03;
/** Share of the steered moves that aim straight at a team bonus that is not met yet. */
const TARGETED_MOVE_RATE = 0.5;
/** With locks: share of moves that swap two slots (so locked cards can change position). */
const SWAP_RATE = 0.25;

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
export function anneal(ctx: Ctx, start: Squad, iterations: number, rng: () => number, archive: Archive, onStep: () => void, steer: boolean): void {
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

export const bestOf = (archive: Archive): Scored => [...archive.values()].reduce((a, b) => (b.fit > a.fit ? b : a));
