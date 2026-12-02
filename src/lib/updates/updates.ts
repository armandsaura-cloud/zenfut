import type { RunResult, UpdateState } from '../../updater/runner';

/** Daily data update, as the window sees it (bridge in electron/preload.cjs). */
/** fatalPending: the default Fatal squads of the data in use are still being computed by the main process. */
export type UpdateStatus = UpdateState & { active: boolean; fatalPending?: boolean };
export interface ScheduleInfo { supported: boolean; enabled: boolean; error?: string | null }
/** sbcSolutions: the main process has just (re)written sbc_solutions.json of the data in use (electron/sbcPrecompute.cjs). */
export interface UpdateEvent { result: RunResult | null; status: UpdateStatus; sbcSolutions?: boolean }
export interface UpdatesBridge {
  status(): Promise<UpdateStatus>;
  run(): Promise<RunResult>;
  rollback(): Promise<UpdateStatus>;
  onChange(cb: (e: UpdateEvent) => void): () => void;
  getSchedule(): Promise<ScheduleInfo>;
  setSchedule(enabled: boolean): Promise<ScheduleInfo>;
}

const WHEN = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** "25/10 20:03" (local time). */
export const formatWhen = (iso: string): string => WHEN.format(new Date(iso)).replace(',', '');

export function footerText(s: UpdateStatus | null): string {
  if (!s) return 'Datos ZENFUT';
  if (s.active && s.lastUpdate) return `Datos ZENFUT · actualizados el ${formatWhen(s.lastUpdate.at)}`;
  return 'Datos ZENFUT · los de la instalación';
}

export function resultText(r: RunResult): string {
  if (r.status === 'updated') return `Novedades: ${r.summary}.`;
  if (r.status === 'unchanged') return 'Sin novedades: tienes los datos al día.';
  return r.errors[0] ?? r.summary;
}

/** The data in use changed after the window loaded it (an update arrived or was undone): offer to reload. */
export const needsReload = (loaded: UpdateStatus | null, now: UpdateStatus): boolean =>
  loaded !== null && (loaded.active !== now.active || (now.active && loaded.current !== now.current));

/** SBC solutions of the version already loaded were computed in the background: the page fetches the file (no reload). */
export const sbcSolutionsArrived = (loaded: UpdateStatus | null, event: UpdateEvent): boolean =>
  event.sbcSolutions === true && !needsReload(loaded, event.status);

/** The default Fatal squads of the version already loaded have just been computed: the page fetches them (no reload). */
export const fatalSquadsArrived = (loaded: UpdateStatus | null, now: UpdateStatus): boolean =>
  loaded !== null && loaded.fatalPending === true && now.fatalPending !== true && !needsReload(loaded, now);
