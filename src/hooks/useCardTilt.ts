import { useEffect, type RefObject } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/cards/assets';
import { sheenPosition, tiltAngles } from '../lib/motion/pointerEffects';

/** Max tilt (degrees) with a mouse, and the smaller one while a finger presses the card. */
export const MOUSE_TILT_DEG = 9;
export const TOUCH_TILT_DEG = 5;
const SMOOTH_S = 0.4;

/**
 * 3D tilt of a card that follows the pointer, plus the --mx/--my position of the gold sheen. Smoothed with
 * gsap.quickTo (no React render). Touch tilts a little while pressed and resets on release. No-op with reduced motion.
 * The gsap tweens are only created when the pointer first reaches the card: a page can mount ~1000 cards (home "Por
 * tipo") and most are never touched, so mounting costs just the listeners.
 */
export function useCardTilt(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || prefersReducedMotion()) return undefined;
    let ctx: gsap.Context | null = null;
    let rx: (v: number) => void = () => {};
    let ry: (v: number) => void = () => {};
    const start = () => {
      if (ctx) return;
      ctx = gsap.context(() => {
        rx = gsap.quickTo(el, 'rotationX', { duration: SMOOTH_S, ease: 'power3.out' });
        ry = gsap.quickTo(el, 'rotationY', { duration: SMOOTH_S, ease: 'power3.out' });
      });
    };
    const aim = (e: PointerEvent, maxDeg: number) => {
      start();
      const box = el.getBoundingClientRect();
      const t = tiltAngles(box, e.clientX, e.clientY, maxDeg);
      const sheen = sheenPosition(box, e.clientX, e.clientY);
      rx(t.rotateX);
      ry(t.rotateY);
      el.style.setProperty('--mx', `${sheen.x}%`);
      el.style.setProperty('--my', `${sheen.y}%`);
    };
    const reset = () => { rx(0); ry(0); delete el.dataset.pressed; };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') aim(e, MOUSE_TILT_DEG);
      else if (el.dataset.pressed) aim(e, TOUCH_TILT_DEG);
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      el.dataset.pressed = '1';
      aim(e, TOUCH_TILT_DEG);
    };
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerdown', down, { passive: true });
    el.addEventListener('pointerup', reset, { passive: true });
    el.addEventListener('pointercancel', reset, { passive: true });
    el.addEventListener('pointerleave', reset, { passive: true });
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', reset);
      el.removeEventListener('pointercancel', reset);
      el.removeEventListener('pointerleave', reset);
      if (ctx) {
        ctx.revert();
        gsap.set(el, { clearProps: 'transform' });
      }
      delete el.dataset.pressed;
    };
  }, [ref, enabled]);
}
