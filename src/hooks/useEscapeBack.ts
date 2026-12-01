import { useEffect, useState, type RefObject } from 'react';

/** Marks an element holding work that leaving the detail would discard (cards swapped by hand, a guide match in progress). */
export const UNSAVED_ATTR = 'data-unsaved';
/** How long the "press Escape again" question stays armed. */
export const ESCAPE_CONFIRM_MS = 4000;

/** True when Escape belongs to something else on screen (a field, a popover or the player sheet). */
function escapeIsTaken(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement | null;
  if (e.defaultPrevented || target?.closest('input, textarea, select, [role="listbox"], [aria-expanded="true"]')) return true;
  return document.querySelector('.pdx-root, [aria-modal="true"]') !== null;
}

/** What one Escape does: leave, or ask first when there is unsaved work and the user was not asked yet. */
export function escapeStep(hasUnsaved: boolean, asked: boolean): 'back' | 'ask' {
  return hasUnsaved && !asked ? 'ask' : 'back';
}

/**
 * While `active`, Escape calls `onBack` unless a field, popover or sheet is using the key. With a `scope` (the detail's
 * root), Escape is ignored while that detail sits in a hidden kept-alive page, and when it holds unsaved work
 * (`data-unsaved` inside it) the first Escape only asks: the returned flag is true while the question is shown and a
 * second Escape within a few seconds leaves.
 */
export function useEscapeBack(active: boolean, onBack: () => void, scope?: RefObject<HTMLElement | null>): boolean {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    let asked = false;
    let timer: number | undefined;
    const disarm = () => {
      window.clearTimeout(timer);
      asked = false;
      setAsking(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || escapeIsTaken(e)) return;
      const root = scope?.current ?? null;
      if (root?.closest('[hidden]')) return;
      if (escapeStep(root?.querySelector(`[${UNSAVED_ATTR}]`) != null, asked) === 'ask') {
        window.clearTimeout(timer);
        asked = true;
        setAsking(true);
        timer = window.setTimeout(disarm, ESCAPE_CONFIRM_MS);
        return;
      }
      disarm();
      onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      disarm();
    };
  }, [active, onBack, scope]);
  return asking;
}
