/**
 * Hover light and moving rim of every box ("recuadro") of the app (1.21.0).
 *
 * - ONE document-level pointer listener (rAF throttled) finds the hovered box with `closest(LIGHT_SELECTOR)` and writes
 *   --lx/--ly/--li only on that box; the box left behind fades out. Touch: the light shows where the finger presses.
 * - Big boxes (RIM_SELECTOR) get a tiny `<span class="box-rim"><i></i></span>` appended (see styles/boxMotion.css): a ring
 *   mask over a big conic square that only rotates (transform, compositor only). The ring also draws the hover light.
 *   An IntersectionObserver marks the rims on screen (`data-on`), and at most MAX_ACTIVE_RIMS of them rotate.
 * - Small repeated rows (SBC rows, players table rows) get their light/rim from pseudo-elements in the stylesheet.
 * React never manages these nodes (they are appended after render) and no class of a React node is touched: only data-*.
 */
import { prefersReducedMotion } from '../cards/assets';

/** Boxes that carry an injected moving rim. */
export const RIM_SELECTOR = '.panel, .ltm-card, .evo-tile, .sbc-card, .pdx-tile, .gen-tile, .pdx-panel';
/** Everything the hover light reaches: rim boxes + the lightweight rows that draw the light with pseudo-elements. */
export const LIGHT_SELECTOR = `${RIM_SELECTOR}, .sbc-row, .sbc-fold, .pl-row`;
/** The detail hero has its own (aurora) rim. */
const RIM_SKIP = '.fg-hero, .box-rim';
/** Elements that cannot hold a stray <span> child (or are replaced elements). */
const SKIP_TAGS = new Set(['UL', 'OL', 'TABLE', 'DL', 'SELECT', 'IMG', 'TR', 'INPUT', 'TEXTAREA']);

/** Rims that rotate at the same time; boxes beyond that stay as a still ring. */
export const MAX_ACTIVE_RIMS = 16;
/** Seconds of a full turn: slow, so many boxes stay calm. Varied per box (see rimTurnSeconds). */
const BASE_TURN_S = 8;
const TAP_HOLD_MS = 700;
const SCAN_DELAY_MS = 120;

/** Opacity of a rim by box area: small boxes (tiles) are subtler than big panels. */
export function rimOpacity(width: number, height: number): number {
  const area = Math.max(0, width) * Math.max(0, height);
  const t = Math.min(1, Math.max(0, (area - 12000) / 90000));
  return Math.round((0.85 + 0.15 * t) * 100) / 100;
}

/** 8 to 10 s per turn, picked by index so neighbours differ. */
export function rimTurnSeconds(index: number): number {
  return BASE_TURN_S + ((index * 7) % 5) * 0.5;
}

/** Negative delay so rims do not start in phase: a spread of 0..turn seconds. */
export function rimPhaseSeconds(index: number, turn: number): number {
  return -Math.round(((index * 0.618033) % 1) * turn * 100) / 100 + 0;
}

/** The rims that rotate: the first `max` of the ones on screen (the rest stay as a still ring). */
export function pickActive<T>(onScreen: readonly T[], max: number): T[] {
  return onScreen.slice(0, Math.max(0, max));
}

/** Pointer position inside a box (px) for the light. */
export function localPoint(left: number, top: number, x: number, y: number): { x: number; y: number } {
  return { x: Math.round(x - left), y: Math.round(y - top) };
}

function canHoldRim(el: HTMLElement): boolean {
  if (SKIP_TAGS.has(el.tagName) || el.matches(RIM_SKIP)) return false;
  const cs = getComputedStyle(el);
  // A scroll container would scroll the ring away with its content.
  if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return false;
  return cs.display !== 'none';
}

function makeRim(index: number, el: HTMLElement): HTMLSpanElement {
  const rim = document.createElement('span');
  rim.className = 'box-rim';
  rim.setAttribute('aria-hidden', 'true');
  const turn = rimTurnSeconds(index);
  rim.style.setProperty('--rim-t', `${turn}s`);
  rim.style.setProperty('--rim-d', `${rimPhaseSeconds(index, turn)}s`);
  rim.style.setProperty('--rim-o', String(rimOpacity(el.offsetWidth, el.offsetHeight)));
  rim.appendChild(document.createElement('i'));
  return rim;
}

