import { BRAND } from '../../brand';
/**
 * The document the cloud sync moves between the PC, the phone and the server (functions/api/sync.ts), plus the rules that
 * decide which side wins. Pure and dependency-free: the browser, the Electron renderer and the Cloudflare Function all
 * import this same file, so the server and the clients can never disagree about the shape or the merge.
 */

export type SyncKey = 'ltmRatings' | 'evoChoices' | 'objectivesDone' | 'missingCards';
export const SYNC_KEYS: readonly SyncKey[] = ['ltmRatings', 'evoChoices', 'objectivesDone', 'missingCards'];

/** One synced choice: its value and when the user last changed it (ms since the epoch; 0 = never stamped). */
export interface SyncItem { value: unknown; updatedAt: number }
export type SyncItems = Partial<Record<SyncKey, SyncItem>>;
export interface SyncDoc { version: 1; items: SyncItems }

export const SYNC_VERSION = 1;
/** Largest request body the server accepts (room for ~12000 missing-card ids at ~13 bytes each, plus the other values). */
export const MAX_BODY_BYTES = 256 * 1024;
/** Most card ids the user can mark as missing (the game has ~20k cards; a few thousand is already a very empty club). */
export const MAX_MISSING_CARDS = 12_000;
/** A timestamp this far ahead of the server clock is refused (a wrong clock would win every conflict). */
export const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5000;

export const emptyDoc = (): SyncDoc => ({ version: SYNC_VERSION, items: {} });

const isPlainObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const hasOnlyKeys = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));

/** Outer shape of each value (the features re-validate the contents with their own parsers when they apply it). */
const VALUE_CHECKS: Readonly<Record<SyncKey, (x: unknown) => boolean>> = {
  ltmRatings: (x) => isPlainObject(x) && Object.keys(x).length <= MAX_ENTRIES && Object.values(x).every(isFiniteNumber),
  evoChoices: (x) => Array.isArray(x) && x.length <= MAX_ENTRIES
    && x.every((c) => isPlainObject(c) && isFiniteNumber(c.evoId) && typeof c.cardId === 'string' && c.cardId.length > 0 && (c.evo === undefined || isPlainObject(c.evo))),
  objectivesDone: (x) => isPlainObject(x) && Object.keys(x).length <= MAX_ENTRIES
    && Object.values(x).every((ids) => Array.isArray(ids) && ids.length <= MAX_ENTRIES && ids.every((id) => Number.isInteger(id))),
  missingCards: (x) => Array.isArray(x) && x.length <= MAX_MISSING_CARDS && x.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 64),
};

export const isValidSyncValue = (key: SyncKey, value: unknown): boolean => VALUE_CHECKS[key](value);
export const isSyncKey = (key: string): key is SyncKey => (SYNC_KEYS as readonly string[]).includes(key);

export interface ParseOptions {
  /** Server clock (ms): timestamps ahead of it by more than MAX_CLOCK_SKEW_MS are refused. Omit to skip that check. */
  now?: number;
  /**
   * Reading what the server sent (clients only): unknown top-level fields, unknown item keys and unknown fields inside an
   * item are IGNORED, so an older client keeps working when a newer one has stored something it does not know. The
   * server itself stays strict (default) when it validates what a device sends.
   */
  lenient?: boolean;
}
export type ParseResult = { ok: true; doc: SyncDoc } | { ok: false; reason: string };

