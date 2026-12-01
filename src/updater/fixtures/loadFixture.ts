import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BRAND } from '../../brand';

/**
 * Reads a captured server document. The fixtures keep neutral placeholders instead of the real hosts; they are
 * swapped for the values of the active brand so the tests behave the same with any brand.
 */
export function loadFixtureText(name: string): string {
  const cdnOrigin = new URL(BRAND.cdnBase).origin;
  return readFileSync(resolve(__dirname, name), 'utf-8')
    .split('__CDN_BASE__').join(BRAND.cdnBase)
    .split('__CDN_ORIGIN__').join(cdnOrigin)
    .split('__FIRESTORE_PROJECT__').join(BRAND.firestoreProject);
}

export const loadFixture = <T = unknown>(name: string): T => JSON.parse(loadFixtureText(name)) as T;

/** Hosts of the bundled data's image URLs (any CDN host serving season 27) → the active brand's CDN. */
const BUNDLED_CDN = /https:\/\/[^"\s/]+\.b-cdn\.net\/27/g;

/** Reads a bundled data file as text with its CDN URLs rewritten to the active brand's, so comparisons with fixtures hold. */
export const readBundledText = (dataDir: string, name: string): string => readFileSync(resolve(dataDir, name), 'utf-8').replace(BUNDLED_CDN, BRAND.cdnBase);
/** Same, parsed. */
export function readBundledJson<T = unknown>(dataDir: string, name: string): T {
  return JSON.parse(readBundledText(dataDir, name)) as T;
}
