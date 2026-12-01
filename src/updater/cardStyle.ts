import type { CardStyle } from '../data/types';
import { isSafeId } from './safeInput';

/**
 * Card designs the server adds (images/27_N): game text colours + the card image, turned into a card_styles.json entry
 * the same way tools/build_data.py does for the designs inside the APK.
 */
export interface PixelStats { lum: number; accent: [number, number, number] }
export interface Design { id: string; name: string; url: string }

/** Design fields with the text colours, by card_styles.json key. */
const COLOR_KEYS = {
  top: 'top_text_color', middle: 'middle_text_color', bottom: 'bottom_text_color', bottom2: 'bottom_2_text_color',
  altOutline: 'alt_pos_outline', altBg: 'alt_pos_background', altText: 'alt_pos_text',
} as const;
const SAMPLE = 60;
const OPAQUE = 200;
/** Above this brightness the card text is dark. */
const LIGHT_CARD = 0.55;
const DARK_TEXT = '#2a2416';
const LIGHT_TEXT = '#f7f3ea';

/** Designs the app does not have yet, with the big image to download. An id that is not a plain name (it becomes a file name) is left out. */
export function missingDesigns(designs: readonly Record<string, unknown>[], have: ReadonlySet<string>): Design[] {
  return designs.flatMap((d) => (isSafeId(d.id) && typeof d.url_big === 'string' && !have.has(d.id)
    ? [{ id: d.id, name: typeof d.name === 'string' ? d.name : d.id, url: d.url_big }]
    : []));
}

/**
 * Brightness and accent colour of the card body: a 60 × 60 sample of the middle of the card (8–92 % across, 10–78 %
 * down), opaque pixels only; the accent is the average of the most vivid twelfth.
 */
export function pixelStats(rgba: Uint8Array, w: number, h: number): PixelStats {
  const px: [number, number, number][] = [];
  const [x0, x1, y0, y1] = [w * 0.08, w * 0.92, h * 0.1, h * 0.78];
  for (let j = 0; j < SAMPLE; j++) {
    for (let i = 0; i < SAMPLE; i++) {
      const x = Math.min(w - 1, Math.floor(x0 + ((i + 0.5) * (x1 - x0)) / SAMPLE));
      const y = Math.min(h - 1, Math.floor(y0 + ((j + 0.5) * (y1 - y0)) / SAMPLE));
      const k = (y * w + x) * 4;
      if (rgba[k + 3] > OPAQUE) px.push([rgba[k], rgba[k + 1], rgba[k + 2]]);
    }
  }
  if (!px.length) return { lum: 0, accent: [0, 0, 0] };
  const lum = px.reduce((s, [r, g, b]) => s + 0.2126 * r + 0.7152 * g + 0.0722 * b, 0) / (255 * px.length);
  const vividness = ([r, g, b]: [number, number, number]) => (Math.max(r, g, b) - Math.min(r, g, b)) * Math.max(r, g, b);
  const vivid = [...px].sort((a, b) => vividness(b) - vividness(a)).slice(0, Math.max(1, Math.floor(px.length / 12)));
  const avg = (c: 0 | 1 | 2) => Math.floor(vivid.reduce((s, p) => s + p[c], 0) / vivid.length);
  return { lum, accent: [avg(0), avg(1), avg(2)] };
}

const hex = (rgb: readonly number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** card_styles.json entry for a server design (official game colours when the design has them). */
export function styleFromDesign(d: Record<string, unknown>, size: { w: number; h: number }, stats: PixelStats): CardStyle {
  const light = stats.lum > LIGHT_CARD;
  const text = light ? DARK_TEXT : LIGHT_TEXT;
  const official = typeof d[COLOR_KEYS.top] === 'string';
  const colors = Object.fromEntries(Object.entries(COLOR_KEYS).map(([k, field]) => [k, d[field] as string]));
  return {
    w: size.w, h: size.h, text, accent: hex(stats.accent), light, official,
    ...(official
      ? (colors as Pick<CardStyle, 'top' | 'middle' | 'bottom' | 'bottom2' | 'altOutline' | 'altBg' | 'altText'>)
      : { top: text, middle: text, bottom: text, bottom2: text }),
  };
}