/** Strict validation: any unknown field, wrong type or out-of-range timestamp is refused (never silently dropped). */
export function parseSyncDoc(raw: unknown, { now, lenient = false }: ParseOptions = {}): ParseResult {
  if (!isPlainObject(raw) || (!lenient && !hasOnlyKeys(raw, ['version', 'items']))) return { ok: false, reason: 'bad_document' };
  if (raw.version !== SYNC_VERSION) return { ok: false, reason: 'bad_version' };
  if (!isPlainObject(raw.items)) return { ok: false, reason: 'bad_items' };
  const items: SyncItems = {};
  for (const [key, item] of Object.entries(raw.items)) {
    if (!isSyncKey(key)) {
      if (lenient) continue;
      return { ok: false, reason: `unknown_item:${key}` };
    }
    if (!isPlainObject(item) || (!lenient && !hasOnlyKeys(item, ['value', 'updatedAt'])) || !('value' in item)) return { ok: false, reason: `bad_item:${key}` };
    const at = item.updatedAt;
    if (!isFiniteNumber(at) || !Number.isInteger(at) || at < 0 || at > Number.MAX_SAFE_INTEGER) return { ok: false, reason: `bad_timestamp:${key}` };
    if (now !== undefined && at > now + MAX_CLOCK_SKEW_MS) return { ok: false, reason: `future_timestamp:${key}` };
    if (!isValidSyncValue(key, item.value)) return { ok: false, reason: `bad_value:${key}` };
    items[key] = { value: item.value, updatedAt: at };
  }
  return { ok: true, doc: { version: SYNC_VERSION, items } };
}

/**
 * Per item, `incoming` replaces `base` only when it is STRICTLY newer (or when `base` lacks it): on a tie the base wins.
 * The server uses base = what is stored, incoming = what a device sends, so the stored copy is the tie-breaker.
 */
export function mergeSyncDocs(base: SyncDoc, incoming: SyncDoc): SyncDoc {
  const items: SyncItems = {};
  for (const key of SYNC_KEYS) {
    const a = base.items[key];
    const b = incoming.items[key];
    const winner = a && b ? (b.updatedAt > a.updatedAt ? b : a) : (a ?? b);
    if (winner) items[key] = winner;
  }
  return { version: SYNC_VERSION, items };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface Reconciliation {
  /** Items whose remote copy wins: the device must adopt them. */
  pull: SyncItems;
  /** Items whose local copy wins (or the server lacks): the device must send them. */
  push: SyncItems;
}

/**
 * What a device must do after reading the server's copy. Newer `updatedAt` wins per item; an item only one side has is
 * taken by the other side; local values without a stamp (0) are older than any stamped remote value. On an exact tie the
 * server's copy wins (it is what the other devices see), so every device converges on it.
 */
export function reconcile(local: SyncItems, remote: SyncItems): Reconciliation {
  const pull: SyncItems = {};
  const push: SyncItems = {};
  for (const key of SYNC_KEYS) {
    const l = local[key];
    const r = remote[key];
    if (r && (!l || r.updatedAt > l.updatedAt || (r.updatedAt === l.updatedAt && !sameJson(r.value, l.value)))) pull[key] = r;
    else if (l && (!r || l.updatedAt > r.updatedAt)) push[key] = l;
  }
  return { pull, push };
}

export const hasItems = (items: SyncItems): boolean => SYNC_KEYS.some((k) => items[k] !== undefined);

/* ---- sync code ---------------------------------------------------------------------------------------------------- */

const CODE_RE = /^[A-Z2-7]{26}$/;
export const SYNC_CODE_LENGTH = 26;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 128 random bits (crypto.getRandomValues) as 26 base32 characters; the last one carries only 3 bits. */
export function generateSyncCode(random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of random(new Uint8Array(16))) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Cleans what a person typed or pasted ("abcd-efgh …", spaces, dashes, lower case) into the canonical code, or null. */
export function normalizeSyncCode(text: string): string | null {
  const code = text.replace(/[\s-]+/g, '').toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

/** "ABCDE-FGHIJ-KLMNO-PQRST-UVWXY-Z" style grouping for display (the first groups have 5 characters). */
export const formatSyncCode = (code: string): string => (code.match(/.{1,5}/g) ?? []).join('-');

/** The public address of the web app (no code): what can be shared with anyone. */
export const WEB_APP_URL = BRAND.siteUrl;

/** The link the QR code carries: opening it on the phone stores the code (the fragment is never sent to a server). */
export const syncLink = (origin: string, code: string): string => `${origin.replace(/\/+$/, '')}/#sync=${code}`;

/** The code in a `#sync=<code>` fragment, or null. */
export function codeFromHash(hash: string): string | null {
  const match = /^#?sync=([^&]+)/.exec(hash);
  return match ? normalizeSyncCode(decodeURIComponent(match[1])) : null;
}
