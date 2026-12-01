import type { Progress, RunStatus } from './useGenerator';

interface Props {
  status: RunStatus;
  progress: Progress;
  error: string | null;
  onRun: () => void;
  onCancel: () => void;
  /** With locked players chemistry 33 is no longer required (the most possible is sought). */
  hasLocks: boolean;
}

/** Generate / cancel buttons, chemistry badge and progress bar (phase + percentage). */
export function RunControls({ status, progress, error, onRun, onCancel, hasLocks }: Props) {
  const running = status === 'running';
  const percent = Math.round(Math.min(Math.max(progress.fraction, 0), 1) * 100);
  return (
    <div className="gen-run">
      <p className="gen-chem-badge">
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1l5 5-5 5-5-5z" /></svg>
        {hasLocks ? 'Química máxima posible (hay fijos)' : 'Química 33 obligatoria'}
      </p>
      <div className="gen-run-btns">
        <button type="button" className="gen-go" disabled={running} onClick={onRun}>
          {running ? 'Generando…' : 'Generar plantilla'}
        </button>
        {running && <button type="button" className="gen-cancel" onClick={onCancel}>Cancelar</button>}
      </div>
      {running && (
        <div className="gen-progress">
          <div className="gen-progress-text">
            <span>{progress.phase}</span>
            <b>{percent} %</b>
          </div>
          <div
            className="gen-bar" role="progressbar" aria-label="Progreso de la generación" aria-valuemin={0}
            aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${progress.phase}, ${percent} %`}
          >
            <span style={{ transform: `scaleX(${percent / 100})` }} />
          </div>
        </div>
      )}
      {error && <p className="gen-error" role="alert">No se pudo generar la plantilla: {error}</p>}
    </div>
  );
}
