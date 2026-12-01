import { BreathLoader } from '../../components/BreathLoader';
import { slotsDone } from '../../engine/fatalSquads';
import type { FatalSquadsState } from './fatalSquadsService';
import { generatingNotice } from './fatalText';

/** What the user's LTM / evolved cards did to the squads: computing progress, then how many squads use them. */
export function UserCardsStatus({ state, usedIn, total, missingCount = 0 }: {
  state: FatalSquadsState; usedIn: number; total: number; missingCount?: number;
}) {
  const { fraction, total: steps } = state.progress;
  const done = slotsDone(state.slots);
  const pct = Math.round(((done + fraction) / steps) * 100);
  if (state.error) {
    return <p className="fg-status warn" role="alert">No se pudieron generar las plantillas: {state.error}</p>;
  }
  if (state.personalizing) {
    return (
      <div className="fg-status" role="status">
        <p>{generatingNotice(done, steps, true)}</p>
        <div className="sbc-progress" role="progressbar" aria-label="Progreso de las plantillas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  if (!state.personalized) return null;
  const missingNote = missingCount > 0 ? ` Las plantillas no usan tus ${missingCount} ${missingCount === 1 ? 'carta faltante' : 'cartas faltantes'}.` : '';
  if (usedIn === 0) {
    return <p className="fg-status" role="status">Tus cartas LTM/evos no entran en ninguna plantilla de esta semana.{missingNote}</p>;
  }
  return (
    <p className="fg-status ok" role="status">
      Tus cartas LTM/evos entran en {usedIn} de {total} plantillas (marcadas con «Tus cartas»).{missingNote}
    </p>
  );
}

/** First-time computation of the week's squads (progress bar), or the error that stopped it. */
export function Computing({ state }: { state: FatalSquadsState }) {
  const { done, total, fraction } = state.progress;
  const pct = Math.round(((done + fraction) / total) * 100);
  if (state.error) {
    return <div className="gen-warning panel" role="alert"><h2 className="gen-h2">Error al calcular</h2><p>{state.error}</p></div>;
  }
  return (
    <div className="gen-empty panel sbc-solving">
      <BreathLoader size={88} percent={pct} />
      <p role="status">Preparando las plantillas de esta semana ({done}/{total})… Solo pasa una vez con datos nuevos.</p>
      <div className="sbc-progress" role="progressbar" aria-label="Progreso del cálculo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
