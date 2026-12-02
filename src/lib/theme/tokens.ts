import { BLACK, WHITE, contrast, mix, over, parseHex, toChannels, toHex, type Rgb } from './color';
import { DEFAULT_THEME_ID, THEMES, type ThemeDef, type ThemePalette } from './palettes';

/**
 * The colour tokens of the app chrome (CSS custom properties). A theme is one value per token; the stylesheet
 * src/styles/themes.css (generated from this file by themeCss.ts) sets them on :root and on any [data-theme] element.
 * `-rgb` tokens hold "r, g, b" channels for translucent uses: rgba(var(--neon-rgb), 0.2).
 */
export const THEME_TOKENS = [
  '--bg-0', '--bg-1', '--bg-2', '--bg-3', '--surface',
  '--text', '--text-2', '--text-3',
  '--neon', '--neon-light', '--neon-2', '--neon-text', '--on-neon',
  '--neon-rgb', '--neon-light-rgb', '--neon-2-rgb', '--flash-rgb', '--flash-2-rgb', '--sparkle-rgb', '--sparkle-2',
  '--bg-0-rgb', '--bg-1-rgb', '--deep-rgb', '--well-rgb', '--well-2-rgb',
  '--raised-rgb', '--raised-2-rgb', '--raised-3-rgb', '--raised-4-rgb',
  '--tile-hi', '--tile-lo', '--tile-face-hi', '--tile-face-lo',
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];
export type ThemeTokens = Readonly<Record<ThemeToken, string>>;

/** The gold theme exactly as the app looked before themes existed (kept value for value, so it renders the same). */
export const ORIGINAL_TOKENS: ThemeTokens = {
  '--bg-0': '#050403', '--bg-1': '#0a0806', '--bg-2': '#110d08', '--bg-3': '#1a140c', '--surface': 'rgba(20, 15, 9, 0.72)',
  '--text': '#f6efe2', '--text-2': '#cbbd9f', '--text-3': '#8e7e60',
  '--neon': '#e3b04b', '--neon-light': '#f6d58a', '--neon-2': '#a8761f', '--neon-text': '#e3b04b', '--on-neon': '#1a1206',
  '--neon-rgb': '227, 176, 75', '--neon-light-rgb': '246, 213, 138', '--neon-2-rgb': '168, 118, 31',
  '--flash-rgb': '255, 211, 107', '--flash-2-rgb': '255, 220, 130', '--sparkle-rgb': '255, 236, 170', '--sparkle-2': '#fffbe8',
  '--bg-0-rgb': '5, 4, 3', '--bg-1-rgb': '10, 8, 6', '--deep-rgb': '8, 6, 4', '--well-rgb': '12, 9, 7', '--well-2-rgb': '14, 11, 8',
  '--raised-rgb': '19, 15, 10', '--raised-2-rgb': '26, 21, 14', '--raised-3-rgb': '34, 27, 18', '--raised-4-rgb': '48, 38, 22',
  '--tile-hi': '#54503f', '--tile-lo': '#25221c', '--tile-face-hi': '#2a2721', '--tile-face-lo': '#0d0b08',
};

/** WCAG AA for normal-size text. */
export const MIN_TEXT_CONTRAST = 4.5;
const SURFACE_ALPHA = 0.72;
const STEP = 0.02;

/** The opaque backgrounds text sits on: the page steps, a panel over the page and a raised tile over the page. */
function chromeBackgrounds(b: Rgb, key: Rgb): Rgb[] {
  return [b, mix(b, key, 0.022), mix(b, key, 0.05), mix(b, key, 0.09), over(mix(b, key, 0.065), SURFACE_ALPHA, b), over(mix(b, key, 0.09), 0.95, b)];
}

/** Lowest contrast of `fg` over every chrome background. */
export const minContrast = (fg: Rgb, backgrounds: readonly Rgb[]): number => Math.min(...backgrounds.map((bg) => contrast(fg, bg)));

/** `from` moved towards `towards` in small steps until it reaches MIN_TEXT_CONTRAST on every background (or `towards`). */
function readable(from: Rgb, towards: Rgb, backgrounds: readonly Rgb[]): Rgb {
  for (let t = 0; t <= 1; t += STEP) {
    const candidate = mix(from, towards, t);
    if (minContrast(candidate, backgrounds) >= MIN_TEXT_CONTRAST) return candidate;
  }
  return towards;
}

