import {
  choose, COUNTER, duel, DUEL_TYPES, makeRng, MYCLUB_DUELS, playOut, respond,
  type DuelType, type FatalCard, type MatchScore,
} from './fatal';
import { compareCover, coverOf, rankCandidates, type AnswerCover } from './myClubSafe';

/**
 * Fatal My Club guide: which card and stat to play in each duel of a real match.
 *   - The rival squad is unknown: it is one of the squads sampled under the rival OVR cap (one "particle" each).
 *   - Every duel already played is replayed in each particle with the duel policies. When the model's card does not
 *     give the result the user marked, another card that does is used and the particle weighs less (much less when no
 *     card of the particle explains it).
 *   - A clue can name the exact card (`known`) or list every card the rival could be playing (`candidates`, from a
 *     slot plus a league / nation / club): the answer is then the safest one against them (see myClubSafe).
 *   - Each option is scored by playing the rest of the match (duel 11 included) in every particle: more wins first
 *     (draws count half), then the better average margin, then the cheaper card (strong cards stay for later).
 */
export type Outcome = 'win' | 'draw' | 'loss';

/** What the game shows about the rival card on its turn: its league, nation or club (or the icon / hero symbol). */
export interface RivalClue {
  fits: (card: FatalCard) => boolean;
  /** Cards that match the clue, played instead when a sampled rival squad has none. */
  standIns: readonly FatalCard[];
  /** Every card the rival could be playing (slot + attribute): the answer is chosen to be safe against them. */
  candidates?: readonly FatalCard[];
  /** The exact card the rival plays, when the user knows it. */
  known?: FatalCard;
}

/** A duel already played; `cardId` is always my card and `result` is from my side. */
export type PlayLog =
  | { kind: 'mine'; cardId: string; type: DuelType; result: Outcome }
  | { kind: 'rival'; cardId: string; type: DuelType; clue: RivalClue | null; result: Outcome }
  | { kind: 'final'; result: Outcome };

export interface GuideSetup {
  /** My 11 duel cards. */
  me: readonly FatalCard[];
  /** Possible rival squads (sampled with the rival OVR cap). */
  rivals: readonly (readonly FatalCard[])[];
  meStarts: boolean;
}

/** choose = my turn; answer = the rival chose a stat; final = duel 11; over = the match ended. */
export type GuidePhase = 'choose' | 'answer' | 'final' | 'over';
export interface GuideStatus {
  phase: GuidePhase;
  /** 0-based index of the next duel. */
  duel: number;
  score: MatchScore;
  /** My cards not played yet. */
  hand: FatalCard[];
}

export interface Particle { theirs: FatalCard[]; weight: number }
/** The card and stat to play, and the share of simulated matches won / drawn after playing it. */
export interface Advice {
  cardId: string; type: DuelType; win: number; draw: number;
  /** Against a partly known rival card: what the answer covers. */
  cover?: AnswerCover;
}

/** Rival squads used by the guide (the same model as the generator's opponents). */
export const GUIDE_RIVALS = 200;
/** Weight kept by a particle for each result it cannot explain. */
/** Duels that decide the match: reaching it wins (or loses) it, and the game then lets you simulate the rest. */
export const MYCLUB_CLINCH = Math.floor(MYCLUB_DUELS / 2) + 1;
export const MISMATCH_WEIGHT = 0.1;
/**
 * Weight kept when the result is possible but not with the card the model expects. The rival never sees my value
 * (only the stat and a clue), so it often answers with another card than the cheapest one that wins.
 */
export const UNLIKELY_WEIGHT = 0.5;
const SEED = 2711;
const EPS = 1e-9;

const outcomeOf = (r: number): Outcome => (r > 0 ? 'win' : r < 0 ? 'loss' : 'draw');
const without = (cards: readonly FatalCard[], card: FatalCard) => cards.filter((c) => c !== card);
const addResult = (score: MatchScore, r: number): MatchScore =>
  ({ me: score.me + (r > 0 ? 1 : 0), opp: score.opp + (r < 0 ? 1 : 0) });
