import type { PageDef, PageId } from '../pages/registry';
import { MAIN_PAGES, PINNED_PAGES } from '../pages/registry';
import { COPYRIGHT_SHORT } from '../pages/settings/legal';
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
  /** Looks for new data right now (the scheduled runs stay as they are). */
  onRefresh: () => void;
  refreshing: boolean;
  /** Result of the last manual refresh, shown for a few seconds. */
  refreshNote: string | null;
}

const REFRESH_ICON = 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7';

function NavList({ pages, current, onChange, className }: { pages: readonly PageDef[]; current: PageId; onChange: (page: PageId) => void; className?: string }) {
  return (
    <ul className={className}>
      {pages.map((p) => (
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
  );
}

export function Sidebar({ current, onChange, updateStatus, onRefresh, refreshing, refreshNote }: Props) {
  return (
    <nav className="sidebar" aria-label="Apartados">
      <div className="sidebar-top">
        <div className="sidebar-brand" aria-hidden="true"><Wordmark className="sidebar-wordmark" /></div>
        <NavList pages={MAIN_PAGES} current={current} onChange={onChange} />
      </div>
      <div className="sidebar-bottom">
        <NavList pages={PINNED_PAGES} current={current} onChange={onChange} className="sidebar-pinned" />
        {!IS_WEB && <>
          <button
            type="button" className={`sidebar-refresh${refreshing ? ' busy' : ''}`} onClick={onRefresh} disabled={refreshing || !window.zenfut}
            aria-busy={refreshing} title="Busca ahora datos nuevos en el servidor del juego (además de las búsquedas programadas)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={REFRESH_ICON} /></svg>
            <span>{refreshing ? 'Buscando novedades…' : 'Actualizar datos'}</span>
          </button>
          {refreshNote && <p className="sidebar-note" role="status">{refreshNote}</p>}
          <button type="button" className="sidebar-foot" title="Abrir Configuración › Actualizaciones" onClick={() => onChange('settings')}>
            {footerText(updateStatus)}
          </button>
        </>}
        <p className="sidebar-copyright">{COPYRIGHT_SHORT}</p>
      </div>
    </nav>
  );
}
