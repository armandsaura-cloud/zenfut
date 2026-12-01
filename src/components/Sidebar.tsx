import type { PageId } from '../pages/registry';
import { PAGES } from '../pages/registry';
import { footerText, type UpdateStatus } from '../lib/updates/updates';
import { IS_WEB } from '../lib/platform/platform';
import { Wordmark } from './Wordmark';
import './Wordmark.css';
import { NavIcon } from './popart/NavIcon';
import './Sidebar.css';
import '../styles/popart.css';

interface Props {
  current: PageId;
  onChange: (page: PageId) => void;
  updateStatus: UpdateStatus | null;
  /** Opens the update panel (schedule, go back to the previous data…). */
  onUpdates: () => void;
  /** Looks for new data right now (the scheduled runs stay as they are). */
  onRefresh: () => void;
  refreshing: boolean;
  /** Result of the last manual refresh, shown for a few seconds. */
  refreshNote: string | null;
}

const REFRESH_ICON = 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7';

export function Sidebar({ current, onChange, updateStatus, onUpdates, onRefresh, refreshing, refreshNote }: Props) {
  return (
    <nav className="sidebar" aria-label="Apartados">
      <div className="sidebar-top">
        <div className="sidebar-brand" aria-hidden="true"><Wordmark className="sidebar-wordmark" /></div>
      <ul>
        {PAGES.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={p.id === current ? 'nav-item active' : 'nav-item'}
              aria-current={p.id === current ? 'page' : undefined}
              onClick={() => onChange(p.id)}
            >
              <NavIcon id={p.id} />
              <span className={p.short ? 'nav-label-long' : undefined}>{p.label}</span>
              {p.short && <span className="nav-label-short" aria-hidden="true">{p.short}</span>}
            </button>
          </li>
        ))}
      </ul>
      </div>
      {!IS_WEB && <div className="sidebar-bottom">
        <button
          type="button" className={`sidebar-refresh${refreshing ? ' busy' : ''}`} onClick={onRefresh} disabled={refreshing || !window.zenfut}
          aria-busy={refreshing} title="Busca ahora datos nuevos en el servidor del juego (además de las búsquedas programadas)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={REFRESH_ICON} /></svg>
          <span>{refreshing ? 'Buscando novedades…' : 'Actualizar datos'}</span>
        </button>
        {refreshNote && <p className="sidebar-note" role="status">{refreshNote}</p>}
        <button type="button" className="sidebar-foot" onClick={onUpdates}>{footerText(updateStatus)}</button>
      </div>}
    </nav>
  );
}