const isMyTurn = (setup: GuideSetup, d: number) => (d % 2 === 0) === setup.meStarts;

export function guideStatus(setup: GuideSetup, plays: readonly PlayLog[]): GuideStatus {
  const used = new Set(plays.flatMap((p) => (p.kind === 'final' ? [] : [p.cardId])));
  const score = { me: 0, opp: 0 };
  for (const p of plays) {
    if (p.result === 'win') score.me += 1;
    else if (p.result === 'loss') score.opp += 1;
  }
  const d = plays.length;
  let phase: GuidePhase = 'over';
  const clinched = score.me >= MYCLUB_CLINCH || score.opp >= MYCLUB_CLINCH;
  if (clinched) phase = 'over';
  else if (d < MYCLUB_DUELS) phase = isMyTurn(setup, d) ? 'choose' : 'answer';
  else if (d === MYCLUB_DUELS && score.me === score.opp) phase = 'final';
  return { phase, duel: d, score, hand: setup.me.filter((c) => !used.has(c.id)) };
}

const lowestWorth = (cards: readonly FatalCard[]) => cards.reduce((a, b) => (b.worth < a.worth ? b : a));

/** The rival's answer to my card: the model's answer if it gives the marked result, else the cheapest card that does. */
function rivalAnswer(theirs: readonly FatalCard[], mine: FatalCard, type: DuelType, result: Outcome) {
  const explains = (c: FatalCard) => outcomeOf(duel(mine, type, c, COUNTER[type])) === result;
  const model = respond({ card: mine, type }, theirs).card;
  if (explains(model)) return { card: model, weight: 1 };
  const fitting = theirs.filter(explains);
  return fitting.length ? { card: lowestWorth(fitting), weight: UNLIKELY_WEIGHT } : { card: model, weight: MISMATCH_WEIGHT };
}

interface RivalMove {
  /** The card the rival plays. */
  played: FatalCard;
  /** The card that leaves its squad (another one when a stand-in plays). */
  removed: FatalCard;
  /** How well the move explains the clue and the result (1 = what the model expects). */
  weight: number;
}

/**
 * The card the rival attacks with on its turn (stat known): the model's pick among its cards that match the clue, or
 * another matching card when only that one explains the result. With no matching card in the squad, a stand-in that
 * matches plays instead of the model's pick.
 */
function rivalMove(
  theirs: readonly FatalCard[], hand: readonly FatalCard[], type: DuelType, clue: RivalClue | null, rng: () => number,
  explains: (c: FatalCard) => boolean = () => true,
): RivalMove {
  const pick = (cards: readonly FatalCard[]) => choose(cards, hand, [type]).card;
  if (clue?.known) {
    // The user knows the card: it plays, and leaves the squad when the squad has it (else a stand-in goes).
    const card = clue.known;
    return { played: card, removed: theirs.find((c) => c.id === card.id) ?? pick(theirs), weight: 1 };
  }
  const fitting = clue ? theirs.filter(clue.fits) : theirs;
  if (fitting.length) {
    const model = pick(fitting);
    if (explains(model)) return { played: model, removed: model, weight: 1 };
    const own = fitting.filter(explains);
    if (own.length) {
      const card = pick(own);
      return { played: card, removed: card, weight: UNLIKELY_WEIGHT };
    }
  }
  const standIns = clue ? clue.standIns.filter(explains) : [];
  if (standIns.length) {
    // A squad without any card that matches the clue simply did not sample it; one that had them is less likely.
    const weight = fitting.length ? UNLIKELY_WEIGHT : 1;
    return { played: standIns[Math.floor(rng() * standIns.length)], removed: pick(theirs), weight };
  }
  const card = pick(fitting.length ? fitting : theirs);
  return { played: card, removed: card, weight: MISMATCH_WEIGHT };
}

