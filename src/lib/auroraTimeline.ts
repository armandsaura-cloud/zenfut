import gsap from 'gsap';
import type { LiftPlan } from './auroraGeometry';
import type { Layers } from './auroraLayers';
import { clunkShake, pulseCycles, type ShutterTimes } from './shutterGeometry';

/**
 * The single gsap timeline of the "storage shutter" transition (transform/opacity only; no animated blur). It pauses itself at
 * `times.swapAt` (curtain closed and still: the real view is swapped there, see auroraTransition.ts) and `addHandOver` then
 * appends the rest.
 *
 *   0 - 0.45 s     lift: the card travels to the centre (fast start, long settle) and is pressed into a 3D tilt that it KEEPS;
 *                  the page behind blurs, dims and drifts back; the sheen slides across the face.
 *   housing        the housing (top box) drops onto the top edge (back.out), the rails fade in, its shadow falls on the card.
 *   drop           the curtain falls with real acceleration (power2.in) with its shadow running ahead of its lower edge, hits the
 *                  bottom: short rebound, 2-3 px metal shake (once), gold glint across the slats, the ring of the logo lights up.
 *   hold (1.5 s)   the ring breathes, a second glint, the tilt breathes, the page recedes a little more.
 *   open           the curtain rolls up (power2.in, slats compress) revealing the dark room and a warm light from the floor.
 *   dolly          the camera pushes through the opening (expo.inOut, continuous): the frame grows past the viewport edges and the
 *                  tilt relaxes, the room fades into the real detail and the blurred backdrop clears; no landing is needed.
 */

export type AuroraTimeline = gsap.core.Timeline;

const TILT_X = 11;
const TILT_Y = -8;
const TILT_Z = -40;
const PAGE_SCALE = 0.965;
/** The page recedes to this during the hold and comes forward to 1 in the dolly. */
const PAGE_RECEDE = 0.935;
const SHAKE_PX = 2.6;
const SHAKE_STEPS = 6;
const SHAKE_STEP_S = 0.04;
const RING_PERIOD_S = 0.75;
const HOUSING_REST = -36;
const HOUSING_Z = 16;

export function buildTimeline(l: Layers, plan: LiftPlan, t: ShutterTimes, root: HTMLElement | null, onSwap: () => void, paused = false): AuroraTimeline {
  const tl = gsap.timeline({ paused });
  const s = l.shutter;
  gsap.set(l.sheen, { xPercent: -70 });
  gsap.set(l.shadow, { scale: 0.86 });
  gsap.set(s.housing, { yPercent: -290, z: HOUSING_Z, opacity: 0 });
  gsap.set(s.rails, { opacity: 0, scaleY: 0.9 });
  gsap.set(s.curtain, { yPercent: -100 });
  gsap.set(s.glint, { xPercent: -55, opacity: 0 });
  if (root) gsap.set(root, { transformOrigin: '50% 50%' });

  // Page depth: blurred + dimmed backdrop and the page itself drifting back a little (iOS-like).
  tl.to(l.backdrop, { opacity: 1, duration: 0.55, ease: 'power2.out' }, 0);
  if (root) tl.to(root, { scale: PAGE_SCALE, duration: 0.8, ease: 'power3.out' }, 0);

  // Travel: fast start, long settle. Scale overshoots ~2% then relaxes. The tilt is pressed in and kept, breathing slowly.
  tl.to(l.card, { x: plan.dx, y: plan.dy, duration: 0.7, ease: 'expo.out' }, 0);
  tl.to(l.card, { scale: plan.scale * 1.02, duration: 0.5, ease: 'power3.out' }, 0);
  tl.to(l.card, { scale: plan.scale, duration: t.swapAt - 0.5, ease: 'sine.inOut' }, 0.5);
  if (plan.tilt) {
    tl.to(l.card, { rotationX: TILT_X, rotationY: TILT_Y, z: TILT_Z, duration: 0.45, ease: 'power3.out' }, 0);
    tl.to(l.card, { rotationX: TILT_X + 1.6, rotationY: TILT_Y + 1.8, z: TILT_Z + 12, duration: t.swapAt - 0.45, ease: 'sine.inOut' }, 0.45);
  }
  tl.to(l.shadow, { opacity: 1, duration: 0.5, ease: 'power2.out' }, 0.05);
  tl.to(l.shadow, { scale: 1.05, duration: 0.8, ease: 'power3.out' }, 0.05);
  tl.to(l.sheen, { xPercent: 55, duration: 1.0, ease: 'power2.out' }, 0.12);
  tl.to(l.sheen, { opacity: 1, duration: 0.14, ease: 'none' }, 0.14);
  tl.to(l.sheen, { opacity: 0, duration: 0.55, ease: 'sine.in' }, 0.4);
  tl.to(l.rim, { opacity: 0.55, duration: 0.5, ease: 'sine.in' }, 0.1);
  tl.to(l.rim, { opacity: 1, duration: 0.5, ease: 'sine.out' }, 0.55);

  addClosing(tl, l, t);
  tl.addPause(t.swapAt, onSwap);
  return tl;
}

