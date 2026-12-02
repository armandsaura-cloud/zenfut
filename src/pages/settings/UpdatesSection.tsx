import { useState } from 'react';
import type { RunResult } from '../../updater/runner';
import { resultText, type ScheduleInfo, type UpdateStatus } from '../../lib/updates/updates';
import { CHECK_TIMES_UTC } from '../../updater/schedule';
import { ConfirmBar } from '../../components/ConfirmBar';

/** The scheduled run times (UTC, see CHECK_TIMES_UTC) in this PC's local time, earliest first: "10:00 y 22:30". */
function scheduleTimes(): string {
  return CHECK_TIMES_UTC.map((time) => {
    const [h, m] = time.split(':').map(Number);
    const at = new Date();
    at.setUTCHours(h, m, 0, 0);
    return at.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }).sort().join(' y ');
}

const CHECK_TIME = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' });

/** What the Actualizaciones block needs from App (which owns the update status and schedule). */
export interface UpdateControls {
  status: UpdateStatus | null;
  schedule: ScheduleInfo | null;
  onRun: () => Promise<RunResult | null>;
  onRollback: () => Promise<void>;
  onSchedule: (enabled: boolean) => Promise<void>;
}

/** Configuración > Actualizaciones: look for new data now, the twice-a-day schedule, go back to the previous data. */
export function UpdatesSection({ status, schedule, onRun, onRollback, onSchedule }: UpdateControls) {
  const [busy, setBusy] = useState<'run' | 'rollback' | 'schedule' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmRollback, setConfirmRollback] = useState(false);

  const run = async () => {
    setBusy('run'); setMessage(null);
    try { const result = await onRun(); if (result) setMessage(resultText(result)); }
    catch (err) { setMessage(`No se pudo actualizar: ${err instanceof Error ? err.message : String(err)}`); }
    finally { setBusy(null); }
  };
  const rollback = async () => {
    setConfirmRollback(false);
    setBusy('rollback'); setMessage(null);
    try { await onRollback(); setMessage('Se han vuelto a usar los datos anteriores. Recarga para verlos.'); }
    catch (err) { setMessage(`No se pudo volver atrás: ${err instanceof Error ? err.message : String(err)}`); }
    finally { setBusy(null); }
  };
  const toggle = async () => {
    if (!schedule) return;
    setBusy('schedule'); setMessage(null);
    try { await onSchedule(!schedule.enabled); }
    catch (err) { setMessage(`No se pudo cambiar la programación: ${err instanceof Error ? err.message : String(err)}`); }
    finally { setBusy(null); }
  };

  return (
    <>
      <p className="updates-copy">Las novedades se descargan desde el servidor oficial y se guardan aparte. Puedes volver a los datos instalados cuando quieras.</p>
      <div className="updates-state">
        <span>{status?.active ? 'Datos descargados en uso' : 'Datos incluidos en la instalación'}</span>
        {status?.lastCheck && <small>Última comprobación: {CHECK_TIME.format(new Date(status.lastCheck))}</small>}
      </div>
      <div className="updates-actions">
        <button type="button" className="updates-primary" disabled={busy !== null || !window.zenfut} onClick={run}>{busy === 'run' ? 'Buscando…' : 'Buscar novedades'}</button>
        <button type="button" className="updates-secondary" disabled={busy !== null || !status?.active || !window.zenfut} onClick={() => setConfirmRollback(true)}>{busy === 'rollback' ? 'Volviendo…' : 'Volver a los datos anteriores'}</button>
      </div>
      {confirmRollback && (
        <ConfirmBar
          question="¿Volver a los datos anteriores? Se dejan de usar los datos descargados ahora en uso y no se puede deshacer desde aquí: para tenerlos otra vez habrá que volver a buscar novedades."
          confirmLabel="Sí, volver atrás" onConfirm={() => void rollback()} onCancel={() => setConfirmRollback(false)}
        />
      )}
      <div className="updates-schedule">
        <div>
          <strong id="updates-schedule-label">Buscar dos veces al día ({scheduleTimes()})</strong>
          <span id="updates-schedule-hint">Descarga los datos ya calculados en internet y solo calcula en este equipo lo que falte. Si está apagado, se ejecutará al volver a encenderlo.</span>
        </div>
        {schedule?.supported
          ? (
            <button
              type="button" className={`updates-switch${schedule.enabled ? ' on' : ''}`} role="switch" aria-checked={schedule.enabled}
              aria-labelledby="updates-schedule-label" aria-describedby="updates-schedule-hint" disabled={busy !== null} onClick={toggle}
            ><i /></button>
          )
          : <small>Disponible al instalar la aplicación en Windows.</small>}
      </div>
      {(message || schedule?.error) && <p className="updates-message" role="status">{schedule?.error ?? message}</p>}
    </>
  );
}