/** Each possible rival squad after the duels already played, with how well it explains their results. */
export function replay(setup: GuideSetup, plays: readonly PlayLog[]): Particle[] {
  return setup.rivals.map((squad, i) => {
    const rng = makeRng(SEED + i);
    let theirs = [...squad];
    let hand = [...setup.me];
    let weight = 1;
    for (const play of plays) {
      if (play.kind === 'final') continue;
      const card = hand.find((c) => c.id === play.cardId);
      if (!card) continue;
      if (play.kind === 'mine') {
        const answer = rivalAnswer(theirs, card, play.type, play.result);
        theirs = without(theirs, answer.card);
        weight *= answer.weight;
      } else {
        const counter = COUNTER[play.type];
        const explains = (c: FatalCard) => outcomeOf(duel(card, counter, c, play.type)) === play.result;
        const move = rivalMove(theirs, hand, play.type, play.clue, rng, explains);
        theirs = without(theirs, move.removed);
        weight *= move.weight;
      }
      hand = without(hand, card);
    }
    return { theirs, weight };
  });
}

interface Scored {
  card: FatalCard; type: DuelType; value: number; margin: number; win: number; draw: number; cover?: AnswerCover;
}

/** Weighted share of wins / draws and average margin of the final scores, one per particle. */
function tally(particles: readonly Particle[], finalScore: (p: Particle, i: number) => MatchScore) {
  let total = 0;
  let win = 0;
  let draw = 0;
  let margin = 0;
  particles.forEach((p, i) => {
    const s = finalScore(p, i);
    total += p.weight;
    margin += p.weight * (s.me - s.opp);
    if (s.me > s.opp) win += p.weight;
    else if (s.me === s.opp) draw += p.weight;
  });
  return { value: (win + draw / 2) / total, margin: margin / total, win: win / total, draw: draw / total };
}

const better = (a: Scored, b: Scored) => {
  if (a.cover && b.cover) {
    const safer = compareCover(a.cover, b.cover);
    if (safer !== 0) return safer > 0;
  }
  if (Math.abs(a.value - b.value) > EPS) return a.value > b.value;
  if (Math.abs(a.margin - b.margin) > EPS) return a.margin > b.margin;
  return a.card.worth < b.card.worth;
};

function best(options: readonly Scored[]): Advice | null {
  if (!options.length) return null;
  const top = options.reduce((a, b) => (better(b, a) ? b : a));
  return { cardId: top.card.id, type: top.type, win: top.win, draw: top.draw, ...(top.cover ? { cover: top.cover } : {}) };
}

/** My turn: the card and stat that win the most simulated matches. */
export function adviseChoice(setup: GuideSetup, plays: readonly PlayLog[]): Advice | null {
  const { duel: d, score, hand } = guideStatus(setup, plays);
  const particles = replay(setup, plays);
  const options = hand.flatMap((card) => DUEL_TYPES.map((type) => {
    const t = tally(particles, (p) => {
      const answer = respond({ card, type }, p.theirs);
      return playOut(without(hand, card), without(p.theirs, answer.card), d + 1, setup.meStarts, addResult(score, -answer.result));
    });
    return { card, type, ...t };
  }));
  return best(options);
}

/** The rival chose `type` (and maybe showed a clue): the card to answer with, using the counter stat. */
export function adviseAnswer(setup: GuideSetup, plays: readonly PlayLog[], type: DuelType, clue: RivalClue | null): Advice | null {
  const { duel: d, score, hand } = guideStatus(setup, plays);
  const counter = COUNTER[type];
  // The rival's card does not depend on my answer: guess it once per particle.
  const particles = replay(setup, plays);
  const moves = particles.map((p, i) => rivalMove(p.theirs, hand, type, clue, makeRng(SEED * 7 + d * 101 + i)));
  // Several possible cards (not the exact one): rank the answers by how safe they are against all of them.
  const ranked = clue && !clue.known && clue.candidates?.length ? rankCandidates(clue.candidates, type) : null;
  const options = hand.map((card) => {
    const t = tally(particles, (p, i) => {
      const { played, removed } = moves[i];
      const r = duel(card, counter, played, type);
      return playOut(without(hand, card), without(p.theirs, removed), d + 1, setup.meStarts, addResult(score, r));
    });
    return { card, type: counter, ...t, ...(ranked ? { cover: coverOf(card, type, ranked) } : {}) };
  });
  return best(options);
}
