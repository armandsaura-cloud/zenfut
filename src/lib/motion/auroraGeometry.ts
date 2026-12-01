/** Pure helpers of the "storage shutter" transition (rect math, lift plan, run guard); the DOM part is in auroraTransition.ts. */

export interface Box { left: number; top: number; width: number; height: number }

/** Frames (rAF) to wait for the detail to mount after the view swap before the hand-over starts anyway (~0.4 s at 60 fps). */
export const MOUNT_WAIT_FRAMES = 24;
/** Hard stop of a run (ms): whatever happens, the layers are gone by then. */
export const MAX_RUN_MS = 8000;
/** The detail view counts as "arrived through the card" for this long after the view swap (ms). */
export const ARRIVAL_TTL_MS = 1500;
/** A run that never ended (should not happen) stops blocking new clicks after this long (ms). */
export const MAX_BUSY_MS = 9000;

/** How the card is lifted: fits ~70% of the viewport, clamped, and never past the edges. */
const LIFT = { fill: 0.7, min: 1.06, max: 1.6, edge: 0.94 };

/** Phones: the lifted card stays a card (never the whole screen): at most this share of the width / height, grows at most COMPACT.grow. */
const COMPACT = { width: 0.88, height: 0.6, grow: 1.25, min: 0.35, maxWidth: 900 };

/** Narrow window (<= 900 px) or touch screen: the lift is sized for a phone. */
export const isCompactViewport = (width: number, coarsePointer: boolean): boolean => width <= COMPACT.maxWidth || coarsePointer;

export interface LiftPlan { scale: number; dx: number; dy: number; tilt: boolean }

/** Box of a DOMRect-like object. */
export const boxOf = (r: Box): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** A box that can be drawn on: finite numbers and a visible area. */
export const isUsableBox = (b: Box | null | undefined): b is Box =>
  !!b && [b.left, b.top, b.width, b.height].every(Number.isFinite) && b.width > 1 && b.height > 1;

const round = (n: number): number => Math.round(n * 1000) / 1000;
const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/** The area the lifted card may use: the window below the title bar. */
export const viewportBox = (width: number, height: number, top = 0): Box => ({ left: 0, top, width, height: height - top });

/**
 * Scale of the lifted card: fits ~70% of the viewport, clamped (small cards do not balloon) and never past the edges nor below 1.
 * `compact` (phones): proportional instead: <= 88% of the width and <= 60% of the height, so it may shrink (down to 0.35) but grows at most 1.25.
 */
export function liftScale(from: Box, viewport: Box, compact = false): number {
  if (compact) {
    const cap = Math.min((viewport.width * COMPACT.width) / from.width, (viewport.height * COMPACT.height) / from.height);
    const grow = clamp(Math.min((viewport.width * LIFT.fill) / from.width, (viewport.height * LIFT.fill) / from.height), 1, COMPACT.grow);
    return Math.max(COMPACT.min, Math.floor(Math.min(grow, cap) * 1000) / 1000); // floor: never a hair over the cap
  }
  const fit = (fraction: number) => Math.min((viewport.width * fraction) / from.width, (viewport.height * fraction) / from.height);
  const wanted = clamp(fit(LIFT.fill), LIFT.min, LIFT.max);
  return round(Math.max(1, Math.min(wanted, fit(LIFT.edge))));
}

/** Where the lifted card ends: scale, and the translation (px) that puts its centre on the viewport centre. */
export function liftPlan(from: Box, viewport: Box, compact = false): LiftPlan {
  return {
    scale: liftScale(from, viewport, compact),
    dx: round(viewport.left + viewport.width / 2 - (from.left + from.width / 2)),
    dy: round(viewport.top + viewport.height / 2 - (from.top + from.height / 2)),
    tilt: true,
  };
}

export interface AuroraState {
  /** True (and the run is now "busy") unless another run is going on. */
  tryBegin(): boolean;
  end(): void;
  isBusy(): boolean;
  markArrival(): void;
  clearArrival(): void;
  arrivalActive(): boolean;
}

/** Run guard + "the detail was opened through the card" flag, with an injectable clock. */
export function createAuroraState(now: () => number = () => Date.now()): AuroraState {
  let busySince: number | null = null;
  let arrivalUntil = 0;
  const busy = () => busySince !== null && now() - busySince < MAX_BUSY_MS;
  return {
    tryBegin() {
      if (busy()) return false;
      busySince = now();
      return true;
    },
    end() { busySince = null; },
    isBusy: busy,
    markArrival() { arrivalUntil = now() + ARRIVAL_TTL_MS; },
    clearArrival() { arrivalUntil = 0; },
    arrivalActive: () => now() < arrivalUntil,
  };
}
