import { useEffect, useState } from 'react';
import { loadFreshOptionalJson } from '../../data/store';
import type { BestCandidate } from '../../engine/bestFile';
import { IS_WEB } from '../../lib/platform/platform';
import { canDownloadSquads, downloadSquadsDoc } from '../../lib/squads/squadsCloud';
import { SQUADS_FRESH_MS, isFresh } from '../../lib/squads/squadsDoc';
import { FOLLOW_INTERVAL_MS } from '../../lib/squads/squadsFollow';

/** Desktop: how often the update folder is looked at while the Best squads are missing (a local file: cheap). */
const DESKTOP_POLL_MS = 20_000;
const PARTIAL_FILE = 'partial/fatal_best.json';
const FINAL_FILE = 'fatal_best.json';
const NONE: readonly BestCandidate[] = [];

const stampOf = (file: unknown): number => {
  const at = (file as { updatedAt?: unknown } | null)?.updatedAt;
  return typeof at === 'number' ? at : 0;
};

/** Phone: the cloud's Best (complete or partial) when it is for `key`. */
async function cloudCandidates(key: string): Promise<{ list: BestCandidate[]; computing: boolean }> {
  const part = (await downloadSquadsDoc())?.best;
  if (!part || part.key !== key || !part.file) return { list: [], computing: false };
  const computing = isFresh(part, Date.now());
  return { list: [{ file: part.file, computing }], computing };
}

/** Desktop: what the headless update left in the update folder: the finished file and the plantillas done so far. */
async function desktopCandidates(): Promise<{ list: BestCandidate[]; computing: boolean }> {
  const [partial, final] = await Promise.all([loadFreshOptionalJson(PARTIAL_FILE), loadFreshOptionalJson(FINAL_FILE)]);
  const computing = partial !== null && Date.now() - stampOf(partial) <= SQUADS_FRESH_MS;
  return { list: [{ file: final, computing: false }, { file: partial, computing }], computing };
}

/**
 * Extra places to look for the Best squads when the shipped file is not this week's: the cloud on the phone (checked again
 * every minute while the PC is still generating them) and, on the desktop, the update folder (checked every 20 s while the
 * headless update works on them), so the finished plantillas appear one by one. Inactive = no requests.
 */
export function useBestCandidates(key: string, active: boolean): readonly BestCandidate[] {
  const [found, setFound] = useState<readonly BestCandidate[]>(NONE);
  useEffect(() => {
    const cloud = IS_WEB;
    if (!active || (cloud && !canDownloadSquads())) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = async () => {
      const { list, computing } = await (cloud ? cloudCandidates(key) : desktopCandidates());
      if (cancelled) return;
      setFound(list);
      if (!cloud || computing) timer = setTimeout(() => { void check(); }, cloud ? FOLLOW_INTERVAL_MS : DESKTOP_POLL_MS);
    };
    void check();
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [key, active]);
  return found;
}
