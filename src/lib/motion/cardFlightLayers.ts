import type { Box } from './auroraGeometry';

/**
 * DOM of the "card flight" (flow: cardFlight.ts, motion: cardFlightTimeline.ts, look: styles/cardFlight.css).
 *
 *   backdrop (static blurred + dimmed page, only its opacity animates; below the sheet)
 *   stage (above everything, catches the click that skips the flight)
 *     hold (perspective; moves / scales)  > shadow, glow, rings (flat, opacity/transform only)
 *                                         > spin (preserve-3d; rotates)  > front (the complete card) + back (rarity art only)
 *     flash, shock (impact effects at the landing point)
 * The flying card is laid out EXACTLY on the sheet's card, so every transform is relative to its final place.
 */

export interface FlightLayers {
  backdrop: HTMLElement;
  stage: HTMLElement;
  hold: HTMLElement;
  spin: HTMLElement;
  shadow: HTMLElement;
  glow: HTMLElement;
  rings: HTMLElement[];
  flash: HTMLElement;
  shock: HTMLElement;
}

export const RING_COUNT = 3;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  return node;
};

/** Inert copy of the complete card (no ids, no focus, no interaction, no filters/transitions of its own). */
function frontOf(card: HTMLElement): HTMLElement {
  const copy = card.cloneNode(true) as HTMLElement;
  [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))].forEach((n) => {
    n.removeAttribute('id');
    n.removeAttribute('tabindex');
    n.removeAttribute('aria-label');
    n.removeAttribute('role');
  });
  copy.querySelectorAll('img').forEach((img) => { img.loading = 'eager'; img.decoding = 'sync'; });
  copy.classList.remove('card-interactive');
  const s = copy.style;
  s.transform = 'none';
  s.filter = 'none';
  s.transition = 'none';
  s.transformStyle = 'flat';
  s.willChange = 'auto';
  s.pointerEvents = 'none';
  s.opacity = '1';
  return copy;
}

/** Back of the card: ONLY the rarity design (the card's own background image), nothing written, no face, no stats. */
function backOf(card: HTMLElement): HTMLElement {
  const back = el('div', 'cf-face cf-back');
  const art = card.querySelector<HTMLImageElement>('.card-bg');
  if (art) {
    const img = el('img', 'cf-back-art');
    img.src = art.currentSrc || art.src;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'sync';
    back.append(img);
  }
  return back;
}

/** Builds (without attaching) every layer; `dest` = the sheet's card box, `top` = title bar height (kept out of the blur). */
export function buildFlightLayers(realCard: HTMLElement, dest: Box, top: number): FlightLayers {
  const backdrop = el('div', 'cf-backdrop');
  backdrop.style.top = `${top}px`;
  backdrop.setAttribute('aria-hidden', 'true');

  const stage = el('div', 'cf-stage');
  stage.setAttribute('aria-hidden', 'true');
  const hold = el('div', 'cf-hold');
  const hs = hold.style;
  hs.left = `${dest.left}px`;
  hs.top = `${dest.top}px`;
  hs.width = `${dest.width}px`;
  hs.height = `${dest.height}px`;

  const shadow = el('span', 'cf-shadow');
  const glow = el('span', 'cf-glow');
  const rings = Array.from({ length: RING_COUNT }, () => el('span', 'cf-ring'));
  const spin = el('div', 'cf-spin');
  const front = el('div', 'cf-face cf-front');
  front.append(frontOf(realCard));
  spin.append(front, backOf(realCard));
  hold.append(shadow, glow, ...rings, spin);

  const size = Math.round(dest.width * 1.1);
  const at = (node: HTMLElement): void => {
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.style.left = `${dest.left + dest.width / 2 - size / 2}px`;
    node.style.top = `${dest.top + dest.height / 2 - size / 2}px`;
  };
  const flash = el('span', 'cf-flash');
  const shock = el('span', 'cf-shock');
  at(flash);
  at(shock);
  stage.append(hold, flash, shock);
  return { backdrop, stage, hold, spin, shadow, glow, rings, flash, shock };
}
