import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSyncCode } from './syncDoc';
import { desktopTransport, webTransport } from './syncRuntime';
import { SyncError } from './cloudSync';
import { applyRemoteUserValue, currentUserValue, initUserData, saveUserValue, setLocalChangeObserver, setUserValueStamp, subscribeUserValue, userValueStamp } from '../storage/userData';
import { BRAND } from '../../brand';

const SITE = BRAND.siteUrl.replace(/\/+$/, '');

interface Store {
  load(): Record<string, unknown>;
  update(partial: unknown): string[];
  flush(): boolean;
  getSyncCode(): string | null;
  get(): Record<string, unknown>;
  file: string;
}
interface Client { get(): Promise<Record<string, unknown>>; put(doc: unknown): Promise<Record<string, unknown>> }
const nodeRequire = createRequire(import.meta.url);
const { createUserDataStore } = nodeRequire('../../../electron/userDataStore.cjs') as { createUserDataStore(o: Record<string, unknown>): Store };
const { createCloudSyncClient } = nodeRequire('../../../electron/cloudSync.cjs') as {
  createCloudSyncClient(o: Record<string, unknown>): Client;
};

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zenfut-sync-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const make = () => createUserDataStore({ dir, setTimer: () => 1, clearTimer: () => undefined });
const code = generateSyncCode();

describe('desktop user-data file with sync fields', () => {
  it('opens a file from before the sync (no stamps, no code) unchanged', () => {
    const s = make();
    writeFileSync(s.file, JSON.stringify({ version: 1, ltmRatings: { a: 85 } }));
    expect(s.load()).toEqual({ ltmRatings: { a: 85 } });
    expect(s.getSyncCode()).toBeNull();
  });

  it('keeps stamps (merged per key) and the code, and writes them to disk', () => {
    const s = make();
    s.load();
    s.update({ ltmRatings: { a: 1 }, updatedAt: { ltmRatings: 10 } });
    s.update({ updatedAt: { evoChoices: 20, junk: 5, objectivesDone: -1 } });
    s.update({ syncCode: code });
    s.flush();
    const onDisk = JSON.parse(readFileSync(s.file, 'utf8')) as Record<string, unknown>;
    expect(onDisk.updatedAt).toEqual({ ltmRatings: 10, evoChoices: 20 });
    expect(onDisk.syncCode).toBe(code);
    const again = make();
    expect(again.getSyncCode()).toBe(code);
    expect(again.load()).toEqual({ ltmRatings: { a: 1 }, updatedAt: { ltmRatings: 10, evoChoices: 20 } }); // the code never goes to the page
  });

  it('refuses a malformed code and clears it with null', () => {
    const s = make();
    s.update({ syncCode: 'short' });
    expect(s.getSyncCode()).toBeNull();
    s.update({ syncCode: code });
    s.update({ ltmRatings: { b: 2 } });
    expect(s.getSyncCode()).toBe(code);
    s.update({ syncCode: null });
    expect(s.getSyncCode()).toBeNull();
    s.flush();
    expect(JSON.parse(readFileSync(s.file, 'utf8'))).not.toHaveProperty('syncCode');
  });
});

describe('desktop clock: server time from the Date header', () => {
  const DATE = 'Tue, 01 Dec 2026 10:00:00 GMT';
  const withDate = (status: number, body: string, date: string | null) => () => Promise.resolve({
    status, ok: status < 400, text: () => Promise.resolve(body), headers: new Headers(date ? { date } : {}),
  });
  const client = (fetchImpl: unknown) => createCloudSyncClient({ getCode: () => code, fetchImpl, baseUrl: SITE });

  it('returns the server time on successful and on rejected answers', async () => {
    const ok = await client(withDate(200, '{"version":1,"items":{}}', DATE)).get();
    expect(ok).toMatchObject({ ok: true, serverTime: Date.parse(DATE) });
    const rejected = await client(withDate(400, '{"error":"future_timestamp:ltmRatings"}', DATE)).put({});
    expect(rejected).toMatchObject({ ok: false, kind: 'rejected', message: 'future_timestamp:ltmRatings', serverTime: Date.parse(DATE) });
  });

  it('has no serverTime without a (valid) header', async () => {
    expect(await client(withDate(200, '{"version":1,"items":{}}', null)).get()).not.toHaveProperty('serverTime');
    expect(await client(withDate(200, '{"version":1,"items":{}}', 'garbage')).get()).not.toHaveProperty('serverTime');
  });

  it('the page transport exposes the time of the latest answer', async () => {
    let next: { ok: true; doc: unknown; serverTime?: number } = { ok: true, doc: {}, serverTime: 1234 };
    const transport = desktopTransport({ getCode: () => Promise.resolve(code), setCode: () => Promise.resolve(), request: () => Promise.resolve(next) });
    await transport.get(code);
    expect(transport.serverTime?.()).toBe(1234);
    next = { ok: true, doc: {} };
    await transport.get(code);
    expect(transport.serverTime?.()).toBeNull();
  });
});

