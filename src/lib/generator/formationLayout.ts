/**
 * Card coordinates for a vertical pitch (own goal at the bottom), normalised to 0..1.
 * Rows (bands) keep the usual football order; wide players sit on the touchlines and the
 * remaining players of a row are spread evenly in between without touching the wide ones.
 */
export interface PitchPoint { x: number; y: number }

type Band = 'gk' | 'def' | 'cdm' | 'mid' | 'cam' | 'atk';

const BAND_OF: Readonly<Record<string, Band>> = {
  GK: 'gk', CB: 'def', LB: 'def', RB: 'def', CDM: 'cdm', CM: 'mid', LM: 'mid', RM: 'mid', CAM: 'cam',
  ST: 'atk', LW: 'atk', RW: 'atk',
};
/** Nominal row heights, bottom (own goal) to top (attack). */
const BAND_ORDER: readonly Band[] = ['gk', 'def', 'cdm', 'mid', 'cam', 'atk'];
const BAND_Y: Readonly<Record<Band, number>> = { gk: 0.88, def: 0.7, cdm: 0.57, mid: 0.47, cam: 0.36, atk: 0.18 };
const WIDE_X: Readonly<Record<string, number>> = { LB: 0.12, RB: 0.88, LM: 0.12, RM: 0.88, LW: 0.16, RW: 0.84 };
const WING_DROP = 0.04;
const DEFAULT_BAND: Band = 'mid';

const CENTRE_MIN = 0.22;
const CENTRE_MAX = 0.78;
/** Minimum horizontal distance between neighbours of a row (a bit above a card's width on the pitch). */
export const MIN_CARD_SPACING = 0.18;
/** A card's width as a fraction of the pitch width (smaller when six rows have to share the pitch). */
export const CARD_WIDTH_FRACTION = 0.175;
const DENSE_CARD_WIDTH_FRACTION = 0.16;
const DENSE_BAND_COUNT = 6;
const MIN_BAND_GAP = 0.165;
/** The topmost row never goes above this height (keeps the strikers' cards inside the pitch). */
const TOP_MIN = 0.12;

const bandOf = (slot: string): Band => BAND_OF[slot] ?? DEFAULT_BAND;

/** Row heights: nominal values, pushed upwards where two present rows are too close, then fitted to the pitch. */
function bandHeights(present: ReadonlySet<Band>): Map<Band, number> {
  const heights = new Map<Band, number>();
  let previous: number | null = null;
  for (const band of BAND_ORDER) {
    if (!present.has(band)) continue;
    const y: number = previous === null ? BAND_Y[band] : Math.min(BAND_Y[band], previous - MIN_BAND_GAP);
    heights.set(band, y);
    previous = y;
  }
  if (previous !== null && previous < TOP_MIN) {
    const goalY = BAND_Y.gk;
    const scale = (goalY - TOP_MIN) / (goalY - previous);
    for (const [band, y] of heights) heights.set(band, goalY - (goalY - y) * scale);
  }
  return heights;
}

/** x of every index in one row: touchline players fixed, the others evenly spread between them. */
function rowXs(slots: readonly string[], indices: readonly number[]): Map<number, number> {
  const xs = new Map<number, number>();
  const left = indices.find((i) => (WIDE_X[slots[i]] ?? 1) < 0.5);
  const right = indices.find((i) => (WIDE_X[slots[i]] ?? 0) > 0.5);
  if (left !== undefined) xs.set(left, WIDE_X[slots[left]]);
  if (right !== undefined) xs.set(right, WIDE_X[slots[right]]);
  const centrals = indices.filter((i) => i !== left && i !== right);
  if (left !== undefined && right !== undefined) {
    // Touchline players on both sides: everybody else shares the space between them evenly.
    const [xl, xr] = [WIDE_X[slots[left]], WIDE_X[slots[right]]];
    centrals.forEach((slotIndex, k) => xs.set(slotIndex, xl + ((k + 1) * (xr - xl)) / (centrals.length + 1)));
    return xs;
  }
  let lo = left === undefined ? CENTRE_MIN : Math.max(CENTRE_MIN, WIDE_X[slots[left]] + MIN_CARD_SPACING);
  let hi = right === undefined ? CENTRE_MAX : Math.min(CENTRE_MAX, WIDE_X[slots[right]] - MIN_CARD_SPACING);
  if (lo > hi) { lo = 0.5; hi = 0.5; }
  centrals.forEach((slotIndex, k) => {
    xs.set(slotIndex, centrals.length === 1 ? (lo + hi) / 2 : lo + (k * (hi - lo)) / (centrals.length - 1));
  });
  return xs;
}

/** Coordinates aligned with the input slot order (data lists slots attack to goalkeeper). */
export function slotCoordinates(slots: readonly string[]): PitchPoint[] {
  const rows = new Map<Band, number[]>();
  slots.forEach((slot, i) => rows.set(bandOf(slot), [...(rows.get(bandOf(slot)) ?? []), i]));
  const heights = bandHeights(new Set(rows.keys()));
  const points: PitchPoint[] = slots.map(() => ({ x: 0.5, y: 0.5 }));
  for (const [band, indices] of rows) {
    const xs = rowXs(slots, indices);
    for (const i of indices) {
      const wing = slots[i] === 'LW' || slots[i] === 'RW';
      points[i] = { x: xs.get(i) ?? 0.5, y: (heights.get(band) ?? BAND_Y[band]) + (wing ? WING_DROP : 0) };
    }
  }
  return points;
}

/** Card width (fraction of the pitch width) that fits the formation's number of rows. */
export function cardWidthFraction(slots: readonly string[]): number {
  return new Set(slots.map(bandOf)).size >= DENSE_BAND_COUNT ? DENSE_CARD_WIDTH_FRACTION : CARD_WIDTH_FRACTION;
}
