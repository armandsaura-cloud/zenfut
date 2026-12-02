/**
 * The tiny classic script that runs in <head> before the body is parsed (so before the first paint): it reads the saved
 * theme and sets html[data-theme], so a non-default theme never flashes the gold one first. It is a separate file
 * (theme-boot.js) because the CSP only allows scripts from 'self', never inline ones. Built by tools/themeBootPlugin.ts.
 */

/** localStorage key of the chosen theme (the app's storage prefix + ".theme"). */
export const themeStorageKey = (storagePrefix: string): string => `${storagePrefix}.theme`;

/** Source of theme-boot.js. Unknown or missing values leave the default (:root) theme; blocked storage is ignored. */
export function themeBootScript(storageKey: string, themeIds: readonly string[]): string {
  return [
    '(function () {',
    '  try {',
    `    var id = window.localStorage.getItem(${JSON.stringify(storageKey)});`,
    `    if (id && ${JSON.stringify(themeIds)}.indexOf(id) >= 0) document.documentElement.setAttribute('data-theme', id);`,
    '  } catch (e) { /* storage blocked: default theme */ }',
    '})();',
    '',
  ].join('\n');
}
