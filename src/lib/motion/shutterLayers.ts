import curtainUrl from '../../assets/shutter/shutter_curtain.webp';
import housingUrl from '../../assets/shutter/shutter_housing.webp';
import railLeftUrl from '../../assets/shutter/shutter_rail_l.webp';
import railRightUrl from '../../assets/shutter/shutter_rail_r.webp';
import tileUrl from '../../assets/shutter/shutter_slat_tile.webp';
import { shutterLayout, type Strip } from './shutterGeometry';

/**
 * DOM of the storage shutter (look: styles/shutter.css, motion: shutterTimeline.ts). It lives inside the lifted card, so it
 * shares its tilted 3D plane:
 *
 *   room (dark interior + warm light) < rails < curtainBox [curtain [slats image [ring glow], glint, cast shadow], housing shade]
 *   housing (the top box, outside the card clip, lifted a few px off the plane)
 *
 * `clip` receives room/rails/curtainBox, `card` receives the housing.
 */

export interface ShutterLayers {
  room: HTMLElement;
  roomGlow: HTMLElement;
  rails: HTMLElement[];
  curtainBox: HTMLElement;
  curtain: HTMLElement;
  glow: HTMLElement;
  glint: HTMLElement;
  shade: HTMLElement;
  housing: HTMLElement;
  housingGlint: HTMLElement;
  /** Everything that vibrates when the curtain hits the bottom. */
  rigid: HTMLElement[];
  /** Appended to the card clip, in this order. */
  clipChildren: HTMLElement[];
}

const SHUTTER_IMAGES = [curtainUrl, housingUrl, railLeftUrl, railRightUrl, tileUrl];

const el = (tag: string, className: string): HTMLElement => {
  const node = document.createElement(tag);
  node.className = className;
  return node;
};

/** Decodes the shutter images ahead of the first run (fire and forget; a failure just means they pop in when they load). */
export function preloadShutterImages(): void {
  if (typeof Image === 'undefined') return;
  SHUTTER_IMAGES.forEach((src) => {
    const img = new Image();
    img.src = src;
    void img.decode?.().catch(() => undefined);
  });
}

const withImage = (node: HTMLElement, url: string): HTMLElement => {
  node.style.backgroundImage = `url("${url}")`;
  return node;
};

const place = (node: HTMLElement, strip: Strip): HTMLElement => {
  node.style.top = `${strip.top}px`;
  node.style.height = `${strip.height}px`;
  return node;
};

/** Builds the shutter for a card whose layout box is cardW x cardH (px): the artwork is laid out by shutterLayout (uniform scale). */
export function buildShutter(cardW: number, cardH: number): ShutterLayers {
  const lay = shutterLayout(cardW, cardH);
  const room = el('div', 'sh-room');
  const roomGlow = el('i', 'sh-room-glow');
  room.append(roomGlow);

  const rails = [withImage(el('i', 'sh-rail sh-rail-l'), railLeftUrl), withImage(el('i', 'sh-rail sh-rail-r'), railRightUrl)];

  const curtainBox = el('div', 'sh-curtain-box');
  const curtain = el('div', 'sh-curtain');
  const pictureH = `${lay.scale * 351}px`;
  const fill = place(withImage(el('i', 'sh-piece sh-tile'), tileUrl), lay.fill);
  fill.style.backgroundSize = `100% ${lay.scale * 46}px`;
  fill.style.backgroundPosition = '0 100%';
  const upper = place(withImage(el('i', 'sh-piece sh-pic'), curtainUrl), lay.upper);
  upper.style.backgroundSize = `100% ${pictureH}`;
  const gap = place(withImage(el('i', 'sh-piece sh-tile'), tileUrl), lay.gap);
  gap.style.backgroundSize = `100% ${lay.gap.tile}px`;
  const lower = place(withImage(el('i', 'sh-piece sh-pic'), curtainUrl), lay.lower);
  lower.style.backgroundSize = `100% ${pictureH}`;
  lower.style.backgroundPosition = '0 100%';
  const glow = el('i', 'sh-ring-glow');
  glow.style.width = `${lay.ringD}px`;
  glow.style.height = `${lay.ringD}px`;
  glow.style.left = `${lay.boxW / 2 - lay.ringD / 2}px`;
  glow.style.top = `${lay.ringY - lay.ringD / 2}px`;
  const glint = el('i', 'sh-glint');
  const cast = el('i', 'sh-cast');
  curtain.append(fill, upper, gap, lower, glow, glint, cast);
  const shade = el('i', 'sh-shade');
  curtainBox.append(curtain, shade);

  const housing = withImage(el('div', 'sh-housing'), housingUrl);
  const housingGlint = el('i', 'sh-housing-glint');
  housing.append(housingGlint);
  return { room, roomGlow, rails, curtainBox, curtain, glow, glint, shade, housing, housingGlint, rigid: [housing, curtainBox, ...rails], clipChildren: [room, ...rails, curtainBox] };
}
