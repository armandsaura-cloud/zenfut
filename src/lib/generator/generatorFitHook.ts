import { useLayoutEffect, useState, type RefObject } from 'react';
import { fitHeight } from './generatorFit';

const AREA_SELECTOR = '.app-main';

export interface Fit { height: number; width: number }

/** Height (px) the element may take to end at the bottom of the main area, and its own width; null until measured. Follows resizes of the window and of the content above. */
export function useFit(ref: RefObject<HTMLElement | null>): Fit | null {
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const area = el?.closest<HTMLElement>(AREA_SELECTOR);
    if (!el || !area) return undefined;
    const measure = () => {
      // Hidden (a kept-alive page behind another one): every rect is 0, so there is nothing to measure yet.
      if (el.getClientRects().length === 0) return;
      const offset = el.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop;
      const paddingBottom = (Number.parseFloat(getComputedStyle(area).paddingBottom) || 0) + (Number.parseFloat(getComputedStyle(el).marginBottom) || 0);
      const next = { height: fitHeight({ areaHeight: area.clientHeight, paddingBottom, offset }), width: el.clientWidth };
      setFit((prev) => (prev && prev.height === next.height && prev.width === next.width ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, [ref]);
  return fit;
}
