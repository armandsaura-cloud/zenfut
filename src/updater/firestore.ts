/**
 * Documents of the game's server (Firestore REST API, read-only), decoded to plain JSON.
 * Only season 27 documents ("27_<n>") are used: the game keeps season 26 in the same collections.
 */
export const SEASON = 27;

export type FsValue = Record<string, unknown>;
export interface FsDocument {
  name: string;
  fields?: Record<string, FsValue>;
  updateTime?: string;
}

/** Keys that must never be copied from remote data into an object (prototype pollution). */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

function decodeFields(fields: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (fields && typeof fields === 'object') {
    for (const [k, v] of Object.entries(fields as Record<string, FsValue>)) {
      if (!FORBIDDEN_KEYS.has(k)) out[k] = decodeValue(v);
    }
  }
  return out;
}

export function decodeValue(v: FsValue): unknown {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('referenceValue' in v) return v.referenceValue;
  if ('mapValue' in v) return decodeFields((v.mapValue as { fields?: unknown } | null)?.fields);
  if ('arrayValue' in v) return ((v.arrayValue as { values?: FsValue[] } | null)?.values ?? []).map(decodeValue);
  return null;
}

export const decodeDoc = (doc: FsDocument): Record<string, unknown> => decodeFields(doc.fields);

/** "projects/…/documents/sbcGroups/27_14" → "27_14". */
export const docId = (doc: FsDocument): string => doc.name.slice(doc.name.lastIndexOf('/') + 1);

/** "27_14" → 14; anything that is not a season 27 document → null. */
export function seasonNumber(id: string): number | null {
  const m = /^(\d+)_(\d+)$/.exec(id);
  return m && Number(m[1]) === SEASON ? Number(m[2]) : null;
}

export const isSeasonDoc = (doc: FsDocument): boolean => seasonNumber(docId(doc)) !== null;
