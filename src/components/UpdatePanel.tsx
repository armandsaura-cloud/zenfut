import { useEffect, useState } from 'react';
import type { RunResult } from '../updater/runner';
import { resultText, type ScheduleInfo, type UpdateStatus } from '../lib/updates';
import './UpdatePanel.css';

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
  const rollback = async () => {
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
          <button type="button" className="updates-secondary" disabled={busy !== null || !status?.active || !window.zenfut} onClick={rollback}>{busy === 'rollback' ? 'Volviendo…' : 'Volver a los datos anteriores'}</button>
        </div>
        <div className="updates-schedule">
          <div><strong>Buscar cada día a las 20:00</strong><span>Hora de España en este equipo. Si está apagado, se ejecutará al volver a encenderlo.</span></div>
          {schedule?.supported ? <button type="button" className={`updates-switch${schedule.enabled ? ' on' : ''}`} role="switch" aria-checked={schedule.enabled} disabled={busy !== null} onClick={toggle}><i /></button> : <small>Disponible al instalar la aplicación en Windows.</small>}
        </div>
        {(message || schedule?.error) && <p className="updates-message" role="status">{schedule?.error ?? message}</p>}
      </section>
    </div>
  );
}