/** The darker / lighter ink with the best contrast on the key colour (text on filled key buttons). */
function inkOn(key: Rgb, b: Rgb): Rgb {
  const dark = mix(b, BLACK, 0.7);
  return contrast(dark, key) >= contrast(WHITE, key) ? dark : WHITE;
}

/** Every token of a theme, derived from its four base colours (the base colours themselves are never altered). */
export function deriveTokens(palette: ThemePalette): ThemeTokens {
  const b = parseHex(palette.bg);
  const t = parseHex(palette.text);
  const k = parseHex(palette.key);
  const a = parseHex(palette.accent);
  const backgrounds = chromeBackgrounds(b, k);
  const toward = (x: number) => mix(b, k, x);
  const text3 = readable(mix(t, b, 0.42), t, backgrounds);
  const text2Raw = readable(mix(t, b, 0.2), t, backgrounds);
  // When both had to be pushed towards the text colour, keep the secondary text clearly above the tertiary one.
  const text2 = contrast(text2Raw, b) > contrast(text3, b) ? text2Raw : mix(text3, t, 0.4);
  return {
    '--bg-0': toHex(b), '--bg-1': toHex(toward(0.022)), '--bg-2': toHex(toward(0.05)), '--bg-3': toHex(toward(0.09)),
    '--surface': `rgba(${toChannels(toward(0.065))}, ${SURFACE_ALPHA})`,
    '--text': toHex(t),
    '--text-2': toHex(text2),
    '--text-3': toHex(text3),
    '--neon': toHex(k), '--neon-light': toHex(mix(k, WHITE, 0.45)), '--neon-2': toHex(a),
    '--neon-text': toHex(readable(k, WHITE, backgrounds)), '--on-neon': toHex(inkOn(k, b)),
    '--neon-rgb': toChannels(k), '--neon-light-rgb': toChannels(mix(k, WHITE, 0.45)), '--neon-2-rgb': toChannels(a),
    '--flash-rgb': toChannels(mix(k, WHITE, 0.3)), '--flash-2-rgb': toChannels(mix(k, WHITE, 0.42)),
    '--sparkle-rgb': toChannels(mix(k, WHITE, 0.62)), '--sparkle-2': toHex(mix(k, WHITE, 0.9)),
    '--bg-0-rgb': toChannels(b), '--bg-1-rgb': toChannels(toward(0.022)),
    '--deep-rgb': toChannels(mix(b, BLACK, 0.4)), '--well-rgb': toChannels(mix(b, BLACK, 0.25)), '--well-2-rgb': toChannels(mix(b, BLACK, 0.18)),
    '--raised-rgb': toChannels(toward(0.06)), '--raised-2-rgb': toChannels(toward(0.09)),
    '--raised-3-rgb': toChannels(toward(0.13)), '--raised-4-rgb': toChannels(toward(0.19)),
    '--tile-hi': toHex(mix(b, t, 0.3)), '--tile-lo': toHex(mix(b, t, 0.12)),
    '--tile-face-hi': toHex(mix(b, t, 0.15)), '--tile-face-lo': toHex(mix(b, t, 0.03)),
  };
}

/** The tokens of a theme: the original gold keeps its historical values, the others are derived. */
export const tokensFor = (theme: ThemeDef): ThemeTokens => (theme.id === DEFAULT_THEME_ID ? ORIGINAL_TOKENS : deriveTokens(theme.palette));

export interface ContrastReport {
  readonly text: number;
  readonly text2: number;
  readonly text3: number;
  readonly neonText: number;
  /** Ink on the filled key colour (buttons, tags). */
  readonly onNeon: number;
}

const rgbOf = (value: string): Rgb => parseHex(value);

/** Lowest contrast of each text token over the chrome backgrounds of the theme. */
export function contrastReport(theme: ThemeDef): ContrastReport {
  const tokens = tokensFor(theme);
  const b = rgbOf(tokens['--bg-0']);
  const backgrounds = chromeBackgrounds(b, rgbOf(tokens['--neon']));
  return {
    text: minContrast(rgbOf(tokens['--text']), backgrounds),
    text2: minContrast(rgbOf(tokens['--text-2']), backgrounds),
    text3: minContrast(rgbOf(tokens['--text-3']), backgrounds),
    neonText: minContrast(rgbOf(tokens['--neon-text']), backgrounds),
    onNeon: contrast(rgbOf(tokens['--on-neon']), rgbOf(tokens['--neon'])),
  };
}

export const ALL_THEME_TOKENS: readonly { readonly theme: ThemeDef; readonly tokens: ThemeTokens }[] = THEMES.map((theme) => ({ theme, tokens: tokensFor(theme) }));
