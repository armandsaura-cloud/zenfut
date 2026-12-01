import type { Player } from '../data/types';
import { computeChemistry } from './chemistry';
import { distinctCount, isSpecialCard, type DistinctKind } from './sbcConditions';

/**
 * FATAL mode match simulators (Fatal Sim + Fatal My Club), from the game bytecode + user videos.
 *   duel value  = base stat + series/user boost + chemistry bonus   [Player.x = s + t + y]
 *   series boost conditions = SBC conditions [N5/k, c6/d]: "colors" = card types; min N shows "N+", max N "Max N"
 *   chem bonus  = 3 → +2, 2 → +1, 1 → 0, 0 → −3                       [Player.t]
 *   pairing     = attack ↔ defense, control ↔ control                 [h5/v0]
 *   resolution  = higher wins; tie → TOTAL (sum of stats + chem); tie → draw   [D5/B$a.a, h5/q0, video]
 *   My Club     = 10 alternating duels, each player at most once, 1 point per duel won (video); tied after 10 →
 *                 duel 11 between the last card of each side: higher ATA + CON + DEF (chemistry, no bonuses) (user)
 *   Sim         = 5 combats: control battle, the winner attacks and the loser defends (goal if attack wins); a combat
 *                 tied in everything is void. The game draws each player at random among the slots that can play
 *                 that duel, repeats allowed (user, seen in the game: see SIM_ROLES)
 */
export type DuelType = 'att' | 'ctl' | 'def';
export type FatalMode = 'sim' | 'myclub';

export const CHEM_DUEL_BONUS: Readonly<Record<number, number>> = { 3: 2, 2: 1, 1: 0, 0: -3 };
export const MYCLUB_DUELS = 10;
export const SIM_POSSESSIONS = 5;
/** The stat that answers each stat: attack ↔ defense, control ↔ control. */
export const COUNTER: Readonly<Record<DuelType, DuelType>> = { att: 'def', def: 'att', ctl: 'ctl' };
export const DUEL_TYPES: readonly DuelType[] = ['att', 'ctl', 'def'];
/**
 * Fatal Sim: the duels each slot can be drawn for (user, seen in the game). Defence: GK, CB, LB, RB, CDM. Control: LB,
 * RB, CDM, CM, CAM, LM, RM, LW, RW (never a CB nor the ST). Attack: CM, CAM, LM, RM, LW, RW, ST.
 */
const SIM_ROLES: Readonly<Record<string, readonly DuelType[]>> = {
  GK: ['def'], CB: ['def'], LB: ['ctl', 'def'], RB: ['ctl', 'def'], CDM: ['ctl', 'def'],
  CM: ['att', 'ctl'], CAM: ['att', 'ctl'], LM: ['att', 'ctl'], RM: ['att', 'ctl'], LW: ['att', 'ctl'], RW: ['att', 'ctl'],
  ST: ['att'],
};
export const simRoles = (slot: string): readonly DuelType[] => SIM_ROLES[slot] ?? DUEL_TYPES;
/** Fatal Sim duels per combat that each stat decides: control always, then attack or defence (half the time each). */
const SIM_DUEL_SHARE: Readonly<Record<DuelType, number>> = { att: 0.5, ctl: 1, def: 0.5 };

export interface StatBoost { att: number; ctl: number; def: number }
/** +stats to every card of one nation / league / club (numeric id) or one card type (color string). */
export interface ElementBonus extends StatBoost { kind: 'nation' | 'league' | 'club' | 'color'; id: number | string }
/** What a team bonus counts: different card types / nations / leagues / clubs, or special (non-base) cards. */
/** "Max/min N players of the same nation / league / club": the size of the biggest group of one value. */
export type SameKind = 'same_nation' | 'same_league' | 'same_club';
export type TeamKind = DistinctKind | 'special_cards' | SameKind;
const SAME_KEY: Readonly<Record<SameKind, (p: Player) => number>> = {
  same_nation: (p) => p.nationId, same_league: (p) => p.leagueId, same_club: (p) => p.clubId,
};
export const isSameKind = (k: TeamKind): k is SameKind => k in SAME_KEY;
export const sameKey = (k: SameKind): ((p: Player) => number) => SAME_KEY[k];
/** Size of the biggest group of cards sharing one nation / league / club. */
export function largestGroup(squad: readonly Player[], key: (p: Player) => number): number {
  const counts = new Map<number, number>();
  for (const p of squad) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}
