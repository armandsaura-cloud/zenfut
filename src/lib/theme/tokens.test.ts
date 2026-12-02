import { describe, expect, it } from 'vitest';
import { contrast, mix, parseHex, toHex } from './color';
import { DEFAULT_THEME_ID, THEMES, THEME_IDS, isThemeId, themeById } from './palettes';
import { MIN_TEXT_CONTRAST, ORIGINAL_TOKENS, THEME_TOKENS, contrastReport, deriveTokens, tokensFor } from './tokens';

describe('colour helpers', () => {
  it('parses and formats hex colours', () => {
    expect(parseHex('#E3B04B')).toEqual([227, 176, 75]);
    expect(toHex([227, 176, 75])).toBe('#e3b04b');
    expect(() => parseHex('e3b04b')).toThrow();
  });

  it('mixes and measures contrast like WCAG', () => {
    expect(mix([0, 0, 0], [255, 255, 255], 0.5)).toEqual([128, 128, 128]);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast([10, 10, 10], [10, 10, 10])).toBeCloseTo(1, 5);
  });
});

describe('theme list', () => {
  it('has the original gold plus the 14 palettes, with unique ids, the original first and as default', () => {
    expect(THEMES).toHaveLength(15);
    expect(new Set(THEME_IDS).size).toBe(15);
    expect(THEMES[0].id).toBe(DEFAULT_THEME_ID);
    for (const id of THEME_IDS) expect(id).toMatch(/^[a-z][a-z-]{1,30}$/);
  });

  it('validates ids and falls back to the default theme', () => {
    expect(isThemeId('volcanic')).toBe(true);
    expect(isThemeId('nope')).toBe(false);
    expect(isThemeId(3)).toBe(false);
    expect(themeById('nope').id).toBe(DEFAULT_THEME_ID);
  });
});

describe('theme tokens', () => {
  it('keeps the original theme value for value (it must look exactly as before themes)', () => {
    expect(tokensFor(themeById(DEFAULT_THEME_ID))).toBe(ORIGINAL_TOKENS);
    expect(ORIGINAL_TOKENS['--neon']).toBe('#e3b04b');
    expect(ORIGINAL_TOKENS['--bg-0']).toBe('#050403');
  });

  it('defines every token for every theme', () => {
    for (const theme of THEMES) {
      const tokens = tokensFor(theme);
      for (const name of THEME_TOKENS) expect(tokens[name], `${theme.id} ${name}`).toMatch(/\S/);
    }
  });

  it('never alters the four base colours of a palette', () => {
    for (const theme of THEMES.slice(1)) {
      const tokens = deriveTokens(theme.palette);
      expect(tokens['--bg-0']).toBe(theme.palette.bg.toLowerCase());
      expect(tokens['--text']).toBe(theme.palette.text.toLowerCase());
      expect(tokens['--neon']).toBe(theme.palette.key.toLowerCase());
      expect(tokens['--neon-2']).toBe(theme.palette.accent.toLowerCase());
    }
  });

  it.each(THEMES.map((t) => [t.id, t] as const))('%s keeps every chrome text readable (WCAG AA 4.5:1)', (_id, theme) => {
    const report = contrastReport(theme);
    expect(report.text).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(report.text2).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(report.text3).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(report.neonText).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    expect(report.onNeon).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('keeps the text steps in order: text-2 between text and text-3', () => {
    for (const theme of THEMES) {
      const tokens = tokensFor(theme);
      const bg = parseHex(tokens['--bg-0']);
      const c = (name: '--text' | '--text-2' | '--text-3') => contrast(parseHex(tokens[name]), bg);
      expect(c('--text'), theme.id).toBeGreaterThanOrEqual(c('--text-2'));
      expect(c('--text-2'), theme.id).toBeGreaterThanOrEqual(c('--text-3'));
    }
  });
});
