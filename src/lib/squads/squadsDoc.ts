/**
 * The "squads in the cloud" document (GET/PUT /api/squads, functions/api/squads.ts): the PC computes the Fatal squads
 * (the user's own personal ones and the "Best" ones) and uploads them, the phone downloads them, so the phone never has
 * to wait for the PC to be on. Kept apart from the small sync document (syncDoc.ts) so that one keeps its 256 KB limit.
 * Pure and dependency-free: the browser, the Electron renderer and the Cloudflare Function share this file, so the server
 * and the clients can never disagree about the shape, the merge rule or what "fresh" means.
 */

export const SQUADS_VERSION = 1;
export type SquadsPartName = 'personal' | 'best';
export const SQUADS_PARTS: readonly SquadsPartName[] = ['personal', 'best'];

/** Largest request body the server accepts. Measured: the real Best file is ~12 KB, a personal one ~5 KB; this leaves ~40x room. */
export const MAX_SQUADS_BODY_BYTES = 512 * 1024;
/** A part is "being computed right now" only while its last upload is at most this old (the PC may have been switched off). */
export const SQUADS_FRESH_MS = 30 * 60 * 1000;
const MAX_KEY_LENGTH = 200;
const MAX_PLANTILLAS = 20;
const MAX_IDS = 30;
const MAX_CUSTOM = 30;

/** A squads file of one key as the PC stores it: one slot per plantilla, null = not done yet (a partial file). */
export interface SquadsFile {
  version: number;
  bestVersion?: number;
  key: string;
  caps?: { sim: number[]; myclub: number[] };
  sim: unknown[];
  myclub: unknown[];
}
export interface SquadsPart {
  key: string;
  /** The squads done so far (null slots = not done), or null when nothing is done yet. */
  file: SquadsFile | null;
  /** Server clock (ms) of the last accepted upload: the server stamps it, whatever the PC sent. */
  updatedAt: number;
  /** The PC was still computing at that upload. */
  computing: boolean;
}
export interface SquadsDoc { version: 1; personal?: SquadsPart; best?: SquadsPart }

export const emptySquadsDoc = (): SquadsDoc => ({ version: SQUADS_VERSION });

const isPlainObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const hasOnlyKeys = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const isShortString = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

const ENTRY_KEYS = ['formation', 'ids', 'rating', 'chemistry', 'stats', 'formationsTried', 'message', 'custom'] as const;

const isStats = (x: unknown): boolean =>
  x === null || (isPlainObject(x) && Object.keys(x).length <= 12 && Object.values(x).every(isFiniteNumber));

const isCustomCard = (c: unknown): boolean =>
  isPlainObject(c) && hasOnlyKeys(c, ['card', 'tag']) && isPlainObject(c.card) && typeof c.card.id === 'string'
  && isPlainObject(c.tag) && typeof c.tag.kind === 'string';

/** One squad: card ids + formation name (+ the whole cards of a Best squad that are not plain game cards). */
export function isSquadEntry(x: unknown): boolean {
  if (!isPlainObject(x) || !hasOnlyKeys(x, ENTRY_KEYS)) return false;
  if (x.formation !== null && !isShortString(x.formation, 80)) return false;
  if (!Array.isArray(x.ids) || x.ids.length > MAX_IDS || !x.ids.every((id) => isShortString(id, 64))) return false;
  if (!isFiniteNumber(x.rating) || !isFiniteNumber(x.chemistry) || !isFiniteNumber(x.formationsTried)) return false;
  if (!isStats(x.stats ?? null) || (x.message !== null && x.message !== undefined && !isShortString(x.message, 500))) return false;
  return x.custom === undefined || (Array.isArray(x.custom) && x.custom.length <= MAX_CUSTOM && x.custom.every(isCustomCard));
}

const isSlots = (x: unknown): x is unknown[] =>
  Array.isArray(x) && x.length > 0 && x.length <= MAX_PLANTILLAS && x.every((e) => e === null || isSquadEntry(e));
const isCaps = (x: unknown): boolean => Array.isArray(x) && x.length <= MAX_PLANTILLAS && x.every(isFiniteNumber);

/** True when `x` has the shape of a (complete or partial) squads file; the contents are re-validated by the squads readers. */
export function isSquadsFile(x: unknown): x is SquadsFile {
  if (!isPlainObject(x) || !hasOnlyKeys(x, ['version', 'bestVersion', 'key', 'caps', 'sim', 'myclub'])) return false;
  if (!Number.isInteger(x.version) || !isShortString(x.key, MAX_KEY_LENGTH)) return false;
  if (x.bestVersion !== undefined && !Number.isInteger(x.bestVersion)) return false;
  if (x.caps !== undefined && !(isPlainObject(x.caps) && hasOnlyKeys(x.caps, ['sim', 'myclub']) && isCaps(x.caps.sim) && isCaps(x.caps.myclub))) return false;
  return isSlots(x.sim) && isSlots(x.myclub);
}

/** How many plantillas of a file are done (non-null slots). */
export const doneCount = (file: SquadsFile | null): number =>
  file ? file.sim.filter((e) => e !== null).length + file.myclub.filter((e) => e !== null).length : 0;

/** The total number of plantilla slots of a file. */
export const slotCount = (file: SquadsFile): number => file.sim.length + file.myclub.length;

/** True when every plantilla of the file is done. */
export const isCompleteFile = (file: SquadsFile | null): boolean => file !== null && doneCount(file) === slotCount(file);

