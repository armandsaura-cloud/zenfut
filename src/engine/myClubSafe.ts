import { COUNTER, duel, type DuelType, type FatalCard } from './fatal';

/**
 * Safe answer against a rival card that is only partly known (a slot plus a league / nation / club clue).
 *   - The candidates are every card the rival could be playing, strongest first for the stat it chose.
 *   - The plausible ones are the top PLAUSIBLE_TOP (ties at the cut included): the rival attacks with its strongest
 *     card for the stat it chose, so these are the ones that must not catch me out.
 * An answer is better when (1) its worst result over the plausible candidates is better, then (2) it beats more
 * candidates overall (a draw counts half). The caller breaks the remaining ties with the match simulation and the
 * cheaper card.
 */
export const PLAUSIBLE_TOP = 5;
/** Candidates named in "pierdes contra …". */
export const LOST_TO_SHOWN = 3;

export interface AnswerCover {
  /** Possible rival cards. */
  total: number;
  wins: number;
  draws: number;
  /** Candidates that beat this answer, strongest first. */
  lostTo: readonly string[];
  /** Worst result (+1 win, 0 draw, -1 loss) over the plausible candidates. */
  worst: number;
}

/** Candidates ordered by the stat the rival chose (then TOTAL, the duel tiebreak), strongest first. */
export function rankCandidates(candidates: readonly FatalCard[], type: DuelType): FatalCard[] {
  return [...candidates].sort((a, b) => b[type] - a[type] || b.total - a.total);
}

/** The strongest candidates for the chosen stat: the top PLAUSIBLE_TOP, plus any tied with the last one. */
export function plausibleCount(ranked: readonly FatalCard[], type: DuelType): number {
  if (ranked.length <= PLAUSIBLE_TOP) return ranked.length;
  const cut = ranked[PLAUSIBLE_TOP - 1];
  let n = PLAUSIBLE_TOP;
  while (n < ranked.length && ranked[n][type] === cut[type] && ranked[n].total === cut.total) n += 1;
  return n;
}

/** How my card answers the rival's stat `type` against every candidate (`ranked` = strongest first). */
export function coverOf(card: FatalCard, type: DuelType, ranked: readonly FatalCard[]): AnswerCover {
  const counter = COUNTER[type];
  const plausible = plausibleCount(ranked, type);
  const lostTo: string[] = [];
  let wins = 0;
  let draws = 0;
  let worst = 1;
  ranked.forEach((k, i) => {
    const r = duel(card, counter, k, type);
    if (r > 0) wins += 1;
    else if (r === 0) draws += 1;
    else lostTo.push(k.id);
    if (i < plausible) worst = Math.min(worst, r);
  });
  return { total: ranked.length, wins, draws, lostTo, worst };
}

/** > 0 when `a` is the safer answer, < 0 when `b` is, 0 when they tie. */
export function compareCover(a: AnswerCover, b: AnswerCover): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  return a.wins + a.draws / 2 - (b.wins + b.draws / 2);
}
