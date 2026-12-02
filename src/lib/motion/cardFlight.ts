import gsap from 'gsap';
import { prefersReducedMotion } from '../cards/assets';
import { boxOf, isUsableBox, viewportBox, type Box } from './auroraGeometry';
import {
  RUN_MARGIN_MS, createFlightGuard, flightPlan, flightTimes, spinPlan, totalSeconds,
} from './cardFlightGeometry';
import { buildFlightLayers, type FlightLayers } from './cardFlightLayers';
import { buildFlightTimeline, type FlightTimeline } from './cardFlightTimeline';
import { holdPageLayer, releasePageLayer } from './pageDepth';
import '../../styles/cardFlight.css';

/**
 * "Card flight": the pressed card flies to the centre of the screen, whirls like a tornado and is slammed into its place
 * in the player sheet (PlayerDetail). Imperative (no React state), ONE gsap timeline (cardFlightTimeline.ts).
 *
 *   1. startCardFlight(source, open) records where the card is and calls `open()` (mounts the sheet);
 *   2. the sheet calls cardFlightAttach() from its layout effect (before the first paint): it is hidden, the flying copy is
 *      built on top of the sheet's own card (so it lands exactly on it) and the timeline starts;
 *   3. at the impact the sheet is revealed; focus moves into the dialog at the end.
 * Skippable (click on the stage, Escape through skipCardFlight, hard timer) and never blocking: any problem just shows the
 * sheet. Reduced motion and unusable sources open the sheet directly.
 */

export interface FlightSource {
  /** The pressed card (hidden while it flies) or null. */
  element?: HTMLElement | null;
  /** Where the flight starts; defaults to the element's rect. */
  box?: Box;
}

export interface FlightSheet {
  panel: HTMLElement;
  backdrop: HTMLElement;
  /** The sheet's own `.card`. */
  card: HTMLElement;
  /** Moves focus into the dialog. */
  focus: () => void;
}

interface Pending { from: Box; element: HTMLElement | null; fadeIn: boolean; timer: number }

interface Run {
  layers: FlightLayers;
  sheet: FlightSheet | null;
  element: HTMLElement | null;
  root: HTMLElement | null;
  tl: FlightTimeline | null;
  timer: number;
  detachTimer: number;
  dead: boolean;
}

const DETACH_GRACE_MS = 0;
const PENDING_MS = 400;
const DECODE_WAIT_MS = 220;
const guard = createFlightGuard();
let pending: Pending | null = null;
let current: Run | null = null;

declare global {
  interface Window { __CARD_FLIGHT_DEBUG?: boolean; __cardFlightTl?: FlightTimeline }
}

/** True while a flight is waiting for its sheet or running. */
export const cardFlightActive = (): boolean => pending !== null || current !== null;

export function startCardFlight(source: FlightSource, open: () => void): void {
  if (!guard.tryBegin()) return;
  const element = source.element?.isConnected ? source.element : null;
  const from = source.box ?? (element ? boxOf(element.getBoundingClientRect()) : null);
  if (prefersReducedMotion() || !isUsableBox(from)) {
    try { open(); } finally { guard.end(); }
    return;
  }
  const timer = window.setTimeout(() => { if (pending?.timer === timer) cancelCardFlight(); }, PENDING_MS);
  pending = { from, element, fadeIn: !element, timer };
  try {
    open();
  } catch (error) {
    cancelCardFlight();
    throw error;
  }
}

/** Called by the sheet before its first paint. Returns a handle (detach on unmount) or null when there is no flight. */
export function cardFlightAttach(sheet: FlightSheet): { detach: () => void } | null {
  if (current && !current.sheet) { // StrictMode re-mount of the same sheet
    window.clearTimeout(current.detachTimer);
    current.sheet = sheet;
    return { detach: () => detach(current) };
  }
  const p = pending;
  if (!p) return null;
  window.clearTimeout(p.timer);
  pending = null;
  try {
    const run = build(p, sheet);
    if (!run) { guard.end(); return null; }
    return { detach: () => detach(run) };
  } catch {
    cancelCardFlight();
    return null;
  }
}

function titleBarHeight(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h')) || 0;
}

