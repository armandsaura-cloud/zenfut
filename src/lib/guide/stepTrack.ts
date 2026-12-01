import type { GuidePhase, Outcome } from '../../engine/myClubGuide';

export type StepState = 'done' | 'current' | 'pending';

export interface TrackStep {
  /** 1-based duel number (11 is the tie-break). */
  n: number;
  state: StepState;
  /** Only on done steps. */
  result?: Outcome;
}

const REGULAR_DUELS = 10;
const TIEBREAK = 11;

/**
 * The duel track of the My Club guide: duels 1–10 (plus 11 once the match is tied after 10, or was played),
 * each done (with its result), current (the one being played) or pending. When the match is over nothing is current.
 */
export function stepTrackModel(results: readonly Outcome[], phase: GuidePhase | null): TrackStep[] {
  const total = results.length > REGULAR_DUELS || phase === 'final' ? TIEBREAK : REGULAR_DUELS;
  const steps: TrackStep[] = [];
  for (let n = 1; n <= total; n++) {
    const result = results[n - 1];
    if (result) steps.push({ n, state: 'done', result });
    else if (n === results.length + 1 && phase !== 'over') steps.push({ n, state: 'current' });
    else steps.push({ n, state: 'pending' });
  }
  return steps;
}
