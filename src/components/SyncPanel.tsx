import { useEffect, useMemo, useState } from 'react';
import { IS_WEB } from '../lib/platform/platform';
import { qrImage } from '../lib/sync/qr';
import { WEB_APP_URL, formatSyncCode, generateSyncCode, normalizeSyncCode, syncLink } from '../lib/sync/syncDoc';
import { getCloudSync, useSyncState } from '../lib/sync/syncRuntime';
import { syncStatusText } from '../lib/sync/syncText';
import { ConfirmBar } from './ConfirmBar';
import './UpdatePanel.css';
import './SyncPanel.css';

interface Props { onClose: () => void }

const NOTE_MS = 5000;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function QrCode({ text }: { text: string }) {
  const image = useMemo(() => qrImage(text), [text]);
  return (
    <svg className="sync-qr" viewBox={`0 0 ${image.size} ${image.size}`} role="img" aria-label="Código QR para enlazar otro dispositivo (privado)" shapeRendering="crispEdges">
      <rect width={image.size} height={image.size} fill="#fff" />
      <path d={image.path} fill="#000" />
    </svg>
  );
}

export function SyncPanel({ onClose }: Props) {
  const state = useSyncState();
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sync = getCloudSync();

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  useEffect(() => {
    if (!note) return undefined;
    const timer = window.setTimeout(() => setNote(null), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [note]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try { await action(); } catch (err) { setNote(err instanceof Error ? err.message : String(err)); } finally { setBusy(false); }
  };
  const activate = () => run(async () => { setRevealed(true); await sync?.setCode(generateSyncCode()); });
  const applyTyped = () => run(async () => {
    const code = normalizeSyncCode(typed);
    if (!code) throw new Error('El código no es válido: son 26 letras y números (se ignoran espacios y guiones).');
    setTyped('');
    await sync?.setCode(code);
  });
  const [confirmOff, setConfirmOff] = useState(false);
  const deactivate = () => run(async () => { setConfirmOff(false); setRevealed(false); await sync?.disable(); });
  const copy = async (text: string, done: string) => setNote((await copyText(text)) ? done : 'No se pudo copiar: selecciónalo y cópialo a mano.');

  const code = state.code;
  const link = code ? syncLink(IS_WEB ? window.location.origin : WEB_APP_URL, code) : null;
  const shareUrl = IS_WEB ? `${window.location.origin}/` : WEB_APP_URL;

  return (
    <div className="updates-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="updates-panel panel sync-panel" role="dialog" aria-modal="true" aria-labelledby="sync-title">
        <header>
          <div><p className="updates-kicker">NUBE</p><h2 id="sync-title">Sincronización</h2></div>
          <button type="button" className="updates-close" aria-label="Cerrar" onClick={onClose}>×</button>
        </header>
        <p className="updates-copy">
          Mantén tus LTM, evos y objetivos iguales en el PC y en el móvil. Solo se sincronizan tus propias elecciones, y solo
          con quien tenga tu código: sin código no se envía ni se ve nada.
        </p>
        <div className="updates-state">
          <span role="status">{syncStatusText(state)}</span>
          {state.error && <small>{state.error}</small>}
        </div>

        {code === null ? (
          <>
            <div className="updates-actions">
              <button type="button" className="updates-primary" disabled={busy || !sync} onClick={() => void activate()}>Activar sincronización</button>
            </div>
            <p className="sync-hint">Crea un código nuevo y privado. Después podrás enlazar otro dispositivo con él.</p>
            <form className="sync-paste" onSubmit={(e) => { e.preventDefault(); void applyTyped(); }}>
              <label htmlFor="sync-code-input">¿Ya tienes un código de otro dispositivo?</label>
              <div>
                <input
                  id="sync-code-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters"
                  spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X"
                />
                <button type="submit" className="updates-secondary" disabled={busy || typed.trim() === ''}>Usar código</button>
              </div>
            </form>
          </>
        ) : (
          <>
            <p className="sync-warning" role="note">
              <strong>No compartas este código ni el QR.</strong> Quien lo tenga ve y cambia tus LTM y evos.
            </p>
            {revealed && link ? (
              <div className="sync-secret">
                <QrCode text={link} />
                <div>
                  <code className="sync-code">{formatSyncCode(code)}</code>
                  <div className="sync-buttons">
                    <button type="button" className="updates-secondary" onClick={() => void copy(code, 'Código copiado.')}>Copiar código</button>
                    <button type="button" className="updates-secondary" onClick={() => setRevealed(false)}>Ocultar</button>
                  </div>
                  <small>En el otro dispositivo: escanea el QR con la cámara o pega el código.</small>
                </div>
              </div>
            ) : (
              <div className="updates-actions">
                <button type="button" className="updates-secondary" onClick={() => setRevealed(true)}>Mostrar código y QR</button>
              </div>
            )}
            <div className="updates-actions">
              <button type="button" className="updates-primary" disabled={busy || state.status === 'syncing'} onClick={() => void sync?.syncNow()}>Sincronizar ahora</button>
              <button type="button" className="updates-secondary" disabled={busy} onClick={() => setConfirmOff(true)}>Desactivar</button>
            </div>
            {confirmOff && (
              <ConfirmBar
                question={(
                  <>
                    ¿Desactivar la sincronización en este dispositivo? Se borra el código de aquí: si no lo has copiado (o no está en
                    otro dispositivo), no podrás recuperarlo y tendrás que crear uno nuevo. Cópialo antes con «Mostrar código y QR».
                  </>
                )}
                confirmLabel="Sí, desactivar" onConfirm={() => void deactivate()} onCancel={() => setConfirmOff(false)}
              />
            )}
            <p className="sync-hint">Desactivar solo deja de sincronizar en este dispositivo: lo guardado en la nube no se borra.</p>
          </>
        )}

        <div className="sync-share">
          <div><strong>Compartir la web con amigos</strong><span>Enlace público, sin tu código. Cada persona tiene sus propios datos.</span></div>
          <button type="button" className="updates-secondary" onClick={() => void copy(shareUrl, 'Enlace de la web copiado (sin código).')}>Copiar enlace de la web</button>
        </div>
        {note && <p className="updates-message" role="status">{note}</p>}
      </section>
    </div>
  );
}
