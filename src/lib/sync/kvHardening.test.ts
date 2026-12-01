import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, generateSyncCode } from './syncDoc';
import { MAX_SQUADS_BODY_BYTES } from '../squads/squadsDoc';
import { KV_TTL_SECONDS, handleSync, type KvLike } from '../../../functions/_shared/syncHandler';
import { handleSquads, isRedundantWrite } from '../../../functions/_shared/squadsHandler';
import { readCapped } from '../../../functions/_shared/readCapped';
import { file } from '../squads/squadsFixtures';

class FakeKv implements KvLike {
  readonly data = new Map<string, string>();
  readonly puts: { key: string; ttl: number | undefined }[] = [];
  get(key: string) { return Promise.resolve(this.data.get(key) ?? null); }
  put(key: string, value: string, options?: { expirationTtl?: number }) {
    this.puts.push({ key, ttl: options?.expirationTtl });
    this.data.set(key, value);
    return Promise.resolve();
  }
}

const code = generateSyncCode();
const NOW = 1_700_000_000_000;
const auth = { authorization: `Bearer ${code}` };
const sync = (kv: FakeKv, body: unknown) =>
  handleSync(new Request('https://x.test/api/sync', { method: 'PUT', headers: auth, body: JSON.stringify(body) }), { USERDATA: kv }, NOW);
const squads = (kv: FakeKv, body: unknown, at: number) =>
  handleSquads(new Request('https://x.test/api/squads', { method: 'PUT', headers: auth, body: JSON.stringify(body) }), { USERDATA: kv }, at);
const part = (done: number, computing: boolean) => ({ key: 'k', file: file('k', done), updatedAt: 1, computing });

/** A request whose body streams `chunks` of `size` bytes without a content-length header. */
function streamed(chunks: number, size: number, pulled: { n: number }): Request {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled.n >= chunks) { controller.close(); return; }
      pulled.n += 1;
      controller.enqueue(new Uint8Array(size).fill(32));
    },
  });
  return new Request('https://x.test/api/sync', { method: 'PUT', headers: auth, body, duplex: 'half' } as RequestInit);
}

describe('readCapped', () => {
  it('returns the whole body when it fits and null once it goes over, without reading the rest', async () => {
    const small = await readCapped(new Request('https://x.test', { method: 'POST', body: 'hola' }), 10);
    expect(small && new TextDecoder().decode(small)).toBe('hola');
    expect(await readCapped(new Request('https://x.test'), 10)).toEqual(new Uint8Array(0));
    const pulled = { n: 0 };
    expect(await readCapped(streamed(1000, 1024, pulled), 4096)).toBeNull();
    expect(pulled.n).toBeLessThan(20);
  });
});

describe('KV hardening of /api/sync', () => {
  it('writes the user document with NO expiration, so the user data never expires', async () => {
    const kv = new FakeKv();
    await sync(kv, { version: 1, items: { ltmRatings: { value: { a: 1 }, updatedAt: 5 } } });
    expect(kv.puts).toHaveLength(1);
    expect(kv.puts.map((p) => p.ttl)).toEqual([undefined]);
  });

  it('does not write an empty document for a new code, nor an unchanged one', async () => {
    const kv = new FakeKv();
    await sync(kv, { version: 1, items: {} });
    expect(kv.puts).toHaveLength(0);
    const doc = { version: 1, items: { ltmRatings: { value: { a: 1 }, updatedAt: 5 } } };
    await sync(kv, doc);
    await sync(kv, doc);
    expect(kv.puts).toHaveLength(1);
  });

  it('413 for a chunked body over the cap, with no content-length header', async () => {
    const kv = new FakeKv();
    const res = await handleSync(streamed(MAX_BODY_BYTES / 1024 + 5, 1024, { n: 0 }), { USERDATA: kv }, NOW);
    expect(res.status).toBe(413);
    expect(kv.puts).toHaveLength(0);
  });
});

describe('KV hardening of /api/squads', () => {
  it('keeps the 180 day expiration (recomputable data)', async () => {
    const kv = new FakeKv();
    await squads(kv, { version: 1, personal: part(2, true) }, NOW);
    expect(KV_TTL_SECONDS).toBe(15_552_000);
    expect(kv.puts.map((p) => p.ttl)).toEqual([KV_TTL_SECONDS]);
  });

  it('skips a repeated upload that only changes the server time (not computing)', async () => {
    const kv = new FakeKv();
    await squads(kv, { version: 1, personal: part(4, false) }, NOW);
    await squads(kv, { version: 1, personal: part(4, false) }, NOW + 60_000);
    expect(kv.puts).toHaveLength(1);
  });

  it('refreshes a computing part once its stored time is getting old, so the phone still sees it fresh', async () => {
    const kv = new FakeKv();
    await squads(kv, { version: 1, personal: part(2, true) }, NOW);
    await squads(kv, { version: 1, personal: part(2, true) }, NOW + 60_000);
    expect(kv.puts).toHaveLength(1);
    await squads(kv, { version: 1, personal: part(2, true) }, NOW + 11 * 60_000);
    expect(kv.puts).toHaveLength(2);
  });

  it('writes when the content changes', async () => {
    const kv = new FakeKv();
    await squads(kv, { version: 1, personal: part(2, true) }, NOW);
    await squads(kv, { version: 1, personal: part(3, true) }, NOW + 1000);
    expect(kv.puts).toHaveLength(2);
  });

  it('413 for a chunked body over the cap', async () => {
    const kv = new FakeKv();
    const res = await handleSquads(streamed(MAX_SQUADS_BODY_BYTES / 1024 + 5, 1024, { n: 0 }), { USERDATA: kv }, NOW);
    expect(res.status).toBe(413);
  });

  it('isRedundantWrite treats a different part set as a change', () => {
    const p = { key: 'k', file: null, updatedAt: 1, computing: false };
    expect(isRedundantWrite({ version: 1 }, { version: 1, personal: p }, NOW)).toBe(false);
    expect(isRedundantWrite({ version: 1, personal: p }, { version: 1, personal: { ...p, updatedAt: 9 } }, NOW)).toBe(true);
  });
});
