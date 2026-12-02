/** Small sRGB helpers for the theme tokens: parse / mix / format colours and measure WCAG 2.x contrast. Pure. */

export type Rgb = readonly [number, number, number];

const HEX_RE = /^#([0-9a-f]{6})$/i;

/** '#rrggbb' -> [r, g, b] (0-255). Throws on anything else (the palettes are constants, a typo must fail loudly). */
export function parseHex(hex: string): Rgb {
  const match = HEX_RE.exec(hex);
  if (!match) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clampByte = (x: number): number => Math.min(255, Math.max(0, Math.round(x)));

/** [r, g, b] -> '#rrggbb' (lower case). */
export function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => clampByte(c).toString(16).padStart(2, '0')).join('')}`;
}

/** 'r, g, b': the channel list used inside rgba(var(--x-rgb), alpha). */
export const toChannels = (rgb: Rgb): string => rgb.map(clampByte).join(', ');

/** `a` moved a fraction `t` (0-1) of the way towards `b`, per channel. */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [clampByte(a[0] + (b[0] - a[0]) * t), clampByte(a[1] + (b[1] - a[1]) * t), clampByte(a[2] + (b[2] - a[2]) * t)];
}

/** `top` painted with opacity `alpha` over the opaque `under` (what the eye sees for an rgba layer). */
export const over = (top: Rgb, alpha: number, under: Rgb): Rgb => mix(under, top, alpha);

export const BLACK: Rgb = [0, 0, 0];
export const WHITE: Rgb = [255, 255, 255];

const linear = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(rgb: Rgb): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** WCAG contrast ratio between two opaque colours (1 to 21). */
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
