import gsap from 'gsap';
import { SHAKE, impactAt, ringCycles, slamAt, wobble, type FlightPlan, type FlightTimes, type SpinPlan } from './cardFlightGeometry';
import type { FlightLayers } from './cardFlightLayers';

/**
 * The single gsap timeline of the card flight (transform/opacity only; no animated blur or filter).
 *
 *   0 - lift        the card rises from its place to the centre (expo-ish out), tilts in 3D, grows, a shadow appears;
 *                   the page behind blurs + dims (static backdrop, its opacity animates) and drifts back like the generator's
 *   lift - slam     tornado: rotateY accelerates from 0.6 to ~5.8 turns/s (linear speed ramp), wobble in X/Z grows with
 *                   speed, gold glow and speed rings rise, the card grows a little (comes closer)
 *   slam - impact   power3.in shoots it into its place in the sheet while the spin brakes to rest on a whole turn
 *   impact - end    squash + back.out settle, sheet shakes 2-3 px, gold flash and shockwave; the sheet fades/scales in
 */

export type FlightTimeline = gsap.core.Timeline;

export interface SheetEls { panel: HTMLElement; backdrop: HTMLElement }

export interface TimelineInput {
  layers: FlightLayers;
  sheet: SheetEls;
  plan: FlightPlan;
  times: FlightTimes;
  spin: SpinPlan;
  root: HTMLElement | null;
  /** The flight starts from a tiny thumbnail (table row): fade the card in. */
  fadeIn: boolean;
  onImpact: () => void;
  onSettled: () => void;
  onDone: () => void;
}

const TILT_X = 10;
const TILT_Y = -8;
const PAGE_SCALE = 0.965;
const SHAKE_STEP = 0.04;
const RING_OFFSETS = [0, 0.12, 0.24];

function addRings(tl: FlightTimeline, rings: HTMLElement[], from: number, total: number): void {
  rings.forEach((ring, i) => {
    let at = from + (RING_OFFSETS[i] ?? 0);
    let elapsed = 0;
    for (const d of ringCycles(total - (RING_OFFSETS[i] ?? 0), 0.5, 0.78)) {
      const peak = 0.25 + 0.5 * Math.min(1, (elapsed + d / 2) / total);
      tl.fromTo(ring, { yPercent: 320 - i * 40, scale: 0.85 }, { yPercent: -320 + i * 40, scale: 1.2, duration: d, ease: 'none', immediateRender: false }, at);
      tl.fromTo(ring, { opacity: 0 }, { opacity: peak, duration: d, ease: (p: number) => Math.sin(Math.PI * p), immediateRender: false }, at);
      at += d;
      elapsed += d;
    }
  });
}

