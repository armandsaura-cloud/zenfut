/**
 * The page (#root) drifting back behind a lifted card (card flight, storage shutter).
 *
 * #root is scaled by gsap for a second or more. Without a compositor hint, Chromium re-rasters the WHOLE page at the new
 * scale on every frame (measured: the GPU process busy 80-95 % of each frame, 25 fps, during the lift and the slam). With
 * `will-change: transform` the page is rastered once into its own layer and only that texture is scaled. The page is under
 * a blurred, dimmed backdrop while it is scaled, so the texture scaling cannot be seen.
 */

interface StyleTarget { style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'> }

/** Promotes the page to its own layer before its scale animates. */
export function holdPageLayer(root: StyleTarget | null): void {
  root?.style.setProperty('will-change', 'transform');
}

/** Drops the layer and every transform the run left on the page. */
export function releasePageLayer(root: StyleTarget | null): void {
  if (!root) return;
  root.style.removeProperty('transform');
  root.style.removeProperty('transform-origin');
  root.style.removeProperty('will-change');
}