/** Starts everything once. Returns a cleanup (used by tests / hot reload). */
export function initBoxMotion(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const reduced = prefersReducedMotion();
  let counter = 0;
  const activeSet = new Set<HTMLElement>();
  /** Rims on screen, in the order they appeared; the first MAX_ACTIVE_RIMS of them rotate. */
  const visible = new Set<HTMLElement>();

  // Re-picks the rotating rims, so a rim that waited behind the cap starts when another one leaves the screen.
  const refreshActive = () => {
    const wanted = new Set(reduced ? [] : pickActive([...visible], MAX_ACTIVE_RIMS));
    activeSet.forEach((rim) => { if (!wanted.has(rim)) { activeSet.delete(rim); delete rim.dataset.on; } });
    wanted.forEach((rim) => { if (!activeSet.has(rim)) { activeSet.add(rim); rim.dataset.on = ''; } });
  };

  // --- Moving rims ---
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const rim = entry.target as HTMLElement;
      if (entry.isIntersecting) visible.add(rim);
      else visible.delete(rim);
    }
    refreshActive();
  }, { rootMargin: '40px' });

  const addRim = (el: HTMLElement) => {
    counter += 1;
    const rim = makeRim(counter, el);
    el.appendChild(rim);
    io.observe(rim);
  };

  const scan = () => {
    document.querySelectorAll<HTMLElement>(`:is(${RIM_SELECTOR}):not([data-rim])`).forEach((el) => {
      if (!canHoldRim(el)) { el.dataset.rim = 'skip'; return; }
      el.dataset.rim = getComputedStyle(el).position === 'static' ? 'static' : 'own';
      addRim(el);
    });
    // A rim React wiped (a text child replaced) is rebuilt; rims of boxes that left the page are forgotten.
    document.querySelectorAll<HTMLElement>('[data-rim="static"], [data-rim="own"]').forEach((el) => {
      if (!el.querySelector(':scope > .box-rim')) addRim(el);
    });
    let gone = false;
    visible.forEach((rim) => { if (!rim.isConnected) { visible.delete(rim); io.unobserve(rim); gone = true; } });
    if (gone) refreshActive();
  };

  let scanTimer = 0;
  const scheduleScan = () => {
    if (scanTimer) return;
    scanTimer = window.setTimeout(() => { scanTimer = 0; scan(); }, SCAN_DELAY_MS);
  };
  const mo = new MutationObserver((records) => {
    // Our own rim insertions must not trigger another scan.
    const foreign = records.some((r) => Array.from(r.addedNodes).some((n) => !(n instanceof HTMLElement && n.classList.contains('box-rim'))));
    if (foreign) scheduleScan();
  });
  mo.observe(document.body, { childList: true, subtree: true });
  scan();

  // --- Hover light ---
  let lit: HTMLElement | null = null;
  let pending: { x: number; y: number; target: EventTarget | null } | null = null;
  let frame = 0;
  let tapTimer = 0;

  const unlight = (el: HTMLElement | null) => { if (el) el.style.setProperty('--li', '0'); };
  const paint = () => {
    frame = 0;
    const p = pending;
    const box = p && p.target instanceof Element ? p.target.closest<HTMLElement>(LIGHT_SELECTOR) : null;
    if (box !== lit) { unlight(lit); lit = box; }
    if (!p || !box) return;
    const r = box.getBoundingClientRect();
    const pt = localPoint(r.left, r.top, p.x, p.y);
    box.style.setProperty('--lx', `${pt.x}px`);
    box.style.setProperty('--ly', `${pt.y}px`);
    box.style.setProperty('--li', '1');
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    pending = { x: e.clientX, y: e.clientY, target: e.target };
    schedule();
  };
  const onLeaveDoc = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.relatedTarget) return;
    pending = null;
    schedule();
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    pending = { x: e.clientX, y: e.clientY, target: e.target };
    schedule();
    window.clearTimeout(tapTimer);
    tapTimer = window.setTimeout(() => { pending = null; schedule(); }, TAP_HOLD_MS);
  };
  if (!reduced) {
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onLeaveDoc, { passive: true });
    document.addEventListener('pointerdown', onDown, { passive: true });
  }

  return () => {
    io.disconnect();
    mo.disconnect();
    window.clearTimeout(scanTimer);
    window.clearTimeout(tapTimer);
    cancelAnimationFrame(frame);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerout', onLeaveDoc);
    document.removeEventListener('pointerdown', onDown);
    unlight(lit);
  };
}
