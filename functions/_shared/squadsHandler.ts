/**
 * GET/PUT /api/squads: the Fatal squads (personal + Best) the PC computed, kept in Workers KV so the phone can show them
 * without the PC being on. Same auth as /api/sync (the secret sync code as `Authorization: Bearer <code>`); the KV key is
 * the SHA-256 of the code under another prefix, so this document never counts against the small sync document's limit.
 * PUT carries one or both parts; the server validates the shape and the size, stamps the time with ITS clock and keeps
 * per part what mergeSquadsPart decides (a partial file never replaces a complete one of the same key).
 */
import {
  MAX_SQUADS_BODY_BYTES, SQUADS_FRESH_MS, emptySquadsDoc, mergeSquadsDocs, parseSquadsDoc, stampPart, SQUADS_PARTS, type SquadsDoc,
} from '../../src/lib/squads/squadsDoc';
import { KV_TTL_SECONDS, codeFromRequest, type KvLike } from './syncHandler';
import { readCapped } from './readCapped';

export interface SquadsEnv { USERDATA?: KvLike }

const KEY_PREFIX = 's1:';
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

const reply = (status: number, body: unknown, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
const fail = (status: number, error: string, extra: Record<string, string> = {}): Response => reply(status, { error }, extra);

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function readStored(kv: KvLike, key: string): Promise<SquadsDoc> {
  const text = await kv.get(key);
  if (text === null) return emptySquadsDoc();
  try {
    const parsed = parseSquadsDoc(JSON.parse(text));
    if (parsed.ok) return parsed.doc;
  } catch {
    // unreadable stored data counts as empty (never thrown at the client)
  }
  return emptySquadsDoc();
}

async function readBody(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_SQUADS_BODY_BYTES) return { ok: false, response: fail(413, 'too_large') };
  const buffer = await readCapped(request, MAX_SQUADS_BODY_BYTES);
  if (buffer === null) return { ok: false, response: fail(413, 'too_large') };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)) as unknown };
  } catch {
    return { ok: false, response: fail(400, 'bad_json') };
  }
}

/** A "computing" part is refreshed in KV at least this often, so the phone keeps seeing it as fresh (see isFresh). */
const HEARTBEAT_REFRESH_MS = SQUADS_FRESH_MS / 3;

/**
 * True when writing `next` over `stored` would change nothing a client can see: same document apart from the server
 * timestamps. A part that is still being computed is rewritten anyway when its stored time is getting old, because
 * that time is what keeps it "fresh" for the phone.
 */
export function isRedundantWrite(stored: SquadsDoc, next: SquadsDoc, now: number): boolean {
  for (const name of SQUADS_PARTS) {
    const a = stored[name];
    const b = next[name];
    if (!a || !b) {
      if (a !== b) return false;
      continue;
    }
    if (JSON.stringify({ ...a, updatedAt: 0 }) !== JSON.stringify({ ...b, updatedAt: 0 })) return false;
    if (b.computing && now - a.updatedAt > HEARTBEAT_REFRESH_MS) return false;
  }
  return true;
}

/** The incoming document with every part stamped with the server clock. */
function stamped(doc: SquadsDoc, now: number): SquadsDoc {
  const out: SquadsDoc = { version: doc.version };
  for (const name of SQUADS_PARTS) {
    const part = doc[name];
    if (part) out[name] = stampPart(part, now);
  }
  return out;
}

/** The whole endpoint, with the clock injectable for tests. */
export async function handleSquads(request: Request, env: SquadsEnv, now: number = Date.now()): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'PUT') return fail(405, 'method_not_allowed', { allow: 'GET, PUT' });
  const code = codeFromRequest(request);
  if (!code) return fail(401, 'unauthorized', { 'www-authenticate': 'Bearer' });
  const kv = env.USERDATA;
  if (!kv) return fail(500, 'kv_not_configured');
  try {
    const key = KEY_PREFIX + await sha256Hex(code);
    const stored = await readStored(kv, key);
    if (method === 'GET') return reply(200, stored);

    const body = await readBody(request);
    if (!body.ok) return body.response;
    const parsed = parseSquadsDoc(body.value, { requirePart: true });
    if (!parsed.ok) return fail(400, parsed.reason);
    const merged = mergeSquadsDocs(stored, stamped(parsed.doc, now));
    if (!isRedundantWrite(stored, merged, now)) await kv.put(key, JSON.stringify(merged), { expirationTtl: KV_TTL_SECONDS });
    return reply(200, merged);
  } catch (err) {
    console.error('squads failed:', err);
    return fail(500, 'server_error');
  }
}
