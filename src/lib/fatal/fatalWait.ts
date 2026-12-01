/**
 * After a data update the main process computes the default Fatal squads in the background (~15 min). Meanwhile the
 * page shows the new data and waits for them instead of computing the same squads a second time (that doubled the CPU
 * use and the lag). When they arrive, or the main process gives up, the page goes on as usual.
 */

/** True when the page should wait: it has no default squads for these data and the main process is computing them. */
export const waitsForMainProcess = (hasDefaults: boolean, fatalPending: boolean): boolean => !hasDefaults && fatalPending;

/** A call with the key already running keeps that work, unless it was waiting and no longer has to. */
export const keepsCurrentRun = (sameKey: boolean, wasWaiting: boolean, waitsNow: boolean): boolean =>
  sameKey && (!wasWaiting || waitsNow);