export type PartResult = { ok: true; part: SquadsPart } | { ok: false; reason: string };

/** Strict validation of one part (unknown field, wrong type, key mismatch → refused, never silently dropped). */
export function parseSquadsPart(raw: unknown, name: string): PartResult {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['key', 'file', 'updatedAt', 'computing'])) return { ok: false, reason: `bad_part:${name}` };
  if (!isShortString(raw.key, MAX_KEY_LENGTH)) return { ok: false, reason: `bad_key:${name}` };
  const at = raw.updatedAt;
  if (!Number.isInteger(at) || (at as number) < 0 || (at as number) > Number.MAX_SAFE_INTEGER) return { ok: false, reason: `bad_timestamp:${name}` };
  if (typeof raw.computing !== 'boolean') return { ok: false, reason: `bad_computing:${name}` };
  if (raw.file !== null && !isSquadsFile(raw.file)) return { ok: false, reason: `bad_file:${name}` };
  if (raw.file !== null && raw.file.key !== raw.key) return { ok: false, reason: `key_mismatch:${name}` };
  return { ok: true, part: { key: raw.key, file: raw.file, updatedAt: at as number, computing: raw.computing } };
}

export type SquadsParseResult = { ok: true; doc: SquadsDoc } | { ok: false; reason: string };

/** Strict validation of a whole document (a PUT carries at least one part, a stored document may carry none). */
export function parseSquadsDoc(raw: unknown, { requirePart = false }: { requirePart?: boolean } = {}): SquadsParseResult {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, ['version', ...SQUADS_PARTS])) return { ok: false, reason: 'bad_document' };
  if (raw.version !== SQUADS_VERSION) return { ok: false, reason: 'bad_version' };
  const doc: SquadsDoc = { version: SQUADS_VERSION };
  for (const name of SQUADS_PARTS) {
    if (raw[name] === undefined) continue;
    const result = parseSquadsPart(raw[name], name);
    if (!result.ok) return result;
    doc[name] = result.part;
  }
  return requirePart && !SQUADS_PARTS.some((n) => doc[n]) ? { ok: false, reason: 'empty_document' } : { ok: true, doc };
}

/**
 * Which part the server keeps. Same key: a complete file is never replaced by a partial one (even a newer one), a file with
 * more plantillas done beats one with fewer, and on a tie the newer upload wins (a heartbeat refreshes `computing` and the
 * time). Another key = other data on the PC: the newer upload wins. Pure: the server stamps `updatedAt` before calling it.
 */
export function mergeSquadsPart(stored: SquadsPart | undefined, incoming: SquadsPart): SquadsPart {
  if (!stored || stored.key !== incoming.key) return !stored || incoming.updatedAt >= stored.updatedAt ? incoming : stored;
  const storedComplete = isCompleteFile(stored.file);
  const incomingComplete = isCompleteFile(incoming.file);
  if (storedComplete !== incomingComplete) return incomingComplete ? incoming : stored;
  const diff = doneCount(incoming.file) - doneCount(stored.file);
  if (diff !== 0 && !storedComplete) return diff > 0 ? incoming : stored;
  return incoming.updatedAt > stored.updatedAt ? incoming : stored;
}

/** The stored document with the incoming parts merged in (a new object). */
export function mergeSquadsDocs(stored: SquadsDoc, incoming: SquadsDoc): SquadsDoc {
  const doc: SquadsDoc = { version: SQUADS_VERSION };
  for (const name of SQUADS_PARTS) {
    const winner = incoming[name] ? mergeSquadsPart(stored[name], incoming[name]) : stored[name];
    if (winner) doc[name] = winner;
  }
  return doc;
}

/** The part with the server clock as its time (what the server stores). */
export const stampPart = (part: SquadsPart, now: number): SquadsPart => ({ ...part, updatedAt: now });

/* ---- what a client does with a downloaded part ------------------------------------------------------------------- */

/** True while the part says the PC is still computing it AND that was said recently (otherwise the PC is probably off). */
export const isFresh = (part: SquadsPart, now: number): boolean => part.computing && now - part.updatedAt <= SQUADS_FRESH_MS;

export type CloudChoice =
  | { kind: 'none' }
  | { kind: 'complete'; file: SquadsFile }
  | { kind: 'partial'; file: SquadsFile | null; done: number; fresh: boolean };

/** What the cloud offers for the squads of `key`: nothing (other data or nothing yet), the complete file, or work in progress. */
export function chooseCloudPart(part: SquadsPart | undefined, key: string, now: number): CloudChoice {
  if (!part || part.key !== key) return { kind: 'none' };
  if (part.file && isCompleteFile(part.file)) return { kind: 'complete', file: part.file };
  const done = doneCount(part.file);
  const fresh = isFresh(part, now);
  return done === 0 && !fresh ? { kind: 'none' } : { kind: 'partial', file: part.file, done, fresh };
}

/** Two partial files of the same key joined slot by slot (`first` wins when both have a plantilla). Null when there is none. */
export function mergeSlotFiles<F extends { sim: unknown[]; myclub: unknown[] }>(first: F | null, second: F | null): F | null {
  if (!first || !second) return first ?? second;
  const join = (a: unknown[], b: unknown[]) => (a.length === b.length ? a.map((e, i) => e ?? b[i]) : a);
  return { ...first, sim: join(first.sim, second.sim), myclub: join(first.myclub, second.myclub) };
}
