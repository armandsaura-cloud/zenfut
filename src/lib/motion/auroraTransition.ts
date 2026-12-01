import { prefersReducedMotion } from '../cards/assets';
import {
  MAX_RUN_MS, MOUNT_WAIT_FRAMES, boxOf, createAuroraState, isCompactViewport, isUsableBox, liftPlan, viewportBox,
  type Box, type LiftPlan,
} from './auroraGeometry';
import { buildLayers, type Layers } from './auroraLayers';
import { addHandOver, buildTimeline, type AuroraTimeline } from './auroraTimeline';
import { dollyScale, holdRemaining, shutterTimes, type ShutterTimes } from './shutterGeometry';
import { preloadShutterImages } from './shutterLayers';

/**
 * "Storage shutter" transition tile -> detail (gold + black). Imperative on purpose (no React state), driven by ONE gsap
 * timeline (auroraTimeline.ts):
 *   1. a copy of the pressed card is lifted to the centre of the screen and pressed into a 3D tilt, while the page behind
 *      blurs, dims and drifts back;
 *   2. in the card's own plane a roller shutter with the ZENFUT logo comes down (housing, rails, curtain with rebound and
 *      metal shake); once it is closed the timeline pauses and the real view is swapped under the layers (`open`);
 *   3. after the hold (1.5 s) the curtain rolls up and the camera dollies through the opening: the frame grows past the viewport
 *      edges while the dark room fades into the detail and the blurred backdrop clears (class `aurora-enter`).
 * Only transform/opacity animate. Navigation is never blocked: any failure, a missing element or reduced motion just calls
 * `open` right away; a click or Escape skips to the end; a hard timer removes the layers whatever happens.
 * Debug: `window.__AURORA_DEBUG = true` leaves the timeline paused in `window.__auroraTl` (nothing plays or ends by itself).
 */

/** Only the bits of a React/DOM click that are used (keeps the function testable and framework free). */
export interface ClickLike { currentTarget: EventTarget | null; clientX: number; clientY: number }

/** Marks the element that gets lifted when the click lands on something inside it (e.g. the whole preview card). */
export const AURORA_SOURCE_ATTR = 'data-aurora-src';
/** Present once the plantilla detail is mounted. */
const READY_SELECTOR = '.aurora-enter';
/** The camera push goes this far past the viewport edges (see dollyScale). */
const DOLLY_MARGIN = 1.3;
/** After a skip, the click that caused it must not reach the page for this long (ms). */
const SWALLOW_MS = 400;

declare global {
  interface Window { __AURORA_DEBUG?: boolean; __auroraTl?: AuroraTimeline }
}

interface Run {
  layers: Layers; source: HTMLElement; root: HTMLElement | null; from: Box; plan: LiftPlan; times: ShutterTimes; open: () => void;
  prevVisibility: string; timeline: AuroraTimeline | null; timer: number; opened: boolean; dead: boolean; stopListening: () => void;
}

const state = createAuroraState();
if (typeof window !== 'undefined') preloadShutterImages();
let current: Run | null = null;

/** True for a moment after the view was swapped by an aurora run: the detail should play its entrance. */
export const auroraArrivalActive = (): boolean => state.arrivalActive();

/** Opens the detail with the transition (or straight away when it cannot / must not animate). */
export function auroraOpen(e: ClickLike, open: () => void): void {
  if (!state.tryBegin()) return; // a run is already going: ignore the extra click
  let started = false;
  try {
    const source = sourceOf(e.currentTarget);
    if (source && !prefersReducedMotion()) started = start(source, open);
  } catch {
    cancelAurora();
    started = false;
  }
  if (started) return;
  state.markArrival();
  try { open(); } finally { state.end(); }
}

/** Removes every layer, restores the source and the page and frees the guard (route change, unmount, or a run that cannot go on). Never opens anything. */
export function cancelAurora(): void {
  const run = current;
  current = null;
  if (run) dispose(run);
  state.end();
}

function dispose(run: Run): void {
  run.dead = true;
  run.stopListening();
  window.clearTimeout(run.timer);
  run.timeline?.kill();
  run.layers.stage.remove();
  run.layers.backdrop.remove();
  if (run.root) {
    run.root.style.removeProperty('transform');
    run.root.style.removeProperty('transform-origin');
  }
  if (run.source.isConnected) run.source.style.visibility = run.prevVisibility;
}

function sourceOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest<HTMLElement>(`[${AURORA_SOURCE_ATTR}]`) ?? target;
}

/** Phone-sized lift (narrow window or touch screen), see liftScale. */
function compactViewport(): boolean {
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return isCompactViewport(window.innerWidth, coarse);
}

function titleBarHeight(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h')) || 0;
}

function start(source: HTMLElement, open: () => void): boolean {
  const from = boxOf(source.getBoundingClientRect());
  if (!isUsableBox(from)) return false;
  const top = titleBarHeight();
  const compact = compactViewport();
  const plan = liftPlan(from, viewportBox(window.innerWidth, window.innerHeight, top), compact);
  const times = shutterTimes(compact);
  const layers = buildLayers(source, from, top);
  const root = document.getElementById('root');
  const run: Run = {
    layers, source, root, from, plan, times, open, prevVisibility: source.style.visibility, timeline: null, timer: 0, opened: false, dead: false,
    stopListening: () => undefined,
  };
  document.body.append(layers.backdrop, layers.stage);
  source.style.visibility = 'hidden';
  current = run;
  const debug = window.__AURORA_DEBUG === true;
  try {
    run.timeline = buildTimeline(layers, plan, times, root, () => swapView(run), debug);
  } catch (error) {
    cancelAurora();
    throw error;
  }
  if (debug) window.__auroraTl = run.timeline;
  else run.timer = window.setTimeout(() => bail(run), MAX_RUN_MS);
  run.stopListening = listenForSkip(run);
  return true;
}

/** A click / tap or Escape while the transition runs jumps to the end state at once (the click itself never reaches the page). */
function listenForSkip(run: Run): () => void {
  const onPointer = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, true);
    window.setTimeout(() => window.removeEventListener('click', swallow, true), SWALLOW_MS);
    skip(run);
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); skip(run); } };
  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('keydown', onKey, true);
  return () => {
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('keydown', onKey, true);
  };
}

/** Ends the run now: swaps the view if that has not happened yet, removes every layer. */
function skip(run: Run): void {
  if (run.dead) return;
  bail(run);
}

/** Cleans up and, if the view was not swapped yet, swaps it now (hard stop, skip, or an error in the middle of the run). */
function bail(run: Run): void {
  if (run.dead) return;
  const pending = !run.opened;
  if (current === run) cancelAurora(); else dispose(run);
  if (!pending) return;
  run.opened = true;
  state.markArrival();
  run.open();
}

/** The timeline paused itself (curtain closed): swap the real view under the layers, wait for the detail, then play hold, open and dolly. */
function swapView(run: Run): void {
  if (run.dead) return;
  // The tile left the page before the swap (route change): nothing to open, just clean up.
  if (!run.source.isConnected) { cancelAurora(); return; }
  run.opened = true;
  state.markArrival();
  const swappedAt = performance.now();
  try {
    run.open();
  } catch (error) {
    cancelAurora();
    throw error;
  }
  void detailMounted().then(() => {
    const tl = run.timeline;
    if (run.dead || !tl) return;
    const waited = (performance.now() - swappedAt) / 1000;
    const viewport = viewportBox(window.innerWidth, window.innerHeight, titleBarHeight());
    addHandOver(tl, run.layers, run.plan, run.root, {
      times: run.times,
      holdS: holdRemaining(run.times.holdS, waited),
      dollyTo: dollyScale(run.from.width, run.from.height, viewport, DOLLY_MARGIN),
    });
    tl.eventCallback('onComplete', () => { if (current === run) cancelAurora(); });
    if (window.__AURORA_DEBUG !== true) tl.play();
  });
}

/** Waits (frame limited) until the detail is on the page, then one more frame so it has been painted under the layers. */
function detailMounted(): Promise<void> {
  return new Promise((resolve) => {
    let frames = 0;
    const tick = () => {
      frames += 1;
      if (document.querySelector(READY_SELECTOR) || frames >= MOUNT_WAIT_FRAMES) {
        window.requestAnimationFrame(() => resolve());
        return;
      }
      window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  });
}