/** +stats to all 11 cards when the squad has at least (min) / at most (max) `value` different card types, nations…
 * (or special cards). */
export interface TeamBonus extends StatBoost { kind: TeamKind; op: 'min' | 'max'; value: number }
export type Bonus = ElementBonus | TeamBonus;

export const isTeamBonus = (b: Bonus): b is TeamBonus => 'op' in b;

/** A card ready for duels: effective values already include chemistry and boosts. */
export interface FatalCard {
  id: string;
  att: number;
  ctl: number;
  def: number;
  total: number;
  /** Value in duel 11 (My Club): ATA + CON + DEF with chemistry on each stat, without bonuses. */
  finalSum: number;
  /** Fatal Sim: the duels this card can be drawn for (from its slot). */
  roles: readonly DuelType[];
  /** Precomputed "how valuable is this card" (peak stat, then total) used by the duel policies. */
  worth: number;
}

export const cardWorth = (att: number, ctl: number, def: number, total: number): number =>
  Math.max(att, ctl, def) * 1000 + total;

export interface MatchScore { me: number; opp: number }

/** Deterministic PRNG (mulberry32) so simulations are reproducible and comparable. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fatal Sim, per slot of a formation: how many duels of each stat a card there plays per combat on average (the share
 * of combats with that duel, divided among the slots that can be drawn for it). A slot can play two stats (a full-back
 * controls and defends), so its value depends on both.
 */
export function simStatWeights(slots: readonly string[]): StatBoost[] {
  const drawn = { att: 0, ctl: 0, def: 0 };
  for (const s of slots) for (const r of simRoles(s)) drawn[r] += 1;
  return slots.map((s) => {
    const w = { att: 0, ctl: 0, def: 0 };
    for (const r of simRoles(s)) w[r] = SIM_DUEL_SHARE[r] / drawn[r];
    return w;
  });
}

/** Sum of the nation / league / club bonuses that match this card (team bonuses are applied by teamBoost). */
export function boostFor(p: Player, bonuses: readonly Bonus[]): StatBoost {
  const out = { att: 0, ctl: 0, def: 0 };
  for (const b of bonuses) {
    if (isTeamBonus(b)) continue;
    const hit = (b.kind === 'nation' && p.nationId === b.id) || (b.kind === 'league' && p.leagueId === b.id)
      || (b.kind === 'club' && p.clubId === b.id) || (b.kind === 'color' && p.color === b.id);
    if (hit) { out.att += b.att; out.ctl += b.ctl; out.def += b.def; }
  }
  return out;
}

/** What a team bonus counts in this squad (special cards are counted, the other kinds are different values). */
export const teamCount = (squad: readonly Player[], kind: TeamKind): number =>
  (kind === 'special_cards' ? squad.filter(isSpecialCard).length
    : isSameKind(kind) ? largestGroup(squad, SAME_KEY[kind]) : distinctCount(squad, kind));

/** How far the squad is from meeting a team bonus (0 = met): missing or extra different values (or special cards). */
export function teamBonusGap(squad: readonly Player[], b: TeamBonus): number {
  const count = teamCount(squad, b.kind);
  return b.op === 'min' ? Math.max(0, b.value - count) : Math.max(0, count - b.value);
}

export const meetsTeamBonus = (squad: readonly Player[], b: TeamBonus): boolean => teamBonusGap(squad, b) === 0;

