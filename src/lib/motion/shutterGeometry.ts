/** Pure helpers of the "storage shutter" transition (phases, hold, camera dolly, metal shake); DOM in shutterLayers.ts, gsap in shutterTimeline.ts. */

export interface ShutterTimes {
  /** The housing (top box) drops in; the guide rails fade in right behind it. */
  housingAt: number; housingS: number;
  /** The curtain falls (power2.in) and hits the bottom; the clunk (rebound + metal shake) follows. */
  dropAt: number; dropS: number; clunkS: number;
  /** The timeline pauses here (curtain closed and still): the real view is swapped under the layers. */
  swapAt: number;
  /** Closed hold (s), measured from the moment the curtain stopped. */
  holdS: number;
  /** The curtain rolls up (power2.in) and the camera starts to move `dollyLeadS` before it is fully open. */
  openS: number; dollyLeadS: number; dollyS: number;
}

const DESKTOP: ShutterTimes = {
  housingAt: 0.3, housingS: 0.42, dropAt: 0.62, dropS: 0.62, clunkS: 0.36, swapAt: 1.6, holdS: 1.5, openS: 0.62, dollyLeadS: 0.3, dollyS: 1.2,
};
/** Phones: same flow, a shorter hold and a slightly quicker camera. */
const COMPACT: ShutterTimes = { ...DESKTOP, holdS: 1.0, dollyS: 1.05 };

export const shutterTimes = (compact: boolean): ShutterTimes => (compact ? COMPACT : DESKTOP);

/** Never shorter than this, so a slow mount does not eat the whole hold. */
export const MIN_HOLD_S = 0.6;

/** Hold left after the view swap took `waited` seconds (the hold counts from the moment the curtain stopped). */
export const holdRemaining = (holdS: number, waited: number): number => Math.max(MIN_HOLD_S, holdS - Math.max(0, waited));

/** Seconds from the start to the end of the run for a given (remaining) hold. */
export const totalSeconds = (t: ShutterTimes, holdS = t.holdS): number => t.swapAt + holdS + t.openS - t.dollyLeadS + t.dollyS + 0.3;

/** Camera push: absolute scale of the card so that its frame has left the viewport on every side (`margin` > 1 = beyond the edge). */
export function dollyScale(cardW: number, cardH: number, viewport: { width: number; height: number }, margin = 1.3): number {
  if (!(cardW > 0) || !(cardH > 0)) return 1;
  return Math.round(Math.max(viewport.width / cardW, viewport.height / cardH) * margin * 100) / 100;
}

export interface Shake { x: number; y: number }

/** Decaying metallic vibration (alternating, never above `amp` px, last step 0), played once when the curtain hits the bottom. */
export function clunkShake(amp: number, steps: number): Shake[] {
  const n = Math.max(1, Math.floor(steps));
  return Array.from({ length: n }, (_, i) => {
    if (i === n - 1) return { x: 0, y: 0 };
    const k = (1 - i / n) ** 1.5 * amp;
    const sign = i % 2 === 0 ? 1 : -1;
    return { x: Math.round(sign * k * 0.6 * 100) / 100, y: Math.round(-sign * k * 0.8 * 100) / 100 };
  });
}

/** Durations (s) of the whole cycles of a pulse of period `period` that fit in `total` (the last one is stretched to fill it). */
export function pulseCycles(total: number, period: number): number[] {
  if (!(total > 0) || !(period > 0)) return [];
  const n = Math.max(1, Math.round(total / period));
  return Array.from({ length: n }, () => total / n);
}

/** Rows of the curtain picture (434 x 351) the layout is built from. */
const PIC = { w: 434, h: 351, tileRows: 46, topRows: 280, bottomFrom: 324, logoRow: 186 } as const;
/** The rails take this share of the card width on each side (29 of 492 px of the artwork). */
export const RAIL_SHARE = 29 / 492;
/** The logo sits at this share of the card height. */
const LOGO_AT = 0.5;

export interface Strip { top: number; height: number }
export interface ShutterLayout {
  /** Width (px, card space) of the curtain between the rails, and px per picture row. */
  boxW: number; scale: number;
  /** Slat tile above the picture (bottom anchored), the picture's upper part with the logo, the slat tile in between
   *  (`tile` = height of one repeat, adjusted so a whole number fits), the picture's lower part with the lock plate. */
  fill: Strip; upper: Strip; gap: Strip & { tile: number }; lower: Strip;
  /** Centre of the logo ring (px from the top of the card) and its diameter. */
  ringY: number; ringD: number;
}

/**
 * Lays the artwork out for a card of any proportion without distorting it: the logo block is centred on the card, the lock plate is
 * pinned to the bottom edge and the slats in between (and above) are a tile of the same slat rhythm, so the picture is only ever
 * scaled uniformly. Pieces are contiguous, and the tile in the gap is stretched by a few % at most to fit a whole number of repeats.
 */
export function shutterLayout(cardW: number, cardH: number): ShutterLayout {
  const boxW = cardW * (1 - 2 * RAIL_SHARE);
  const s = boxW / PIC.w;
  const upperH = PIC.topRows * s;
  const lowerH = (PIC.h - PIC.bottomFrom) * s;
  const lowerTop = cardH - lowerH;
  const tileH = PIC.tileRows * s;
  let upperTop = cardH * LOGO_AT - PIC.logoRow * s;
  let gapH = lowerTop - (upperTop + upperH);
  if (gapH < tileH * 0.5) { upperTop = lowerTop - upperH; gapH = 0; } // not enough room for a repeat: pack the picture to the bottom
  const repeats = gapH > 0 ? Math.max(1, Math.round(gapH / tileH)) : 0;
  return {
    boxW, scale: s,
    fill: { top: 0, height: Math.max(0, upperTop) },
    upper: { top: upperTop, height: upperH },
    gap: { top: upperTop + upperH, height: gapH, tile: repeats ? gapH / repeats : tileH },
    lower: { top: lowerTop, height: lowerH },
    ringY: upperTop + PIC.logoRow * s, ringD: boxW * 0.36,
  };
}

/** Height (px) of one repeat of the slat tile at this card width. */
export const slatTileHeight = (cardW: number): number => (cardW * (1 - 2 * RAIL_SHARE) / PIC.w) * PIC.tileRows;