describe('desktop user-data file: sync baseline', () => {
  it('keeps the baseline per key, null forgets it, junk is dropped, and it survives a restart', () => {
    const s = make();
    s.update({ missingCards: ['a'], syncBase: { missingCards: ['a'], ltmRatings: { x: 1 }, evoChoices: 'junk', other: [1] } });
    expect(s.load().syncBase).toEqual({ missingCards: ['a'], ltmRatings: { x: 1 } });
    s.update({ syncBase: { missingCards: null } });
    expect(s.get().syncBase).toEqual({ ltmRatings: { x: 1 } });
    s.flush();
    expect(make().load()).toMatchObject({ syncBase: { ltmRatings: { x: 1 } } });
    s.update({ syncBase: { ltmRatings: null } });
    expect(s.get()).not.toHaveProperty('syncBase');
    s.flush();
    expect(JSON.parse(readFileSync(s.file, 'utf8'))).not.toHaveProperty('syncBase');
  });
});

describe('desktop HTTPS client (main process)', () => {
  const reply = (status: number, body: string) => () => Promise.resolve({ status, ok: status >= 200 && status < 300, text: () => Promise.resolve(body) });
  const client = (fetchImpl: unknown, c: string | null = code) => createCloudSyncClient({ getCode: () => c, fetchImpl, baseUrl: SITE });

  it('sends the code as Bearer to /api/sync and returns the document', async () => {
    const seen: { url: string; init: { method: string; headers: Record<string, string>; body?: string } }[] = [];
    const c = client((url: string, init: never) => { seen.push({ url, init }); return reply(200, '{"version":1,"items":{}}')(); });
    expect(await c.get()).toEqual({ ok: true, doc: { version: 1, items: {} } });
    await c.put({ version: 1, items: {} });
    expect(seen[0].url).toBe(`${SITE}/api/sync`);
    expect(seen[0].init.headers.authorization).toBe(`Bearer ${code}`);
    expect(seen[1].init.method).toBe('PUT');
    expect(seen[1].init.body).toBe('{"version":1,"items":{}}');
  });

  it('never makes a request without a valid code', async () => {
    let calls = 0;
    const c = client(() => { calls += 1; return reply(200, '{}')(); }, null);
    expect(await c.get()).toMatchObject({ ok: false, kind: 'auth' });
    expect(await client(() => { calls += 1; return reply(200, '{}')(); }, 'bad').put({})).toMatchObject({ ok: false, kind: 'auth' });
    expect(calls).toBe(0);
  });

  it('classifies failures', async () => {
    expect(await client(reply(401, '{}')).get()).toMatchObject({ kind: 'auth' });
    expect(await client(reply(400, '{"error":"bad_value:ltmRatings"}')).put({})).toMatchObject({ kind: 'rejected', message: 'bad_value:ltmRatings' });
    expect(await client(reply(500, '{}')).get()).toMatchObject({ kind: 'server' });
    expect(await client(reply(200, 'not json')).get()).toMatchObject({ kind: 'server' });
    expect(await client(() => Promise.reject(new Error('ENOTFOUND'))).get()).toMatchObject({ kind: 'network', message: 'ENOTFOUND' });
  });
});

describe('web transport', () => {
  const res = (status: number, body: string) => Promise.resolve(new Response(body, { status }));
  it('uses the same-origin endpoint with the Bearer code and maps failures', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const t = webTransport(((url: string, init: RequestInit) => { calls.push({ url, init }); return res(200, '{"version":1,"items":{}}'); }) as unknown as typeof fetch);
    expect(await t.get(code)).toEqual({ version: 1, items: {} });
    expect(calls[0].url).toBe('/api/sync');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${code}`);
    const kind = async (status: number) => (await webTransport((() => res(status, '{"error":"x"}')) as unknown as typeof fetch).get(code).catch((e: unknown) => e) as SyncError).kind;
    expect([await kind(401), await kind(400), await kind(413), await kind(500)]).toEqual(['auth', 'rejected', 'rejected', 'server']);
    const offline = await webTransport((() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch).get(code).catch((e: unknown) => e);
    expect((offline as SyncError).kind).toBe('network');
  });
});

describe('userData sync hooks', () => {
  it('applies remote values (stamp + notify) without counting them as local changes, and reports user changes', async () => {
    await initUserData(undefined, null);
    const changed: string[] = [];
    const heard: unknown[] = [];
    setLocalChangeObserver((k) => changed.push(k));
    const off = subscribeUserValue('ltmRatings', (v) => heard.push(v));
    expect(applyRemoteUserValue('ltmRatings', { a: 90 }, 123)).toBe(true);
    expect(applyRemoteUserValue('ltmRatings', [1], 124)).toBe(false); // wrong shape ignored
    expect(heard).toEqual([{ a: 90 }]);
    expect(currentUserValue('ltmRatings')).toEqual({ a: 90 });
    expect(userValueStamp('ltmRatings')).toBe(123);
    expect(changed).toEqual([]);
    saveUserValue('ltmRatings', { a: 91 });
    expect(changed).toEqual(['ltmRatings']);
    setUserValueStamp('ltmRatings', 500);
    expect(userValueStamp('ltmRatings')).toBe(500);
    off();
    setLocalChangeObserver(null);
  });
});