/** Sum of the team bonuses this squad meets (added to every card). */
export function teamBoost(squad: readonly Player[], bonuses: readonly Bonus[]): StatBoost {
  const out = { att: 0, ctl: 0, def: 0 };
  for (const b of bonuses) {
    if (!isTeamBonus(b) || !meetsTeamBonus(squad, b)) continue;
    out.att += b.att; out.ctl += b.ctl; out.def += b.def;
  }
  return out;
}

/** Turn a laid-out squad into duel cards (chemistry from the real engine). */
export function toFatalCards(slots: readonly string[], squad: readonly Player[], bonuses: readonly Bonus[]): FatalCard[] {
  const chem = computeChemistry(slots, squad);
  const team = teamBoost(squad, bonuses);
  return squad.map((p, i) => {
    const bonus = CHEM_DUEL_BONUS[chem.players[i].chem] ?? 0;
    const boost = boostFor(p, bonuses);
    const att = p.att + boost.att + team.att + bonus;
    const ctl = p.ctl + boost.ctl + team.ctl + bonus;
    const def = p.def + boost.def + team.def + bonus;
    const total = p.att + p.ctl + p.def + bonus;
    const finalSum = p.att + p.ctl + p.def + 3 * bonus;
    return { id: p.id, att, ctl, def, total, finalSum, roles: simRoles(slots[i]), worth: cardWorth(att, ctl, def, total) };
  });
}

/**
 * A rival card: full chemistry assumed (+2 on every stat). The rival plays the same plantilla, so it gets the same
 * week bonuses too — `bonuses` adds the per-card (element) boost that matches the card, and `teamFloor` the squad
 * boosts the rival is assumed to meet (same as the user). Totals keep the base stats + chemistry only, like the user's
 * cards (`toFatalCards`), so duel 11 (finalSum) excludes bonuses on both sides.
 */
export function rivalCard(
  p: Player, roles: readonly DuelType[] = DUEL_TYPES, bonuses: readonly Bonus[] = [], teamFloor: StatBoost = { att: 0, ctl: 0, def: 0 },
): FatalCard {
  const chem = CHEM_DUEL_BONUS[3];
  const b = boostFor(p, bonuses);
  const att = p.att + b.att + teamFloor.att + chem;
  const ctl = p.ctl + b.ctl + teamFloor.ctl + chem;
  const def = p.def + b.def + teamFloor.def + chem;
  const total = p.att + p.ctl + p.def + chem;
  const finalSum = p.att + p.ctl + p.def + 3 * chem;
  return { id: p.id, att, ctl, def, total, finalSum, roles, worth: cardWorth(att, ctl, def, total) };
}

/** +1 when a wins, -1 when b wins, 0 draw (tiebreak on TOTAL). */
export function duel(a: FatalCard, aType: DuelType, b: FatalCard, bType: DuelType): number {
  const va = a[aType];
  const vb = b[bType];
  if (va !== vb) return va > vb ? 1 : -1;
  if (a.total !== b.total) return a.total > b.total ? 1 : -1;
  return 0;
}

/** Duel 11 (My Club, only when tied after 10): +1 when a has the higher ATA + CON + DEF, -1 when b does, 0 draw. */
export function finalDuel(a: FatalCard, b: FatalCard): number {
  return a.finalSum === b.finalSum ? 0 : a.finalSum > b.finalSum ? 1 : -1;
}

export interface Pick { card: FatalCard; type: DuelType }

/** Responder (full information): cheapest card that wins the counter duel, else sacrifice the weakest. */
export function respond(attacker: Pick, pool: readonly FatalCard[]): { card: FatalCard; result: number } {
  const ct = COUNTER[attacker.type];
  let best: FatalCard | null = null;
  for (const c of pool) {
    if (duel(c, ct, attacker.card, attacker.type) > 0 && (!best || c.worth < best.worth)) best = c;
  }
  if (best) return { card: best, result: 1 };
  let weakest = pool[0];
  for (const c of pool) if (c.worth < weakest.worth) weakest = c;
  return { card: weakest, result: duel(weakest, ct, attacker.card, attacker.type) };
}

/**
 * Chooser: winning option with the cheapest card; if none, burn the weakest card where it hurts most.
 * `types` limits the stats it may pick (the guide knows which stat the rival chose).
 */
