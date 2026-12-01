import type { SyncState } from './cloudSync';

const TIME = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' });

/** One line for the sync panel and the title bar tooltip (Spanish). */
export function syncStatusText(state: SyncState): string {
  switch (state.status) {
    case 'off': return 'Sincronización desactivada';
    case 'idle': return 'Preparando la sincronización…';
    case 'syncing': return state.lastSync ? 'Sincronizando…' : 'Sincronizando por primera vez…';
    case 'ok': return state.lastSync ? `Sincronizado · ${TIME.format(new Date(state.lastSync))}` : 'Sincronizado';
    case 'offline': return 'Sin conexión · los cambios se enviarán al volver';
    case 'badcode': return 'Código no válido';
    case 'error': return 'No se pudo sincronizar';
  }
}
