import { BRAND } from '../brand';

/**
 * Checks for everything that comes from the game's server before it is fetched, used as a file name or logged.
 * The server is not trusted: a document id, an image name or a URL could try to leave the update folder or send the
 * app to another host.
 */
const FIRESTORE_HOST = 'firestore.googleapis.com';
/** Ids and file names taken from remote data: letters, digits, "_" and "-" only. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Placeholder the committed data files use for the CDN base (resolved with BRAND.cdnBase where it is read). */
export const CDN_PLACEHOLDER = '__CDN_BASE__';

export const isSafeId = (id: unknown): id is string => typeof id === 'string' && SAFE_ID.test(id);

/** The hosts the updater may talk to: the image CDN of this brand and Firestore. */
export const allowedHosts = (): string[] => [new URL(BRAND.cdnBase).hostname, FIRESTORE_HOST];

/** Throws unless `url` is plain https (no credentials, default port) on an allowed host. Returns the parsed URL. */
export function assertAllowedUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('dirección no válida');
  }
  if (parsed.protocol !== 'https:') throw new Error('solo se permiten direcciones https');
  if (parsed.username || parsed.password || parsed.port) throw new Error('dirección con datos de acceso o puerto');
  if (!allowedHosts().includes(parsed.hostname)) throw new Error('servidor no permitido');
  return parsed;
}

export function isAllowedUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    assertAllowedUrl(url);
    return true;
  } catch {
    return false;
  }
}

/** A URL stored in the data files: the `__CDN_BASE__` placeholder becomes the CDN base; anything else is unchanged. */
export const resolveCdnUrl = (url: string): string =>
  url.startsWith(`${CDN_PLACEHOLDER}/`) ? BRAND.cdnBase + url.slice(CDN_PLACEHOLDER.length) : url;

/** Remote text for a message or the log: control characters (newlines too) become spaces, and it is cut to `max`. */
export function cleanText(value: unknown, max = 120): string {
  const text = String(value ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

/** The form stored in the data files: a URL under the CDN base keeps only the part after it (see resolveCdnUrl). */
export const neutralCdnUrl = (url: string): string =>
  url.startsWith(`${BRAND.cdnBase}/`) ? CDN_PLACEHOLDER + url.slice(BRAND.cdnBase.length) : url;

/** Category stored for the game's own legends SBC groups (the real value is the brand's gameId, see sbcSections). */
export const LEGENDS_CATEGORY = 'legends';

/** `category` as stored in the data files: the brand's own value is written as the neutral LEGENDS_CATEGORY. */
export const neutralCategory = <T extends string | null>(category: T): T | typeof LEGENDS_CATEGORY =>
  (category === BRAND.gameId ? LEGENDS_CATEGORY : category);