export function choose(own: readonly FatalCard[], rival: readonly FatalCard[], types: readonly DuelType[] = DUEL_TYPES): Pick {
  let bestWin: Pick | null = null;
  let fallback: Pick | null = null;
  let fallbackCost = -Infinity;
  for (const card of own) {
    for (const type of types) {
      const r = respond({ card, type }, rival);
      if (r.result < 0 && (!bestWin || card.worth < bestWin.card.worth)) bestWin = { card, type };
      const cost = r.card.worth - card.worth;
      if (r.result >= 0 && cost > fallbackCost) { fallbackCost = cost; fallback = { card, type }; }
    }
  }
  return bestWin ?? fallback ?? { card: own[0], type: types[0] };
}

/**
 * The rest of a My Club match from duel `from` (0-based) with these cards left and this score: both sides play the
 * duel policies; a tie after the 10 duels goes to duel 11 between the last card of each side.
 */
export function playOut(
  me: readonly FatalCard[], opp: readonly FatalCard[], from: number, meStarts: boolean, start: MatchScore,
): MatchScore {
  const mine = [...me];
  const theirs = [...opp];
  const score = { ...start };
  for (let d = from; d < MYCLUB_DUELS && mine.length && theirs.length; d++) {
    const myTurn = (d % 2 === 0) === meStarts;
    const [chooser, responder] = myTurn ? [mine, theirs] : [theirs, mine];
    const pick = choose(chooser, responder);
    const r = respond(pick, responder);
    chooser.splice(chooser.indexOf(pick.card), 1);
    responder.splice(responder.indexOf(r.card), 1);
    if (r.result === 0) continue;
    const chooserWins = r.result < 0;
    if (chooserWins === myTurn) score.me += 1;
    else score.opp += 1;
  }
  if (score.me === score.opp && mine.length && theirs.length) {
    const last = finalDuel(mine[0], theirs[0]);
    if (last > 0) score.me += 1;
    else if (last < 0) score.opp += 1;
  }
  return score;
}

/** Fatal My Club: 10 alternating duels, each card used once, 1 point per duel won; duel 11 breaks a tie. */
export const simulateMyClub = (me: readonly FatalCard[], opp: readonly FatalCard[], meStarts: boolean): MatchScore =>
  playOut(me, opp, 0, meStarts, { me: 0, opp: 0 });

/** One Fatal Sim side: the cards that can be drawn for each duel (all the cards if no slot can). */
export type SimSide = Readonly<Record<DuelType, readonly FatalCard[]>>;
export function simSide(cards: readonly FatalCard[]): SimSide {
  const drawable = (r: DuelType) => {
    const pool = cards.filter((c) => c.roles.includes(r));
    return pool.length ? pool : cards;
  };
  return { att: drawable('att'), ctl: drawable('ctl'), def: drawable('def') };
}
const drawFrom = (pool: readonly FatalCard[], u: number) => pool[Math.floor(u * pool.length)];

/**
 * Fatal Sim between two prepared sides: control battle, the winner attacks and the loser defends; a full tie is void.
 * Common random numbers: every combat consumes exactly 4 draws (my control, their control, the attacker, the defender)
 * whatever its outcome, so two squads simulated with the same seed see the same draws in every combat. Drawing the
 * attack/defence numbers only when the control duel is not void would shift every later draw by one combat for one
 * squad and not for another (a tie depends on the squad), and the search would compare squads on different luck.
 * The attacker number always picks from the attacking side and the defender number from the defending side.
 */
export function simulateSimSides(me: SimSide, opp: SimSide, rng: () => number): MatchScore {
  const score = { me: 0, opp: 0 };
  for (let k = 0; k < SIM_POSSESSIONS; k++) {
    const uMyCtl = rng();
    const uOppCtl = rng();
    const uAtk = rng();
    const uDef = rng();
    const control = duel(drawFrom(me.ctl, uMyCtl), 'ctl', drawFrom(opp.ctl, uOppCtl), 'ctl');
    if (control === 0) continue;
    const [atk, dfn] = control > 0 ? [me, opp] : [opp, me];
    const goal = duel(drawFrom(atk.att, uAtk), 'att', drawFrom(dfn.def, uDef), 'def') > 0;
    if (goal && control > 0) score.me += 1;
    else if (goal) score.opp += 1;
  }
  return score;
}

