/** Where inside `box` (a pointer event at clientX/clientY) the press happened, in px from its top-left corner. */
export function pressPoint(box: { left: number; top: number }, clientX: number, clientY: number): { x: number; y: number } {
  return { x: Math.round(clientX - box.left), y: Math.round(clientY - box.top) };
}

/**
 * Writes the press point on the pressed button as --px/--py: the origin of the gold bloom in styles/pressMotion.css.
 * One delegated listener for the whole document; keyboard activation has no point, so the bloom starts at the centre.
 */
export function initPressMotion(doc: Document = document): () => void {
  const onDown = (e: PointerEvent) => {
    const target = e.target instanceof Element ? e.target.closest('button') : null;
    if (!target) return;
    const { x, y } = pressPoint(target.getBoundingClientRect(), e.clientX, e.clientY);
    target.style.setProperty('--px', `${x}px`);
    target.style.setProperty('--py', `${y}px`);
  };
  doc.addEventListener('pointerdown', onDown, { passive: true });
  return () => doc.removeEventListener('pointerdown', onDown);
}