function build(p: Pending, sheet: FlightSheet): Run | null {
  const dest = boxOf(sheet.card.getBoundingClientRect());
  if (!isUsableBox(dest)) return null;
  const top = titleBarHeight();
  const viewport = viewportBox(window.innerWidth, window.innerHeight, top);
  const plan = flightPlan(p.from, dest, viewport);
  const times = flightTimes(window.innerWidth);
  const layers = buildFlightLayers(sheet.card, dest, top);
  const root = document.getElementById('root');
  const run: Run = { layers, sheet, element: p.element, root, tl: null, timer: 0, detachTimer: 0, dead: false };

  // The sheet waits hidden (and inert) under the flight; its own card too, until the impact.
  gsap.set(sheet.panel, { opacity: 0, scale: 0.95 });
  gsap.set(sheet.backdrop, { opacity: 0 });
  sheet.card.style.opacity = '0';
  sheet.panel.setAttribute('inert', '');
  if (p.element) p.element.style.opacity = '0';
  holdPageLayer(root);
  document.body.append(layers.backdrop, layers.stage);
  layers.stage.addEventListener('pointerdown', () => finish(run));
  current = run;

  run.tl = buildFlightTimeline({
    layers, sheet, plan, times, spin: spinPlan(times), root, fadeIn: p.fadeIn,
    onImpact: () => reveal(run), onSettled: () => { layers.hold.style.display = 'none'; }, onDone: () => finish(run),
  });
  if (window.__CARD_FLIGHT_DEBUG) window.__cardFlightTl = run.tl;
  if (!window.__CARD_FLIGHT_DEBUG) run.timer = window.setTimeout(() => finish(run), totalSeconds(times) * 1000 + RUN_MARGIN_MS + DECODE_WAIT_MS);
  void imagesReady(layers.stage).then(() => { if (!run.dead && !window.__CARD_FLIGHT_DEBUG) run.tl?.play(); });
  return run;
}

/** Waits (bounded) until the images of the flying card are decoded, so the card never flies half painted. */
function imagesReady(stage: HTMLElement): Promise<void> {
  const decodes = Array.from(stage.querySelectorAll('img')).map((img) => img.decode().catch(() => undefined));
  const limit = new Promise<void>((resolve) => { window.setTimeout(resolve, DECODE_WAIT_MS); });
  return Promise.race([Promise.all(decodes).then(() => undefined), limit]);
}

/** The impact: the real card shows under the flying one and the sheet becomes interactive. */
function reveal(run: Run): void {
  const s = run.sheet;
  if (!s?.panel.isConnected) return;
  s.card.style.removeProperty('opacity');
  s.panel.removeAttribute('inert');
}

function detach(run: Run | null): void {
  if (!run || run.dead) return;
  run.sheet = null;
  window.clearTimeout(run.detachTimer);
  run.detachTimer = window.setTimeout(() => { if (!run.sheet) disposeRun(run, false); }, DETACH_GRACE_MS);
}

/** Jumps to the end state instantly (click, Escape, hard timer, or the timeline finishing): the sheet is fully shown. */
function finish(run: Run): void {
  if (run.dead) return;
  const s = run.sheet;
  const focus = s?.panel.isConnected ? s.focus : null;
  disposeRun(run, true);
  focus?.();
}

function disposeRun(run: Run, restoreSheet: boolean): void {
  if (run.dead) return;
  run.dead = true;
  window.clearTimeout(run.timer);
  window.clearTimeout(run.detachTimer);
  run.tl?.kill();
  if (window.__cardFlightTl === run.tl) delete window.__cardFlightTl;
  run.layers.stage.remove();
  run.layers.backdrop.remove();
  if (run.root) {
    gsap.set(run.root, { clearProps: 'transform,transformOrigin' });
    releasePageLayer(run.root);
  }
  const s = run.sheet;
  if (restoreSheet && s?.panel.isConnected) {
    gsap.set(s.panel, { clearProps: 'opacity,transform,willChange' });
    gsap.set(s.backdrop, { clearProps: 'opacity' });
    s.card.style.removeProperty('opacity');
    s.panel.removeAttribute('inert');
  }
  if (run.element?.isConnected) run.element.style.removeProperty('opacity');
  if (current === run) current = null;
  guard.end();
}

/** Skips the running flight to its end state. Returns true when there was one (the caller then ignores the key/click). */
export function skipCardFlight(): boolean {
  if (!current) return false;
  finish(current);
  return true;
}

/** Removes everything and frees the guard without showing anything (route change, unmount, a flight that cannot go on). */
export function cancelCardFlight(): void {
  if (pending) {
    window.clearTimeout(pending.timer);
    pending = null;
  }
  if (current) disposeRun(current, false);
  guard.end();
}
