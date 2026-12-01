import { useEffect } from 'react';

/** True when Escape belongs to something else on screen (a field, a popover or the player sheet). */
function escapeIsTaken(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement | null;
  if (e.defaultPrevented || target?.closest('input, textarea, select, [role="listbox"], [aria-expanded="true"]')) return true;
  return document.querySelector('.pdx-root, [aria-modal="true"]') !== null;
}

/** While `active`, Escape calls `onBack` unless a field, popover or sheet is using the key. */
export function useEscapeBack(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !escapeIsTaken(e)) onBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onBack]);
}