/** Fatal Sim: 5 combats, every player drawn at random among the slots that can play that duel. */
export const simulateSim = (me: readonly FatalCard[], opp: readonly FatalCard[], rng: () => number): MatchScore =>
  simulateSimSides(simSide(me), simSide(opp), rng);

/** Rival squads stay the same during a search: their Sim sides are built once. */
const rivalSides = new WeakMap<readonly FatalCard[], SimSide>();
function rivalSide(cards: readonly FatalCard[]): SimSide {
  let side = rivalSides.get(cards);
  if (!side) {
    side = simSide(cards);
    rivalSides.set(cards, side);
  }
  return side;
}

/** margin = average goal/point difference per match (tie-break when win rates saturate). */
export interface WinStats { win: number; draw: number; loss: number; matches: number; margin: number }

/** Win/draw/loss rates of `me` against a fixed opponent set (common random numbers via seed). */
export function winStats(
  mode: FatalMode, me: readonly FatalCard[], opponents: readonly (readonly FatalCard[])[], seed: number, simRepeats = 4,
): WinStats {
  const rng = makeRng(seed);
  const mine = mode === 'sim' ? simSide(me) : null;
  let win = 0;
  let draw = 0;
  let matches = 0;
  let margin = 0;
  for (const opp of opponents) {
    const runs = mode === 'sim' ? simRepeats : 1;
    for (let r = 0; r < runs; r++) {
      const s = mine ? simulateSimSides(mine, rivalSide(opp), rng) : simulateMyClub(me, opp, matches % 2 === 0);
      matches += 1;
      margin += s.me - s.opp;
      if (s.me > s.opp) win += 1;
      else if (s.me === s.opp) draw += 1;
    }
  }
  return { win: win / matches, draw: draw / matches, loss: (matches - win - draw) / matches, matches, margin: margin / matches };
}

/** Score used by the optimizer: wins count 1, draws 0.5. */
export const winScore = (s: WinStats): number => s.win + s.draw / 2;

/**
 * Squad strength, the last tie-break after wins and margin. Sim: each card's stats weighted by how often it plays each
 * duel (simStatWeights), plus a little of its total (it breaks tied duels). My Club: each card's best stat (any card
 * plays any duel there) plus a little of its total.
 */
export function squadStrength(mode: FatalMode, slots: readonly string[], cards: readonly FatalCard[]): number {
  if (mode === 'myclub') return cards.reduce((sum, c) => sum + Math.max(c.att, c.ctl, c.def) + c.total / 300, 0);
  const w = simStatWeights(slots);
  return cards.reduce((sum, c, i) => sum + w[i].att * c.att + w[i].ctl * c.ctl + w[i].def * c.def + c.total / 1000, 0);
}

/** Role counts of the 10 fighting cards: at least this many cards per stat (3/3/4). */
const MYCLUB_MIN_PER_ROLE = 3;
const MYCLUB_MAX_PER_ROLE = MYCLUB_DUELS - 2 * MYCLUB_MIN_PER_ROLE;
const ROLE_STATES = (MYCLUB_MAX_PER_ROLE + 1) ** 3;

/**
 * My Club peak: only 10 of the 11 cards fight (the 11th only matters in duel 11), so pick 10 and give each one role
 * (ATA, CON or DEF) with at least 3 cards per role; the peak is the best sum of the chosen cards' role stat. Exact: a
 * DP over the cards with the count of each role (each at most 4) and whether the 11th card was left out.
 */
