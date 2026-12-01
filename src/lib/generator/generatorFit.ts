/** Pure math of "fit the Generador pair (Fatal panel + preview) to the window height" (the DOM part: generatorFitHook.ts). */

/** Below this the pair stops shrinking and the page scrolls instead. */
export const MIN_FIT_HEIGHT = 320;

export interface FitInput {
  /** Visible height of the scrolling main area (clientHeight). */
  areaHeight: number;
  /** Its bottom padding (kept free under the pair). */
  paddingBottom: number;
  /** Distance from the top of the scrolled content to the top of the pair (header, tabs and notice above it). */
  offset: number;
}

/** Height (whole px) the pair may use so that it ends exactly at the bottom of the main area. */
export function fitHeight({ areaHeight, paddingBottom, offset }: FitInput): number {
  const room = Math.floor(areaHeight - paddingBottom - offset);
  return Number.isFinite(room) ? Math.max(MIN_FIT_HEIGHT, room) : MIN_FIT_HEIGHT;
}
