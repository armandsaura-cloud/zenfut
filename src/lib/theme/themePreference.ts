import { BRAND } from '../../brand';
import { readStored, writeStoredText, type StorageLike } from '../storage/browserStorage';
import { themeStorageKey } from './bootScript';
import { DEFAULT_THEME_ID, isThemeId, themeById } from './palettes';
import { tokensFor } from './tokens';

/**
 * The chosen theme is a device preference kept in localStorage (not in the synced user data): it must be readable
 * synchronously before the first paint (theme-boot.js, see bootScript.ts, reads this same key), and the deployed sync
 * server refuses any item it does not know, so adding it to the sync document would need a server release first.
 */
export const THEME_STORAGE_KEY = themeStorageKey(BRAND.storagePrefix);

/** The saved theme id, or the default one when nothing valid is saved (or the storage is blocked). */
export function readThemePreference(storage: Pick<Storage, 'getItem'> | null): string {
  return readStored(storage, THEME_STORAGE_KEY, (raw) => (isThemeId(raw) ? raw : DEFAULT_THEME_ID), DEFAULT_THEME_ID);
}

/** Saves the theme id. False when it is not a known theme or nothing could be saved. */
export function saveThemePreference(storage: StorageLike | null, id: string): boolean {
  if (!isThemeId(id)) return false;
  return writeStoredText(storage, THEME_STORAGE_KEY, id);
}

/** What applyTheme touches: the root element and (optionally) the theme-color meta tag. */
export interface ThemeTarget {
  readonly documentElement: { setAttribute(name: string, value: string): void };
  querySelector(selector: string): { setAttribute(name: string, value: string): void } | null;
}

/** Shows `id` on the whole app (html data-theme) and tints the browser / PWA bar with the theme's dark tone. */
export function applyTheme(id: string, target: ThemeTarget = document): void {
  const theme = themeById(id);
  target.documentElement.setAttribute('data-theme', theme.id);
  target.querySelector('meta[name="theme-color"]')?.setAttribute('content', tokensFor(theme)['--bg-1']);
}