export function myClubPeak(cards: readonly FatalCard[]): number {
  if (cards.length < MYCLUB_DUELS) return 0;
  const side = MYCLUB_MAX_PER_ROLE + 1;
  const idx = (a: number, c: number, d: number) => (a * side + c) * side + d;
  const skipped = cards.length - MYCLUB_DUELS;
  // best[left][state]: best sum with `left` cards still to leave out; -1 = unreachable.
  let best = Array.from({ length: skipped + 1 }, () => new Array<number>(ROLE_STATES).fill(-1));
  best[skipped][0] = 0;
  for (const card of cards) {
    const next = Array.from({ length: skipped + 1 }, () => new Array<number>(ROLE_STATES).fill(-1));
    for (let left = 0; left <= skipped; left++) {
      for (let a = 0; a < side; a++) for (let c = 0; c < side; c++) for (let d = 0; d < side; d++) {
        const cur = best[left][idx(a, c, d)];
        if (cur < 0) continue;
        const upd = (l: number, i: number, v: number) => { if (v > next[l][i]) next[l][i] = v; };
        if (left > 0) upd(left - 1, idx(a, c, d), cur);
        if (a < MYCLUB_MAX_PER_ROLE) upd(left, idx(a + 1, c, d), cur + card.att);
        if (c < MYCLUB_MAX_PER_ROLE) upd(left, idx(a, c + 1, d), cur + card.ctl);
        if (d < MYCLUB_MAX_PER_ROLE) upd(left, idx(a, c, d + 1), cur + card.def);
      }
    }
    best = next;
  }
  let peak = 0;
  for (let a = MYCLUB_MIN_PER_ROLE; a < side; a++) for (let c = MYCLUB_MIN_PER_ROLE; c < side; c++) for (let d = MYCLUB_MIN_PER_ROLE; d < side; d++) {
    if (a + c + d === MYCLUB_DUELS) peak = Math.max(peak, best[0][idx(a, c, d)]);
  }
  return peak;
}

/** How weak a card is for the filler choice: its best stat, then the sum of the three (lower = weaker). */
const fillerRank = (c: FatalCard): number => Math.max(c.att, c.ctl, c.def) * 1000 + c.att + c.ctl + c.def;

/**
 * My Club: the filler card (index), the 11th one that does not need to fight in the 10 duels: among the cards whose
 * absence keeps the peak (a card there only for chemistry always is one), the weakest, i.e. the lowest best stat, then
 * the lowest ATA + CON + DEF; first index on a full tie. -1 unless there are exactly 11 cards.
 */
export function myClubReserve(cards: readonly FatalCard[]): number {
  if (cards.length !== MYCLUB_DUELS + 1) return -1;
  const peak = myClubPeak(cards);
  let best = -1;
  cards.forEach((card, i) => {
    if (best >= 0 && fillerRank(card) >= fillerRank(cards[best])) return;
    if (myClubPeak(cards.filter((_, j) => j !== i)) === peak) best = i;
  });
  return best;
}

/** Sum of ATA + CON + DEF (effective values) of the whole squad: the My Club tie-break. */
export const globalStats = (cards: readonly FatalCard[]): number => cards.reduce((sum, c) => sum + c.att + c.ctl + c.def, 0);

/**
 * My Club objective (user): the peak stats spread over the three roles decide the squad (peak / 1000, about 0 to 1),
 * then the global stats of the squad (1e-6 per point). The simulated win rate is shown but no longer decides.
 */
export const myClubScore = (cards: readonly FatalCard[]): number => myClubPeak(cards) / 1000 + globalStats(cards) * 1e-6;

/**
 * Optimizer score, in order of priority: win rate (draws half), then the average goal/point margin, then the squad
 * strength. The weights keep that order: one more match won among a few hundred outweighs a small margin change, and
 * the strength only decides between squads that play the same.
 */
const MARGIN_WEIGHT = 0.001;
const STRENGTH_WEIGHT = 1e-6;
export const fitnessScore = (s: WinStats, strength = 0): number =>
  winScore(s) + MARGIN_WEIGHT * s.margin + STRENGTH_WEIGHT * strength;
