import { DEFAULT_THEME_ID } from './palettes';
import { ALL_THEME_TOKENS, THEME_TOKENS, type ThemeTokens } from './tokens';

/**
 * Text of src/styles/themes.css. The file is generated: a test compares it with this output, and
 * `npx vitest run src/lib/theme -u` rewrites it after a palette or a derivation rule changes.
 *
 * The [data-theme] selectors (not only :root) let any element carry a theme of its own: the Apariencia previews put
 * data-theme on a small mock-up so it shows another theme without touching the rest of the app.
 */

/**
 * Tokens built from other tokens. They are declared again on every themed element because a custom property that
 * references another one is resolved where it is declared (on :root alone, a preview would inherit the root's glow).
 */
const COMPOSITES: readonly (readonly [string, string])[] = [
  ['--line', 'rgba(var(--neon-rgb), 0.14)'],
  ['--line-strong', 'rgba(var(--neon-rgb), 0.45)'],
  ['--neon-soft', 'rgba(var(--neon-rgb), 0.12)'],
  ['--glow', '0 0 0 1px rgba(var(--neon-rgb), 0.35), 0 0 22px rgba(var(--neon-rgb), 0.2)'],
  ['--glow-strong', '0 0 0 1px rgba(var(--neon-light-rgb), 0.6), 0 0 28px rgba(var(--neon-rgb), 0.4)'],
];

const block = (selector: string, entries: readonly (readonly [string, string])[]): string =>
  `${selector} {\n${entries.map(([name, value]) => `  ${name}: ${value};`).join('\n')}\n}\n`;

const tokenEntries = (tokens: ThemeTokens): [string, string][] => THEME_TOKENS.map((name) => [name, tokens[name]]);

export function renderThemesCss(): string {
  const header = '/* GENERATED from src/lib/theme (palettes.ts, tokens.ts, themeCss.ts): do not edit by hand.\n'
    + '   Regenerate with `npx vitest run src/lib/theme -u`. Only app chrome colours live here (no fonts, cards or stats). */\n';
  const themes = ALL_THEME_TOKENS.map(({ theme, tokens }) => {
    const selector = theme.id === DEFAULT_THEME_ID ? `:root, [data-theme='${theme.id}']` : `[data-theme='${theme.id}']`;
    return `/* ${theme.name}: ${theme.mood} */\n${block(selector, tokenEntries(tokens))}`;
  });
  return [header, block(':root, [data-theme]', COMPOSITES), ...themes].join('\n');
}
