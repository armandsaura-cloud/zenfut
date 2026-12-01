/**
 * GET/PUT /api/sync: the user's own choices (LTM ratings, evolved cards, objectives done) kept in Workers KV so the PC app
 * and the phone web app can share them. Auth = a random sync code sent as `Authorization: Bearer <code>`; the KV key is
 * the SHA-256 of the code (the code itself is never stored). PUT merges per item by `updatedAt` (newest wins).
 */
import {
  MAX_BODY_BYTES, emptyDoc, mergeSyncDocs, normalizeSyncCode, parseSyncDoc, type SyncDoc,
} from '../../src/lib/sync/syncDoc';
import { readCapped } from './readCapped';

/** The part of a KV namespace this function uses. */
export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}
export interface SyncEnv { USERDATA?: KvLike }

/** Expiration (180 days) of recomputable data only (squads). The user sync document is written without it and never expires. */
export const KV_TTL_SECONDS = 15_552_000;
const KEY_PREFIX = 'u1:';
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

const reply = (status: number, body: unknown, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
const fail = (status: number, error: string, extra: Record<string, string> = {}): Response => reply(status, { error }, extra);

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The canonical code from `Authorization: Bearer <code>`, or null when missing, short or malformed. */
export function codeFromRequest(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  // Exact canonical form only: no lenient clean-up, so one account has exactly one spelling.
  return match && normalizeSyncCode(match[1]) === match[1] ? match[1] : null;
}

async function readStored(kv: KvLike, key: string): Promise<{ doc: SyncDoc; text: string | null }> {
  const text = await kv.get(key);
  if (text === null) return { doc: emptyDoc(), text };
  try {
    const parsed = parseSyncDoc(JSON.parse(text));
    if (parsed.ok) return { doc: parsed.doc, text };
  } catch {
    // fall through: unreadable stored data counts as empty (never thrown at the client)
  }
  return { doc: emptyDoc(), text };
}

async function readBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return { ok: false, response: fail(413, 'too_large') };
  const buffer = await readCapped(request, MAX_BODY_BYTES);
  if (buffer === null) return { ok: false, response: fail(413, 'too_large') };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)) as unknown };
  } catch {
    return { ok: false, response: fail(400, 'bad_json') };
  }
}

/** The whole endpoint, with the clock injectable for tests. */
export async function handleSync(request: Request, env: SyncEnv, now: number = Date.now()): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'PUT') return fail(405, 'method_not_allowed', { allow: 'GET, PUT' });
  const code = codeFromRequest(request);
  if (!code) return fail(401, 'unauthorized', { 'www-authenticate': 'Bearer' });
  const kv = env.USERDATA;
  if (!kv) return fail(500, 'kv_not_configured');
  try {
    const key = KEY_PREFIX + await sha256Hex(code);
    const stored = await readStored(kv, key);
    if (method === 'GET') return reply(200, stored.doc);

    const body = await readBody(request);
    if (!body.ok) return body.response;
    const parsed = parseSyncDoc(body.value, { now });
    if (!parsed.ok) return fail(400, parsed.reason);
    const merged = mergeSyncDocs(stored.doc, parsed.doc);
    const text = JSON.stringify(merged);
    const empty = Object.keys(merged.items).length === 0;
    if (text !== stored.text && !(empty && stored.text === null)) await kv.put(key, text); // no expirationTtl: the user's own data (ratings, evolutions, missing cards, objectives) must never expire. KV writes are scarce: skip when nothing changed
    return reply(200, merged);
  } catch (err) {
    console.error('sync failed:', err);
    return fail(500, 'server_error');
  }
}