export function buildFlightTimeline(i: TimelineInput): FlightTimeline {
  const { layers: l, sheet, plan, times: t, spin } = i;
  const slam = slamAt(t);
  const impact = impactAt(t);
  const tl = gsap.timeline({ paused: true, onComplete: i.onDone });

  gsap.set(l.hold, { x: plan.start.x, y: plan.start.y, scale: plan.start.scale, opacity: i.fadeIn ? 0 : 1 });
  gsap.set(l.spin, { rotationX: 0, rotationY: 0, rotationZ: 0, scaleX: 1, scaleY: 1 });
  gsap.set([l.glow, ...l.rings, l.flash, l.shock], { opacity: 0 });
  gsap.set(l.glow, { scale: 0.7 });
  gsap.set(l.flash, { scale: 0.5 });
  gsap.set(l.shock, { scale: 0.3 });
  gsap.set(l.shadow, { opacity: 0, scale: 0.8 });
  gsap.set(l.backdrop, { opacity: 0 });
  if (i.root) gsap.set(i.root, { transformOrigin: '50% 50%' });

  // ---- lift
  tl.to(l.backdrop, { opacity: 1, duration: t.lift * 1.2, ease: 'power2.out' }, 0);
  if (i.root) tl.to(i.root, { scale: PAGE_SCALE, duration: t.lift * 1.6, ease: 'power3.out' }, 0);
  if (i.fadeIn) tl.to(l.hold, { opacity: 1, duration: 0.1, ease: 'none' }, 0);
  tl.to(l.hold, { x: plan.hold.x, y: plan.hold.y, scale: plan.hold.scale, duration: t.lift, ease: 'power3.out' }, 0);
  tl.to(l.spin, { rotationX: TILT_X, rotationY: TILT_Y, duration: t.lift, ease: 'power3.out' }, 0);
  tl.to(l.shadow, { opacity: 0.9, scale: 1, duration: t.lift, ease: 'power2.out' }, 0.05);

  // ---- tornado
  tl.to(l.spin, { rotationY: spin.tornadoDeg, duration: t.tornado, ease: spin.ease }, t.lift);
  tl.fromTo(l.spin, { rotationX: TILT_X }, { rotationX: TILT_X + 1, duration: t.tornado, ease: (p: number) => wobble(p, 2.5, 3, 7), immediateRender: false }, t.lift);
  tl.fromTo(l.spin, { rotationZ: 0 }, { rotationZ: 1, duration: t.tornado, ease: (p: number) => wobble(p, 3.5, 2, 5), immediateRender: false }, t.lift);
  tl.to(l.hold, { scale: plan.peakScale, duration: t.tornado, ease: 'power2.in' }, t.lift);
  tl.to(l.glow, { opacity: 0.9, scale: 1.3, duration: t.tornado, ease: 'power2.in' }, t.lift);
  addRings(tl, l.rings, t.lift, t.tornado);
  // The hidden sheet gets its own layer while the card whirls (the GPU is idle then), so it is rastered now and not all at
  // once in the frame of the impact, when it appears (that frame used to stutter). Cleared when the flight ends.
  // Opacity only: a will-change: transform layer would keep the raster of the 0.95 scale and look soft once it is at 1.
  tl.set(sheet.panel, { willChange: 'opacity' }, t.lift);

  // ---- slam
  const end = plan.end;
  tl.to(l.hold, { x: end.x, y: end.y, scale: end.scale, duration: t.slam, ease: 'power3.in' }, slam);
  tl.to(l.spin, { rotationY: spin.totalDeg, duration: t.slam, ease: 'power1.out' }, slam);
  tl.to(l.spin, { rotationX: 0, rotationZ: 0, duration: t.slam, ease: 'power2.out' }, slam);
  tl.to(l.rings, { opacity: 0, duration: t.slam * 0.6, ease: 'none' }, slam);
  tl.to(l.glow, { opacity: 0.5, duration: t.slam, ease: 'none' }, slam);
  tl.to(l.shadow, { opacity: 0.45, scale: 0.92, duration: t.slam, ease: 'power3.in' }, slam);
  if (i.root) tl.to(i.root, { scale: 1, duration: t.slam + 0.15, ease: 'power2.inOut' }, slam - 0.05);

  // ---- sheet appears around the landing (scale first, invisible; opacity at the impact: no jump of the real card)
  tl.to(sheet.panel, { scale: 1, duration: 0.3, ease: 'power3.out' }, impact - 0.34);
  tl.to(sheet.backdrop, { opacity: 1, duration: 0.3, ease: 'power1.out' }, impact - 0.15);
  tl.to(l.backdrop, { opacity: 0, duration: 0.4, ease: 'power2.inOut' }, impact - 0.1);
  tl.to(sheet.panel, { opacity: 1, duration: 0.24, ease: 'power2.out' }, impact - 0.02);

  // ---- impact
  tl.call(i.onImpact, undefined, impact);
  tl.to(l.spin, { scaleX: 1.04, scaleY: 0.95, duration: 0.05, ease: 'power2.out' }, impact);
  tl.to(l.spin, { scaleX: 1, scaleY: 1, duration: Math.max(0.1, t.settle - 0.05), ease: 'back.out(3)' }, impact + 0.05);
  tl.to(l.glow, { opacity: 0, duration: 0.3, ease: 'power1.out' }, impact);
  tl.to(l.shadow, { opacity: 0, duration: 0.3, ease: 'power1.out' }, impact);
  tl.to(l.flash, { opacity: 0.9, duration: 0.05, ease: 'power2.out' }, impact);
  tl.to(l.flash, { opacity: 0, scale: 1.5, duration: 0.3, ease: 'power2.out' }, impact + 0.05);
  tl.fromTo(l.shock, { opacity: 0.9, scale: 0.3 }, { opacity: 0, scale: 2.2, duration: t.tail, ease: 'power2.out', immediateRender: false }, impact);
  SHAKE.forEach(([dx, dy], k) => {
    const at = impact + k * SHAKE_STEP;
    tl.to(sheet.panel, { x: dx, y: dy, duration: SHAKE_STEP, ease: 'none' }, at);
    if (plan.landable) tl.to(l.hold, { x: end.x + dx, y: end.y + dy, duration: SHAKE_STEP, ease: 'none' }, at);
  });
  if (!plan.landable) tl.to(l.hold, { opacity: 0, duration: 0.2, ease: 'power1.in' }, impact);
  tl.call(i.onSettled, undefined, impact + t.settle);
  return tl;
}