/** Housing drops in, the curtain falls and hits the bottom (rebound, one metal shake, glint, ring on). */
function addClosing(tl: AuroraTimeline, l: Layers, t: ShutterTimes): void {
  const s = l.shutter;
  tl.to(s.housing, { opacity: 1, duration: 0.12, ease: 'none' }, t.housingAt);
  tl.to(s.housing, { yPercent: HOUSING_REST, duration: t.housingS, ease: 'back.out(1.5)' }, t.housingAt);
  tl.to(s.rails, { opacity: 1, scaleY: 1, duration: 0.3, ease: 'power2.out' }, t.housingAt + 0.12);
  tl.to(s.shade, { opacity: 1, duration: 0.3, ease: 'sine.out' }, t.housingAt + 0.2);

  tl.to(s.curtain, { yPercent: 0, duration: t.dropS, ease: 'power2.in' }, t.dropAt);
  const land = t.dropAt + t.dropS;
  // Fully covered by the curtain: from now on the opening shows the dark room, never the (now useless) copy of the tile.
  tl.set(s.room, { opacity: 1 }, land);
  tl.set(l.sharp, { opacity: 0 }, land);
  tl.set(l.card, { backgroundColor: 'transparent' }, land); // the room is the new floor: the card colour must not outlive it in the dolly
  // Rebound on the stopper, then a smaller one.
  tl.to(s.curtain, { y: -7, duration: 0.07, ease: 'power2.out' }, land);
  tl.to(s.curtain, { y: 0, duration: 0.11, ease: 'power2.in' }, land + 0.07);
  tl.to(s.curtain, { y: -2, duration: 0.05, ease: 'power1.out' }, land + 0.18);
  tl.to(s.curtain, { y: 0, duration: 0.07, ease: 'power1.in' }, land + 0.23);
  // Metal vibration of the frame, once (2-3 px, decaying).
  clunkShake(SHAKE_PX, SHAKE_STEPS).forEach((p, i) => {
    tl.to(s.rigid, { x: p.x, y: p.y, duration: SHAKE_STEP_S, ease: 'none' }, land + i * SHAKE_STEP_S);
  });
  tl.to(s.glow, { opacity: 1, duration: 0.08, ease: 'none' }, land);
  tl.to(s.glow, { opacity: 0.55, duration: 0.3, ease: 'sine.out' }, land + 0.08);
  addGlint(tl, s.glint, land, 0.7);
}

/** A gold glint that crosses the slats diagonally. */
function addGlint(tl: AuroraTimeline, glint: HTMLElement, at: number, duration: number): void {
  tl.set(glint, { xPercent: -55 }, at);
  tl.to(glint, { opacity: 1, duration: 0.14, ease: 'none' }, at);
  tl.to(glint, { xPercent: 55, duration, ease: 'power2.inOut' }, at);
  tl.to(glint, { opacity: 0, duration: 0.25, ease: 'sine.in' }, at + duration - 0.25);
}

/** What `addHandOver` needs: the phase times, the hold that is left and the absolute scale of the card at the end of the dolly. */
export interface HandOver { times: ShutterTimes; holdS: number; dollyTo: number }

/** Appended once the detail is mounted (at the current time of `tl`): hold, open, dolly. */
export function addHandOver(tl: AuroraTimeline, l: Layers, plan: LiftPlan, root: HTMLElement | null, h: HandOver): void {
  const { times: t, holdS } = h;
  const s = l.shutter;
  const at = tl.time();

  // ---- hold: the ring breathes, a second glint, the tilt breathes and the page recedes a touch more.
  let cycleAt = at;
  for (const d of pulseCycles(holdS, RING_PERIOD_S)) {
    tl.to(s.glow, { opacity: 1, scale: 1.035, duration: d / 2, ease: 'sine.inOut' }, cycleAt);
    tl.to(s.glow, { opacity: 0.5, scale: 1, duration: d / 2, ease: 'sine.inOut' }, cycleAt + d / 2);
    cycleAt += d;
  }
  addGlint(tl, s.glint, at + holdS * 0.45, 0.9);
  if (root) tl.to(root, { scale: PAGE_RECEDE, duration: holdS, ease: 'sine.inOut' }, at);
  if (plan.tilt) tl.to(l.card, { rotationX: TILT_X + 0.6, rotationY: TILT_Y + 0.5, z: TILT_Z + 6, duration: holdS, ease: 'sine.inOut' }, at);

  // ---- open: the curtain rolls up into the housing, accelerating, the slats compress; light comes up from the floor.
  const open = at + holdS;
  tl.to(s.curtain, { yPercent: -100, scaleY: 0.72, duration: t.openS, ease: 'power2.in' }, open);
  tl.to(s.glow, { opacity: 0, duration: t.openS * 0.5, ease: 'sine.in' }, open);
  tl.to(s.roomGlow, { opacity: 1, duration: t.openS + 0.45, ease: 'power1.out' }, open + 0.08);
  tl.to(s.housingGlint, { opacity: 1, duration: 0.2, ease: 'sine.out' }, open);
  tl.to(s.housingGlint, { opacity: 0, duration: 0.4, ease: 'sine.in' }, open + 0.3);

  // ---- dolly: continuous push through the opening (expo.inOut); the room fades into the detail, the backdrop clears.
  const d = open + t.openS - t.dollyLeadS;
  const D = t.dollyS;
  tl.to(l.card, { scale: h.dollyTo, duration: D, ease: 'expo.inOut' }, d);
  if (plan.tilt) tl.to(l.card, { rotationX: 0, rotationY: 0, z: 0, duration: D, ease: 'expo.inOut' }, d);
  tl.to(l.rim, { opacity: 0, duration: D * 0.3, ease: 'sine.in' }, d);
  tl.to(l.shadow, { opacity: 0, duration: D * 0.5, ease: 'power2.in' }, d);
  tl.to(s.room, { opacity: 0, duration: D * 0.4, ease: 'power1.inOut' }, d + D * 0.18);
  tl.to(l.backdrop, { opacity: 0, duration: D * 0.7, ease: 'power2.out' }, d + D * 0.2);
  if (root) tl.to(root, { scale: 1, duration: D, ease: 'power3.out' }, d);
  tl.to(l.card, { opacity: 0, duration: D * 0.3, ease: 'sine.in' }, d + D * 0.6);
}
