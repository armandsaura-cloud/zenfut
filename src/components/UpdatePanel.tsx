import { useEffect, useState } from 'react';
import type { RunResult } from '../updater/runner';
import { resultText, type ScheduleInfo, type UpdateStatus } from '../lib/updates/updates';
import { CHECK_TIMES_UTC } from '../updater/schedule';
import { ConfirmBar } from './ConfirmBar';
import './UpdatePanel.css';

/** The scheduled run times (UTC, see CHECK_TIMES_UTC) in this PC's local time, earliest first: "10:00 y 22:30". */
function scheduleTimes(): string {
  return CHECK_TIMES_UTC.map((time) => {
    const [h, m] = time.split(':').map(Number);
    const at = new Date();
    at.setUTCHours(h, m, 0, 0);
    return at.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }).sort().join(' y ');
}

interface Props {
  status: UpdateStatus | null;
  schedule: ScheduleInfo | null;
  onClose: () => void;
  onRun: () => Promise<RunResult | null>;
  onRollback: () => Promise<void>;
  onSchedule: (enabled: boolean) => Promise<void>;
}

export function UpdatePanel({ status, schedule, onClose, onRun, onRollback, onSchedule }: Props) {
  const [busy, setBusy] = useState<'run' | 'rollback' | 'schedule' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const run = async () => {
    setBusy('run'); setMessage(null);
    try { const result = await onRun(); if (result) setMessage(resultText(result)); }
    finally { setBusy(null); }
  };
  const [confirmRollback, setConfirmRollback] = useState(false);
  const rollback = async () => {
    setConfirmRollback(false);
    setBusy('rollback'); setMessage(null);
    try { await onRollback(); setMessage('Se han vuelto a usar los datos anteriores. Recarga para verlos.'); }
    finally { setBusy(null); }
  };
  const toggle = async () => {
    if (!schedule) return;
    setBusy('schedule'); setMessage(null);
    try { await onSchedule(!schedule.enabled); }
    finally { setBusy(null); }
  };

  return (
    <div className="updates-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="updates-panel panel" role="dialog" aria-modal="true" aria-labelledby="updates-title">
        <header><div><p className="updates-kicker">DATOS</p><h2 id="updates-title">Actualización de ZENFUT</h2></div><button type="button" className="updates-close" aria-label="Cerrar" onClick={onClose}>×</button></header>
        <p className="updates-copy">Las novedades se descargan desde el servidor oficial y se guardan aparte. Puedes volver a los datos instalados cuando quieras.</p>
        <div className="updates-state">
          <span>{status?.active ? 'Datos descargados en uso' : 'Datos incluidos en la instalación'}</span>
          {status?.lastCheck && <small>Última comprobación: {new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(status.lastCheck))}</small>}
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
          <div><strong>Buscar dos veces al día ({scheduleTimes()})</strong><span>Descarga los datos ya calculados en internet y solo calcula en este equipo lo que falte. Si está apagado, se ejecutará al volver a encenderlo.</span></div>
          {schedule?.supported ? <button type="button" className={`updates-switch${schedule.enabled ? ' on' : ''}`} role="switch" aria-checked={schedule.enabled} disabled={busy !== null} onClick={toggle}><i /></button> : <small>Disponible al instalar la aplicación en Windows.</small>}
        </div>
        {(message || schedule?.error) && <p className="updates-message" role="status">{schedule?.error ?? message}</p>}
      </section>
    </div>
  );
}
