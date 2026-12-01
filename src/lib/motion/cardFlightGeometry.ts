import { isUsableBox, type Box } from './auroraGeometry';

/**
 * Pure maths of the "card flight" (a card flies to the centre, spins like a whirlwind and is slammed into the player
 * sheet): timings, the spin schedule, FLIP points and the run guard. The DOM part is cardFlight.ts.
 */

/** width / height of a game card (Card.css aspect-ratio 645 / 791). */
export const CARD_ASPECT = 645 / 791;
export const MOBILE_MAX_WIDTH = 900;
/** Hard stop margin on top of the timeline length (ms). */
export const RUN_MARGIN_MS = 1500;
/** A flight that never ended (should not happen) stops blocking new clicks after this long (ms). */
export const MAX_BUSY_MS = 5000;
/** Slowest spin of the whirlwind (turns per second). */
export const START_TURNS_PER_S = 0.6;

export interface FlightTimes { lift: number; tornado: number; slam: number; settle: number; tail: number; turns: number }

const DESKTOP: FlightTimes = { lift: 0.45, tornado: 1, slam: 0.28, settle: 0.22, tail: 0.4, turns: 4 };
const MOBILE_FACTOR = 0.75;

/** Phase lengths in seconds: ~2.1 s on desktop, ~1.6 s on a phone-sized window. */
export function flightTimes(viewportWidth: number): FlightTimes {
  if (viewportWidth > MOBILE_MAX_WIDTH) return DESKTOP;
  const f = MOBILE_FACTOR;
  return { lift: DESKTOP.lift * f, tornado: DESKTOP.tornado * f, slam: DESKTOP.slam * f, settle: DESKTOP.settle, tail: DESKTOP.tail * f, turns: 3 };
}

export const slamAt = (t: FlightTimes): number => t.lift + t.tornado;
export const impactAt = (t: FlightTimes): number => t.lift + t.tornado + t.slam;
export const totalSeconds = (t: FlightTimes): number => impactAt(t) + Math.max(t.settle, t.tail);

export interface SpinPlan {
  /** Peak speed (turns/s) reached when the slam starts. */
  peak: number;
  tornadoTurns: number;
  tornadoDeg: number;
  /** Final rotationY (a multiple of 360, so the card lands face on). */
  totalDeg: number;
  /** Progress curve of the tornado: speed grows linearly from START_TURNS_PER_S to `peak`. */
  ease: (p: number) => number;
}

/**
 * The card turns `turns` times in all: the tornado accelerates linearly in speed, the slam brakes linearly to a stop
 * (power1.out) exactly on a whole turn, so the peak speed follows from the total.
 */
export function spinPlan(t: FlightTimes, v0 = START_TURNS_PER_S): SpinPlan {
  const peak = (2 * t.turns - t.tornado * v0) / (t.tornado + t.slam);
  const tornadoTurns = (t.tornado * (v0 + peak)) / 2;
  const ease = (p: number): number => (v0 * t.tornado * p + ((peak - v0) * t.tornado * p * p) / 2) / tornadoTurns;
  return { peak, tornadoTurns, tornadoDeg: tornadoTurns * 360, totalDeg: t.turns * 360, ease };
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const round = (n: number): number => Math.round(n * 1000) / 1000;
const centre = (b: Box): { x: number; y: number } => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });

/** Scale of the card at the centre, relative to the sheet's card: at most 42% of the viewport tall and 70% wide. */
export function liftScale(dest: Box, viewport: Box): number {
  return round(clamp(Math.min(1, (0.42 * viewport.height) / dest.height, (0.7 * viewport.width) / dest.width), 0.3, 1));
}

export interface FlightPoint { x: number; y: number; scale: number }
export interface FlightPlan { start: FlightPoint; hold: FlightPoint; peakScale: number; end: FlightPoint; landable: boolean }

/** The sheet's card is on screen well enough to land on (>= 60% of it inside the viewport). */
export function isLandable(dest: Box | null | undefined, viewport: Box): dest is Box {
  if (!isUsableBox(dest)) return false;
  const visible = Math.min(dest.top + dest.height, viewport.top + viewport.height) - Math.max(dest.top, viewport.top);
  return visible >= dest.height * 0.6;
}

/**
 * FLIP points. The flying card is laid out exactly on `dest` (the sheet's card), so every transform is relative to it:
 * start = the pressed card, hold = the centre of the viewport (a little bigger while it whirls), end = identity.
 */
export function flightPlan(from: Box, dest: Box, viewport: Box): FlightPlan {
  const d = centre(dest);
  const f = centre(from);
  const v = centre(viewport);
  const hold = liftScale(dest, viewport);
  const peakScale = round(Math.min(hold * 1.1, (0.9 * viewport.height) / dest.height, (0.9 * viewport.width) / dest.width));
  const landable = isLandable(dest, viewport);
  const toCentre = { x: round(v.x - d.x), y: round(v.y - d.y) };
  return {
    start: { x: round(f.x - d.x), y: round(f.y - d.y), scale: round(from.width / dest.width) },
    hold: { ...toCentre, scale: hold },
    peakScale: Math.max(hold, peakScale),
    end: landable ? { x: 0, y: 0, scale: 1 } : { ...toCentre, scale: hold },
    landable,
  };
}

/** A card-shaped box of `height` centred on a small thumbnail (the face of a table row). */
export function cardShapedBox(thumb: Box, height: number): Box {
  const c = centre(thumb);
  const width = height * CARD_ASPECT;
  return { left: c.x - width / 2, top: c.y - height / 2, width, height };
}

/** Durations of the successive passes of a speed ring: each one faster, until `total` seconds are covered. */
export function ringCycles(total: number, first: number, ratio: number, min = 0.1): number[] {
  const out: number[] = [];
  let sum = 0;
  let d = first;
  while (sum < total && out.length < 16) {
    out.push(round(d));
    sum += d;
    d = Math.max(min, d * ratio);
  }
  return out;
}

/** Wobble of the whirl (degrees): grows with speed, returns to 0 at both ends of the phase. */
export function wobble(p: number, cycles: number, from: number, to: number): number {
  return (from + (to - from) * p) * Math.sin(2 * Math.PI * cycles * p);
}

/** Impact shake of the sheet: (x, y) steps in px, shrinking, ending at rest. */
export const SHAKE: ReadonlyArray<readonly [number, number]> = [[3, -2], [-3, 2], [2, -1.5], [-1.5, 1], [0, 0]];

export interface FlightGuard { tryBegin(): boolean; end(): void; isBusy(): boolean }

/** One flight at a time (injectable clock so a stuck run cannot block forever). */
export function createFlightGuard(now: () => number = () => Date.now()): FlightGuard {
  let since: number | null = null;
  const busy = (): boolean => since !== null && now() - since < MAX_BUSY_MS;
  return {
    tryBegin() {
      if (busy()) return false;
      since = now();
      return true;
    },
    end() { since = null; },
    isBusy: busy,
  };
}
