import { describe, expect, it } from 'vitest';
import { themeBootScript, themeStorageKey } from './bootScript';
import { THEME_IDS } from './palettes';
import { THEME_STORAGE_KEY, applyTheme, readThemePreference, saveThemePreference } from './themePreference';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

const blocked = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};

describe('theme preference', () => {
  it('reads the default theme when nothing, garbage or a blocked storage is there', () => {
    expect(readThemePreference(null)).toBe('original');
    expect(readThemePreference(memoryStorage())).toBe('original');
    expect(readThemePreference(memoryStorage({ [THEME_STORAGE_KEY]: '<script>' }))).toBe('original');
    expect(readThemePreference(blocked)).toBe('original');
  });

  it('saves a known theme and reads it back', () => {
    const storage = memoryStorage();
    expect(saveThemePreference(storage, 'deep-ocean')).toBe(true);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('deep-ocean');
    expect(readThemePreference(storage)).toBe('deep-ocean');
  });

  it('refuses unknown themes and reports a storage that cannot be written', () => {
    const storage = memoryStorage();
    expect(saveThemePreference(storage, 'nope')).toBe(false);
    expect(storage.data.size).toBe(0);
    expect(saveThemePreference(blocked, 'gold')).toBe(false);
    expect(saveThemePreference(null, 'gold')).toBe(false);
  });

  it('applies the theme on the root element and tints the theme-color meta', () => {
    const attrs: Record<string, string> = {};
    const meta: Record<string, string> = {};
    applyTheme('volcanic', {
      documentElement: { setAttribute: (n, v) => { attrs[n] = v; } },
      querySelector: () => ({ setAttribute: (n, v) => { meta[n] = v; } }),
    });
    expect(attrs['data-theme']).toBe('volcanic');
    expect(meta.content).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('applies the default theme for an unknown id and copes without a meta tag', () => {
    const attrs: Record<string, string> = {};
    applyTheme('nope', { documentElement: { setAttribute: (n, v) => { attrs[n] = v; } }, querySelector: () => null });
    expect(attrs['data-theme']).toBe('original');
  });
});

describe('theme boot script', () => {
  const run = (stored: string | null | Error) => {
    const attrs: Record<string, string> = {};
    const window = { localStorage: { getItem: () => { if (stored instanceof Error) throw stored; return stored; } } };
    const document = { documentElement: { setAttribute: (n: string, v: string) => { attrs[n] = v; } } };
    new Function('window', 'document', themeBootScript(themeStorageKey('app'), THEME_IDS))(window, document);
    return attrs['data-theme'];
  };

  it('uses the same key as the app', () => {
    expect(THEME_STORAGE_KEY.endsWith('.theme')).toBe(true);
    expect(themeStorageKey('x')).toBe('x.theme');
  });

  it('sets a saved known theme before the app starts', () => {
    expect(run('peacock')).toBe('peacock');
  });

  it('leaves the default theme for nothing saved, unknown values or a blocked storage', () => {
    expect(run(null)).toBeUndefined();
    expect(run('evil" onload="x')).toBeUndefined();
    expect(run(new Error('blocked'))).toBeUndefined();
  });
});
