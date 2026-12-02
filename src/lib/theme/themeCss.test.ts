import { describe, expect, it } from 'vitest';
import { THEMES } from './palettes';
import { renderThemesCss } from './themeCss';
import { THEME_TOKENS } from './tokens';

describe('themes.css', () => {
  const css = renderThemesCss();

  it('is up to date with the palettes (regenerate with `npx vitest run src/lib/theme -u`)', async () => {
    await expect(css).toMatchFileSnapshot('../../styles/themes.css');
  });

  it('sets the original theme on :root and every theme on its [data-theme] selector', () => {
    expect(css).toContain(":root, [data-theme='original'] {");
    for (const theme of THEMES) expect(css).toContain(`[data-theme='${theme.id}'] {`);
  });

  it('declares every token once per theme and the composites on every themed element', () => {
    for (const name of THEME_TOKENS) {
      expect(css.match(new RegExp(`\\s${name}:`, 'g'))?.length, name).toBe(THEMES.length);
    }
    expect(css).toContain(':root, [data-theme] {');
    expect(css).toContain('--line: rgba(var(--neon-rgb), 0.14);');
  });

  it('never touches fonts', () => {
    expect(css).not.toMatch(/(^|\s)(--)?font[\w-]*\s*:/im);
  });
});
