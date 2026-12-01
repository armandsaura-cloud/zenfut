import type { GuidePhase, Outcome } from '../engine/myClubGuide';
import { stepTrackModel, type TrackStep } from '../lib/guide/stepTrack';

const RESULT_WORD: Readonly<Record<Outcome, string>> = { win: 'ganado', draw: 'empatado', loss: 'perdido' };

interface Props {
  results: readonly Outcome[];
  phase: GuidePhase | null;
}

function stepLabel(s: TrackStep): string {
  if (s.state === 'done' && s.result) return `Duelo ${s.n}: ${RESULT_WORD[s.result]}`;
  return s.state === 'current' ? `Duelo ${s.n}: en juego` : `Duelo ${s.n}: pendiente`;
}

/** Progress track of the match: one dot per duel (done coloured by result, current pulsing, pending dim). */
export function StepTrack({ results, phase }: Props) {
  const steps = stepTrackModel(results, phase);
  return (
    <ol className="step-track" aria-label={`Duelos: ${results.length} jugados`}>
      {steps.map((s) => (
        <li
          key={s.n} className={`step-dot ${s.state}${s.result ? ` ${s.result}` : ''}${s.n === 11 ? ' tiebreak' : ''}`}
          aria-current={s.state === 'current' ? 'step' : undefined}
        >
          <span className="step-dot-mark" aria-hidden="true">{s.n}</span>
          <span className="sr-only">{stepLabel(s)}</span>
        </li>
      ))}
    </ol>
  );
}
