import { IS_WEB } from '../platform/platform';
import type { SquadsDoc, SquadsFile, SquadsPartName } from './squadsDoc';
import { fetchSquadsDoc } from './squadsFollow';
import { webSyncCode } from '../sync/syncRuntime';

/** Desktop bridge (electron/preload.cjs): the main process holds the sync code and does the throttled upload. */
export interface SquadsBridge {
  put(part: SquadsPartName, payload: { key: string; file: unknown; computing: boolean; force?: boolean }): Promise<boolean>;
}

/**
 * Desktop app: tell the cloud the current state of the squads (complete or partial file). Does nothing on the web build
 * or without a sync code (the main process checks), never throws, and the main process throttles it, so it can be called
 * after every finished plantilla.
 */
export function uploadSquads(part: SquadsPartName, key: string, file: SquadsFile | unknown, computing: boolean, force = false): void {
  if (IS_WEB) return;
  try {
    void window.zenfut?.squads?.put(part, { key, file, computing, force }).catch(() => undefined);
  } catch {
    // no bridge: nothing to upload
  }
}

/** True on the phone / web build when a sync code is saved: only then the page asks the cloud for squads. */
export const canDownloadSquads = (): boolean => IS_WEB && webSyncCode() !== null;

/** Web build: the cloud document, or null (no code, offline, error). */
export function downloadSquadsDoc(): Promise<SquadsDoc | null> {
  const code = IS_WEB ? webSyncCode() : null;
  return code ? fetchSquadsDoc(code) : Promise.resolve(null);
}
