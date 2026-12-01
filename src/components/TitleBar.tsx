import { useEffect, useState } from 'react';
import { IS_WEB } from '../lib/platform/platform';
import { useSyncState } from '../lib/sync/syncRuntime';
import { syncStatusText } from '../lib/sync/syncText';
import { Wordmark } from './Wordmark';
import { ZoomIndicator } from './ZoomIndicator';
import './Wordmark.css';
import './SyncPanel.css';
import './TitleBar.css';

interface Props {
  /** Web build only: "Datos del 23/11/2026", shown where the desktop app has the window controls. */
  dataLabel?: string | null;
  /** Opens the sync panel (only given where sync exists). */
  onSync?: () => void;
}

export function TitleBar({ dataLabel, onSync }: Props) {
  const sync = useSyncState();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    window.zenfut?.isMaximized().then(setMaximized).catch(() => setMaximized(false));
    return window.zenfut?.onMaximizedChange(setMaximized);
  }, []);

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <Wordmark className="brand-wordmark" />
      </div>
      <div className="titlebar-right">
      {IS_WEB && dataLabel && <span className="titlebar-data" role="status">{dataLabel}</span>}
      {onSync && (
        <button type="button" className="titlebar-sync" data-status={sync.status} onClick={onSync} title={syncStatusText(sync)}>
          <i aria-hidden="true" />Sincronización
        </button>
      )}
      {!IS_WEB && <div className="titlebar-controls">
        <button type="button" aria-label="Minimizar" onClick={() => window.zenfut?.minimize()}>
          <svg viewBox="0 0 12 12"><path d="M2 6h8" /></svg>
        </button>
        <button type="button" aria-label={maximized ? 'Restaurar' : 'Maximizar'} onClick={() => window.zenfut?.toggleMaximize()}>
          {maximized
            ? <svg viewBox="0 0 12 12"><path d="M3.5 4.5h4v4h-4zM4.5 3.5h4v4" /></svg>
            : <svg viewBox="0 0 12 12"><path d="M2.5 2.5h7v7h-7z" /></svg>}
        </button>
        <button type="button" className="close" aria-label="Cerrar" onClick={() => window.zenfut?.close()}>
          <svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" /></svg>
        </button>
      </div>}
      </div>
      {!IS_WEB && <ZoomIndicator />}
    </header>
  );
}
